// 수업 목록 만들기 + 배치 전 점검(필요조건). 순수 함수만 — 화면·저장과 무관.
// 수업 목록 = 편성표 지정 과목 × 반 + 교차이수(A↔B) + 타임 배정의 구획 과목 + 선택과목 변경 탭의 타임별 시간표 칸.

import type { DesignatedSubject, SelectedSubjectHours } from "../../../types";
import { defaultSemesterSettings, semesterKeyOf, type SemesterSettings, type TimeAllocGradeState } from "../../time-allocation/types";
import { bandList, computeFixedBands, totalTimes } from "../../time-allocation/lib/bands";
import { timeLabel } from "../../time-allocation/lib/studentRows";
import { GONGGANG, fixedAllows, fixedOf, frameSlots, limitOf, notClassVisit, sameTimeKey, specOf, type CustomTime, type ExtraSubject, type FixedSt, type Grade, type Sem, type Unit, type WeeklyYearState } from "../types";

export const norm = (s: string) => s.replace(/\s/g, "").replace(/\d+$/, "");

export interface TimetableSource {
  grade: Grade;
  sem: Sem;
  slots: string[];
  data: Record<string, Record<string, { subject: string; teacher: string }>>;
}

export interface UnitSources {
  designated: Record<Grade, DesignatedSubject[]>;
  /** 과목 → 교과(군). 편성표의 지정·선택 과목에서 */
  categoryOf: Map<string, string>;
  classes: Record<Grade, number>;
  timetables: TimetableSource[];
  /** 타임 배정의 학기 설정(구획·타임 시수). 없으면 undefined */
  settings: Record<Grade, Partial<Record<Sem, SemesterSettings>>>;
  cross: Record<string, number[]>;
  excluded: string[];
  /** ② 수업 목록에서 직접 추가한 반 수업. 그 학년에 같은 이름 과목이 이미 있으면 넣지 않음(교사 배정 키가 겹침) */
  extra?: ExtraSubject[];
  /** 이 탭에서 만든 타임(예: G). 선택과목 변경 탭에 같은 이름 타임이 있으면 이것을 씀 */
  customTimes?: CustomTime[];
  /** 학년 전원이 듣는 선택과목(wholeGradeElectives) — 반마다 수업으로 넣음. 시수는 selectedHours(편성표 선택과목)에서 */
  wholeGrade?: Partial<Record<Grade, WholeGrade[]>>;
  selectedHours?: Partial<Record<Grade, SelectedSubjectHours[]>>;
  /** 구획 과목이 반마다 들어가는 타임: 학년 → 학기 → 반 번호 → 구획 과목 이름 → 타임 글자 */
  bandTime?: Partial<Record<Grade, Partial<Record<Sem, BandTimeMap>>>>;
}

export type BandTimeMap = Record<number, Record<string, string>>;
/** sem 0 = 학기 구분 없음(두 학기 모두, 편성표 학점이 있는 학기만) */
export type WholeGrade = { sem: Sem | 0; subject: string };

/**
 * 타임 배정에서 '배정 대상'을 끈 과목 중 택 묶음에 그 과목 하나뿐인 것 = 학년 전원이 듣는 선택과목(예: 2학년 일본어).
 * 이동수업이 아니라 반마다 수업이므로 타임별 시간표에 없음. 묶음에 다른 과목이 있는데 끈 것은 개설 안 한 과목으로 보고 넣지 않음.
 */
export function wholeGradeElectives(s: TimeAllocGradeState | undefined): WholeGrade[] {
  const subs = s?.roster?.subjects ?? [];
  return subs
    .filter((x, i) => s!.selected?.[i] === false && subs.filter((y) => y.group === x.group).length === 1)
    .map((x) => ({ sem: (x.semester === "1학기" ? 1 : x.semester === "2학기" ? 2 : 0) as Sem | 0, subject: x.name.trim() }));
}

/**
 * 타임 배정 탭이 학생 배정에 쓴 "반 → 구획 타임"을 같은 함수(computeFixedBands)·같은 입력으로 다시 계산합니다.
 * 저장되지 않는 값이라 다시 계산하며, 타임 배정 탭 hooks/useTimeAllocation.ts 의 numTimes·bandInfoByKey 와 같은 식입니다.
 * 반 키는 학번 앞자리(예: "307" → 3학년 7반). 학년 자리가 다르면 wrongGrade 로 알려 줍니다(학번이 어느 해 것인지 확인 필요).
 */
export function bandTimeMap(s: TimeAllocGradeState, semKey: string, grade: Grade): { map: BandTimeMap; wrongGrade: string[] } {
  const map: BandTimeMap = {};
  const wrongGrade: string[] = [];
  if (!s.roster?.students?.length) return { map, wrongGrade };
  const set = (k: string) => s.settingsBySemester[k] ?? defaultSemesterSettings();
  const keys = [...new Set(s.roster.subjects.map(semesterKeyOf))].sort();
  const numTimes = Math.max(1, ...keys.map((k) => totalTimes(set(k).numElectiveTimes, set(k).common)));
  const st = set(semKey);
  const { bandTimes } = computeFixedBands({ common: st.common, students: s.roster.students, numTimes, mode: st.bandMode ?? "spread" });
  const bands = bandList(st.common);
  bandTimes.forEach((byClass, bi) => {
    for (const [key, t] of Object.entries(byClass)) {
      if (Number(key[0]) !== grade) wrongGrade.push(key);
      const cls = Number(key.slice(1));
      for (const sub of bands[bi]?.subjects ?? []) (map[cls] ??= {})[sub.name] = timeLabel({ startLetter: s.startLetter ?? 0 }, t);
    }
  });
  return { map, wrongGrade };
}

export const unitKey = (grade: Grade, sem: Sem, subject: string, target: string) => `${grade}|${sem}|${subject}|${target}`;
export const subjectKey = (grade: Grade, sem: Sem, subject: string) => `${grade}|${sem}|${subject}`;

/** 교차이수 짝들(학년별). splitWith 가 없으면(옛 저장 파일) 앞에서부터 두 과목씩 짝 */
export function crossGroups(des: DesignatedSubject[]): string[][] {
  const split = des.filter((d) => d.isSplit);
  const out: string[][] = [];
  const seen = new Set<string>();
  for (let i = 0; i < split.length; i++) {
    const d = split[i];
    if (seen.has(d.subject)) continue;
    const g = d.splitWith?.length ? d.splitWith.filter((s) => split.some((x) => x.subject === s)) : split.slice(i, i + 2).map((x) => x.subject);
    g.forEach((s) => seen.add(s));
    out.push(g);
  }
  return out;
}
export const crossKey = (grade: Grade, group: string[]) => `${grade}|${group.join("↔")}`;
export const defaultFirstHalf = (n: number) => Array.from({ length: Math.floor(n / 2) }, (_, i) => i + 1);

