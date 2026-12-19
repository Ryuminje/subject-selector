"use client";

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import React from "react";
import { FileText, Download } from "lucide-react";
import { ChangeGradeLabel } from "../../year-data/components/ChangeGradeLabel";
import type { ChangeGradeKey, GradeStringArrays, Step6Row } from "../types";
import { allIdsOf } from "../lib/semester";
import { makeIdLookup, makeShownId, sortForDisplay, type IdMode } from "../lib/rosterView";
import { useYearData } from "../../year-data/YearDataContext";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";

type AdjustmentLog = Record<string, { beforeStr: string; afterStr: string; status: 'success' | 'failed'; reason?: string; source?: 'applicant' | 'arbitrary' }[]>;

interface AnalysisStepProps {
  /** 맨 위 "학번 기준" — 학번 표시, 반 보기, 순서에 적용 */
  idMode: IdMode;
  /** 선택한 학기 이름("1학기"/"2학기") — 과목 열 제목 */
  semesterLabel: string;
  changeActiveGrade: ChangeGradeKey;
  setChangeActiveGrade: (grade: ChangeGradeKey) => void;
  handleExportStep6: () => void;
  step6Data: Step6Row[];
  showOnlyApplicants: boolean;
  setShowOnlyApplicants: (v: boolean) => void;
  timeSlots: GradeStringArrays;
  adjustmentLog: AdjustmentLog;
}

