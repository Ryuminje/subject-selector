// 편성표 해석 자체 확인. 실행: npx jiti src/features/year-data/lib/curriculumSelfcheck.ts
// 가상의 과목명만 씀.

import assert from "node:assert/strict";
import * as XLSX from "xlsx-js-style";
import { parseCurriculumRows, readCurriculumRows } from "./parseCurriculum";

// 실제 편성표 모양: 구분~과목(A~D) 병합 합계 행이 지정·선택 블록 끝에 있음
const aoa = [
  ["구분", "교과(군)", "과목\n유형", "과목", "기본\n학점", "운영\n학점", "1학년", null, "2학년", null, "3학년", null],
  [null, null, null, null, null, null, "1학기", "2학기", "1학기", "2학기", "1학기", "2학기"],
  ["학교지정과목", "국어", "공통", "가과목", 4, 3, 3, 3],
  ["학교 지정 과목 교과 편성 학점", null, null, null, null, null, 3, 3],
  ["학생선택과목", "과학", "일반", "나과목", 4, 3, null, null, 3, 3],
  ["학생 선택 과목 교과 편성 학점", null, null, null, null, null, 0, 0, 3, 3],
  ["총 교과 편성 학점", null, null, null, null, null, 3, 3, 3, 3],
];
const ws = XLSX.utils.aoa_to_sheet(aoa);
ws["!merges"] = [3, 5, 6].map((r) => ({ s: { r, c: 0 }, e: { r, c: 3 } }));
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "편성표");
const rows = readCurriculumRows(XLSX.write(wb, { type: "binary", bookType: "xlsx" }));

const r = parseCurriculumRows(rows, "pre1");
assert.deepEqual(r.parsed.map((p) => `${p.type}:${p.subject}`), ["지정:가과목", "선택:나과목"]);
assert.deepEqual(r.designated.map((d) => d.subject), ["가과목"]);
console.log("curriculum selfcheck ok");
