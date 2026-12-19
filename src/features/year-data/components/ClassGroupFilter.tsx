"use client";

// 3단계 "과목 개설 여부" 표를 전체 · 학기 · 군(학기)으로 거르는 버튼 줄 — 수요조사·본조사 공용.
// 거르는 값은 화면에서만 쓰고 저장하지 않는다. 표의 데이터·반 수·엑셀 다운로드는 거르기와 상관없이 전체 그대로.
import type { SubjectStat } from "../../../types";

/** 거르기 값: "all" | "sem:<학기 숫자>" | "grp:<군(학기)>" */
export type ClassFilter = string;

export const groupKeyOf = (s: SubjectStat) => `${s.group}군(${s.semester})`;

/** 학기 문자열 속 학기 숫자 — "1학기"→[1], "1~2학기"(1년 과목)→[1,2] */
const termsOf = (semester: string): string[] => semester.match(/\d/g) ?? [];

export function matchesFilter(s: SubjectStat, filter: ClassFilter): boolean {
  // 1년 과목(1~2학기)은 1학기·2학기 어느 쪽을 골라도 보임
  if (filter.startsWith("sem:")) return termsOf(s.semester).includes(filter.slice(4));
  if (filter.startsWith("grp:")) return groupKeyOf(s) === filter.slice(4);
  return true;
}

/** 고른 값이 지금 학년 목록에 없으면(학년 탭을 바꾼 경우 등) 전체로 본다 */
export function resolveFilter(filter: ClassFilter, stats: SubjectStat[]): ClassFilter {
  return filter === "all" || stats.some((s) => matchesFilter(s, filter)) ? filter : "all";
}

interface Props {
  stats: SubjectStat[];
  /** 군(학기)별 개설 반 수 — 반이 0인 군도 들어 있어야 칩이 생긴다 */
  totals: Record<string, number>;
  filter: ClassFilter;
  setFilter: (f: ClassFilter) => void;
}

const BASE = "flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] font-semibold transition-colors";
const ON = "bg-amber-600 border-amber-600 text-white shadow-sm";
const OFF = "bg-stone-100 border-stone-300 text-stone-600 hover:bg-stone-200";

export function ClassGroupFilter({ stats, totals, filter, setFilter }: Props) {
  const terms = Array.from(new Set(stats.flatMap((s) => termsOf(s.semester)))).sort();
  const groups = Object.keys(totals).sort();
  const shown = stats.filter((s) => matchesFilter(s, filter)).length;
  // 고른 버튼을 한 번 더 누르면 전체로
  const pick = (f: ClassFilter) => setFilter(filter === f ? "all" : f);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setFilter("all")} className={`${BASE} ${filter === "all" ? ON : OFF}`}>
        전체
      </button>
      {terms.map((t) => (
        <button key={t} type="button" onClick={() => pick(`sem:${t}`)} className={`${BASE} ${filter === `sem:${t}` ? ON : OFF}`}>
          {t}학기
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-stone-300" aria-hidden />
      {groups.map((grp) => {
        const on = filter === `grp:${grp}`;
        const zero = totals[grp] === 0;
        return (
          <button
            key={grp}
            type="button"
            onClick={() => pick(`grp:${grp}`)}
            className={`${BASE} ${on ? ON : OFF} ${zero && !on ? "opacity-60" : ""}`}
            title={zero ? "개설 반이 없는 군입니다(모두 폐강)" : undefined}
          >
            <span className="tracking-wider">{grp}:</span>
            <span className={`text-[13px] font-bold ${on ? "text-white" : zero ? "text-stone-400" : "text-amber-600"}`}>{totals[grp]}반</span>
          </button>
        );
      })}
      {filter !== "all" && (
        <span className="ml-1 text-xs text-stone-500">
          전체 {stats.length}개 과목 중 {shown}개
        </span>
      )}
    </div>
  );
}
