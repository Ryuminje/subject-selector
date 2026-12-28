// 교사 배정·교사 제한 엑셀 양식 내려받기/올리기. 양식의 '담당' 시트 한 줄 = 수업 하나.
// 올릴 때는 학년·학기·과목·대상으로 수업을 찾습니다(열 순서는 상관없고 머리글 이름으로 찾음).

import * as XLSX from "xlsx-js-style";
import { saveWorkbook } from "../../../lib/saveWorkbook"; // 상대 경로: selfcheck(jiti)가 @/ 별칭을 못 읽음
import { parseSlots, type CustomTime, type Grade, type Placement, type Sem, type TeacherLimit, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";
import { hourLabel, sortForAssign, teacherOrder, unitKey, unitShares } from "./units";
import { shortName } from "./export";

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
  saveWorkbook(wb, fileName);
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

// ── 압핀 시수표 내려받기 ──
// 올리기(importApin)가 읽는 모양 그대로: 1행 "학년(계열)"·학년 번호, 2행 교사 | 과목 | 타임(동시수업명)/반 | 반 번호… | 계, 맨 끝 "계" 줄.
// 반 수업은 묶음 칸이 비고, 타임 수업은 혼자 맡으면 "A", 나눠 맡으면 시간마다 "A1"·"A2" 한 줄씩(압핀 예시 파일과 같음).
// 같은 학년·타임에 나눠 맡은 수업이 하나라도 있으면 그 타임은 혼자 맡은 수업도 시간마다 한 줄씩(사용자 요청 2026-12-23).
// 공강은 묶음 "Z", 기준 반 칸에 타임 수업이 모자라면 맨 끝에 "A공강 | AA | A" 줄(같은 날 요청).

export interface ApinRows {
  aoa: (string | number)[][];
  noTeacher: string[]; // 교사가 비었거나 교사 칸을 읽지 못해 빠진 수업
  numbered: string[]; // 번호 없이 시간으로 나눈 것에 번호를 붙인 수업
}

/**
 * abbr를 주면 과목 칸에 ⑦ 두 줄 시간표 줄임말(타임 글자 없이). 줄은 원래 과목명으로 나눠 줄임말이 같아도 안 합침.
 * placed(⑦ 배치 결과)를 주면 나눠 맡은 수업의 시간 번호를 놓인 칸에 맞춤: 번호 = 그 칸이 times[학년|타임]의 몇 번째인가
 * (계산기·검사기의 시간 번호와 같은 뜻). 안 주면 앞에서부터 빈 번호 — 압핀에 ⑦ 시간표를 함께 넣으면 반마다 어긋날 수 있음(2026-12-28)
 */
export function apinRows(units: Unit[], assign: Record<string, string>, sem: Sem, classes: Record<Grade, number>, abbr?: Record<string, string>, placed?: Pick<Placement, "slots" | "times">): ApinRows {
  const us = units.filter((u) => u.sem === sem);
  const nCols = { ...classes };
  const shown = new Map(us.map((u) => [u.subject, abbr ? shortName({ ...u, time: "" }, abbr) : u.subject]));
  const rows = new Map<string, { teacher: string; subject: string; label: string; cells: Map<string, number>; order: number }>();
  const add = (teacher: string, subject: string, label: string, g: Grade, k: number, h: number, order: number) => {
    const key = `${teacher}|${subject}|${label}`;
    const r = rows.get(key) ?? { teacher, subject, label, cells: new Map<string, number>(), order };
    rows.set(key, r);
    r.cells.set(`${g}-${k}`, (r.cells.get(`${g}-${k}`) ?? 0) + h);
    nCols[g] = Math.max(nCols[g], k);
  };
  const noTeacher: string[] = [];
  const numbered: string[] = [];
  const pseudo: Unit[] = []; // 교사 정렬용(교사마다 나눈 수업)
  const teacherOfKey = new Map<string, string>();
  const used = new Map<string, Set<number>>(); // 교사|학년|타임 → 이미 쓴 시간 번호(같은 시간 겹침 피하기)
  const sharesOf = us.map((u) => unitShares(u, assign[u.key]?.trim() ?? ""));
  // 번호 줄로 쓰는 수업(나눠 맡음·시간 번호 정함)이 하나라도 있는 학년|타임 → 그 타임은 혼자 맡은 수업도 번호 줄로
  const splitTimes = new Set(
    us.flatMap((u, i) => {
      const { shares, error } = sharesOf[i];
      return u.time && !error && shares.length && (shares.length > 1 || shares[0].idx || u.hourIdx) ? [`${u.grade}|${u.time}`] : [];
    }),
  );
  // 학년|타임|반 → 그 칸에 들어간 시간·번호(빈 칸 채우기용). 교사가 없는 수업도 칸은 차 있음
  const occ = new Map<string, { hours: number; idx: Set<number> }>();
  const occOf = (g: Grade, T: string, k: number) => {
    const key = `${g}|${T}|${k}`;
    const o = occ.get(key) ?? { hours: 0, idx: new Set<number>() };
    occ.set(key, o);
    return o;
  };
  const timeHours = new Map<string, number>(); // 학년|타임 → 타임 시간(그 타임 수업 중 가장 긴 것)
  for (const u of us) {
    const k = Number((u.col ?? "").split("-")[1]);
    if (!u.time || !(k >= 1)) continue;
    occOf(u.grade, u.time, k).hours += u.hours;
    const tk = `${u.grade}|${u.time}`;
    timeHours.set(tk, Math.max(timeHours.get(tk) ?? 0, u.timeHours ?? u.hours));
  }
  us.forEach((u, order) => {
    const name = `${u.grade}학년 ${u.subject} ${u.target}`;
    const { shares, error } = sharesOf[order];
    if (error || !shares.length) return void noTeacher.push(name);
    for (const s of shares) {
      const k = `${u.key}#${s.teacher}`;
      pseudo.push({ ...u, key: k, hours: s.hours });
      teacherOfKey.set(k, s.teacher);
    }
    const k = Number((u.col ?? "").split("-")[1] ?? u.cls);
    if (!u.time) {
      // 공강은 Z타임(사용자 요청 2026-12-23)
      if (u.cls) for (const s of shares) add(s.teacher, u.subject, u.kind === "공강" ? "Z" : "", u.grade, u.cls, s.hours, order);
      else noTeacher.push(name);
      return;
    }
    if (!(k >= 1)) return void noTeacher.push(name);
    const T = u.time;
    const one = shares.length === 1 && !shares[0].idx;
    if (one && !u.hourIdx && !splitTimes.has(`${u.grade}|${T}`)) return void add(shares[0].teacher, u.subject, T, u.grade, k, shares[0].hours, order);
    const allowed = u.hourIdx ?? Array.from({ length: u.timeHours ?? u.hours }, (_, i) => i);
    // 배치 결과가 있으면 놓인 칸의 번호(교사가 한 명이면 나누지 않은 키 — splitUnits와 같음)
    const ts = placed?.times[`${u.grade}|${T}`] ?? [];
    const at = shares.map((s) => {
      const i = (placed?.slots[shares.length > 1 ? `${u.key}#${s.teacher}` : u.key] ?? []).map((x) => ts.indexOf(x)).filter((i) => i >= 0);
      return i.length === s.hours ? i : undefined;
    });
    const taken = new Set(shares.flatMap((s, j) => at[j] ?? s.idx ?? []));
    for (const [j, s] of shares.entries()) {
      let idx = at[j] ?? s.idx ?? (one ? u.hourIdx : undefined);
      if (!idx) {
        // ponytail: 앞에서부터 빈 번호를 붙임(그 교사가 같은 타임에 이미 쓴 번호는 피함). 실제 시간은 압핀이 정함
        const mine = used.get(`${s.teacher}|${u.grade}|${T}`) ?? new Set<number>();
        const free = allowed.filter((i) => !taken.has(i));
        idx = [...free.filter((i) => !mine.has(i)), ...free.filter((i) => mine.has(i))].slice(0, s.hours);
        idx.forEach((i) => taken.add(i));
        // 혼자 타임 시간을 다 맡으면 번호가 정해진 것이라 경고 안 함
        if (!(one && s.hours >= allowed.length) && !numbered.includes(name)) numbered.push(name);
      }
      const mk = `${s.teacher}|${u.grade}|${T}`;
      used.set(mk, new Set([...(used.get(mk) ?? []), ...idx]));
      for (const i of idx) add(s.teacher, u.subject, `${T}${i + 1}`, u.grade, k, 1, order);
      idx.forEach((i) => occOf(u.grade, T, k).idx.add(i));
    }
  });

  // 기준 반 칸에 그 타임 수업이 모자라면 "A공강 | AA | A"(번호 줄 타임이면 빈 번호마다 A1…) 줄로 채움 — 압핀 예시의 "B공강 BBB B"(사용자 요청 2026-12-23)
  let gapOrder = us.length;
  const gapKeys = new Set<string>();
  for (const [tk, th] of [...timeHours].sort(([a], [b]) => a.localeCompare(b))) {
    const [gs, T] = tk.split("|");
    const g = Number(gs) as Grade;
    for (let k = 1; k <= (classes[g] ?? 0); k++) {
      const o = occOf(g, T, k);
      const missing = th - o.hours;
      if (missing <= 0) continue;
      const teacher = `${T}공강`;
      gapKeys.add(teacher);
      if (!splitTimes.has(tk)) add(teacher, T + T, T, g, k, missing, gapOrder++);
      else for (const i of Array.from({ length: th }, (_, i) => i).filter((i) => !o.idx.has(i)).slice(0, missing)) add(teacher, T + T, `${T}${i + 1}`, g, k, 1, gapOrder++);
    }
  }

  const grades = ([1, 2, 3] as Grade[]).filter((g) => nCols[g] > 0);
  const cols = grades.flatMap((g) => Array.from({ length: nCols[g] }, (_, i) => `${g}-${i + 1}`));
  const gradeRow: (string | number)[] = ["시수표", "", "학년(계열)", ...cols.map((c) => (c.endsWith("-1") ? Number(c[0]) : "")), ""];
  const head: (string | number)[] = ["교사", "과목", "타임(동시수업명)/반", ...cols.map((c) => Number(c.split("-")[1])), "계"];
  const byOrder = teacherOrder(pseudo, (u) => teacherOfKey.get(u.key) ?? "");
  const rank = (r: { subject: string }) => (r.subject === "공강" ? 0 : r.subject === "진로" ? 1 : 2);
  const body = [...rows.values()]
    .sort((a, b) =>
      Number(gapKeys.has(a.teacher)) - Number(gapKeys.has(b.teacher)) || // 빈 칸 줄은 맨 끝(예시 파일처럼)
      (gapKeys.has(a.teacher) ? 0 : byOrder(a.teacher, b.teacher) || rank(a) - rank(b) || a.order - b.order) || // 빈 칸 줄은 묶음(A1·A2…·B) 순
      a.label.localeCompare(b.label, "ko", { numeric: true }))
    .map((r) => {
      const hs = cols.map((c) => r.cells.get(c) ?? 0);
      return [r.teacher, shown.get(r.subject) ?? r.subject, r.label, ...hs.map((h) => h || ""), hs.reduce((a, b) => a + b, 0)];
    });
  const sums = cols.map((_, i) => body.reduce((a, r) => a + (Number(r[3 + i]) || 0), 0));
  const total: (string | number)[] = ["계", "", "", ...sums, sums.reduce((a, b) => a + b, 0)];
  return { aoa: [gradeRow, head, ...body, total], noTeacher, numbered };
}

export function exportApin(rows: ApinRows, fileName: string) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows.aoa), "교사별 시수표");
  saveWorkbook(wb, fileName);
}

