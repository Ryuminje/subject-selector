"use client";

// 타임(구획) 배정 탭의 상태 컨테이너. 학년별(pre1/grade1/grade2) TimeAllocGradeState 를
// 들고 있고, 파생값(numTimes/ctx/assign/grid)은 활성 학년에 대해 useMemo 로 계산합니다.
//
// 1학기와 2학기는 서로 완전히 독립입니다(같은 타임을 겹쳐 써도 충돌 아님) — 그래서 정원·
// 인원초과 허용·선택과목 타임 수·반 고정 공통과목도 학기마다 따로 설정합니다
// (state.settingsBySemester, 키는 semesterKeyOf() 결과). 붙여넣기 경로처럼 학기 구분이
// 없는 데이터는 전부 같은 키(NO_SEMESTER_KEY) 하나만 쓰므로 기존과 동일하게 동작합니다.
//
// 프로젝트 JSON 저장은 getBackup()/loadBackup() 로 노출합니다.

import { useCallback, useMemo, useState } from "react";
import { useCohortState } from "../../year-data/useCohortState";
import { GRADE_OFFSETS } from "../../year-data/lib/cohortStore";
import type { GradeKey } from "../../../types";
import {
  ALL_GRADE_KEYS,
  defaultSemesterSettings,
  emptyGradeState,
  NO_SEMESTER_KEY,
  semesterKeyOf,
  type Assignment,
  type CommonSubject,
  type RoomPin,
  type RosterModel,
  type SemesterSettings,
  type TimeAllocGradeState,
} from "../types";
import { parseRoster } from "../lib/parseRoster";
import { autoPackBands, computeFixedBands, totalTimes } from "../lib/bands";
import {
  assignSectionTimes,
  coMatrix,
  defaultSections,
  mergeAssignments,
  optimize,
  runAssign,
  runAssignBalanced,
  type AllocContext,
  type SemesterAllocInfo,
} from "../lib/assign";
import { perTimeRows } from "../lib/gridModel";
import { rosterFromMainSurvey, type MainSurveySnapshot } from "../lib/fromMainSurvey";
import { carryOverPlacement, describeCarry } from "../lib/carryOver";
import { applyIdGrade, displayIds, idGradeChoices, type IdGrade } from "../lib/idGrade";
import { useYearData } from "../../year-data/YearDataContext";

type GradeMap = Record<GradeKey, TimeAllocGradeState>;
type Msg = { text: string; kind: "info" | "error" } | null;

function freshGradeMap(): GradeMap {
  return { pre1: emptyGradeState(), grade1: emptyGradeState(), grade2: emptyGradeState() };
}

function settingsOf(g: TimeAllocGradeState, key: string): SemesterSettings {
  return g.settingsBySemester[key] ?? defaultSemesterSettings();
}

function capForSubjectIdx(g: TimeAllocGradeState, idx: number): number {
  if (!g.roster) return 29;
  return settingsOf(g, semesterKeyOf(g.roster.subjects[idx])).cap;
}

/** 로스터를 새로 불러왔을 때의 기본 상태. 이미 있던 학기 설정은 그대로 이어받습니다. */
function stateForRoster(
  prev: TimeAllocGradeState,
  roster: RosterModel,
  source: "paste" | "main",
  rawText: string,
  sectionHints?: number[],
): TimeAllocGradeState {
  const anyPick = roster.groups.some((g) => g.pick > 0);
  const lastGroup = roster.groups.length - 1;
  const keys = [...new Set(roster.subjects.map(semesterKeyOf))];
  // 학기가 여럿이면(본조사 연동) 마지막 학기(예: 2학기)만 기본 선택합니다. 학기 구분 없는
  // 연간 과목은 학기가 아니므로 그대로 선택. 나머지 학기는 "배정 대상 학기"에서 직접 켭니다.
  const realKeys = keys.filter((k) => k !== NO_SEMESTER_KEY).sort();
  const defaultKey = realKeys.length > 1 ? realKeys[realKeys.length - 1] : null;
  const selected = roster.subjects.map((s) => {
    if (s.closed) return false; // 본조사에서 폐강된 과목은 배정 대상이 아님
    if (anyPick) return s.group === lastGroup;
    if (!defaultKey) return true;
    const k = semesterKeyOf(s);
    return k === defaultKey || k === NO_SEMESTER_KEY;
  });

  const settingsBySemester: Record<string, SemesterSettings> = {};
  keys.forEach((key) => {
    if (prev.settingsBySemester[key]) {
      settingsBySemester[key] = prev.settingsBySemester[key];
      return;
    }
    // 선택 여부와 무관하게 센다(기본 선택에서 빠진 학기도 타임 수 기본값은 자기 과목 기준).
    const maxChoices = roster.students.reduce((m, st) => {
      const n = st.choices.filter(
        (c) => (anyPick ? selected[c] : true) && semesterKeyOf(roster.subjects[c]) === key,
      ).length;
      return Math.max(m, n);
    }, 0);
    settingsBySemester[key] = { ...defaultSemesterSettings(), numElectiveTimes: Math.max(1, maxChoices || 8) };
  });

  const sections = roster.subjects.map((s, i) => {
    if (!selected[i]) return 0;
    const hint = sectionHints?.[i];
    if (hint !== undefined && hint > 0) return hint;
    return defaultSections(s.count, settingsBySemester[semesterKeyOf(s)].cap);
  });

  return {
    ...prev,
    rawText,
    roster,
    source,
    settingsBySemester,
    selected,
    sections,
    fixedCap: {},
    placement: roster.subjects.map(() => []),
    confirmed: false,
    // 교과군 구성이 같으면 정해 둔 타임 범위를 이어받고, 달라졌으면(그룹 번호가 바뀜) 지운다
    groupTimes:
      prev.roster && prev.roster.groups.map((x) => x.name).join("|") === roster.groups.map((x) => x.name).join("|")
        ? prev.groupTimes
        : undefined,
  };
}

