"use client";

import React from "react";
import { Plus, Trash2, Lock } from "lucide-react";
import { SubjectCombobox } from "./SubjectCombobox";
import type { ChangeGradeKey, ElectiveChange, GradeStringArrays, TimetableData } from "../types";
import { findSlotsWithSubject, isKnownSubject, sameSubject } from "../lib/subjectMatch";

interface ElectiveChangeTableProps {
  title: string;
  /** 2단계 학생 데이터에 나오는 과목명 — 변경전/변경후 자동완성 후보이자 "일치하지 않음" 판정 기준. */
  subjectOptions: string[];
  /** 교체 불가 과목 — 입력은 허용하되 칸을 표시하고, 계산에서는 실패로 처리된다 */
  lockedSubjects?: string[];
  /**
   * 학번 → 그 학생이 지금 듣는 과목. 주면 변경전 칸의 목록에 그 학생이 듣는 과목만 보인다.
   * 학번이 비었거나 명단에 없어 null 이면 전체 과목(subjectOptions)을 보여 준다.
   */
  subjectsOfStudent?: (studentId: string) => string[] | null;
  /**
   * 적은 학번 → 학생 데이터(파일)에 적힌 학번. 학번 칸에서 초점이 빠질 때 이 값으로 바꿔 넣는다 —
   * 같은 학생이면 몇 학년 때 학번을 적어도 되게 하려는 것(신청 계산·확정·내보내기는 파일의 학번으로 학생을 찾는다).
   */
  resolveStudentId?: (studentId: string) => string;
  /** 파일의 학번 → 화면에 보일 학번(맨 위 "학번 기준"). 저장되는 값은 파일의 학번 그대로다. */
  shownId?: (studentId: string) => string;
  /** 파일의 학번 → 그 학생 이름. 학번 칸을 벗어날 때 이름 칸이 비어 있으면 이 이름으로 채운다. */
  nameOfStudent?: (studentId: string) => string | undefined;
  titleColorClass: string;
  changeActiveGrade: ChangeGradeKey;
  data: Record<string, ElectiveChange[]>;
  setData: React.Dispatch<React.SetStateAction<Record<string, ElectiveChange[]>>>;
  // When provided, enables the "타임 고정" column so the user can pin an
  // exact target time slot for a change request instead of letting the
  // algorithm search for one.
  timetableData?: TimetableData;
  timeSlots?: GradeStringArrays;
  classCols?: GradeStringArrays;
}

