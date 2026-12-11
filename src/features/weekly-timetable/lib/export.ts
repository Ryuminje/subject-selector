// 배치 결과 내보내기 — 반별·교사별·교실별 시간표 엑셀, 교체 도우미용 '시트1' 엑셀.
// 시트1 칸 형식은 schedule-helper의 parseScheduleWorkbook·parseClassInfo가 읽는 형식에 맞춘다:
//   반 수업 "1학년 국어(1-3)", 선택(이동수업) "3학년 물리학A(3-5)"(괄호 앞 대문자 한 글자 = 블록).

import * as XLSX from "xlsx-js-style";
import { fixedOf, frameSlots, specLabel, specOf, type Grade, type Placement, type Sem, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";

type St = Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "assign">;
/** 한 칸에 적을 것: 위 칸(굵게)·아래 칸 */
export interface Cell {
  top: string;
  bottom: string;
}
/** 이름(반·교사·교실) → 칸("월1") → 그 칸의 수업들 */
export type Tables = Record<string, Record<string, Cell[]>>;

export interface ExportData {
  byGrade: Record<Grade, Tables>; // 반 "1-3" 기준
  byTeacher: Tables;
  byRoom: Tables;
  sheet1: Record<string, Record<string, string[]>>; // 교사 → 칸 → 시트1 칸 글
  noTeacher: string[]; // 교사가 비어 있어 교사별·시트1에서 빠진 수업
  fixed: (name: string) => Map<string, string>; // 반의 고정 칸 → 비어 있을 때 적을 이름(창체 이름·"고정 칸")
}

const add = (t: Tables, name: string, slot: string, c: Cell) => ((t[name] ??= {})[slot] ??= []).push(c);

/** 시트1 칸 글. 과목명이 대문자로 끝나면(물리학II) 블록 글자와 붙지 않게 한 칸 띄운다 */
export function sheet1Text(u: Unit): string {
  if (u.kind === "선택") return `${u.grade}학년 ${u.subject}${/[A-Z]$/.test(u.subject) ? " " : ""}${u.time}(${u.col})`;
  return `${u.grade}학년 ${u.subject}(${u.target})`;
}

export function buildExport(units: Unit[], st: St, res: Pick<Placement, "slots" | "times">, classes: Record<Grade, number>): ExportData {
  const byGrade: Record<Grade, Tables> = { 1: {}, 2: {}, 3: {} };
  const byTeacher: Tables = {};
  const byRoom: Tables = {};
  const sheet1: ExportData["sheet1"] = {};
  const noTeacher: string[] = [];
  const teacherOf = (u: Unit) => st.assign[u.key]?.trim() ?? "";

  // 반별: 반 수업·구획은 그대로, 선택 타임은 구획이 없는 칸에 "A타임 / 선택"
  const bandAt = new Set<string>(); // `${반}|${칸}`
  for (const u of units)
    if (u.cls) {
      const c = `${u.grade}-${u.cls}`;
      for (const s of res.slots[u.key] ?? []) {
        add(byGrade[u.grade], c, s, { top: u.subject, bottom: teacherOf(u) });
        add(byRoom, c, s, { top: u.subject, bottom: teacherOf(u) }); // 반 수업·구획은 그 반 교실(체육 등 특별실은 확인 필요)
        if (u.band) bandAt.add(`${c}|${s}`);
      }
    }
  for (const [key, ss] of Object.entries(res.times)) {
    const [g, T] = key.split("|");
    const grade = Number(g) as Grade;
    for (let k = 1; k <= classes[grade]; k++)
      for (const s of ss) if (!bandAt.has(`${grade}-${k}|${s}`)) add(byGrade[grade], `${grade}-${k}`, s, { top: `${T}타임`, bottom: "선택" });
  }
  // 수업이 하나도 없는 반도 표는 만든다
  for (const g of [1, 2, 3] as Grade[]) if (Object.keys(byGrade[g]).length) for (let k = 1; k <= classes[g]; k++) byGrade[g][`${g}-${k}`] ??= {};

  // 교사별·교실별(선택)·시트1
  for (const u of units) {
    const t = teacherOf(u);
    const place = u.kind === "선택" ? (u.room ?? u.col ?? "") : u.target;
    for (const s of res.slots[u.key] ?? []) {
      if (u.kind === "선택") add(byRoom, place, s, { top: `${u.subject}(${u.time})`, bottom: t });
      if (!t) continue;
      add(byTeacher, t, s, { top: u.subject, bottom: place });
      if (u.kind !== "공강") ((sheet1[t] ??= {})[s] ??= []).push(sheet1Text(u)); // 공강·창체는 시트1에 넣지 않음(사용자 결정)
    }
    if (!t) noTeacher.push(`${u.grade}학년 ${u.sem}학기 ${u.subject} ${u.target}`);
  }

  const fixed = (name: string) => {
    const [g, k] = name.split("-").map(Number);
    return g >= 1 && g <= 3 && k ? new Map(fixedOf(st, g as Grade, k).map((s) => [s, specLabel(specOf(st, g as Grade, k, s))])) : new Map<string, string>();
  };
  return { byGrade, byTeacher, byRoom, sheet1, noTeacher, fixed };
}

// ── 엑셀 ────────────────────────────────────────────
const thin = { style: "thin", color: { rgb: "A8A29E" } };
const hair = { style: "hair", color: { rgb: "D6D3D1" } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const center = { horizontal: "center", vertical: "center", wrapText: true };
const S = {
  title: { font: { bold: true, sz: 13 }, alignment: { vertical: "center" } },
  head: { font: { bold: true }, fill: { fgColor: { rgb: "E7E5E4" } }, alignment: center, border: BORDER },
  top: { font: { bold: true }, alignment: center, border: { ...BORDER, bottom: hair } },
  bottom: { font: { color: { rgb: "57534E" }, sz: 9 }, alignment: center, border: { ...BORDER, top: hair } },
  clash: { fill: { fgColor: { rgb: "FECACA" } } },
  grey: { fill: { fgColor: { rgb: "F5F5F4" } } },
};
const sortKo = (a: string, b: string) => a.localeCompare(b, "ko", { numeric: true });

/** 표 여러 개를 세로로 쌓은 시트: 제목 줄, 요일 줄, 교시마다 두 줄(위·아래) */
function tablesSheet(tables: Tables, frame: WeeklyFrame, label: (name: string) => string, fixed: (name: string) => Map<string, string>) {
  const days = frame.days;
  const maxP = Math.max(...days.map((d) => frame.periods[d] ?? 0));
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const put = (r: number, c: number, v: string | number, s: object) => (ws[XLSX.utils.encode_cell({ r, c })] = { v, t: typeof v === "number" ? "n" : "s", s });
  let r = 0;
  for (const name of Object.keys(tables).sort(sortKo)) {
    const fx = fixed(name);
    put(r, 0, label(name), S.title);
    merges.push({ s: { r, c: 0 }, e: { r, c: days.length } });
    r++;
    put(r, 0, "교시", S.head);
    days.forEach((d, i) => put(r, i + 1, d, S.head));
    r++;
    for (let p = 1; p <= maxP; p++) {
      put(r, 0, p, S.head);
      put(r + 1, 0, "", S.head);
      merges.push({ s: { r, c: 0 }, e: { r: r + 1, c: 0 } });
      days.forEach((d, i) => {
        const slot = `${d}${p}`;
        const inFrame = p <= (frame.periods[d] ?? 0);
        const cs = tables[name][slot] ?? [];
        const extra = !inFrame || (!cs.length && fx.has(slot)) ? S.grey : cs.length > 1 ? S.clash : {};
        put(r, i + 1, cs.map((c) => c.top).join("\n") || (inFrame ? (fx.get(slot) ?? "") : ""), { ...S.top, ...extra });
        put(r + 1, i + 1, cs.map((c) => c.bottom).join("\n"), { ...S.bottom, ...extra });
      });
      r += 2;
    }
    r++; // 표 사이 빈 줄
  }
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r - 1, 0), c: days.length } });
  ws["!merges"] = merges;
  ws["!cols"] = [{ wch: 6 }, ...days.map(() => ({ wch: 18 }))];
  return ws;
}

