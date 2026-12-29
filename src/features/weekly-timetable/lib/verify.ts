// 배치 결과 검사기 — 계산기(solver.ts)와 따로 만든 코드로, 수업 목록과 결과 칸만 보고 다시 셉니다.
// 계산기가 "위반 0"이라고 해도 이 검사기가 다르게 세면 계산기 쪽 버그입니다.

import { fixedAllows, fixedOf, frameSlots, limitOf, notClassVisit, PRINCIPLES, principlesFor, sameTimeKey, specLabel, specOf, type Grade, type PrincipleKey, type Unit, type WeeklyYearState } from "../types";
import type { Issue } from "./units";

export interface VerifyResult {
  hard: Issue[];
  /** 원칙별 어긋남 + sameTime: "되도록" 중복 금지 묶음을 넘긴 칸 */
  soft: Record<PrincipleKey | "sameTime", string[]>;
  /** 반 "1-3" → 칸 → 수업들(선택 타임은 "A타임" 한 줄, 그 안 구획 과목은 "·체육") */
  byClass: Record<string, Record<string, string[]>>;
  /** 교사 → 칸 → 수업들 */
  byTeacher: Record<string, Record<string, string[]>>;
}

type St = Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "fixedSubjects" | "assign" | "limits" | "limitGroups" | "sameTime" | "principles">;

