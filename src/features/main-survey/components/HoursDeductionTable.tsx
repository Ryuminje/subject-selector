"use client";

import { Plus, Trash2 } from "lucide-react";
import { summaryTotals, type CategorySummaryRow } from "../hooks/useMainClassSummary";
import { newHoursDeduction, type HoursDeduction } from "../lib/hoursDeductions";

interface Props {
  categorySummaryData: CategorySummaryRow[];
  hoursDeductions: HoursDeduction[];
  setHoursDeductions: React.Dispatch<React.SetStateAction<HoursDeduction[]>>;
  /** 위 시수표에 교과(군)별로 적은 교사 수 — 전체 평균시수의 인원으로 합산합니다. */
  teacherCounts: { [category: string]: number };
}

const inputCls = "px-2 py-1 border border-stone-300 rounded-lg bg-white text-stone-800 text-sm";

/**
 * 4단계 시수표 바로 아래: 시수를 가져가는 사람(그 교과 총 시수에서 빠짐)과, 수석교사 감축까지 합친 전체 시수 정리.
 */
export function HoursDeductionTable({ categorySummaryData, hoursDeductions, setHoursDeductions, teacherCounts }: Props) {
  const categories = Array.from(new Set(categorySummaryData.map(r => r.category)));
  const update = (id: string, patch: Partial<HoursDeduction>) =>
    setHoursDeductions(p => p.map(d => (d.id === id ? { ...d, ...patch } : d)));

  const t = summaryTotals(categorySummaryData, hoursDeductions);
  // 평균시수의 인원: 표의 교과(군)마다 적은 교사 수의 합(교과가 같은 이름으로 합쳐진 건 한 번만 셈)
  const totalTeachers = categories.reduce((a, c) => a + (teacherCounts[c] || 0), 0);
  const avgText = (hours: number) => (totalTeachers > 0 ? (hours / totalTeachers).toFixed(1) : "-");
  const sumSem1 = hoursDeductions.reduce((a, d) => a + (d.sem1 || 0), 0);
  const sumSem2 = hoursDeductions.reduce((a, d) => a + (d.sem2 || 0), 0);

  const lines: { label: string; a: number; b: number; c: number; tone: string; minus?: boolean }[] = [
    { label: "차감 전 시수", a: t.orig1, b: t.orig2, c: t.origYear, tone: "text-stone-700" },
    { label: "수석교사 감축", a: t.head1, b: t.head2, c: t.headYear, tone: "text-rose-700", minus: true },
    { label: `시수를 가져가는 사람${t.un1 + t.un2 > 0 ? ` (교과 미선택 ${t.un1 + t.un2} 포함)` : ""}`, a: t.extra1, b: t.extra2, c: t.extraYear, tone: "text-rose-700", minus: true },
    { label: "최종 시수", a: t.final1, b: t.final2, c: t.finalYear, tone: "text-emerald-700 font-bold" },
  ];

  return (
    <div className="mt-6 space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-3 mb-2">
          <h3 className="text-base font-semibold text-stone-900">시수를 가져가는 사람</h3>
          <span className="text-xs text-stone-600">적은 시수는 고른 교과(군)의 학기별 총 시수에서 빠지고, 평균시수도 뺀 값으로 계산합니다.</span>
          <button
            onClick={() => setHoursDeductions(p => [...p, newHoursDeduction()])}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-semibold rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> 사람 추가
          </button>
        </div>
        <div className="bg-stone-100 rounded-2xl border border-stone-300 overflow-x-auto">
          <table className="w-full text-sm text-stone-600">
            <thead className="text-xs bg-stone-100 border-b border-stone-300">
              <tr>
                {["이름·구분", "교과(군)", "1학기 시수", "2학기 시수", "비고", ""].map((h, i) => (
                  <th key={i} className="px-3 py-2 text-center border-r border-stone-300 font-medium last:border-r-0">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hoursDeductions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-stone-500">
                    「사람 추가」를 눌러 시수를 가져가는 사람과 교과(군), 학기별 시수를 적어 주세요.
                  </td>
                </tr>
              ) : (
                hoursDeductions.map(d => {
                  const missing = !!d.category && !categories.includes(d.category.trim());
                  return (
                    <tr key={d.id} className="border-b border-stone-300 bg-rose-50/50">
                      <td className="px-2 py-1">
                        <input className={`${inputCls} w-40`} value={d.name} placeholder="예: 부장 ○○○" onChange={e => update(d.id, { name: e.target.value })} />
                      </td>
                      <td className="px-2 py-1 text-center">
                        <select className={inputCls} value={d.category} onChange={e => update(d.id, { category: e.target.value })}>
                          <option value="">교과 선택</option>
                          {/* 표에서 사라진 교과도 선택된 채로 보이게 하고, 아래 경고로 알린다 */}
                          {missing && <option value={d.category}>{d.category}</option>}
                          {categories.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                        {(missing || !d.category) && (
                          <div className="text-[11px] text-rose-700 mt-0.5">
                            {missing ? "표에 없는 교과라" : "교과를 고르지 않아"} 총계에서만 빠집니다
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1 text-center">
                        <input type="number" min={0} className={`${inputCls} w-16 text-center`} value={d.sem1 || ""} placeholder="0" onChange={e => update(d.id, { sem1: Number(e.target.value) || 0 })} />
                      </td>
                      <td className="px-2 py-1 text-center">
                        <input type="number" min={0} className={`${inputCls} w-16 text-center`} value={d.sem2 || ""} placeholder="0" onChange={e => update(d.id, { sem2: Number(e.target.value) || 0 })} />
                      </td>
                      <td className="px-2 py-1">
                        <input className={`${inputCls} w-full min-w-40`} value={d.note} placeholder="예: 보직 감축" onChange={e => update(d.id, { note: e.target.value })} />
                      </td>
                      <td className="px-2 py-1 text-center">
                        <button onClick={() => setHoursDeductions(p => p.filter(x => x.id !== d.id))} className="p-1 text-stone-400 hover:text-rose-600" aria-label="삭제">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
              {hoursDeductions.length > 0 && (
                <tr className="bg-rose-100 font-bold">
                  <td colSpan={2} className="px-3 py-2 text-center text-rose-700">합계</td>
                  <td className="px-3 py-2 text-center text-rose-700">{sumSem1}</td>
                  <td className="px-3 py-2 text-center text-rose-700">{sumSem2}</td>
                  <td colSpan={2} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="text-base font-semibold text-stone-900 mb-2">전체 시수</h3>
        <div className="bg-stone-100 rounded-2xl border border-stone-300 overflow-x-auto max-w-2xl">
          <table className="w-full text-sm text-stone-600">
            <thead className="text-xs bg-stone-100 border-b border-stone-300">
              <tr>
                <th className="px-3 py-2 text-left font-medium border-r border-stone-300">구분</th>
                <th className="px-3 py-2 text-center font-medium border-r border-stone-300">1학기</th>
                <th className="px-3 py-2 text-center font-medium border-r border-stone-300">2학기</th>
                <th className="px-3 py-2 text-center font-medium">1년</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(l => (
                <tr key={l.label} className={`border-b border-stone-300 last:border-b-0 ${l.label === "최종 시수" ? "bg-amber-100" : ""}`}>
                  <td className={`px-3 py-2 border-r border-stone-300 ${l.tone}`}>{l.minus ? "− " : ""}{l.label}</td>
                  {[l.a, l.b, l.c].map((v, i) => (
                    <td key={i} className={`px-3 py-2 text-center ${i < 2 ? "border-r border-stone-300" : ""} ${l.tone}`}>
                      {l.minus && v > 0 ? `−${v}` : v}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t-2 border-stone-300 border-b border-stone-300">
                <td className="px-3 py-2 border-r border-stone-300 text-stone-700">전체 교사 수</td>
                <td colSpan={3} className="px-3 py-2 text-center text-stone-700">
                  {totalTeachers > 0 ? (
                    <>
                      <b className="font-semibold">{totalTeachers}명</b>
                      <span className="text-xs text-stone-500"> (위 표의 교과(군)별 교사 수를 모두 더한 값)</span>
                    </>
                  ) : (
                    <span className="text-xs text-stone-500">위 표의 교사 수 칸에 교과(군)별 인원을 적으면 계산됩니다</span>
                  )}
                </td>
              </tr>
              <tr className="bg-amber-50">
                <td className="px-3 py-2 border-r border-stone-300 text-amber-700 font-semibold">
                  평균시수{totalTeachers > 0 ? ` (전체 ${totalTeachers}명 기준)` : ""}
                </td>
                <td className="px-3 py-2 text-center border-r border-stone-300 text-amber-700 font-semibold">{avgText(t.final1)}</td>
                <td className="px-3 py-2 text-center border-r border-stone-300 text-amber-700 font-semibold">{avgText(t.final2)}</td>
                <td className="px-3 py-2 text-center text-amber-700 font-semibold">
                  {avgText(t.finalYear)}
                  {totalTeachers > 0 && <span className="block text-[10px] font-normal">(학기당 {(t.finalYear / totalTeachers / 2).toFixed(1)})</span>}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
