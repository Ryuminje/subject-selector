// npx jiti src/features/change-survey/lib/repairFormulasSelfcheck.ts — 가짜 학번만 씀
import assert from "node:assert/strict";
import * as XLSX from "xlsx-js-style";
import { repairShiftedFormulas } from "./repairFormulas";

const head = [
  ["순번", "학번", "이름", "성별", "과정", "메모", "과목수", "1학기 선택군A", ""],
  ["", "", "", "", "", "", "", "가과목", "나과목"],
];
const stu = (n: number) => [n, 20100 + n, `학생${n}`, "남", 1, "", 0, "A", ""];
const total = ["합계", "", "", "", "", "", 0, 0, 0];

// 밀린 시트(옛 수정본): 학생 3~5행, 합계 6행. 원래 합계 3행·학생 4~6행일 때 수식이 그대로 남음
const bad = XLSX.utils.aoa_to_sheet([...head, stu(1), stu(2), stu(3), total]);
bad.G3.f = "SUM(H4:I4)"; bad.G4.f = "SUM(H5:I5)"; bad.G5.f = "SUM(H6:I6)";
bad.G6.f = "SUM(G4:G6)"; bad.H6.f = "SUM(H4:H6)"; bad.I6.f = "SUM(I4:I6)";
assert.equal(repairShiftedFormulas(bad), 6);
assert.deepEqual(["G3", "G4", "G5"].map((a) => bad[a].f), ["SUM(H3:I3)", "SUM(H4:I4)", "SUM(H5:I5)"]);
assert.deepEqual(["G6", "H6", "I6"].map((a) => bad[a].f), ["SUM(G3:G5)", "SUM(H3:H5)", "SUM(I3:I5)"]); // 학생 전체, 자기 칸 없음
assert.equal(repairShiftedFormulas(bad), 0); // 두 번 해도 그대로

// 맞는 시트(리로스쿨 원본 모양): 합계 3행, 학생 4~6행 — 한 글자도 안 바뀜
const good = XLSX.utils.aoa_to_sheet([...head, total, stu(1), stu(2), stu(3)]);
const want: Record<string, string> = {
  G3: "SUM(G4:G6)", H3: "SUM(H4:H6)", I3: "SUM(I4:I6)",
  G4: "SUM(H4:I4)", G5: "SUM(H5:I5)", G6: "SUM(H6:I6)",
};
for (const [a, f] of Object.entries(want)) good[a].f = f;
assert.equal(repairShiftedFormulas(good), 0);
for (const [a, f] of Object.entries(want)) assert.equal(good[a].f, f);

// 수식 없는 시트도 그대로
assert.equal(repairShiftedFormulas(XLSX.utils.aoa_to_sheet([...head, stu(1)])), 0);

console.log("repairFormulas selfcheck ok");
