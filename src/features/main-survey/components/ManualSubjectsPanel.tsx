"use client";

import { Plus, Trash2 } from "lucide-react";
import type { GradeKey } from "../../../types";
import { MANUAL_GRADE_KEY, isCompleteManual, newManualSubject, type ManualSubject } from "../lib/manualSubjects";

interface Props {
  manualSubjects: ManualSubject[];
  setManualSubjects: React.Dispatch<React.SetStateAction<ManualSubject[]>>;
  /** 이미 표에 있는 교과(군) 이름 — 입력할 때 고르기만 하면 되도록 제안합니다. */
  categoryOptions: string[];
  /** 반 수를 비웠을 때 쓰는 학년별 전체 반 수 */
  totalClasses: { [key in GradeKey]: number };
}

const inputCls = "px-2 py-1 border border-stone-300 rounded-lg bg-white text-stone-800 text-sm";
const numCls = `${inputCls} w-16 text-center`;

/** 4단계 「추가 과목」: 편성표·수강신청에 없는 과목을 직접 적어 교과(군)별 시수에 더합니다. */
export function ManualSubjectsPanel({ manualSubjects, setManualSubjects, categoryOptions, totalClasses }: Props) {
  const update = (id: string, patch: Partial<ManualSubject>) =>
    setManualSubjects(p => p.map(m => (m.id === id ? { ...m, ...patch } : m)));

  const classesOf = (m: ManualSubject, sem: 1 | 2) =>
    (sem === 1 ? m.sem1Classes : m.sem2Classes) ?? totalClasses[MANUAL_GRADE_KEY[m.gradeLabel]] ?? 0;
  const hoursOf = (m: ManualSubject, sem: 1 | 2) => (sem === 1 ? m.sem1Credits : m.sem2Credits) * classesOf(m, sem);

  const done = manualSubjects.filter(isCompleteManual);
  const sum1 = done.reduce((a, m) => a + hoursOf(m, 1), 0);
  const sum2 = done.reduce((a, m) => a + hoursOf(m, 2), 0);

  // 학기 칸 하나(학점 + 반 수). 반 수를 비우면 그 학년 전체 반 수를 씁니다.
  const semCells = (m: ManualSubject, sem: 1 | 2) => {
    const credits = sem === 1 ? m.sem1Credits : m.sem2Credits;
    const classes = sem === 1 ? m.sem1Classes : m.sem2Classes;
    const kc = sem === 1 ? "sem1Credits" : "sem2Credits";
    const kn = sem === 1 ? "sem1Classes" : "sem2Classes";
    return (
      <>
        <td className="px-2 py-1 text-center">
          <input
            type="number" min={0} className={numCls} value={credits || ""} placeholder="0"
            onChange={e => update(m.id, { [kc]: Number(e.target.value) || 0 })}
          />
        </td>
        <td className="px-2 py-1 text-center">
          <input
            type="number" min={0} className={numCls} value={classes ?? ""} placeholder={String(totalClasses[MANUAL_GRADE_KEY[m.gradeLabel]] ?? 0)}
            onChange={e => update(m.id, { [kn]: e.target.value === "" ? undefined : Number(e.target.value) || 0 })}
          />
        </td>
        <td className="px-2 py-1 text-center font-semibold text-sky-700">{credits ? hoursOf(m, sem) : ""}</td>
      </>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => setManualSubjects(p => [...p, newManualSubject()])}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium rounded-xl shadow-sm"
        >
          <Plus className="w-4 h-4" /> 과목 추가
        </button>
        <p className="text-xs text-stone-600">
          교과군 이름이 표에 있는 교과와 같으면 그 교과에 합쳐지고, 새 이름이면 새 교과로 만들어집니다. 학점이 0인 학기는 표에 나오지 않습니다.
          반 수를 비워 두면 그 학년의 전체 반 수로 계산합니다.
        </p>
      </div>

      <div className="bg-stone-100 rounded-2xl border border-stone-300 overflow-x-auto">
        <table className="w-full text-sm text-stone-600">
          <thead className="text-xs bg-stone-100 border-b border-stone-300">
            <tr>
              <th rowSpan={2} className="px-3 py-2 text-center border-r border-stone-300">교과(군)</th>
              <th rowSpan={2} className="px-3 py-2 text-center border-r border-stone-300">학년</th>
              <th rowSpan={2} className="px-3 py-2 text-center border-r border-stone-300">과목명</th>
              <th colSpan={3} className="px-3 py-2 text-center border-r border-stone-300 border-b border-stone-300">1학기</th>
              <th colSpan={3} className="px-3 py-2 text-center border-r border-stone-300 border-b border-stone-300">2학기</th>
              <th rowSpan={2} className="px-3 py-2" />
            </tr>
            <tr>
              {["운영학점", "개설반", "시수", "운영학점", "개설반", "시수"].map((h, i) => (
                <th key={i} className="px-2 py-1.5 text-center border-r border-stone-300 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {manualSubjects.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-stone-500">
                  추가한 과목이 없습니다. 「과목 추가」를 눌러 교과군·학년·과목명을 적어 주세요.
                </td>
              </tr>
            ) : (
              manualSubjects.map(m => (
                <tr key={m.id} className="border-b border-stone-300 bg-sky-50/60">
                  <td className="px-2 py-1">
                    <input
                      list="manual-subject-categories" className={`${inputCls} w-28`} value={m.category} placeholder="예: 국어"
                      onChange={e => update(m.id, { category: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-1 text-center">
                    <select
                      className={inputCls} value={m.gradeLabel}
                      onChange={e => update(m.id, { gradeLabel: e.target.value as ManualSubject["gradeLabel"] })}
                    >
                      <option value="1">1학년</option>
                      <option value="2">2학년</option>
                      <option value="3">3학년</option>
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <input
                      className={`${inputCls} w-44`} value={m.subject} placeholder="과목명"
                      onChange={e => update(m.id, { subject: e.target.value })}
                    />
                  </td>
                  {semCells(m, 1)}
                  {semCells(m, 2)}
                  <td className="px-2 py-1 text-center">
                    <button
                      onClick={() => setManualSubjects(p => p.filter(x => x.id !== m.id))}
                      className="p-1 text-stone-400 hover:text-rose-600" aria-label="삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
            {done.length > 0 && (
              <tr className="bg-sky-100 font-bold">
                <td colSpan={5} className="px-3 py-2 text-center text-sky-800">추가 과목 시수 합계</td>
                <td className="px-2 py-2 text-center text-sky-800">{sum1}</td>
                <td colSpan={2} />
                <td className="px-2 py-2 text-center text-sky-800">{sum2}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
        <datalist id="manual-subject-categories">
          {categoryOptions.map(c => <option key={c} value={c} />)}
        </datalist>
      </div>
    </div>
  );
}