export function buildUnits(src: UnitSources): Unit[] {
  const units: Unit[] = [];
  const excluded = new Set(src.excluded);
  const push = (u: Omit<Unit, "key" | "category"> & { category?: string }) => {
    if (u.hours <= 0 || excluded.has(subjectKey(u.grade, u.sem, u.subject))) return;
    units.push({ ...u, category: u.category ?? src.categoryOf.get(norm(u.subject)) ?? "", key: unitKey(u.grade, u.sem, u.subject, u.target) });
  };

  for (const grade of [1, 2, 3] as Grade[]) {
    const des = src.designated[grade] ?? [];
    const n = src.classes[grade];
    const groups = crossGroups(des);
    for (const sem of [1, 2] as Sem[]) {
      const st = src.settings[grade]?.[sem];
      const common = st?.common?.on ? st.common.subjects.filter((c) => c.credits > 0) : [];
      const usedCommon = new Set<string>();
      const hoursOf = (d: DesignatedSubject) => (sem === 1 ? d.sem1 : d.sem2);
      const bandOf = (k: number, name: string) => src.bandTime?.[grade]?.[sem]?.[k]?.[name];

      for (const d of des.filter((x) => !x.isSplit)) {
        const h = hoursOf(d);
        if (!h) continue;
        // 타임 배정의 구획 과목과 이름이 같거나, 구획 이름이 교과(군)이고 학점이 같으면(예: 체육 ↔ 스포츠 생활2) 그 구획으로 본다
        const c = common.find((c) => !usedCommon.has(c.name) && (norm(c.name) === norm(d.subject) || (c.name === d.detailedCategory && c.credits === h)));
        if (c) usedCommon.add(c.name);
        for (let k = 1; k <= n; k++)
          push({ grade, sem, kind: c ? "구획" : "지정", subject: d.subject, category: d.detailedCategory, target: `${grade}-${k}`, cls: k, hours: h, band: c ? bandOf(k, c.name) : undefined });
      }

      for (const g of groups) {
        const first = src.cross[crossKey(grade, g)] ?? defaultFirstHalf(n);
        for (let k = 1; k <= n; k++) {
          const idx = ((first.includes(k) ? 0 : 1) + (sem - 1)) % g.length;
          const d = des.find((x) => x.subject === g[idx]);
          if (d) push({ grade, sem, kind: "교차이수", subject: d.subject, category: d.detailedCategory, target: `${grade}-${k}`, cls: k, hours: hoursOf(d) });
        }
      }

      for (const c of common.filter((c) => !usedCommon.has(c.name)))
        for (let k = 1; k <= n; k++)
          push({ grade, sem, kind: "구획", subject: c.name, target: `${grade}-${k}`, cls: k, hours: c.credits, band: bandOf(k, c.name), note: "편성표 지정 과목에 이 이름이 없음 — 교과(군) 확인 필요" });

      // 학년 전원이 듣는 선택과목(타임 배정에서 뺀 단독 과목) → 반마다 수업
      for (const w of src.wholeGrade?.[grade] ?? []) {
        if (w.sem && w.sem !== sem) continue;
        if (units.some((u) => u.grade === grade && u.sem === sem && norm(u.subject) === norm(w.subject))) continue;
        const row = src.selectedHours?.[grade]?.find((x) => norm(x.subject) === norm(w.subject));
        const fromPlan = row ? (sem === 1 ? row.sem1 : row.sem2) : 0;
        if (!fromPlan && !w.sem) continue; // 학기 구분 없는 과목은 편성표 학점이 있는 학기에만
        const h = fromPlan || (st?.common?.hours ?? 3);
        const note = fromPlan ? undefined : `편성표 선택과목에서 이 학기 학점을 못 찾아 ${h}시간으로 셈 — 확인 필요`;
        for (let k = 1; k <= n; k++)
          push({ grade, sem, kind: "전원선택", subject: w.subject, category: row?.detailedCategory, target: `${grade}-${k}`, cls: k, hours: h, note });
      }

      // 직접 만든 타임: 칸마다 과목(시간 번호가 있으면 그 시간에 고정). 과목이 타임 전체가 아니면 partial
      const custom = (src.customTimes ?? []).filter((c) => c.grade === grade && c.sem === sem && c.time.trim());
      for (const ct of custom) {
        const time = ct.time.trim();
        for (const { col, room, subjects } of parseCustomTime(ct).cols)
          for (const s of subjects) {
            const part = s.hours < ct.hours;
            push({ grade, sem, kind: "선택", subject: s.teacher, target: `${time}·${col}`, time, col, room, hours: s.hours, timeHours: ct.hours, ...(part ? { partial: true, ...(s.idx ? { hourIdx: s.idx } : {}) } : {}), note: "직접 만든 타임" });
          }
      }
      const customNames = new Set(custom.map((c) => c.time.trim()));

      const tt = src.timetables.find((t) => t.grade === grade && t.sem === sem);
      if (!tt) continue;
      // 시간표 칸에 적힌 구획 이름(예: "논술", "체육/진로")은 위에서 반별로 이미 넣었으므로 건너뛴다
      const commonNames = new Set(common.map((c) => norm(c.name)));
      const isBandCell = (s: string) => s.split(/[+/·,]/).map(norm).filter(Boolean).every((p) => commonNames.has(p));
      const timeHours = st?.common?.hours ?? 3;
      for (const time of tt.slots.filter((t) => !customNames.has(t)))
        for (const [rawCol, cell] of Object.entries(tt.data[time] ?? {})) {
          const subject = (cell?.subject ?? "").trim();
          if (!subject || (commonNames.size && isBandCell(subject))) continue;
          const col = rawCol.replace(/\s*\(.*\)\s*$/, "").trim();
          push({ grade, sem, kind: "선택", subject, target: `${time}·${col}`, time, col, room: rawCol.trim(), hours: timeHours, note: st ? undefined : "타임 시수를 몰라 3시간으로 셈 — 확인 필요" });
        }
    }
  }

  // 같은 학년·학기에 같은 이름이 있으면 그 학기만 넣지 않음(교사 배정 키 학년|학기|과목|반이 겹침). 다른 학기는 넣음(예: 3학년 2학기 구획 진로 + 1학기 직접 추가 진로)
  const taken = new Set(units.map((u) => `${u.grade}|${u.sem}|${norm(u.subject)}`));
  for (const x of src.extra ?? []) {
    const name = x.subject.trim();
    if (!name || name === GONGGANG) continue;
    const n = src.classes[x.grade];
    const cls = x.classes.length ? x.classes.filter((k) => k >= 1 && k <= n) : Array.from({ length: n }, (_, i) => i + 1);
    for (const sem of [1, 2] as Sem[])
      if (!taken.has(`${x.grade}|${sem}|${norm(name)}`)) for (const k of cls) push({ grade: x.grade, sem, kind: "추가", subject: name, category: x.category.trim() || undefined, target: `${x.grade}-${k}`, cls: k, hours: x.hours[sem] ?? 0 });
  }
  return units;
}

