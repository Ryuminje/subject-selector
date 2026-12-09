// 선택과목 변경 뒤 교과서 교환 명단 — 처음 과목과 최종 과목의 차이로 "빠진 책"·"필요한 책"을 구해 짝을 짓는다.
// 화면 미리 보기와 엑셀이 같은 표(exchangeTables)를 쓴다.

import { normalizeSubject } from "./subjectMatch";
import type { SortMode } from "./rosterView";

export interface ExchangeStudent {
  id: string;
  name: string;
  /** 화면에서 고른 기준의 학번. 끝 두 자리를 뺀 부분을 반으로 본다. */
  displayId: string;
}

export interface BookOf {
  student: ExchangeStudent;
  book: string;
}

export interface Move {
  from: ExchangeStudent;
  book: string;
  to: ExchangeStudent;
}

export interface ExchangeResult {
  changedStudents: number;
  changes: (BookOf & { kind: "drop" | "gain" })[];
  /** a 는 aBook 을 b 에게, b 는 bBook 을 a 에게 */
  swaps: { a: ExchangeStudent; aBook: string; b: ExchangeStudent; bBook: string }[];
  /** 3명 돌리기 — 한 조는 전달 3건이 고리를 이룬다 */
  cycles: Move[][];
  gives: Move[];
  collect: BookOf[];
  distribute: BookOf[];
}

const classOf = (s: ExchangeStudent) => s.displayId.slice(0, -2);
const byId = (a: ExchangeStudent, b: ExchangeStudent) => a.displayId.localeCompare(b.displayId, undefined, { numeric: true });

