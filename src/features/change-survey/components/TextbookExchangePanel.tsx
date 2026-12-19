"use client";

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import { useState } from "react";
import { Download } from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { saveWorkbook } from "@/lib/saveWorkbook";
import { exchangeTables, type ExchangeResult, type ExchangeTable } from "../lib/textbookExchange";
import type { SortMode } from "../lib/rosterView";

const thin = { style: "thin", color: { rgb: "000000" } };
const border = { top: thin, bottom: thin, left: thin, right: thin };

function download(tables: ExchangeTable[], fileName: string) {
  const wb = XLSX.utils.book_new();
  tables.forEach((t) => {
    const ws = XLSX.utils.aoa_to_sheet([t.header, ...t.rows]);
    [t.header, ...t.rows].forEach((row, r) =>
      row.forEach((_, c) => {
        ws[XLSX.utils.encode_cell({ r, c })].s = {
          border,
          alignment: { horizontal: "center", vertical: "center" },
          ...(r === 0 ? { font: { bold: true }, fill: { fgColor: { rgb: "FDE68A" } } } : {}),
        };
      }),
    );
    ws["!cols"] = t.header.map(() => ({ wch: 16 }));
    XLSX.utils.book_append_sheet(wb, ws, t.name);
  });
  saveWorkbook(wb, fileName);
}

interface Props {
  result: ExchangeResult;
  sortMode: SortMode;
  /** 내려받는 순간의 시각을 붙이려고 함수로 받는다 */
  fileName: () => string;
}

/** 5단계 「교과서 교환」 — 요약, 표 미리 보기, 같은 내용의 엑셀 */
export function TextbookExchangePanel({ result, sortMode, fileName }: Props) {
  const [active, setActive] = useState(0);
  const tables = exchangeTables(result, sortMode);
  const table = tables[active];

  if (result.changedStudents === 0) {
    return (
      <div className="bg-stone-100 rounded-2xl border border-stone-300 px-4 py-10 text-center text-stone-600 break-keep">
        바뀐 과목이 없습니다. 4단계에서 선택과목 변경을 입력하면 교환 명단이 만들어집니다.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-stone-700 break-keep">
          바뀐 학생 <b>{result.changedStudents}</b>명 · 맞교환 <b>{result.swaps.length}</b>쌍 · 3명 돌리기 <b>{result.cycles.length}</b>조 · 전달 <b>{result.gives.length}</b>건 · 선생님께 반납{" "}
          <b>{result.collect.length}</b>권 · 직접 구매 <b>{result.distribute.length}</b>권
        </p>
        <DownloadPreview run={() => download(tables, fileName())}>
          <button
            onClick={() => download(tables, fileName())}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-lg shadow-md transition-all whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            교과서 교환 명단 엑셀
          </button>
        </DownloadPreview>
      </div>

      <div className="flex flex-wrap gap-2">
        {tables.map((t, i) => (
          <button
            key={t.name}
            onClick={() => setActive(i)}
            aria-pressed={i === active}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium border transition-all whitespace-nowrap ${
              i === active ? "bg-amber-500 border-amber-500 text-stone-900" : "bg-white border-stone-300 text-stone-700 hover:bg-stone-100"
            }`}
          >
            {t.name} ({t.rows.length})
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-stone-300 overflow-x-auto">
        <table className="w-full text-sm text-stone-800">
          <thead className="bg-amber-100">
            <tr>
              {table.header.map((h, i) => (
                <th key={i} className="px-3 py-2 text-center border border-stone-300 whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.length === 0 ? (
              <tr>
                <td colSpan={table.header.length} className="px-3 py-6 text-center text-stone-500">해당 없음</td>
              </tr>
            ) : (
              table.rows.map((row, r) => (
                <tr key={r} className="hover:bg-amber-50">
                  {row.map((cell, c) => (
                    <td key={c} className="px-3 py-1.5 text-center border border-stone-200 whitespace-nowrap">{cell}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
