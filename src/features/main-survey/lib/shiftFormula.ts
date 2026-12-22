// 행을 옮긴 시트에서 수식의 행 번호를 새 자리에 맞춘다(수정본 만들기 — surveySheet.ts).
// 칸을 통째로 옮기면 수식 글자는 그대로라 옛 행을 가리킨다: 학생 행 `SUM(H4:AP4)`가 아래 학생을 더하고,
// 합계 행 `SUM(H4:H193)`이 학생 하나를 빼먹거나 자기 칸을 더해 순환 참조가 된다.
// @/ 별칭을 쓰지 않는다(jiti 자체 검사가 불러옴).

/** 학생 칸 덩어리의 옛·새 첫 행과 마지막 행(1부터, 엑셀 행 번호) */
export interface RowBlock { oldFirst: number; oldLast: number; newFirst: number; newLast: number }

// 셀 주소 또는 범위. 앞이 글자·숫자·_·!·'·:이면 다른 것의 일부(함수 이름, 다른 시트 참조)라 건너뛴다.
const REF = /(?<![A-Za-z0-9_!':.])(\$?[A-Z]{1,3}\$?)(\d+)(?::(\$?[A-Z]{1,3}\$?)(\d+))?(?![A-Za-z0-9_(!])/g;

/**
 * rowMap: 옛 행 → 새 행(1부터). 없는 행은 그대로 둔다.
 * 학생 덩어리 전체를 덮는 범위(합계)는 새 덩어리 전체로 바꾼다 — 전입·전출로 학생 수가 바뀌어도 맞다.
 * 따옴표 안 글자는 건드리지 않는다.
 */
export function shiftFormulaRows(formula: string, rowMap: Map<number, number>, block?: RowBlock): string {
  const map = (n: number) => rowMap.get(n) ?? n;
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(REF, (_m, c1: string, r1: string, c2?: string, r2?: string) => {
      const a = Number(r1);
      if (c2 === undefined || r2 === undefined) return `${c1}${map(a)}`;
      const b = Number(r2);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (block && lo <= block.oldFirst && hi >= block.oldLast) {
        const na = lo >= block.oldFirst ? block.newFirst : map(lo);
        const nb = hi <= block.oldLast ? block.newLast : map(hi);
        return `${c1}${na}:${c2}${nb}`;
      }
      return `${c1}${map(a)}:${c2}${map(b)}`;
    })))
    .join("");
}
