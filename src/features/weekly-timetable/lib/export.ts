// 배치 결과 내보내기 — 반별·교사별·교실별 시간표 엑셀, 교체 도우미용 '시트1' 엑셀.
// 시트1 칸 형식은 schedule-helper의 parseScheduleWorkbook·parseClassInfo가 읽는 형식에 맞춘다:
//   반 수업 "1학년 국어(1-3)", 선택(이동수업) "3학년 물리학A(3-5)"(괄호 앞 대문자 한 글자 = 블록).

import * as XLSX from "xlsx-js-style";
import { fixedOf, frameSlots, specLabel, specOf, type Grade, type Placement, type Sem, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";
import { teacherOrder } from "./units";

type St = Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "assign"> & Partial<Pick<WeeklyYearState, "abbr" | "homeroom" | "limitGroups" | "roles" | "noteChoice">>;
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
  // 두 줄 시간표(교사마다 과목 줄·반 줄)
  twoRow: Tables; // 교사 → 칸 → {top: 줄임말, bottom: 반·칸}
  teachers: string[]; // 교과(군) 순(편성표에 처음 나온 순) → 이름 순
  apinRow: Tables; // 압핀용 전체교사시간표: 교사(빈 칸 채우기 "A공강" 포함) → 칸 → {top: 압핀 글자, bottom: 반·칸}
  apinTeachers: string[]; // teachers 순, 빈 칸 채우기 교사는 맨 끝(타임 순)
  common: Map<string, string>; // 모든 반이 같은 창체인 칸 → 모든 교사 줄에 적을 이름(목5 창체, 목7 공강 등)
  homeroomOf: Record<string, string>; // 교사 → 담임 반
  noteOf: Record<string, string>; // 교사 → 비고(직책 + 교사 묶음의 비고 말, 여럿이면 "부장·학년부")
  noteConflicts: { teacher: string; role: string; group: string; chosen: boolean }[]; // 직책과 묶음 비고가 다른 교사(noteChoice로 고름, 안 고르면 둘 다)
  names: { name: string; sel: boolean; def: string }[]; // 줄임말 입력 목록(과목·공통 창체 이름)과 기본값
  // 전체 학반 시간표: 줄 = 기준 반 + 선택 수업 칸(9·10반, 특별실), 칸 = {top: 줄임말, bottom: 교사 줄인 이름}
  classRows: Record<Grade, Tables>;
  homeroom: Record<string, string>; // 반 → 담임
}

/**
 * 두 줄 시간표 칸 이름: 적어 둔 줄임말 → 없으면 선택은 띄어쓰기 뺀 앞 3글자(끝의 분반 번호는 남김: 심리학2),
 * 나머지는 과목명. 선택은 앞에 타임 글자(A매체의)
 */
export function shortName(u: Pick<Unit, "kind" | "subject" | "time">, abbr: Record<string, string> = {}): string {
  const sel = u.kind === "선택";
  const [, base, no] = /^(.*?)(\d*)$/.exec(u.subject.replace(/\s/g, ""))!;
  const name = abbr[u.subject]?.trim() || (sel ? base.slice(0, 3) + no : u.subject);
  return sel ? `${u.time ?? ""}${name}` : name;
}

/**
 * 두 줄 시간표 칸 글: 한 줄 폭 = 한글 2자 + 영문 1자(바탕체는 영문·숫자가 한글 반 폭) — 띄어쓰기 빼고
 * 한 줄에 들어가면 그대로, 아니면 앞에서부터 채워 두 줄(G심리/학2, 독서/와작), 넘치는 뒤는 버림
 * ponytail: 폭 2.5는 열 너비 3.6·8pt 계산값, 실제 엑셀에서 안 맞으면 LINE만 고침
 */