// ── 교과별 시수배정표(수기) 올리기 ──
// 시트 = 교과. 머리글 두 줄: "과목명 | 1학년 … 소계 | 2학년 … | 3학년 … | 총계" / 칸 이름(1~8반, A~D타임, 3학년 "A(1)"·"1(G)"·숫자).
// 교사 블록: 총계 칸에 숫자가 있는 줄에서 시작. A열 = 교사 코드(국어1)·이름("미술 (이름)"이면 괄호 안). 과목 칸이 "과목(이름)"이면 그 사람 수업(강사).
// 3학년 "A(1)" 칸: 3-1반에 같은 이름 반 수업(지정 과목·공강·진로)이 있으면 그 반, 없으면 A타임. 3학년 숫자 칸: 그 반 반 수업이 없으면 G타임 그 반 칸.
// "B1"·"B2" 칸: B타임 안의 첫째·둘째 칸(같은 과목이 그 타임에 여럿일 때 이름 끝 숫자, 없으면 칸 순서).
// 공강·진로는 반마다 교사 한 명이어야 하므로, 한 반에 둘 이상이 적혔거나 반을 알 수 없으면 넣지 않고 gaps 로 돌려준다.

/** 괄호 안에 이름 대신 적히는 직책("이름(강사)") */
const ROLE = /^(시간)?강사$|^(기간제|순회|겸임)(교사)?$/;

