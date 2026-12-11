// 수업 목록·사전 점검 자체 확인. 실행: npx jiti src/features/weekly-timetable/lib/selfcheck.ts
// 가상의 작은 학교(학년마다 2반) — 실제 학생·교사 정보 없음.

import assert from "node:assert/strict";
import type { DesignatedSubject, SelectedSubjectHours } from "../../../types";
import type { SemesterSettings } from "../../time-allocation/types";
import { applyFixed, buildUnits, precheck, sortForAssign, teacherLoads, wholeGradeElectives } from "./units";
import { solve } from "./solver";
import { verify } from "./verify";
import { candidates, cellsFor } from "./manual";
import { buildExport, sheet1Workbook, timetableWorkbook } from "./export";
import * as XLSX from "xlsx-js-style";
import { parseScheduleWorkbook } from "../../schedule-helper/lib/sheetData";
import { parseClassInfo } from "../../schedule-helper/lib/utils";
import type { Unit } from "../types";
import { defaultYearState, fixedAllows, parseSlots, type ExtraSubject, type FixedSt, type Grade, type WeeklyYearState } from "../types";

const d = (subject: string, cat: string, sem1: number, sem2: number, splitWith?: string[]): DesignatedSubject =>
  ({ subject, category: "기초" as DesignatedSubject["category"], detailedCategory: cat, sem1, sem2, ...(splitWith ? { isSplit: true, splitWith } : {}) });

const settings = { common: { on: true, hours: 3, subjects: [{ name: "체육", credits: 2, teachers: 1, band: 0 }] } } as unknown as SemesterSettings;

const units = buildUnits({
  designated: {
    1: [d("국어", "국어", 4, 4), d("음악", "예술", 2, 2, ["음악", "미술"]), d("미술", "예술", 2, 2, ["음악", "미술"])],
    2: [d("스포츠 생활2", "체육", 2, 2)],
    3: [],
  },
  categoryOf: new Map([["물리학", "과학"]]),
  classes: { 1: 2, 2: 2, 3: 2 },
  timetables: [{ grade: 2, sem: 1, slots: ["A"], data: { A: { "1 (2-1)": { subject: "물리학", teacher: "" }, "2": { subject: "체육", teacher: "" } } } }],
  settings: { 1: {}, 2: { 1: settings }, 3: {} },
  cross: {},
  excluded: [],
});
const find = (g: number, s: number, subj: string, target: string) => units.find((u) => u.grade === g && u.sem === s && u.subject === subj && u.target === target);

// 지정 과목은 반마다 하나
assert.equal(units.filter((u) => u.grade === 1 && u.sem === 1 && u.subject === "국어").length, 2);
// 교차이수: 1반은 1학기 음악 → 2학기 미술, 2반은 반대
assert.equal(find(1, 1, "음악", "1-1")?.kind, "교차이수");
assert.ok(find(1, 2, "미술", "1-1"));
assert.ok(find(1, 1, "미술", "1-2"));
// 구획 이름이 교과(군)과 같고 학점이 같으면 그 지정 과목이 구획이 됨(체육 ↔ 스포츠 생활2), 2학기는 설정 없어 지정
assert.equal(find(2, 1, "스포츠 생활2", "2-1")?.kind, "구획");
assert.equal(find(2, 2, "스포츠 생활2", "2-1")?.kind, "지정");
// 선택 칸: 칸 이름의 괄호는 떼고, 구획 이름 칸("체육")은 건너뜀
assert.equal(find(2, 1, "물리학", "A·1")?.hours, 3);
assert.equal(find(2, 1, "물리학", "A·1")?.category, "과학");
assert.ok(!units.some((u) => u.kind === "선택" && u.subject === "체육"));

// 같은 타임 두 칸을 한 교사 → 불가, 불가시간으로 칸이 모자라면 → 불가
const st: WeeklyYearState = { ...defaultYearState(), assign: {}, limits: {} };
for (const u of units) st.assign[u.key] = u.subject === "국어" ? "가교사" : "나교사";
st.assign[find(2, 1, "물리학", "A·1")!.key] = "다교사";
units.push({ ...find(2, 1, "물리학", "A·1")!, key: "dup", target: "A·3", col: "3" });
st.assign.dup = "다교사";
st.limits["가교사"] = { blocked: parseSlots("월 화 수 목", st.frame).slots };
const issues = precheck(units, st, { 1: 2, 2: 2, 3: 2 }).map((i) => `${i.level} ${i.text}`);
assert.ok(issues.some((t) => t.startsWith("불가 다교사") && t.includes("A타임")), issues.join("\n"));
assert.ok(issues.some((t) => t.startsWith("불가 가교사")), issues.join("\n"));
assert.equal(teacherLoads(units, st.assign).find((l) => l.teacher === "가교사")?.hours[1], 8);