const LINE = 2.5;
const fill = (cs: string[]) => {
  let w = 0, n = 0;
  while (n < cs.length && w + (cs[n] < "\u0080" ? 0.5 : 1) <= LINE) w += cs[n++] < "\u0080" ? 0.5 : 1;
  return n;
};
export const cellText = (s: string) => {
  const cs = [...s.replace(/\s/g, "")];
  const n1 = fill(cs);
  if (n1 === cs.length) return cs.join("");
  const rest = cs.slice(n1);
  return `${cs.slice(0, n1).join("")}\n${rest.slice(0, fill(rest)).join("")}`;
};
/** 줄임말 목록: 칸에 적힐 이름(선택은 타임 글자 포함)이 두 줄을 넘어 잘리는가 */
export const tooLong = (x: { sel: boolean; def: string }, abbr?: string) => {
  const s = ((x.sel ? "A" : "") + (abbr?.trim() || x.def)).replace(/\s/g, "");
  return cellText(s).replace("\n", "") !== s;
};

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

  // 두 줄 시간표: 과목 줄 = 줄임말, 반 줄 = 반(선택은 칸 "2-2")
  const abbr = st.abbr ?? {};
  const twoRow: Tables = {};
  const names = new Map<string, { name: string; sel: boolean; def: string }>();
  for (const u of units) {
    const n = names.get(u.subject) ?? { name: u.subject, sel: false, def: u.subject };
    if (u.kind === "선택") names.set(u.subject, { ...n, sel: true, def: shortName({ ...u, time: "" }) });
    else names.set(u.subject, n);
    const t = teacherOf(u);
    if (!t) continue;
    for (const s of res.slots[u.key] ?? []) add(twoRow, t, s, { top: shortName(u, abbr), bottom: u.kind === "선택" ? (u.col ?? u.target) : u.target });
  }
  const teachers = Object.keys(twoRow).sort(teacherOrder(units, teacherOf));

  // 압핀용 전체교사시간표(2026-12-28 학교 양식에서 짐작한 규칙 — 실제 과목명 97개 중 95개가 맞고 나머지 2개는 빈 칸 줄):
  // 선택·공강은 타임 글자(공강은 Z) + 띄어쓰기 뺀 앞 3글자, 나머지는 띄어쓰기 포함 앞 4글자에서 띄어쓰기 뺌.
  // 기준 반의 타임 칸 중 수업이 없는 시간은 "A공강" 교사 줄에 "AAA"(압핀 시수표의 빈 칸 줄 "A공강 | AA | A"와 같은 것)
  const apinName = (u: Unit) =>
    u.kind === "선택" || u.kind === "공강"
      ? `${u.kind === "공강" ? "Z" : (u.time ?? "")}${[...u.subject.replace(/\s/g, "")].slice(0, 3).join("")}`
      : [...u.subject].slice(0, 4).join("").replace(/\s/g, "");
  const apinRow: Tables = {};
  for (const u of units) {
    const t = teacherOf(u);
    if (t) for (const s of res.slots[u.key] ?? []) add(apinRow, t, s, { top: apinName(u), bottom: u.kind === "선택" ? (u.col ?? u.target) : u.target });
  }
  const gapTeachers = new Set<string>();
  for (const [key, ss] of Object.entries(res.times)) {
    const [g, T] = key.split("|");
    const grade = Number(g) as Grade;
    for (let k = 1; k <= (classes[grade] ?? 0); k++) {
      const col = `${grade}-${k}`;
      const used = new Set(units.filter((u) => u.grade === grade && u.time === T && u.col === col).flatMap((u) => res.slots[u.key] ?? [])); // 교사 없는 수업도 칸을 차지
      for (const s of ss.filter((s) => !used.has(s))) {
        gapTeachers.add(`${T}공강`);
        add(apinRow, `${T}공강`, s, { top: T.repeat(3), bottom: col });
      }
    }
  }
  const apinTeachers = [...teachers, ...[...gapTeachers].sort()];

  // 전체 학반 시간표: 반 수업·구획은 그 반 줄, 선택 분반은 그 칸(교실) 줄 — 기준 반에 없는 칸(3-10, 특별실)은 줄을 더 만듦.
  // 교사 이름은 앞 2글자, 앞 2글자가 같은 교사가 있으면 3글자
  const allTeachers = [...new Set(units.map(teacherOf).filter(Boolean))];
  const shortT = (t: string) => (allTeachers.some((x) => x !== t && x.slice(0, 2) === t.slice(0, 2)) ? t.slice(0, 3) : t.slice(0, 2));
  const classRows: Record<Grade, Tables> = { 1: {}, 2: {}, 3: {} };
  for (const u of units) {
    const row = u.cls ? `${u.grade}-${u.cls}` : u.kind === "선택" ? u.col : undefined;
    if (row) for (const s of res.slots[u.key] ?? []) add(classRows[u.grade], row, s, { top: shortName(u, abbr), bottom: shortT(teacherOf(u)) });
  }
  // 기준 반의 수업 없는 창체 고정 칸 = 창체 이름(줄임말 있으면 줄임말). 그 밖의 빈 칸은 비움
  for (const g of [1, 2, 3] as Grade[])
    for (let k = 1; k <= (classes[g] ?? 0); k++) {
      const t = (classRows[g][`${g}-${k}`] ??= {});
      for (const s of fixedOf(st, g, k)) {
        const sp = specOf(st, g, k, s);
        const l = specLabel(sp);
        if (sp.kind === "창체" && !t[s]?.length) t[s] = [{ top: abbr[l]?.trim() || l, bottom: "" }];
      }
    }
  const common = new Map<string, string>();
  const allCls = ([1, 2, 3] as Grade[]).flatMap((g) => Array.from({ length: classes[g] ?? 0 }, (_, i) => [g, i + 1] as const));
  if (allCls.length)
    for (const s of frameSlots(st.frame)) {
      const labels = new Set(allCls.map(([g, k]) => (fixedOf(st, g, k).includes(s) && specOf(st, g, k, s).kind === "창체" ? specLabel(specOf(st, g, k, s)) : "")));
      const [l] = labels;
      if (labels.size === 1 && l) {
        common.set(s, abbr[l]?.trim() || l);
        if (!names.has(l)) names.set(l, { name: l, sel: false, def: l });
      }
    }
  const homeroomOf: Record<string, string> = {};
  for (const [c, t] of Object.entries(st.homeroom ?? {})) if (t.trim()) homeroomOf[t.trim()] = homeroomOf[t.trim()] ? `${homeroomOf[t.trim()]},${c}` : c;

  // 비고 = 직책(시수배정표) + 교사 묶음 비고. 둘이 다르면 noteChoice로 고름(안 고르면 둘 다 적고 화면에서 경고)
  const groupNotes: Record<string, string[]> = {};
  for (const g of st.limitGroups ?? []) {
    const n = g.note?.trim();
    if (n) for (const t of g.members) if (!(groupNotes[t] ??= []).includes(n)) groupNotes[t].push(n);
  }
  const noteOf: Record<string, string> = {};
  const noteConflicts: ExportData["noteConflicts"] = [];
  for (const t of new Set([...Object.keys(groupNotes), ...Object.keys(st.roles ?? {})])) {
    const role = st.roles?.[t]?.trim() ?? "";
    const group = (groupNotes[t] ?? []).filter((x) => x !== role).join("·");
    const pick = role && group ? st.noteChoice?.[t] ?? "both" : "both";
    if (role && group && teachers.includes(t)) noteConflicts.push({ teacher: t, role, group, chosen: !!st.noteChoice?.[t] });
    const note = [pick !== "group" ? role : "", pick !== "role" ? group : ""].filter(Boolean).join("·");
    if (note) noteOf[t] = note;
  }
  return { byGrade, byTeacher, byRoom, sheet1, noTeacher, fixed, twoRow, teachers, apinRow, apinTeachers, common, homeroomOf, noteOf, noteConflicts, names: [...names.values()], classRows, homeroom: st.homeroom ?? {} };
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

