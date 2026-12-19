"use client";

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import { useState } from "react";
import { FileText, Download } from "lucide-react";
import type { CategorySummaryRow } from "../hooks/useMainClassSummary";
import { summaryTotals } from "../hooks/useMainClassSummary";
import { ManualSubjectsPanel } from "./ManualSubjectsPanel";
import { HoursDeductionTable } from "./HoursDeductionTable";
import type { ManualSubject } from "../lib/manualSubjects";
import type { HoursDeduction } from "../lib/hoursDeductions";
import type { GradeKey } from "../../../types";
import { TotalClassesField } from "../../year-data/components/TotalClassesField";
import type { AutoClassCount } from "../../year-data/lib/classCount";

interface CategorySummaryStepProps {
  handleExportCategorySummary: () => void;
  categorySummaryData: CategorySummaryRow[];
  totalClasses: { [key in GradeKey]: number };
  setTotalClasses: React.Dispatch<React.SetStateAction<{ [key in GradeKey]: number }>>;
  /** 기초자료 학생 명단에서 센 반 수(현 1·2학년 자리). 있는 학년은 입력칸 대신 이 값을 보여 줍니다. */
  autoClassCounts?: Partial<Record<GradeKey, AutoClassCount>>;
  setManualClassCounts: React.Dispatch<React.SetStateAction<{ [subjectKey: string]: number }>>;
  headTeacherCategoryInput: string;
  setHeadTeacherCategoryInput: (value: string) => void;
  headTeacherReductions: { [category: string]: number };
  setHeadTeacherReductions: React.Dispatch<React.SetStateAction<{ [category: string]: number }>>;
  teacherCounts: { [category: string]: number };
  setTeacherCounts: React.Dispatch<React.SetStateAction<{ [category: string]: number }>>;
  editingTeachers: { [category: string]: boolean };
  setEditingTeachers: React.Dispatch<React.SetStateAction<{ [category: string]: boolean }>>;
  manualClassCounts: { [subjectKey: string]: number };
  editingClasses: { [subjectKey: string]: boolean };
  setEditingClasses: React.Dispatch<React.SetStateAction<{ [subjectKey: string]: boolean }>>;
  /** 사용자가 「추가 과목」 탭에서 직접 보탠 과목 — 표의 시수에 이미 더해져 있습니다. */
  manualSubjects: ManualSubject[];
  setManualSubjects: React.Dispatch<React.SetStateAction<ManualSubject[]>>;
  /** 표 아래 「시수를 가져가는 사람」 — 적은 시수는 교과별 총 시수에서 이미 빠져 있습니다. */
  hoursDeductions: HoursDeduction[];
  setHoursDeductions: React.Dispatch<React.SetStateAction<HoursDeduction[]>>;
}

