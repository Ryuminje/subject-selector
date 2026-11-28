// 타임 배정의 "기준 학번" — 기초자료 학생 명단(학년별 학번이 쌓여 있음)에서 학생마다 원하는 학년의 학번을 꺼내 바꿉니다.
// 반 고정 공통과목(구획)은 학번 앞 세 자리(= 반)로 계산하므로, 어느 학년 학번을 쓰느냐에 따라 반 구성이 달라집니다.

import type { RosterStudent as YearStudent } from "../../year-data/lib/roster";
import type { RosterStudent } from "../types";

export type IdGrade = 1 | 2 | 3;
const GRADES: IdGrade[] = [1, 2, 3];

/** 학번 → 그 학생의 명단 행(진급 전후 어느 학번으로 찾아도 같은 학생) */
function indexById(cohortRoster: YearStudent[]): Map<string, YearStudent> {
  const m = new Map<string, YearStudent>();
  cohortRoster.forEach((r) => GRADES.forEach((g) => r.ids[g] && m.set(String(r.ids[g]).trim(), r)));
  return m;
}

const rowOf = (byId: Map<string, YearStudent>, st: RosterStudent) => byId.get((st.srcId ?? st.id).trim()) ?? byId.get(st.id.trim());

/** 이 학생들 중 g학년 학번이 명단에 있는 사람이 1명 이상인 학년만 (사람 수와 함께) */
export function idGradeChoices(students: RosterStudent[], cohortRoster: YearStudent[]): { grade: IdGrade; count: number }[] {
  const byId = indexById(cohortRoster);
  return GRADES.map((grade) => ({
    grade,
    count: students.filter((st) => rowOf(byId, st)?.ids[grade]).length,
  })).filter((c) => c.count > 0);
}

/**
 * 엑셀 출력용 — 학생 순서 그대로, 파일에 적을 학번만 돌려줍니다("src" = 처음 불러온 파일의 학번).
 * 명단에 그 학년 학번이 없는 학생은 지금 학번을 그대로 씁니다. 배정 계산에는 쓰지 않습니다.
 */
export function displayIds(students: RosterStudent[], cohortRoster: YearStudent[], which: IdGrade | "src"): string[] {
  if (which === "src") return students.map((st) => (st.srcId ?? st.id).trim());
  const byId = indexById(cohortRoster);
  return students.map((st) => {
    const id = rowOf(byId, st)?.ids[which];
    return id ? String(id).trim() : st.id;
  });
}

/**
 * 학생들의 학번(과 반·번호)을 grade 학년 학번으로 바꿉니다. grade=null 이면 처음 불러온 학번(srcId)으로 되돌립니다.
 * 명단에 그 학년 학번이 없는 학생은 지금 학번 그대로 둡니다(missing 으로 센다).
 */
export function applyIdGrade(
  students: RosterStudent[],
  cohortRoster: YearStudent[],
  grade: IdGrade | null,
): { students: RosterStudent[]; changed: number; missing: number } {
  const byId = indexById(cohortRoster);
  let changed = 0;
  let missing = 0;
  const out = students.map((st) => {
    const src = (st.srcId ?? st.id).trim();
    const target = grade === null ? src : rowOf(byId, st)?.ids[grade];
    if (!target) {
      missing++;
      return st;
    }
    if (target === st.id) return { ...st, srcId: grade === null || target === src ? undefined : src };
    changed++;
    return {
      ...st,
      id: target,
      classNum: target.slice(1, -2),
      no: target.slice(-2),
      srcId: grade === null || target === src ? undefined : src,
    };
  });
  out.sort((a, b) => Number(a.id) - Number(b.id));
  return { students: out, changed, missing };
}