/**
 * 전체 교사 시간표(두 줄): 학교가 쓰던 표 모양(바탕체 8pt, 교사마다 과목 줄·반 줄, 오른쪽 시수·교사·담임·비고).
 * 1행 제목, 2행 학년도·학교, 3행 요일(합침), 4행 교시. 모든 반이 같은 창체인 칸은 모든 교사 줄에 그 이름을 적음(시수엔 안 셈).
 */
export function twoRowWorkbook(data: ExportData, frame: WeeklyFrame, title: string, yearText: string, school: string): XLSX.WorkBook {
  const slots = frameSlots(frame);
  const n = slots.length;
  const last = n + 5; // 번호·교사 + 칸들 + 시수·교사·담임·비고
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const med = { style: "medium", color: { rgb: "000000" } };
  const h = { style: "hair", color: { rgb: "000000" } };
  const dayStart = new Set(frame.days.filter((d) => frame.periods[d]).map((d) => slots.indexOf(`${d}1`) + 2));
  const put = (r: number, c: number, v: string | number, o: { topMed?: boolean; size?: number; bold?: boolean; fill?: string } = {}) =>
    (ws[XLSX.utils.encode_cell({ r, c })] = {
      v,
      t: typeof v === "number" ? "n" : "s",
      s: {
        font: { name: "바탕체", sz: o.size ?? 8, bold: o.bold },
        alignment: { horizontal: "center", vertical: "center", ...(typeof v === "string" && v.includes("\n") ? { wrapText: true } : { shrinkToFit: true }) },
        ...(o.fill ? { fill: { fgColor: { rgb: o.fill } } } : {}),
        ...(r >= 2 ? { border: { top: o.topMed ? med : h, bottom: h, left: dayStart.has(c) || c === n + 2 || c === 0 ? med : h, right: c === last ? med : h } } : {}),
      },
    });
  const merge = (r1: number, c1: number, r2: number, c2: number) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });

  put(0, 0, title, { size: 16, bold: true });
  merge(0, 0, 0, last);
  const half = Math.floor(last / 2);
  put(1, 0, yearText);
  merge(1, 0, 1, half);
  put(1, half + 1, school);
  merge(1, half + 1, 1, last);
  for (const [c, label] of [[0, "번호"], [1, "교사"], [n + 2, "시수"], [n + 3, "교사"], [n + 4, "담임"], [n + 5, "비고"]] as const) {
    put(2, c, label, { topMed: true });
    put(3, c, "");
    merge(2, c, 3, c);
  }
  let col = 2;
  for (const d of frame.days) {
    const len = frame.periods[d] ?? 0;
    for (let p = 1; p <= len; p++) {
      put(2, col, d, { topMed: true });
      put(3, col++, p);
    }
    if (len > 1) merge(2, col - len, 2, col - 1);
  }

  data.teachers.forEach((t, i) => {
    const r = 4 + i * 2;
    let hours = 0;
    put(r, 0, i + 1, { topMed: true });
    put(r + 1, 0, "");
    merge(r, 0, r + 1, 0);
    put(r, 1, t, { topMed: true });
    put(r + 1, 1, "");
    slots.forEach((s, j) => {
      const cs = data.twoRow[t]?.[s] ?? [];
      hours += cs.length;
      const fill = cs.length > 1 ? "FECACA" : undefined; // 겹침
      // 겹친 칸(빨강)은 줄바꿈 없이 이어 적음
      put(r, j + 2, cs.length > 1 ? cs.map((c) => c.top).join("/") : cellText(cs[0]?.top ?? data.common.get(s) ?? ""), { topMed: true, fill });
      put(r + 1, j + 2, cs.map((c) => c.bottom).join("/"), { fill });
    });
    put(r, n + 2, hours, { topMed: true });
    put(r, n + 3, t, { topMed: true });
    put(r, n + 4, data.homeroomOf[t] ?? "", { topMed: true });
    put(r, n + 5, data.noteOf[t] ?? "", { topMed: true });
    for (const c of [n + 2, n + 4, n + 5]) {
      put(r + 1, c, "");
      merge(r, c, r + 1, c);
    }
    put(r + 1, n + 3, "");
  });

  const rows = 4 + data.teachers.length * 2;
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows - 1, c: last } });
  ws["!merges"] = merges;
  // 한 장에 맞춰 인쇄하면 교사가 많을 때 표가 세로로 길어 옆이 빈다 → 과목 칸을 넓혀 표 가로:세로를 A4 세로 인쇄 영역
  // (엑셀 기본 여백 0.7·0.75인치: 6.87×10.19인치)에 맞춤. 지금 너비(3.6)보다 좁히지 않음. 한 장 맞추기라 넓어도 잘리진 않고 줄어들 뿐.
  // ponytail: 열 폭 pt는 엑셀 16에서 잰 값(과목 칸 3.6 = 24.5pt, 너비 1당 5pt, 나머지 열 합 182.5pt) — 기본 글꼴이 바뀌면 다시 잼
  const heightPt = 25.5 + 17.25 + 16.5 + 11.25 + data.teachers.length * (21 + 10.5);
  const perSlot = n ? (heightPt * (6.87 / 10.19) - 182.5) / n : 24.5;
  const slotW = Math.max(3.6, Math.floor((3.6 + (perSlot - 24.5) / 5) * 10) / 10);
  ws["!cols"] = [{ wch: 2.6 }, { wch: 6.6 }, ...slots.map(() => ({ wch: slotW })), { wch: 2.6 }, { wch: 6.6 }, { wch: 4.6 }, { wch: 5.1 }];
  ws["!rows"] = [{ hpt: 25.5 }, { hpt: 17.25 }, { hpt: 16.5 }, { hpt: 11.25 }, ...data.teachers.flatMap(() => [{ hpt: 21 }, { hpt: 10.5 }])]; // 과목 줄은 두 줄이 들어가게
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "전체 교사 시간표");
  // 인쇄할 때 1~4행·A~B열 반복(학교 원본과 같음)
  wb.Workbook = { Names: [{ Name: "_xlnm.Print_Titles", Sheet: 0, Ref: "'전체 교사 시간표'!$A:$B,'전체 교사 시간표'!$1:$4" }] };
  return wb;
}

