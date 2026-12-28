// ⑦ 배치 결과를 손으로 바꾸기 — 누른 수업(한 시간)을 어디로 옮길 수 있는지 후보를 만들고,
// 후보마다 결과에 미리 적용해 독립 검사기(verify)로 다시 세어 새 위반·원칙 변화를 붙인다.
// 수업 종류: L 반 수업 한 시간 / B 구획 수업 한 시간(그 타임 안에서만) / T 학년 선택 타임 한 시간(학년 전체가 같이 움직임).

import { PRINCIPLES, SAME_TIME_WEIGHT, frameSlots, principleScore, type Grade, type Placement, type PrincipleKey, type Unit } from "../types";
import { verify } from "./verify";

type St = Parameters<typeof verify>[1];
export type Res = Pick<Placement, "slots" | "times">;
export type Picked = { kind: "L" | "B"; key: string; slot: string } | { kind: "T"; grade: Grade; time: string; slot: string };

export interface Line {
  label: string;
  sub?: string; // 아래 작은 글씨(교사 등)
  locked?: boolean; // 고정 칸 내용으로 자리가 정해진 시간(공강·과목 지정) — 누를 수 없음
  pick: Picked;
}
export interface Change {
  who: string; // 교사(없으면 "(교사 없음)")
  what: string; // "국어 1-3"
  from: string;
  to: string;
}
export interface Candidate {
  to: string;
  label: string;
  next: Res;
  changes: Change[];
  newHard: string[]; // 이 바꾸기로 새로 생기는 위반
  soft: Partial<Record<PrincipleKey | "sameTime", number>>; // 원칙별(+중복 금지) 어긋남 수 변화(0 아닌 것만)
  softDelta: number; // 중요도를 곱한 합(음수 = 좋아짐)
}

export const samePick = (a: Picked | null, b: Picked) =>
  !!a && a.kind === b.kind && a.slot === b.slot && (a.kind === "T" ? b.kind === "T" && a.grade === b.grade && a.time === b.time : b.kind !== "T" && a.key === b.key);

const has = (res: Res, u: Unit, s: string) => (res.slots[u.key] ?? []).includes(s);
const ro = (s: string) => s + (/[360]$/.test(s) ? "으로" : "로"); // 칸 이름 끝 숫자 읽기(삼·육·영)에 맞춘 조사

/** 반별(name "1-3")·교사별(name 교사) 표의 칸마다 누를 수 있는 줄 */
export function cellsFor(units: Unit[], st: St, res: Res, view: "class" | "teacher", name: string): Record<string, Line[]> {
  const out: Record<string, Line[]> = {};
  const push = (s: string, l: Line) => (out[s] ??= []).push(l);
  const teacher = (u: Unit) => st.assign[u.key]?.trim() ?? "";
  if (view === "class") {
    const [g, k] = name.split("-").map(Number);
    const mine = units.filter((u) => u.grade === g && u.cls === k);
    // 이 반이 구획을 듣는 칸에는 타임 이름 대신 그 시간 구획 과목 하나만(예: 체육/진로 → 그 칸은 체육 또는 진로)
    const bandAt = new Set(mine.filter((u) => u.band).flatMap((u) => res.slots[u.key] ?? []));
    for (const [key, ss] of Object.entries(res.times)) {
      const [gg, T] = key.split("|");
      if (Number(gg) === g) for (const s of ss) if (!bandAt.has(s)) push(s, { label: `${T}타임`, pick: { kind: "T", grade: g as Grade, time: T, slot: s } });
    }
    for (const u of mine) for (const s of res.slots[u.key] ?? []) push(s, { label: u.subject, sub: teacher(u), pick: { kind: u.band ? "B" : "L", key: u.key, slot: s }, locked: u.pin?.includes(s) });
  } else
    for (const u of units)
      if (teacher(u) === name)
        for (const s of res.slots[u.key] ?? [])
          push(s, { label: `${u.subject} ${u.target}`, locked: u.pin?.includes(s), pick: u.kind === "선택" ? { kind: "T", grade: u.grade, time: u.time!, slot: s } : { kind: u.band ? "B" : "L", key: u.key, slot: s } });
  return out;
}

export function pickLabel(units: Unit[], st: St, p: Picked): string {
  if (p.kind === "T") return `${p.grade}학년 ${p.time}타임 ${p.slot} (선택과목 이동수업 — 학년 전체가 같이 움직임)`;
  const u = units.find((x) => x.key === p.key)!;
  return `${u.subject} ${u.target} ${p.slot} (${st.assign[u.key]?.trim() || "교사 없음"})${p.kind === "B" ? ` — ${u.band}타임 안에서만` : ""}`;
}

