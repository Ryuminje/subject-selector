// 본조사 대비 선택과목 변경 후 인원 비교 엑셀 — 본조사 3단계 "과목 개설 여부" 내려받기(useMainClassSummary.handleExportStep5)와
// 같은 모양(제목·머리글·선택군/학기 병합·반 수 색)에 1·2학기 변경 후 인원과 증감 열을 붙입니다. 줄은 compareWithMainSurvey.

import * as XLSX from "xlsx-js-style";
import { saveWorkbook } from "@/lib/saveWorkbook";
import { getAveragePerClass } from "../../main-survey/lib/classRecommendation";
import { NOT_IN_LIST, type MainComparisonRow } from "./mainComparison";

const HEAD = ["선택군", "학기", "과목", "본조사 신청자 수(평균)", "본조사 개설 반 수", "개설여부", "1학기 변경 후", "증감", "2학기 변경 후", "증감"];
const font = (o: Record<string, unknown> = {}) => ({ name: "맑은 고딕", size: 10, ...o });
const line = (style: string, rgb: string) => ({ style, color: { rgb } });

/** 변경 후 칸 — 본조사 칸과 같은 "75명 (25.0명)". 평균은 본조사 개설 반 수로 나눔(폐강·논의면 총원만) */
const afterCell = (v: MainComparisonRow["after1"], classes: string) => {
  if (typeof v !== "number") return v ?? "";
  const avg = getAveragePerClass(v, classes);
  return `${v}명${avg !== null ? ` (${avg}명)` : ""}`;
};
const diffCell = (v: MainComparisonRow["after1"], applicants: number) => {
  if (typeof v !== "number") return "";
  const d = v - applicants;
  return d > 0 ? `+${d}` : String(d);
};

/** 반 수 칸 색 — 본조사 내려받기와 같음(폐강 빨강, 논의 주황, 그 밖의 반 수 초록) */
const classesColor = (v: string) => (v === "폐강" ? "FF0000" : v === "논의" ? "FF9900" : v && v !== "개설" ? "008000" : "000000");
const diffColor = (v: string) => (v.startsWith("+") ? "008000" : v.startsWith("-") ? "FF0000" : "000000");

export function exportMainComparison(rows: MainComparisonRow[], title: string, fileName: string) {
  const aoa: (string | number)[][] = [
    [title, ...HEAD.slice(1).map(() => "")],
    [`'${NOT_IN_LIST}' = 변경 후 명단(변경 시간표)에 그 과목이 없음 — 반 고정 과목처럼 변경 대상이 아니거나 모두 빠진 과목`, ...HEAD.slice(1).map(() => "")],
    HEAD,
    ...rows.map((r) => [
      r.group,
      r.semester,
      r.subject,
      r.applicantsDisplay,
      r.classes,
      r.status,
      afterCell(r.after1, r.classes),
      diffCell(r.after1, r.applicants),
      afterCell(r.after2, r.classes),
      diffCell(r.after2, r.applicants),
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const last = HEAD.length - 1;
  const top = 3;

  // 같은 선택군(0열), 같은 선택군 안의 같은 학기(1열)를 세로로 합침
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: last } }, { s: { r: 1, c: 0 }, e: { r: 1, c: last } }];
  const mergeRuns = (col: number, same: (a: MainComparisonRow, b: MainComparisonRow) => boolean) => {
    for (let i = 0; i < rows.length; ) {
      let j = i + 1;
      while (j < rows.length && same(rows[i], rows[j])) j++;
      if (j - i > 1) merges.push({ s: { r: top + i, c: col }, e: { r: top + j - 1, c: col } });
      i = j;
    }
  };
  mergeRuns(0, (a, b) => a.group === b.group);
  mergeRuns(1, (a, b) => a.group === b.group && a.semester === b.semester);
  ws["!merges"] = merges;

  for (let R = 0; R < aoa.length; R++) {
    for (let C = 0; C <= last; C++) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      if (!ws[addr]) ws[addr] = { t: "s", v: "" };
      const cell = ws[addr];
      if (R === 0) cell.s = { font: font({ size: 16, bold: true }), alignment: { horizontal: "center", vertical: "center" } };
      else if (R === 1) cell.s = { font: font({ size: 9, color: { rgb: "7F7F7F" } }), alignment: { horizontal: "right", vertical: "center" } };
      else if (R === 2) {
        cell.s = {
          font: font({ size: 11, bold: true }),
          fill: { fgColor: { rgb: C >= 6 ? "E2EFDA" : "F2F2F2" } },
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
          border: { top: line("medium", "000000"), bottom: line("medium", "000000"), left: line("thin", "A6A6A6"), right: line("thin", "A6A6A6") },
        };
      } else {
        const v = String(cell.v ?? "");
        const color = C === 4 ? classesColor(v) : C === 7 || C === 9 ? diffColor(v) : v === NOT_IN_LIST ? "7F7F7F" : "000000";
        cell.s = {
          font: font({ color: { rgb: color }, bold: (C === 4 || C === 7 || C === 9) && color !== "000000" }),
          alignment: { horizontal: C === 2 ? "left" : "center", vertical: "center" },
          border: { top: line("thin", "D9D9D9"), bottom: line("thin", "D9D9D9"), left: line("thin", "D9D9D9"), right: line("thin", "D9D9D9") },
        };
      }
    }
  }

  ws["!rows"] = [{ hpx: 40 }, { hpx: 18 }, { hpx: 30 }, ...rows.map(() => ({ hpx: 22 }))];
  ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 30 }, { wch: 20 }, { wch: 15 }, { wch: 10 }, { wch: 18 }, { wch: 8 }, { wch: 18 }, { wch: 8 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "본조사 대비 변경 후");
  saveWorkbook(wb, fileName);
}
