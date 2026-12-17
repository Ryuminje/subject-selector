// 본조사에서 다시 불러올 때 이전 배치를 이어받기.
// 새 명단의 과목 순서·번호는 바뀔 수 있으므로 과목을 "학기 + 과목명"으로 짝짓고,
// 짝이 맞은 과목의 배치·분반 수·배정 대상 체크·인원 고정을 그대로 옮깁니다.
// 학생은 새 명단 그대로(학생별 배정은 화면에서 다시 계산됨). 학기 설정은 stateForRoster 가 이미 이어받습니다.

import { semesterKeyOf, type RosterSubject, type TimeAllocGradeState } from "../types";

export interface CarryReport {
  kept: number; // 배치를 이어받은 과목 수
  added: string[]; // 새로 생긴(배정 대상) 과목
  removed: string[]; // 배치돼 있었는데 새 명단에 없는 과목
  closed: string[]; // 배치돼 있었는데 본조사에서 폐강된 과목
  sectionDiff: string[]; // 이어받은 분반 수가 본조사 값과 다른 과목 ("과목 3→2")
  studentsBefore: number;
  studentsAfter: number;
}

const keyOf = (s: RosterSubject) => `${semesterKeyOf(s)}|${s.name.trim()}`;
const label = (s: RosterSubject) => (s.semester ? `${s.semester} ${s.name}` : s.name);

/** prev 에 명단이 없으면 next 를 그대로 돌려주고 report 는 null. */
export function carryOverPlacement(
  prev: TimeAllocGradeState,
  next: TimeAllocGradeState,
  sectionHints?: number[],
): { state: TimeAllocGradeState; report: CarryReport | null } {
  if (!prev.roster || !next.roster) return { state: next, report: null };
  const oldSubjects = prev.roster.subjects;
  const newSubjects = next.roster.subjects;

  // 같은 학기에 같은 이름이 둘 이상이면 나온 순서대로 짝짓는다
  const queue = new Map<string, number[]>();
  oldSubjects.forEach((s, j) => {
    const k = keyOf(s);
    queue.set(k, [...(queue.get(k) ?? []), j]);
  });

  const selected = next.selected.slice();
  const sections = next.sections.slice();
  const placement = next.placement.map((p) => p.slice());
  const fixedCap: Record<number, number> = {};
  const used = new Set<number>();
  const report: CarryReport = {
    kept: 0,
    added: [],
    removed: [],
    closed: [],
    sectionDiff: [],
    studentsBefore: prev.roster.students.length,
    studentsAfter: next.roster.students.length,
  };
  const wasPlaced = (j: number) => (prev.placement[j]?.length ?? 0) > 0;

  newSubjects.forEach((s, i) => {
    const j = queue.get(keyOf(s))?.shift();
    if (j === undefined) {
      if (selected[i]) report.added.push(label(s));
      return;
    }
    used.add(j);
    if (s.closed) {
      if (wasPlaced(j)) report.closed.push(label(s));
      return; // 폐강 과목은 stateForRoster 기본값(대상 아님) 그대로
    }
    selected[i] = !!prev.selected[j];
    if (prev.sections[j]) sections[i] = prev.sections[j];
    placement[i] = (prev.placement[j] ?? []).slice();
    if (prev.fixedCap[j] !== undefined) fixedCap[i] = prev.fixedCap[j];
    if (placement[i].length) report.kept++;
    const hint = sectionHints?.[i];
    if (selected[i] && hint && hint > 0 && hint !== sections[i]) report.sectionDiff.push(`${label(s)} ${sections[i]}→${hint}`);
  });
  oldSubjects.forEach((s, j) => {
    if (!used.has(j) && wasPlaced(j)) report.removed.push(label(s));
  });

  return {
    state: {
      ...next,
      selected,
      sections,
      placement,
      fixedCap,
      // 하나라도 이어받았을 때만 확정을 유지한다
      confirmed: prev.confirmed && report.kept > 0,
    },
    report,
  };
}

/** 불러오기 완료 문구에 붙일 한 줄. 이어받은 배치가 없으면 빈 문자열. */
export function describeCarry(r: CarryReport | null, confirmed: boolean): string {
  if (!r || (r.kept === 0 && !r.removed.length && !r.closed.length)) return "";
  const list = (xs: string[]) => (xs.length > 5 ? `${xs.slice(0, 5).join(", ")} 외 ${xs.length - 5}` : xs.join(", "));
  const parts = [`배치 유지 ${r.kept}과목`];
  if (r.added.length) parts.push(`새 과목 ${r.added.length}개(${list(r.added)})${confirmed ? " — 확정을 풀고 배치하세요" : ""}`);
  if (r.removed.length) parts.push(`없어진 과목 ${r.removed.length}개(${list(r.removed)})`);
  if (r.closed.length) parts.push(`폐강돼 뺀 과목 ${r.closed.length}개(${list(r.closed)})`);
  if (r.sectionDiff.length) parts.push(`분반 수가 본조사와 다름(지금→본조사): ${list(r.sectionDiff)}`);
  if (r.studentsBefore !== r.studentsAfter) parts.push(`학생 ${r.studentsBefore}→${r.studentsAfter}명`);
  parts.push("미배정이 생겼으면 ② 배정 최적화를 다시 누르세요. 처음부터 하려면 ② \"초기화\"");
  return parts.join(" · ");
}
