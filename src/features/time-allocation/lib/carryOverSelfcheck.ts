// npx jiti src/features/time-allocation/lib/carryOverSelfcheck.ts
import assert from "node:assert/strict";
import { emptyGradeState, type RosterModel, type TimeAllocGradeState } from "../types";
import { carryOverPlacement, describeCarry } from "./carryOver";

const sub = (idx: number, name: string, semester: string, closed = false) => ({ idx, name, group: 0, count: 30, col: idx, semester, closed });
const roster = (subjects: ReturnType<typeof sub>[], n: number): RosterModel => ({
  groups: [{ name: "택", pick: 0, cols: subjects.map((s) => s.idx) }],
  subjects,
  students: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), id: String(20101 + i), name: `가학생${i}`, cnt: 0, choices: [] })),
});
const state = (r: RosterModel, p: Partial<TimeAllocGradeState>): TimeAllocGradeState => ({
  ...emptyGradeState(),
  roster: r,
  selected: r.subjects.map(() => true),
  sections: r.subjects.map(() => 1),
  placement: r.subjects.map(() => []),
  ...p,
});

// 예전: 물리학(2학기) A·B, 화학(2학기) C, 물리학(1학기) D, 지구과학(2학기) E
const prev = state(roster([sub(0, "물리학", "2학기"), sub(1, "화학", "2학기"), sub(2, "물리학", "1학기"), sub(3, "지구과학", "2학기")], 3), {
  sections: [2, 1, 1, 1],
  placement: [[0, 1], [2], [3], [4]],
  fixedCap: { 1: 25 },
  confirmed: true,
});
// 새로: 순서 바뀜, 생명과학 추가, 지구과학 없어짐, 1학기 물리학 폐강, 학생 4명
const r2 = roster([sub(0, "생명과학", "2학기"), sub(1, "화학", "2학기"), sub(2, "물리학", "1학기", true), sub(3, "물리학", "2학기")], 4);
const next = state(r2, { selected: [true, true, false, true], sections: [1, 1, 0, 3] });
const { state: out, report } = carryOverPlacement(prev, next, [1, 1, 0, 3]);

assert.deepEqual(out.placement, [[], [2], [], [0, 1]]);
assert.deepEqual(out.sections, [1, 1, 0, 2]); // 물리학은 예전 분반 수 2 유지
assert.deepEqual(out.selected, [true, true, false, true]);
assert.deepEqual(out.fixedCap, { 1: 25 }); // 화학 인원 고정이 새 번호로
assert.equal(out.confirmed, true);
assert.ok(report);
assert.equal(report.matched, 2);
assert.equal(report.kept, 2);
assert.deepEqual(report.added, ["2학기 생명과학"]);
assert.deepEqual(report.removed, ["2학기 지구과학"]);
assert.deepEqual(report.closed, ["1학기 물리학"]);
assert.deepEqual(report.sectionDiff, ["2학기 물리학 2→3"]);
assert.match(describeCarry(report, out.confirmed), /이전 작업 이어받음: 2과목\(그중 2과목은 타임 위치까지 그대로\).*확정을 풀고.*학생 3→4명/);

// 배치 안 된 과목은 따로 알림: 대상 아님 / 대상인데 미배치
const prev2 = state(roster([sub(0, "물리학", "2학기"), sub(1, "화학", "2학기"), sub(2, "일본어", "1학기")], 3), {
  selected: [true, false, true],
  placement: [[0], [], []],
});
const r3 = carryOverPlacement(prev2, state(roster([sub(0, "물리학", "2학기"), sub(1, "화학", "2학기"), sub(2, "일본어", "1학기")], 3), {}));
assert.deepEqual([r3.report!.matched, r3.report!.kept], [3, 1]);
assert.deepEqual(r3.report!.notTarget, ["2학기 화학"]);
assert.deepEqual(r3.report!.unplaced, ["1학기 일본어"]);
assert.deepEqual(r3.state.selected, [true, false, true]);
assert.match(describeCarry(r3.report, false), /3과목\(그중 1과목은.*대상이 아니던 1과목은 그대로 뺌\(2학기 화학\).*놓이지 않았던 1과목\(1학기 일본어\)/);

// 처음 불러오기(명단 없음)는 그대로
const first = carryOverPlacement(emptyGradeState(), next);
assert.equal(first.state, next);
assert.equal(first.report, null);

// 짝이 하나도 없으면 확정 해제, 안내 없음
const none = carryOverPlacement(state(roster([sub(0, "국어", "2학기")], 1), { confirmed: true }), next);
assert.equal(none.state.confirmed, false);
assert.equal(describeCarry(none.report, false), "");

console.log("carryOver selfcheck ok");
