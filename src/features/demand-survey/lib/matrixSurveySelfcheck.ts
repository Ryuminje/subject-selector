// 수요조사 탭 양식 판별 자체 확인. 실행: npx jiti src/features/demand-survey/lib/matrixSurveySelfcheck.ts
// 가상의 학생(갑·을)·과목만 씀.

import assert from "node:assert/strict";
import { matrixPick, matrixSurveyLayout } from "./matrixSurvey";

const fixed = ["순번", "학번", "이름", "성별", "과정", "메모", "과목수"];

// 1) 본조사 양식: 두 줄 머리글 + 학생 위 합계 행(인원 수) + 선택 표시 1
const matrix = [
  [...fixed, "1학기 [택1]", null, "1,2학기 [택1]", "2학기 선택군B [택1]"],
  [null, null, null, null, null, null, null, "가과목", "나과목", "다과목", "라과목"],
  [null, null, "합계", null, null, null, null, 1, 1, 2, 2],
  [1, 20101, "갑", "남", null, null, 3, 1, null, 1, 1],
  [2, 20102, "을", "여", null, null, 3, null, 1, 1, 1],
];
const l = matrixSurveyLayout(matrix);
assert.ok(l, "본조사 양식을 알아봐야 함");
assert.deepEqual(l.headers.filter((h) => h.includes("::")), ["1학기 [택1]::가과목", "1학기 [택1]::나과목", "1,2학기 [택1]::다과목", "2학기 선택군B [택1]::라과목"]);
assert.deepEqual(
  l.headers.map((h, c) => matrixPick(h, matrix[3][c])).filter(Boolean).map((p) => `${p!.semester}:${p!.subject}`),
  ["1학기:가과목", "1~2학기:다과목", "2학기:라과목"],
);

// 2) 기존 수요조사 양식(두 줄 머리글이어도 칸에 과목명) → 본조사 양식 아님
const demand2 = [
  [...fixed, "선택군 A", null],
  [null, null, null, null, null, null, null, "1학기", "2학기"],
  [1, 20101, "갑", "남", null, null, 2, "가과목", "나과목"],
];
assert.equal(matrixSurveyLayout(demand2), null);

// 3) 기존 수요조사 양식(한 줄 머리글, 쉼표 구분) → 본조사 양식 아님
assert.equal(matrixSurveyLayout([["학번", "이름", "선택군 A (1~2학기)"], [20101, "갑", "가과목, 나과목"]]), null);

// 4) 선택 표시가 아닌 칸은 고른 과목이 아님
assert.equal(matrixPick("1학기 [택1]::가과목", ""), null);
assert.equal(matrixPick("1학기 [택1]::가과목", 2), null);
console.log("matrix survey selfcheck ok");
