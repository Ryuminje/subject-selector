// 교사 배정·교사 제한 엑셀 양식 내려받기/올리기. 양식의 '담당' 시트 한 줄 = 수업 하나.
// 올릴 때는 학년·학기·과목·대상으로 수업을 찾습니다(열 순서는 상관없고 머리글 이름으로 찾음).

import * as XLSX from "xlsx-js-style";
import { parseSlots, type CustomTime, type Grade, type Sem, type TeacherLimit, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";
import { hourLabel, sortForAssign, unitKey } from "./units";

const thin = { style: "thin", color: { rgb: "A8A29E" } };
const border = { top: thin, bottom: thin, left: thin, right: thin };

function styledSheet(rows: (string | number)[][], widths: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  rows.forEach((row, r) =>
    row.forEach((_, c) => {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell) cell.s = { border, alignment: { vertical: "center" }, ...(r === 0 ? { font: { bold: true }, fill: { fgColor: { rgb: "FDE68A" } } } : {}) };
    }),
  );
  ws["!cols"] = widths.map((wch) => ({ wch }));
  return ws;
}

export const ASSIGN_HEADER = ["교사", "교과(군)", "학년", "학기", "구분", "과목", "대상", "시수"];
export const LIMIT_HEADER = ["교사", "불가시간", "하루최대"];

export const HOMEROOM_HEADER = ["반", "담임"];

export function exportTemplate(units: Unit[], st: WeeklyYearState, teachers: string[], fileName: string, classes: Record<Grade, number>) {
  const wb = XLSX.utils.book_new();
  const assign = sortForAssign(units).map((u) => [st.assign[u.key] ?? "", u.category, u.grade, u.sem, u.kind, u.subject, u.target, u.hours]);
  XLSX.utils.book_append_sheet(wb, styledSheet([ASSIGN_HEADER, ...assign], [12, 10, 6, 6, 8, 22, 10, 6]), "담당");
  const limits = teachers.map((t) => [t, (st.limits[t]?.blocked ?? []).join(" "), st.limits[t]?.maxPerDay ?? ""]);
  XLSX.utils.book_append_sheet(wb, styledSheet([LIMIT_HEADER, ...limits], [12, 40, 10]), "교사제한");
  const rooms = ([1, 2, 3] as Grade[]).flatMap((g) => Array.from({ length: classes[g] }, (_, i) => `${g}-${i + 1}`)).map((c) => [c, st.homeroom?.[c] ?? ""]);
  XLSX.utils.book_append_sheet(wb, styledSheet([HOMEROOM_HEADER, ...rooms], [8, 12]), "담임");
  const guide = [
    ["안내"],
    ["'담당' 시트: 교사 열만 채우면 됩니다. 학년·학기·과목·대상으로 수업을 찾으므로 그 네 칸은 고치지 마세요."],
    ["한 수업을 여러 교사가 나눠 맡으면 교사 칸에 '김교사 2, 이교사 1'처럼 이름 뒤에 띄어 시간을 적습니다(한 사람은 시간을 빼면 남은 시간)."],
    ["'담임' 시트: 반마다 담임 교사 이름. 비워도 됩니다."],
    ["'대상'은 반(예: 1-3) 또는 선택과목 타임 칸(예: A·3-5)입니다."],
    ["'교사제한' 시트: 불가시간은 '월1 월2', '월1-4', '화'(하루 전체)처럼 띄어 씁니다. 하루최대는 숫자, 없으면 비워 둡니다."],
    ["교사 열이 빈 줄은 올릴 때 건너뜁니다(이미 넣은 교사를 지우지 않습니다)."],
  ];
  XLSX.utils.book_append_sheet(wb, styledSheet(guide, [100]), "안내");
  XLSX.writeFile(wb, fileName);
}

export interface ImportResult {
  assign: Record<string, string>;
  limits: Record<string, TeacherLimit>;
  homeroom: Record<string, string>; // '담임' 시트(빈 칸은 건너뜀)
  unmatched: string[]; // 찾지 못한 '담당' 줄
  badSlots: string[]; // 읽지 못한 불가시간
}