export interface TimeAllocationApi {
  activeGrade: GradeKey;
  setActiveGrade: (g: GradeKey) => void;
  state: TimeAllocGradeState;
  message: Msg;
  clearMessage: () => void;

  /** 지금 로스터에 실제로 있는 학기 키 목록(정렬됨). 붙여넣기 데이터는 보통 1개("__all__"). */
  semesterKeys: string[];
  settingsOf: (key: string) => SemesterSettings;

  numTimes: number;
  bandError: string;
  assign: Assignment | null;
  /** 학생별 결과(③단계) 전용 — 체크 해제됐지만 배치가 남은 과목까지 합친 값. */
  studentAssign: Assignment | null;
  ctx: AllocContext | null;
  perTime: ReturnType<typeof perTimeRows>;
  totals: { assigned: number; unassigned: number; students: number };

  // 데이터 입력
  setRawText: (t: string) => void;
  loadFromPaste: () => void;
  loadFromMain: (snap: MainSurveySnapshot) => void;
  /** 이미 만든 배정(배치·설정)은 그대로 두고, 명단의 학번·반만 본조사의 진급 학번으로 바꿉니다. */
  updateIdsFromMain: (snap: MainSurveySnapshot) => void;
  /** 기초자료 명단에 학번이 있는 학년(사람 수 포함) — 기준 학번 선택지 */
  idChoices: { grade: IdGrade; count: number }[];
  /** 기준 학번을 바꿉니다(null = 불러온 파일의 학번으로 되돌림). 반이 바뀌므로 구획 위치가 다시 계산됩니다. */
  setIdGrade: (grade: IdGrade | null) => void;
  /** 엑셀 출력용 학번(학생 순서 그대로). "src" = 처음 불러온 파일의 학번. 화면·배정에는 영향 없음 */
  idsFor: (which: IdGrade | "src") => string[];
  loadSampleText: (t: string) => void;

  // 그리드 설정 (학기별)
  setCap: (key: string, n: number) => void;
  setAllowOver: (key: string, v: boolean) => void;
  setStartLetter: (n: number) => void;
  setNumElectiveTimes: (key: string, n: number) => void;
  toggleSelected: (idx: number) => void;
  toggleGroup: (groupIdx: number, on: boolean) => void;
  /** 교과군의 과목을 놓을 타임 범위(타임 번호, 양끝 포함)를 정합니다. null = 제한 없음(학기 전체). 범위 밖 배치는 지워집니다. */
  setGroupTimes: (groupIdx: number, range: { from: number; to: number } | null) => void;
  /** 한 학기의 모든 과목을 배정 대상으로 켜거나 끕니다(배정 최적화 범위 선택용). */
  toggleSemester: (key: string, on: boolean) => void;
  setSection: (idx: number, n: number) => void;
  toggleFixedCap: (idx: number) => void;
  setFixedCap: (idx: number, n: number) => void;
  toggleCell: (idx: number, t: number, mode?: "add" | "remove") => void;
  /** 타임별 시간표 엑셀의 특별실 고정을 정하거나(pin) 풉니다(null). 확정 여부와 무관. */
  setRoomPin: (key: string, pin: RoomPin | null) => void;
  runOptimize: () => void;
  resetPlacement: () => void;
  setConfirmed: (v: boolean) => void;

  // 공통과목 (학기별)
  setCommonOn: (key: string, v: boolean) => void;
  setCommonHours: (key: string, n: number) => void;
  setCommonJoiner: (key: string, joiner: string) => void;
  updateCommonSubject: (key: string, i: number, patch: Partial<CommonSubject>) => void;
  addCommonSubject: (key: string) => void;
  removeCommonSubject: (key: string, i: number) => void;
  packCommon: (key: string) => void;

  // 저장
  getBackup: () => GradeMap;
  loadBackup: (obj: unknown) => void;
}

