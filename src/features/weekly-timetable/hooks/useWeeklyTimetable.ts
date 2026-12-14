"use client";

// 요일·교시 배치 탭의 상태. 이 탭이 쓰는 저장소는 "weekly.year" 하나(작업 학년도마다 하나 — 저장하기/불러오기 파일에 자동 포함).
// 다른 탭의 자료(편성표·선택과목 변경의 타임별 시간표·타임 배정 설정)는 읽기만 합니다.

import { useCallback, useMemo, useState } from "react";
import type { GradeKey } from "../../../types";
import { useYearData } from "../../year-data/YearDataContext";
import { useCohortState } from "../../year-data/useCohortState";
import { CHANGE_OFFSETS, GRADE_OFFSETS } from "../../year-data/lib/cohortStore";
import { autoClassCounts } from "../../year-data/lib/classCount";
import { changeStoreName } from "../../change-survey/lib/semester";
import type { ChangeGradeKey, TimetableGradeData } from "../../change-survey/types";
import { emptyGradeState, type SemesterSettings, type TimeAllocGradeState } from "../../time-allocation/types";
import { applyFixed, bandTimeMap, buildUnits, norm, parseCustomTime, precheck, splitUnits, teacherLoads, wholeGradeElectives, type Issue, type UnitSources, type TimetableSource } from "../lib/units";
import { defaultYearState, forSem, withDefaults, withSem, type Grade, type Sem, type SemSettings, type WeeklyYearState } from "../types";

// 학년 자리 하나("y")에 offset 0 → 작업 학년도마다 값 하나
const YEAR_OFFSETS = { y: 0 } as const;
const GRADE_OF: Record<GradeKey, Grade> = { pre1: 1, grade1: 2, grade2: 3 };
const CHANGE_GRADE: Record<ChangeGradeKey, Grade> = { grade2: 2, grade3: 3 };
const noSlots = (): string[] => [];

