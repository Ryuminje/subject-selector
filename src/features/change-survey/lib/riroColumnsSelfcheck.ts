// npx jiti src/features/change-survey/lib/riroColumnsSelfcheck.ts — 가짜 과목 이름만 씀
import assert from "node:assert/strict";
import { riroColumns } from "./riroColumns";

const norm = (s: string) => s.replace(/\s+/g, "");
const pad = (xs: string[]) => [...Array(7).fill(""), ...xs];

// 실제 파일 모양: 1행 학기 머리글은 구역 첫 칸에만, 같은 과목이 1·2학기에 둘
const sup = pad(["1학기 선택군D [택4]", "", "2학기 선택군D [택8]", "", "공통과목 2학기"]);
const hdr = pad(["심화 영어", "정치", "심화 영어", "경제", "논술"]);
const end = hdr.length - 1;

const s1 = riroColumns(sup, hdr, 7, end, "1학기", norm);
assert.deepEqual(s1.colMap, { 심화영어: 7, 정치: 8 });
assert.deepEqual(s1.cols, [7, 8]);

const s2 = riroColumns(sup, hdr, 7, end, "2학기", norm);
assert.deepEqual(s2.colMap, { 심화영어: 9, 경제: 10, 논술: 11 });
assert.deepEqual(s2.cols, [9, 10, 11]);

// 학기를 모르면 예전과 같음: 모든 열, 같은 이름은 뒤쪽 열
const none = riroColumns(sup, hdr, 7, end, "", norm);
assert.equal(none.colMap["심화영어"], 9);
assert.deepEqual(none.cols, [7, 8, 9, 10, 11]);

// 1행에 학기 정보가 없는 파일도 예전과 같음
const plain = riroColumns(pad(["선택군A", "", ""]), pad(["가", "나", "가"]), 7, 9, "1학기", norm);
assert.deepEqual(plain.colMap, { 가: 9, 나: 8 });
assert.deepEqual(plain.cols, [7, 8, 9]);

// "1,2학기" 구역은 두 학기 모두에 들어감
const year = riroColumns(pad(["1,2학기 공통", "2학기 선택"]), pad(["다", "라"]), 7, 8, "1학기", norm);
assert.deepEqual(year.colMap, { 다: 7 });
const year2 = riroColumns(pad(["1,2학기 공통", "2학기 선택"]), pad(["다", "라"]), 7, 8, "2학기", norm);
assert.deepEqual(year2.colMap, { 다: 7, 라: 8 });

// 학기 모르는 구역의 같은 이름보다 학기 맞는 열이 이김(앞뒤 순서와 상관없이)
const mixed = riroColumns(pad(["1학기 선택", "기타", ""]), pad(["마", "마", "바"]), 7, 9, "1학기", norm);
assert.deepEqual(mixed.colMap, { 마: 7, 바: 9 });
assert.deepEqual(mixed.cols, [7, 8, 9]);

// 머리글보다 넓은 시트 끝 열도 칸 지우기 범위에 들어감
assert.deepEqual(riroColumns(sup, hdr, 7, end + 2, "2학기", norm).cols, [9, 10, 11, 12, 13]);

console.log("riroColumns selfcheck ok");