export function useTimeAllocation(): TimeAllocationApi {
  // 학년 자리별 배정 결과는 입학년도 기준으로 보관한다(작업 학년도를 바꿔도 입학년도를 따라감)
  const [grades, setGrades] = useCohortState<GradeKey, TimeAllocGradeState>("timeAlloc.grades", GRADE_OFFSETS, emptyGradeState());
  const [activeGrade, setActiveGrade] = useState<GradeKey>("grade1");
  const [message, setMessage] = useState<Msg>(null);

  const state = grades[activeGrade];

  // 기초자료 학생 명단 중 이 학년 자리의 입학생만(학번이 입학년도를 넘어 겹칠 수 있음)
  const { roster: yearRoster, workYear } = useYearData();
  const cohortRoster = useMemo(
    () => yearRoster.filter((r) => r.cohort === workYear - GRADE_OFFSETS[activeGrade]),
    [yearRoster, workYear, activeGrade],
  );
  const idChoices = useMemo(
    () => (state.roster ? idGradeChoices(state.roster.students, cohortRoster) : []),
    [state.roster, cohortRoster],
  );
  // 엑셀 출력용 학번(학생 순서 그대로) — 화면·배정은 그대로 두고 파일에 적는 학번만 다르게 할 때 씁니다
  const idsFor = (which: IdGrade | "src") => (state.roster ? displayIds(state.roster.students, cohortRoster, which) : []);

  const patch = useCallback(
    (mut: (g: TimeAllocGradeState) => TimeAllocGradeState) => {
      setGrades((prev) => ({ ...prev, [activeGrade]: mut(prev[activeGrade]) }));
    },
    [activeGrade],
  );
  const info = useCallback((text: string) => setMessage({ text, kind: "info" }), []);
  const err = useCallback((text: string) => setMessage({ text, kind: "error" }), []);

  const semesterKeys = useMemo(
    () => (state.roster ? [...new Set(state.roster.subjects.map(semesterKeyOf))].sort() : []),
    [state.roster],
  );

  const numTimes = useMemo(() => {
    if (!state.roster || !semesterKeys.length) return 0;
    return Math.max(
      1,
      ...semesterKeys.map((key) => totalTimes(settingsOf(state, key).numElectiveTimes, settingsOf(state, key).common)),
    );
  }, [state, semesterKeys]);

  const bandInfoByKey = useMemo(() => {
    if (!state.roster) return {};
    const out: Record<string, { bandTimes: Array<Record<string, number>>; error: string }> = {};
    semesterKeys.forEach((key) => {
      out[key] = computeFixedBands({
        common: settingsOf(state, key).common,
        students: state.roster!.students,
        numTimes,
        mode: settingsOf(state, key).bandMode ?? "spread",
      });
    });
    return out;
  }, [state, semesterKeys, numTimes]);

  const bandError = semesterKeys
    .map((key) => bandInfoByKey[key]?.error)
    .filter(Boolean)
    .join(" / ");

  const ctx: AllocContext | null = useMemo(() => {
    if (!state.roster || !semesterKeys.length) return null;
    const bySemester: Record<string, SemesterAllocInfo> = {};
    semesterKeys.forEach((key) => {
      const s = settingsOf(state, key);
      bySemester[key] = {
        cap: s.cap,
        allowOver: s.allowOver,
        common: s.common,
        bandTimes: bandInfoByKey[key]?.bandTimes ?? [],
        ownTimes: totalTimes(s.numElectiveTimes, s.common),
      };
    });
    return {
      numTimes,
      subjects: state.roster.subjects,
      students: state.roster.students,
      selected: state.selected,
      fixedCap: state.fixedCap,
      bySemester,
      // 교과군별 타임 범위(없으면 학기 전체)
      subjectTimes: state.groupTimes ? state.roster.subjects.map((s) => state.groupTimes![s.group] ?? null) : undefined,
    };
  }, [state, semesterKeys, bandInfoByKey, numTimes]);

  const assign: Assignment | null = useMemo(() => {
    if (!ctx || !state.placement.some((p) => p.length)) return null;
    return runAssignBalanced(ctx, state.placement);
  }, [ctx, state.placement]);

  // 학생별 결과(③단계)용 — 체크 해제해서 매칭 대상에서 빠졌지만 배치가 남아 있는 과목(예:
  // 1학기 결과)을 활성 과목(assign) 위에 합쳐서 보여줍니다. 그리드(②단계)·totals·perTime 은
  // 여전히 active(선택된 과목)만 쓰는 assign 을 그대로 씁니다 — 이 값은 학생별 결과 전용.
  const studentAssign: Assignment | null = useMemo(() => {
    if (!ctx || !assign) return assign;
    const frozenSelected = ctx.selected.map((sel, i) => !sel && (state.placement[i]?.length ?? 0) > 0);
    if (!frozenSelected.some(Boolean)) return assign;
    const frozen = runAssignBalanced({ ...ctx, selected: frozenSelected }, state.placement);
    return mergeAssignments(assign, frozen);
  }, [ctx, assign, state.placement]);

  const perTime = useMemo(() => {
    if (!ctx) return [];
    return perTimeRows(
      {
        numTimes,
        subjects: ctx.subjects,
        students: ctx.students,
        selected: ctx.selected,
        bySemester: ctx.bySemester,
      },
      assign,
      state.placement,
    );
  }, [ctx, numTimes, assign, state.placement]);

  const totals = useMemo(() => {
    const students = state.roster?.students.length ?? 0;
    if (!assign) return { assigned: 0, unassigned: 0, students };
    let assigned = 0;
    let unassigned = 0;
    assign.byStudent.forEach((m) => (assigned += m.size));
    assign.unassigned.forEach((u) => (unassigned += u.length));
    return { assigned, unassigned, students };
  }, [assign, state.roster]);

  // ---------- 데이터 입력 ----------
  const setRawText = useCallback((t: string) => patch((g) => ({ ...g, rawText: t })), [patch]);

  const loadFromPaste = useCallback(() => {
    setGrades((prev) => {
      const g = prev[activeGrade];
      try {
        const roster = parseRoster(g.rawText);
        const next = stateForRoster(g, roster, "paste", g.rawText);
        setMessage(
          roster.warning
            ? { text: `불러오기 완료 — ${roster.warning}`, kind: "error" }
            : {
                text: `불러오기 완료: 학생 ${roster.students.length}명, 과목 ${roster.subjects.length}개`,
                kind: "info",
              },
        );
        return { ...prev, [activeGrade]: next };
      } catch (e) {
        setMessage({ text: (e as Error).message, kind: "error" });
        return prev;
      }
    });
  }, [activeGrade]);

  const loadFromMain = useCallback(
    (snap: MainSurveySnapshot) => {
      setGrades((prev) => {
        const g = prev[activeGrade];
        const { roster, sectionHints, error, summary } = rosterFromMainSurvey(snap, activeGrade);
        if (error) {
          setMessage({ text: error, kind: "error" });
          return prev;
        }
        // 다시 불러오는 경우 과목을 학기+과목명으로 짝지어 배치·분반 수·체크·인원 고정·확정을 이어받는다
        const { state: next, report } = carryOverPlacement(g, stateForRoster(g, roster, "main", "", sectionHints), sectionHints);
        const carry = describeCarry(report, next.confirmed);
        // 앞서 고른 기준 학번이 있으면 새로 불러온 명단에도 같은 기준을 적용한다
        if (g.idGrade && next.roster) {
          next.roster = { ...next.roster, students: applyIdGrade(next.roster.students, cohortRoster, g.idGrade).students };
        }
        // 본조사 3단계에서 정한 개설 여부를 그대로 반영했음을 알린다(폐강 제외 · 반 수 미확정 안내)
        const notes: string[] = [];
        if (summary?.closed.length) notes.push(`폐강 ${summary.closed.length}과목은 배정에서 뺐습니다(학생 신청 ${summary.droppedChoices}건 제외: ${summary.closed.join(", ")})`);
        if (summary?.unsettled.length) notes.push(`개설 반 수가 아직 확정되지 않은 ${summary.unsettled.length}과목은 기본 반 수로 잡았습니다 — 본조사 3단계에서 확정하세요(${summary.unsettled.join(", ")})`);
        setMessage({
          text: `본조사에서 불러오기 완료: 학생 ${roster.students.length}명, 과목 ${roster.subjects.length}개${notes.length ? ` · ${notes.join(" · ")}` : ""}${carry ? ` · ${carry}` : ""}`,
          kind: notes.length || carry ? "error" : "info",
        });
        return { ...prev, [activeGrade]: next };
      });
    },
    [activeGrade, cohortRoster],
  );

  const updateIdsFromMain = useCallback(
    (snap: MainSurveySnapshot) => {
      setGrades((prev) => {
        const g = prev[activeGrade];
        if (!g.roster) {
          setMessage({ text: "먼저 명단을 불러오세요.", kind: "error" });
          return prev;
        }
        // 진급을 적용한 본조사 학생: 옛 학번 → 새 학번·반·번호
        const byOld = new Map<string, { id: string; classNum: string; no: string; oldId: string }>();
        (snap.processedData?.[activeGrade] ?? []).forEach((p) => {
          const old = p.originalRow?.__oldId ? String(p.originalRow.__oldId).trim() : "";
          if (old) byOld.set(old, { id: p.studentId, classNum: p.classNum, no: String(p.num || ""), oldId: old });
        });
        if (byOld.size === 0) {
          setMessage({ text: "본조사에 진급 학번을 적용한 학생이 없습니다. 본조사 3단계에서 먼저 진급 학번을 적용하세요.", kind: "error" });
          return prev;
        }
        let updated = 0;
        const students = g.roster.students.map((st) => {
          // 기준 학번을 바꿔 두었어도 원본(본조사 파일)의 학번으로 찾는다
          const m = byOld.get((st.srcId ?? st.id).trim());
          if (!m) return st;
          updated++;
          return { ...st, id: m.id, classNum: m.classNum, no: m.no || st.no, oldId: m.oldId, srcId: undefined };
        });
        // 학생 번호(인덱스)에 묶인 저장값이 없어 새 학번 순서로 다시 정렬해도 배치는 영향받지 않는다
        students.sort((a, b) => Number(a.id) - Number(b.id));
        const notFound = g.roster.students.length - updated;
        setMessage({
          text:
            `학번 갱신 완료: ${updated}명 변경` +
            (notFound ? `, ${notFound}명은 진급 기록이 없어 그대로 둠` : "") +
            ". 반이 바뀐 학생의 반 고정 공통과목(구획)은 새 반 기준으로 다시 계산됩니다 — 미배정이 생겼다면 ② 타임 배정에서 배정 최적화를 눌러 정리하세요.",
          kind: "info",
        });
        return { ...prev, [activeGrade]: { ...g, idGrade: undefined, roster: { ...g.roster, students } } };
      });
    },
    [activeGrade],
  );

  const setIdGrade = useCallback(
    (grade: IdGrade | null) => {
      setGrades((prev) => {
        const g = prev[activeGrade];
        if (!g.roster) return prev;
        const r = applyIdGrade(g.roster.students, cohortRoster, grade);
        const label = grade === null ? "불러온 파일의 학번" : `${grade}학년 학번`;
        setMessage({
          text:
            `기준 학번을 ${label}으로 바꿨습니다: ${r.changed}명 변경` +
            (r.missing ? `, ${r.missing}명은 기초자료 명단에 ${label}이 없어 그대로 둠` : "") +
            ". 반이 바뀐 학생의 반 고정 공통과목(구획)은 새 반 기준으로 다시 계산됩니다 — 미배정이 생겼다면 ② 타임 배정에서 배정 최적화를 눌러 정리하세요.",
          kind: r.missing ? "error" : "info",
        });
        return { ...prev, [activeGrade]: { ...g, idGrade: grade ?? undefined, roster: { ...g.roster, students: r.students } } };
      });
    },
    [activeGrade, cohortRoster],
  );

  const loadSampleText = useCallback(
    (t: string) => {
      setGrades((prev) => {
        const g = prev[activeGrade];
        try {
          const roster = parseRoster(t);
          setMessage({ text: `샘플 불러오기 완료: 학생 ${roster.students.length}명`, kind: "info" });
          return { ...prev, [activeGrade]: stateForRoster(g, roster, "paste", t) };
        } catch (e) {
          setMessage({ text: (e as Error).message, kind: "error" });
          return prev;
        }
      });
    },
    [activeGrade],
  );

  // ---------- 그리드 설정 (학기별) ----------
  const patchSemester = useCallback(
    (key: string, mut: (s: SemesterSettings) => SemesterSettings) =>
      patch((g) => ({
        ...g,
        settingsBySemester: {
          ...g.settingsBySemester,
          [key]: mut(g.settingsBySemester[key] ?? defaultSemesterSettings()),
        },
      })),
    [patch],
  );

  const setCap = useCallback(
    (key: string, n: number) => patchSemester(key, (s) => ({ ...s, cap: Math.max(1, n || 1) })),
    [patchSemester],
  );
  const setAllowOver = useCallback(
    (key: string, v: boolean) => patchSemester(key, (s) => ({ ...s, allowOver: v })),
    [patchSemester],
  );
  const setStartLetter = useCallback((n: number) => patch((g) => ({ ...g, startLetter: n })), [patch]);

  const setNumElectiveTimes = useCallback(
    (key: string, n: number) =>
      patch((g) => {
        if (!g.roster) return g;
        const v = Math.max(1, n || 1);
        const settings = {
          ...g.settingsBySemester,
          [key]: { ...(g.settingsBySemester[key] ?? defaultSemesterSettings()), numElectiveTimes: v },
        };
        const nt = totalTimes(v, settings[key].common);
        // 이 학기 과목들만 새 범위로 잘라냅니다 — 다른 학기 배치는 그대로 둡니다.
        const placement = g.placement.map((p, idx) =>
          semesterKeyOf(g.roster!.subjects[idx]) === key ? p.filter((t) => t < nt) : p,
        );
        return { ...g, settingsBySemester: settings, placement };
      }),
    [patch],
  );

  const toggleSelected = useCallback(
    (idx: number) =>
      patch((g) => {
        if (g.confirmed || !g.roster) return g;
        const selected = g.selected.slice();
        selected[idx] = !selected[idx];
        const sections = g.sections.slice();
        if (selected[idx] && !sections[idx]) {
          sections[idx] = defaultSections(g.roster.subjects[idx].count, capForSubjectIdx(g, idx));
        }
        return { ...g, selected, sections };
      }),
    [patch],
  );

  const toggleGroup = useCallback(
    (groupIdx: number, on: boolean) =>
      patch((g) => {
        if (g.confirmed || !g.roster) return g;
        const roster = g.roster;
        const selected = g.selected.slice();
        const sections = g.sections.slice();
        roster.groups[groupIdx].cols.forEach((s) => {
          selected[s] = on;
          if (on && !sections[s]) sections[s] = defaultSections(roster.subjects[s].count, capForSubjectIdx(g, s));
        });
        return { ...g, selected, sections };
      }),
    [patch],
  );

  const setGroupTimes = useCallback(
    (groupIdx: number, range: { from: number; to: number } | null) =>
      patch((g) => {
        if (g.confirmed || !g.roster) return g;
        const roster = g.roster;
        const groupTimes = { ...(g.groupTimes ?? {}) };
        if (range) groupTimes[groupIdx] = { from: Math.max(0, Math.min(range.from, range.to)), to: Math.max(0, Math.max(range.from, range.to)) };
        else delete groupTimes[groupIdx];
        const r = groupTimes[groupIdx];
        const cols = roster.groups[groupIdx]?.cols ?? [];
        // 범위가 그 학기의 타임 수를 넘으면 선택과목 타임 수를 그만큼 늘린다
        let settingsBySemester = g.settingsBySemester;
        if (r && cols.length) {
          const key = semesterKeyOf(roster.subjects[cols[0]]);
          const cur = settingsOf(g, key);
          const nt = totalTimes(cur.numElectiveTimes, cur.common);
          if (r.to >= nt) settingsBySemester = { ...settingsBySemester, [key]: { ...cur, numElectiveTimes: cur.numElectiveTimes + (r.to + 1 - nt) } };
        }
        // 범위 밖에 있던 배치는 지운다(다시 배정 최적화하면 범위 안에 채워짐)
        const placement = g.placement.map((p, idx) => (r && cols.includes(idx) ? p.filter((t) => t >= r.from && t <= r.to) : p));
        return { ...g, groupTimes, settingsBySemester, placement };
      }),
    [patch],
  );

  const toggleSemester = useCallback(
    (key: string, on: boolean) =>
      patch((g) => {
        if (g.confirmed || !g.roster) return g;
        const roster = g.roster;
        const selected = g.selected.slice();
        const sections = g.sections.slice();
        roster.subjects.forEach((s, i) => {
          if (semesterKeyOf(s) !== key) return;
          selected[i] = on;
          if (on && !sections[i]) sections[i] = defaultSections(s.count, capForSubjectIdx(g, i));
        });
        return { ...g, selected, sections };
      }),
    [patch],
  );

  const setSection = useCallback(
    (idx: number, n: number) =>
      patch((g) => {
        if (g.confirmed || !g.roster) return g;
        // 타임 수보다 많이 잡아도 됩니다 — 넘치는 분반은 assignSectionTimes 가 가장 한산한
        // 타임에 겹쳐 채웁니다("A1"/"A2" 로 화면·내보내기에 표시됨).
        const k = Math.max(0, n || 0);
        const sections = g.sections.slice();
        sections[idx] = k;
        let placement = g.placement;
        const cur = g.placement[idx] ?? [];
        if (cur.length && ctx) {
          const co = coMatrix(ctx);
          if (k < cur.length) {
            const a = runAssign(ctx, g.placement);
            let times = cur.slice();
            while (times.length > k) {
              times = times.sort((x, y) => a.load[idx][x] - a.load[idx][y]);
              times.shift();
            }
            placement = g.placement.slice();
            placement[idx] = times.sort((x, y) => x - y);
          } else if (k > cur.length) {
            placement = g.placement.slice();
            placement[idx] = assignSectionTimes(ctx, g.placement, idx, k, co).sort((x, y) => x - y);
          }
        }
        return { ...g, sections, placement };
      }),
    [patch, ctx],
  );

  const toggleFixedCap = useCallback(
    (idx: number) =>
      patch((g) => {
        if (g.confirmed) return g;
        const fixedCap = { ...g.fixedCap };
        if (idx in fixedCap) delete fixedCap[idx];
        else fixedCap[idx] = capForSubjectIdx(g, idx);
        return { ...g, fixedCap };
      }),
    [patch],
  );

  const setFixedCap = useCallback(
    (idx: number, n: number) =>
      patch((g) => {
        if (g.confirmed) return g;
        return { ...g, fixedCap: { ...g.fixedCap, [idx]: Math.max(1, n || 1) } };
      }),
    [patch],
  );

  const setRoomPin = useCallback(
    (key: string, pin: RoomPin | null) =>
      patch((g) => {
        const roomPins = { ...(g.roomPins ?? {}) };
        if (pin) roomPins[key] = { col: Math.max(1, Math.round(pin.col) || 1), label: pin.label };
        else delete roomPins[key];
        return { ...g, roomPins };
      }),
    [patch],
  );

  // mode 없이 부르면(빈 칸 클릭) 자동으로 add/remove 를 판단 — 채워진 칸이면 겹친 분반 중
  // 하나만 제거(전부 지우지 않음), 비어 있으면 추가. "+" 컨트롤은 채워진 칸에서도 항상
  // "add"를 명시해 분반을 겹쳐 넣습니다.
  const toggleCell = useCallback(
    (idx: number, t: number, mode?: "add" | "remove") =>
      patch((g) => {
        if (g.confirmed) return g;
        const placement = g.placement.slice();
        const cur = placement[idx] ?? [];
        const action = mode ?? (cur.includes(t) ? "remove" : "add");
        // 교과군에 타임 범위가 있으면 그 밖의 타임에는 놓을 수 없다
        const range = g.roster ? g.groupTimes?.[g.roster.subjects[idx].group] : undefined;
        if (action === "add" && range && (t < range.from || t > range.to)) return g;
        if (action === "remove") {
          const at = cur.indexOf(t);
          placement[idx] = at >= 0 ? [...cur.slice(0, at), ...cur.slice(at + 1)] : cur;
        } else {
          placement[idx] = [...cur, t].sort((a, b) => a - b);
        }
        const sections = g.sections.slice();
        sections[idx] = placement[idx].length;
        return { ...g, placement, sections };
      }),
    [patch],
  );

  const runOptimize = useCallback(() => {
    if (state.confirmed) {
      err("확정 상태입니다. 확정취소 후 진행하세요.");
      return;
    }
    if (!ctx || !state.roster) {
      err("데이터가 없습니다.");
      return;
    }
    const roster = state.roster;
    // 배정 대상 = 체크된 과목이 하나라도 있는 학기. 체크 안 한 학기는 설정·구획·배치를 건드리지 않는다.
    const targetKeys = semesterKeys.filter((key) =>
      roster.subjects.some((s, i) => ctx.selected[i] && semesterKeyOf(s) === key),
    );
    if (!targetKeys.length) {
      err("배정할 과목이 선택되어 있지 않습니다. '배정 대상 학기' 또는 '배정과목 선택'에서 고르세요.");
      return;
    }
    const selectedCount = ctx.selected.filter(Boolean).length;
    const scope = `${targetKeys.map((k) => (k === NO_SEMESTER_KEY ? "전체" : k)).join("·")} ${selectedCount}과목`;
    const res = optimize(ctx, state.sections, 2000, Math.random, state.placement);
    const un = res.assign.unassigned.reduce((a, u) => a + u.length, 0);

    // 반 고정 공통과목을 최대한 나눠(spread) 배치했더니 선택과목 쪽에 미배정이 남으면
    // — 모든 타임이 조금씩 막혀 선택과목 배정이 빡빡해지는 게 원인 — "교사 수까지 꽉
    // 채워 뭉치기"(pack)로 자동 재시도합니다. 사용자 요청: 최대한 펼치되, 미배정이 없는
    // 선에서만 펼치고 안 되면 반을 뭉쳐도 됨.
    // 재시도도 배정 대상 학기에만 적용합니다(선택하지 않은 학기의 구획 타임이 바뀌면 이미 끝낸 결과가 흔들림).
    const spreadKeys = targetKeys.filter((key) => (settingsOf(state, key).bandMode ?? "spread") === "spread");
    if (un > 0 && spreadKeys.length) {
      const packBySemester: Record<string, SemesterAllocInfo> = {};
      semesterKeys.forEach((key) => {
        if (!spreadKeys.includes(key)) {
          packBySemester[key] = ctx.bySemester[key];
          return;
        }
        const s = settingsOf(state, key);
        const mode = "pack";
        packBySemester[key] = {
          cap: s.cap,
          allowOver: s.allowOver,
          common: s.common,
          bandTimes: computeFixedBands({ common: s.common, students: roster.students, numTimes, mode }).bandTimes,
          ownTimes: totalTimes(s.numElectiveTimes, s.common),
        };
      });
      const packCtx: AllocContext = { ...ctx, bySemester: packBySemester };
      const packRes = optimize(packCtx, state.sections, 2000, Math.random, state.placement);
      const packUn = packRes.assign.unassigned.reduce((a, u) => a + u.length, 0);
      if (packUn < un) {
        patch((g) => ({
          ...g,
          placement: packRes.placement,
          settingsBySemester: {
            ...g.settingsBySemester,
            ...Object.fromEntries(spreadKeys.map((key) => [key, { ...settingsOf(g, key), bandMode: "pack" as const }])),
          },
        }));
        info(`최적화 완료 [${scope}] (${packRes.iter}회 탐색, 미배정 ${packUn}명 — 반 고정 공통과목을 조금 더 뭉쳐 배치했습니다)`);
        return;
      }
    }

    patch((g) => ({ ...g, placement: res.placement }));
    info(`최적화 완료 [${scope}] (${res.iter}회 탐색, 미배정 ${un}명)`);
  }, [ctx, state, numTimes, semesterKeys, patch, info, err]);

  const resetPlacement = useCallback(() => {
    if (state.confirmed) {
      err("확정 상태입니다.");
      return;
    }
    patch((g) => ({ ...g, placement: g.roster ? g.roster.subjects.map(() => []) : [] }));
    info("초기화되었습니다.");
  }, [patch, state.confirmed, info, err]);

  const setConfirmed = useCallback(
    (v: boolean) => {
      if (v && !assign) {
        err("배정 결과가 없습니다.");
        return;
      }
      patch((g) => ({ ...g, confirmed: v }));
      info(v ? "확정되었습니다." : "확정이 취소되었습니다.");
    },
    [patch, assign, info, err],
  );

  // ---------- 공통과목 (학기별) ----------
  const applySemesterCommon = useCallback(
    (key: string, mut: (s: SemesterSettings) => SemesterSettings) =>
      patch((g) => {
        if (!g.roster) return g;
        const next = mut(g.settingsBySemester[key] ?? defaultSemesterSettings());
        const nt = totalTimes(next.numElectiveTimes, next.common);
        const placement = g.placement.map((p, idx) =>
          semesterKeyOf(g.roster!.subjects[idx]) === key ? p.filter((t) => t < nt) : p,
        );
        return { ...g, settingsBySemester: { ...g.settingsBySemester, [key]: next }, placement };
      }),
    [patch],
  );

  const setCommonOn = useCallback(
    (key: string, v: boolean) => {
      if (state.confirmed) return err("확정 상태입니다.");
      applySemesterCommon(key, (s) => ({ ...s, common: { ...s.common, on: v } }));
    },
    [state.confirmed, applySemesterCommon, err],
  );
  const setCommonHours = useCallback(
    (key: string, n: number) => {
      if (state.confirmed) return err("확정 상태입니다.");
      applySemesterCommon(key, (s) => ({ ...s, common: autoPackBands({ ...s.common, hours: Math.max(1, n || 1) }) }));
    },
    [state.confirmed, applySemesterCommon, err],
  );
  // 이름 표기만 바꾸므로 확정 상태에서도 허용(배정에는 영향 없음)
  const setCommonJoiner = useCallback(
    (key: string, joiner: string) => applySemesterCommon(key, (s) => ({ ...s, common: { ...s.common, joiner } })),
    [applySemesterCommon],
  );
  const updateCommonSubject = useCallback(
    (key: string, i: number, p: Partial<CommonSubject>) => {
      if (state.confirmed) return err("확정 상태입니다.");
      applySemesterCommon(key, (s) => ({
        ...s,
        common: { ...s.common, subjects: s.common.subjects.map((sub, j) => (j === i ? { ...sub, ...p } : sub)) },
      }));
    },
    [state.confirmed, applySemesterCommon, err],
  );
  const addCommonSubject = useCallback(
    (key: string) => {
      if (state.confirmed) return err("확정 상태입니다.");
      const classCount = state.roster
        ? new Set(state.roster.students.map((s) => s.classNum || s.id.slice(0, -2))).size
        : 1;
      applySemesterCommon(key, (s) => ({
        ...s,
        common: autoPackBands({
          ...s.common,
          subjects: [...s.common.subjects, { name: "새 공통과목", credits: 1, teachers: Math.max(1, classCount), band: 0 }],
        }),
      }));
    },
    [state.confirmed, state.roster, applySemesterCommon, err],
  );
  const removeCommonSubject = useCallback(
    (key: string, i: number) => {
      if (state.confirmed) return err("확정 상태입니다.");
      applySemesterCommon(key, (s) => ({
        ...s,
        common: autoPackBands({ ...s.common, subjects: s.common.subjects.filter((_, j) => j !== i) }),
      }));
    },
    [state.confirmed, applySemesterCommon, err],
  );
  const packCommon = useCallback(
    (key: string) => {
      if (state.confirmed) return err("확정 상태입니다.");
      applySemesterCommon(key, (s) => ({ ...s, common: autoPackBands(s.common) }));
    },
    [state.confirmed, applySemesterCommon, err],
  );

  // ---------- 저장 ----------
  const getBackup = useCallback((): GradeMap => grades, [grades]);
  const loadBackup = useCallback((obj: unknown) => {
    if (!obj || typeof obj !== "object") return;
    const incoming = obj as Partial<GradeMap>;
    setGrades(() => {
      const next = freshGradeMap();
      for (const gk of ALL_GRADE_KEYS) {
        const v = incoming[gk];
        if (v && typeof v === "object") next[gk] = { ...emptyGradeState(), ...v };
      }
      return next;
    });
  }, []);

  return {
    activeGrade,
    setActiveGrade,
    state,
    message,
    clearMessage: () => setMessage(null),
    semesterKeys,
    settingsOf: (key: string) => settingsOf(state, key),
    numTimes,
    bandError,
    assign,
    studentAssign,
    ctx,
    perTime,
    totals,
    setRawText,
    loadFromPaste,
    loadFromMain,
    updateIdsFromMain,
    idChoices,
    setIdGrade,
    idsFor,
    loadSampleText,
    setCap,
    setAllowOver,
    setStartLetter,
    setNumElectiveTimes,
    toggleSelected,
    toggleGroup,
    setGroupTimes,
    toggleSemester,
    setSection,
    toggleFixedCap,
    setFixedCap,
    setRoomPin,
    toggleCell,
    runOptimize,
    resetPlacement,
    setConfirmed,
    setCommonOn,
    setCommonHours,
    setCommonJoiner,
    updateCommonSubject,
    addCommonSubject,
    removeCommonSubject,
    packCommon,
    getBackup,
    loadBackup,
  };
}
