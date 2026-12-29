// 요일·교시 배치 계산기. 순수 함수(화면·DOM 없음) — Web Worker 와 node(npx jiti) 양쪽에서 돕니다.
//
// 배치하는 것(한 학기씩):
//  - L: 반 수업 1시간(지정·교차이수, 타임 밖 구획, 공강). 반의 고정 칸에는 그 칸 내용이 받아 주는 과목만(fixedAllows).
//    pin(공강·과목 지정) 시간은 그 칸 하나만 domain 으로 가져 움직이지 않는다.
//  - H: 선택 타임 1시간. 학년 전체 반과 그 타임의 교사 모두가 같은 칸을 씀. 그 학년 어느 반이라도 고정 칸이면 못 놓음.
//  - B: 타임 안 구획 수업 1시간(예: 체육/진로). 반→타임은 정해져 있고, 타임의 몇 번째 시간인지만 고름.
// 방법: 빠듯한 것부터 넣는 첫 배치 → 2단계 담금질(옮기기·맞바꾸기). 반드시 지킬 것 위반은 1건에 HARD 점, 원칙은 중요도(1~10) × 0.4점.
//  1단계(위반 고치기): 위반만 보고 0이 될 때까지(최대 phase1번). 원칙 변화는 무시 → 위반이 같은 움직임은 늘 받아들여 넓게 돌아다님.
//  2단계(원칙 줄이기): 위반이 느는 움직임은 사실상 거부하고 낮은 온도로 원칙을 줄임(iterations번).
//   1단계 횟수 안에 위반이 0이 안 돼도 2단계로 넘어감(quitIfHard면 그 시도는 버림) — 위반 1건 = HARD점이라 2단계도 남은 위반부터 줄임.
// 2026-12-20 실제 자료로 OR-Tools CP-SAT와 비교: CP-SAT는 위반 0을 몇 초에 찾지만 원칙 줄이기가 약해(5분에 원칙 36건)
// 담금질 2단계(원칙 6건)가 나음. CP-SAT 배치에서 출발해도 2단계 결과는 같아 쓰지 않음(경위 HISTORY.md).

import { fixedAllows, fixedOf, frameSlots, LATE_PRINCIPLES, limitOf, notClassVisit, principleScore, SAME_TIME_WEIGHT, sameTimeKey, type Grade, type PrincipleKey, type Unit, type WeeklyYearState } from "../types";

export const HARD = 1000;

export interface SolveInput {
  units: Unit[]; // 한 학기 것만
  st: Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "fixedSubjects" | "assign" | "limits" | "limitGroups" | "sameTime" | "principles">;
  classes: Record<Grade, number>;
  seed: number;
  iterations: number; // 2단계(원칙 줄이기) 횟수
  phase1?: number; // 1단계(위반 고치기) 최대 횟수, 없으면 iterations
  quitIfHard?: boolean; // 1단계에서 위반을 0으로 못 만들면 2단계 없이 끝냄(이미 위반 0 결과가 있어 이 시도가 쓸모없을 때)
}
export interface SolveProgress {
  phase: 1 | 2;
  iter: number; // 그 단계 안에서
  span: number; // 그 단계 최대 횟수
  total: number;
  best: number;
  bestHard: number;
  bestSoft?: number; // 가장 좋은 배치의 원칙 어긋남 건수(검사기 기준) — worker가 2단계에서 채움
}
export interface SolveOutput {
  slots: Record<string, string[]>; // Unit.key → 칸들
  times: Record<string, string[]>; // `${grade}|${time}` → 칸들
  hard: number;
  soft: number;
  ms: number;
}
export type Layout = Pick<SolveOutput, "slots" | "times">;