// 불가시간 읽기
assert.deepEqual(parseSlots("월1-3 금", { ...st.frame, periods: { ...st.frame.periods, 금: 2 } }).slots, ["월1", "월2", "월3", "금1", "금2"]);
assert.deepEqual(parseSlots("토1 월9", st.frame).bad, ["토1", "월9"]);

// 계산기 + 검사기: 작은 학교 하나(1학년 2반, 하루 3교시 × 2일, 고정 칸 화3)
{
  const sm: WeeklyYearState = { ...defaultYearState(), assign: {}, limits: {}, classFixed: {}, fixedSubjects: ["자율"] };
  sm.frame = { ...sm.frame, days: ["월", "화"], periods: { 월: 3, 화: 3 }, lunchAfter: 2, fixed: ["화3"] };
  const u = (subject: string, cls: number, hours: number, t: string): Unit => {
    const key = `1|1|${subject}|1-${cls}`;
    sm.assign[key] = t;
    return { key, grade: 1, sem: 1, kind: "지정", subject, category: "", target: `1-${cls}`, cls, hours };
  };
  // 두 반이 국어 교사 한 명을 나눠 씀(2+2), 수학 2+2는 각자, 자율 1시간은 고정 칸에만
  const us = [u("국어", 1, 2, "갑"), u("국어", 2, 2, "갑"), u("수학", 1, 2, "을"), u("수학", 2, 2, "병"), u("자율", 1, 1, "정"), u("자율", 2, 1, "무")];
  const cls = { 1: 2, 2: 0, 3: 0 } as const;
  const out = solve({ units: us, st: sm, classes: cls, seed: 1, iterations: 20000 });
  const v = verify(us, sm, cls, out.slots, out.times);
  assert.equal(v.hard.length, 0, v.hard.map((i) => i.text).join("\n"));
  assert.equal(out.hard, 0);
  assert.deepEqual(out.slots[us[4].key], ["화3"]); // 자율만 고정 칸에
  // 검사기는 계산기와 따로 겹침을 센다: 같은 칸에 국어 두 반 → 교사 겹침 1건
  const bad = { ...out.slots, [us[0].key]: ["월1", "월2"], [us[1].key]: ["월1", "화1"] };
  assert.ok(verify(us, sm, cls, bad, {}).hard.some((i) => i.text.startsWith("갑 월1")));
  // 불가시간 때문에 넣을 수 없으면 계산기도 검사기도 위반으로 셈
  sm.limits["갑"] = { blocked: ["월1", "월2", "월3", "화1"] };
  const out2 = solve({ units: us, st: sm, classes: cls, seed: 1, iterations: 20000 });
  const v2 = verify(us, sm, cls, out2.slots, out2.times);
  // 건수 세는 법은 다름(계산기: 넘친 수업 수, 검사기: 겹친 칸 수) — 둘 다 0이 아니면 됨
  assert.ok(out2.hard > 0 && v2.hard.length > 0);
}

