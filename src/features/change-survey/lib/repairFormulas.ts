// 리로스쿨용 파일의 밀린 수식 바로잡기.
// 2026-12-23 이전의 수정본 만들기(main-survey/lib/surveySheet.ts)는 맨 위 합계 행을 맨 아래로 옮기고
// 학생을 한 행씩 올리면서 수식은 그대로 둬, 학생 행 `SUM(H4:AP4)`가 아래 학생을 더하고
// 합계 `SUM(H4:H193)`이 맨 위 학생을 빼고 자기 칸을 더했다(순환 참조). 그때 변경 탭에 저장된 파일을 내려받을 때 고친다.
// 이미 맞는 파일(학생 행은 자기 행, 합계는 학생 전체)은 바뀌지 않는다. 행 순서는 건드리지 않는다.
// @/ 별칭을 쓰지 않는다(jiti 자체 검사가 불러옴).
import * as XLSX from "xlsx-js-style";
import { shiftFormulaRows } from "../../main-survey/lib/shiftFormula";

// 수식 속 셀 주소·범위의 행 번호만 읽는다(함수 이름·다른 시트 참조는 shiftFormulaRows 와 같은 규칙으로 건너뜀)
const REF = /(?<![A-Za-z0-9_!':.])\$?[A-Z]{1,3}\$?(\d+)(?::\$?[A-Z]{1,3}\$?(\d+))?(?![A-Za-z0-9_(!])/g;
const refsOf = (f: string) =>
  [...f.replace(/"(?:[^"]|"")*"/g, "").matchAll(REF)].map((m) => {
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    return { lo: Math.min(a, b), hi: Math.max(a, b) };
  });

/** 바로잡은 수식 칸 수를 돌려준다. 학생 행 = B열이 4자리 이상 숫자, 합계 행 = A열이나 B열에 "합계" */
export function repairShiftedFormulas(ws: XLSX.WorkSheet): number {
  if (!ws["!ref"]) return 0;
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const text = (r: number, c: number) => String(ws[XLSX.utils.encode_cell({ r, c })]?.v ?? "").trim();
  const students = new Set<number>(), totals = new Set<number>(); // 엑셀 행 번호(1부터)
  for (let r = range.s.r; r <= range.e.r; r++) {
    if (/^\d{4,}/.test(text(r, 1))) students.add(r + 1);
    else if (text(r, 0).includes("합계") || text(r, 1).includes("합계")) totals.add(r + 1);
  }
  if (students.size === 0) return 0;
  const first = Math.min(...students), last = Math.max(...students);

  let fixed = 0;
  for (const addr of Object.keys(ws)) {
    const cell = ws[addr];
    if (addr[0] === "!" || !cell?.f) continue;
    const row = XLSX.utils.decode_cell(addr).r + 1;
    const refs = refsOf(cell.f);
    if (refs.length === 0) continue;
    let next = cell.f;
    if (students.has(row)) {
      // 모든 주소가 같은 한 행(자기 행이 아닌)을 가리키면 그 학생 행 수식이 밀린 것
      const k = refs[0].lo;
      if (k !== row && refs.every((x) => x.lo === k && x.hi === k)) next = shiftFormulaRows(cell.f, new Map([[k, row]]));
    } else if (totals.has(row)) {
      // 세로로 더하는 범위를 학생 전체로
      const v = refs.find((x) => x.hi > x.lo);
      if (v && (v.lo !== first || v.hi !== last)) {
        next = shiftFormulaRows(cell.f, new Map(), { oldFirst: v.lo, oldLast: v.hi, newFirst: first, newLast: last });
      }
    }
    if (next !== cell.f) {
      cell.f = next;
      fixed++;
    }
  }
  return fixed;
}
