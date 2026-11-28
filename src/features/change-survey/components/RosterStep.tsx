"use client";

import React, { Fragment, useMemo } from "react";
import { Users, Download } from "lucide-react";
import { ChangeGradeLabel } from "../../year-data/components/ChangeGradeLabel";
import type { StudentTimeData } from "../../../types";
import type { ChangeGradeKey, TimetableData, GradeStringArrays } from "../types";
import { sameSubject } from "../lib/subjectMatch";
import { splitIntoColumns } from "../lib/sectionSplit";
import { diagnoseIds, displayIdOf, makeIdLookup, sortForDisplay, type IdMode, type SortMode } from "../lib/rosterView";
import { RosterViewControls } from "./RosterViewControls";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";
import { useYearData } from "../../year-data/YearDataContext";

interface RosterStepProps {
  changeActiveGrade: ChangeGradeKey;
  setChangeActiveGrade: (grade: ChangeGradeKey) => void;
  handleExportRoster: (isAfter: boolean) => void;
  timeSlots: GradeStringArrays;
  classCols: GradeStringArrays;
  timetableData: TimetableData;
  rosterSubjectFilter: string;
  setRosterSubjectFilter: (v: string) => void;
  changeRosterTimeSlot: string;
  setChangeRosterTimeSlot: (v: string) => void;
  parsedSampleData: { grade2: StudentTimeData[]; grade3: StudentTimeData[] };
  /** 학번 기준(어느 학년 때 학번으로 볼지)과 정렬 — 표시와 엑셀만 바뀌고 반 배치는 그대로 */
  idMode: IdMode;
  setIdMode: (m: IdMode) => void;
  sortMode: SortMode;
  setSortMode: (m: SortMode) => void;
}

export function RosterStep({
  changeActiveGrade,
  setChangeActiveGrade,
  handleExportRoster,
  timeSlots,
  classCols,
  timetableData,
  rosterSubjectFilter,
  setRosterSubjectFilter,
  changeRosterTimeSlot,
  setChangeRosterTimeSlot,
  parsedSampleData,
  idMode,
  setIdMode,
  sortMode,
  setSortMode,
}: RosterStepProps) {
  const { roster, workYear } = useYearData();
  // 학번이 입학년도를 넘어 겹칠 수 있어, 지금 보는 학생들의 입학년도 안에서만 찾는다
  const idLookup = useMemo(() => makeIdLookup(roster, workYear - CHANGE_OFFSETS[changeActiveGrade]), [roster, workYear, changeActiveGrade]);
  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* BasicStep.tsx와 같은 이유로 flex-wrap·break-keep을 둡니다 — 자세한 설명은 그쪽 주석 참고. */}
      <div className="flex justify-between items-center gap-3 flex-wrap mb-2">
        <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2 break-keep">
          <Users className="w-6 h-6 text-amber-600 shrink-0" />
          타임별 선택과목 명단
        </h2>

        <div className="flex items-center gap-4 flex-wrap">
          <RosterViewControls grade={changeActiveGrade} idMode={idMode} setIdMode={setIdMode} sortMode={sortMode} setSortMode={setSortMode} missing={{ ...diagnoseIds((parsedSampleData[changeActiveGrade] || []).map((s) => s.id), idLookup, idMode), total: (parsedSampleData[changeActiveGrade] || []).length }} />
          <button
            onClick={() => handleExportRoster(false)}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-lg shadow-md transition-all whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            타임별 선택과목 출석부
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

      {(() => {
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
        if (rosterSubjectFilter === "전체") {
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
              if (base === rosterSubjectFilter) {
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
                    setRosterSubjectFilter("전체");
                  }}
                  className={`px-5 py-2 rounded-lg font-medium transition-all ${changeRosterTimeSlot === slot && rosterSubjectFilter === "전체"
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
                  onClick={() => setRosterSubjectFilter("전체")}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${rosterSubjectFilter === "전체"
                      ? "bg-amber-500 text-stone-900 shadow-md"
                      : "bg-stone-100 text-stone-900 hover:bg-stone-200 hover:text-stone-900"
                    }`}
                >
                  전체 과목 (타임별)
                </button>
                {currentSubjects.map(sub => (
                  <button
                    key={sub}
                    onClick={() => setRosterSubjectFilter(sub)}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${rosterSubjectFilter === sub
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
                          {rosterSubjectFilter === "전체" ? c.original : `${c.slot}타임 ${c.original}`}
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

                          const matchedBase = Object.keys(bases).find(base => sameSubject(base, effectiveSubject));

                          if (matchedBase) {
                            if (!studentsByBase[matchedBase]) studentsByBase[matchedBase] = [];
                            studentsByBase[matchedBase].push(student);
                          }
                        });

                        Object.keys(studentsByBase).forEach(base => {
                          const students = studentsByBase[base].sort((a, b) => {
                            return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
                          });
                          const cols = bases[base];
                          // 타임 배정에서 온 분반 번호(B1/B2)가 있으면 그 반에, 없으면 학번순으로 같은 인원씩
                          const split = splitIntoColumns(students, cols, (s) => s.sections?.[slot]);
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
                        if (colStudents[`${c.slot}-${c.col}`].length > maxStudents) {
                          maxStudents = colStudents[`${c.slot}-${c.col}`].length;
                        }
                      });

                      const rows = [];
                      for (let r = 0; r < maxStudents; r++) {
                        rows.push(
                          <tr key={r} className="border-b border-stone-200 hover:bg-stone-50">
                            <td className="px-3 py-1.5 border-r border-stone-300 text-center text-stone-600 bg-stone-100">{r + 1}</td>
                            {displayCols.map(c => {
                              const student = colStudents[`${c.slot}-${c.col}`][r];
                              return (
                                <Fragment key={`data-${c.slot}-${c.col}-${r}`}>
                                  <td className="px-2 py-1.5 border-r border-stone-300 text-center text-stone-600 border-r-slate-800/30 text-xs">
                                    {student ? displayIdOf(student.id, idLookup, idMode) : ""}
                                  </td>
                                  <td className="px-2 py-1.5 border-r border-stone-300 text-center text-stone-600 font-medium text-xs">
                                    {student ? student.name : ""}
                                  </td>
                                </Fragment>
                              );
                            })}
                            {emptyColCount > 0 && <td colSpan={emptyColCount * 2}></td>}
                          </tr>
                        );
                      }

                      return (
                        <>
                          {rows.length > 0 ? rows : (
                            <tr>
                              <td colSpan={displayCols.length * 2 + 1} className="px-6 py-12 text-center text-stone-400">
                                표시할 학생 데이터가 없습니다.
                              </td>
                            </tr>
                          )}
                          {rows.length > 0 && (
                            <tr className="bg-amber-50 border-t-2 border-amber-300">
                              <td className="px-3 py-3 border-r border-stone-300 text-center font-bold text-amber-700">총 인원</td>
                              {displayCols.map(c => (
                                <td key={`total-${c.slot}-${c.col}`} colSpan={2} className="px-3 py-3 border-r border-stone-300 text-center font-bold text-amber-700">
                                  {colStudents[`${c.slot}-${c.col}`].length}명
                                </td>
                              ))}
                              {emptyColCount > 0 && <td colSpan={emptyColCount * 2}></td>}
                            </tr>
                          )}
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