/**
 * ② 수업 직접 추가 한 건을 고른 학년마다 하나씩 만든다(전 학년 = [1,2,3]).
 * 그 학년에 같은 이름이 이미 있으면(시수를 넣은 학기의 다른 수업, 또는 직접 추가) 건너뛴다.
 * units = 지금 고른 학기의 수업 목록
 */
export function makeExtras(grades: Grade[], input: Omit<ExtraSubject, "id" | "grade">, units: Unit[], extras: ExtraSubject[], id: string) {
  const key = (s: string) => s.replace(/\s/g, "");
  const nm = key(input.subject);
  const has = (g: Grade) =>
    units.some((u) => u.grade === g && u.kind !== "추가" && (input.hours[u.sem] ?? 0) > 0 && key(u.subject) === nm) ||
    extras.some((x) => x.grade === g && key(x.subject) === nm);
  return {
    added: grades.filter((g) => !has(g)).map((g): ExtraSubject => ({ ...input, id: grades.length > 1 ? `${id}-${g}` : id, grade: g })),
    skipped: grades.filter(has),
  };
}

/**
 * 고정 칸 내용을 수업 목록에 반영: 공강 칸 → 반마다 "공강" 수업(시수 = 공강 칸 수, 칸 고정),
 * 과목 지정 칸 → 그 반 그 과목 수업의 pin 에 칸 추가. 이 학기에 그 과목이 없으면 그 칸은 비게 됨(precheck 가 알려 줌).
 */
export function applyFixed(units: Unit[], st: FixedSt, classes: Record<Grade, number>): Unit[] {
  const out = units.map((u) => ({ ...u }));
  for (const grade of [1, 2, 3] as Grade[])
    for (const sem of [1, 2] as Sem[]) {
      if (!out.some((u) => u.grade === grade && u.sem === sem && u.cls)) continue;
      for (let k = 1; k <= classes[grade]; k++) {
        const gong: string[] = [];
        for (const s of fixedOf(st, grade, k)) {
          const sp = specOf(st, grade, k, s);
          if (sp.kind === "공강") gong.push(s);
          if (sp.kind === "과목") {
            const u = out.find((x) => x.grade === grade && x.sem === sem && x.cls === k && !x.band && x.subject === sp.subject);
            if (u) u.pin = [...(u.pin ?? []), s];
          }
        }
        if (gong.length) {
          const target = `${grade}-${k}`;
          out.push({ key: unitKey(grade, sem, GONGGANG, target), grade, sem, kind: "공강", subject: GONGGANG, category: "", target, cls: k, hours: gong.length, pin: gong });
        }
      }
    }
  return out;
}

export interface Issue {
  level: "불가" | "원칙" | "경고" | "정보";
  text: string;
}
export interface Share {
  teacher: string; // 교사(타임 직접 만들기에서는 과목)
  hours: number;
  idx?: number[]; // 시간 번호(0부터). "김교사 A1·A2" → [0,1]
}
export const hourLabel = (time: string, idx: number[]) => idx.map((i) => `${time}${i + 1}`).join("·");
export interface ShareOpts {
  time?: string; // 타임 수업이면 그 타임 이름 — 시간 번호(A1·A2)를 쓸 수 있음
  allowed?: number[]; // 쓸 수 있는 시간 번호(없으면 0 ~ hours-1)
  what?: string; // 글에 나오는 이름의 종류("교사" / "과목")
}
/**
 * 교사 칸 글 → 분담. "김교사 2, 이교사 1" · "김교사(2)/이교사" · "김교사 2 + 이교사 2" · "김교사 A1·A2, 이교사 A3·A4".
 * 시간 수는 이름 뒤에 띄어 쓰거나 괄호로(붙여 쓴 "강사2"는 이름). 시간을 안 적은 교사는 1명까지 — 남은 시간을 맡음.
 * 시간 번호(압핀의 A1·A2)를 적으면 그 수(시간)만큼 맡고, 계산은 그 번호 시간에 놓음. 적으려면 모든 교사가 적어야 함.
 */
export function parseShares(text: string, hours: number, o: ShareOpts = {}): { shares: Share[]; error?: string } {
  const what = o.what ?? "교사";
  const parts = text.split(/[,/+]/).map((s) => s.trim()).filter(Boolean);
  const shares: Share[] = [];
  for (const p of parts) {
    const lab = /^(.+?)\s+([A-Za-z]+\d+(?:\s*[·.\s]\s*[A-Za-z]+\d+)*)$/.exec(p);
    if (lab) {
      const labels = lab[2].match(/[A-Za-z]+\d+/g)!;
      if (!o.time) return { shares: [], error: `반 수업에는 시간 번호(${labels[0]})를 쓸 수 없음` };
      const wrong = labels.find((l) => l.replace(/\d+$/, "").toUpperCase() !== o.time!.toUpperCase());
      if (wrong) return { shares: [], error: `${wrong}: 이 수업의 타임(${o.time})이 아님` };
      shares.push({ teacher: lab[1].trim(), hours: labels.length, idx: labels.map((l) => Number(l.match(/\d+$/)![0]) - 1) });
      continue;
    }
    const m = /^(.+?)(?:\s+|\s*\()(\d+)\s*(?:시간)?\s*\)?$/.exec(p);
    shares.push(m ? { teacher: m[1].trim(), hours: Number(m[2]) } : { teacher: p, hours: 0 });
  }
  const withIdx = shares.filter((s) => s.idx);
  if (withIdx.length) {
    if (withIdx.length < shares.length) return { shares: [], error: `시간 번호를 적은 ${what}와 안 적은 ${what}가 섞여 있음` };
    const all = withIdx.flatMap((s) => s.idx!);
    if (new Set(all).size < all.length) return { shares: [], error: "같은 시간 번호가 두 번 적혀 있음" };
    const allowed = o.allowed ?? Array.from({ length: hours }, (_, i) => i);
    const out = all.find((i) => !allowed.includes(i));
    if (out !== undefined) return { shares: [], error: `${o.time}${out + 1}: 이 수업 시간(${hourLabel(o.time!, allowed)}) 밖` };
  }
  if (shares.length <= 1) {
    if (shares[0]?.hours && shares[0].hours !== hours) return { shares: [], error: `${shares[0].hours}시간만 적혀 있음(수업은 ${hours}시간)` };
    return { shares: shares.map((s) => ({ ...s, hours })) };
  }
  if (new Set(shares.map((s) => s.teacher)).size < shares.length) return { shares: [], error: `같은 ${what}가 두 번 적혀 있음` };
  const blank = shares.filter((s) => !s.hours);
  if (blank.length > 1) return { shares: [], error: `시간을 안 적은 ${what}가 ${what === "교사" ? "두 명" : "두 개"} 이상` };
  const sum = shares.reduce((a, s) => a + s.hours, 0);
  if (blank.length) {
    if (sum >= hours) return { shares: [], error: `적은 시간 합 ${sum} — ${blank[0].teacher}에게 남는 시간이 없음(수업은 ${hours}시간)` };
    blank[0].hours = hours - sum;
  } else if (sum !== hours) return { shares: [], error: `나눈 시간 합 ${sum} ≠ 수업 ${hours}시간` };
  return { shares };
}