export function ElectiveChangeTable({
  title,
  subjectOptions,
  lockedSubjects = [],
  subjectsOfStudent,
  resolveStudentId,
  nameOfStudent,
  shownId = (id) => id,
  titleColorClass,
  changeActiveGrade,
  data,
  setData,
  timetableData,
  timeSlots,
  classCols,
}: ElectiveChangeTableProps) {
  // 학번을 치고 있는 행은 친 글자 그대로 보인다(치는 도중에 다른 학년 학번으로 바뀌지 않게)
  const [typingRow, setTypingRow] = React.useState<string | number | null>(null);
  const enablePinning =!!(timetableData && timeSlots && classCols);
  const gradeTimetable = timetableData?.[changeActiveGrade] ?? {};
  const gradeTimeSlots = timeSlots?.[changeActiveGrade] ?? [];
  const gradeCols = classCols?.[changeActiveGrade] ?? [];
  const colCount = enablePinning ? 8 : 7;
  const isLockedSubject = (value: string) => !!value && lockedSubjects.some((l) => sameSubject(l, value));
  const subjectInputClass = (value: string) =>
    `w-full border rounded px-2 py-1.5 focus:outline-none focus:ring-1 text-center text-sm ${isLockedSubject(value)
      ? "bg-amber-100 border-amber-500 text-amber-900 font-semibold focus:ring-amber-500"
      : isKnownSubject(value || "", subjectOptions)
        ? "bg-white/70 border-stone-300 text-stone-800 focus:border-amber-400 focus:ring-amber-500"
        : "bg-rose-50 border-rose-400 text-rose-700 focus:ring-rose-500"
    }`;
  const subjectTitle = (value: string) =>
    isLockedSubject(value)
      ? "교체 불가 과목입니다 — 계산에서 실패로 처리됩니다"
      : isKnownSubject(value || "", subjectOptions) ? undefined : "학생 데이터에 없는 과목명입니다";

  return (
    <div className="bg-stone-100 border border-stone-200 rounded-2xl overflow-hidden shadow-inner">
      <div className="p-4 bg-stone-200 border-b border-stone-300">
        <h3 className={`font-semibold ${titleColorClass}`}>{title}</h3>
      </div>
      <div className="overflow-auto relative">
        <table className="w-full text-sm text-left text-stone-600 border-collapse">
          <thead className="text-xs text-stone-600 bg-stone-100 border-b border-stone-300 uppercase">
            <tr>
              <th className="px-3 py-3 font-semibold text-center w-12 border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">순번</th>
              <th className="px-4 py-3 font-semibold text-center w-24 border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">학번</th>
              <th className="px-4 py-3 font-semibold text-center w-24 border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">이름</th>
              <th className="px-4 py-3 font-semibold text-center border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">변경전</th>
              <th className="px-2 py-3 font-semibold text-center w-8 border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">→</th>
              <th className="px-4 py-3 font-semibold text-center border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">변경후</th>
              {enablePinning && (
                <th className="px-2 py-3 font-semibold text-center w-28 border-r border-stone-300 sticky top-0 z-10 bg-stone-100 shadow-sm">타임 고정</th>
              )}
              <th className="px-2 py-3 font-semibold text-center w-12 sticky top-0 z-10 bg-stone-100 shadow-sm">
                <button onClick={() => {
                  setData(prev => ({
                    ...prev,
                    [changeActiveGrade]: [{
                      id: Date.now().toString() + Math.random().toString(36).substring(7),
                      studentId: "",
                      studentName: "",
                      beforeSubject: "",
                      afterSubject: "",
                      isNew: true
                    }, ...prev[changeActiveGrade]]
                  }));
                }} className="p-1 text-stone-600 hover:text-emerald-700 transition-colors">
                  <Plus className="w-5 h-5 mx-auto" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const gradeData = data[changeActiveGrade];
              const sortedData = [...gradeData].sort((a, b) => {
                  const isCompleteA = (a.studentId||'').trim() && (a.studentName||'').trim() && (a.beforeSubject||'').trim() && (a.afterSubject||'').trim();
                  const isCompleteB = (b.studentId||'').trim() && (b.studentName||'').trim() && (b.beforeSubject||'').trim() && (b.afterSubject||'').trim();
                  const isPendingNewA = a.isNew;
                  const isPendingNewB = b.isNew;
                  if (isPendingNewA && !isPendingNewB) return -1;
                  if (!isPendingNewA && isPendingNewB) return 1;
                  if (isPendingNewA && isPendingNewB) return 0;
                  const valA = String(a.studentId || "").trim();
                  const valB = String(b.studentId || "").trim();
                  return shownId(valA).localeCompare(shownId(valB));
              });
              if (sortedData.length === 0) {
                return (
                  <tr>
                    <td colSpan={colCount} className="px-6 py-12 text-center text-stone-600">
                      등록된 선택과목 변경 신청 내역이 없습니다.<br />
                      우측 상단의 <Plus className="w-4 h-4 inline mx-1" /> 버튼을 눌러 추가하세요.
                    </td>
                  </tr>
                );
              }

              const groupedData: { studentId: string; items: ElectiveChange[] }[] = [];
              sortedData.forEach(item => {
                const lastGroup = groupedData[groupedData.length - 1];
                if (lastGroup && lastGroup.studentId === item.studentId && lastGroup.studentId !== "") {
                  lastGroup.items.push(item);
                } else {
                  groupedData.push({ studentId: item.studentId, items: [item] });
                }
              });

              let globalIndex = 0;
              return groupedData.map((group) => {
                return group.items.map((item, itemIdx) => {
                  const currentIndex = globalIndex++;
                  const isFirstInGroup = itemIdx === 0;
                  const rowSpan = group.items.length;
                  // 이 학번 학생이 듣는 과목(변경전 칸의 목록). 학번이 비었거나 명단에 없으면 null → 전체 과목
                  const ownSubjects = subjectsOfStudent?.(item.studentId || "") ?? null;

                  const updateItem = (field: string, value: string) => {
                    setData(prev => {
                      const newData = [...prev[changeActiveGrade]];
                      const index = newData.findIndex(x => x.id === item.id);
                      if (index > -1) newData[index] = { ...newData[index], [field]: value };
                      return { ...prev, [changeActiveGrade]: newData };
                    });
                  };

                  const handleBlur = () => {
                    setData(prev => {
                      const newData = [...prev[changeActiveGrade]];
                      let modified = false;
                      group.items.forEach((gItem) => {
                        if (gItem.isNew) {
                          const isComplete = (gItem.studentId||'').trim() && (gItem.studentName||'').trim() && (gItem.beforeSubject||'').trim() && (gItem.afterSubject||'').trim();
                          if (isComplete) {
                            const idx = newData.findIndex(x => x.id === gItem.id);
                            if (idx > -1) {
                              newData[idx] = { ...newData[idx] };
                              delete newData[idx].isNew;
                              modified = true;
                            }
                          }
                        }
                      });
                      return modified ? { ...prev, [changeActiveGrade]: newData } : prev;
                    });
                  };

                  // 학번 칸에서 나올 때: 다른 학년 때 학번을 적었으면 파일의 학번으로 바꿔 넣고(같은 학생 행 전부),
                  // 이름 칸이 비어 있으면 그 학생 이름을 채운다(이미 적은 이름은 건드리지 않는다)
                  const handleIdBlur = () => {
                    setTypingRow(null);
                    const real = resolveStudentId?.(item.studentId || "") || item.studentId;
                    const foundName = real ? nameOfStudent?.(real) : undefined;
                    const idChanged = !!real && real !== item.studentId;
                    const nameFill = !!foundName && !(item.studentName || "").trim();
                    if (idChanged || nameFill) {
                      setData(prev => {
                        const newData = [...prev[changeActiveGrade]];
                        group.items.forEach((gItem) => {
                          const idx = newData.findIndex(x => x.id === gItem.id);
                          if (idx === -1) return;
                          newData[idx] = {
                            ...newData[idx],
                            ...(idChanged ? { studentId: real } : {}),
                            ...(foundName && !(newData[idx].studentName || "").trim() ? { studentName: foundName } : {}),
                          };
                        });
                        return { ...prev, [changeActiveGrade]: newData };
                      });
                    }
                    handleBlur();
                  };

                  return (
                    <tr key={item.id} className="border-b border-stone-200 hover:bg-stone-50 transition-colors">
                      <td className="px-3 py-2 text-center border-r border-stone-300 text-stone-600">{currentIndex + 1}</td>
                      {isFirstInGroup && (
                        <>
                          <td rowSpan={rowSpan} className="px-2 py-2 border-r border-stone-300 align-top">
                            <input
                              type="text"
                              value={typingRow === item.id ? item.studentId : shownId(item.studentId)}
                              onChange={e => {
                                const val = e.target.value;
                                setTypingRow(item.id);
                                setData(prev => {
                                  const newData = [...prev[changeActiveGrade]];
                                  group.items.forEach((gItem) => {
                                    const idx = newData.findIndex(x => x.id === gItem.id);
                                    if (idx > -1) newData[idx] = { ...newData[idx], studentId: val };
                                  });
                                  return { ...prev, [changeActiveGrade]: newData };
                                });
                              }}
                              onBlur={handleIdBlur}
                              className="w-full bg-white/70 border border-stone-300 rounded px-2 py-1.5 text-stone-800 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-500 text-center text-sm"
                              placeholder="학번"
                            />
                          </td>
                          <td rowSpan={rowSpan} className="px-2 py-2 border-r border-stone-300 align-top">
                            <input
                              type="text"
                              value={item.studentName}
                              onChange={e => {
                                const val = e.target.value;
                                setData(prev => {
                                  const newData = [...prev[changeActiveGrade]];
                                  group.items.forEach((gItem) => {
                                    const idx = newData.findIndex(x => x.id === gItem.id);
                                    if (idx > -1) newData[idx] = { ...newData[idx], studentName: val };
                                  });
                                  return { ...prev, [changeActiveGrade]: newData };
                                });
                              }}
                              onBlur={handleBlur}
                              className="w-full bg-white/70 border border-stone-300 rounded px-2 py-1.5 text-stone-800 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-500 text-center text-sm"
                              placeholder="이름"
                            />
                          </td>
                        </>
                      )}
                      <td className="px-2 py-2 border-r border-stone-300">
                        <SubjectCombobox
                          options={ownSubjects ?? subjectOptions}
                          hint={ownSubjects
                            ? `${item.studentName || item.studentId} 학생이 듣는 과목 ${ownSubjects.length}개`
                            : item.studentId.trim()
                              ? "이 학번의 수강 과목을 찾지 못해 전체 과목을 보여 줍니다"
                              : "학번을 먼저 입력하면 그 학생이 듣는 과목만 보입니다(지금은 전체)"}
                          value={item.beforeSubject}
                          onChange={(v) => updateItem("beforeSubject", v)}
                          onBlur={handleBlur}
                          className={subjectInputClass(item.beforeSubject)}
                          title={subjectTitle(item.beforeSubject || "")}
                        />
                      </td>
                      <td className="px-2 py-2 text-center text-stone-500 border-r border-stone-300">→</td>
                      <td className="px-2 py-2 border-r border-stone-300">
                        <SubjectCombobox
                          options={subjectOptions}
                          value={item.afterSubject}
                          onChange={val => {
                            setData(prev => {
                              const newData = [...prev[changeActiveGrade]];
                              const index = newData.findIndex(x => x.id === item.id);
                              // 변경후 과목을 바꾸면 이전에 고른 고정 타임은 더 이상 유효하지 않으므로 초기화
                              if (index > -1) newData[index] = { ...newData[index], afterSubject: val, pinnedSlot: "" };
                              return { ...prev, [changeActiveGrade]: newData };
                            });
                          }}
                          onBlur={handleBlur}
                          className={subjectInputClass(item.afterSubject)}
                          title={subjectTitle(item.afterSubject || "")}
                        />
                      </td>
                      {enablePinning && (() => {
                        const availableSlots = findSlotsWithSubject(item.afterSubject || "", gradeTimetable, gradeTimeSlots, gradeCols);
                        // 고정한 타임이 (예: 데이터 변경 등으로) 더 이상 유효한 후보가 아니게 되어도
                        // <select>가 조용히 "자동"으로 보이지 않도록, 항상 옵션에 포함시켜 준다.
                        const isPinInvalid = !!item.pinnedSlot && !availableSlots.includes(item.pinnedSlot);
                        return (
                          <td className="px-2 py-2 border-r border-stone-300">
                            <select
                              value={item.pinnedSlot || ""}
                              onChange={e => updateItem("pinnedSlot", e.target.value)}
                              disabled={availableSlots.length === 0 && !isPinInvalid}
                              className={`w-full border rounded px-1.5 py-1.5 text-center text-sm focus:outline-none focus:ring-1 ${isPinInvalid
                                  ? "bg-rose-100 border-rose-400 text-rose-900 focus:ring-rose-500"
                                  : item.pinnedSlot
                                    ? "bg-amber-100 border-amber-400 text-amber-900 focus:ring-amber-500"
                                    : "bg-white/70 border-stone-300 text-stone-800 focus:border-amber-400 focus:ring-amber-500"
                                } disabled:bg-stone-100 disabled:text-stone-400`}
                              title={isPinInvalid
                                ? `고정한 ${item.pinnedSlot} 타임에는 '${item.afterSubject}' 과목이 개설되어 있지 않습니다`
                                : item.pinnedSlot
                                  ? `이 요청은 ${item.pinnedSlot} 타임으로 고정됩니다 (1순위)`
                                  : "변경후 과목이 개설된 타임 중 하나로 고정할 수 있습니다"}
                            >
                              <option value="">자동</option>
                              {isPinInvalid && (
                                <option value={item.pinnedSlot}>{item.pinnedSlot} 타임 (개설 안 됨)</option>
                              )}
                              {availableSlots.map(slot => (
                                <option key={slot} value={slot}>{slot} 타임</option>
                              ))}
                            </select>
                          </td>
                        );
                      })()}
                      <td className="px-2 py-2 text-center">
                        {enablePinning && item.pinnedSlot && (
                          <Lock className="w-3 h-3 text-amber-600 inline-block mr-1" aria-label="고정됨" />
                        )}
                        <div className="flex items-center justify-center gap-1">
                          <button onClick={() => {
                            setData(prev => {
                              const newData = [...prev[changeActiveGrade]];
                              const currentIdx = newData.findIndex(x => x.id === item.id);
                              const newItem = {
                                id: Date.now().toString() + Math.random().toString(36).substring(7),
                                studentId: item.studentId,
                                studentName: item.studentName,
                                beforeSubject: "",
                                afterSubject: ""
                              };
                              newData.splice(currentIdx + 1, 0, newItem);
                              return { ...prev, [changeActiveGrade]: newData };
                            });
                          }} className="p-1 text-stone-600 hover:text-emerald-700 transition-colors" title="같은 학생 과목 추가">
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => {
                            setData(prev => ({
                              ...prev,
                              [changeActiveGrade]: prev[changeActiveGrade].filter(x => x.id !== item.id)
                            }));
                          }} className="p-1 text-stone-600 hover:text-red-400 transition-colors" title="삭제">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                });
              });
            })()}
          </tbody>
        </table>
      </div>
    </div>
  );
}
