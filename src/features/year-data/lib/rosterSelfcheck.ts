// 학생 명단 누적·학번 수정 자체 확인. 실행: npx jiti src/features/year-data/lib/rosterSelfcheck.ts
// 가상의 학생(가·나·다…)만 씀 — 실제 학생 정보 없음.

import assert from "node:assert/strict";
import { editStudent, mergeRoster, type RosterStudent } from "./roster";

const st = (key: string, cohort: number, name: string, ids: RosterStudent["ids"], status: RosterStudent["status"] = "재학"): RosterStudent =>
  ({ key, cohort, name, ids, status });
const row = (oldId: string, newId: string, name: string) => ({ oldId, newId, name });
const byKey = (r: RosterStudent[], k: string) => r.find((s) => s.key === k)!;

// 1) 정상 누적: 2027 작업 10101→20105, 2028 작업 20105→30107 → 한 학생
{
  const a = mergeRoster([], [row("10101", "20105", "가")], 2027);
  const b = mergeRoster(a.roster, [row("20105", "30107", "가")], 2028);
  assert.equal(b.roster.length, 1);
  assert.deepEqual(b.roster[0].ids, { 1: "10101", 2: "20105", 3: "30107" });
  assert.equal(b.changed.length, 0);
}

// 2) 지난해 진급학번(20105)이 실제(20109)와 다름 → 이름으로 같은 학생, 2학년 학번 교체
{
  const a = mergeRoster([], [row("10101", "20105", "가")], 2027);
  const b = mergeRoster(a.roster, [row("20109", "30107", "가")], 2028);
  assert.equal(b.roster.length, 1);
  assert.deepEqual(b.roster[0].ids, { 1: "10101", 2: "20109", 3: "30107" });
  assert.deepEqual(b.changed, [{ name: "가", grade: 2, from: "20105", to: "20109" }]);
}

// 3) 현 3학년 학번만 고쳐 다시 올림 → 1·2학년 기록·상태 유지, 3학년만 교체
{
  const base = [st("a", 2024, "가", { 1: "10101", 2: "20101", 3: "30101" }, "전입")];
  const m = mergeRoster(base, [row("30215", "", "가")], 2027);
  assert.equal(m.roster.length, 1);
  assert.deepEqual(m.roster[0].ids, { 1: "10101", 2: "20101", 3: "30215" });
  assert.equal(m.roster[0].status, "전입");
  assert.equal(m.roster[0].key, "a");
}

// 4) 작업 학년도를 안 바꾸고 다음 해 명단을 올림 → 다른 입학년도 학생 이름을 덮어쓰지 않고 conflicts
{
  const base = mergeRoster([], [row("10101", "20105", "가"), row("20105", "30101", "나")], 2027).roster;
  const m = mergeRoster(base, [row("20105", "30107", "가")], 2027);
  const na = m.roster.find((s) => s.cohort === 2025)!;
  assert.equal(na.name, "나");
  assert.deepEqual(na.ids, { 2: "20105", 3: "30101" });
  assert.equal(m.conflicts.length, 1);
  assert.equal(m.conflicts[0].rosterName, "나");
}

// 5) 이전학번 칸에 1학년 학번을 잘못 넣음 → 같은 번호 현 1학년 학생을 망가뜨리지 않음
{
  const base = [st("a", 2024, "가", { 1: "10101", 2: "20101", 3: "30101" }), st("c", 2026, "다", { 1: "10101" })];
  const m = mergeRoster(base, [row("10101", "30215", "가")], 2027);
  assert.deepEqual(byKey(m.roster, "c"), base[1]);
  assert.deepEqual(byKey(m.roster, "a").ids, base[0].ids);
  assert.equal(m.conflicts.length, 1);
}

// 6) 동명이인: 명단에 같은 이름 둘 → 짐작하지 않고 새 학생 + ambiguous
{
  const base = [st("a", 2024, "가", { 3: "30101" }), st("b", 2024, "가", { 3: "30202" })];
  const m = mergeRoster(base, [row("30215", "", "가")], 2027);
  assert.equal(m.roster.length, 3);
  assert.equal(m.ambiguous.length, 1);
  assert.equal(byKey(m.roster, "a").ids[3], "30101");
}

// 7) 한 파일 안의 동명이인(둘 다 새 학생) → 한 사람으로 합치지 않음
{
  const m = mergeRoster([], [row("10101", "", "가"), row("10202", "", "가")], 2027);
  assert.equal(m.roster.length, 2);
  assert.equal(m.changed.length, 0);
}

// 8) 학번 칸이 빈 학생은 예전처럼 이름으로 채움(진급학번 없이 올렸던 해)
{
  const base = [st("a", 2025, "가", { 2: "20101" })];
  const m = mergeRoster(base, [row("20101", "30105", "가")], 2027);
  assert.deepEqual(m.roster[0].ids, { 2: "20101", 3: "30105" });
}

// 9) 표에서 직접 고치기
{
  const base = [st("a", 2024, "가", { 1: "10101", 2: "20101", 3: "30101" }, "전입"), st("b", 2024, "나", { 3: "30102" })];
  const ok = editStudent(base, "a", { name: " 가 ", ids: { 1: "10101", 2: "20101", 3: "30215" } });
  assert.equal(ok.error, undefined);
  assert.deepEqual(byKey(ok.roster, "a"), { key: "a", cohort: 2024, name: "가", ids: { 1: "10101", 2: "20101", 3: "30215" }, status: "전입" });
  assert.match(editStudent(base, "a", { name: "가", ids: { 3: "30102" } }).error ?? "", /이미 있는/);
  assert.match(editStudent(base, "a", { name: "가", ids: { 3: "20215" } }).error ?? "", /3\(으\)로 시작/);
  assert.match(editStudent(base, "a", { name: "가", ids: { 3: "302" } }).error ?? "", /4자리/);
  assert.match(editStudent(base, "a", { name: " ", ids: {} }).error ?? "", /이름/);
  // 빈 칸은 지움
  assert.deepEqual(byKey(editStudent(base, "a", { name: "가", ids: { 3: "30101" } }).roster, "a").ids, { 3: "30101" });
}

console.log("roster selfcheck ok");