// 내보내기: 시트1을 교체 도우미 읽기 코드로 다시 읽어 학년·과목·반·이동수업(블록)이 그대로인지
{
  const ex: WeeklyYearState = { ...defaultYearState(), assign: {}, classFixed: {} };
  ex.frame = { ...ex.frame, days: ["월", "화"], periods: { 월: 3, 화: 2 }, lunchAfter: 2, fixed: [] };
  const mk = (u: Omit<Unit, "key" | "sem" | "category">, t: string): Unit => {
    const key = `${u.grade}|1|${u.subject}|${u.target}`;
    if (t) ex.assign[key] = t;
    return { ...u, key, sem: 1, category: "" };
  };
  const us = [
    mk({ grade: 1, kind: "지정", subject: "국어", target: "1-3", cls: 3, hours: 2 }, "갑"),
    mk({ grade: 3, kind: "선택", subject: "물리학", target: "A·3-5", time: "A", col: "3-5", room: "3-5", hours: 2 }, "을"),
    mk({ grade: 3, kind: "선택", subject: "물리학II", target: "B·3-9", time: "B", col: "3-9", room: "3-9 (정보실)", hours: 1 }, "을"),
    mk({ grade: 3, kind: "구획", subject: "체육", target: "3-2", cls: 3 - 1, band: "B", hours: 1 }, "병"),
    mk({ grade: 1, kind: "지정", subject: "음악", target: "1-1", cls: 1, hours: 1 }, ""),
  ];
  const res = { slots: { [us[0].key]: ["월1", "화2"], [us[1].key]: ["월2", "월3"], [us[2].key]: ["화1"], [us[3].key]: ["화1"], [us[4].key]: ["월1"] }, times: { "3|A": ["월2", "월3"], "3|B": ["화1"] } };
  const data = buildExport(us, ex, res, { 1: 3, 2: 0, 3: 2 });
  assert.deepEqual(data.noTeacher, ["1학년 1학기 음악 1-1"]);
  const buf = XLSX.write(sheet1Workbook(data, ex.frame, "제목"), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const back = parseScheduleWorkbook(buf);
  assert.deepEqual(back.teachers, ["갑", "을", "병"].sort());
  const row = (t: string) => back.tableData.find((r) => r.teacher === t)!;
  assert.equal(row("갑")["월1"], "1학년 국어(1-3)");
  assert.equal(row("갑")["화2"], "1학년 국어(1-3)");
  assert.deepEqual(parseClassInfo(row("을")["월2"]), { grade: "3", classNum: "5", subject: "물리학A", isMovingClass: true, blockGroup: "A" });
  assert.deepEqual(parseClassInfo(row("을")["화1"]), { grade: "3", classNum: "9", subject: "물리학II B", isMovingClass: true, blockGroup: "B" });
  assert.deepEqual(parseClassInfo(row("병")["화1"]), { grade: "3", classNum: "2", subject: "체육", isMovingClass: false, blockGroup: "" });
  assert.equal(row("갑")["월2"], "");
  // 반별: 3-2반 화1은 구획 체육(그 칸 B타임 대신), 3-1반 화1은 B타임
  assert.equal(data.byGrade[3]["3-2"]["화1"][0].top, "체육");
  assert.equal(data.byGrade[3]["3-1"]["화1"][0].top, "B타임");
  // ⑦ 화면 반별 표도 같게: 구획 칸은 그 시간 과목 하나만(타임 이름 없이)
  assert.deepEqual(cellsFor(us, ex, res, "class", "3-2")["화1"].map((l) => `${l.label}/${l.sub}`), ["체육/병"]);
  assert.deepEqual(cellsFor(us, ex, res, "class", "3-1")["화1"].map((l) => l.label), ["B타임"]);
  assert.equal(data.byRoom["3-9 (정보실)"]["화1"][0].top, "물리학II(B)");
  assert.ok(timetableWorkbook(data, ex.frame).SheetNames.join() === "1학년,3학년,교사별,교실별");
}

// ③ 교사 배정 순서: 학년 → 학기 → 교과(군)(처음 나온 순) → 과목 → 대상(숫자 크기), 교과 모름·공강은 뒤
{
  const u = (grade: Grade, subject: string, category: string, target: string, kind: Unit["kind"] = "지정"): Unit =>
    ({ key: `${grade}|1|${subject}|${target}`, grade, sem: 1, kind, subject, category, target, hours: 1 });
  const got = sortForAssign([
    u(3, "물리학", "과학", "B·3-1", "선택"), u(3, "공강", "", "3-1", "공강"), u(3, "문학", "국어", "3-2"), u(3, "진로", "", "3-1", "구획"),
    u(3, "화법", "국어", "A·3-10", "선택"), u(3, "화법", "국어", "A·3-2", "선택"), u(3, "문학", "국어", "3-10"), u(1, "국어", "국어", "1-1"),
  ]).map((x) => `${x.grade} ${x.subject} ${x.target}`);
  assert.deepEqual(got, ["1 국어 1-1", "3 물리학 B·3-1", "3 문학 3-2", "3 문학 3-10", "3 화법 A·3-2", "3 화법 A·3-10", "3 진로 3-1", "3 공강 3-1"]);
}

// 손으로 바꾸기: 후보·겹침 판정·타임 옮기기
{
  const mt: WeeklyYearState = { ...defaultYearState(), assign: {}, classFixed: {} };
  mt.frame = { ...mt.frame, days: ["월", "화"], periods: { 월: 3, 화: 3 }, lunchAfter: 2, fixed: [] };
  const mk = (grade: Grade, kind: Unit["kind"], subject: string, target: string, t: string, extra: Partial<Unit> = {}): Unit => {
    const key = `${grade}|1|${subject}|${target}`;
    mt.assign[key] = t;
    return { key, grade, sem: 1, kind, subject, category: "", target, hours: 2, ...extra };
  };
  const k1 = mk(1, "지정", "국어", "1-1", "갑", { cls: 1 });
  const m1 = mk(1, "지정", "수학", "1-1", "을", { cls: 1 });
  const k2 = mk(1, "지정", "국어", "1-2", "갑", { cls: 2 });
  const m2 = mk(1, "지정", "수학", "1-2", "병", { cls: 2 });
  const el = mk(2, "선택", "물리학", "A·2-1", "정", { time: "A", col: "2-1", hours: 1 });
  const k3 = mk(2, "지정", "국어", "2-1", "무", { cls: 1, hours: 1 });
  const us = [k1, m1, k2, m2, el, k3];
  const res = { slots: { [k1.key]: ["월1", "월2"], [m1.key]: ["월3", "화1"], [k2.key]: ["화1", "화2"], [m2.key]: ["월1", "화3"], [el.key]: ["월1"], [k3.key]: ["월2"] }, times: { "2|A": ["월1"] } };
  const cls = { 1: 2, 2: 1, 3: 0 } as const;
  const cs = candidates(us, mt, cls, res, { kind: "L", key: k1.key, slot: "월1" });
  const at = (s: string) => cs.find((c) => c.to === s)!;
  assert.equal(at("화3").newHard.length, 0); // 빈 칸, 갑 비어 있음
  assert.ok(at("화2").newHard.some((t) => t.startsWith("갑 화2")), JSON.stringify(at("화2").newHard)); // 갑이 1-2반 국어 중
  assert.deepEqual(at("월3").changes.map((c) => `${c.what} ${c.from}>${c.to}`), ["국어 1-1 월1>월3", "수학 1-1 월3>월1"]); // 맞바꾸기
  assert.ok(!cs.some((c) => c.to === "월2")); // 같은 과목끼리는 바꿀 것 없음
  assert.ok(cs.indexOf(at("화2")) > cs.indexOf(at("화3"))); // 위반 생기는 후보는 뒤로
  // 2학년 A타임을 월2로: 그 칸의 반 수업(국어 2-1)은 월1로, 선택 수업은 월2로
  const t = candidates(us, mt, cls, res, { kind: "T", grade: 2, time: "A", slot: "월1" }).find((c) => c.to === "월2")!;
  assert.deepEqual(t.next.times["2|A"], ["월2"]);
  assert.deepEqual(t.next.slots[el.key], ["월2"]);
  assert.deepEqual(t.next.slots[k3.key], ["월1"]);
  assert.equal(t.newHard.length, 0);
  // 표 칸: 반별은 타임 줄 + 반 수업, 교사별은 선택 수업이 타임으로 눌림
  assert.deepEqual(cellsFor(us, mt, res, "class", "2-1")["월1"].map((l) => l.label), ["A타임"]);
  assert.equal(cellsFor(us, mt, res, "teacher", "정")["월1"][0].pick.kind, "T");
}

// 고정 칸 내용: 공강(반마다 교사) · 과목 지정 · 반별 창체
{
  const fs: WeeklyYearState = { ...defaultYearState(), assign: {}, classFixed: {}, fixedSubjects: [] };
  fs.frame = { ...fs.frame, days: ["월", "화"], periods: { 월: 3, 화: 3 }, lunchAfter: 2, fixed: ["월3", "화3"] };
  fs.fixedSpec = { 화3: { kind: "공강" }, 월3: { kind: "과목", subject: "국어" } };
  fs.classFixedSpec = { "1-2": { 월3: { kind: "창체", label: "동아리" } } };
  const mk = (subject: string, k: number, t: string): Unit => {
    const key = `1|1|${subject}|1-${k}`;
    fs.assign[key] = t;
    return { key, grade: 1, sem: 1, kind: "지정", subject, category: "", target: `1-${k}`, cls: k, hours: 2 };
  };
  const cls = { 1: 2, 2: 0, 3: 0 } as const;
  const us = applyFixed([mk("국어", 1, "갑"), mk("국어", 2, "갑"), mk("수학", 1, "을"), mk("수학", 2, "병")], fs, cls);
  const gong = us.filter((u) => u.kind === "공강");
  assert.deepEqual(gong.map((u) => `${u.target}:${u.hours}:${u.pin}`), ["1-1:1:화3", "1-2:1:화3"]);
  assert.deepEqual(us.find((u) => u.key === "1|1|국어|1-1")!.pin, ["월3"]);
  assert.equal(us.find((u) => u.key === "1|1|국어|1-2")!.pin, undefined); // 1-2 월3은 창체
  gong.forEach((u, i) => (fs.assign[u.key] = ["정", "무"][i]));
  const out = solve({ units: us, st: fs, classes: cls, seed: 3, iterations: 20000 });
  assert.ok(out.slots["1|1|국어|1-1"].includes("월3"));
  assert.deepEqual(out.slots[gong[0].key], ["화3"]);
  assert.ok(!Object.values(out.slots).some((ss, i) => Object.keys(out.slots)[i].endsWith("1-2") && ss.includes("월3"))); // 창체 칸은 비어 있음
  const v = verify(us, fs, cls, out.slots, out.times);
  assert.equal(v.hard.length, 0, JSON.stringify(v.hard));
  // 공강 교사가 같은 시간 두 반 → 겹침
  const clash = verify(us, { ...fs, assign: { ...fs.assign, [gong[1].key]: "정" } }, cls, out.slots, out.times);
  assert.ok(clash.hard.some((i) => i.text.startsWith("정 화3")), JSON.stringify(clash.hard));
  // 지정 칸에서 빼면 위반
  const moved = { ...out.slots, "1|1|국어|1-1": out.slots["1|1|국어|1-1"].map((x) => (x === "월3" ? "월9" : x)) };
  assert.ok(verify(us, fs, cls, moved, out.times).hard.some((i) => i.text.includes("지정한 고정 칸 월3")));
  // 없는 과목 지정 → 경고, 공강 교사 없음 → 경고
  const pre = precheck(applyFixed(us.filter((u) => u.kind !== "공강"), { ...fs, fixedSpec: { ...fs.fixedSpec, 월3: { kind: "과목", subject: "과학" } } }, cls), { ...fs, assign: {}, fixedSpec: { ...fs.fixedSpec, 월3: { kind: "과목", subject: "과학" } } }, cls);
  assert.ok(pre.some((i) => i.text.includes("월3 과학") && i.text.includes("비게 됨")), JSON.stringify(pre));
  assert.ok(pre.some((i) => i.text.includes("공강 교사 없는 반 1-1·1-2")));
  // 옛 저장 파일(fixedSpec 없음) = 비움
  const old = { ...fs, fixedSpec: undefined, classFixedSpec: undefined, fixedSubjects: ["국어"] } as unknown as FixedSt;
  assert.equal(fixedAllows(old, 1, 1, "월3", "국어"), true);
  assert.equal(fixedAllows(old, 1, 1, "월3", "수학"), false);
  // 내보내기: 시트1에 공강 없음, 빈 창체 칸 이름
  const ex = buildExport(us, fs, out, cls);
  assert.ok(!Object.values(ex.sheet1).some((m) => Object.values(m).flat().some((t) => t.includes("공강"))));
  assert.equal(ex.fixed("1-2").get("월3"), "동아리");
  assert.ok(ex.byTeacher["정"]["화3"][0].top === "공강");
  // 손으로 바꾸기: 지정·공강 시간은 잠김
  const cells = cellsFor(us, fs, out, "class", "1-1");
  assert.ok(cells["월3"].find((l) => l.label === "국어")!.locked);
  assert.ok(cells["화3"][0].locked);
}

// ② 수업 직접 추가: 반마다 하나, 일부 반·한 학기, 편성표 과목·공강과 이름이 같으면 넣지 않음
{
  const x = (id: string, grade: Grade, subject: string, h1: number, h2: number, classes: number[] = [], category = ""): ExtraSubject =>
    ({ id, grade, subject, category, hours: { 1: h1, 2: h2 }, classes });
  const cls = { 1: 2, 2: 2, 3: 0 } as const;
  const us = buildUnits({
    designated: { 1: [d("국어", "국어", 4, 4), d("한문", "한문", 0, 1)], 2: [], 3: [] },
    categoryOf: new Map([["보건", "보건"]]),
    classes: cls,
    timetables: [],
    settings: { 1: {}, 2: {}, 3: {} },
    cross: {},
    excluded: [],
    extra: [x("a", 1, "보건", 1, 1), x("b", 2, "독서 토론", 0, 2, [2, 9], "국어"), x("c", 1, "국어", 1, 1), x("d", 1, "공강", 1, 1), x("e", 1, "  ", 1, 1), x("f", 1, "한문", 1, 1)],
  });
  const ex = us.filter((u) => u.kind === "추가");
  assert.deepEqual(ex.map((u) => `${u.key}:${u.hours}:${u.category}`), ["1|1|보건|1-1:1:보건", "1|1|보건|1-2:1:보건", "1|2|보건|1-1:1:보건", "1|2|보건|1-2:1:보건", "2|2|독서 토론|2-2:2:국어", "1|1|한문|1-1:1:", "1|1|한문|1-2:1:"]); // 한문은 편성표가 2학기에만 있어 1학기만 들어감
  assert.equal(us.filter((u) => u.subject === "국어").length, 4); // 편성표 국어만(추가 국어는 빠짐)
  // 계산·검사·시트1: 지정 과목과 똑같이 다룸
  const st: WeeklyYearState = { ...defaultYearState(), assign: {}, limits: {} };
  st.frame = { ...st.frame, days: ["월", "화"], periods: { 월: 4, 화: 4 }, fixed: [] };
  const sem1 = us.filter((u) => u.sem === 1 && u.grade === 1);
  sem1.forEach((u) => (st.assign[u.key] = u.subject === "보건" ? "보" : `국${u.cls}`));
  const out = solve({ units: sem1, st, classes: cls, seed: 1, iterations: 20000 });
  assert.equal(verify(sem1, st, cls, out.slots, out.times).hard.length, 0);
  const e = buildExport(sem1, st, out, cls);
  assert.ok(Object.values(e.sheet1["보"]).flat().includes("1학년 보건(1-2)"));
}

// 학년 전원이 듣는 선택과목: 타임 배정에서 뺀 단독 과목만 → 반마다 수업(편성표 선택과목 학점)
{
  const sub = (idx: number, name: string, group: number, semester?: string) => ({ idx, name, group, count: 0, col: idx, semester });
  const ta = {
    roster: {
      subjects: [sub(0, "일본어", 0, "1학기"), sub(1, "물리학", 1, "1학기"), sub(2, "화학", 1, "1학기"), sub(3, "일본어 회화", 2, "2학기"), sub(4, "경제수학", 3, "2학기"), sub(5, "기하", 3, "2학기"), sub(6, "한문", 4)],
      groups: [], students: [],
    },
    selected: [false, true, false, true, false, true, false],
  } as unknown as Parameters<typeof wholeGradeElectives>[0];
  const wg = wholeGradeElectives(ta);
  assert.deepEqual(wg, [{ sem: 1, subject: "일본어" }, { sem: 0, subject: "한문" }]); // 화학·경제수학은 묶음에 다른 과목이 있어 제외, 일본어 회화는 배정 대상
  assert.deepEqual(wholeGradeElectives({ ...ta!, selected: [] }), []); // 선택 표시가 없는 옛 자료는 아무것도 안 넣음
  const sh = (subject: string, cat: string, sem1: number, sem2: number) => ({ subject, category: "기초", detailedCategory: cat, sem1, sem2 }) as SelectedSubjectHours;
  const us = buildUnits({
    designated: { 1: [], 2: [], 3: [] }, categoryOf: new Map(), classes: { 1: 0, 2: 2, 3: 0 }, timetables: [], settings: { 1: {}, 2: {}, 3: {} }, cross: {}, excluded: [],
    wholeGrade: { 2: [...wg, { sem: 2, subject: "없는과목" }] },
    selectedHours: { 2: [sh("일본어", "일본어", 3, 0), sh("한문", "한문", 0, 2)] },
  });
  assert.deepEqual(us.map((u) => `${u.key}:${u.kind}:${u.hours}:${u.category}${u.note ? ":확인" : ""}`), [
    "2|1|일본어|2-1:전원선택:3:일본어", "2|1|일본어|2-2:전원선택:3:일본어",
    "2|2|한문|2-1:전원선택:2:한문", "2|2|한문|2-2:전원선택:2:한문",
    "2|2|없는과목|2-1:전원선택:3::확인", "2|2|없는과목|2-2:전원선택:3::확인",
  ]);
}

console.log("selfcheck ok —", units.length, "units");
