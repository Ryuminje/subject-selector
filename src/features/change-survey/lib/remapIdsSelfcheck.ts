// remapIds 자체 검사. 실행: npx jiti src/features/change-survey/lib/remapIdsSelfcheck.ts (가짜 이름만 씀)
import assert from "node:assert/strict";
import type { RosterStudent } from "../../year-data/lib/roster";
import type { ElectiveChange } from "../types";
import { buildIdMap, remapRecords, staleConfirmed, storedIdsOf, type ChangeRecords } from "./remapIds";

const r = (key: string, name: string, ids: RosterStudent["ids"]): RosterStudent => ({ key, cohort: 2025, name, ids, status: "재학" }) as RosterStudent;
const roster = [r("a", "가학생", { 2: "20101", 3: "31001" }), r("b", "나학생", { 2: "20102", 3: "30102" })];
const oldS = [
  { id: "20101", name: "가학생" }, // 명단으로 찾음
  { id: "20102", name: "나학생" }, // 그대로(새 자료에도 20102)
  { id: "20103", name: "다학생" }, // 명단에 없음, 이름 하나 → 이름으로
  { id: "20104", name: "라학생" }, // 동명이인 → 못 찾음
  { id: "20105", name: "마학생" }, // 새 자료에 없음 → 못 찾음
];
const newS = [
  { id: "31001", name: "가학생" },
  { id: "20102", name: "나학생" },
  { id: "30303", name: "다 학생" },
  { id: "30404", name: "라학생" },
  { id: "30405", name: "라학생" },
];
const ch = (studentId: string): ElectiveChange => ({ id: studentId + "x", studentId, studentName: "", beforeSubject: "물리학", afterSubject: "화학" });

const rec: ChangeRecords = {
  electiveChanges: [ch("20101"), ch("20102"), ch("20104")],
  electiveChangesArbitrary: [],
  confirmedLog: { "20103": [{ beforeStr: "물리학(A)", afterStr: "화학(B)" }], "30303": [{ beforeStr: "x", afterStr: "y" }] },
  confirmedBaseSchedules: { "20103": { A: "화학" }, "20105": { A: "물리학" } },
  confirmHistory: [{ electiveChanges: [ch("20101")], electiveChangesArbitrary: [], confirmedLog: {}, confirmedBaseSchedules: { "20101": { A: "물리학" } } }],
};

const { map, missing } = buildIdMap(storedIdsOf(rec), oldS, newS, roster);
assert.equal(map.get("20101"), "31001"); // 명단
assert.equal(map.has("20102"), false); // 그대로
assert.equal(map.get("20103"), "30303"); // 이름(공백 무시)
assert.deepEqual(missing.sort(), ["20104 라학생", "20105 마학생"]);

const out = remapRecords(rec, map);
assert.deepEqual(out.electiveChanges.map((c) => c.studentId), ["31001", "20102", "20104"]);
assert.equal(out.confirmedLog["30303"].length, 2); // 새 학번에 있던 기록에 이어 붙음
assert.equal(out.confirmedLog["20103"], undefined);
assert.deepEqual(out.confirmedBaseSchedules["30303"], { A: "화학" });
assert.deepEqual(out.confirmedBaseSchedules["20105"], { A: "물리학" }); // 못 찾은 건 그대로
assert.equal(out.confirmHistory[0].electiveChanges[0].studentId, "31001");
assert.deepEqual(Object.keys(out.confirmHistory[0].confirmedBaseSchedules), ["31001"]);
assert.equal(rec.electiveChanges[0].studentId, "20101"); // 원본은 안 바뀜

const tt = { A: { "3-1": { subject: "화학", teacher: "" } }, B: { "3-2": { subject: "물리학", teacher: "" } } };
assert.deepEqual(staleConfirmed({ x: { A: "화학", B: "물리학" }, y: { A: "물리학" } }, tt), ["y"]);

console.log("remapIds selfcheck ok");