const rowsOf = (ws: XLSX.WorkSheet | undefined) => (ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][]) : []);
const col = (header: unknown[], name: string) => header.findIndex((h) => String(h).replace(/\s/g, "") === name.replace(/\s/g, ""));

export function importWorkbook(buf: ArrayBuffer, units: Unit[], frame: WeeklyFrame): ImportResult {
  const wb = XLSX.read(buf, { type: "array" });
  const out: ImportResult = { assign: {}, limits: {}, homeroom: {}, unmatched: [], badSlots: [] };
  const keys = new Set(units.map((u) => u.key));

  const [h, ...rows] = rowsOf(wb.Sheets["담당"] ?? wb.Sheets[wb.SheetNames[0]]);
  if (h) {
    const [ci, gi, si, ji, ti] = ["교사", "학년", "학기", "과목", "대상"].map((n) => col(h, n));
    if ([ci, gi, si, ji, ti].some((i) => i < 0)) throw new Error("'담당' 시트에서 교사·학년·학기·과목·대상 머리글을 찾지 못했습니다.");
    for (const r of rows) {
      const teacher = String(r[ci] ?? "").trim();
      if (!teacher) continue;
      const key = unitKey(Number(r[gi]) as 1, Number(r[si]) as 1, String(r[ji]).trim(), String(r[ti]).trim());
      if (keys.has(key)) out.assign[key] = teacher;
      else out.unmatched.push(`${r[gi]}학년 ${r[si]}학기 ${r[ji]} ${r[ti]} (${teacher})`);
    }
  }

  const [lh, ...lrows] = rowsOf(wb.Sheets["교사제한"]);
  if (lh) {
    const [ti, bi, mi] = LIMIT_HEADER.map((n) => col(lh, n));
    for (const r of lrows) {
      const t = String(r[ti] ?? "").trim();
      if (!t) continue;
      const { slots, bad } = parseSlots(String(r[bi] ?? ""), frame);
      bad.forEach((b) => out.badSlots.push(`${t}: ${b}`));
      const m = Number(r[mi]);
      out.limits[t] = { blocked: slots, ...(m > 0 ? { maxPerDay: m } : {}) };
    }
  }

  const [hh, ...hrows] = rowsOf(wb.Sheets["담임"]);
  if (hh) {
    const [ci, ti] = HOMEROOM_HEADER.map((n) => col(hh, n));
    if (ci >= 0 && ti >= 0)
      for (const r of hrows) {
        const c = String(r[ci] ?? "").trim();
        const t = String(r[ti] ?? "").trim();
        if (/^[1-3]-\d+$/.test(c) && t) out.homeroom[c] = t;
      }
  }
  return out;
}

// ── 압핀 시수표 올리기 ──
// 한 줄 = 교사·과목·묶음(타임) + 반(칸)별 시간. 묶음이 비면 반 수업, "A"는 그 타임 칸 전체, "A1"은 A타임 첫째 시간.
// 반 수업은 반·과목 이름으로, 타임 수업은 타임 글자·칸으로 찾는다. 선택과목 변경 탭에 없는 타임(예: G)은 직접 만든 타임으로 만든다.

export interface ApinResult {
  assign: Record<string, string>;
  customTimes: CustomTime[]; // 새로 만든(또는 다시 만든) 타임
  guessed: string[]; // 이름이 달라 짐작한 것 "1학년 영어독작 → 영어 독해와 작문"
  unmatched: string[]; // 찾지 못한 줄
}