/** 반마다 교사 한 명이어야 하는 수업(공강·진로)의 이름. 아니면 "" */
export const gapKind = (subject: string): "" | "공강" | "진로" => {
  const s = subject.replace(/\s/g, "");
  return /^공강(시간)?$/.test(s) ? "공강" : /^진로(활동)?$/.test(s) ? "진로" : "";
};

export interface GapClaim { teacher: string; hours: number; where: string } // where = "사회 33행"
export interface GapReport {
  grade: Grade;
  kind: "공강" | "진로";
  conflicts: { key: string; target: string; claims: GapClaim[] }[]; // 한 반에 둘 이상 적힘 → 넣지 않음
  holes: { key: string; target: string }[]; // 아무도 적히지 않은 반
  unknown: GapClaim[]; // 반을 알 수 없음(학년 칸·소계 칸에만 적힘)
  claimed: Record<string, number>; // 이 학년·이 수업을 적은 교사마다 적은 시간 합(고르기 후보)
}
export interface HoursResult {
  assign: Record<string, string>;
  roles: Record<string, string>; // 교사 → 직책("이름(강사)"의 강사)
  guessed: string[];
  unmatched: string[];
  checks: string[]; // 총계와 칸 합이 다름, 읽지 못한 칸, 시간 합이 수업과 다름 등
  gaps: GapReport[];
}

