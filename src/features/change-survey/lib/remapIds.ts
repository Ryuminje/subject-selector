// 학생 자료를 다시 받았을 때(타임 배정에서 다시 보내기·1단계 파일 다시 올리기) 저장된 신청·확정 기록의 학번을
// 새 자료의 학번으로 옮긴다. 신청·확정은 "그때 파일에 있던 학번" 하나로만 학생을 찾으므로, 진급 등으로 학번이 바뀐
// 자료가 들어오면 옮기지 않는 한 "학생을 찾을 수 없음"이 되고 확정한 변경이 결과에서 빠진다.

import type { RosterStudent } from "../../year-data/lib/roster";
import type { ElectiveChange, TimetableGradeData } from "../types";
import { allIdsOf } from "./semester";
import { sameSubject } from "./subjectMatch";

type Who = { id: string; name: string };
type Log = Record<string, unknown[]>;
type Schedules = Record<string, Record<string, string>>;

const normName = (s: string) => String(s ?? "").replace(/\s+/g, "");

/**
 * 저장된 학번 → 새 자료의 학번. 새 자료에 그대로 있으면 넣지 않는다.
 * 1) 기초자료 명단(그 입학년도만)에서 같은 학생의 다른 학번 중 새 자료에 있는 것
 * 2) 명단에 없으면 옛 자료의 이름으로 — 새 자료에 같은 이름이 딱 한 명일 때만(동명이인은 짐작하지 않음)
 * 못 찾은 학번은 missing(이름을 알면 "학번 이름").
 */
export function buildIdMap(storedIds: string[], oldStudents: Who[], newStudents: Who[], cohortRoster: RosterStudent[]): { map: Map<string, string>; missing: string[] } {
  const newIds = new Set(newStudents.map((s) => String(s.id)));
  const oldName = new Map(oldStudents.map((s) => [String(s.id), s.name]));
  const map = new Map<string, string>();
  const missing: string[] = [];
  for (const id of new Set(storedIds.map(String).filter(Boolean))) {
    if (newIds.has(id)) continue;
    const viaRoster = allIdsOf(id, cohortRoster).find((x) => newIds.has(x));
    if (viaRoster) {
      map.set(id, viaRoster);
      continue;
    }
    const name = oldName.get(id);
    const same = name ? newStudents.filter((s) => normName(s.name) === normName(name)) : [];
    if (same.length === 1) map.set(id, String(same[0].id));
    else missing.push(name ? `${id} ${name}` : id);
  }
  return { map, missing };
}

export const remapChanges = (list: ElectiveChange[], map: Map<string, string>): ElectiveChange[] =>
  list.map((c) => (map.has(String(c.studentId)) ? { ...c, studentId: map.get(String(c.studentId))! } : c));

/** 확정 로그: 새 학번에 이미 기록이 있으면 이어 붙인다 */
export function remapLog<T extends Log>(log: T, map: Map<string, string>): T {
  const out: Log = {};
  for (const [id, entries] of Object.entries(log)) {
    const to = map.get(id) ?? id;
    out[to] = [...(out[to] ?? []), ...entries];
  }
  return out as T;
}

/** 확정 시간표: 새 학번에 이미 확정본이 있으면 그것을 둔다 */
export function remapSchedules(s: Schedules, map: Map<string, string>): Schedules {
  const out: Schedules = {};
  for (const [id, sched] of Object.entries(s)) if (!map.has(id)) out[id] = sched;
  for (const [id, sched] of Object.entries(s)) {
    const to = map.get(id);
    if (to && !out[to]) out[to] = sched;
  }
  return out;
}

type Snapshot = { electiveChanges: ElectiveChange[]; electiveChangesArbitrary: ElectiveChange[]; confirmedLog: Log; confirmedBaseSchedules: Schedules };
export type ChangeRecords = Snapshot & { confirmHistory: Snapshot[] };

/** 신청·확정 기록 전부에 나오는 학번 */
export function storedIdsOf(r: ChangeRecords): string[] {
  const ids: string[] = [];
  for (const x of [r, ...r.confirmHistory]) {
    [...x.electiveChanges, ...x.electiveChangesArbitrary].forEach((c) => c.studentId && ids.push(String(c.studentId)));
    ids.push(...Object.keys(x.confirmedLog), ...Object.keys(x.confirmedBaseSchedules));
  }
  return ids;
}

export function remapRecords(r: ChangeRecords, map: Map<string, string>): ChangeRecords {
  const one = (x: Snapshot): Snapshot => ({
    electiveChanges: remapChanges(x.electiveChanges, map),
    electiveChangesArbitrary: remapChanges(x.electiveChangesArbitrary, map),
    confirmedLog: remapLog(x.confirmedLog, map),
    confirmedBaseSchedules: remapSchedules(x.confirmedBaseSchedules, map),
  });
  return { ...one(r), confirmHistory: r.confirmHistory.map(one) };
}

/** 확정 시간표에 새 타임별 시간표에 없는 (타임, 과목)이 있는 학번 — 고치지 않고 알리기만 한다(확인 필요) */
export function staleConfirmed(s: Schedules, timetable: TimetableGradeData): string[] {
  const has = (slot: string, subj: string) => Object.values(timetable[slot] ?? {}).some((c) => !!c?.subject && sameSubject(c.subject, subj));
  return Object.entries(s)
    .filter(([, sched]) => Object.entries(sched).some(([slot, subj]) => !!subj && !has(slot, subj)))
    .map(([id]) => id);
}
