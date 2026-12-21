"use client";

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import { Fragment, useMemo, useState } from "react";
import { Users, Download } from "lucide-react";
import { ChangeGradeLabel } from "../../year-data/components/ChangeGradeLabel";
import type { StudentTimeData, SubjectStat } from "../../../types";
import type { ChangeGradeKey, TimetableData, GradeStringArrays } from "../types";
import { sameSubject } from "../lib/subjectMatch";
import { splitIntoColumns } from "../lib/sectionSplit";
import { displayIdOf,makeIdLookup, sortForDisplay, type IdMode, type SortMode } from "../lib/rosterView";
import { RosterViewControls } from "./RosterViewControls";
import { TextbookExchangePanel } from "./TextbookExchangePanel";
import { computeTextbookExchange } from "../lib/textbookExchange";
import { fileStamp } from "../hooks/useChangeExports";
import { CHANGE_OFFSETS, cohortKey } from "../../year-data/lib/cohortStore";
import { compareWithMainSurvey, type FinalSubjects } from "../lib/mainComparison";
import { exportMainComparison } from "../lib/exportMainComparison";
import { useYearData } from "../../year-data/YearDataContext";

type AdjustmentLog = Record<string, { beforeStr: string; afterStr: string; status: 'success' | 'failed'; reason?: string; source?: 'applicant' | 'arbitrary' }[]>;

interface RosterAfterStepProps {
  changeActiveGrade: ChangeGradeKey;
  setChangeActiveGrade: (grade: ChangeGradeKey) => void;
  handleExportAttendanceRoster: () => void;
  handleExportRoster: (isAfter: boolean) => void;
  timeSlots: GradeStringArrays;
  classCols: GradeStringArrays;
  timetableData: TimetableData;
  rosterAfterSubjectFilter: string;
  setRosterAfterSubjectFilter: (v: string) => void;
  changeRosterTimeSlot: string;
  setChangeRosterTimeSlot: (v: string) => void;
  parsedSampleData: { grade2: StudentTimeData[]; grade3: StudentTimeData[] };
  adjustmentLog: AdjustmentLog;
  /** 학번 기준(어느 학년 때 학번으로 볼지)과 정렬 — 표시와 엑셀만 바뀌고 반 배치는 그대로 */
  idMode: IdMode;
  sortMode: SortMode;
  setSortMode: (m: SortMode) => void;
  /** 변경이 모두 반영된 학생별 최종 과목 — 교과서 교환 명단 계산용 */
  finalSubjects: Record<string, string[]>;
  semesterLabel: string;
}