/** 이름 비교용: 띄어쓰기·가운뎃점을 빼고 로마숫자를 아라비아 숫자로 */
const nameKey = (s: string) => s.replace(/[\s·.]/g, "").replace(/Ⅰ/g, "1").replace(/Ⅱ/g, "2").replace(/Ⅲ/g, "3").replace(/Ⅳ/g, "4");
/** a의 글자가 b에 순서대로 다 있으면(줄임말: 영어독작 ⊂ 영어독해와작문) */
const inOrder = (a: string, b: string) => {
  let i = 0;
  for (const ch of b) if (ch === a[i]) i++;
  return i === a.length;
};
export function pickByName<T extends { subject: string }>(name: string, cands: T[]): { u?: T; guessed: boolean } {
  const n = nameKey(name);
  const exact = cands.filter((c) => nameKey(c.subject) === n);
  if (exact.length === 1) return { u: exact[0], guessed: false };
  const near = cands.filter((c) => inOrder(n, nameKey(c.subject)) || inOrder(nameKey(c.subject), n));
  return near.length === 1 ? { u: near[0], guessed: true } : { guessed: false };
}

/** 압핀 시수표가 아니면 null. units = 나누기 전 수업 목록, customTimes = 지금 직접 만든 타임(다시 올리면 파일 내용으로 바꿈) */
export function importApin(buf: ArrayBuffer, units: Unit[], sem: Sem, customTimes: CustomTime[]): ApinResult | null {
  const wb = XLSX.read(buf, { type: "array" });
  let rows: unknown[][] = [];
  let hr = -1;
  for (const n of wb.SheetNames) {
    rows = rowsOf(wb.Sheets[n]);
    hr = rows.findIndex((r) => String(r[0]).trim() === "교사" && String(r[1]).trim() === "과목" && /타임|동시수업/.test(String(r[2])));
    if (hr >= 0) break;
  }
  if (hr < 0) return null;

  // 열 → 학년·반(칸). 학년은 윗줄에 첫 열에만 적혀 있음
  const head = rows[hr];
  const gradeRow = rows[hr - 1] ?? [];
  const cols: { i: number; g: Grade; k: number }[] = [];
  let g = 0;
  for (let i = 3; i < head.length && String(head[i]).trim() !== "계"; i++) {
    if (Number(gradeRow[i]) >= 1) g = Number(gradeRow[i]);
    const k = Number(head[i]);
    if (g >= 1 && g <= 3 && k >= 1) cols.push({ i, g: g as Grade, k });
  }

  const us = units.filter((u) => u.sem === sem);
  const customOld = new Set(customTimes.filter((c) => c.sem === sem).map((c) => `${c.grade}|${c.time.trim()}`));
  const fromTimetable = (gr: Grade, T: string) => !customOld.has(`${gr}|${T}`) && us.some((u) => u.grade === gr && u.time === T);
  type Part = { teacher: string; hours: number; idx?: number };
  const parts = new Map<string, { time?: string; hours: number; list: Part[] }>();
  const addPart = (key: string, hours: number, time: string | undefined, p: Part) => {
    const e = parts.get(key) ?? { time, hours, list: [] };
    e.list.push(p);
    parts.set(key, e);
  };
  const custom = new Map<string, { grade: Grade; time: string; hours: number; cols: Map<string, Map<string, { idx: number[]; hours: number }>> }>();
  const guessed = new Set<string>();
  const unmatched: string[] = [];

  for (const r of rows.slice(hr + 1)) {
    const teacher = String(r[0] ?? "").trim();
    const subj = String(r[1] ?? "").trim();
    const label = String(r[2] ?? "").trim();
    if (!teacher || teacher === "계" || !subj) continue;
    if (/공강/.test(teacher + subj)) {
      unmatched.push(`${teacher} ${subj} — 공강 자리 줄이라 넣지 않음`);
      continue;
    }
    const m =/^([A-Za-z]+)(\d*)$/.exec(label);
    if (label && !m) {
      unmatched.push(`${teacher} ${subj} — 묶음 "${label}"을 읽지 못함`);
      continue;
    }
    for (const { i, g: gr, k } of cols) {
      const h = Number(r[i]);
      if (!(h > 0)) continue;
      if (!m) {
        const { u, guessed: gu } = pickByName(subj, us.filter((u) => u.grade === gr && u.cls === k));
        if (!u) unmatched.push(`${gr}-${k} ${subj} (${teacher})`);
        else {
          if (gu) guessed.add(`${gr}학년 ${subj} → ${u.subject}`);
          addPart(u.key, u.hours, undefined, { teacher, hours: h });
        }
        continue;
      }
      const T = m[1];
      const n = m[2] ? Number(m[2]) - 1 : undefined;
      const col = `${gr}-${k}`;
      if (fromTimetable(gr, T)) {
        const cands = us.filter((u) => u.grade === gr && u.time === T && u.col === col);
        const u = cands.length === 1 ? cands[0] : pickByName(subj, cands).u;
        if (!u) unmatched.push(`${T}·${col} ${subj} (${teacher})`);
        else {
          if (nameKey(u.subject) !== nameKey(subj)) guessed.add(`${gr}학년 ${T}타임 ${subj} → ${u.subject}`);
          addPart(u.key, u.hours, T, { teacher, hours: n === undefined ? h : 1, idx: n });
        }
        continue;
      }
      // 선택과목 변경 탭에 없는 타임 → 직접 만든 타임
      const ck = `${gr}|${T}`;
      const c = custom.get(ck) ?? { grade: gr, time: T, hours: 0, cols: new Map() };
      custom.set(ck, c);
      c.hours = Math.max(c.hours, n === undefined ? h : n + 1);
      const subs = c.cols.get(col) ?? new Map<string, { idx: number[]; hours: number }>();
      c.cols.set(col, subs);
      const e = subs.get(subj) ?? { idx: [], hours: 0 };
      subs.set(subj, e);
      if (n === undefined) e.hours += h;
      else if (!e.idx.includes(n)) e.idx.push(n);
      addPart(unitKey(gr, sem, subj, `${T}·${col}`), 0, T, { teacher, hours: n === undefined ? h : 1, idx: n });
    }
  }

  const made: CustomTime[] = [];
  for (const c of custom.values()) {
    const lines = [...c.cols]
      .sort(([a], [b]) => a.localeCompare(b, "ko", { numeric: true }))
      .map(([col, subs]) => `${col}: ${[...subs].map(([s, e]) => (e.idx.length ? `${s} ${hourLabel(c.time, e.idx.sort((a, b) => a - b))}` : `${s} ${e.hours}`)).join(", ")}`);
    made.push({ id: `apin-${c.grade}-${sem}-${c.time}`, grade: c.grade, sem, time: c.time, hours: c.hours, text: lines.join("\n") });
    for (const [col, subs] of c.cols) for (const [s, e] of subs) { const p = parts.get(unitKey(c.grade, sem, s, `${c.time}·${col}`)); if (p) p.hours = e.idx.length || e.hours; }
  }

  // 수업마다 교사 칸 글: 한 명이면 이름, 여럿이면 "김교사 A1·A2, 이교사 A3·A4"(번호가 다 있으면) 또는 "김교사 2, 이교사 1"
  const assign: Record<string, string> = {};
  for (const [key, { time, hours, list }] of parts) {
    const by = new Map<string, { hours: number; idx: number[]; all: boolean }>();
    for (const p of list) {
      const e = by.get(p.teacher) ?? { hours: 0, idx: [], all: true };
      e.hours += p.hours;
      if (p.idx === undefined) e.all = false;
      else e.idx.push(p.idx);
      by.set(p.teacher, e);
    }
    const ts = [...by];
    const labeled = !!time && ts.every(([, e]) => e.all);
    const text = (t: string, e: { hours: number; idx: number[] }) => (labeled ? `${t} ${hourLabel(time!, e.idx.sort((a, b) => a - b))}` : `${t} ${e.hours}`);
    assign[key] = ts.length === 1 && ts[0][1].hours === hours ? ts[0][0] : ts.map(([t, e]) => text(t, e)).join(", ");
  }
  return { assign, customTimes: made, guessed: [...guessed], unmatched };
}
