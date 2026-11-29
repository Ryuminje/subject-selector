"use client";

import type { AutoClassCount } from "../lib/classCount";

interface Props {
  label: string;
  value: number;
  /** 있으면 기초자료 학생 명단에서 센 값을 보여 주고(수정 불가), 없으면 직접 입력 */
  auto?: AutoClassCount;
  onChange: (n: number) => void;
}

// 교과(군)별 시수 정리 화면(수요조사·본조사 공통)의 "N학년 전체 반" 칸.
export function TotalClassesField({ label, value, auto, onChange }: Props) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-stone-600">{label}</span>
      {auto ? (
        <span
          className="text-sm text-stone-800 font-semibold"
          title={`기초자료 탭 학생 명단에서 ${auto.cohort}학년도 입학생의 ${auto.fromGrade}학년 학번으로 센 반 수입니다. 고치려면 기초자료 탭의 학생 명단을 고치세요.`}
        >
          {auto.count}반 <span className="text-xs font-normal text-stone-500">({auto.cohort}학년도 입학생)</span>
        </span>
      ) : (
        <input
          type="number"
          className="w-16 bg-white border border-stone-300 rounded px-2 py-1 text-center text-sm text-stone-800"
          value={value || ""}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
        />
      )}
    </div>
  );
}