/**
 * 압핀용 전체교사시간표: 학교가 준 압핀 양식(2026-12-28) 모양 — 바탕체 10pt, 교사마다 과목 줄·반 줄·빈 줄,
 * 오른쪽 시수·교사·담임·비고. 모든 반이 같은 창체인 칸(목5~7 등)은 열을 만들지 않음. 1행 제목, 2행 학년도·학교, 3행 요일, 4행 교시.
 * ponytail: 인쇄 배율(양식 67%)·용지는 xlsx-js-style이 못 써서 빼고 여백·반복 행열만 맞춤
 */
export function apinTeacherWorkbook(data: ExportData, frame: WeeklyFrame, yearText: string, school: string): XLSX.WorkBook {
  const slots = frameSlots(frame).filter((s) => !data.common.has(s));
  const n = slots.length;
  const last = n + 5;
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const thin = { style: "thin", color: { rgb: "000000" } };
  const hair = { style: "hair", color: { rgb: "000000" } };
  const dayStart = new Set(slots.map((s, j) => (j === 0 || s.replace(/\d+$/, "") !== slots[j - 1].replace(/\d+$/, "") ? j + 2 : -1)));
  // 열마다 왼쪽·오른쪽 선: 번호|교사‖칸(요일 경계 가는 선)…‖시수‖교사|담임|비고‖
  const side = (c: number) => ({
    left: c === 0 || c === 2 || dayStart.has(c) || c === n + 2 || c === n + 3 ? thin : hair,
    right: c === 1 || c === n + 1 || c === n + 2 || c === last ? thin : hair,
  });
  const put = (r: number, c: number, v: string | number, s: object) => (ws[XLSX.utils.encode_cell({ r, c })] = { v, t: typeof v === "number" ? "n" : "s", s });
  const font = (sz = 10) => ({ name: "바탕체", sz });
  const merge = (r1: number, c1: number, r2: number, c2: number) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });

  put(0, 0, "전체 교사 시간표", { font: font(11), alignment: { horizontal: "center", vertical: "center", wrapText: true } });
  merge(0, 0, 0, last);
  const split = Math.floor((last + 1) / 2);
  for (let c = 0; c <= last; c++) put(1, c, c === 0 ? yearText : c === split ? school : "", { font: font(), alignment: { horizontal: c < split ? "left" : "right", vertical: "center", wrapText: true }, border: { bottom: thin } });
  merge(1, 0, 1, split - 1);
  merge(1, split, 1, last);
  const head = (r: number, c: number, v: string | number) =>
    put(r, c, v, { font: font(), alignment: { horizontal: "center", vertical: "center", wrapText: true }, border: { ...side(c), ...(r === 2 ? { top: thin, bottom: hair } : { top: hair, bottom: thin }) } });
  for (const [c, label] of [[0, "번호"], [1, "교사"], [n + 2, "시수"], [n + 3, "교사"], [n + 4, "담임"], [n + 5, "비고"]] as const) {
    head(2, c, label);
    head(3, c, "");
    merge(2, c, 3, c);
  }
  slots.forEach((s, j) => {
    head(2, j + 2, s.replace(/\d+$/, ""));
    head(3, j + 2, Number(/\d+$/.exec(s)![0]));
  });
  for (const d of frame.days) {
    const cs = slots.flatMap((s, j) => (s.replace(/\d+$/, "") === d ? [j + 2] : []));
    if (cs.length > 1) merge(2, cs[0], 2, cs.at(-1)!);
  }

  const T = data.apinTeachers;
  T.forEach((t, i) => {
    const r = 4 + i * 3;
    const cells = slots.map((s) => data.apinRow[t]?.[s] ?? []);
    const body = (rr: number, c: number, v: string | number, fill?: string) =>
      put(rr, c, v, {
        font: font(),
        alignment: { vertical: "center", wrapText: true },
        ...(fill ? { fill: { fgColor: { rgb: fill } } } : {}),
        border: { ...side(c), ...(rr === r ? { top: thin } : {}), ...(rr === r + 2 ? { bottom: i === T.length - 1 ? thin : hair } : {}) },
      });
    const lead: (string | number)[] = [i + 1, t];
    lead.forEach((v, c) => [0, 1, 2].forEach((k) => body(r + k, c, k ? "" : v)));
    cells.forEach((cs, j) => {
      const fill = cs.length > 1 ? "FECACA" : undefined; // 겹침
      body(r, j + 2, cs.map((c) => c.top).join("/"), fill);
      body(r + 1, j + 2, cs.map((c) => c.bottom).join("/"), fill);
      body(r + 2, j + 2, "", fill);
    });
    const tail: (string | number)[] = [cells.reduce((a, cs) => a + cs.length, 0), t, data.homeroomOf[t] ?? "", data.noteOf[t] ?? ""];
    tail.forEach((v, k) => [0, 1, 2].forEach((x) => body(r + x, n + 2 + k, x ? "" : v)));
    for (const c of [0, 1, n + 2, n + 3, n + 4, n + 5]) merge(r, c, r + 2, c);
  });
  const end = 4 + T.length * 3; // 표를 닫는 줄(양식과 같음)
  for (let c = 0; c <= last; c++) put(end, c, "", { font: font(), border: { top: thin } });
  merge(end, 0, end, last);

  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: end, c: last } });
  ws["!merges"] = merges;
  ws["!cols"] = [{ width: 3.08 }, { width: 8.08 }, ...slots.map(() => ({ width: 5.33 })), { width: 3.08 }, { width: 8.08 }, { width: 5.58 }, { width: 8.08 }];
  ws["!rows"] = [{ hpt: 18 }, { hpt: 16 }, { hpt: 16 }, { hpt: 16 }, ...T.flatMap(() => [{ hpt: 29 }, { hpt: 16 }, { hpt: 17 }]), { hpt: 17 }];
  ws["!margins"] = { left: 0.7874015748, right: 0.1968503937, top: 0.7874015748, bottom: 0.1968503937, header: 0, footer: 0 };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "전체 교사 시간표");
  wb.Workbook = { Names: [{ Name: "_xlnm.Print_Titles", Sheet: 0, Ref: "'전체 교사 시간표'!$A:$B,'전체 교사 시간표'!$1:$4" }] };
  return wb;
}