export function AnalysisStep({
  idMode,
  semesterLabel,
  changeActiveGrade,
  setChangeActiveGrade,
  handleExportStep6,
  step6Data,
  showOnlyApplicants,
  setShowOnlyApplicants,
  timeSlots,
  adjustmentLog,
}: AnalysisStepProps) {
  // 반별 보기 — 한 번에 수백 명을 그리면 느려서, 이 화면에 들어오면 먼저 1반(가장 앞 반)만 보여 준다.
  // 학번은 5자리(학년 1 + 반 2 + 번호 2)라 뒤에서 4~3번째 두 자리가 반이다(타임 배정이 쓰는 id.slice(0, -2) 반 키와 같은 규칙).
  // 반 보기와 순서는 화면에 보이는 학번(맨 위 "학번 기준")을 따른다.
  const { roster, workYear } = useYearData();
  const shownId = makeShownId(step6Data, makeIdLookup(roster, workYear - CHANGE_OFFSETS[changeActiveGrade]), idMode);
  const classOf = (id: string) => shownId(id).trim().slice(-4, -2);
  const rows = sortForDisplay(step6Data, (r) => shownId(r.id), "id");
  const classes = [...new Set(rows.map((r) => classOf(r.id)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  // "" = 아직 고르지 않음(→ 첫 반), "all" = 전체. 고른 반이 이 학년에 없으면(학년을 바꾼 경우) 첫 반으로 돌아간다.
  const [pickedClass, setPickedClass] = React.useState("");
  const activeClass = pickedClass === "all" ? "all" : classes.includes(pickedClass) ? pickedClass : (classes[0] ?? "all");
  // 학번·이름 검색 — 적으면 반 보기와 상관없이 이 학년 전체에서 찾는다. 학번은 몇 학년 때 학번을 적어도 된다(명단의 같은 학생 학번 전부와 비교).
  const idsOfRow = React.useMemo(() => {
    const cohortRoster = roster.filter((r) => r.cohort === workYear - CHANGE_OFFSETS[changeActiveGrade]);
    return new Map(step6Data.map((r) => [r.id, allIdsOf(String(r.id).trim(), cohortRoster)] as const));
  }, [step6Data, roster, workYear, changeActiveGrade]);
  const [query, setQuery] = React.useState("");
  const q = query.replace(/\s+/g, "");
  const searching = q !== "";
  const classRows = searching
    ? rows.filter((r) => r.name.replace(/\s+/g, "").includes(q) || (idsOfRow.get(r.id) ?? [r.id]).some((id) => id.includes(q)))
    : activeClass === "all" ? rows : rows.filter((r) => classOf(r.id) === activeClass);
  const visibleRows = showOnlyApplicants
    ? classRows.filter((row) => adjustmentLog[row.id]?.some((l) => l.status === "success" && l.source === "applicant"))
    : classRows;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* BasicStep.tsx와 같은 이유로 flex-wrap·break-keep을 둡니다 — 자세한 설명은 그쪽 주석 참고. */}
      <div className="flex justify-between items-center gap-3 flex-wrap mb-2">
        <div>
          <div className="flex items-center gap-4 flex-wrap">
            <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2 break-keep">
              <FileText className="w-6 h-6 text-amber-600 shrink-0" />
              다년도 수강 내역 위계 및 분석
            </h2>
            <div className="flex items-center gap-2 bg-stone-100 px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-medium mt-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500/50 border border-amber-500"></span>
              <span className="text-amber-700">학생 직접 변경자 (4단계 수동 신청 반영)</span>
            </div>
          </div>
          <p className="text-stone-600 text-sm mt-1 mb-4 ml-8">
            * 위계성 검사는 「기초자료」 탭에서 설정한 위계 규칙을 그대로 적용합니다.
          </p>
        </div>

        <div className="flex items-center gap-4 flex-wrap -mt-4">
          <DownloadPreview run={handleExportStep6}>
            <button
              onClick={handleExportStep6}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-xl transition-colors shadow-lg shadow-emerald-500/25 flex items-center gap-2 whitespace-nowrap"
              disabled={step6Data.length === 0}
            >
              <Download className="w-4 h-4" />
              엑셀 다운로드
            </button>
          </DownloadPreview>
          <button
            onClick={() => setShowOnlyApplicants(!showOnlyApplicants)}
            className={`px-4 py-2 text-sm font-medium rounded-lg border transition-colors flex items-center gap-2 whitespace-nowrap ${
              showOnlyApplicants
                ? "bg-amber-500/20 border-amber-500/50 text-amber-700"
                : "bg-stone-100 border-stone-300 text-stone-900 hover:text-stone-900"
            }`}
          >
            직접 변경자만 보기
          </button>
          <div className="flex bg-stone-100 p-1 rounded-xl shrink-0">
            <button
              onClick={() => setChangeActiveGrade("grade2")}
              className={`px-6 py-2 rounded-lg font-medium transition-all whitespace-nowrap ${changeActiveGrade === "grade2"
                  ? "bg-amber-500 text-stone-900 shadow-md"
                  : "text-stone-900 hover:text-stone-900"
                }`}
            >
              <ChangeGradeLabel grade="grade2" />
            </button>
            <button
              onClick={() => setChangeActiveGrade("grade3")}
              className={`px-6 py-2 rounded-lg font-medium transition-all whitespace-nowrap ${changeActiveGrade === "grade3"
                  ? "bg-amber-500 text-stone-900 shadow-md"
                  : "text-stone-900 hover:text-stone-900"
                }`}
            >
              <ChangeGradeLabel grade="grade3" />
            </button>
          </div>
        </div>
      </div>

      {step6Data.length === 0 ? (
        <div className="bg-white/70 border border-stone-200 rounded-2xl p-8 text-center">
          <p className="text-stone-600">선택하신 학년의 데이터가 아직 없습니다.</p>
        </div>
      ) : (
        <div className="bg-white/70 border border-stone-200 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-2 flex-wrap px-4 py-2.5 border-b border-stone-200 bg-stone-50 text-sm">
            <span className="font-semibold text-stone-700">반 보기</span>
            {classes.map((c) => (
              <button
                key={c}
                onClick={() => { setPickedClass(c); setQuery(""); }}
                className={`px-3 py-1 rounded-lg border font-medium transition-colors whitespace-nowrap ${!searching && activeClass === c
                    ? "bg-amber-500 border-amber-500 text-stone-900 shadow-sm"
                    : "bg-white border-stone-300 text-stone-700 hover:bg-amber-50"
                  }`}
              >
                {Number(c)}반
              </button>
            ))}
            <button
              onClick={() => { setPickedClass("all"); setQuery(""); }}
              className={`px-3 py-1 rounded-lg border font-medium transition-colors whitespace-nowrap ${!searching && activeClass === "all"
                  ? "bg-amber-500 border-amber-500 text-stone-900 shadow-sm"
                  : "bg-white border-stone-300 text-stone-700 hover:bg-amber-50"
                }`}
              title="전체 학생을 한꺼번에 그립니다(학생이 많으면 느릴 수 있습니다)"
            >
              전체
            </button>
            <div className="relative ml-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="학번·이름 검색"
                aria-label="학번 또는 이름으로 학생 찾기"
                className="w-44 px-3 py-1 rounded-lg border border-stone-300 bg-white text-stone-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-400"
              />
              {searching && (
                <button
                  onClick={() => setQuery("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 px-1 text-stone-500 hover:text-stone-800"
                  title="검색 지우기"
                  aria-label="검색 지우기"
                >
                  ✕
                </button>
              )}
            </div>
            <span className="ml-auto text-xs text-stone-500">
              {searching ? `'${query.trim()}' 검색 결과 ${visibleRows.length}명 (이 학년 전체에서 찾음)` : `${visibleRows.length}명 표시 중`} · 이 학년 전체 {step6Data.length}명 (엑셀 다운로드는 전체)
            </span>
          </div>
          <div className="overflow-auto max-h-[650px] relative">
            <table className="w-full text-sm text-left text-stone-600 border-collapse">
              <thead className="text-xs text-stone-600 uppercase bg-white border-b border-stone-200">
                <tr>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 left-0 z-40 bg-white min-w-[50px] max-w-[50px] border-r border-b border-stone-200 text-center align-middle">순번</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 left-[50px] z-40 bg-white min-w-[80px] max-w-[80px] border-r border-b border-stone-200 text-center align-middle">학번</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 left-[130px] z-40 bg-white min-w-[80px] max-w-[80px] border-r border-b border-stone-200 text-center shadow-[2px_0_5px_rgba(0,0,0,0.3)] align-middle">이름</th>
                  <th rowSpan={2} className="px-2 py-2.5 text-center whitespace-nowrap sticky top-0 z-10 bg-white border-r border-b border-stone-200 align-middle">과거 이수 과목</th>
                  <th colSpan={timeSlots[changeActiveGrade]?.length || 1} className="px-2 py-1 text-center whitespace-nowrap sticky top-0 z-10 bg-white border-r border-b border-stone-200 text-[11px] text-stone-400">{semesterLabel} 과목</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 z-10 bg-white border-l border-b border-stone-200 text-center align-middle">기초과목</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 z-10 bg-white border-b border-stone-200 text-center align-middle">사회</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 z-10 bg-white border-b border-stone-200 text-center align-middle">과학</th>
                  <th rowSpan={2} className="px-2 py-2.5 whitespace-nowrap sticky top-0 z-10 bg-white border-b border-stone-200 align-middle">비고(중복/위계)</th>
                </tr>
                <tr>
                  {timeSlots[changeActiveGrade]?.map(slot => (
                    <th key={slot} className="px-2 py-1.5 text-center whitespace-nowrap sticky top-[25px] z-10 bg-white border-r border-b border-stone-200 text-amber-600">{slot}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, idx) => {
                  const hasChanges = adjustmentLog[row.id] && adjustmentLog[row.id].some(l => l.status === 'success' && l.source === 'applicant');
                  const highlightClass = hasChanges ? "bg-amber-500/10 text-amber-700" : "bg-white text-stone-900";
                  const nameHighlightClass = hasChanges ? "bg-amber-500/10 text-amber-700" : "bg-white text-stone-900";
                  const hoverClass = hasChanges ? "group-hover:bg-amber-500/20" : "group-hover:bg-white";
                  return (
                  <tr key={idx} className="group border-b border-stone-200 hover:bg-stone-100">
                    <td className="px-2 py-2.5 whitespace-nowrap sticky left-0 z-20 bg-white group-hover:bg-white min-w-[50px] max-w-[50px] border-r border-stone-200 text-center">{idx + 1}</td>
                    <td className={`px-2 py-2.5 font-medium whitespace-nowrap sticky left-[50px] z-20 min-w-[80px] max-w-[80px] border-r border-stone-200 text-center ${highlightClass} ${hoverClass}`}>{shownId(row.id)}</td>
                    <td className={`px-2 py-2.5 font-medium whitespace-nowrap sticky left-[130px] z-20 min-w-[80px] max-w-[80px] border-r border-stone-200 text-center shadow-[2px_0_5px_rgba(0,0,0,0.3)] ${nameHighlightClass} ${hoverClass}`}>{row.name}</td>
                    <td className="px-2 py-2.5 border-r border-stone-200 max-w-[250px] text-xs leading-relaxed break-words" title={row.completedBefore.join(", ")}>
                      {row.completedBefore.length > 0 ? row.completedBefore.join(", ") : <span className="text-stone-500">-</span>}
                    </td>
                    {timeSlots[changeActiveGrade]?.map(slot => {
                      const subject = row.currentSubjectsMap?.[slot] || "";
                      const normS = (s: string) => s ? s.replace(/\s+/g, '').replace(/Ⅰ/g, 'I').replace(/Ⅱ/g, 'II').replace(/Ⅲ/g, 'III') : '';
                      const isDuplicate = subject && row.duplicateSubjects?.some((d: string) => normS(d) === normS(subject));
                      const isHierarchyViolation = subject && row.hierarchyViolations?.some((v: any) => normS(v.subject) === normS(subject) || normS(v.prereq) === normS(subject));

                      let isChangedByApplicant = false;
                      if (adjustmentLog[row.id] && subject) {
                          isChangedByApplicant = adjustmentLog[row.id].some(l => {
                              if (l.status !== 'success' || l.source !== 'applicant') return false;
                              const timeSlotsForGrade = timeSlots[changeActiveGrade] || [];
                              let afterSubj = l.afterStr;
                              let found = false;
                              for (const ts of timeSlotsForGrade) {
                                  if (l.afterStr.endsWith(`(${ts})`)) {
                                      afterSubj = l.afterStr.slice(0, -(ts.length + 2));
                                      found = true;
                                      break;
                                  }
                              }
                              if (!found) {
                                  const match = l.afterStr.match(/^(.+)\(([^)]+)\)$/);
                                  if (match) afterSubj = match[1];
                              }
                              const norm = (s: string) => s.replace(/\s+/g, '').replace(/Ⅰ/g, 'I').replace(/Ⅱ/g, 'II').replace(/Ⅲ/g, 'III');
                              return norm(afterSubj) === norm(subject);
                          });
                      }

                      let cellClass = "px-2 py-2.5 border-r border-stone-200 text-center transition-colors ";
                      if (isHierarchyViolation) {
                          cellClass += "bg-cyan-500/10 text-cyan-800 font-semibold";
                      } else if (isDuplicate) {
                          cellClass += "bg-yellow-500/10 text-yellow-800 font-semibold";
                      } else if (isChangedByApplicant) {
                          cellClass += "bg-amber-500/10 text-amber-700 font-semibold";
                      } else {
                          cellClass += "text-stone-700";
                      }
                      if (isChangedByApplicant && (isHierarchyViolation || isDuplicate)) {
                          cellClass += " ring-1 ring-inset ring-amber-400";
                      }

                      return (
                        <td key={slot} className={cellClass}>
                          {subject || <span className="text-stone-500 font-normal">-</span>}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2.5 text-center text-amber-600 font-medium whitespace-nowrap">{row.basicCount}</td>
                    <td className="px-2 py-2.5 text-center text-rose-700 font-medium whitespace-nowrap">{row.socialCount}</td>
                    <td className="px-2 py-2.5 text-center text-emerald-700 font-medium whitespace-nowrap">{row.scienceCount}</td>
                    <td className="px-2 py-2.5 font-medium flex flex-col gap-1 whitespace-nowrap">
                      {row.basicCount >= 10 && <span className="text-rose-700 whitespace-nowrap">기초과목 최대학점 초과</span>}
                      {row.duplicateSubjects?.length > 0 && <span className="text-yellow-700 whitespace-nowrap">중복선택: {row.duplicateSubjects.join(", ")}</span>}
                      {row.hierarchyViolations?.map((v: any, i: number) => (
                        <span key={i} className="text-cyan-700 text-xs whitespace-nowrap">
                          {v.message}
                        </span>
                      ))}
                      {row.missingCategories?.map((category) => (
                        <span key={category} className="text-violet-700 text-xs whitespace-nowrap">
                          {category} 과목 이수 필요
                        </span>
                      ))}
                    </td>
                  </tr>
                );})}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
