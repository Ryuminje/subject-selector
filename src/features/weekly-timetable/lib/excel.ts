// 교사 배정 엑셀 내려받기(시수배정표 모양)·올리기(압핀 시수표·시수배정표·옛 '담당' 양식).
// 옛 '담당' 양식 한 줄 = 수업 하나 — 학년·학기·과목·대상으로 수업을 찾습니다(열 순서는 상관없고 머리글 이름으로 찾음).

import * as XLSX from "xlsx-js-style";
import { saveWorkbook } from "../../../lib/saveWorkbook"; // 상대 경로: selfcheck(jiti)가 @/ 별칭을 못 읽음
import { parseSlots, type CustomTime, type Grade, type Placement, type Sem, type TeacherLimit, type Unit, type WeeklyFrame } from "../types";
import { hourLabel, teacherOrder, unitKey, unitShares } from "./units";
import { shortName } from "./export";

const thin = { style: "thin", color: { rgb: "A8A29E" } };

export const LIMIT_HEADER = ["교사", "불가시간", "하루최대"];

export const HOMEROOM_HEADER = ["반", "담임"];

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

// ── 시수배정표 양식 내려받기 ──
// 학교 교과별 시수배정표 모양(시트 = 교과 7장). 위쪽 과목표("3시간*2반(AD)=6")·비고는 수업 목록과 본조사 4단계로 채우고,
// 아래쪽 교사 표는 본조사 교사 수만큼 "국어1…" 블록(4줄)과 그 교과 '시수를 가져가는 사람' 블록. 시간 칸은 비움 —
// 채워서 그대로 올리면 importHoursTable이 읽는다. 공강·진로·교양은 사용자가 직접 적는다(사용자 결정, 빈 줄만 남김).

/** 본조사 4단계 「교과(군)별 시수 정리」에서 가져오는 것(window.getMainBackup) */
export interface MainHours {
  teacherCounts?: Record<string, number>;
  headTeacherReductions?: Record<string, number>;
  hoursDeductions?: { name: string; category: string; sem1: number; sem2: number }[];
}

export const HOURS_SHEETS = ["국어", "수학", "영어", "사회", "과학", "체육·예술", "생활·교양"] as const;
/** 교과(군) → 시수배정표 시트(학교 양식 7장) */
export const hoursSheetOf = (category: string) => {
  const c = category.replace(/\s/g, "");
  if (/국어/.test(c)) return "국어";
  if (/수학/.test(c)) return "수학";
  if (/영어/.test(c)) return "영어";
  if (/사회|역사|도덕/.test(c)) return "사회";
  if (/과학/.test(c)) return "과학";
  if (/체육|예술|음악|미술/.test(c)) return "체육·예술";
  return "생활·교양";
};

/** 나눈 과목 이름: 한 타임에 같은 과목이 여럿이면(현대사회와 윤리1·2) 끝 숫자를 뗀 이름으로 묶음 — 그 밖(공통국어1 등)은 그대로.
 *  올리기(importHoursTable)도 B1·B2 칸의 "현대사회와 윤리"를 이름 끝 숫자로 찾으므로 같은 규칙 */
const subjectKey = (us: Unit[]) => {
  const strip = (s: string) => s.replace(/\d+$/, "");
  const n: Record<string, number> = {};
  for (const u of us) if (u.time) n[`${u.grade}|${u.time}|${strip(u.subject)}`] = (n[`${u.grade}|${u.time}|${strip(u.subject)}`] ?? 0) + 1;
  const split = new Set(Object.entries(n).filter(([, k]) => k > 1).map(([key]) => key.replace(/^\d\|[^|]*\|/, "")));
  return (u: Unit) => (u.time && split.has(strip(u.subject)) ? strip(u.subject) : u.subject);
};

/** 그 타임에서 한 과목이 가장 많이 열린 칸 수(B1·B2로 나눌 수) */
const timeSecs = (us: Unit[], t: string) => {
  const key = subjectKey(us);
  const n: Record<string, number> = {};
  for (const u of us) if (u.time === t) n[key(u)] = (n[key(u)] ?? 0) + 1;
  return Math.max(1, ...Object.values(n));
};