/** 수업 하나의 교사 칸 읽기(③ 화면과 계산이 같은 규칙을 쓰도록) */
export const unitShares = (u: Unit, text: string) =>
  parseShares(text, u.hours, u.time ? { time: u.time, allowed: u.hourIdx ?? Array.from({ length: u.timeHours ?? u.hours }, (_, i) => i) } : {});

/** 직접 만든 타임 읽기: 한 줄 = 칸 하나. "3-1: 논리학 G1·G2, 스포츠 G3" 또는 엑셀에서 붙인 "3-1⇥논리학 2⇥논술 1" */
export function parseCustomTime(ct: CustomTime): { cols: { col: string; room: string; subjects: Share[] }[]; errors: string[] } {
  const cols: { col: string; room: string; subjects: Share[] }[] = [];
  const errors: string[] = [];
  const name = `${ct.grade}학년 ${ct.sem}학기 ${ct.time}타임`;
  if (!ct.time.trim()) errors.push(`${name}: 타임 이름이 비어 있음`);
  if (!(ct.hours >= 1)) errors.push(`${name}: 타임 시수가 없음`);
  for (const line of ct.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    let room = "";
    let rest = "";
    if (line.includes("\t")) {
      const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
      [room, rest] = [cells[0] ?? "", cells.slice(1).join(", ")];
    } else {
      const m = /^(.+?)\s*:\s*(.+)$/.exec(line);
      if (m) [room, rest] = [m[1], m[2]];
    }
    if (!room || !rest) {
      errors.push(`${name} "${line}": "칸: 과목 시간, 과목 시간" 모양이 아님`);
      continue;
    }
    const col = room.replace(/\s*\(.*\)\s*$/, "").trim();
    if (cols.some((c) => c.col === col)) {
      errors.push(`${name} ${col}: 같은 칸이 두 번 적혀 있음`);
      continue;
    }
    const { shares, error } = parseShares(rest, ct.hours, { time: ct.time.trim(), what: "과목" });
    if (error) errors.push(`${name} ${col}: ${error}`);
    else cols.push({ col, room, subjects: shares });
  }
  return { cols, errors };
}

/**
 * 분담 수업을 교사마다 수업 하나로 나눈다(계산·검사·내보내기는 이 목록을 씀. ③ 화면은 나누기 전 목록).
 * 나뉜 수업의 키는 `${원래 키}#${교사}`. 교사가 한 명이면 원래 수업·키 그대로(예전 결과가 계속 맞음).
 * 선택 수업이 나뉘면 partial — 타임의 몇 시간만 쓰고, 어느 시간인지는 계산기가 고름.
 */
export function splitUnits(units: Unit[], assign: Record<string, string>): { units: Unit[]; assign: Record<string, string>; issues: Issue[] } {
  const out: Unit[] = [];
  const a: Record<string, string> = {};
  const issues: Issue[] = [];
  for (const u of units) {
    const raw = assign[u.key]?.trim() ?? "";
    const { shares, error } = unitShares(u, raw);
    if (error) issues.push({ level: "불가", text: `${u.grade}학년 ${u.sem}학기 ${u.subject} ${u.target}: 교사 칸 "${raw}" — ${error}` });
    if (shares.length <= 1) {
      // 한 교사가 시간 번호를 적었고 타임 일부만 쓰는 수업이면 그 번호에 고정
      out.push(shares[0]?.idx && u.partial ? { ...u, hourIdx: shares[0].idx } : u);
      if (shares[0]) a[u.key] = shares[0].teacher;
      continue;
    }
    let p = 0;
    for (const s of shares) {
      const key = `${u.key}#${s.teacher}`;
      const idx = s.idx ?? u.hourIdx?.slice(p, p + s.hours);
      out.push({ ...u, key, hours: s.hours, ...(u.pin ? { pin: u.pin.slice(p, p + s.hours) } : {}), ...(u.time ? { partial: true, timeHours: u.timeHours ?? u.hours, ...(idx ? { hourIdx: idx } : {}) } : {}) });
      a[key] = s.teacher;
      p += s.hours;
    }
  }
  return { units: out, assign: a, issues };
}

export interface TeacherLoad {
  teacher: string;
  hours: Record<Sem, number>;
  grades: Grade[];
  categories: string[];
}

/**
 * ③ 교사 배정 목록·엑셀 양식 순서: 학년 → 학기 → 교과(군) → 과목 → 대상.
 * 교과(군)·과목은 목록에 처음 나온 순서(= 편성표 순서, 편성표 지정 과목이 먼저 만들어지므로).
 * 교과(군)이 빈 수업(모름)과 공강은 뒤로. 대상은 숫자 크기대로(1-2 < 1-10, A·3-2 < A·3-10).
 */
export function sortForAssign(units: Unit[]): Unit[] {
  const catRank = new Map<string, number>(), subRank = new Map<string, number>();
  for (const u of units) {
    if (u.category && !catRank.has(u.category)) catRank.set(u.category, catRank.size);
    if (!subRank.has(u.subject)) subRank.set(u.subject, subRank.size);
  }
  const cat = (u: Unit) => (u.kind === "공강" ? 1e6 + 1 : u.category ? catRank.get(u.category)! : 1e6);
  return [...units].sort((a, b) => a.grade - b.grade || a.sem - b.sem || cat(a) - cat(b) || subRank.get(a.subject)! - subRank.get(b.subject)! || a.target.localeCompare(b.target, "ko", { numeric: true }));
}