export function useWeeklyTimetable() {
  const { designatedSubjects, selectedSubjectHours, roster, workYear } = useYearData();
  const [view, setView] = useCohortState<"y", WeeklyYearState>("weekly.year", YEAR_OFFSETS, () => defaultYearState());
  // 고른 학기 하나만 다룬다(①~⑦ 모두). 주간 틀·교사 제한·원칙은 학기마다 따로 저장(types.ts forSem/withSem)
  const [sem, setSem] = useState<Sem>(1);
  // 옛 저장값에 새 항목이 없을 수 있어 기본값 위에 덮는다
  const raw = useMemo<WeeklyYearState>(() => withDefaults(view.y), [view.y]);
  const state = useMemo(() => forSem(raw, sem), [raw, sem]);
  const update = useCallback(
    (fn: (s: WeeklyYearState) => WeeklyYearState) =>
      setView((v) => {
        const y = withDefaults(v.y);
        return { y: withSem(y, sem, fn(forSem(y, sem))) };
      }),
    [setView, sem],
  );
  const otherSem: Sem = sem === 1 ? 2 : 1;
  /** 다른 학기의 설정(keys)을 이 학기로 가져옴 */
  const copyFromOther = useCallback(
    (keys: (keyof SemSettings)[]) =>
      setView((v) => {
        const y = withDefaults(v.y);
        const from = forSem(y, otherSem);
        const cur = forSem(y, sem);
        return { y: withSem(y, sem, { ...cur, ...Object.fromEntries(keys.map((k) => [k, structuredClone(from[k])])) }) };
      }),
    [setView, sem, otherSem],
  );

  const [tt1] = useCohortState<ChangeGradeKey, TimetableGradeData>(changeStoreName("s1", "timetableData"), CHANGE_OFFSETS, {});
  const [tt2] = useCohortState<ChangeGradeKey, TimetableGradeData>(changeStoreName("s2", "timetableData"), CHANGE_OFFSETS, {});
  const [sl1] = useCohortState<ChangeGradeKey, string[]>(changeStoreName("s1", "timeSlots"), CHANGE_OFFSETS, noSlots);
  const [sl2] = useCohortState<ChangeGradeKey, string[]>(changeStoreName("s2", "timeSlots"), CHANGE_OFFSETS, noSlots);
  const [alloc] = useCohortState<GradeKey, TimeAllocGradeState>("timeAlloc.grades", GRADE_OFFSETS, () => emptyGradeState());

  const autoClasses = useMemo(() => {
    const a = autoClassCounts(roster, workYear);
    return { 1: undefined, 2: a.grade1?.count, 3: a.grade2?.count } as Record<Grade, number | undefined>;
  }, [roster, workYear]);
  const classes = useMemo<Record<Grade, number>>(
    () => ({ 1: state.classes[1] ?? autoClasses[1] ?? 8, 2: state.classes[2] ?? autoClasses[2] ?? 8, 3: state.classes[3] ?? autoClasses[3] ?? 8 }),
    [state.classes, autoClasses],
  );

  const { units: baseUnits, bandWrong, customIssues } = useMemo(() => {
    const designated = { 1: designatedSubjects.pre1, 2: designatedSubjects.grade1, 3: designatedSubjects.grade2 };
    const categoryOf = new Map<string, string>();
    for (const g of Object.keys(GRADE_OF) as GradeKey[])
      for (const x of [...designatedSubjects[g], ...selectedSubjectHours[g]]) categoryOf.set(norm(x.subject), x.detailedCategory);

    const timetables: TimetableSource[] = [];
    for (const [sem, tt, sl] of [[1, tt1, sl1], [2, tt2, sl2]] as const)
      for (const g of Object.keys(CHANGE_GRADE) as ChangeGradeKey[]) {
        const data = tt[g];
        if (data && Object.keys(data).length) timetables.push({ grade: CHANGE_GRADE[g], sem, slots: sl[g]?.length ? sl[g] : Object.keys(data), data });
      }

    // 타임 배정 설정은 그 학년을 실제로 배정했을 때(과목이 있을 때)만 쓴다 — 안 쓴 학년의 기본 설정("3학점 과목" 등)이 섞이지 않게
    const settings = {} as Record<Grade, Partial<Record<Sem, SemesterSettings>>>;
    const bandTime: NonNullable<UnitSources["bandTime"]> = {};
    const bandWrong: string[] = [];
    for (const g of Object.keys(GRADE_OF) as GradeKey[]) {
      const s = alloc[g];
      const by = s?.roster?.subjects?.length ? s.settingsBySemester ?? {} : {};
      settings[GRADE_OF[g]] = { 1: by["1학기"] ?? by.__all__, 2: by["2학기"] ?? by.__all__ };
      if (!s?.roster?.subjects?.length) continue;
      { // 고른 학기만
        const key = by[`${sem}학기`] ? `${sem}학기` : by.__all__ ? "__all__" : "";
        if (!key || !settings[GRADE_OF[g]][sem]?.common?.on) continue;
        const r = bandTimeMap(s, key, GRADE_OF[g]);
        (bandTime[GRADE_OF[g]] ??= {})[sem] = r.map;
        bandWrong.push(...[...new Set(r.wrongGrade)].map((k) => `${GRADE_OF[g]}학년 ${sem}학기 반 키 ${k}`));
      }
    }
    const wholeGrade = { 1: wholeGradeElectives(alloc.pre1), 2: wholeGradeElectives(alloc.grade1), 3: wholeGradeElectives(alloc.grade2) };
    const selectedHours = { 1: selectedSubjectHours.pre1, 2: selectedSubjectHours.grade1, 3: selectedSubjectHours.grade2 };
    // 직접 만든 타임: 글을 못 읽은 줄, 선택과목 변경 탭의 같은 이름 타임을 대신하는 것
    const customIssues: Issue[] = [];
    for (const ct of state.customTimes.filter((c) => c.sem === sem)) {
      customIssues.push(...parseCustomTime(ct).errors.map((text) => ({ level: "불가" as const, text })));
      if (timetables.some((t) => t.grade === ct.grade && t.sem === ct.sem && t.slots.includes(ct.time.trim())))
        customIssues.push({ level: "정보", text: `${ct.grade}학년 ${ct.sem}학기 ${ct.time}타임: 선택과목 변경 탭의 같은 이름 타임 대신 ② 직접 만든 타임을 씀` });
    }
    const units = buildUnits({ designated, categoryOf, classes, timetables, settings, cross: state.cross, excluded: state.excluded, extra: state.extraSubjects, customTimes: state.customTimes, bandTime, wholeGrade, selectedHours });
    return { units, bandWrong, customIssues };
  }, [designatedSubjects, selectedSubjectHours, tt1, tt2, sl1, sl2, alloc, classes, state.cross, state.excluded, state.extraSubjects, state.customTimes, sem]);

  // 고정 칸 내용(공강·과목 지정)을 반영한 수업 목록
  const { frame, classFixed, fixedSpec, classFixedSpec, fixedSubjects } = state;
  const units = useMemo(
    () => applyFixed(baseUnits.filter((u) => u.sem === sem), { frame, classFixed, fixedSpec, classFixedSpec, fixedSubjects }, classes),
    [baseUnits, sem, frame, classFixed, fixedSpec, classFixedSpec, fixedSubjects, classes],
  );

  // 분담 수업("김교사 2, 이교사 1")을 교사마다 나눈 목록 — 점검·계산·검사·내보내기는 이것을 씀(③ 화면만 나누기 전 units)
  const plan = useMemo(() => {
    const r = splitUnits(units, state.assign);
    return { units: r.units, st: { ...state, assign: r.assign }, issues: r.issues };
  }, [units, state]);

  const issues = useMemo(
    () => {
      const all = [...customIssues, ...plan.issues, ...precheck(plan.units, plan.st, classes), ...bandWrong.map((t) => ({ level: "경고" as const, text: `구획 타임 계산: 학년이 다른 ${t} — 타임 배정 탭 명단의 학번이 어느 해 것인지 확인 필요` }))];
      const order = { 불가: 0, 원칙: 1, 경고: 2, 정보: 3 };
      return all.sort((a, b) => order[a.level] - order[b.level]);
    },
    [plan, classes, bandWrong, customIssues],
  );
  const loads = useMemo(() => teacherLoads(plan.units, plan.st.assign), [plan]);
  const teachers = useMemo(() => [...new Set([...loads.map((l) => l.teacher), ...Object.keys(state.limits)])].sort((a, b) => a.localeCompare(b, "ko")), [loads, state.limits]);

  return { state, update, sem, setSem, otherSem, copyFromOther, units, plan, issues, loads, teachers, classes, autoClasses, designatedSubjects, workYear };
}

export type WeeklyApi = ReturnType<typeof useWeeklyTimetable>;