/** 시수배정표가 아니면 null. units = 나누기 전 수업 목록(공강 수업 포함) */
export function importHoursTable(buf: ArrayBuffer, units: Unit[], sem: Sem): HoursResult | null {
  const wb = XLSX.read(buf, { type: "array" });
  const s = (v: unknown) => String(v ?? "").trim();
  const isHead = (r: unknown[]) => s(r[2]) === "1학년" && s(r[1]).replace(/\s/g, "") === "과목명";
  if (!wb.SheetNames.some((n) => rowsOf(wb.Sheets[n]).some(isHead))) return null;

  const us = units.filter((u) => u.sem === sem);
  const checks: string[] = [];
  const unmatched: string[] = [];
  const guessed = new Set<string>();
  const parts = new Map<string, { teacher: string; hours: number }[]>();
  const gapClaims = new Map<string, GapClaim[]>(); // 공강·진로 수업 key → 적은 사람들
  const gapUnknown = new Map<string, GapClaim[]>(); // `${grade}|${kind}`
  const claimed = new Map<string, Record<string, number>>();
  // "미술 (이름)"이면 괄호 안, "이름(강사)"처럼 괄호 안이 직책이면 괄호 밖
  const roles: Record<string, string> = {};
  const pname = (v: string) => {
    const m = /^(.*?)\s*\(([가-힣]{1,5})\)/.exec(v);
    return (m ? (ROLE.test(m[2]) ? m[1] : m[2]) : v).trim();
  };
  const roleOf = (v: string) => /\(([가-힣]{1,5})\)/.exec(v)?.[1].match(ROLE)?.[0] ?? "";
  const claim = (g: Grade, kind: string, teacher: string, hours: number) => {
    const c = claimed.get(`${g}|${kind}`) ?? {};
    c[teacher] = (c[teacher] ?? 0) + hours;
    claimed.set(`${g}|${kind}`, c);
  };
  const unknownGap = (g: Grade, kind: string, c: GapClaim) => gapUnknown.set(`${g}|${kind}`, [...(gapUnknown.get(`${g}|${kind}`) ?? []), c]);

  type Cell = { who: string; subject: string; g: Grade; token: string; pos: number; hours: number; where: string; sub?: boolean };
  type Block = { codeName: string; name: string; role: string; total: number; sum: number; where: string; cells: Cell[] };
  const blocks: Block[] = [];

  // 1) 읽기: 블록마다 칸을 모은다(이름 줄이 코드 줄 아래에 오므로 교사 이름은 블록이 끝난 뒤 정함)
  for (const sheet of wb.SheetNames) {
    const rows = rowsOf(wb.Sheets[sheet]);
    let cols: { c: number; g: Grade; token: string; pos: number }[] = [];
    let subCols: { c: number; g: Grade }[] = [];
    let totalCol = -1;
    let block: Block | null = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (isHead(r)) {
        const H2 = rows[i + 1] ?? [];
        cols = [];
        subCols = [];
        totalCol = -1;
        let g = 0;
        for (let c = 2; c < r.length; c++) {
          const m = /^(\d)학년$/.exec(s(r[c]));
          if (m) g = Number(m[1]);
          if (s(r[c]) === "총계") { totalCol = c; break; }
          if (!(g >= 1 && g <= 3)) continue;
          if (s(r[c]) === "소계") subCols.push({ c, g: g as Grade });
          else if (s(H2[c])) cols.push({ c, g: g as Grade, token: s(H2[c]).replace(/\s/g, ""), pos: cols.filter((x) => x.g === g).length + 1 });
        }
        block = null;
        i++;
        continue;
      }
      if (totalCol < 0) continue;
      const tot = s(r[totalCol]);
      if (/^\d+/.test(tot)) {
        if (!/^\d+$/.test(tot)) checks.push(`${sheet} ${i + 1}행: 총계 칸에 "${tot.replace(/\s+/g, " ")}" — 앞 숫자만 읽음`);
        block = { codeName: "", name: "", role: "", total: parseInt(tot, 10), sum: 0, where: `${sheet} ${i + 1}행`, cells: [] };
        blocks.push(block);
      }
      if (!block) continue;
      const a = s(r[0]);
      if (a && /\d$/.test(a)) block.codeName ||= a;
      else if (a && !block.name) [block.name, block.role] = [pname(a), roleOf(a)];
      let subject = s(r[1]);
      let who = "";
      const mw = /^(.*?)\s*\(([가-힣]{2,5})\)$/.exec(subject);
      if (mw) [subject, who] = [mw[1], ROLE.test(mw[2]) ? "" : mw[2]];
      subject = subject.replace(/\s*\(\d\)$/, "").trim();
      if (!subject) continue;
      const where = `${sheet} ${i + 1}행`;
      const grades = new Set<Grade>();
      for (const col of cols) {
        const v = s(r[col.c]);
        if (!v) continue;
        const m1 = /^(\d+)\s*\((\d)-(\d+)\)$/.exec(v); // "1(3-9)": 그 반에 1시간
        if (!/^\d+$/.test(v) && !m1) { checks.push(`${where}: 숫자가 아닌 칸 "${v}" — 건너뜀`); continue; }
        const cell: Cell = m1
          ? { who, subject, g: Number(m1[2]) as Grade, token: m1[3], pos: 0, hours: Number(m1[1]), where }
          : { who, subject, g: col.g, token: col.token, pos: col.pos, hours: Number(v), where };
        if (!(cell.hours > 0)) continue;
        block.sum += cell.hours;
        grades.add(cell.g);
        block.cells.push(cell);
      }
      // 공강·진로가 소계 칸에만 적힘 → 반 모름
      if (gapKind(subject))
        for (const sc of subCols) {
          const v = Number(s(r[sc.c]));
          if (v > 0 && !grades.has(sc.g)) {
            block.sum += v;
            block.cells.push({ who, subject, g: sc.g, token: "소계", pos: 0, hours: v, where, sub: true });
          }
        }
    }
  }

  // 2) 칸 → 수업
  const rowCols = new Map<string, number>(); // `${줄}|${학년}` → 그 줄에 적힌 그 학년 칸 수
  for (const b of blocks) for (const c of b.cells) if (!c.sub) rowCols.set(`${c.where}|${c.g}`, (rowCols.get(`${c.where}|${c.g}`) ?? 0) + 1);
  const place = (teacher: string, c: Cell) => {
    const { subject, g, token, hours, where } = c;
    const gk = gapKind(subject);
    let cls: number | undefined;
    let time: string | undefined;
    let sec: number | undefined; // B1·B2: B타임 안의 몇째 칸
    let m: RegExpExecArray | null;
    if (c.sub) cls = undefined;
    else if (/^\d+$/.test(token)) cls = Number(token);
    else if ((m = /^(\d+)\(([A-Z])\)$/.exec(token))) [cls, time] = [Number(m[1]), m[2]]; // 1(G)
    else if ((m = /^([A-Z])(?:\((\d+)\))?$/.exec(token))) [time, cls] = [m[1], m[2] ? Number(m[2]) : g === 3 ? c.pos : undefined];
    else if ((m = /^([A-Z])(\d)$/.exec(token))) [time, sec] = [m[1], Number(m[2])];
    else { checks.push(`${where}: 칸 이름 "${token}"을 읽지 못함`); return; }

    if (gk) {
      claim(g, gk, teacher, hours);
      if (cls === undefined) { unknownGap(g, gk, { teacher, hours, where: `${where} (${g}학년 ${token} 칸)` }); return; }
      const u = gk === "공강"
        ? us.find((x) => x.kind === "공강" && x.grade === g && x.cls === cls)
        : us.find((x) => x.grade === g && x.cls === cls && !x.time && gapKind(x.subject) === "진로");
      if (!u) { unmatched.push(`${g}-${cls} ${subject} (${teacher}) — ${gk === "공강" ? "① 고정 칸에 공강 칸이 없음" : "그 반에 진로 수업이 없음"}`); return; }
      gapClaims.set(u.key, [...(gapClaims.get(u.key) ?? []), { teacher, hours, where }]);
      return;
    }
    // 반 수업. 3학년 숫자 칸은 그 반 반 수업이 없으면 G타임 그 반 칸
    if (cls !== undefined && (!time || /^\d+$/.test(token))) {
      const { u, guessed: gu } = pickByName(subject, us.filter((x) => x.grade === g && x.cls === cls && !x.time && x.kind !== "공강"));
      if (u) {
        if (gu) guessed.add(`${g}학년 ${subject} → ${u.subject}`);
        parts.set(u.key, [...(parts.get(u.key) ?? []), { teacher, hours }]);
        return;
      }
      if (g !== 3) { unmatched.push(`${g}-${cls} ${subject} (${teacher})`); return; }
      time = "G";
    } else if (cls !== undefined && /\(\d+\)$/.test(token) && (rowCols.get(`${where}|${g}`) ?? 0) >= 2 && !us.some((x) => x.grade === g && x.time === time && nameKey(x.subject) === nameKey(subject))) {
      // 3학년 "A(1)": 같은 줄에 그 학년 칸이 둘 이상 적혔고(반마다 도는 과목), A타임에 같은 이름 수업이 없고, 3-1반에 같은 이름 반 수업(지정 과목 등)이 있으면 그 반.
      // 이름이 똑같을 때만(짐작 안 함). 2026 2학기 "G(7) 논술"(한 칸만 적힘)은 G타임 선택 논술이지 3-7 지정 논술이 아니어서 이렇게 가름
      const u = us.find((x) => x.grade === g && x.cls === cls && !x.time && x.kind !== "공강" && nameKey(x.subject) === nameKey(subject));
      if (u) {
        parts.set(u.key, [...(parts.get(u.key) ?? []), { teacher, hours }]);
        return;
      }
    }
    // 타임 수업: 칸(반)이 적힌 경우(1(G), 3학년 숫자) 그 칸만, 아니면 그 타임의 같은 과목
    const inTime = us.filter((x) => x.grade === g && x.time === time);
    if (!inTime.length) { unmatched.push(`${g}학년 ${time}타임 ${subject} (${teacher}) — ${time}타임 수업이 없음${time === "G" ? "(② 직접 만든 타임 확인)" : ""}`); return; }
    const pinned = /^\d/.test(token) && cls !== undefined;
    const pool = pinned ? inTime.filter((x) => x.col === `${g}-${cls}`) : inTime;
    if (sec) {
      // B1·B2: 같은 과목이 그 타임에 하나면 그것, 여럿이면 이름 끝 숫자(현대사회와 윤리1·2), 없으면 칸 순서로 몇째
      const n = nameKey(subject);
      const same = pool.filter((x) => nameKey(x.subject) === n || nameKey(x.subject).replace(/\d+$/, "") === n);
      const byCol = [...same].sort((a, b) => Number(a.col?.split("-")[1]) - Number(b.col?.split("-")[1]));
      const u = same.length === 1 ? same[0] : same.find((x) => nameKey(x.subject) === n + sec) ?? byCol[sec - 1];
      if (u) {
        parts.set(u.key, [...(parts.get(u.key) ?? []), { teacher, hours }]);
        return;
      }
    }
    const { u, guessed: gu } = pickByName(subject, pool);
    if (!u) {
      const many = pool.filter((x) => nameKey(x.subject) === nameKey(subject));
      unmatched.push(many.length > 1
        ? `${g}학년 ${time}타임 ${subject} ${hours}시간 (${teacher}) — 같은 과목 칸이 ${many.length}개(${many.map((x) => x.col).join("·")})라 어느 칸인지 모름, ③에서 직접 적으세요`
        : `${g}학년 ${time}타임${pinned ? ` ${g}-${cls}칸` : ""} ${subject} (${teacher})`);
      return;
    }
    if (gu) guessed.add(`${g}학년 ${time}타임 ${subject} → ${u.subject}`);
    parts.set(u.key, [...(parts.get(u.key) ?? []), { teacher, hours }]);
  };
  for (const b of blocks) {
    const name = b.name || b.codeName || b.where;
    if (b.role && b.name) roles[b.name] = b.role;
    if (b.sum !== b.total) checks.push(`${b.where} ${name}: 칸에 적힌 시간 ${b.sum} ≠ 총계 ${b.total}`);
    for (const c of b.cells) place(c.who || name, c);
  }

  // 3) 교사 칸 글: 한 명이면 이름, 여럿이면 "김교사 2, 이교사 1"
  const assign: Record<string, string> = {};
  const byKey = new Map(us.map((u) => [u.key, u]));
  for (const [key, list] of parts) {
    const u = byKey.get(key)!;
    const by = new Map<string, number>();
    for (const p of list) by.set(p.teacher, (by.get(p.teacher) ?? 0) + p.hours);
    const sum = [...by.values()].reduce((a, b) => a + b, 0);
    if (sum !== u.hours) checks.push(`${u.target} ${u.subject}: 배정표 ${sum}시간 ≠ 수업 ${u.hours}시간`);
    assign[key] = by.size === 1 && sum === u.hours ? [...by.keys()][0] : [...by].map(([t, h]) => `${t} ${h}`).join(", ");
  }

  // 4) 공강·진로: 반마다 한 명. 둘 이상이거나 비면 넣지 않고 알림
  const gaps: GapReport[] = [];
  for (const g of [1, 2, 3] as Grade[])
    for (const kind of ["공강", "진로"] as const) {
      const gu = us.filter((x) => x.grade === g && (kind === "공강" ? x.kind === "공강" : !!x.cls && !x.time && gapKind(x.subject) === "진로"));
      const conflicts: GapReport["conflicts"] = [];
      const holes: GapReport["holes"] = [];
      for (const u of gu) {
        const cl = gapClaims.get(u.key) ?? [];
        const names = new Set(cl.map((c) => c.teacher));
        if (names.size === 1) {
          assign[u.key] = cl[0].teacher;
          const h = cl.reduce((a, c) => a + c.hours, 0);
          if (h !== u.hours) checks.push(`${u.target} ${u.subject}: 배정표 ${h}시간 ≠ 수업 ${u.hours}시간`);
        } else if (names.size > 1) conflicts.push({ key: u.key, target: u.target, claims: cl });
        else holes.push({ key: u.key, target: u.target });
      }
      const unknown = gapUnknown.get(`${g}|${kind}`) ?? [];
      if (conflicts.length || unknown.length || (holes.length && claimed.has(`${g}|${kind}`)))
        gaps.push({ grade: g, kind, conflicts, holes, unknown, claimed: claimed.get(`${g}|${kind}`) ?? {} });
    }
  return { assign, roles, guessed: [...guessed], unmatched, checks, gaps };
}
