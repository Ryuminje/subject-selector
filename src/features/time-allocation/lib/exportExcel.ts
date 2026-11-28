// 학생 × 타임 표 → .xlsx (xlsx-js-style). survey 계열 훅들과 같은 라이브러리/패턴.

import * as XLSX from "xlsx-js-style";
import type { Assignment } from "../types";
import { classKey, classLabel } from "./bands";
import { studentRowsBySemester, timeLabel, type StudentRowsContext } from "./studentRows";

const HEADER_STYLE = {
  font: { bold: true },
  fill: { fgColor: { rgb: "EEEEEE" } },
  alignment: { horizontal: "center", vertical: "center" },
};

/** 학생별 타임 배정표를 엑셀 파일로 내려받습니다. 1학기/2학기는 서로 다른 타임이라
 *  학기가 여럿이면 위 줄에 "1학기"/"2학기" 머리글을 합쳐 붙이고 그 아래에 A/B/C…를 둡니다. */
export function exportStudentTimesXlsx(
  ctx: StudentRowsContext,
  assign: Assignment,
  fileName: string,
  sectionLabels?: Map<string, string>,
  /** 진급한 학생의 옛 학번을 맨 오른쪽 "이전학번" 열로 덧붙인다 */
  includeOldId = false,
  /** 학생 순서(ctx.students)와 같은 순서로, 학번 칸에 적을 학번. 주면 그 학번 기준으로 반·번호를 적고 학번 순으로 정렬한다 */
  displayIds?: string[],
): void {
  const multiSemester = ctx.semesterKeys.length > 1;
  const widthOf = (key: string) => ctx.bySemester[key]?.ownTimes ?? ctx.numTimes;
  const FIXED_COLS = 4; // 순번/학번/반/이름

  const timeHeader = ["순번", "학번", "반", "이름"];
  ctx.semesterKeys.forEach((key) => {
    for (let t = 0; t < widthOf(key); t++) timeHeader.push(timeLabel(ctx, t) + "타임");
  });
  timeHeader.push("미배정");
  if (includeOldId) timeHeader.push("이전학번");

  const aoa: (string | number)[][] = [];
  let headerRowIdx = 0;
  if (multiSemester) {
    const semesterRow = ["", "", "", ""];
    ctx.semesterKeys.forEach((key) => {
      semesterRow.push(key, ...Array(widthOf(key) - 1).fill(""));
    });
    semesterRow.push("");
    if (includeOldId) semesterRow.push("");
    aoa.push(semesterRow);
    headerRowIdx = 1;
  }
  aoa.push(timeHeader);

  const order = ctx.students.map((_, i) => i);
  if (displayIds) order.sort((a, b) => (Number(displayIds[a]) || 0) - (Number(displayIds[b]) || 0));
  order.forEach((i) => {
    const st = ctx.students[i];
    const id = displayIds?.[i] ?? st.id;
    const bySem = studentRowsBySemester(ctx, assign, i, sectionLabels);
    aoa.push([
      id === st.id ? st.no : id.slice(-2),
      id,
      classLabel(classKey(id)),
      st.name,
      ...ctx.semesterKeys.flatMap((key) => bySem[key]),
      assign.unassigned[i].map((s) => ctx.subjects[s].name).join(", "),
      ...(includeOldId ? [st.oldId ?? ""] : []),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const range = XLSX.utils.decode_range(ws["!ref"]!);
  for (let r = 0; r <= headerRowIdx; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (ws[ref]) ws[ref].s = HEADER_STYLE;
    }
  }
  if (multiSemester) {
    const merges: XLSX.Range[] = [];
    let c = FIXED_COLS;
    ctx.semesterKeys.forEach((key) => {
      const w = widthOf(key);
      if (w > 1) merges.push({ s: { r: 0, c }, e: { r: 0, c: c + w - 1 } });
      c += w;
    });
    ws["!merges"] = merges;
  }
  ws["!cols"] = timeHeader.map((h, c) =>
    c < FIXED_COLS ? { wch: c === 1 ? 12 : 8 } : { wch: Math.max(10, h.length + 2) },
  );

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "학생별 타임");
  XLSX.writeFile(wb, fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`);
}