export function teacherLoads(units: Unit[], assign: Record<string, string>): TeacherLoad[] {
  const m = new Map<string, TeacherLoad>();
  for (const u of units) {
    const t = assign[u.key]?.trim();
    if (!t) continue;
    const l = m.get(t) ?? { teacher: t, hours: { 1: 0, 2: 0 }, grades: [], categories: [] };
    l.hours[u.sem] += u.hours;
    if (!l.grades.includes(u.grade)) l.grades.push(u.grade);
    if (u.category && !l.categories.includes(u.category)) l.categories.push(u.category);
    m.set(t, l);
  }
  return [...m.values()].map((l) => ({ ...l, grades: l.grades.sort() })).sort((a, b) => a.teacher.localeCompare(b.teacher, "ko"));
}

/** 반 하나가 쓸 수 있는 칸: 고정 칸이 아니거나, 그 고정 칸 내용이 이 과목을 받아 주면 */
export function usableSlots(st: WeeklyYearState, grade: Grade, cls: number, subject: string): string[] {
  const fixed = new Set(fixedOf(st, grade, cls));
  return frameSlots(st.frame).filter((s) => !fixed.has(s) || fixedAllows(st, grade, cls, s, subject));
}

/** 학년 전체가 함께 쓰는 타임이 놓일 수 있는 칸: 그 학년 어느 반에서도 고정 칸이 아닌 칸 */
export function gradeSlots(st: WeeklyYearState, grade: Grade, nClasses: number): string[] {
  const fixed = new Set(Array.from({ length: nClasses }, (_, i) => fixedOf(st, grade, i + 1)).flat());
  return frameSlots(st.frame).filter((s) => !fixed.has(s));
}

