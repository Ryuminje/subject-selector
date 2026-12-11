// 배치 결과 검사기 — 계산기(solver.ts)와 따로 만든 코드로, 수업 목록과 결과 칸만 보고 다시 셉니다.
// 계산기가 "위반 0"이라고 해도 이 검사기가 다르게 세면 계산기 쪽 버그입니다.

import { fixedAllows, fixedOf, frameSlots, PRINCIPLES, specLabel, specOf, type Grade, type PrincipleKey, type Unit, type WeeklyYearState } from "../types";
import type { Issue } from "./units";

export interface VerifyResult {
  hard: Issue[];
  soft: Record<PrincipleKey, string[]>;
  /** 반 "1-3" → 칸 → 수업들(선택 타임은 "A타임" 한 줄, 그 안 구획 과목은 "·체육") */
  byClass: Record<string, Record<string, string[]>>;
  /** 교사 → 칸 → 수업들 */
  byTeacher: Record<string, Record<string, string[]>>;
}

type St = Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "fixedSubjects" | "assign" | "limits" | "principles">;

export function verify(units: Unit[], st: St, classes: Record<Grade, number>, slots: Record<string, string[]>, times: Record<string, string[]>): VerifyResult {
  const hard: Issue[] = [];
  const soft = Object.fromEntries(PRINCIPLES.map((p) => [p.key, [] as string[]])) as Record<PrincipleKey, string[]>;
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

  // 교사
  for (const u of units) {
    const t = st.assign[u.key]?.trim();
    if (!t) continue;
    for (const s of slots[u.key] ?? []) add(byTeacher, t, s, `${u.subject} ${u.target}`);
  }
  for (const [t, m] of Object.entries(byTeacher)) {
    const lim = st.limits[t];
    const perDay = new Map<string, number>();
    for (const [s, v] of Object.entries(m)) {
      if (v.length > 1) hard.push({ level: "불가", text: `${t} ${s}: ${v.join(", ")} 겹침` });
      if (lim?.blocked.includes(s)) hard.push({ level: "불가", text: `${t} ${s}: 수업 불가 칸에 ${v.join(", ")}` });
      perDay.set(dayOf(s), (perDay.get(dayOf(s)) ?? 0) + v.length);
    }
    if (lim?.maxPerDay) for (const [d, n] of perDay) if (n > lim.maxPerDay) hard.push({ level: "불가", text: `${t} ${d}요일 ${n}시간 > 하루 최대 ${lim.maxPerDay}` });
  }

  // 원칙(켜진 것만)
  const on = (k: PrincipleKey) => st.principles[k]?.on;
  const longRuns = (busy: Set<string>, who: string, out: string[]) => {
    for (const d of days) {
      const ds = all.filter((x) => dayOf(x) === d);
      let run: string[] = [];
      ds.forEach((s, i) => {
        if (busy.has(s)) run.push(s);
        if (!busy.has(s) || i === ds.length - 1) {
          if (run.length >= 3) out.push(`${who} ${run[0]}~${run.at(-1)} ${run.length}시간 연속`);
          run = [];
        }
      });
    }
  };
  if (on("noTriple")) for (const [t, m] of Object.entries(byTeacher)) longRuns(new Set(Object.keys(m)), t, soft.noTriple);
  if (on("teacherClassOnce")) {
    const seen = new Map<string, number>();
    for (const u of units.filter((u) => u.cls)) {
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
      const busy = new Set(Object.entries(times).filter(([k]) => k.startsWith(`${g}|`)).flatMap(([, ss]) => ss));
      if (busy.size) longRuns(busy, `${g}학년 이동수업`, soft.noClump);
    }

  return { hard, soft, byClass, byTeacher };
}