/** 반별(학년마다 시트)·교사별·교실별을 한 파일로 */
export function timetableWorkbook(data: ExportData, frame: WeeklyFrame): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const g of [1, 2, 3] as Grade[])
    if (Object.keys(data.byGrade[g]).length) XLSX.utils.book_append_sheet(wb, tablesSheet(data.byGrade[g], frame, (n) => `${n}반`, data.fixed), `${g}학년`);
  XLSX.utils.book_append_sheet(wb, tablesSheet(data.byTeacher, frame, (n) => `${n} 선생님`, () => new Map()), "교사별");
  XLSX.utils.book_append_sheet(wb, tablesSheet(data.byRoom, frame, (n) => `${n} 교실`, data.fixed), "교실별");
  return wb;
}

/** 교체 도우미 업로드용 '시트1': 3행 요일, 4행 교시, 5행부터 교사(B열 이름) */
export function sheet1Workbook(data: ExportData, frame: WeeklyFrame, title: string): XLSX.WorkBook {
  const slots = frameSlots(frame);
  const dayRow: string[] = ["", ""];
  const perRow: (string | number)[] = ["순번", "교사성명"];
  for (const d of frame.days)
    for (let p = 1; p <= (frame.periods[d] ?? 0); p++) {
      dayRow.push(p === 1 ? d : "");
      perRow.push(p);
    }
  const teachers = Object.keys(data.sheet1).sort(sortKo);
  const aoa: (string | number)[][] = [[title], [], dayRow, perRow, ...teachers.map((t, i) => [i + 1, t, ...slots.map((s) => (data.sheet1[t][s] ?? []).join(", "))])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  aoa.forEach((row, r) =>
    row.forEach((_, c) => {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && r >= 2) cell.s = r < 4 ? S.head : { border: BORDER, alignment: { vertical: "center", wrapText: true } };
    }),
  );
  // 요일 머리글은 그 요일 칸들을 합친다(교체 도우미는 빈 칸이면 앞 요일을 이어 씀)
  const merges: XLSX.Range[] = [];
  let c = 2;
  for (const d of frame.days) {
    const n = frame.periods[d] ?? 0;
    if (n > 1) merges.push({ s: { r: 2, c }, e: { r: 2, c: c + n - 1 } });
    c += n;
  }
  ws["!merges"] = merges;
  ws["!cols"] = [{ wch: 5 }, { wch: 10 }, ...slots.map(() => ({ wch: 16 }))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "시트1");
  return wb;
}

export const fileNames = (year: number, sem: Sem) => ({
  timetable: `${year}학년도 ${sem}학기 시간표(반·교사·교실).xlsx`,
  sheet1: `${year}학년도 ${sem}학기 교체 도우미 시트1.xlsx`,
});