export function CategorySummaryStep({
  handleExportCategorySummary,
  categorySummaryData,
  totalClasses,
  setTotalClasses,
  autoClassCounts = {},
  setManualClassCounts,
  headTeacherCategoryInput,
  setHeadTeacherCategoryInput,
  headTeacherReductions,
  setHeadTeacherReductions,
  teacherCounts,
  setTeacherCounts,
  editingTeachers,
  setEditingTeachers,
  manualClassCounts,
  editingClasses,
  setEditingClasses,
  manualSubjects,
  setManualSubjects,
  hoursDeductions,
  setHoursDeductions,
}: CategorySummaryStepProps) {
  // 화면 안의 보기 전환(시수 정리표 ↔ 추가 과목 입력)만 담당하는 UI 상태라 저장하지 않습니다.
  const [view, setView] = useState<"table" | "manual">("table");
  const totalSem1Hours = categorySummaryData.reduce((acc, row) => acc + (row.sem1?.subjectHours || 0), 0);
  const totalSem2Hours = categorySummaryData.reduce((acc, row) => acc + (row.sem2?.subjectHours || 0), 0);
  // 학기·1년 총계는 수석교사 감축과 「시수를 가져가는 사람」을 뺀 최종 값
  const totals = summaryTotals(categorySummaryData, hoursDeductions);
  const totalYearHours = totals.finalYear;
  const cut1 = totals.head1 + totals.extra1;
  const cut2 = totals.head2 + totals.extra2;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2">
            <FileText className="w-6 h-6 text-amber-600" />
            교과(군)별 시수 정리
          </h2>
          <DownloadPreview run={handleExportCategorySummary}>
            <button
              onClick={handleExportCategorySummary}
              disabled={categorySummaryData.length === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-xl transition-colors shadow-lg shadow-emerald-500/25 flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              엑셀 다운로드
            </button>
          </DownloadPreview>
          <div className="flex gap-1 p-1 bg-stone-100 rounded-xl border border-stone-200">
            {([["table", "시수 정리표"], ["manual", `추가 과목${manualSubjects.length ? ` (${manualSubjects.length})` : ""}`]] as const).map(([v, label]) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${view === v ? "bg-white text-stone-900 shadow border border-stone-200" : "text-stone-500 hover:text-stone-800 hover:bg-white/70"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-4 bg-stone-100 p-3 rounded-xl border border-stone-300">
          {/* 현 1·2학년 자리는 기초자료 학생 명단에서 자동으로 세고, 예비 1학년(1학년)만 직접 입력합니다 */}
          {([["pre1", "1학년", "1_"], ["grade1", "2학년", "2_"], ["grade2", "3학년", "3_"]] as const).map(([g, label, prefix]) => (
            <TotalClassesField
              key={g}
              label={`${label} 전체 반:`}
              value={totalClasses[g]}
              auto={autoClassCounts[g]}
              onChange={n => {
                setTotalClasses(p => ({ ...p, [g]: n }));
                setManualClassCounts(p => { const next = { ...p }; Object.keys(next).forEach(k => { if (k.startsWith(prefix) && !k.endsWith("_split")) delete next[k]; }); return next; });
              }}
            />
          ))}
        </div>
        <div className="flex gap-2 bg-rose-50 p-3 rounded-xl border border-rose-200 items-center mt-4 md:mt-0">
          <span className="text-sm text-rose-700 font-medium">수석교사 감축 시수:</span>
          <select
            className="bg-white border border-stone-300 rounded px-2 py-1 text-sm text-stone-800 w-28"
            value={headTeacherCategoryInput}
            onChange={e => setHeadTeacherCategoryInput(e.target.value)}
          >
            <option value="">교과 선택</option>
            {Array.from(new Set(categorySummaryData.filter(r => r.isFirstRow).map(r => r.category))).map(cat => (
              <option key={cat} value={cat}>
                {cat} {headTeacherReductions[cat] ? `(-${headTeacherReductions[cat]})` : ""}
              </option>
            ))}
          </select>
          {headTeacherCategoryInput && (
            <input
              type="number"
              placeholder="시수"
              className="w-16 bg-white border border-stone-300 rounded px-2 py-1 text-center text-sm text-stone-800"
              value={headTeacherReductions[headTeacherCategoryInput] || ""}
              onChange={e => {
                const val = Number(e.target.value);
                setHeadTeacherReductions(p => {
                  const next = { ...p };
                  if (!val || val === 0) delete next[headTeacherCategoryInput];
                  else next[headTeacherCategoryInput] = val;
                  return next;
                });
              }}
            />
          )}
        </div>
      </div>
      {view === "manual" ? (
        <ManualSubjectsPanel
          manualSubjects={manualSubjects}
          setManualSubjects={setManualSubjects}
          categoryOptions={Array.from(new Set(categorySummaryData.map(r => r.category)))}
          totalClasses={totalClasses}
        />
      ) : (
      <>
      <div className="bg-stone-100 rounded-2xl border border-stone-300 overflow-hidden shadow-inner overflow-x-auto">
        <table className="w-full text-sm text-left text-stone-600">
          <thead className="text-xs text-stone-600 bg-stone-100 sticky top-0 uppercase z-10 border-b border-stone-300">
            <tr>
              <th rowSpan={2} className="px-4 py-3 text-center border-r border-stone-300">교과</th>
              <th rowSpan={2} className="px-4 py-3 text-center border-r border-stone-300">교사 수</th>
              <th colSpan={7} className="px-4 py-3 text-center border-r border-stone-300 border-b border-stone-300">1학기</th>
              <th colSpan={7} className="px-4 py-3 text-center border-r border-stone-300 border-b border-stone-300">2학기</th>
              <th rowSpan={2} className="px-4 py-3 text-center border-r border-stone-300">교과별<br />1년 시수</th>
              <th rowSpan={2} className="px-4 py-3 text-center">교과별<br />1년 평균<br />(학기당 평균)</th>
            </tr>
            <tr>
              <th className="px-4 py-2 text-center border-r border-stone-300">학년</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">과목명</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">운영학점</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">개설반</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">과목별 시수</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">교과별 총 시수</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">교과별 평균시수</th>

              <th className="px-4 py-2 text-center border-r border-stone-300">학년</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">과목명</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">운영학점</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">개설반</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">과목별 시수</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">교과별 총 시수</th>
              <th className="px-4 py-2 text-center border-r border-stone-300">교과별 평균시수</th>
            </tr>
          </thead>
          <tbody className="">
            {categorySummaryData.length > 0 ? (
              categorySummaryData.map((row, idx) => {
                const bg1 = row.sem1 ? (row.sem1.isManual ? "bg-sky-100" : row.sem1.isElective ? "bg-amber-50" : "bg-emerald-500/10") : "";
                const bg2 = row.sem2 ? (row.sem2.isManual ? "bg-sky-100" : row.sem2.isElective ? "bg-amber-50" : "bg-emerald-500/10") : "";
                return (
                  <tr key={`${row.category}-${idx}`} className={`hover:bg-stone-100 transition-colors border-b border-stone-300 ${row.isFirstRow ? 'border-t-2 border-t-slate-600/80' : ''}`}>
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 font-medium align-middle">
                        {row.category}
                      </td>
                    )}
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-stone-600 align-middle">
                        {editingTeachers[row.category] ? (
                          <input
                            type="number"
                            autoFocus
                            className="w-16 bg-stone-100 border border-stone-300 rounded px-2 py-1 text-center text-stone-800"
                            value={teacherCounts[row.category] || ""}
                            onChange={(e) => setTeacherCounts(p => ({ ...p, [row.category]: Number(e.target.value) || 0 }))}
                            onKeyDown={e => { if (e.key === 'Enter') setEditingTeachers(p => ({ ...p, [row.category]: false })) }}
                            onBlur={() => setEditingTeachers(p => ({ ...p, [row.category]: false }))}
                            placeholder="0"
                          />
                        ) : (
                          <span className="cursor-pointer hover:text-amber-600 font-medium" onClick={() => setEditingTeachers(p => ({ ...p, [row.category]: true }))} title="클릭하여 수동 입력">
                            {teacherCounts[row.category] || 0}
                          </span>
                        )}
                      </td>
                    )}

                    {/* 1학기 */}
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg1}`}>{row.sem1?.gradeLabel || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-800 ${bg1}`}>{row.sem1?.subject || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg1}`}>{row.sem1?.credits || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg1}`}>
                      {row.sem1 ? (() => {
                        // 추가 과목의 반 수는 「추가 과목」 화면에서만 고칩니다(지정과목용 수동 입력 키와 섞이지 않게)
                        if (row.sem1.isManual) return row.sem1.classCount;
                        const key = `${row.sem1.gradeLabel}_${row.sem1.subject}_1${row.sem1.isSplit ? '_split' : ''}`;
                        const displayVal = manualClassCounts[key] !== undefined ? manualClassCounts[key] : row.sem1.classCount;

                        if (editingClasses[key]) {
                          return (
                            <input
                              type="number"
                              autoFocus
                              className="w-16 bg-stone-100 border border-stone-300 rounded px-2 py-1 text-center text-stone-800"
                              defaultValue={displayVal}
                              onFocus={e => e.target.select()}
                              onChange={(e) => {
                                // 지금 반 수에서 시작(화살표도 여기서 위·아래). 비우면 직접 고친 값을 지워 원래 반 수로
                                const v = e.target.value;
                                setManualClassCounts(p => {
                                  const next = { ...p };
                                  if (v === "") delete next[key];
                                  else next[key] = Math.max(0, Number(v) || 0);
                                  return next;
                                });
                              }}
                              onKeyDown={e => { if (e.key === 'Enter') setEditingClasses(p => ({ ...p, [key]: false })) }}
                              onBlur={() => setEditingClasses(p => ({ ...p, [key]: false }))}
                            />
                          );
                        } else {
                          return (
                            <span
                              className={`cursor-pointer hover:text-amber-600 ${manualClassCounts[key] !== undefined ? "rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800" : "font-medium"}`}
                              onClick={() => setEditingClasses(p => ({ ...p, [key]: true }))}
                              title={manualClassCounts[key] !== undefined ? "직접 고친 반 수입니다 — 칸을 비우면 원래 반 수로 돌아갑니다" : "클릭하여 수동 입력"}
                            >
                              {displayVal || 0}
                            </span>
                          );
                        }
                      })() : ""}
                    </td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg1}`}>{row.sem1?.subjectHours !== undefined ? row.sem1.subjectHours : ""}</td>
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-stone-600 font-semibold align-middle">
                        {row.sem1TotalOriginal > row.sem1Total ? (
                          <div className="flex flex-col items-center">
                            <span>{row.sem1Total}</span>
                            <span className="text-[10px] text-rose-700 font-normal opacity-80 mt-1">({row.sem1TotalOriginal}-{row.sem1TotalOriginal - row.sem1Total})</span>
                          </div>
                        ) : (
                          row.sem1Total || 0
                        )}
                      </td>
                    )}
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-amber-700 font-semibold align-middle">
                        {row.sem1Avg}
                      </td>
                    )}

                    {/* 2학기 */}
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg2}`}>{row.sem2?.gradeLabel || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-800 ${bg2}`}>{row.sem2?.subject || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg2}`}>{row.sem2?.credits || ""}</td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg2}`}>
                      {row.sem2 ? (() => {
                        if (row.sem2.isManual) return row.sem2.classCount;
                        const key = `${row.sem2.gradeLabel}_${row.sem2.subject}_2${row.sem2.isSplit ? '_split' : ''}`;
                        const displayVal = manualClassCounts[key] !== undefined ? manualClassCounts[key] : row.sem2.classCount;

                        if (editingClasses[key]) {
                          return (
                            <input
                              type="number"
                              autoFocus
                              className="w-16 bg-stone-100 border border-stone-300 rounded px-2 py-1 text-center text-stone-800"
                              defaultValue={displayVal}
                              onFocus={e => e.target.select()}
                              onChange={(e) => {
                                // 지금 반 수에서 시작(화살표도 여기서 위·아래). 비우면 직접 고친 값을 지워 원래 반 수로
                                const v = e.target.value;
                                setManualClassCounts(p => {
                                  const next = { ...p };
                                  if (v === "") delete next[key];
                                  else next[key] = Math.max(0, Number(v) || 0);
                                  return next;
                                });
                              }}
                              onKeyDown={e => { if (e.key === 'Enter') setEditingClasses(p => ({ ...p, [key]: false })) }}
                              onBlur={() => setEditingClasses(p => ({ ...p, [key]: false }))}
                            />
                          );
                        } else {
                          return (
                            <span
                              className={`cursor-pointer hover:text-amber-600 ${manualClassCounts[key] !== undefined ? "rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800" : "font-medium"}`}
                              onClick={() => setEditingClasses(p => ({ ...p, [key]: true }))}
                              title={manualClassCounts[key] !== undefined ? "직접 고친 반 수입니다 — 칸을 비우면 원래 반 수로 돌아갑니다" : "클릭하여 수동 입력"}
                            >
                              {displayVal || 0}
                            </span>
                          );
                        }
                      })() : ""}
                    </td>
                    <td className={`px-4 py-3 text-center border-r border-stone-300 text-stone-600 ${bg2}`}>{row.sem2?.subjectHours !== undefined ? row.sem2.subjectHours : ""}</td>
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-stone-600 font-semibold align-middle">
                        {row.sem2TotalOriginal > row.sem2Total ? (
                          <div className="flex flex-col items-center">
                            <span>{row.sem2Total}</span>
                            <span className="text-[10px] text-rose-700 font-normal opacity-80 mt-1">({row.sem2TotalOriginal}-{row.sem2TotalOriginal - row.sem2Total})</span>
                          </div>
                        ) : (
                          row.sem2Total || 0
                        )}
                      </td>
                    )}
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-amber-700 font-semibold align-middle">
                        {row.sem2Avg}
                      </td>
                    )}

                    {/* 1년 시수 및 1년 평균 */}
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center border-r border-stone-300 text-emerald-700 font-bold align-middle">
                        {row.yearTotal || 0}
                      </td>
                    )}
                    {row.isFirstRow && (
                      <td rowSpan={row.rowSpan} className="px-4 py-3 text-center text-emerald-700 font-bold align-middle">
                        {row.yearAvg}
                      </td>
                    )}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={18} className="px-4 py-8 text-center text-stone-600">
                  데이터가 없습니다. 「기초자료」 탭에서 교육과정 편성표를 입력해 주세요.
                </td>
              </tr>
            )}
            {categorySummaryData.length > 0 && (
              <tr className="bg-amber-100 font-bold border-t-2 border-stone-300 hover:bg-indigo-900/60 transition-colors">
                <td colSpan={6} className="px-4 py-4 text-center border-r border-stone-300 text-amber-700">총계</td>
                <td className="px-4 py-4 text-center border-r border-stone-300 text-amber-700">{totalSem1Hours}</td>
                <td className="px-4 py-4 text-center border-r border-stone-300 text-amber-700">
                  {totals.final1}
                  {cut1 > 0 && <span className="block text-[10px] text-rose-700 font-normal">({totals.orig1}-{cut1})</span>}
                </td>
                <td colSpan={5} className="px-4 py-4 border-r border-stone-300"></td>
                <td className="px-4 py-4 text-center border-r border-stone-300 text-amber-700">{totalSem2Hours}</td>
                <td className="px-4 py-4 text-center border-r border-stone-300 text-amber-700">
                  {totals.final2}
                  {cut2 > 0 && <span className="block text-[10px] text-rose-700 font-normal">({totals.orig2}-{cut2})</span>}
                </td>
                <td className="px-4 py-4 border-r border-stone-300"></td>
                <td className="px-4 py-4 text-center border-r border-stone-300 text-emerald-700 font-extrabold">{totalYearHours}</td>
                <td className="px-4 py-4 text-center text-emerald-700 font-extrabold"></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <HoursDeductionTable
        categorySummaryData={categorySummaryData}
        hoursDeductions={hoursDeductions}
        setHoursDeductions={setHoursDeductions}
        teacherCounts={teacherCounts}
      />
      </>
      )}
    </div>
  );
}