/** 배치 전에 숫자로 확인할 수 있는 문제들(필요조건). 배치를 해 봐야 아는 것(3연강 등)은 여기서 못 본다 */
export function precheck(units: Unit[], st: WeeklyYearState, classes: Record<Grade, number>): Issue[] {
  const issues: Issue[] = [];
  const dayOf = (s: string) => s.replace(/\d+$/, "");
  const timesOf = (grade: Grade, sem: Sem) => [...new Set(units.filter((u) => u.grade === grade && u.sem === sem && u.time).map((u) => u.time!))];
  // 타임마다 시수가 다를 수 있음(예: 3학년 A~F 4시간, G 5시간)
  const th = new Map<string, number>();
  for (const u of units) if (u.time) th.set(`${u.grade}|${u.sem}|${u.time}`, Math.max(th.get(`${u.grade}|${u.sem}|${u.time}`) ?? 0, u.timeHours ?? u.hours));
  const hoursOfTime = (grade: Grade, sem: Sem, time: string) => th.get(`${grade}|${sem}|${time}`) ?? 0;
  const timesHours = (grade: Grade, sem: Sem) => timesOf(grade, sem).reduce((a, T) => a + hoursOfTime(grade, sem, T), 0);

  // 1) 반(학급) 주당 시수 vs 쓸 수 있는 칸
  for (const grade of [1, 2, 3] as Grade[])
    for (const sem of [1, 2] as Sem[]) {
      const us = units.filter((u) => u.grade === grade && u.sem === sem);
      if (!us.length) continue;
      const times = timesOf(grade, sem);
      const busy = timesHours(grade, sem);
      const common = gradeSlots(st, grade, classes[grade]);
      if (busy > common.length)
        issues.push({ level: "불가", text: `${grade}학년 ${sem}학기: 타임 ${times.length}개 ${busy}시간 > 모든 반이 비어 있는 칸 ${common.length}개` });
      const noBand = us.filter((u) => u.cls && u.kind === "구획" && times.length && !u.band);
      if (noBand.length) issues.push({ level: "경고", text: `${grade}학년 ${sem}학기: 구획 ${[...new Set(noBand.map((u) => u.subject))].join("·")}이 들어갈 타임을 모름(타임 배정 탭의 학생 명단 확인) — 반 수업으로 계산` });
      const empty: number[] = [];
      const missingPin = new Map<string, number[]>(); // "수6 체육" → 그 과목이 이 학기에 없는 반들
      for (const c of [...new Set(us.filter((u) => u.cls).map((u) => u.cls!))]) {
        const own = us.filter((u) => u.cls === c && !u.band);
        const pinOf = (u: Unit) => Math.min(u.pin?.length ?? 0, u.hours);
        const hours = own.reduce((a, u) => a + u.hours, 0) + busy;
        const pinned = own.reduce((a, u) => a + pinOf(u), 0); // 공강·과목 지정으로 자리가 정해진 시간
        const okHours = own.filter((u) => st.fixedSubjects.includes(u.subject)).reduce((a, u) => a + u.hours - pinOf(u), 0);
        const fixedList = fixedOf(st, grade, c);
        const fixed = new Set(fixedList);
        const open = fixedList.filter((s) => specOf(st, grade, c, s).kind === "비움").length; // 내용을 정하지 않은 고정 칸
        const normal = frameSlots(st.frame).filter((s) => !fixed.has(s)).length;
        const rest = hours - pinned;
        if (rest - okHours > normal) issues.push({ level: "불가", text: `${grade}-${c}반 ${sem}학기: 고정 칸에 못 들어가는 수업 ${rest - okHours}시간 > 고정 칸 아닌 칸 ${normal}개` });
        else if (rest > normal + open) issues.push({ level: "불가", text: `${grade}-${c}반 ${sem}학기: 자리가 정해지지 않은 수업 ${rest}시간 > 쓸 수 있는 칸 ${normal + open}개(고정 칸 중 창체·공강·과목 지정 칸 제외)` });
        else empty.push(normal + Math.min(open, okHours) - rest);
        for (const u of own) if ((u.pin?.length ?? 0) > u.hours) issues.push({ level: "불가", text: `${grade}-${c}반 ${sem}학기: ${u.subject} 지정 칸 ${u.pin!.length}개 > 시수 ${u.hours}시간` });
        const cso = st.principles.classSubjectOnce;
        if (cso?.on) {
          const bySubj = new Map<string, number>(); // 나눠 맡은 수업도 과목 하나로
          for (const u of own) bySubj.set(u.subject, (bySubj.get(u.subject) ?? 0) + u.hours);
          for (const [sub, hh] of bySubj)
            if (hh > st.frame.days.length) issues.push({ level: cso.must ? "불가" : "원칙", text: `${grade}-${c}반 ${sem}학기: ${sub} 주 ${hh}시간 > ${st.frame.days.length}일 → '같은 과목 하루 한 번'을 지킬 수 없음` });
        }
        for (const s of fixedList) {
          const sp = specOf(st, grade, c, s);
          if (sp.kind === "과목" && !own.some((u) => u.subject === sp.subject)) missingPin.set(`${s} ${sp.subject}`, [...(missingPin.get(`${s} ${sp.subject}`) ?? []), c]);
        }
      }
      for (const [k, cs] of missingPin)
        issues.push({ level: "경고", text: `${grade}학년 ${sem}학기 ${k}: ${cs.join("·")}반에는 이 학기에 그 과목(반 수업)이 없어 그 칸은 비게 됨` });
      const noGong = us.filter((u) => u.kind === "공강" && !st.assign[u.key]?.trim()).map((u) => u.target);
      if (noGong.length) issues.push({ level: "경고", text: `${grade}학년 ${sem}학기: 공강 교사 없는 반 ${noGong.join("·")} — ③ 교사 배정에서 정하세요` });
      // 공강·진로는 반마다 교사 한 명
      for (const nm of [GONGGANG, "진로"]) {
        const its = us.filter((u) => u.cls && !u.time && notClassVisit(u.subject) && (nm === GONGGANG) === (u.subject === GONGGANG));
        // 점검은 나눈 수업(key#교사)을 받으므로 원래 수업 key로 모아 교사 수를 센다
        const per = new Map<string, Set<string>>();
        for (const u of its) {
          const base = u.key.split("#")[0];
          const ts = per.get(base) ?? new Set<string>();
          for (const x of unitShares(u, st.assign[u.key] ?? "").shares) ts.add(x.teacher);
          per.set(base, ts);
        }
        const many = [...per].filter(([, ts]) => ts.size > 1).map(([k]) => k.split("|")[3]);
        if (many.length) issues.push({ level: "경고", text: `${grade}학년 ${sem}학기: ${nm} 교사가 두 명 이상인 반 ${many.join("·")} — 반마다 한 명이어야 합니다(③에서 고치세요)` });
        const none = nm === GONGGANG ? [] : its.filter((u) => !st.assign[u.key]?.trim()).map((u) => u.target);
        if (none.length) issues.push({ level: "경고", text: `${grade}학년 ${sem}학기: 진로 교사 없는 반 ${none.join("·")} — ③ 교사 배정에서 정하세요` });
      }
      if (empty.length && Math.max(...empty) > 0) {
        const lo = Math.min(...empty);
        const hi = Math.max(...empty);
        issues.push({ level: "정보", text: `${grade}학년 ${sem}학기: 반마다 빈 칸 ${lo === hi ? lo : `${lo}~${hi}`}개` });
      }
      const missing = us.filter((u) => !st.assign[u.key]?.trim()).length;
      if (missing) issues.push({ level: "경고", text: `${grade}학년 ${sem}학기: 교사 없는 수업 ${missing}개` });
      // 과목별 최소 교사 수: 한 교사가 이 학년 반 수업을 맡을 수 있는 시간은 이 학년 타임이 아닌 칸 수까지
      // (그 칸에선 모든 반이 동시에 반 수업). 예: 3학년 칸 15개, 확률과 통계 8반 × 4시간 = 32 → 3명
      const bySubject = new Map<string, Unit[]>();
      for (const u of us) if (u.cls && !u.band && u.kind !== "공강") bySubject.set(u.subject, [...(bySubject.get(u.subject) ?? []), u]);
      for (const [sub, list] of bySubject) {
        const room = Math.max(...list.map((u) => usableSlots(st, grade, u.cls!, sub).length)) - busy;
        const total = list.reduce((a, u) => a + u.hours, 0);
        if (room <= 0 || total <= room) continue;
        const need = Math.ceil(total / room);
        const ts = new Set(list.map((u) => st.assign[u.key]?.trim()).filter(Boolean));
        const head = `${grade}학년 ${sem}학기 ${sub}: 반 ${new Set(list.map((u) => u.cls)).size}개 ${total}시간 ÷ 교사 한 명이 맡을 수 있는 ${room}시간(이 학년 타임이 아닌 칸) → 교사 최소 ${need}명`;
        if (list.every((u) => st.assign[u.key]?.trim())) {
          if (ts.size < need) issues.push({ level: "불가", text: `${head}인데 ${ts.size}명` });
        } else issues.push({ level: "정보", text: `${head} 필요(지금 ${ts.size}명 배정)` });
      }
    }

  // 1-2) 타임끼리: 한 학년 타임이 그 학년이 쓸 수 있는 칸을 다 채우면, 다른 학년 타임은 그 타임들 안에만 놓일 수 있다.
  //      이때 선택 칸 교사가 겹치는 타임끼리는 같은 칸에 못 놓으므로, 시간 단위로 짝(이분 매칭)이 다 지어지는지 본다.
  for (const sem of [1, 2] as Sem[]) {
    // 타임 한 시간(`${grade}|${time}` + 번호)마다 그 시간에 수업하는 교사. 시간 번호가 정해진 분담 수업은 그 번호 시간에만
    const hourTeachers = new Map<string, Set<string>[]>();
    const hoursAt = (g: Grade, T: string) => {
      const k = `${g}|${T}`;
      if (!hourTeachers.has(k)) hourTeachers.set(k, Array.from({ length: hoursOfTime(g, sem, T) }, () => new Set<string>()));
      return hourTeachers.get(k)!;
    };
    const loose = new Map<string, number>(); // 번호 없는 분담·구획 교사가 그 타임에서 맡은 시간
    for (const u of units) if (u.sem === sem && u.time) {
      const hs = hoursAt(u.grade, u.time);
      const t = st.assign[u.key]?.trim();
      if (!t) continue;
      if (!u.partial) hs.forEach((s) => s.add(t));
      else if (u.hourIdx) u.hourIdx.forEach((i) => hs[i]?.add(t));
      else loose.set(`${u.grade}|${u.time}|${t}`, (loose.get(`${u.grade}|${u.time}|${t}`) ?? 0) + u.hours);
    }
    // 구획 교사도 그 타임을 통째로 쓰면(예: 3학점 논술) 그 타임의 교사로 본다
    for (const u of units) if (u.sem === sem && u.band) {
      const t = st.assign[u.key]?.trim();
      if (t) loose.set(`${u.grade}|${u.band}|${t}`, (loose.get(`${u.grade}|${u.band}|${t}`) ?? 0) + u.hours);
    }
    for (const [k, h] of loose) {
      const [g, T, t] = k.split("|");
      const hs = hourTeachers.get(`${g}|${T}`);
      if (hs && h >= hs.length) hs.forEach((s) => s.add(t));
    }
    type Hour = { time: string; t: Set<string> };
    const hoursG = (g: Grade): Hour[] => [...hourTeachers].filter(([k]) => k.startsWith(`${g}|`)).sort().flatMap(([k, hs]) => hs.map((t) => ({ time: k, t })));
    const share = (x: Hour, y: Hour) => [...x.t].some((t) => y.t.has(t));
    for (const b of [1, 2, 3] as Grade[]) {
      const right = hoursG(b);
      if (!right.length || right.length < gradeSlots(st, b, classes[b]).length) continue;
      for (const a of [1, 2, 3] as Grade[]) {
        const left = hoursG(a);
        if (a === b || !left.length) continue;
        const match = new Array<number>(right.length).fill(-1);
        const aug = (i: number, seen: boolean[]): boolean => {
          for (let j = 0; j < right.length; j++)
            if (!seen[j] && !share(left[i], right[j])) {
              seen[j] = true;
              if (match[j] < 0 || aug(match[j], seen)) {
                match[j] = i;
                return true;
              }
            }
          return false;
        };
        let m = 0;
        for (let i = 0; i < left.length; i++) if (aug(i, [])) m++;
        if (m < left.length) {
          const none = [...new Set(left.filter((x) => right.every((y) => share(x, y))).map((x) => x.time.split("|")[1]))];
          issues.push({
            level: "불가",
            text: `${sem}학기: ${b}학년 타임이 모든 칸을 채워 ${a}학년 타임은 ${b}학년 타임과 같은 칸에만 놓일 수 있는데, 교사가 겹치지 않게 놓을 수 있는 것이 ${left.length}시간 중 ${m}시간뿐${none.length ? ` (${a}학년 ${none.join("·")}타임은 ${b}학년 모든 타임과 교사가 겹침)` : ""}`,
          });
        }
      }
    }
  }

  // 2) 교사별
  for (const l of teacherLoads(units, st.assign))
    for (const sem of [1, 2] as Sem[]) {
      const h = l.hours[sem];
      if (!h) continue;
      const lim = limitOf(st, l.teacher);
      const blocked = new Set(lim?.blocked ?? []);
      const mine = units.filter((u) => u.sem === sem && st.assign[u.key]?.trim() === l.teacher);
      // 맡은 수업 중 하나라도 쓸 수 있는 칸
      const can = new Set<string>();
      for (const u of mine) for (const s of u.cls && !u.band ? usableSlots(st, u.grade, u.cls, u.subject) : gradeSlots(st, u.grade, classes[u.grade])) can.add(s);
      const avail = [...can].filter((s) => !blocked.has(s));
      const days = new Set(avail.map(dayOf)).size;
      const who = `${l.teacher} ${sem}학기`;
      if (avail.length < h) issues.push({ level: "불가", text: `${who}: 쓸 수 있는 칸 ${avail.length}개 < 필요 ${h}시간` });
      else if (avail.length === h) issues.push({ level: "경고", text: `${who}: 쓸 수 있는 칸 ${avail.length}개 = 필요 ${h}시간(빈칸 없이 꽉 참)` });
      if (lim?.maxPerDay && lim.maxPerDay * days < h) issues.push({ level: "불가", text: `${who}: 하루 최대 ${lim.maxPerDay} × 수업 가능한 날 ${days}일 = ${lim.maxPerDay * days} < 필요 ${h}시간` });
      const md = st.principles.teacherMaxDay;
      if (!lim?.maxPerDay && md?.on && md.n && md.n * days < h)
        issues.push({ level: md.must ? "불가" : "원칙", text: `${who}: 하루 ${md.n}시간 × 수업 가능한 날 ${days}일 = ${md.n * days} < 필요 ${h}시간 → '교사 하루 최대 시간'을 지킬 수 없음` });

      // 한 학년의 반 수업은 그 학년 타임이 아닌 칸에만 들어간다(타임 동안 그 학년 반은 모두 이동수업)
      for (const g of [1, 2, 3] as Grade[]) {
        const own = mine.filter((u) => u.grade === g && u.cls && !u.band);
        if (!own.length) continue;
        const busyByTimes = timesHours(g, sem);
        if (!busyByTimes) continue;
        // 타임이 이 교사의 불가 칸 위에 놓일 수도 있으므로, 빈 칸은 많아야 min(불가 뺀 칸, 전체 칸 − 타임 시간)
        const all = new Set(own.flatMap((u) => usableSlots(st, g, u.cls!, u.subject)));
        const hh = own.reduce((a, u) => a + u.hours, 0);
        const room = Math.min([...all].filter((s) => !blocked.has(s)).length, all.size - busyByTimes);
        if (hh > room) issues.push({ level: "불가", text: `${who}: ${g}학년 반 수업 ${hh}시간 > ${g}학년 타임(${busyByTimes}시간)이 아닌 칸 ${room}개` });
        else if (hh === room) issues.push({ level: "경고", text: `${who}: ${g}학년 반 수업 ${hh}시간 = ${g}학년 타임이 아닌 칸 ${room}개(여유 없음 — 다른 학년 타임과 겹치면 못 놓을 수 있음)` });
      }

      // 한 타임(선택 칸 + 구획) 안에서 맡은 시간이 타임 시수를 넘으면 불가
      const perTime = new Map<string, Unit[]>();
      for (const u of mine.filter((u) => u.time || u.band)) {
        const k = `${u.grade}학년 ${u.time ?? u.band}타임`;
        perTime.set(k, [...(perTime.get(k) ?? []), u]);
      }
      for (const [k, us] of perTime) {
        const sum = us.reduce((a, u) => a + u.hours, 0);
        const T = us[0].time ?? us[0].band!;
        const cap = hoursOfTime(us[0].grade, sem, T);
        if (cap && sum > cap) issues.push({ level: "불가", text: `${who}: ${k}에 ${us.map((u) => u.col ?? u.target).join("·")}을 맡아 ${sum}시간 > 타임 ${cap}시간` });
        // 시간 번호가 정해진 수업끼리 같은 번호면 같은 시간에 두 칸
        const at = new Map<number, string[]>();
        for (const u of us) for (const i of u.hourIdx ?? []) at.set(i, [...(at.get(i) ?? []), u.col ?? u.target]);
        for (const [i, cs] of at) if (cs.length > 1) issues.push({ level: "불가", text: `${who}: ${T}${i + 1} 시간에 ${cs.join("·")} 두 칸 이상을 맡음` });
      }

      if (st.principles.teacherClassOnce?.on) {
        const perCls = new Map<string, number>();
        for (const u of mine.filter((u) => u.cls && !notClassVisit(u.subject))) perCls.set(`${u.grade}-${u.cls}`, (perCls.get(`${u.grade}-${u.cls}`) ?? 0) + u.hours);
        for (const [c, hh] of perCls) if (hh > days) issues.push({ level: "원칙", text: `${who}: ${c}반 주 ${hh}시간 > 수업 가능한 날 ${days}일 → '하루 같은 반 한 번'을 지킬 수 없음` });
      }
    }

  const order = { 불가: 0, 원칙: 1, 경고: 2, 정보: 3 };
  issues.push(...sameTimeCheck(units, st));
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}