/** a 에는 있고 b 에는 모자라는 과목 키(개수까지 비교) */
function minus(a: string[], b: string[]): string[] {
  const rest = b.map(normalizeSubject);
  return a.map(normalizeSubject).filter((key) => {
    if (!key) return false;
    const i = rest.indexOf(key);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

export function computeTextbookExchange(
  students: (ExchangeStudent & { before: string[]; after: string[] })[],
): ExchangeResult {
  // 책 이름은 처음 자료의 표기를 우선하고, 새로 열린 과목만 최종 자료에서 분반 번호를 떼어 쓴다.
  const names = new Map<string, string>();
  const remember = (s: string) => {
    const key = normalizeSubject(s);
    if (key && !names.has(key)) names.set(key, s.trim().replace(/[\d\s]+$/, ""));
  };
  students.forEach((s) => s.before.forEach(remember));
  students.forEach((s) => s.after.forEach(remember));
  const name = (key: string) => names.get(key) ?? key;

  const people = students
    .map(({ before, after, ...student }) => ({ student, drops: minus(before, after), gains: minus(after, before) }))
    .filter((p) => p.drops.length || p.gains.length)
    .sort((a, b) => byId(a.student, b.student));

  const result: ExchangeResult = {
    changedStudents: people.length,
    changes: people.flatMap((p) => [
      ...p.drops.map((k) => ({ student: p.student, book: name(k), kind: "drop" as const })),
      ...p.gains.map((k) => ({ student: p.student, book: name(k), kind: "gain" as const })),
    ]),
    swaps: [],
    cycles: [],
    gives: [],
    collect: [],
    distribute: [],
  };

  const take = (list: string[], key: string) => list.splice(list.indexOf(key), 1);

  // 1) 맞교환 — 같은 반끼리 먼저, 그다음 전체.
  // ponytail: 차례대로 고르는 방식. 한 학생이 여러 과목을 바꾸면 이론상 최대보다 적을 수 있음(그때는 최대 매칭으로 교체).
  for (const sameClassOnly of [true, false]) {
    for (const a of people) {
      for (const x of [...a.drops]) {
        for (const b of people) {
          if (a === b || !b.gains.includes(x) || (sameClassOnly && classOf(a.student) !== classOf(b.student))) continue;
          const y = b.drops.find((k) => a.gains.includes(k));
          if (!y) continue;
          result.swaps.push({ a: a.student, aBook: name(x), b: b.student, bBook: name(y) });
          take(a.drops, x);
          take(b.gains, x);
          take(b.drops, y);
          take(a.gains, y);
          break;
        }
      }
    }
  }

  // 2) 3명 돌리기 — 맞교환을 다 만든 뒤 남은 학생에서: a → b → c → a. 세 명이 같은 반인 조를 먼저.
  for (const sameClassOnly of [true, false]) {
    const ok = (p: (typeof people)[number], a: (typeof people)[number]) =>
      p !== a && (!sameClassOnly || classOf(p.student) === classOf(a.student));
    for (const a of people) {
      next: for (const x of [...a.drops]) {
        for (const b of people) {
          if (!ok(b, a) || !b.gains.includes(x)) continue;
          for (const y of b.drops) {
            for (const c of people) {
              if (c === b || !ok(c, a) || !c.gains.includes(y)) continue;
              const z = c.drops.find((k) => a.gains.includes(k));
              if (!z) continue;
              result.cycles.push([
                { from: a.student, book: name(x), to: b.student },
                { from: b.student, book: name(y), to: c.student },
                { from: c.student, book: name(z), to: a.student },
              ]);
              take(a.drops, x);
              take(b.gains, x);
              take(b.drops, y);
              take(c.gains, y);
              take(c.drops, z);
              take(a.gains, z);
              continue next;
            }
          }
        }
      }
    }
  }

  // 3) 전달 — 남은 책을 같은 반 먼저, 그다음 학번순
  for (const sameClassOnly of [true, false]) {
    for (const from of people) {
      for (const x of [...from.drops]) {
        const to = people.find((p) => p.gains.includes(x) && (!sameClassOnly || classOf(p.student) === classOf(from.student)));
        if (!to) continue;
        result.gives.push({ from: from.student, book: name(x), to: to.student });
        take(from.drops, x);
        take(to.gains, x);
      }
    }
  }

  // 4) 남는 책·모자란 책은 선생님
  result.collect = people.flatMap((p) => p.drops.map((k) => ({ student: p.student, book: name(k) })));
  result.distribute = people.flatMap((p) => p.gains.map((k) => ({ student: p.student, book: name(k) })));
  return result;
}

export interface ExchangeTable {
  name: string;
  header: string[];
  rows: string[][];
}

export function exchangeTables(r: ExchangeResult, sort: SortMode): ExchangeTable[] {
  const order = (a: ExchangeStudent, b: ExchangeStudent) =>
    (sort === "name" ? a.name.localeCompare(b.name, "ko") : 0) || byId(a, b);
  const byBook = (a: BookOf, b: BookOf) => a.book.localeCompare(b.book, "ko") || order(a.student, b.student);

  const moves = [
    ...[...r.swaps]
      .sort((x, y) => order(x.a, y.a))
      .map((s) => ["맞교환", s.a.displayId, s.a.name, s.aBook, s.b.displayId, s.b.name, s.bBook]),
    ...[...r.cycles]
      .sort((x, y) => order(x[0].from, y[0].from))
      .flatMap((cycle, i) =>
        cycle.map((m) => [`3명 돌리기 ${i + 1}`, m.from.displayId, m.from.name, m.book, m.to.displayId, m.to.name, ""]),
      ),
    ...[...r.gives]
      .sort((x, y) => order(x.from, y.from))
      .map((g) => ["전달", g.from.displayId, g.from.name, g.book, g.to.displayId, g.to.name, ""]),
  ];
  const changes = [...r.changes]
    .sort((a, b) => a.book.localeCompare(b.book, "ko") || a.kind.localeCompare(b.kind) || order(a.student, b.student))
    .map((c) => [c.book, c.kind === "drop" ? "빠짐" : "새로 필요", c.student.displayId, c.student.name]);
  const teacher = [
    ...[...r.collect].sort(byBook).map((c) => ["선생님께 반납", c.book, c.student.displayId, c.student.name]),
    ...[...r.distribute].sort(byBook).map((c) => ["직접 구매", c.book, c.student.displayId, c.student.name]),
  ];

  return [
    { name: "교환 안내", header: ["구분", "주는 학생 학번", "이름", "주는 책", "받는 학생 학번", "이름", "돌려받는 책"], rows: moves },
    { name: "과목별 변경 명단", header: ["과목", "구분", "학번", "이름"], rows: changes },
    { name: "선생님 처리", header: ["구분", "과목", "학번", "이름"], rows: teacher },
  ];
}