/** 학반 줄 순서: 기준 반(학년-번호)은 번호 순, 그 밖의 칸(특별실)은 뒤에 이름 순 */
const classOrder = (a: string, b: string) => {
  const n = (s: string) => (/^\d-\d+$/.test(s) ? Number(s.split("-")[1]) : Infinity);
  return n(a) - n(b) || (n(a) === Infinity ? sortKo(a, b) : 0);
};

/**
 * 전체 학반 시간표: 학교가 쓰던 표 모양(반마다 과목 줄·교사 줄, 오른쪽 학반·담임·비고).
 * 1행 제목, 2행 학년도·학교, 3행 요일(합침), 4행 교시. 수업이 없는 칸은 비움(기준 반의 고정 칸은 창체 이름 등).
 */
export function classRowWorkbook(data: ExportData, frame: WeeklyFrame, title: string, yearText: string, school: string): XLSX.WorkBook {
  const slots = frameSlots(frame);
  const n = slots.length;
  const last = n + 3; // 학반 + 칸들 + 학반·담임·비고
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const med = { style: "medium", color: { rgb: "000000" } };
  const h = { style: "hair", color: { rgb: "000000" } };
  const dayStart = new Set(frame.days.filter((d) => frame.periods[d]).map((d) => slots.indexOf(`${d}1`) + 1));
  const put = (r: number, c: number, v: string | number, o: { topMed?: boolean; size?: number; bold?: boolean; fill?: string } = {}) =>
    (ws[XLSX.utils.encode_cell({ r, c })] = {
      v,
      t: typeof v === "number" ? "n" : "s",
      s: {
        font: { name: "바탕체", sz: o.size ?? 9, bold: o.bold },
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
        ...(o.fill ? { fill: { fgColor: { rgb: o.fill } } } : {}),
        ...(r >= 2 ? { border: { top: o.topMed ? med : h, bottom: h, left: dayStart.has(c) || c === n + 1 || c === 0 ? med : h, right: c === last ? med : h } } : {}),
      },
    });
  const merge = (r1: number, c1: number, r2: number, c2: number) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });

  put(0, 0, title, { size: 16, bold: true });
  merge(0, 0, 0, last);
  const half = Math.floor(last / 2);
  put(1, 0, yearText);
  merge(1, 0, 1, half);
  put(1, half + 1, school);
  merge(1, half + 1, 1, last);
  for (const [c, label] of [[0, "학반"], [n + 1, "학반"], [n + 2, "담임"], [n + 3, "비고"]] as const) {
    put(2, c, label, { topMed: true });
    put(3, c, "");
    merge(2, c, 3, c);
  }
  let col = 1;
  for (const d of frame.days) {
    const len = frame.periods[d] ?? 0;
    for (let p = 1; p <= len; p++) {
      put(2, col, d, { topMed: true });
      put(3, col++, p);
    }
    if (len > 1) merge(2, col - len, 2, col - 1);
  }

  const rows = ([1, 2, 3] as Grade[]).flatMap((g) => Object.keys(data.classRows[g]).sort(classOrder).map((name) => [g, name] as const));
  rows.forEach(([g, name], i) => {
    const r = 4 + i * 2;
    put(r, 0, name, { topMed: true });
    put(r + 1, 0, "");
    merge(r, 0, r + 1, 0);
    slots.forEach((s, j) => {
      const cs = data.classRows[g][name][s] ?? [];
      const fill = cs.length > 1 ? "FECACA" : undefined; // 겹침
      put(r, j + 1, cs.map((c) => c.top).join("/"), { topMed: true, fill });
      put(r + 1, j + 1, cs.map((c) => c.bottom).join("/"), { size: 8, fill });
    });
    put(r, n + 1, name, { topMed: true });
    put(r, n + 2, data.homeroom[name]?.trim() ?? "", { topMed: true });
    put(r, n + 3, "", { topMed: true });
    for (const c of [n + 1, n + 2, n + 3]) {
      put(r + 1, c, "");
      merge(r, c, r + 1, c);
    }
  });

  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 4 + rows.length * 2 - 1, c: last } });
  ws["!merges"] = merges;
  ws["!cols"] = [{ wch: 6.25 }, ...slots.map(() => ({ wch: 6.5 })), { wch: 6.25 }, { wch: 7.5 }, { wch: 7.5 }];
  ws["!rows"] = [{ hpt: 18 }, { hpt: 16 }, { hpt: 16 }, { hpt: 16 }, ...rows.flatMap(() => [{ hpt: 29 }, { hpt: 16 }])]; // 과목 줄은 두 줄이 들어가게
  ws["!margins"] = { left: 0.79, right: 0.79, top: 0.79, bottom: 0.79, header: 0, footer: 0 };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "전체 학반 시간표");
  wb.Workbook = { Names: [{ Name: "_xlnm.Print_Titles", Sheet: 0, Ref: "'전체 학반 시간표'!$A:$A,'전체 학반 시간표'!$1:$4" }] };
  return wb;
}

export const fileNames = (year: number, sem: Sem) => ({
  classRow: `${year}학년도 ${sem}학기 전체 학반 시간표.xlsx`,
  timetable: `${year}학년도 ${sem}학기 시간표(반·교사·교실).xlsx`,
  sheet1: `${year}학년도 ${sem}학기 교체 도우미 시트1.xlsx`,
  twoRow: `${year}학년도 ${sem}학기 전체 교사 시간표(두 줄).xlsx`,
  apin: `${year}학년도 ${sem}학기 압핀용 전체교사시간표.xlsx`,
});