/** 교사 정렬: 그 교사 시수가 가장 많은 교과(군)의 편성표 순서 → 이름. 교과(군)이 없는 교사는 뒤 */
export function teacherOrder(units: Unit[], teacherOf: (u: Unit) => string) {
  const catRank = new Map<string, number>();
  const catHours = new Map<string, Map<string, number>>(); // 교사 → 교과(군) → 시수
  for (const u of units) {
    if (u.category && !catRank.has(u.category)) catRank.set(u.category, catRank.size);
    const t = teacherOf(u);
    if (!t || !u.category) continue;
    const m = catHours.get(t) ?? new Map<string, number>();
    catHours.set(t, m.set(u.category, (m.get(u.category) ?? 0) + u.hours));
  }
  const rankOf = (t: string) => {
    const main = [...(catHours.get(t) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
    return main ? catRank.get(main)! : 1e6;
  };
  return (a: string, b: string) => rankOf(a) - rankOf(b) || a.localeCompare(b, "ko", { numeric: true });
}

/** ④ 교과 같은 시간 중복 금지: 요일·교시를 어떻게 정해도 묶음 과목이 같은 시간에 cap개를 넘는 경우(필요조건).
 *  선택 타임의 칸들은 학년 전체가 함께 듣고, 구획은 그 타임 안에서만 돌므로 계산이 피할 수 없다 */
export function sameTimeCheck(units: Unit[], st: Pick<WeeklyYearState, "frame" | "sameTime">): Issue[] {
  const issues: Issue[] = [];
  const slots = frameSlots(st.frame).length;
  for (const g of st.sameTime ?? []) {
    const members = new Set(g.subjects);
    const level = g.must ? "불가" : "원칙";
    const fix = "요일·교시로는 피할 수 없음 — 타임 배정·선택과목 변경 탭에서 칸을 고치거나 같은 시간 허용 반 수를 늘리세요";
    for (const sem of [...new Set(units.map((u) => u.sem))].sort()) {
      const us = units.filter((u) => u.sem === sem && u.kind !== "공강" && members.has(sameTimeKey(u.grade, u.subject)));
      const head = `${sem}학기 '${g.name}'(같은 시간 ${g.cap}반까지)`;
      if (!us.length) {
        if (g.subjects.length) issues.push({ level: "정보", text: `${head}: 이 학기에 묶음 과목 수업이 없음` });
        continue;
      }
      let bad = false;
      // 타임 길이(같은 학년·타임의 가장 긴 것)
      const th = new Map<string, number>();
      for (const u of units) if (u.sem === sem && u.time) th.set(`${u.grade}|${u.time}`, Math.max(th.get(`${u.grade}|${u.time}`) ?? 0, u.timeHours ?? u.hours));
      // 1) 선택 타임: 시간 번호가 정해진 칸(나누지 않은 칸 = 모든 시간)은 그 시간에 함께, 번호 없는 분담 조각은 타임 안 어딘가
      const byTime = new Map<string, Unit[]>();
      for (const u of us) if (u.time) byTime.set(`${u.grade}|${u.time}`, [...(byTime.get(`${u.grade}|${u.time}`) ?? []), u]);
      for (const [k, list] of byTime) {
        const H = th.get(k) ?? 0;
        const at = Array.from({ length: H }, () => 0);
        let loose = 0;
        for (const u of list) {
          if (!u.partial) at.forEach((_, i) => at[i]++);
          else if (u.hourIdx?.length) u.hourIdx.forEach((i) => i < H && at[i]++);
          else loose += u.hours;
        }
        const [grade, T] = k.split("|");
        const names = [...new Set(list.map((u) => u.subject))].join("·");
        const peak = Math.max(0, ...at);
        if (peak > g.cap) { bad = true; issues.push({ level, text: `${head}: ${grade}학년 ${T}타임에 ${names} 칸 ${peak}개가 같은 시간 — ${fix}` }); }
        else if (at.reduce((a, b) => a + b, 0) + loose > g.cap * H) { bad = true; issues.push({ level, text: `${head}: ${grade}학년 ${T}타임(${H}시간)에 ${names} ${at.reduce((a, b) => a + b, 0) + loose}시간 > ${g.cap}반 × ${H}시간 — ${fix}` }); }
      }
      // 2) 구획: 반마다 정해진 타임 안에서만 돔
      const byBand = new Map<string, Unit[]>();
      for (const u of us) if (u.band && u.cls) byBand.set(`${u.grade}|${u.band}`, [...(byBand.get(`${u.grade}|${u.band}`) ?? []), u]);
      for (const [k, list] of byBand) {
        const H = th.get(k) ?? 0;
        const total = list.reduce((a, u) => a + u.hours, 0);
        const [grade, T] = k.split("|");
        if (H && total > g.cap * H) { bad = true; issues.push({ level, text: `${head}: ${grade}학년 ${T}타임 구획 ${[...new Set(list.map((u) => u.subject))].join("·")} ${new Set(list.map((u) => u.cls)).size}반 ${total}시간 > ${g.cap}반 × ${H}시간 — ${fix}` }); }
      }
      // 3) 전체: 주당 묶음 수업 시간 vs 같은 시간 cap반 × 칸 수
      const total = us.reduce((a, u) => a + u.hours, 0);
      if (total > g.cap * slots) { bad = true; issues.push({ level, text: `${head}: 주 ${total}시간 > ${g.cap}반 × 칸 ${slots}개 — 같은 시간 허용 반 수를 늘리거나 묶음을 나누세요` }); }
      if (!bad) issues.push({ level: "정보", text: `${head}: 주 ${total}시간(칸 ${slots}개 × ${g.cap}반 = ${g.cap * slots}까지)` });
    }
  }
  return issues;
}