export function candidates(units: Unit[], st: St, classes: Record<Grade, number>, res: Res, p: Picked): Candidate[] {
  const all = frameSlots(st.frame);
  const base = verify(units, st, classes, res.slots, res.times);
  const baseHard = new Set(base.hard.map((i) => i.text));
  const teacher = (u: Unit) => st.assign[u.key]?.trim() || "(교사 없음)";
  const out: Candidate[] = [];

  const tryMove = (to: string, label: string, moves: [Unit, string, string][], timeMoves: [string, string, string][] = []) => {
    const slots = { ...res.slots };
    const times = { ...res.times };
    const rep = (arr: string[], a: string, b: string) => {
      const c = arr.slice();
      const i = c.indexOf(a);
      if (i >= 0) c[i] = b;
      return c;
    };
    for (const [u, a, b] of moves) slots[u.key] = rep(slots[u.key] ?? [], a, b);
    for (const [k, a, b] of timeMoves) times[k] = rep(times[k] ?? [], a, b);
    const v = verify(units, st, classes, slots, times);
    const soft: Candidate["soft"] = {};
    let softDelta = 0;
    for (const pr of PRINCIPLES) {
      const d = v.soft[pr.key].length - base.soft[pr.key].length;
      if (d) {
        soft[pr.key] = d;
        softDelta += d * principleScore(st.principles[pr.key]);
      }
    }
    const dq = v.soft.sameTime.length - base.soft.sameTime.length;
    if (dq) {
      soft.sameTime = dq;
      softDelta += dq * SAME_TIME_WEIGHT;
    }
    out.push({
      to,
      label,
      next: { slots, times },
      changes: moves.map(([u, a, b]) => ({ who: teacher(u), what: `${u.subject} ${u.target}`, from: a, to: b })),
      newHard: v.hard.map((i) => i.text).filter((t) => !baseHard.has(t)),
      soft,
      softDelta,
    });
  };

  if (p.kind === "L" || p.kind === "B") {
    const u = units.find((x) => x.key === p.key)!;
    const g = u.grade;
    const mates = units.filter((v) => v.grade === g && v.cls === u.cls && v.band === u.band); // 같은 반, 같은 종류(반 수업끼리 / 같은 타임 구획끼리)
    const targets =
      p.kind === "B"
        ? (res.times[`${g}|${u.band}`] ?? [])
        : (() => {
            const inTimes = new Set(Object.entries(res.times).filter(([k]) => k.startsWith(`${g}|`)).flatMap(([, ss]) => ss));
            return all.filter((s) => !inTimes.has(s)); // 그 학년 타임 칸은 반 전체가 이동수업
          })();
    for (const s of targets) {
      if (s === p.slot) continue;
      const vs = mates.filter((v) => has(res, v, s));
      if (!vs.length) tryMove(s, `${s} 빈 칸으로 옮기기`, [[u, p.slot, s]]);
      else if (vs.length === 1 && vs[0].key !== u.key && !vs[0].pin?.includes(s)) tryMove(s, `${s} ${vs[0].subject}(${teacher(vs[0])}) 수업과 맞바꾸기`, [[u, p.slot, s], [vs[0], s, p.slot]]);
    }
  } else {
    const { grade: g, time: T, slot: a } = p as Extract<Picked, { kind: "T" }>;
    const key = `${g}|${T}`;
    const withTime = (time: string, s: string) => units.filter((v) => v.grade === g && ((v.kind === "선택" && v.time === time) || v.band === time) && has(res, v, s));
    for (const s of all) {
      if ((res.times[key] ?? []).includes(s)) continue;
      const mv: [Unit, string, string][] = withTime(T, a).map((v) => [v, a, s]);
      const other = Object.entries(res.times).find(([k, ss]) => k.startsWith(`${g}|`) && ss.includes(s))?.[0];
      if (other) {
        const T2 = other.split("|")[1];
        mv.push(...withTime(T2, s).map((v): [Unit, string, string] => [v, s, a]));
        tryMove(s, `${s} ${T2}타임과 맞바꾸기`, mv, [[key, a, s], [other, s, a]]);
      } else {
        const displaced = units.filter((v) => v.grade === g && v.cls && !v.band && has(res, v, s));
        if (displaced.some((v) => v.pin?.includes(s))) continue; // 공강·과목 지정 시간은 움직이지 않음
        mv.push(...displaced.map((v): [Unit, string, string] => [v, s, a]));
        tryMove(s, displaced.length ? `${ro(s)} 옮기기 — 그 칸의 ${g}학년 반 수업 ${displaced.length}개는 ${ro(a)}` : `${ro(s)} 옮기기`, mv, [[key, a, s]]);
      }
    }
  }
  return out.sort((x, y) => Number(x.newHard.length > 0) - Number(y.newHard.length > 0) || x.softDelta - y.softDelta || all.indexOf(x.to) - all.indexOf(y.to));
}