export function verify(units: Unit[], st: St, classes: Record<Grade, number>, slots: Record<string, string[]>, times: Record<string, string[]>): VerifyResult {
  const hard: Issue[] = [];
  const soft = { ...Object.fromEntries(PRINCIPLES.map((p) => [p.key, [] as string[]])), sameTime: [] as string[] } as VerifyResult["soft"];
  const all = frameSlots(st.frame);
  const days = st.frame.days;
  const dayOf = (s: string) => days.find((d) => s.startsWith(d))!;
  const perOf = (s: string) => Number(s.slice(dayOf(s).length));
  const add = (m: Record<string, Record<string, string[]>>, a: string, s: string, v: string) => ((m[a] ??= {})[s] ??= []).push(v);
  const byClass: VerifyResult["byClass"] = {};
  const byTeacher: VerifyResult["byTeacher"] = {};
  const subjOfClass: Record<string, Record<string, string[]>> = {}; // 반 → 칸 → 과목(원칙 셈용)

  // 시수만큼 놓였는지
  for (const u of units) {
    const got = slots[u.key]?.length ?? 0;
    if (got !== u.hours) hard.push({ level: "불가", text: `${u.grade}학년 ${u.subject} ${u.target}: ${u.hours}시간 중 ${got}시간만 놓임` });
    for (const s of u.pin ?? []) if (!(slots[u.key] ?? []).includes(s)) hard.push({ level: "불가", text: `${u.target}반 ${u.subject}: 지정한 고정 칸 ${s}에 없음` });
  }

  // 반: 반 수업 + 그 학년 타임(타임 하나 = 한 줄)
  const gradesWithClasses = new Set(units.filter((u) => u.cls).map((u) => u.grade));
  for (const [key, ss] of Object.entries(times)) {
    const [g, T] = key.split("|");
    const grade = Number(g) as Grade;
    for (let k = 1; k <= classes[grade]; k++) {
      const fixed = fixedOf(st, grade, k);
      for (const s of ss) {
        if (gradesWithClasses.has(grade)) add(byClass, `${grade}-${k}`, s, `${T}타임`);
        if (fixed.includes(s)) hard.push({ level: "불가", text: `${grade}학년 ${T}타임이 ${grade}-${k}반 고정 칸 ${s}에 놓임` });
      }
    }
  }
  for (const u of units.filter((u) => u.cls)) {
    const c = `${u.grade}-${u.cls}`;
    for (const s of slots[u.key] ?? []) {
      ((subjOfClass[c] ??= {})[s] ??= []).push(u.subject);
      if (u.band) {
        if (!(times[`${u.grade}|${u.band}`] ?? []).includes(s)) hard.push({ level: "불가", text: `${c}반 ${u.subject}(구획)이 ${u.band}타임 밖 ${s}에 놓임` });
        add(byClass, c, s, `·${u.subject}`);
      } else {
        add(byClass, c, s, u.subject);
        if (fixedOf(st, u.grade, u.cls!).includes(s) && !fixedAllows(st, u.grade, u.cls!, s, u.subject))
          hard.push({ level: "불가", text: `${c}반 ${u.subject}이 고정 칸 ${s}(${specLabel(specOf(st, u.grade, u.cls!, s))})에 놓임` });
      }
    }
  }
  for (const [c, m] of Object.entries(byClass))
    for (const [s, v] of Object.entries(m)) {
      const main = v.filter((x) => !x.startsWith("·"));
      if (main.length > 1) hard.push({ level: "불가", text: `${c}반 ${s}: ${main.join("·")} 겹침` });
      const band = v.filter((x) => x.startsWith("·"));
      if (band.length > 1) hard.push({ level: "불가", text: `${c}반 ${s}: 구획 ${band.map((x) => x.slice(1)).join("·")} 겹침` });
    }

  // 선택 타임의 칸(교실): 분담 수업은 타임 안에서, 같은 칸 안에서 겹치지 않게
  const byCol: Record<string, Record<string, string[]>> = {};
  for (const u of units.filter((u) => u.time)) {
    const ts = times[`${u.grade}|${u.time}`] ?? [];
    // 시간 번호(A1·A2)가 정해진 수업: times 의 순서 = 타임 안 시간 번호
    const want = u.hourIdx?.map((i) => ts[i]);
    for (const s of slots[u.key] ?? []) {
      if (!ts.includes(s)) hard.push({ level: "불가", text: `${u.grade}학년 ${u.subject} ${u.target}이 ${u.time}타임 밖 ${s}에 놓임` });
      else if (want && !want.includes(s)) hard.push({ level: "불가", text: `${u.grade}학년 ${u.subject} ${u.target}이 ${u.hourIdx!.map((i) => `${u.time}${i + 1}`).join("·")}이 아닌 ${s}에 놓임` });
      add(byCol, `${u.grade}학년 ${u.time}·${u.col}`, s, u.subject);
    }
  }
  for (const [c, m] of Object.entries(byCol))
    for (const [s, v] of Object.entries(m)) if (v.length > 1) hard.push({ level: "불가", text: `${c} ${s}: ${v.join("·")} 겹침` });

  // 교사
  for (const u of units) {
    const t = st.assign[u.key]?.trim();
    if (!t) continue;
    for (const s of slots[u.key] ?? []) add(byTeacher, t, s, `${u.subject} ${u.target}`);
  }
  for (const [t, m] of Object.entries(byTeacher)) {
    const lim = limitOf(st, t);
    const perDay = new Map<string, number>();
    for (const [s, v] of Object.entries(m)) {
      if (v.length > 1) hard.push({ level: "불가", text: `${t} ${s}: ${v.join(", ")} 겹침` });
      if (lim?.blocked.includes(s)) hard.push({ level: "불가", text: `${t} ${s}: 수업 불가 칸에 ${v.join(", ")}` });
      perDay.set(dayOf(s), (perDay.get(dayOf(s)) ?? 0) + v.length);
    }
    if (lim?.maxPerDay) for (const [d, n] of perDay) if (n > lim.maxPerDay) hard.push({ level: "불가", text: `${t} ${d}요일 ${n}시간 > 하루 최대 ${lim.maxPerDay}` });
  }

  // 교과 같은 시간 중복 금지: 칸마다 묶음 과목이 놓인 시간 수(나누지 않은 선택 칸은 타임 시간마다 1)
  for (const g of st.sameTime ?? []) {
    const members = new Set(g.subjects);
    const at = new Map<string, string[]>();
    for (const u of units)
      if (u.kind !== "공강" && members.has(sameTimeKey(u.grade, u.subject)))
        for (const s of slots[u.key] ?? []) at.set(s, [...(at.get(s) ?? []), `${u.subject} ${u.target}`]);
    for (const s of all) {
      const v = at.get(s) ?? [];
      if (v.length <= g.cap) continue;
      const text = `'${g.name}' ${s}: ${v.length}반 > 같은 시간 ${g.cap}반까지 (${v.join(", ")})`;
      if (g.must) hard.push({ level: "불가", text });
      else soft.sameTime.push(text);
    }
  }

  // 원칙(켜진 것만). '반드시'로 켠 것은 원칙이 아니라 위반으로
  const on = (k: PrincipleKey) => st.principles[k]?.on;
  const must = (k: PrincipleKey, out: string[]) => {
    if (!st.principles[k]?.on || !st.principles[k]?.must) return;
    const label = principlesFor(st.principles).find((p) => p.key === k)!.label;
    hard.push(...out.map((t) => ({ level: "불가" as const, text: `${t} (반드시: ${label})` })));
    out.length = 0;
  };
  const longRuns = (busy: Set<string>, who: string, out: string[], breakLunch = false, len = 3) => {
    for (const d of days) {
      const ds = all.filter((x) => dayOf(x) === d);
      let run: string[] = [];
      ds.forEach((s, i) => {
        if (breakLunch && perOf(s) === st.frame.lunchAfter + 1 && run.length) {
          if (run.length >= len) out.push(`${who} ${run[0]}~${run.at(-1)} ${run.length}시간 연속`);
          run = [];
        }
        if (busy.has(s)) run.push(s);
        if (!busy.has(s) || i === ds.length - 1) {
          if (run.length >= len) out.push(`${who} ${run[0]}~${run.at(-1)} ${run.length}시간 연속`);
          run = [];
        }
      });
    }
  };
  if (on("noTriple")) for (const [t, m] of Object.entries(byTeacher)) if (!limitOf(st, t)?.runsOk) longRuns(new Set(Object.keys(m)), t, soft.noTriple, !!st.principles.noTriple.breakLunch);
  if (on("noQuad")) for (const [t, m] of Object.entries(byTeacher)) if (!limitOf(st, t)?.runsOk) longRuns(new Set(Object.keys(m)), t, soft.noQuad, !!st.principles.noQuad.breakLunch, 4);
  if (on("firstPeriod")) {
    const n = st.principles.firstPeriod.n ?? 3;
    for (const [t, m] of Object.entries(byTeacher)) {
      const k = Object.keys(m).filter((s) => perOf(s) === 1).length;
      if (k >= n) soft.firstPeriod.push(`${t} 1교시 주 ${k}번(${n}번 이상)`);
    }
  }
  if (on("lunchJoin")) {
    const n = st.principles.lunchJoin.n ?? 3;
    const L = st.frame.lunchAfter;
    for (const [t, m] of Object.entries(byTeacher)) {
      const ds = days.filter((d) => m[`${d}${L}`] && m[`${d}${L + 1}`]);
      if (ds.length >= n) soft.lunchJoin.push(`${t} 점심 앞뒤(${L}·${L + 1}교시) 연속 주 ${ds.length}일(${ds.join("·")}, ${n}일 이상)`);
    }
  }
  if (on("teacherMaxDay")) {
    const n = st.principles.teacherMaxDay.n ?? 99;
    for (const [t, m] of Object.entries(byTeacher)) {
      if (limitOf(st, t)?.maxPerDay) continue; // 교사마다 정한 최대는 위에서 반드시로 셈
      const perDay = new Map<string, number>();
      for (const [s, v] of Object.entries(m)) perDay.set(dayOf(s), (perDay.get(dayOf(s)) ?? 0) + v.length);
      for (const [d, k] of perDay) if (k > n) soft.teacherMaxDay.push(`${t} ${d}요일 ${k}시간(하루 ${n}시간 넘음)`);
    }
  }
  if (on("teacherClassOnce")) {
    const seen = new Map<string, number>();
    for (const u of units.filter((u) => u.cls && !notClassVisit(u.subject))) {
      const t = st.assign[u.key]?.trim();
      if (!t) continue;
      for (const s of slots[u.key] ?? []) {
        const k = `${t}|${dayOf(s)}|${u.grade}-${u.cls}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
    }
    for (const [k, n] of seen)
      if (n > 1) {
        const [t, d, c] = k.split("|");
        soft.teacherClassOnce.push(`${t} ${d}요일 ${c}반 ${n}번`);
      }
  }
  if (on("classSubjectOnce"))
    for (const [c, m] of Object.entries(subjOfClass)) {
      const seen = new Map<string, number>();
      for (const [s, subs] of Object.entries(m)) for (const sub of subs) seen.set(`${dayOf(s)}|${sub}`, (seen.get(`${dayOf(s)}|${sub}`) ?? 0) + 1);
      for (const [k, n] of seen) if (n > 1) soft.classSubjectOnce.push(`${c}반 ${k.split("|")[0]}요일 ${k.split("|")[1]} ${n}번`);
    }
  if (on("timeOnce"))
    for (const [key, ss] of Object.entries(times)) {
      const seen = new Map<string, number>();
      ss.forEach((s) => seen.set(dayOf(s), (seen.get(dayOf(s)) ?? 0) + 1));
      for (const [d, n] of seen) if (n > 1) soft.timeOnce.push(`${key.replace("|", "학년 ")}타임 ${d}요일 ${n}번`);
    }
  if (on("amPm")) {
    const am = (s: string) => perOf(s) <= st.frame.lunchAfter;
    for (const [key, ss] of Object.entries(times)) if (ss.length >= 2 && (ss.every(am) || !ss.some(am))) soft.amPm.push(`${key.replace("|", "학년 ")}타임 ${ss.every(am) ? "오전" : "오후"}에만`);
    for (const u of units.filter((u) => u.cls && !u.band && u.hours >= 3)) {
      const ss = slots[u.key] ?? [];
      if (ss.length && (ss.every(am) || !ss.some(am))) soft.amPm.push(`${u.target}반 ${u.subject} ${ss.every(am) ? "오전" : "오후"}에만`);
    }
  }
  if (on("noClump"))
    for (const g of [1, 2, 3] as Grade[]) {
      // 옮길 수 있는 반 수업이 없는 학년(모든 칸이 타임·고정)은 세지 않음
      if (!units.some((u) => u.grade === g && u.cls && !u.band && (u.pin?.length ?? 0) < u.hours)) continue;
      const busy = new Set(Object.entries(times).filter(([k]) => k.startsWith(`${g}|`)).flatMap(([, ss]) => ss));
      if (busy.size) longRuns(busy, `${g}학년 이동수업`, soft.noClump);
    }
  for (const p of PRINCIPLES) must(p.key, soft[p.key]);

  return { hard, soft, byClass, byTeacher };
}
