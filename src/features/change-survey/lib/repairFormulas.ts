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

/** 학생 행 = B열이 4자리 이상 숫자, 합계 행 = A열이나 B열에 "합계". 엑셀 행 번호(1부터) */
function rowKinds(ws: XLSX.WorkSheet) {
  const students = new Set<number>(), totals = new Set<number>();
  if (!ws["!ref"]) return { students, totals };
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const text = (r: number, c: number) => String(ws[XLSX.utils.encode_cell({ r, c })]?.v ?? "").trim();
  for (let r = range.s.r; r <= range.e.r; r++) {
    if (/^\d{4,}/.test(text(r, 1))) students.add(r + 1);
    else if (text(r, 0).includes("합계") || text(r, 1).includes("합계")) totals.add(r + 1);
  }
  return { students, totals };
}

/** 바로잡은 수식 칸 수를 돌려준다 */
export function repairShiftedFormulas(ws: XLSX.WorkSheet): number {
  const { students, totals } = rowKinds(ws);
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

// 범위 하나짜리 SUM/COUNTA 수식만 다룬다(리로스쿨 파일의 과목수·합계가 이 모양)
const ONE_RANGE = /^(SUM|COUNTA)\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/i;

/**
 * 리로스쿨 원본은 선택 칸에 1을 적고 과목수·합계를 SUM으로 센다. 1 대신 타임 글자(A, B…)를 적으면 SUM은 0이 되므로
 * 학생 행 과목수와 합계 행의 과목 열은 COUNTA(비어 있지 않은 칸 수)로 바꾸고, 저장된 값도 실제 개수로 채운다
 * (엑셀이 다시 계산하지 않거나 값만 읽는 곳에서도 맞게). 과목수 열의 합계는 숫자의 합이라 SUM 그대로 둔다.
 * 빈 글자 칸("")은 COUNTA가 세므로 지운다. 선택 칸이 1이면 SUM과 COUNTA가 같아 결과가 바뀌지 않는다. 바꾼 칸 수를 돌려준다.
 */
export function countPicks(ws: XLSX.WorkSheet): number {
  const { students, totals } = rowKinds(ws);
  if (students.size === 0) return 0;
  const at = (r: number, c: number) => XLSX.utils.encode_cell({ r: r - 1, c });
  const blank = (x?: XLSX.CellObject) => !x || (!x.f && String(x.v ?? "").trim() === "");
  const clean = (r: number, c: number) => {
    const x = ws[at(r, c)];
    if (x && blank(x)) delete ws[at(r, c)];
  };
  const formulas = Object.keys(ws)
    .filter((a) => a[0] !== "!" && ws[a]?.f)
    .map((a) => ({ a, r: XLSX.utils.decode_cell(a).r + 1, c: XLSX.utils.decode_cell(a).c }));
  const formulaCols = new Set(formulas.filter((x) => students.has(x.r)).map((x) => x.c));
  const set = (a: string, f: string, v: number) => {
    const cell = ws[a];
    const changed = cell.f !== f || cell.v !== v;
    cell.f = f;
    cell.v = v;
    cell.t = "n";
    delete cell.w;
    return changed;
  };
  const toCounta = (f: string) => f.replace(/^SUM/i, "COUNTA");

  let n = 0;
  // 학생 행 먼저(합계 행의 과목수 합이 이 값을 씀)
  for (const pass of [students, totals]) {
    for (const { a, r } of formulas.filter((x) => pass.has(x.r))) {
      const m = ws[a].f!.match(ONE_RANGE);
      if (!m) continue;
      const [c1, r1, c2, r2] = [XLSX.utils.decode_col(m[2]), +m[3], XLSX.utils.decode_col(m[4]), +m[5]];
      const cols: number[] = [], rows: number[] = [];
      for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) cols.push(c);
      for (let k = Math.min(r1, r2); k <= Math.max(r1, r2); k++) if (students.has(k)) rows.push(k);
      if (pass === students) {
        if (r1 !== r || r2 !== r) continue; // 자기 행을 세는 과목수만
        cols.forEach((c) => clean(r, c));
        if (set(a, toCounta(ws[a].f!), cols.filter((c) => !blank(ws[at(r, c)])).length)) n++;
      } else if (c1 === c2) {
        if (formulaCols.has(c1)) {
          const sum = rows.reduce((s, k) => s + (Number(ws[at(k, c1)]?.v) || 0), 0);
          if (set(a, ws[a].f!.replace(/^COUNTA/i, "SUM"), sum)) n++;
        } else {
          rows.forEach((k) => clean(k, c1));
          if (set(a, toCounta(ws[a].f!), rows.filter((k) => !blank(ws[at(k, c1)])).length)) n++;
        }
      }
    }
  }
  return n;
}