export function RosterAfterStep({
  changeActiveGrade,
  setChangeActiveGrade,
  handleExportAttendanceRoster,
  handleExportRoster,
  timeSlots,
  classCols,
  timetableData,
  rosterAfterSubjectFilter,
  setRosterAfterSubjectFilter,
  changeRosterTimeSlot,
  setChangeRosterTimeSlot,
  parsedSampleData,
  adjustmentLog,
  idMode,
  sortMode,
  setSortMode,
  finalSubjects,
  semesterLabel,
}: RosterAfterStepProps) {
  const [view, setView] = useState<"roster" | "textbook">("roster");
  const { roster, workYear, cohortStore } = useYearData();
  // 본조사 대비 인원 비교 — 같은 수강신청 회차의 본조사 결과(main.*)와 1·2학기 변경 후 명단(change(.s1).finalSubjects)을 저장값에서 읽는다
  const round = cohortKey(workYear, CHANGE_OFFSETS[changeActiveGrade]);
  const mainStats = cohortStore["main.subjectStats"]?.[round] as SubjectStat[] | undefined;
  const hasMain = Array.isArray(mainStats) && mainStats.length > 0;
  const handleExportMainComparison = () => {
    if (!hasMain) return;
    const rows = compareWithMainSurvey({
      stats: mainStats,
      manual: cohortStore["main.manualStep5Classes"]?.[round] as Record<string, string> | undefined,
      standardSize: cohortStore["main.standardClassSize"]?.[round] as number | undefined,
      final1: cohortStore["change.s1.finalSubjects"]?.[round] as FinalSubjects | undefined,
      final2: cohortStore["change.finalSubjects"]?.[round] as FinalSubjects | undefined,
    });
    const who = `${workYear - CHANGE_OFFSETS[changeActiveGrade]}학년도 입학생(${changeActiveGrade === "grade2" ? 2 : 3}학년)`;
    exportMainComparison(rows, `${who} 본조사 대비 선택과목 변경 후 인원`, `${who} 본조사 대비 변경 후 인원 (${fileStamp()}).xlsx`);
  };
  // 학번이 입학년도를 넘어 겹칠 수 있어, 지금 보는 학생들의 입학년도 안에서만 찾는다
  const idLookup = useMemo(() => makeIdLookup(roster, workYear - CHANGE_OFFSETS[changeActiveGrade]), [roster, workYear, changeActiveGrade]);
  const exchange = useMemo(
    () =>
      computeTextbookExchange(
        (parsedSampleData[changeActiveGrade] || []).map((s) => {
          const before = Object.values(s.timeSlotMap).filter(Boolean);
          return { id: s.id, name: s.name, displayId: displayIdOf(s.id, idLookup, idMode), before, after: finalSubjects[s.id] ?? before };
        }),
      ),
    [parsedSampleData, changeActiveGrade, idLookup, idMode, finalSubjects],
  );
  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* BasicStep.tsx와 같은 이유로 flex-wrap·break-keep을 둡니다 — 자세한 설명은 그쪽 주석 참고. */}
      <div className="flex justify-between items-center gap-3 flex-wrap mb-2">
        <div className="flex items-center gap-4 flex-wrap">
          <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2 break-keep">
            <Users className="w-6 h-6 text-amber-600 shrink-0" />
            타임별 선택과목 명단(변경 후)
          </h2>
          <div className="flex bg-stone-100 p-1 rounded-xl shrink-0">
            {([["roster", "타임별 명단"], ["textbook", "교과서 교환"]] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setView(key)}
                aria-pressed={view === key}
                className={`px-4 py-2 rounded-lg font-medium transition-all whitespace-nowrap ${view === key ? "bg-amber-500 text-stone-900 shadow-md" : "text-stone-900 hover:bg-stone-200"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={`${view === "roster" ? "flex" : "hidden"} items-center gap-3 bg-stone-100 px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-medium`}>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
              <span className="text-amber-700">학생 신청 변경</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
              <span className="text-emerald-700">인원 균등 분배(자동)</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <RosterViewControls sortMode={sortMode} setSortMode={setSortMode} />
          {view === "roster" && (
            <>
              <DownloadPreview run={handleExportAttendanceRoster}>
                <button
                  onClick={handleExportAttendanceRoster}
                  className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white font-medium rounded-lg shadow-md transition-all whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  출석부(메일머지)용 엑셀 다운로드
                </button>
              </DownloadPreview>
              <DownloadPreview run={() => handleExportRoster(true)}>
                <button
                  onClick={() => handleExportRoster(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-lg shadow-md transition-all whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  타임별 선택과목 출석부
                </button>
              </DownloadPreview>
              <DownloadPreview run={handleExportMainComparison}>
                <button
                  onClick={handleExportMainComparison}
                  disabled={!hasMain}
                  title={hasMain ? "본조사 과목별 신청자 수·개설 반 수 옆에 1·2학기 변경 후 인원과 증감을 붙인 표" : "이 학년의 본조사 결과가 없어 비교할 수 없습니다(수강신청 본조사 탭에서 올린 결과가 필요)"}
                  className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 disabled:bg-stone-300 disabled:cursor-not-allowed text-white font-medium rounded-lg shadow-md transition-all whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  본조사 대비 인원 비교
                </button>
              </DownloadPreview>
            </>
          )}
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

      {view === "textbook" ? (
        <TextbookExchangePanel
          result={exchange}
          sortMode={sortMode}
          fileName={() => `교과서교환명단_${changeActiveGrade === "grade2" ? 2 : 3}학년_${semesterLabel}_${fileStamp()}.xlsx`}
        />
      ) : (() => {
        const currentSubjects = Array.from(new Set(
          timeSlots[changeActiveGrade].flatMap(slot =>
            classCols[changeActiveGrade]
              .map(col => {
                const cellSubject = timetableData[changeActiveGrade]?.[slot]?.[col]?.subject?.trim();
                if (!cellSubject) return null;
                const match = cellSubject.match(/^(.*?)([\d\s]*)$/);
                return match ? match[1].trim() : cellSubject;
              })
              .filter(Boolean)
          )
        )).sort() as string[];

        const displayCols: { slot: string, col: string, original: string }[] = [];
        if (rosterAfterSubjectFilter === "전체") {
          classCols[changeActiveGrade].forEach(col => {
            const cellSubject = timetableData[changeActiveGrade]?.[changeRosterTimeSlot]?.[col]?.subject?.trim();
            displayCols.push({ slot: changeRosterTimeSlot, col, original: cellSubject || "" });
          });
        } else {
          timeSlots[changeActiveGrade].forEach(slot => {
            classCols[changeActiveGrade].forEach(col => {
              const cellSubject = timetableData[changeActiveGrade]?.[slot]?.[col]?.subject?.trim();
              if (!cellSubject) return;
              const match = cellSubject.match(/^(.*?)([\d\s]*)$/);
              const base = match ? match[1].trim() : cellSubject;
              if (base === rosterAfterSubjectFilter) {
                displayCols.push({ slot, col, original: cellSubject });
              }
            });
          });
        }

        const maxCols = classCols[changeActiveGrade].length;
        const firstColWidth = 8;
        const dataColWidth = (100 - firstColWidth) / maxCols;
        const emptyColCount = maxCols - displayCols.length;

        return (
          <>
            <div className="flex gap-2 flex-wrap mb-4">
              {timeSlots[changeActiveGrade].map(slot => (
                <button
                  key={slot}
                  onClick={() => {
                    setChangeRosterTimeSlot(slot);
                    setRosterAfterSubjectFilter("전체");
                  }}
                  className={`px-5 py-2 rounded-lg font-medium transition-all ${changeRosterTimeSlot === slot && rosterAfterSubjectFilter === "전체"
                      ? "bg-amber-600 text-white shadow-md"
                      : "bg-stone-100 text-stone-900 hover:bg-stone-200 hover:text-stone-900"
                    }`}
                >
                  {slot}타임
                </button>
              ))}
            </div>

            {currentSubjects.length > 0 && (
              <div className="flex gap-2 flex-wrap mb-4">
                <button
                  onClick={() => setRosterAfterSubjectFilter("전체")}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${rosterAfterSubjectFilter === "전체"
                      ? "bg-amber-500 text-stone-900 shadow-md"
                      : "bg-stone-100 text-stone-900 hover:bg-stone-200 hover:text-stone-900"
                    }`}
                >
                  전체 과목 (타임별)
                </button>
                {currentSubjects.map(sub => (
                  <button
                    key={sub}
                    onClick={() => setRosterAfterSubjectFilter(sub)}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${rosterAfterSubjectFilter === sub
                        ? "bg-amber-500 text-stone-900 shadow-md"
                        : "bg-stone-100 text-stone-900 hover:bg-stone-200 hover:text-stone-900"
                      }`}
                  >
                    {sub}
                  </button>
                ))}
              </div>
            )}

            <div className="bg-white rounded-2xl border border-stone-300 overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse table-fixed">
                  <thead>
                    <tr className="bg-amber-400/20 text-amber-700 border-b-2 border-stone-300">
                      <th style={{ width: `${firstColWidth}%` }} className="px-3 py-2 border-r border-stone-300 text-center font-bold">과목명</th>
                      {displayCols.map(c => (
                        <th key={`${c.slot}-${c.col}`} colSpan={2} style={{ width: `${dataColWidth}%` }} className="px-3 py-2 border-r border-stone-300 text-center font-bold">
                          {rosterAfterSubjectFilter === "전체" ? c.original : `${c.slot}타임 ${c.original}`}
                        </th>
                      ))}
                      {emptyColCount > 0 && <th style={{ width: `${emptyColCount * dataColWidth}%` }}></th>}
                    </tr>
                    <tr className="bg-stone-100 border-b border-stone-300">
                      <th className="px-3 py-2 border-r border-stone-300 text-center font-semibold text-stone-600">강의실</th>
                      {displayCols.map(c => (
                        <Fragment key={`room-${c.slot}-${c.col}`}>
                          <th colSpan={2} className="px-3 py-2 border-r border-stone-300 text-center font-semibold text-stone-600 bg-stone-200">
                            {c.col}
                          </th>
                        </Fragment>
                      ))}
                      {emptyColCount > 0 && <th></th>}
                    </tr>
                    <tr className="bg-stone-100 border-b border-stone-300">
                      <th className="px-3 py-2 border-r border-stone-300 text-center font-semibold text-stone-600">교사</th>
                      {displayCols.map(c => (
                        <Fragment key={`teacher-${c.slot}-${c.col}`}>
                          <th colSpan={2} className="px-3 py-2 border-r border-stone-300 text-center text-stone-600">
                            {timetableData[changeActiveGrade]?.[c.slot]?.[c.col]?.teacher || "-"}
                          </th>
                        </Fragment>
                      ))}
                      {emptyColCount > 0 && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const colStudents: Record<string, any[]> = {};
                      displayCols.forEach(c => {
                        colStudents[`${c.slot}-${c.col}`] = [];
                      });

                      const allStudents = parsedSampleData[changeActiveGrade] || [];

                      const slotGroups: Record<string, Record<string, { col: string, num: number, original: string }[]>> = {};
                      displayCols.forEach(c => {
                        if (!slotGroups[c.slot]) slotGroups[c.slot] = {};
                        const match = c.original.match(/^(.*?)([\d\s]*)$/);
                        const base = match ? match[1].trim() : c.original;
                        const numMatch = c.original.match(/\d+/);
                        const num = numMatch ? parseInt(numMatch[0], 10) : 1;
                        if (!slotGroups[c.slot][base]) slotGroups[c.slot][base] = [];
                        slotGroups[c.slot][base].push({ col: c.col, num, original: c.original });
                      });

                      Object.values(slotGroups).forEach(bases => {
                        Object.values(bases).forEach(group => group.sort((a, b) => a.num - b.num));
                      });

                      Object.keys(slotGroups).forEach(slot => {
                        const bases = slotGroups[slot];
                        const studentsByBase: Record<string, any[]> = {};

                        allStudents.forEach(student => {
                          const chosenSubject = student.timeSlotMap[slot];
                          if (!chosenSubject) return;

                          let effectiveSubject = chosenSubject;
                          let isModified = false;
                          let modifiedSource = null;
                          const studentLogs = adjustmentLog[student.id];
                          if (studentLogs) {
                            let movedInto = null;
                            let movedOut = false;
                            for (const entry of studentLogs) {
                              if (entry.status !== 'success') continue;
                              let logBeforeSubject = entry.beforeStr;
                              let logBeforeSlot = '';
                              let logAfterSubject = entry.afterStr;
                              let logAfterSlot = '';

                              for (const s of (timeSlots[changeActiveGrade] || [])) {
                                if (entry.beforeStr.endsWith(`(${s})`)) {
                                  logBeforeSubject = entry.beforeStr.slice(0, -(s.length + 2));
                                  logBeforeSlot = s;
                                  break;
                                }
                              }
                              if (!logBeforeSlot) {
                                const bMatch = entry.beforeStr.match(/^(.+)\(([^)]+)\)$/);
                                if (bMatch) { logBeforeSubject = bMatch[1]; logBeforeSlot = bMatch[2]; }
                              }

                              for (const s of (timeSlots[changeActiveGrade] || [])) {
                                if (entry.afterStr.endsWith(`(${s})`)) {
                                  logAfterSubject = entry.afterStr.slice(0, -(s.length + 2));
                                  logAfterSlot = s;
                                  break;
                                }
                              }
                              if (!logAfterSlot) {
                                const aMatch = entry.afterStr.match(/^(.+)\(([^)]+)\)$/);
                                if (aMatch) { logAfterSubject = aMatch[1]; logAfterSlot = aMatch[2]; }
                              }

                              if (logBeforeSlot && logAfterSlot) {
                                const norm = (s: string) => s.replace(/\s+/g, '').replace(/Ⅰ/g, 'I').replace(/Ⅱ/g, 'II').replace(/Ⅲ/g, 'III');
                                if (logBeforeSlot === slot && norm(logBeforeSubject) === norm(chosenSubject as string)) {
                                  movedOut = true;
                                }
                                if (logAfterSlot === slot) {
                                  movedInto = logAfterSubject;
                                  isModified = true;
                                  modifiedSource = entry.source;
                                }
                              }
                            }
                            if (movedOut && !movedInto) effectiveSubject = '__REMOVED__';
                            else if (movedInto) effectiveSubject = movedInto;
                          }

                          if (effectiveSubject === '__REMOVED__') return;

                          const matchedBase = Object.keys(bases).find(base => sameSubject(base, effectiveSubject));

                          if (matchedBase) {
                            if (!studentsByBase[matchedBase]) studentsByBase[matchedBase] = [];
                            // 과목을 바꾸지 않은 학생만 처음 분반 번호를 유지한다(바꿔 들어온 학생은 인원이 적은 반으로)
                            const sec = effectiveSubject === chosenSubject ? student.sections?.[slot] : undefined;
                            studentsByBase[matchedBase].push({ ...student, isModified, modifiedSource, __sec: sec });
                          }
                        });

                        Object.keys(studentsByBase).forEach(base => {
                          const students = studentsByBase[base].sort((a, b) => {
                            return a.id.localeCompare(b.id, undefined, { numeric: true });
                          });
                          const cols = bases[base];
                          const split = splitIntoColumns(students, cols, (s) => s.__sec as number | undefined);
                          cols.forEach((colObj) => {
                            colStudents[`${slot}-${colObj.col}`].push(...split[colObj.col]);
                          });
                        });
                      });

                      // 반 배치는 위에서 끝났다. 칸 안의 순서만 고른 기준(학번 기준·정렬)으로 다시 세운다.
                      Object.keys(colStudents).forEach(k => {
                        colStudents[k] = sortForDisplay(colStudents[k], (s) => displayIdOf(s.id, idLookup, idMode), sortMode);
                      });

                      let maxStudents = 0;
                      displayCols.forEach(c => {
                        if (colStudents[`${c.slot}-${c.col}`].length > maxStudents) maxStudents = colStudents[`${c.slot}-${c.col}`].length;
                      });

                      const rows = [];
                      for (let r = 0; r < maxStudents; r++) {
                        rows.push(
                          <tr key={`row-${r}`} className={`${r % 2 === 0 ? "bg-stone-50" : "bg-stone-50"} hover:bg-amber-50 transition-colors`}>
                            <td className="px-3 py-1.5 border-r border-stone-300 text-center text-stone-600 bg-stone-100">
                              {r + 1}
                            </td>
                            {displayCols.map(c => {
                              const student = colStudents[`${c.slot}-${c.col}`][r];
                              const isModified = student?.isModified;
                              const studentChangeLogs = student ? (adjustmentLog[student.id] || []) : [];
                              const tooltipText = studentChangeLogs.map(l => `${l.beforeStr} → ${l.afterStr}`).join('\n');
                              return (
                                <Fragment key={`${c.slot}-${c.col}-${r}`}>
                                  <td className={`px-2 py-1.5 border-r border-stone-300 text-center border-r-slate-800/30 text-xs ${isModified ? (student.modifiedSource === 'applicant' ? 'bg-amber-500/10 text-amber-700 font-bold' : 'bg-emerald-500/10 text-emerald-700 font-bold') : 'text-stone-900'}`}>
                                    {student ? displayIdOf(student.id, idLookup, idMode) : ""}
                                  </td>
                                  <td
                                    className={`px-2 py-1.5 border-r border-stone-300 text-center text-xs ${isModified ? (student.modifiedSource === 'applicant' ? 'bg-amber-500/10 text-amber-700 font-bold cursor-help' : 'bg-emerald-500/10 text-emerald-700 font-bold cursor-help') : 'text-stone-900 font-medium'}`}
                                    title={isModified && tooltipText ? tooltipText : undefined}
                                  >
                                    {student ? student.name : ""}
                                  </td>
                                </Fragment>
                              );
                            })}
                            {emptyColCount > 0 && <td></td>}
                          </tr>
                        );
                      }

                      return (
                        <>
                          {rows}
                          <tr className="bg-amber-50 border-t-2 border-amber-300">
                            <td className="px-3 py-3 border-r border-stone-300 text-center font-bold text-amber-700">총 인원</td>
                            {displayCols.map(c => (
                              <td key={`total-${c.slot}-${c.col}`} colSpan={2} className="px-3 py-3 border-r border-stone-300 text-center font-bold text-amber-700">
                                {colStudents[`${c.slot}-${c.col}`].length}명
                              </td>
                            ))}
                            {emptyColCount > 0 && <td></td>}
                          </tr>
                        </>
                      );
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        );
      })()}
    </div>
  );
}