/** 아래쪽 교사 표의 학년 칸 이름. 나눈 타임(B1·B2)이 없고 타임 수 ≤ 반 수면 한 칸에 "A(1)"(지정은 숫자, 선택은 타임으로 읽음), 아니면 반 칸 뒤에 타임 칸 */
export function hoursCols(us: Unit[], g: Grade, n: number): string[] {
  const mine = us.filter((u) => u.grade === g && u.time);
  const times = [...new Set(mine.map((u) => u.time!))].sort();
  const nums = Array.from({ length: n }, (_, i) => String(i + 1));
  if (times.every((t) => timeSecs(mine, t) === 1) && times.length <= n) return nums.map((c, i) => (times[i] ? `${times[i]}(${c})` : c));
  return [...nums, ...times.flatMap((t) => (timeSecs(mine, t) > 1 ? Array.from({ length: timeSecs(mine, t) }, (_, k) => `${t}${k + 1}`) : [t]))];
}

/** 여러 영역이 한 장에 있는 시트: 위쪽 과목표를 영역마다 나눔(학교 양식 순서). 사서·보건·진로는 빈 칸만(사용자가 직접 적음) */
export const HOURS_AREAS: Partial<Record<string, string[]>> = { "체육·예술": ["체육", "음악", "미술"], "생활·교양": ["정보", "한문", "일본어", "사서", "보건", "진로"] };
/** 영역: 교과(군) 이름에 든 것 먼저(체육·음악), 없으면 과목명(예술 → 미술 창작) */
const areaOf = (u: Unit, areas: string[]) => areas.find((w) => u.category.includes(w)) ?? areas.find((w) => u.subject.includes(w)) ?? (shortCat(u.category) || "기타");

/** 공강·진로·교양: 사용자가 직접 적음 */
const manualRow = (u: Unit) => u.kind === "공강" || !!gapKind(u.subject) || /교양/.test(u.category);
const shortCat = (c: string) => c.replace(/\(.*?\)/g, "").trim();
const num = (x: number) => String(Number(x.toFixed(2)));

/** 위쪽 과목표 한 학년: 과목·시간마다 "3시간*2반(AD)=6", 나눈 과목은 "3시간*5반(AB1B2CD)=15" */
function subjectLines(us: Unit[], n: number) {
  const key = subjectKey(us);
  const groups = new Map<string, { name: string; list: Unit[] }>();
  for (const u of us) {
    const k = `${key(u)}|${u.hours}`;
    if (!groups.has(k)) groups.set(k, { name: key(u), list: [] });
    groups.get(k)!.list.push(u);
  }
  return [...groups.values()].map(({ name, list }) => {
    const h = list[0].hours;
    const tu = list.filter((u) => u.time);
    const times = [...new Set(tu.map((u) => u.time!))].sort().flatMap((t) => {
      const k = tu.filter((u) => u.time === t).length;
      return k > 1 ? Array.from({ length: k }, (_, i) => `${t}${i + 1}`) : [t];
    });
    const cls = list.filter((u) => !u.time && u.cls).map((u) => u.cls!).sort((a, b) => a - b);
    const clsText = !tu.length && cls.length === n ? "" : cls.some((c) => c > 9) ? cls.join(",") : cls.join("");
    const paren = [clsText, times.join("")].filter(Boolean).join(",");
    return { subject: name, category: list[0].category, total: h * list.length, text: `${h}시간*${list.length}반${paren ? `(${paren})` : ""}=${h * list.length}` };
  });
}

