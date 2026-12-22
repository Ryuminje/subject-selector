// npx jiti src/features/main-survey/lib/shiftFormulaSelfcheck.ts — 가짜 학번·이름만 씀
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import * as XLSX from "xlsx-js-style";
import { shiftFormulaRows } from "./shiftFormula";

// 1) 수식 행 번호 고치기
const block = { oldFirst: 4, oldLast: 193, newFirst: 4, newLast: 194 };
assert.equal(shiftFormulaRows("SUM(H4:AP4)", new Map([[4, 5]])), "SUM(H5:AP5)");
assert.equal(shiftFormulaRows("SUM(H4:H193)", new Map(), block), "SUM(H4:H194)"); // 합계: 새 학생 덩어리 전체
assert.equal(shiftFormulaRows("SUM(G3:G193)", new Map([[3, 3]]), block), "SUM(G3:G194)"); // 합계 행을 포함한 범위
assert.equal(shiftFormulaRows("$H$4+H$4", new Map([[4, 6]])), "$H$6+H$6");
assert.equal(shiftFormulaRows('LOG10(A4)&"A4"', new Map([[4, 9]])), 'LOG10(A9)&"A4"'); // 함수 이름·따옴표 글자는 그대로
assert.equal(shiftFormulaRows("'다른 시트'!A4+Sheet2!B4", new Map([[4, 9]])), "'다른 시트'!A4+Sheet2!B4"); // 다른 시트 참조는 그대로
assert.equal(shiftFormulaRows("SUM(H10:H20)", new Map([[10, 11], [20, 21]]), block), "SUM(H11:H21)"); // 덩어리 일부 범위는 끝점만

// 2) 수정본: 맨 위 합계 행은 제자리, 수식은 새 행에 맞춤(전출 1명·전입 1명)
const aoa = [
  ["순번", "학번", "이름", "성별", "과정", "메모", "과목수", "1학기 선택군A", ""],
  ["", "", "", "", "", "", "", "가과목", "나과목"],
  ["합계", "", "", "", "", "", 0, 0, 0],
  [1, 20101, "가학생", "남", 1, "", 0, 1, ""],
  [2, 20102, "나학생", "남", 1, "", 0, "", 1],
  [3, 20103, "다학생", "남", 1, "", 0, 1, 1],
];
const ws = XLSX.utils.aoa_to_sheet(aoa);
ws.G3.f = "SUM(G4:G6)"; ws.H3.f = "SUM(H4:H6)"; ws.I3.f = "SUM(I4:I6)";
for (const r of [4, 5, 6]) ws[`G${r}`].f = `SUM(H${r}:I${r})`;
const wb0 = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb0, ws, "수강신청내역");
const dataUrl = "data:x;base64," + XLSX.write(wb0, { type: "base64", bookType: "xlsx" });

const src = fileURLToPath(new URL("../../..", import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { "@": src } });
const { buildEditedSurveyWorkbook } = await jiti.import<typeof import("./surveySheet")>("./surveySheet.ts");

const rawRows = [
  { 학번: "20101", 이름: "가학생" },
  { 학번: "20103", 이름: "다학생" }, // 20102 전출
  { 학번: "20104", 이름: "라학생", __manual: true, "1학기 선택군A::가과목": "O" }, // 전입
];
const wb = buildEditedSurveyWorkbook(dataUrl, rawRows);
assert.notEqual(typeof wb, "string");
const out = (wb as XLSX.WorkBook).Sheets["수강신청내역"];
const v = (a: string) => out[a]?.v;
const f = (a: string) => out[a]?.f;
assert.equal(v("A3"), "합계"); // 합계 행 제자리
assert.deepEqual([v("B4"), v("B5"), v("B6")].map(String), ["20101", "20103", "20104"]);
assert.equal(f("H3"), "SUM(H4:H6)"); // 학생 3명(4~6행) 모두 더함
assert.equal(f("G3"), "SUM(G4:G6)");
assert.equal(f("G4"), "SUM(H4:I4)");
assert.equal(f("G5"), "SUM(H5:I5)"); // 20103: 6행 → 5행
assert.equal(f("G6"), "SUM(H6:I6)"); // 전입 학생도 과목수 수식
assert.equal(v("H6"), 1);
assert.equal(out["!ref"], "A1:I6");

console.log("shiftFormula selfcheck ok");
