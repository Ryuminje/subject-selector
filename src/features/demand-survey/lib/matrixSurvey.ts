// 수요조사 탭에 본조사 양식(리로스쿨 수강신청 내역: 두 줄 머리글 "1학기 [택6]" / 과목명, 학생 칸에 선택 표시 1)을 올렸을 때 읽는 법.
// 머리글 해석은 본조사 탭(findSurveyLayout)과 같고, 칸 값이 선택 표시뿐일 때만 이 양식으로 본다 — 과목명이 적힌 기존 수요조사 양식은 그대로.

import { findSurveyLayout, type SurveyLayout } from "../../main-survey/lib/surveySheet";

const MARKS = new Set(["1", "y", "Y", "O", "o", "이수", "참여"]);
export const isMark = (v: unknown) => MARKS.has(String(v ?? "").trim());

/** 본조사 양식이면 그 머리글(열 → "학번"·"이름"·"묶음::과목"), 아니면 null */
export function matrixSurveyLayout(sheetData: unknown[][]): SurveyLayout | null {
  const l = findSurveyLayout(sheetData);
  if (!l) return null;
  const cols = l.headers.flatMap((h, c) => (h.includes("::") ? [c] : []));
  const idCol = l.headers.findIndex((h) => h.includes("학번"));
  if (!cols.length || idCol < 0) return null;
  let marks = 0;
  for (let r = l.startDataRowIndex; r < sheetData.length; r++) {
    const row = sheetData[r];
    if (!row || !/^\d{4,}/.test(String(row[idCol] ?? "").trim())) continue; // 합계 행(인원 수)은 건너뜀
    for (const c of cols) {
      const v = String(row[c] ?? "").trim();
      if (!v) continue;
      if (!isMark(v)) return null;
      marks++;
    }
  }
  return marks ? l : null;
}

/** "묶음::과목" 열의 칸 → 고른 과목(선택 표시가 아니면 null). 학기 모름은 본조사 탭처럼 1~2학기 */
export function matrixPick(key: string, val: unknown): { subject: string; parent: string; semester: "1학기" | "2학기" | "1~2학기" } | null {
  if (!key.includes("::") || !isMark(val)) return null;
  const [parent, subj] = key.split("::");
  const subject = subj.trim();
  if (!subject) return null;
  const semester = /1\s*[,~-]\s*2학기/.test(parent) ? "1~2학기" : parent.includes("1학기") ? "1학기" : parent.includes("2학기") ? "2학기" : "1~2학기";
  return { subject, parent, semester };
}
