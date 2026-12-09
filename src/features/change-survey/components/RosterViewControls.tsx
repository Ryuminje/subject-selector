"use client";

// 선택과목 변경 탭의 "학번 기준"(맨 위 학기 줄, 모든 단계에 적용)과 "정렬"(3·5단계).
// 반 배치에는 영향이 없고 표시와 엑셀의 학번·순서만 바뀐다(lib/rosterView).

import { useYearData } from "../../year-data/YearDataContext";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";
import type { ChangeGradeKey } from "../types";
import { diagnoseIds, makeIdLookup, SORT_LABEL, type IdMode, type SortMode } from "../lib/rosterView";

const selectCls = "px-2 py-1 border border-stone-300 rounded-lg bg-white text-stone-800 text-sm font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400";
const warnCls = "text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1";

interface IdModeSelectProps {
  grade: ChangeGradeKey;
  idMode: IdMode;
  setIdMode: (m: IdMode) => void;
  /** 지금 학년 학생 데이터의 학번 — 고른 학년 학번으로 못 바꾸는 학생을 알려 주는 데 쓴다 */
  ids: string[];
}

export function IdModeSelect({ grade, idMode, setIdMode, ids }: IdModeSelectProps) {
  const { roster, workYear } = useYearData();
  const cohort = workYear - CHANGE_OFFSETS[grade]; // 이 자리 학생들의 입학년도
  const { notInRoster, noGradeId } = diagnoseIds(ids, makeIdLookup(roster, cohort), idMode);
  return (
    <div className="flex items-center justify-end gap-2 flex-wrap text-sm text-stone-700">
      {notInRoster.length > 0 && (
        <span className={warnCls}>
          {ids.length}명 중 {notInRoster.length}명은 이 학번이 학생 명단에 없어 바꾸지 못했습니다(예: {notInRoster.slice(0, 3).join(", ")}) — 이 학기 자료의 학번이 명단의 어느 학년 학번과도 같지 않습니다
        </span>
      )}
      {noGradeId.length > 0 && (
        <span className={warnCls}>
          {ids.length}명 중 {noGradeId.length}명은 명단에 있지만 {idMode}학년 때 학번 칸이 비어 있어 바꾸지 못했습니다(예: {noGradeId.slice(0, 3).join(", ")})
        </span>
      )}
      <label className="flex items-center gap-1.5 font-medium" title="모든 단계의 화면과 엑셀에 적용됩니다. 반 배치는 바뀌지 않고, 7단계 리로스쿨용 파일은 항상 파일의 학번 그대로입니다.">
        학번 기준
        <select value={String(idMode)} onChange={(e) => setIdMode(e.target.value === "file" ? "file" : (Number(e.target.value) as 1 | 2 | 3))} className={selectCls}>
          <option value="file">파일 그대로</option>
          {([1, 2, 3] as const).map((n) => (
            <option key={n} value={n}>
              {n}학년 때 학번({cohort + n - 1}학년도)
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function RosterViewControls({ sortMode, setSortMode }: { sortMode: SortMode; setSortMode: (m: SortMode) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-sm text-stone-700">
      정렬
      <select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} className={selectCls}>
        {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => (
          <option key={m} value={m}>
            {SORT_LABEL[m]}
          </option>
        ))}
      </select>
    </label>
  );
}