const enum K { L, H, B }

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** onProgress의 best(): 지금까지 가장 좋은 배치(부를 때만 만듦 — 검사기로 세어 보이려는 것) */
export function solve(inp: SolveInput, onProgress?: (p: SolveProgress, best: () => Layout) => void, shouldStop?: () => boolean): SolveOutput {
  const t0 = Date.now();
  const { st, units } = inp;
  const rand = rng(inp.seed);
  const ri = (n: number) => Math.floor(rand() * n);

  // ── 칸 ──
  const slotNames = frameSlots(st.frame);
  const S = slotNames.length;
  const sIdx = new Map(slotNames.map((s, i) => [s, i]));
  const days = st.frame.days;
  const D = days.length;
  const dayOf = new Int8Array(S);
  const perOf = new Int8Array(S);
  slotNames.forEach((s, i) => {
    const d = days.findIndex((x) => s.startsWith(x));
    dayOf[i] = d;
    perOf[i] = Number(s.slice(days[d].length));
  });
  const isAm = (s: number) => perOf[s] <= st.frame.lunchAfter;
  const idxs = (names: Iterable<string>) => [...names].map((n) => sIdx.get(n)).filter((x): x is number => x !== undefined);
  const allSlots = slotNames.map((_, i) => i);

  // ── 원칙 가중치 ──
  const w = (k: PrincipleKey) => (st.principles[k]?.on ? principleScore(st.principles[k]) : 0);
  const W = { triple: w("noTriple"), quad: w("noQuad"), fp: w("firstPeriod"), lj: w("lunchJoin"), tco: w("teacherClassOnce"), cso: w("classSubjectOnce"), timeOnce: w("timeOnce"), amPm: w("amPm"), clump: w("noClump"), maxDay: w("teacherMaxDay") };
  // '반드시'로 켠 원칙은 원칙 점수가 아니라 위반으로 셈
  const must = (k: PrincipleKey) => !!(st.principles[k]?.on && st.principles[k].must);
  const M = { triple: must("noTriple"), quad: must("noQuad"), fp: must("firstPeriod"), lj: must("lunchJoin"), tco: must("teacherClassOnce"), cso: must("classSubjectOnce"), timeOnce: must("timeOnce"), amPm: must("amPm"), clump: must("noClump"), maxDay: must("teacherMaxDay") };
  const dayCap = st.principles.teacherMaxDay?.n ?? 99;
  const lunchBreak = !!st.principles.noTriple?.breakLunch;
  const lunchBreak4 = !!st.principles.noQuad?.breakLunch;
  const fpN = st.principles.firstPeriod?.n ?? 3; // 1교시 수업이 주 fpN번째부터 1건
  const ljN = st.principles.lunchJoin?.n ?? 3; // 점심 앞뒤 둘 다 수업한 날이 ljN일째부터 1건

  // ── 교사·반·과목 번호 ──
  const teacherIds = new Map<string, number>();
  const tid = (u: Unit) => {
    const n = st.assign[u.key]?.trim();
    if (!n) return -1;
    if (!teacherIds.has(n)) teacherIds.set(n, teacherIds.size);
    return teacherIds.get(n)!;
  };
  const blockedIdx = (u: Unit) => new Set(idxs(limitOf(st, st.assign[u.key]?.trim() ?? "")?.blocked ?? []));
  const classIds = new Map<string, number>();
  const classGrade: number[] = [];
  const isCol: boolean[] = []; // 반이 아니라 선택 타임의 칸(교실) — 분담 수업이 그 칸 안에서 시간을 나눠 씀
  const addClass = (key: string, g: Grade, col: boolean) => {
    if (!classIds.has(key)) {
      classIds.set(key, classIds.size);
      classGrade.push(g);
      isCol.push(col);
    }
    return classIds.get(key)!;
  };
  const cid = (g: Grade, k: number) => addClass(`${g}-${k}`, g, false);
  const subjIds = new Map<string, number>();
  const sid = (s: string) => (subjIds.has(s) ? subjIds.get(s)! : (subjIds.set(s, subjIds.size), subjIds.size - 1));

  // 학년별 타임
  const timeKeys: string[] = []; // `${g}|${T}`
  const timeHours: number[] = [];
  const timeGrade: number[] = [];
  const tkOf = new Map<string, number>();
  for (const u of units)
    if (u.time && !tkOf.has(`${u.grade}|${u.time}`)) {
      tkOf.set(`${u.grade}|${u.time}`, timeKeys.length);
      timeKeys.push(`${u.grade}|${u.time}`);
      timeHours.push(u.timeHours ?? u.hours);
      timeGrade.push(u.grade);
    }
  for (const g of [1, 2, 3] as Grade[]) if (units.some((u) => u.grade === g && u.cls)) for (let k = 1; k <= inp.classes[g]; k++) cid(g, k);
  // 옮길 수 있는 반 수업이 없는 학년(모든 칸이 타임·고정)은 이동수업 몰림을 피할 수 없어 세지 않음
  const clumpGrade = [0, 1, 2, 3].map((g) => units.some((u) => u.grade === g && u.cls && !u.band && (u.pin?.length ?? 0) < u.hours));

  // ── 사건(event) ──
  const kind: number[] = [];
  const slot: number[] = []; // L·H
  const evUnit: number[] = []; // 수업 index(H 는 -1)
  const evTeacher: number[] = []; // L·B: 교사, H: -1
  const evClass: number[] = []; // L·B
  const evSubj: number[] = [];
  const evTk: number[] = []; // H·B: 타임
  const hIdx: number[] = []; // H: 타임의 몇 번째 시간(고정), B: 그 타임의 몇 번째 시간에 듣는지(바뀜)
  const domain: number[][] = [];
  const timeH: number[][] = timeKeys.map(() => []); // tk → H 사건들(순서 = 시간 번호)
  const timeTeachers: number[][] = timeKeys.map(() => []); // tk → 선택 칸 교사들(중복 = 한 타임에 두 칸)
  const timeBlocked: Set<number>[] = timeKeys.map(() => new Set());
  const timeB: number[][] = timeKeys.map(() => []); // tk → B 사건들
  const fixedIdx = new Set<number>(); // 타임 안 시간 번호가 정해진 B 사건

  const gradeSlotsOf = (g: Grade) => {
    const fixed = new Set<string>();
    for (let k = 1; k <= inp.classes[g]; k++) fixedOf(st, g, k).forEach((s) => fixed.add(s));
    return allSlots.filter((i) => !fixed.has(slotNames[i]));
  };

  units.forEach((u, ui) => {
    if (u.time && u.partial) {
      // 분담된 선택 수업: 타임의 몇 번째 시간을 쓸지 고르는 B 사건(구획과 같음). 겹침은 같은 칸(교실) 안에서 셈
      const tk = tkOf.get(`${u.grade}|${u.time}`)!;
      const c = addClass(`${u.grade}|${u.col}`, u.grade, true);
      const t = tid(u);
      for (let h = 0; h < u.hours; h++) {
        if (u.hourIdx) fixedIdx.add(kind.length); // 시간 번호(A1·A2)가 정해진 수업 — 계산이 바꾸지 않음
        timeB[tk].push(kind.length);
        kind.push(K.B);
        evUnit.push(ui);
        evTeacher.push(t);
        evClass.push(c);
        evSubj.push(sid(u.subject));
        slot.push(-1);
        evTk.push(tk);
        hIdx.push(u.hourIdx?.[h] ?? 0);
        domain.push([]);
      }
      return;
    }
    if (u.time) {
      const tk = tkOf.get(`${u.grade}|${u.time}`)!;
      const t = tid(u);
      if (t >= 0) timeTeachers[tk].push(t);
      blockedIdx(u).forEach((i) => timeBlocked[tk].add(i));
      return;
    }
    if (!u.cls) return;
    const t = tid(u);
    const tk = u.band ? tkOf.get(`${u.grade}|${u.band}`) : undefined;
    const c = cid(u.grade, u.cls);
    const fixed = new Set(fixedOf(st, u.grade, u.cls));
    let dom = allSlots.filter((i) => !fixed.has(slotNames[i]) || fixedAllows(st, u.grade, u.cls!, slotNames[i], u.subject));
    const pins = tk === undefined ? idxs(u.pin ?? []) : [];
    const bl = blockedIdx(u);
    const free = dom.filter((i) => !bl.has(i));
    if (free.length) dom = free;
    if (!dom.length) dom = allSlots;
    for (let h = 0; h < u.hours; h++) {
      const e = kind.length;
      evUnit.push(ui);
      evTeacher.push(t);
      evClass.push(c);
      evSubj.push(sid(u.subject));
      slot.push(-1);
      if (tk !== undefined) {
        kind.push(K.B);
        evTk.push(tk);
        hIdx.push(0);
        domain.push([]);
        timeB[tk].push(e);
      } else {
        kind.push(K.L);
        evTk.push(-1);
        hIdx.push(-1);
        domain.push(h < pins.length ? [pins[h]] : dom);
      }
    }
  });
  timeKeys.forEach((_, tk) => {
    let dom = gradeSlotsOf(timeGrade[tk] as Grade);
    const free = dom.filter((i) => !timeBlocked[tk].has(i));
    if (free.length >= timeHours[tk]) dom = free;
    if (!dom.length) dom = allSlots;
    for (let h = 0; h < timeHours[tk]; h++) {
      const e = kind.length;
      kind.push(K.H);
      slot.push(-1);
      evUnit.push(-1);
      evTeacher.push(-1);
      evClass.push(-1);
      evSubj.push(-1);
      evTk.push(tk);
      hIdx.push(h);
      domain.push(dom);
      timeH[tk].push(e);
    }
  });
  const teacherNames: string[] = [];
  for (const [n, t] of teacherIds) teacherNames[t] = n;
  const E = kind.length;
  const T = teacherIds.size;
  const C = classIds.size;
  const NS = subjIds.size;
  const skipVisit = [...subjIds.keys()].map(notClassVisit); // 과목 번호 순(삽입 순 = 번호)
  const TK = timeKeys.length;
  const inDom = domain.map((d) => {
    const b = new Uint8Array(S);
    d.forEach((i) => (b[i] = 1));
    return b;
  });

  const slotOf = (e: number) => (kind[e] === K.B ? slot[timeH[evTk[e]][hIdx[e]] ?? timeH[evTk[e]][0]] : slot[e]);

  // 교사별·반별·학년별 사건 목록
  const tEvents: number[][] = Array.from({ length: T }, () => []);
  const cL: number[][] = Array.from({ length: C }, () => []);
  const cB: number[][] = Array.from({ length: C }, () => []);
  const gH: number[][] = [[], [], [], []];
  const gClasses: number[][] = [[], [], [], []];
  for (let c = 0; c < C; c++) if (!isCol[c]) gClasses[classGrade[c]].push(c);
  for (let e = 0; e < E; e++) {
    if (kind[e] === K.H) {
      gH[timeGrade[evTk[e]]].push(e);
      for (const t of timeTeachers[evTk[e]]) tEvents[t].push(e);
    } else {
      if (evTeacher[e] >= 0) tEvents[evTeacher[e]].push(e);
      (kind[e] === K.L ? cL : cB)[evClass[e]].push(e);
    }
  }
  const blocked = teacherNames.map((n) => {
    const b = new Uint8Array(S);
    idxs(limitOf(st, n)?.blocked ?? []).forEach((i) => (b[i] = 1));
    return b;
  });
  const maxDay = teacherNames.map((n) => limitOf(st, n)?.maxPerDay ?? 99);
  const runsOk = teacherNames.map((n) => !!limitOf(st, n)?.runsOk);
  const timeTeacherSet = timeTeachers.map((ts) => [...new Set(ts)]);
  const timeBTeachers = timeB.map((bs) => [...new Set(bs.map((e) => evTeacher[e]).filter((t) => t >= 0))]);

  // 교과 같은 시간 중복 금지 묶음: 반 수업·구획·분담 시간은 1개씩, 나누지 않은 선택 칸은 타임 시간마다 1개씩
  const sameT = (st.sameTime ?? []).filter((x) => x.subjects.length);
  const Q = sameT.length;
  const qCap = sameT.map((x) => x.cap);
  const qMust = sameT.map((x) => x.must);
  const groupsOf = (u: Unit) => (u.kind === "공강" ? [] : sameT.flatMap((x, q) => (x.subjects.includes(sameTimeKey(u.grade, u.subject)) ? [q] : [])));
  const evQ: number[][] = Array.from({ length: E }, () => []);
  const qEv: number[][] = Array.from({ length: Q }, () => []);
  const qH: Array<Array<[number, number]>> = Array.from({ length: Q }, () => []); // [H 사건, 칸 수]
  const timeQ: Set<number>[] = timeKeys.map(() => new Set());
  if (Q) {
    for (let e = 0; e < E; e++)
      if (kind[e] !== K.H)
        for (const q of groupsOf(units[evUnit[e]])) {
          evQ[e].push(q);
          qEv[q].push(e);
          if (kind[e] === K.B) timeQ[evTk[e]].add(q);
        }
    const mult = new Map<string, number>(); // `${q}|${tk}` → 나누지 않은 칸 수
    for (const u of units)
      if (u.time && !u.partial)
        for (const q of groupsOf(u)) {
          const k = `${q}|${tkOf.get(`${u.grade}|${u.time}`)}`;
          mult.set(k, (mult.get(k) ?? 0) + 1);
        }
    for (const [k, m] of mult) {
      const [q, tk] = k.split("|").map(Number);
      timeQ[tk].add(q);
      for (const e of timeH[tk]) qH[q].push([e, m]);
    }
  }

  // ── 비용 ──
  const cnt = new Int16Array(S);
  const dc = new Int16Array(Math.max(D * C, D * NS, TK * 64, TK * D, 1));
  const touched: number[] = [];
  const bump = (i: number) => {
    if (dc[i]++ === 0) touched.push(i);
    return dc[i];
  };
  const clearDc = () => {
    for (const i of touched) dc[i] = 0;
    touched.length = 0;
  };
  let hardPart = 0;

  /** cnt 기준, 같은 날 이어진 칸 중 len칸째부터 1점. breakLunch 면 점심 앞뒤는 끊어 셈 */
  function runs(breakLunch = false, len = 3): number {
    let pen = 0;
    let run = 0;
    for (let s = 0; s < S; s++) {
      if (s > 0 && (dayOf[s] !== dayOf[s - 1] || (breakLunch && perOf[s] === st.frame.lunchAfter + 1))) run = 0;
      run = cnt[s] > 0 ? run + 1 : 0;
      if (run >= len) pen++;
    }
    return pen;
  }

  const perDay = new Int16Array(D);
  function teacherCost(t: number): number {
    cnt.fill(0);
    for (const e of tEvents[t]) cnt[slotOf(e)]++;
    let hard = 0;
    perDay.fill(0);
    for (let s = 0; s < S; s++) {
      if (cnt[s] > 1) hard += cnt[s] - 1;
      if (cnt[s] && blocked[t][s]) hard += cnt[s];
      perDay[dayOf[s]] += cnt[s];
    }
    for (let d = 0; d < D; d++) if (perDay[d] > maxDay[t]) hard += perDay[d] - maxDay[t];
    let soft = 0;
    if (W.maxDay && maxDay[t] === 99)
      for (let d = 0; d < D; d++)
        if (perDay[d] > dayCap) {
          if (M.maxDay) hard += perDay[d] - dayCap;
          else soft += W.maxDay * (perDay[d] - dayCap);
        }
    if (W.triple && !runsOk[t]) {
      const n = runs(lunchBreak);
      if (M.triple) hard += n;
      else soft += W.triple * n;
    }
    if (W.quad && !runsOk[t]) {
      const n = runs(lunchBreak4, 4);
      if (M.quad) hard += n;
      else soft += W.quad * n;
    }
    if (W.fp || W.lj) {
      let first = 0;
      let join = 0;
      for (let s = 0; s < S; s++) {
        if (!cnt[s]) continue;
        if (perOf[s] === 1) first++;
        if (s > 0 && perOf[s] === st.frame.lunchAfter + 1 && perOf[s - 1] === st.frame.lunchAfter && dayOf[s - 1] === dayOf[s] && cnt[s - 1]) join++;
      }
      const nf = W.fp ? Math.max(0, first - fpN + 1) : 0;
      const nj = W.lj ? Math.max(0, join - ljN + 1) : 0;
      if (M.fp) hard += nf;
      else soft += W.fp * nf;
      if (M.lj) hard += nj;
      else soft += W.lj * nj;
    }
    if (W.tco) {
      let n = 0;
      for (const e of tEvents[t]) if (kind[e] !== K.H && !isCol[evClass[e]] && !skipVisit[evSubj[e]] && bump(dayOf[slotOf(e)] * C + evClass[e]) > 1) n++;
      clearDc();
      if (M.tco) hard += n;
      else soft += W.tco * n;
    }
    hardPart = hard;
    return soft;
  }

  function classCost(c: number): number {
    // 같은 타임 안 구획(칸이면 분담 수업) 시간이 겹치면 위반
    let hard = 0;
    for (const e of cB[c]) if (bump(evTk[e] * 64 + hIdx[e]) > 1) hard++;
    clearDc();
    if (isCol[c]) {
      hardPart = hard; // 칸: 반 겹침·원칙은 반 쪽에서 셈
      return 0;
    }
    cnt.fill(0);
    for (const e of cL[c]) cnt[slot[e]]++;
    for (const e of gH[classGrade[c]]) cnt[slot[e]]++;
    for (let s = 0; s < S; s++) if (cnt[s] > 1) hard += cnt[s] - 1;
    let soft = 0;
    if (W.cso) {
      let n = 0;
      for (const e of cL[c]) if (bump(dayOf[slot[e]] * NS + evSubj[e]) > 1) n++;
      for (const e of cB[c]) if (bump(dayOf[slotOf(e)] * NS + evSubj[e]) > 1) n++;
      clearDc();
      if (M.cso) hard += n;
      else soft += W.cso * n;
    }
    if (W.amPm) {
      // 주 3시간 이상 과목이 오전만·오후만이면 1건
      const am = new Map<number, number>();
      const pm = new Map<number, number>();
      for (const e of cL[c]) {
        const m = isAm(slot[e]) ? am : pm;
        m.set(evSubj[e], (m.get(evSubj[e]) ?? 0) + 1);
      }
      let n = 0;
      for (const [s, a] of am) if (a >= 3 && !pm.get(s)) n++;
      for (const [s, p] of pm) if (p >= 3 && !am.get(s)) n++;
      if (M.amPm) hard += n;
      else soft += W.amPm * n;
    }
    hardPart = hard;
    return soft;
  }

  function gradeCost(g: number): number {
    const hs = gH[g];
    hardPart = 0;
    if (!hs.length) return 0;
    let soft = 0;
    let hard = 0;
    const add = (must: boolean, w: number, n: number) => {
      if (must) hard += n;
      else soft += w * n;
    };
    if (W.timeOnce) {
      let n = 0;
      for (const e of hs) if (bump(evTk[e] * D + dayOf[slot[e]]) > 1) n++;
      clearDc();
      add(M.timeOnce, W.timeOnce, n);
    }
    if (W.amPm) {
      let n = 0;
      for (let tk = 0; tk < TK; tk++) {
        if (timeGrade[tk] !== g || timeH[tk].length < 2) continue;
        const am = timeH[tk].filter((x) => isAm(slot[x])).length;
        if (am === 0 || am === timeH[tk].length) n++;
      }
      add(M.amPm, W.amPm, n);
    }
    if (W.clump && clumpGrade[g]) {
      cnt.fill(0);
      for (const e of hs) cnt[slot[e]]++;
      add(M.clump, W.clump, runs());
    }
    hardPart = hard;
    return soft;
  }

  /** 묶음 하나: 한 칸에 묶음 수업이 cap을 넘은 만큼. 반드시 → 위반, 되도록 → 원칙 SAME_TIME_WEIGHT점씩 */
  function sameTimeCost(q: number): number {
    cnt.fill(0);
    for (const e of qEv[q]) cnt[slotOf(e)]++;
    for (const [e, m] of qH[q]) cnt[slot[e]] += m;
    let over = 0;
    for (let s = 0; s < S; s++) if (cnt[s] > qCap[q]) over += cnt[s] - qCap[q];
    hardPart = qMust[q] ? over : 0;
    return qMust[q] ? 0 : SAME_TIME_WEIGHT * over;
  }

  // 비용은 [반드시 지킬 것 위반 수, 원칙 점수] 두 갈래로 따로 보관(담금질 단계마다 쓰는 법이 다름 — 위 '담금질' 참고)
  const tCost = new Float64Array(T);
  const tHard = new Float64Array(T);
  const cCost = new Float64Array(C);
  const cHard = new Float64Array(C);
  const gCost = new Float64Array(4);
  const gHard = new Float64Array(4);
  const qCost = new Float64Array(Q);
  const qHard = new Float64Array(Q);
  let totH = 0;
  let totS = 0;
  const recalcAll = () => {
    totH = 0;
    totS = 0;
    for (let t = 0; t < T; t++) {
      totS += tCost[t] = teacherCost(t);
      totH += tHard[t] = hardPart;
    }
    for (let c = 0; c < C; c++) {
      totS += cCost[c] = classCost(c);
      totH += cHard[c] = hardPart;
    }
    for (let g = 1; g <= 3; g++) {
      totS += gCost[g] = gradeCost(g);
      totH += gHard[g] = hardPart;
    }
    for (let q = 0; q < Q; q++) {
      totS += qCost[q] = sameTimeCost(q);
      totH += qHard[q] = hardPart;
    }
  };

  // 한 번의 움직임이 건드리는 것들
  const affT = new Set<number>();
  const affC = new Set<number>();
  const affG = new Set<number>();
  const affQ = new Set<number>();
  const touch = (e: number) => {
    if (kind[e] === K.H) {
      const tk = evTk[e];
      affG.add(timeGrade[tk]);
      gClasses[timeGrade[tk]].forEach((c) => affC.add(c));
      timeTeacherSet[tk].forEach((t) => affT.add(t));
      timeBTeachers[tk].forEach((t) => affT.add(t));
      timeQ[tk].forEach((q) => affQ.add(q));
    } else {
      if (evTeacher[e] >= 0) affT.add(evTeacher[e]);
      affC.add(evClass[e]);
      evQ[e].forEach((q) => affQ.add(q));
    }
  };
  let oldH = 0;
  const oldCost = () => {
    let s = 0;
    oldH = 0;
    affT.forEach((t) => ((s += tCost[t]), (oldH += tHard[t])));
    affC.forEach((c) => ((s += cCost[c]), (oldH += cHard[c])));
    affG.forEach((g) => ((s += gCost[g]), (oldH += gHard[g])));
    affQ.forEach((q) => ((s += qCost[q]), (oldH += qHard[q])));
    return s;
  };
  const newT = new Map<number, [number, number]>();
  const newC = new Map<number, [number, number]>();
  const newG = new Map<number, [number, number]>();
  const newQ = new Map<number, [number, number]>();
  let newH = 0;
  const newCost = () => {
    let s = 0;
    newH = 0;
    newT.clear();
    newC.clear();
    newG.clear();
    newQ.clear();
    affT.forEach((t) => {
      const v = teacherCost(t);
      newT.set(t, [v, hardPart]);
      s += v;
      newH += hardPart;
    });
    affC.forEach((c) => {
      const v = classCost(c);
      newC.set(c, [v, hardPart]);
      s += v;
      newH += hardPart;
    });
    affG.forEach((g) => {
      const v = gradeCost(g);
      newG.set(g, [v, hardPart]);
      s += v;
      newH += hardPart;
    });
    affQ.forEach((q) => {
      const v = sameTimeCost(q);
      newQ.set(q, [v, hardPart]);
      s += v;
      newH += hardPart;
    });
    return s;
  };
  const commit = () => {
    newT.forEach(([v, h], t) => {
      tCost[t] = v;
      tHard[t] = h;
    });
    newC.forEach(([v, h], c) => {
      cCost[c] = v;
      cHard[c] = h;
    });
    newG.forEach(([v, h], g) => {
      gCost[g] = v;
      gHard[g] = h;
    });
    newQ.forEach(([v, h], q) => {
      qCost[q] = v;
      qHard[q] = h;
    });
  };
  const clearAff = () => {
    affT.clear();
    affC.clear();
    affG.clear();
    affQ.clear();
  };

  // ── 첫 배치: 일단 아무 데나 놓고, 타임 → 반 수업(쓸 수 있는 칸이 적은 것부터) 순서로 비용이 가장 작은 칸에 다시 놓는다 ──
  for (let e = 0; e < E; e++) if (kind[e] !== K.B) slot[e] = domain[e][ri(domain[e].length)];
  // 시간 번호가 정해지지 않은 구획·분담 시간은 같은 반(칸)에서 정해진 번호를 피해 차례로
  const usedIdx = new Map<string, Set<number>>();
  for (const e of fixedIdx) {
    const k = `${evClass[e]}|${evTk[e]}`;
    if (!usedIdx.has(k)) usedIdx.set(k, new Set());
    usedIdx.get(k)!.add(hIdx[e]);
  }
  const groupIdx = new Map<string, number>();
  for (let e = 0; e < E; e++)
    if (kind[e] === K.B && !fixedIdx.has(e)) {
      const k = `${evClass[e]}|${evTk[e]}`;
      const H = Math.max(1, timeHours[evTk[e]]);
      const used = usedIdx.get(k);
      let i = groupIdx.get(k) ?? 0;
      for (let n = 0; n < H && used?.has(i % H); n++) i++;
      hIdx[e] = i % H;
      groupIdx.set(k, i + 1);
    }
  recalcAll();
  const place = (e: number) => {
    clearAff();
    touch(e);
    const beforeS = oldCost();
    const before = beforeS + HARD * oldH;
    let bestV = Infinity;
    let bestS = slot[e];
    let ties = 0;
    for (const s of domain[e]) {
      slot[e] = s;
      const v = newCost() + HARD * newH - before;
      if (v < bestV) {
        bestV = v;
        bestS = s;
        ties = 1;
      } else if (v === bestV && ri(++ties) === 0) bestS = s;
    }
    slot[e] = bestS;
    newCost();
    commit();
  };
  const order = [...Array(E).keys()].filter((e) => kind[e] !== K.B);
  const load = (e: number) => (evTeacher[e] >= 0 ? tEvents[evTeacher[e]].length : 0);
  order.sort((a, b) => (kind[b] === K.H ? 1 : 0) - (kind[a] === K.H ? 1 : 0) || domain[a].length - domain[b].length || load(b) - load(a));
  for (const e of order) place(e);
  recalcAll();

  // ── 담금질 ──
  const Ls = order.filter((e) => kind[e] === K.L);
  const Hs = order.filter((e) => kind[e] === K.H);
  const Bs = [...Array(E).keys()].filter((e) => kind[e] === K.B && !fixedIdx.has(e));
  let bestH = totH;
  let bestS = totS;
  let bestSlot = slot.slice();
  let bestIdx = hIdx.slice();
  const N = inp.iterations;
  const N1 = inp.phase1 ?? N;
  // 온도: 1단계는 위반 수 단위(0.5 → 0.05), 2단계는 원칙 점수 단위(4 → 0.05). 2026-12-20 실제 자료로 고른 값
  const P1 = [0.5, 0.05];
  const P2 = [4, 0.05];
  const changed: Array<[number, number, 0 | 1]> = []; // [사건, 옛 값, 0=칸 1=타임 안 시간]
  const set = (e: number, v: number, which: 0 | 1) => {
    changed.push([e, which ? hIdx[e] : slot[e], which]);
    if (which) hIdx[e] = v;
    else slot[e] = v;
  };
  /** 지금 slot·hIdx를 칸 이름으로 */
  const layout = (): Layout => {
    const slots: Record<string, string[]> = {};
    const times: Record<string, string[]> = {};
    timeKeys.forEach((key, tk) => (times[key] = timeH[tk].map((e) => slotNames[slot[e]])));
    for (let e = 0; e < E; e++) if (kind[e] !== K.H) (slots[units[evUnit[e]].key] ??= []).push(slotNames[slotOf(e)]);
    for (const u of units) if (u.time && !u.partial) slots[u.key] = times[`${u.grade}|${u.time}`] ?? [];
    return { slots, times };
  };
  /** 가장 좋은 배치를 잠깐 꺼내 칸 이름으로(돌던 배치는 되돌림) */
  const bestLayout = () => {
    const cs = slot.slice();
    const ci = hIdx.slice();
    for (let e = 0; e < E; e++) [slot[e], hIdx[e]] = [bestSlot[e], bestIdx[e]];
    const l = layout();
    for (let e = 0; e < E; e++) [slot[e], hIdx[e]] = [cs[e], ci[e]];
    return l;
  };
  let phase: 1 | 2 = totH > 0 ? 1 : 2;
  let it2 = 0;
  for (let it = 0; phase === 1 || it2 < N; it++) {
    if (phase === 1 && (totH === 0 || it >= N1)) {
      if (totH > 0 && inp.quitIfHard) break;
      phase = 2;
    }
    const pi = phase === 1 ? it : it2++;
    if ((pi & 4095) === 0) {
      onProgress?.({ phase, iter: pi, span: phase === 1 ? N1 : N, total: totH * HARD + totS, best: bestH * HARD + bestS, bestHard: bestH }, bestLayout);
      if (shouldStop?.()) break;
    }
    if (totH === 0 && totS === 0) break;
    const temp = phase === 1 ? HARD * P1[0] * Math.pow(P1[1] / P1[0], it / N1) : P2[0] * Math.pow(P2[1] / P2[0], pi / N);
    clearAff();
    changed.length = 0;
    const r = rand();
    if (r < 0.7 && Ls.length) {
      // 반 수업 옮기기(그 칸에 같은 반 수업이 있으면 맞바꿈)
      const e = Ls[ri(Ls.length)];
      const s = domain[e][ri(domain[e].length)];
      if (s === slot[e]) continue;
      touch(e);
      const other = cL[evClass[e]].find((f) => f !== e && slot[f] === s && inDom[f][slot[e]]);
      if (other !== undefined) {
        touch(other);
        set(other, slot[e], 0);
      }
      set(e, s, 0);
    } else if (r < 0.88 && Hs.length) {
      // 타임 한 시간 옮기기(그 칸에 같은 학년 타임이 있으면 맞바꿈)
      const e = Hs[ri(Hs.length)];
      const s = domain[e][ri(domain[e].length)];
      if (s === slot[e]) continue;
      touch(e);
      const g = timeGrade[evTk[e]];
      const a = slot[e];
      const other = gH[g].find((f) => f !== e && slot[f] === s && inDom[f][a]);
      if (other !== undefined) {
        touch(other);
        set(other, a, 0);
      } else
        // 그 칸에 있던 이 학년 반 수업들을 원래 칸으로 보내 반 겹침을 만들지 않는다
        for (const c of gClasses[g])
          for (const f of cL[c])
            if (slot[f] === s && inDom[f][a]) {
              touch(f);
              set(f, a, 0);
            }
      set(e, s, 0);
    } else if (Bs.length) {
      // 구획: 타임 안에서 몇 번째 시간에 듣는지 바꾸기
      const e = Bs[ri(Bs.length)];
      const H = timeHours[evTk[e]];
      if (H < 2) continue;
      const j = (hIdx[e] + 1 + ri(H - 1)) % H;
      touch(e);
      const other = cB[evClass[e]].find((f) => f !== e && evTk[f] === evTk[e] && hIdx[f] === j);
      if (other !== undefined && fixedIdx.has(other)) continue; // 번호가 정해진 시간과는 맞바꾸지 않음
      if (other !== undefined) {
        touch(other);
        set(other, hIdx[e], 1);
      }
      set(e, j, 1);
    } else continue;
    const dS = newCost() - oldCost();
    const dH = newH - oldH;
    const delta = HARD * dH + (phase === 1 ? 0 : dS);
    if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
      commit();
      totH += dH;
      totS += dS;
      if (totH < bestH || (totH === bestH && totS < bestS)) {
        bestH = totH;
        bestS = totS;
        bestSlot = slot.slice();
        bestIdx = hIdx.slice();
      }
    } else
      for (let i = changed.length - 1; i >= 0; i--) {
        const [e, v, which] = changed[i];
        if (which) hIdx[e] = v;
        else slot[e] = v;
      }
  }
  for (let e = 0; e < E; e++) {
    slot[e] = bestSlot[e];
    hIdx[e] = bestIdx[e];
  }
  recalcAll();
  const hard = totH;

  // ── 결과 ──
  const out: SolveOutput = { ...layout(), hard, soft: totS, ms: Date.now() - t0 };
  const span = phase === 1 ? N1 : N; // 1단계에서 끝났으면(quitIfHard) 1단계로 보고
  onProgress?.({ phase, iter: span, span, total: hard * HARD + totS, best: hard * HARD + totS, bestHard: hard }, () => out);
  return out;
}

/** 계산에 쓴 입력의 지문(입력이 바뀌었는지 보려는 것) */
export function inputSig(inp: Pick<SolveInput, "units" | "st" | "classes">): string {
  // 꺼진 LATE_PRINCIPLES(나중에 생긴 원칙)는 빼서, 그 전에 저장한 결과가 "오래됨"으로 바뀌지 않게
  const principles = Object.fromEntries(Object.entries(inp.st.principles).filter(([k, v]) => v?.on || !LATE_PRINCIPLES.includes(k as PrincipleKey)));
  const txt = JSON.stringify([inp.units.map((u) => [u.key, u.hours, u.band ?? "", u.pin?.join() ?? "", u.hourIdx?.join() ?? "", u.timeHours ?? ""]), inp.st.frame, inp.st.classFixed, inp.st.fixedSpec ?? {}, inp.st.classFixedSpec ?? {}, inp.st.fixedSubjects, inp.st.assign, inp.st.limits, principles, inp.classes, ...(inp.st.limitGroups?.length ? [inp.st.limitGroups] : []), ...(inp.st.sameTime?.length ? [{ sameTime: inp.st.sameTime }] : [])]);
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = (Math.imul(h, 33) ^ txt.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