export function hoursTemplateBook(units: Unit[], sem: Sem, year: number | string, classes: Record<Grade, number>, main?: MainHours): XLSX.WorkBook {
  const us = units.filter((u) => u.sem === sem);
  const enc = XLSX.utils.encode_col;
  // 아래쪽 표 열: 교사명 | 과목명 | (학년 칸… 소계)×3 | 총계 — 7장 모두 같음
  let c = 2;
  const gl = ([1, 2, 3] as Grade[]).map((g) => {
    const names = hoursCols(us, g, classes[g]);
    const start = c;
    c += names.length;
    return { g, names, start, sub: c++ };
  });
  const totalC = c;
  const E = Math.max(totalC, 30); // 오른쪽 끝 열: 위·아래 표가 같은 데서 끝남(요청사항 칸이 늘거나 줄어듦, 학교 양식은 AK)
  const W = E + 1;
  const tc = main?.teacherCounts ?? {};
  const head = main?.headTeacherReductions ?? {};
  const semH = (d: { sem1: number; sem2: number }) => (sem === 1 ? d.sem1 : d.sem2) || 0;
  const ded = (main?.hoursDeductions ?? []).filter((d) => semH(d) > 0);
  const spans: [number, number][] = [[2, 6], [7, 11], [12, 16]]; // 위쪽 표 1·2·3학년 칸(C:G, H:L, M:Q)

  const wb = XLSX.utils.book_new();
  for (const sheet of HOURS_SHEETS) {
    const mine = us.filter((u) => hoursSheetOf(u.category) === sheet);
    const auto = mine.filter((u) => !manualRow(u));
    const cats = [...new Set([
      ...auto.map((u) => u.category.trim()).filter(Boolean),
      ...Object.keys(tc).filter((k) => tc[k] > 0 && hoursSheetOf(k) === sheet && !/교양/.test(k)).map((k) => k.trim()),
      ...ded.filter((d) => hoursSheetOf(d.category) === sheet).map((d) => d.category.trim()),
    ])];
    const areaIdx = (c: string) => ((i) => (i < 0 ? 99 : i))((HOURS_AREAS[sheet] ?? []).findIndex((w) => c.includes(w)));
    cats.sort((a, b) => areaIdx(a) - areaIdx(b)); // 비고·교사 표도 체육 → 음악 → 미술 순
    const lines = gl.map(({ g }) => subjectLines(auto.filter((u) => u.grade === g), classes[g]));
    const aoa: (string | number)[][] = [];
    const row = (r: number) => (aoa[r] ??= Array<string | number>(W).fill(""));
    const merges: XLSX.Range[] = [];
    const merge = (r1: number, c1: number, r2: number, c2: number) => (r1 !== r2 || c1 !== c2) && merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });

    row(0)[0] = `${year}학년도 ${sem}학기 (${sheet})과 시수 배정표`;
    merge(0, 0, 0, W - 1);
    row(1);
    row(2)[19] = "교과대표:";
    merge(2, 19, 2, 28); // 옆 빈 칸이 글자를 막지 않게 합침
    row(2)[29] = "총무:";
    merge(2, 29, 2, E);
    row(3);
    const H = 4;
    row(H)[0] = "과목";
    merge(H, 0, H, 1);
    gl.forEach(({ g }, i) => {
      row(H)[spans[i][0]] = `${g}학년(${lines[i].reduce((a, x) => a + x.total, 0)})`;
      merge(H, spans[i][0], H, spans[i][1]);
    });
    row(H)[17] = "비고";
    merge(H, 17, H, 26);
    row(H)[27] = "교과 요청사항 (개인사정 기재×)";
    merge(H, 27, H, E);
    let r = H + 1;
    const gEdge = new Set([H, H + 1]); // 굵은 가로선이 지나는 줄(그 줄의 위쪽): 머리글 위·아래, 묶음 경계
    // 묶음: 체육·예술·생활·교양은 과목 영역(체육·음악·미술…)마다(학교 양식), 나머지는 학년마다. 아래 빈 줄은 공강·진로·교양을 직접 적을 자리
    const areas = HOURS_AREAS[sheet];
    const sections = areas
      ? [...new Set([...areas, ...auto.map((u) => areaOf(u, areas))])].map((a) => ({
          label: a, min: 4, extra: 2,
          items: gl.flatMap(({ g }, gi) => subjectLines(auto.filter((u) => u.grade === g && areaOf(u, areas) === a), classes[g]).map((x) => ({ gi, x }))),
        }))
      : lines.map((ls, gi) => ({ label: "", min: 6, extra: 3, items: ls.map((x) => ({ gi, x })) }));
    for (const s of sections) {
      gEdge.add(r);
      const rows = Math.max(s.min, s.items.length + s.extra);
      for (let k = 0; k < rows; k++, r++) {
        const it = s.items[k];
        row(r)[0] = it?.x.subject ?? (k || s.items.length ? "" : s.label); // 빈 영역(사서·보건·진로 등)은 첫 줄에 영역 이름만
        if (it) row(r)[spans[it.gi][0]] = it.x.text;
        merge(r, 0, r, 1);
        spans.forEach(([a, b]) => merge(r, a, r, b));
      }
    }
    const upEnd = r - 1;
    gEdge.add(r);
    // 비고: 교과마다 "109-8시간 / 수석교사 8시간 / 평균(6명): 16.83시간"(위쪽 칸 합 − 감축·가져가는 사람, 교사 수로 나눔)
    const note = cats.map((cat) => {
      const T = lines.flat().filter((x) => x.category.trim() === cat).reduce((a, x) => a + x.total, 0);
      const h = head[cat] ?? 0;
      const ds = ded.filter((d) => d.category.trim() === cat);
      const R = h + ds.reduce((a, d) => a + semH(d), 0);
      const n = tc[cat] ?? 0;
      return [
        `${cats.length > 1 ? `${shortCat(cat)}: ` : ""}${T}${R ? `-${R}` : ""}시간`,
        ...(h ? [`수석교사 ${h}시간`] : []),
        ...ds.map((d) => `${d.name.trim() || "시수 가져감"} ${semH(d)}시간`),
        n ? `평균(${n}명): ${num((T - R) / n)}시간` : "평균( 명):",
      ].join("\n");
    });
    row(H + 1)[17] = [...note, "※ 공강·진로·교양을 넣기 전 시간입니다."].join("\n\n");
    merge(H + 1, 17, upEnd, 26);
    merge(H + 1, 27, upEnd, E);

    // 아래쪽 교사 표
    const T0 = upEnd + 2;
    row(T0 - 1);
    row(T0)[0] = "교사명";
    row(T0)[1] = "과목명";
    merge(T0, 0, T0 + 1, 0);
    merge(T0, 1, T0 + 1, 1);
    for (const x of gl) {
      row(T0)[x.start] = `${x.g}학년`;
      merge(T0, x.start, T0, x.sub - 1);
      x.names.forEach((nm, i) => (row(T0 + 1)[x.start + i] = nm));
      row(T0)[x.sub] = "소계";
      merge(T0, x.sub, T0 + 1, x.sub);
    }
    row(T0)[totalC] = "총계";
    merge(T0, totalC, T0 + 1, totalC);
    const blocks = cats.flatMap((cat) => [
      ...Array.from({ length: tc[cat] ?? 0 }, (_, i) => `${shortCat(cat).split(/[·/]/)[0]}${i + 1}`),
      ...ded.filter((d) => d.category.trim() === cat).map((d) => d.name.trim() || `${shortCat(cat)} 가져감`),
    ]);
    if (!blocks.length) blocks.push(...Array.from({ length: 6 }, (_, i) => `${sheet.split("·")[0]}${i + 1}`)); // 본조사 자료 없음
    const B0 = T0 + 2;
    blocks.forEach((name, b) => {
      for (let k = 0; k < 4; k++) {
        const rr = B0 + b * 4 + k;
        row(rr)[0] = k ? "" : name;
        for (const x of gl) row(rr)[x.sub] = 0;
        if (!k) row(rr)[totalC] = 0;
      }
      merge(B0 + b * 4, totalC, B0 + b * 4 + 3, totalC);
    });
    const last = B0 + blocks.length * 4 - 1;

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!merges"] = merges;
    // 칸 너비: 아래 표 칸 이름("A(1)")이 한 줄에 들어가게
    const tokenW = new Map(gl.flatMap((x) => x.names.map((nm, i) => [x.start + i, Math.max(3.5, nm.length + 1.5)] as const)));
    ws["!cols"] = Array.from({ length: W }, (_, i) => ({ wch: i === 0 ? 12 : i === 1 ? 18 : i === totalC ? 6 : gl.some((x) => x.sub === i) ? 5 : tokenW.get(i) ?? 3.5 }));
    ws["!rows"] = Array.from({ length: last + 1 }, (_, i) => ({ hpt: i === 0 ? 30 : i === H || i === T0 || i === T0 + 1 ? 22 : 18 }));
    const cell = (rr: number, cc: number) => (ws[XLSX.utils.encode_cell({ r: rr, c: cc })] ??= { t: "s", v: "" });
    const font = { name: "맑은 고딕", sz: 10 };
    const center = { horizontal: "center", vertical: "center" };
    const headFill = { fgColor: { rgb: "FEF3C7" } };
    const sumFill = { fgColor: { rgb: "F5F5F4" } };
    const thick = { style: "medium", color: { rgb: "44403C" } };
    // 굵은 선: 세로는 "그 열의 왼쪽", 가로는 "그 줄의 위쪽"에 선이 있는 번호
    const upV = new Set([0, 2, 7, 12, 17, 27, E + 1]); // 과목 | 1학년 | 2학년 | 3학년 | 비고 | 요청사항
    const loV = new Set([0, ...gl.map((x) => x.start), totalC, totalC + 1]); // 교사·과목 | 학년마다 | 총계
    const loH = new Set([T0, T0 + 2, ...blocks.map((_, b) => B0 + b * 4), last + 1]); // 머리글, 교사마다
    const edge = (rr: number, cc: number, v: Set<number>, h: Set<number>) => ({
      top: h.has(rr) ? thick : thin, bottom: h.has(rr + 1) ? thick : thin,
      left: v.has(cc) ? thick : thin, right: v.has(cc + 1) ? thick : thin,
    });
    for (let rr = H; rr <= upEnd; rr++)
      for (let cc = 0; cc <= E; cc++)
        cell(rr, cc).s = {
          font: rr === H ? { ...font, bold: true } : font,
          border: edge(rr, cc, upV, gEdge),
          alignment: rr > H && cc >= 17 ? { vertical: "top", wrapText: true } : center, // 비고·요청사항만 줄바꿈
          ...(rr === H ? { fill: headFill } : {}),
        };
    for (let rr = T0; rr <= last; rr++)
      for (let cc = 0; cc <= totalC; cc++) {
        const head2 = rr < B0;
        const sum = cc === totalC || gl.some((x) => x.sub === cc);
        cell(rr, cc).s = {
          font: head2 || cc === totalC ? { ...font, bold: true } : font,
          border: edge(rr, cc, loV, loH),
          alignment: center,
          ...(head2 ? { fill: headFill } : sum ? { fill: sumFill } : {}),
        };
      }
    cell(0, 0).s = { font: { name: "맑은 고딕", bold: true, sz: 16 }, alignment: center };
    for (const cc of [19, 29]) cell(2, cc).s = { font: { name: "맑은 고딕", bold: true, sz: 11 }, alignment: { vertical: "center" } };
    // 소계·총계 수식(학교 양식과 같음). v=0은 엑셀이 다시 계산하기 전 값 — 올리기가 총계 숫자로 교사 블록을 알아봄
    blocks.forEach((_, b) => {
      const r0 = B0 + b * 4;
      for (let k = 0; k < 4; k++)
        for (const x of gl) Object.assign(cell(r0 + k, x.sub), { t: "n", v: 0, f: `SUM(${enc(x.start)}${r0 + k + 1}:${enc(x.sub - 1)}${r0 + k + 1})` });
      Object.assign(cell(r0, totalC), { t: "n", v: 0, f: `SUM(${gl.map((x) => `${enc(x.sub)}${r0 + 1}:${enc(x.sub)}${r0 + 4}`).join(",")})` });
    });
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  return wb;
}

export function exportHoursTemplate(units: Unit[], sem: Sem, year: number | string, classes: Record<Grade, number>, main: MainHours | undefined, fileName: string) {
  saveWorkbook(hoursTemplateBook(units, sem, year, classes, main), fileName);
}
