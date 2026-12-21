// compareWithMainSurvey 자체 검사. 실행: npx jiti src/features/change-survey/lib/mainComparisonSelfcheck.ts
// 과목 이름과 가짜 학번만 씁니다.
import assert from "node:assert/strict";
import { compareWithMainSurvey, NOT_IN_LIST } from "./mainComparison";

const stats = [
  { group: "A군", semester: "1학기", subject: "물리학", applicants: 50 },
  { group: "A군", semester: "1학기", subject: "화학", applicants: 8 },
  { group: "B군", semester: "2학기", subject: "경제", applicants: 30 },
  { group: "C군", semester: "1~2학기", subject: "심화 영어", applicants: 40 },
];
const final1 = {
  s1: ["물리학", "심화 영어"],
  s2: ["물리학", "물리학", "심화영어2"], // 같은 과목 두 번은 한 명, 공백·분반 번호는 같은 과목
  s3: ["생명과학"], // 본조사에 없던 과목 — 표에 넣지 않음
};
const final2 = { s1: ["경제", "심화 영어"], s2: ["경제"] };

const rows = compareWithMainSurvey({ stats, manual: { "1학기_물리학": "3" }, standardSize: 25, final1, final2 });
const by = (sub: string) => rows.find((r) => r.subject === sub)!;

// 본조사 값: 손으로 고친 반 수 우선, 없으면 추천(25명 기준)
assert.equal(by("물리학").classes, "3");
assert.equal(by("물리학").applicantsDisplay, "50명 (16.7명)");
assert.equal(by("물리학").status, "확정");
assert.equal(by("화학").classes, "폐강");
assert.equal(by("화학").applicantsDisplay, "8명");
assert.equal(by("경제").status, "확정");

// 변경 후 인원: 그 학기 칸만, 1~2학기는 두 칸. 명단에 아예 없으면(반 고정 과목 등) 0명이 아니라 "명단에 없음"
assert.deepEqual([by("물리학").after1, by("물리학").after2], [2, null]);
assert.deepEqual([by("화학").after1, by("화학").after2], [NOT_IN_LIST, null]);
assert.deepEqual([by("경제").after1, by("경제").after2], [null, 2]);
assert.deepEqual([by("심화 영어").after1, by("심화 영어").after2], [2, 1]);

// 변경 후 명단에만 있는 과목은 넣지 않음(본조사 줄만, 같은 순서)
assert.deepEqual(rows.map((r) => r.subject), stats.map((s) => s.subject));

// 2학기 변경 자료가 없으면 2학기 칸은 비움(0이 아님)
const noS2 = compareWithMainSurvey({ stats, final1 });
assert.equal(noS2.find((r) => r.subject === "경제")!.after2, null);
assert.equal(noS2.find((r) => r.subject === "심화 영어")!.after2, null);

console.log(`mainComparison selfcheck ok — ${rows.length} rows`);
