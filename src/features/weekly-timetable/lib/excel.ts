// 교사 배정·교사 제한 엑셀 양식 내려받기/올리기. 양식의 '담당' 시트 한 줄 = 수업 하나.
// 올릴 때는 학년·학기·과목·대상으로 수업을 찾습니다(열 순서는 상관없고 머리글 이름으로 찾음).

import * as XLSX from "xlsx-js-style";
import { parseSlots, type TeacherLimit, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";
import { sortForAssign, unitKey } from "./units";

const thin = { style: "thin", color: { rgb: "A8A29E" } };
const border = { top: thin, bottom: thin, left: thin, right: thin };

function styledSheet(rows: (string | number)[][], widths: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  rows.forEach((row, r) =>
    row.forEach((_, c) => {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell) cell.s = { border, alignment: { vertical: "center" }, ...(r === 0 ? { font: { bold: true }, fill: { fgColor: { rgb: "FDE68A" } } } : {}) };
    }),
  );
  ws["!cols"] = widths.map((wch) => ({ wch }));
  return ws;
}

export const ASSIGN_HEADER = ["교사", "교과(군)", "학년", "학기", "구분", "과목", "대상", "시수"];
export const LIMIT_HEADER = ["교사", "불가시간", "하루최대"];

export function exportTemplate(units: Unit[], st: WeeklyYearState, teachers: string[], fileName: string) {
  const wb = XLSX.utils.book_new();
  const assign = sortForAssign(units).map((u) => [st.assign[u.key] ?? "", u.category, u.grade, u.sem, u.kind, u.subject, u.target, u.hours]);
  XLSX.utils.book_append_sheet(wb, styledSheet([ASSIGN_HEADER, ...assign], [12, 10, 6, 6, 8, 22, 10, 6]), "담당");
  const limits = teachers.map((t) => [t, (st.limits[t]?.blocked ?? []).join(" "), st.limits[t]?.maxPerDay ?? ""]);
  XLSX.utils.book_append_sheet(wb, styledSheet([LIMIT_HEADER, ...limits], [12, 40, 10]), "교사제한");
  const guide = [
    ["안내"],
    ["'담당' 시트: 교사 열만 채우면 됩니다. 학년·학기·과목·대상으로 수업을 찾으므로 그 네 칸은 고치지 마세요."],
    ["'대상'은 반(예: 1-3) 또는 선택과목 타임 칸(예: A·3-5)입니다."],
    ["'교사제한' 시트: 불가시간은 '월1 월2', '월1-4', '화'(하루 전체)처럼 띄어 씁니다. 하루최대는 숫자, 없으면 비워 둡니다."],
    ["교사 열이 빈 줄은 올릴 때 건너뜁니다(이미 넣은 교사를 지우지 않습니다)."],
  ];
  XLSX.utils.book_append_sheet(wb, styledSheet(guide, [100]), "안내");
  XLSX.writeFile(wb, fileName);
}

export interface ImportResult {
  assign: Record<string, string>;
  limits: Record<string, TeacherLimit>;
  unmatched: string[]; // 찾지 못한 '담당' 줄
  badSlots: string[]; // 읽지 못한 불가시간
}

const rowsOf = (ws: XLSX.WorkSheet | undefined) => (ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][]) : []);
const col = (header: unknown[], name: string) => header.findIndex((h) => String(h).replace(/\s/g, "") === name.replace(/\s/g, ""));

export function importWorkbook(buf: ArrayBuffer, units: Unit[], frame: WeeklyFrame): ImportResult {
  const wb = XLSX.read(buf, { type: "array" });
  const out: ImportResult = { assign: {}, limits: {}, unmatched: [], badSlots: [] };
  const keys = new Set(units.map((u) => u.key));

  const [h, ...rows] = rowsOf(wb.Sheets["담당"] ?? wb.Sheets[wb.SheetNames[0]]);
  if (h) {
    const [ci, gi, si, ji, ti] = ["교사", "학년", "학기", "과목", "대상"].map((n) => col(h, n));
    if ([ci, gi, si, ji, ti].some((i) => i < 0)) throw new Error("'담당' 시트에서 교사·학년·학기·과목·대상 머리글을 찾지 못했습니다.");
    for (const r of rows) {
      const teacher = String(r[ci] ?? "").trim();
      if (!teacher) continue;
      const key = unitKey(Number(r[gi]) as 1, Number(r[si]) as 1, String(r[ji]).trim(), String(r[ti]).trim());
      if (keys.has(key)) out.assign[key] = teacher;
      else out.unmatched.push(`${r[gi]}학년 ${r[si]}학기 ${r[ji]} ${r[ti]} (${teacher})`);
    }
  }

  const [lh, ...lrows] = rowsOf(wb.Sheets["교사제한"]);
  if (lh) {
    const [ti, bi, mi] = LIMIT_HEADER.map((n) => col(lh, n));
    for (const r of lrows) {
      const t = String(r[ti] ?? "").trim();
      if (!t) continue;
      const { slots, bad } = parseSlots(String(r[bi] ?? ""), frame);
      bad.forEach((b) => out.badSlots.push(`${t}: ${b}`));
      const m = Number(r[mi]);
      out.limits[t] = { blocked: slots, ...(m > 0 ? { maxPerDay: m } : {}) };
    }
  }
  return out;
}
