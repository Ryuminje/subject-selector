// 수업 목록·사전 점검 자체 확인. 실행: npx jiti src/features/weekly-timetable/lib/selfcheck.ts
// 가상의 작은 학교(학년마다 2반) — 실제 학생·교사 정보 없음.

import assert from "node:assert/strict";
import type { DesignatedSubject, SelectedSubjectHours } from "../../../types";
import type { SemesterSettings } from "../../time-allocation/types";
import { applyFixed, buildUnits, makeExtras, parseCustomTime, parseShares, precheck, sameTimeCheck, sortForAssign, splitUnits, teacherLoads, wholeGradeElectives } from "./units";
import { inputSig, solve } from "./solver";
import { verify } from "./verify";
import { candidates, cellsFor } from "./manual";
import { apinTeacherWorkbook, buildExport, cellText, classRowWorkbook, sheet1Workbook, shortName, timetableWorkbook, tooLong, twoRowWorkbook } from "./export";
import { apinRows, HOURS_SHEETS, hoursCols, hoursTemplateBook, importApin, importHoursTable, importWorkbook, type ApinRows } from "./excel";
import * as XLSX from "xlsx-js-style";
import { parseScheduleWorkbook } from "../../schedule-helper/lib/sheetData";
import { parseClassInfo } from "../../schedule-helper/lib/utils";
import type { Unit } from "../types";
import { GONGGANG, defaultYearState, levelOf, principleScore, fixedAllows, forSem, frameSlots, limitOf, withSem, notClassVisit, parseSlots, withDefaults, type CustomTime, type ExtraSubject, type FixedSt, type Grade, type PrincipleKey, type WeeklyYearState } from "../types";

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

// 두 줄 시간표: 줄임말·반 줄·모든 반 같은 창체 칸·교과(군) 순서·시수·담임
{
  assert.equal(shortName({ kind: "선택", subject: "매체 의사소통", time: "B" }), "B매체의");
  assert.equal(shortName({ kind: "선택", subject: "사회와 문화2", time: "G" }), "G사회와2"); // 분반 번호는 남김
  assert.equal(shortName({ kind: "선택", subject: "매체 의사소통", time: "B" }, { "매체 의사소통": " 매체 " }), "B매체");
  assert.equal(shortName({ kind: "지정", subject: "화법과 언어" }), "화법과 언어");
  assert.equal(shortName({ kind: "지정", subject: "화법과 언어" }, { "화법과 언어": "화법언어" }), "화법언어");
  const st: WeeklyYearState = { ...defaultYearState(), homeroom: { "1-2": "갑" }, abbr: { 국어: "국", 동아리: "동아" } };
  st.frame = { ...st.frame, days: ["월", "화"], periods: { 월: 3, 화: 2 }, lunchAfter: 2, fixed: ["화1"] };
  st.fixedSpec = { 화1: { kind: "창체", label: "동아리" } };
  const mk = (u: Omit<Unit, "key" | "sem">, t: string): Unit => {
    const key = `${u.grade}|1|${u.subject}|${u.target}`;
    st.assign[key] = t;
    return { ...u, key, sem: 1 };
  };
  const us = [
    mk({ grade: 1, kind: "지정", subject: "국어", category: "국어", target: "1-1", cls: 1, hours: 2 }, "갑"),
    mk({ grade: 1, kind: "지정", subject: "수학", category: "수학", target: "1-2", cls: 2, hours: 1 }, "가"),
    mk({ grade: 3, kind: "선택", subject: "매체 의사소통", category: "국어", target: "A·3-1", time: "A", col: "3-1", room: "3-1 (어학실)", hours: 2 }, "을"),
    mk({ grade: 1, kind: "공강", subject: GONGGANG, category: "", target: "1-2", cls: 2, hours: 1 }, "갑"),
  ];
  const res = { slots: { [us[0].key]: ["월1", "화2"], [us[1].key]: ["월2"], [us[2].key]: ["월2", "월3"], [us[3].key]: ["월3"] }, times: { "3|A": ["월2", "월3"] } };
  const d = buildExport(us, st, res, { 1: 2, 2: 0, 3: 1 });
  assert.deepEqual(d.teachers, ["갑", "을", "가"]); // 국어(편성표 첫 교과) 교사 먼저, 같은 교과는 이름 순
  assert.deepEqual([...d.common], [["화1", "동아"]]);
  assert.deepEqual(d.homeroomOf, { 갑: "1-2" });
  assert.deepEqual(d.names.find((x) => x.name === "매체 의사소통"), { name: "매체 의사소통", sel: true, def: "매체의" });
  assert.ok(d.names.some((x) => x.name === "동아리"));
  const wb = twoRowWorkbook(d, st.frame, "제목", "2026 학년도 1학기", "학교");
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets["전체 교사 시간표"], { header: 1, defval: "" });
  assert.deepEqual(rows[2], ["번호", "교사", "월", "월", "월", "화", "화", "시수", "교사", "담임", "비고"]);
  assert.deepEqual(rows[3], ["", "", 1, 2, 3, 1, 2, "", "", "", ""]);
  assert.deepEqual(rows[4], [1, "갑", "국", "", "공강", "동아", "국", 3, "갑", "1-2", ""]); // 공강은 시수에 셈, 창체는 안 셈
  assert.deepEqual(rows[5], ["", "", "1-1", "", "1-2", "", "1-1", "", "", "", ""]);
  assert.deepEqual(rows[6], [2, "을", "", "A매체\n의", "A매체\n의", "동아", "", 2, "을", "", ""]); // 영문은 반 칸: 위 A+2자
  const tw = wb.Sheets["전체 교사 시간표"];
  assert.equal(tw["D7"].s.alignment.wrapText, true);
  assert.equal(tw["C5"].s.alignment.shrinkToFit, true); // 2글자 이하는 한 줄
  assert.equal(tw["!rows"]![4].hpt, 21);
  assert.equal(tw["!cols"]![2].wch, 3.6); // 교사가 적으면 과목 칸을 좁히지 않음
  // 교사 묶음의 비고 말 → 비고 칸(여럿이면 이어 적고, 비고 말 없는 묶음은 안 적음)
  const dg = buildExport(us, { ...st, limitGroups: [{ id: "a", name: "부장교사", members: ["갑", "을"], blocked: [], note: "부장" }, { id: "b", name: "학년", members: ["갑"], blocked: [], note: " 학년부 " }, { id: "c", name: "회의", members: ["가"], blocked: ["월1"] }] }, res, { 1: 2, 2: 0, 3: 1 });
  assert.deepEqual(dg.noteOf, { 갑: "부장·학년부", 을: "부장" });
  const rg = XLSX.utils.sheet_to_json<(string | number)[]>(twoRowWorkbook(dg, st.frame, "", "", "").Sheets["전체 교사 시간표"], { header: 1, defval: "" });
  assert.deepEqual([rg[4][10], rg[6][10], rg[8][10]], ["부장·학년부", "부장", ""]);
  assert.deepEqual(dg.noteConflicts, []);
  // 직책(시수배정표) + 묶음 비고: 같은 말이면 한 번, 다르면 noteConflicts에 올리고 안 고르면 둘 다
  const roleSt = { ...st, roles: { 을: "강사", 가: "강사" }, limitGroups: [{ id: "a", name: "부장교사", members: ["갑", "을"], blocked: [], note: "부장" }, { id: "k", name: "강사", members: ["가"], blocked: [], note: "강사" }] };
  const dr = buildExport(us, roleSt, res, { 1: 2, 2: 0, 3: 1 });
  assert.deepEqual(dr.noteOf, { 갑: "부장", 을: "강사·부장", 가: "강사" });
  assert.deepEqual(dr.noteConflicts, [{ teacher: "을", role: "강사", group: "부장", chosen: false }]);
  assert.equal(buildExport(us, { ...roleSt, noteChoice: { 을: "role" } }, res, { 1: 2, 2: 0, 3: 1 }).noteOf.을, "강사");
  assert.equal(buildExport(us, { ...roleSt, noteChoice: { 을: "group" } }, res, { 1: 2, 2: 0, 3: 1 }).noteOf.을, "부장");
  const many = twoRowWorkbook({ ...d, teachers: Array.from({ length: 48 }, (_, i) => `t${i}`) }, { ...st.frame, days: ["월", "화", "수", "목", "금"], periods: { 월: 7, 화: 7, 수: 6, 목: 7, 금: 7 } }, "", "", "");
  assert.equal(many.Sheets["전체 교사 시간표"]["!cols"]![2].wch, 3.9); // 48명·34칸: A4 세로 한 장 비율(엑셀로 확인한 값)
  assert.deepEqual(["국", "통국어", "독서와 작문", "공강", "G심리학2", "G사회와2", "G심리"].map(cellText), ["국", "통국\n어", "독서\n와작", "공강", "G심리\n학2", "G사회\n와2", "G심리"]);
  assert.equal(tooLong({ sel: true, def: "매체의" }), false); // A매체의 = 4글자
  assert.equal(tooLong({ sel: true, def: "심리학2" }), false); // G심리 / 학2
  assert.equal(tooLong({ sel: true, def: "심리학개론" }), true);
  assert.equal(tooLong({ sel: false, def: "독서와 작문" }), true);
  assert.equal(tooLong({ sel: false, def: "독서와 작문" }, "독작"), false);
  assert.deepEqual(rows[7], ["", "", "", "3-1", "3-1", "", "", "", "", "", ""]); // 선택은 교실 이름이 아니라 칸
  assert.deepEqual(rows[8].slice(0, 4), [3, "가", "", "수학"]);
  assert.equal(rows.length, 10);

  // 압핀용 전체교사시간표: 모든 반 같은 창체 칸(화1)은 열 없음, 교사마다 세 줄, 압핀 글자, 빈 칸 채우기 교사는 맨 끝
  const d2 = buildExport(us, st, res, { 1: 2, 2: 0, 3: 2 }); // 3-2반은 A타임 수업이 없어 빈 칸 줄
  assert.deepEqual(d2.apinTeachers, ["갑", "을", "가", "A공강"]);
  const aw = apinTeacherWorkbook(d2, st.frame, "2026 학년도", "학교").Sheets["전체 교사 시간표"];
  const ar = XLSX.utils.sheet_to_json<(string | number)[]>(aw, { header: 1, defval: "" });
  assert.deepEqual(ar[2], ["번호", "교사", "월", "월", "월", "화", "시수", "교사", "담임", "비고"]);
  assert.deepEqual(ar[3], ["", "", 1, 2, 3, 2, "", "", "", ""]);
  assert.deepEqual(ar[4], [1, "갑", "국어", "", "Z공강", "국어", 3, "갑", "1-2", ""]); // 공강은 Z공강, 시수에 셈
  assert.deepEqual(ar[5], ["", "", "1-1", "", "1-2", "1-1", "", "", "", ""]);
  assert.ok(ar[6].every((x) => x === ""));
  assert.deepEqual(ar[7], [2, "을", "", "A매체의", "A매체의", "", 2, "을", "", ""]); // 선택은 타임 + 띄어쓰기 뺀 앞 3글자
  assert.deepEqual(ar[13], [4, "A공강", "", "AAA", "AAA", "", 2, "A공강", "", ""]);
  assert.deepEqual(ar[14].slice(2, 6), ["", "3-2", "3-2", ""]);
  assert.equal(ar.length, 17); // 4 + 교사 4 × 3 + 닫는 줄
  assert.equal(aw["C5"].s.font.name, "바탕체");
  assert.equal(aw["C5"].s.border.top.style, "thin");
  assert.equal(aw["C16"].s.border.bottom.style, "thin"); // 마지막 교사 빈 줄은 굵은 아래 선
  assert.equal(aw["C7"].s.border.bottom.style, "hair");
  assert.ok(aw["!merges"]!.some((m) => XLSX.utils.encode_range(m) === "A5:A7"));
  assert.deepEqual(aw["!rows"]!.slice(4, 7).map((x) => x.hpt), [29, 16, 17]);
  // 지정은 띄어쓰기 포함 앞 4글자에서 띄어쓰기 뺌(독서와 작문 → 독서와), 선택은 띄어쓰기 뺀 앞 3글자(법과 사회 → D법과사)
  const pu = [
    { key: "k1", grade: 2, sem: 1, kind: "지정", subject: "독서와 작문", category: "국어", target: "2-1", cls: 1, hours: 1 },
    { key: "k2", grade: 2, sem: 1, kind: "선택", subject: "법과 사회", category: "사회", target: "D·2-1", time: "D", col: "2-1", hours: 1 },
    { key: "k3", grade: 2, sem: 1, kind: "지정", subject: "과학탐구실험1", category: "과학", target: "2-1", cls: 1, hours: 1 },
  ] as Unit[];
  const pd = buildExport(pu, { ...st, assign: { k1: "병", k2: "병", k3: "병" } }, { slots: { k1: ["월1"], k2: ["월2"], k3: ["월3"] }, times: { "2|D": ["월2"] } }, { 1: 0, 2: 1, 3: 0 });
  assert.deepEqual(["월1", "월2", "월3"].map((s) => pd.apinRow.병[s][0].top), ["독서와", "D법과사", "과학탐구"]);
  assert.deepEqual(pd.apinTeachers, ["병"]);

  // 전체 학반 시간표: 기준 반 + 기준 반에 없는 선택 칸(3-2·특별실) 줄, 빈 칸은 비움, 교사는 앞 2글자(겹치면 3글자)
  const extra = [
    mk({ grade: 3, kind: "선택", subject: "심리학", category: "사회", target: "A·3-2", time: "A", col: "3-2", room: "3-2", hours: 1 }, "김가나"),
    mk({ grade: 3, kind: "선택", subject: "화학", category: "과학", target: "A·과학실", time: "A", col: "과학실", room: "과학실", hours: 1 }, "김가다"),
  ];
  const resC = { ...res, slots: { ...res.slots, [extra[0].key]: ["월2"], [extra[1].key]: ["월3"] } };
  const dc = buildExport([...us, ...extra], st, resC, { 1: 2, 2: 0, 3: 1 });
  const cw = classRowWorkbook(dc, st.frame, "제목", "2026 학년도 1학기", "학교");
  const cr = XLSX.utils.sheet_to_json<(string | number)[]>(cw.Sheets["전체 학반 시간표"], { header: 1, defval: "" });
  assert.deepEqual(cr[2], ["학반", "월", "월", "월", "화", "화", "학반", "담임", "비고"]);
  assert.deepEqual(cr[3], ["", 1, 2, 3, 1, 2, "", "", ""]);
  assert.deepEqual(cr[4], ["1-1", "국", "", "", "동아", "국", "1-1", "", ""]); // 고정 칸은 창체 이름, 수업 없는 칸은 비움
  assert.deepEqual(cr[5], ["", "갑", "", "", "", "갑", "", "", ""]);
  assert.deepEqual(cr[6], ["1-2", "", "수학", "공강", "동아", "", "1-2", "갑", ""]);
  assert.deepEqual(cr.slice(8).filter((_, i) => i % 2 === 0).map((r) => r[0]), ["3-1", "3-2", "과학실"]); // 기준 반 1개 + 선택 칸 줄
  assert.deepEqual([cr[8][2], cr[9][2], cr[10][2], cr[11][2], cr[12][3], cr[13][3]], ["A매체의", "을", "A심리학", "김가나", "A화학", "김가다"]);
  assert.equal(cr.length, 14);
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
  // 전 학년 한꺼번에: 학년마다 한 줄, 이미 있는 학년은 건너뜀(직접 추가·시수 넣은 학기의 편성표 과목)
  const s1 = us.filter((u) => u.sem === 1);
  const inp = (subject: string, h1: number, h2: number) => ({ subject, category: "", hours: { 1: h1, 2: h2 }, classes: [] });
  const m1 = makeExtras([1, 2, 3], inp("진로", 1, 1), s1, [x("a", 1, "보건", 1, 1)], "t");
  assert.deepEqual(m1.added.map((e) => `${e.id}:${e.grade}:${e.subject}:${e.classes.length}`), ["t-1:1:진로:0", "t-2:2:진로:0", "t-3:3:진로:0"]);
  assert.deepEqual(makeExtras([1, 2, 3], inp("보 건", 1, 1), s1, [x("a", 1, "보건", 1, 1)], "t").skipped, [1]);
  assert.deepEqual(makeExtras([1, 2, 3], inp("국어", 1, 0), s1, [], "t").skipped, [1]);
  assert.deepEqual(makeExtras([1, 2, 3], inp("국어", 0, 1), s1, [], "t").skipped, []); // 1학기 시수 0 → 1학기 국어와 안 겹침
  assert.equal(makeExtras([2], inp("진로", 1, 1), s1, [], "t").added[0].id, "t");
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

// 분담 수업: 교사 칸 읽기 → 교사마다 수업 나누기 → 계산·검사
{
  const ok = (t: string, h: number) => parseShares(t, h).shares.map((s) => `${s.teacher}${s.hours}`).join(",");
  const err = (t: string, h: number) => parseShares(t, h).error ?? "";
  assert.equal(ok("갑", 4), "갑4");
  assert.equal(ok("갑 4", 4), "갑4");
  assert.equal(ok("강사2", 3), "강사23"); // 붙여 쓴 숫자는 이름
  assert.equal(ok("갑 2, 을 1, 병 1", 4), "갑2,을1,병1");
  assert.equal(ok("갑(2)/을", 4), "갑2,을2"); // 시간 안 적은 한 명은 남은 시간
  assert.equal(ok("갑 2시간 + 을 2시간", 4), "갑2,을2");
  assert.equal(ok("", 4), "");
  assert.match(err("갑 2", 4), /2시간만/);
  assert.match(err("갑 2, 을 1", 4), /합 3/);
  assert.match(err("갑, 을", 4), /두 명 이상/);
  assert.match(err("갑 2, 갑 2", 4), /두 번/);
  assert.match(err("갑 4, 을", 4), /남는 시간이 없음/);

  const st: WeeklyYearState = { ...defaultYearState(), assign: {}, classFixed: {} };
  st.frame = { ...st.frame, days: ["월", "화", "수", "목", "금"], periods: { 월: 4, 화: 4, 수: 4, 목: 4, 금: 4 }, lunchAfter: 2, fixed: [] };
  const mk = (subject: string, target: string, hours: number, teacher: string, extra: Partial<Unit>): Unit => {
    const key = `2|1|${subject}|${target}`;
    st.assign[key] = teacher;
    return { key, grade: 2, sem: 1, kind: "지정", subject, category: "", target, hours, ...extra };
  };
  const base = [
    mk("국어", "2-1", 4, "갑 2, 을 1, 병", { cls: 1 }),
    mk("국어", "2-2", 4, "갑 2, 을 2", { cls: 2 }),
    mk("수학", "2-1", 3, "기", { cls: 1 }),
    mk("수학", "2-2", 3, "기", { cls: 2 }),
    mk("물리학", "A·2-1", 4, "정 2, 무 2", { kind: "선택", time: "A", col: "2-1" }),
    mk("화학", "A·2-2", 4, "갑", { kind: "선택", time: "A", col: "2-2" }),
  ];
  const sp = splitUnits(base, st.assign);
  assert.equal(sp.issues.length, 0);
  assert.deepEqual(sp.units.map((u) => `${u.key}:${u.hours}${u.partial ? `/${u.timeHours}` : ""}`), [
    "2|1|국어|2-1#갑:2", "2|1|국어|2-1#을:1", "2|1|국어|2-1#병:1", "2|1|국어|2-2#갑:2", "2|1|국어|2-2#을:2",
    "2|1|수학|2-1:3", "2|1|수학|2-2:3", "2|1|물리학|A·2-1#정:2/4", "2|1|물리학|A·2-1#무:2/4", "2|1|화학|A·2-2:4",
  ]);
  assert.equal(sp.assign["2|1|국어|2-1#병"], "병");
  assert.equal(sp.assign["2|1|수학|2-1"], "기");
  assert.equal(splitUnits([base[0]], { [base[0].key]: "갑 3" }).issues[0].level, "불가");
  const loads = teacherLoads(sp.units, sp.assign);
  assert.equal(loads.find((l) => l.teacher === "갑")!.hours[1], 8); // 국어 2+2 + 화학 4
  assert.equal(loads.find((l) => l.teacher === "정")!.hours[1], 2);

  const pst = { ...st, assign: sp.assign };
  const cls = { 1: 0, 2: 2, 3: 0 } as Record<Grade, number>;
  const out = solve({ units: sp.units, st: pst, classes: cls, seed: 1, iterations: 100_000 });
  const v = verify(sp.units, pst, cls, out.slots, out.times);
  assert.equal(v.hard.length, 0, JSON.stringify(v.hard));
  assert.equal(out.hard, 0);
  const A = out.times["2|A"];
  assert.equal(A.length, 4);
  const jeong = out.slots["2|1|물리학|A·2-1#정"], mu = out.slots["2|1|물리학|A·2-1#무"];
  assert.equal(jeong.length, 2);
  assert.ok([...jeong, ...mu].every((s) => A.includes(s)) && new Set([...jeong, ...mu]).size === 4); // 타임 안, 같은 칸에서 안 겹침
  assert.deepEqual(out.slots["2|1|화학|A·2-2"], A); // 안 나뉜 선택 수업은 타임 전체
  assert.equal(v.soft.classSubjectOnce.length, 0); // 나눠도 같은 과목 하루 한 번은 과목 단위로 셈
  // 검사기는 같은 칸 안 겹침·타임 밖을 따로 잡는다
  const bad = verify(sp.units, pst, cls, { ...out.slots, "2|1|물리학|A·2-1#무": jeong }, out.times);
  assert.ok(bad.hard.some((h) => h.text.includes("2학년 A·2-1") && h.text.includes("겹침")), JSON.stringify(bad.hard));

  // 교사 배정 엑셀: 분담 글은 그대로, '담임' 시트도 읽음
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["교사", "학년", "학기", "과목", "대상"], ["갑 2, 을 1, 병", 2, 1, "국어", "2-1"]]), "담당");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["반", "담임"], ["2-1", "갑"], ["2-2", ""], ["엉뚱", "을"]]), "담임");
  const im = importWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" }), base, st.frame);
  assert.equal(im.assign["2|1|국어|2-1"], "갑 2, 을 1, 병");
  assert.deepEqual(im.homeroom, { "2-1": "갑" });

  // 시간 번호(압핀의 A1·A2): 그 번호 시간에 고정
  const lab = (t: string) => parseShares(t, 4, { time: "A" });
  assert.deepEqual(lab("정 A1·A2, 무 A3·A4").shares.map((s) => s.idx), [[0, 1], [2, 3]]);
  assert.match(lab("정 A1·A2, 무 2").error ?? "", /섞여/);
  assert.match(lab("정 B1·B2, 무 A3·A4").error ?? "", /타임\(A\)이 아님/);
  assert.match(lab("정 A1·A2, 무 A2·A3").error ?? "", /두 번/);
  assert.match(parseShares("정 A1·A2, 무 A3·A4", 4).error ?? "", /반 수업/);
  const lst = { ...st, assign: { ...st.assign, [base[4].key]: "정 A3·A4, 무 A1·A2" } };
  const ls = splitUnits(base, lst.assign);
  assert.equal(ls.issues.length, 0);
  const lout = solve({ units: ls.units, st: { ...lst, assign: ls.assign }, classes: cls, seed: 2, iterations: 100_000 });
  const lA = lout.times["2|A"];
  assert.deepEqual(lout.slots["2|1|물리학|A·2-1#정"], [lA[2], lA[3]]);
  assert.deepEqual(lout.slots["2|1|물리학|A·2-1#무"], [lA[0], lA[1]]);
  assert.equal(verify(ls.units, { ...lst, assign: ls.assign }, cls, lout.slots, lout.times).hard.length, 0);
  const lbad = verify(ls.units, { ...lst, assign: ls.assign }, cls, { ...lout.slots, "2|1|물리학|A·2-1#정": [lA[0], lA[1]], "2|1|물리학|A·2-1#무": [lA[2], lA[3]] }, lout.times);
  assert.ok(lbad.hard.some((h) => h.text.includes("A3·A4이 아닌")), JSON.stringify(lbad.hard));
}

// 직접 만든 타임(G): 칸마다 과목과 시간 번호, 시간 수만 적은 과목은 계산이 정함
{
  const ct: CustomTime = { id: "g", grade: 3, sem: 2, time: "G", hours: 5, text: "3-1: 논리학 G1·G2, 스포츠 G3, 미술감상 G4, 논술 G5\n3-2\t심리학 2\t미술감상 1\t스포츠 1\t논술 1\n엉뚱한 줄" };
  const pc = parseCustomTime(ct);
  assert.deepEqual(pc.cols.map((c) => c.col), ["3-1", "3-2"]);
  assert.equal(pc.errors.length, 1); // "엉뚱한 줄"
  assert.match(parseCustomTime({ ...ct, text: "3-1: 논리학 G1·G2, 논술 G2·G3·G4·G5" }).errors[0], /두 번/);
  const noSrc = { designated: { 1: [], 2: [], 3: [] }, categoryOf: new Map<string, string>(), timetables: [], settings: { 1: {}, 2: {}, 3: {} }, cross: {}, excluded: [] };
  const cu = buildUnits({ ...noSrc, classes: { 1: 0, 2: 0, 3: 2 }, customTimes: [ct] });
  assert.equal(cu.length, 8);
  assert.deepEqual(cu.find((u) => u.subject === "논리학")!.hourIdx, [0, 1]);
  assert.equal(cu.find((u) => u.subject === "심리학")!.hourIdx, undefined);
  const gst: WeeklyYearState = { ...defaultYearState(), classFixed: {} };
  gst.frame = { ...gst.frame, days: ["월", "화", "수", "목", "금"], periods: { 월: 4, 화: 4, 수: 4, 목: 4, 금: 4 }, lunchAfter: 2, fixed: [] };
  const T: Record<string, string> = { 논리학: "가", 심리학: "나", 스포츠: "다", 미술감상: "라", 논술: "마" };
  gst.assign = Object.fromEntries(cu.map((u) => [u.key, u.subject === "논술" && u.col === "3-2" ? "바" : T[u.subject]]));
  const gcls = { 1: 0, 2: 0, 3: 2 } as Record<Grade, number>;
  assert.equal(precheck(cu, gst, gcls).filter((i) => i.level === "불가").length, 0, JSON.stringify(precheck(cu, gst, gcls)));
  const gout = solve({ units: cu, st: gst, classes: gcls, seed: 3, iterations: 100_000 });
  const G = gout.times["3|G"];
  assert.equal(G.length, 5);
  assert.deepEqual(gout.slots[cu.find((u) => u.subject === "논리학")!.key], [G[0], G[1]]);
  assert.deepEqual(gout.slots[cu.find((u) => u.subject === "논술" && u.col === "3-1")!.key], [G[4]]);
  const gv = verify(cu, gst, gcls, gout.slots, gout.times);
  assert.equal(gv.hard.length, 0, JSON.stringify(gv.hard)); // 스포츠·미술감상 교사는 3-2에서 계산이 다른 시간에 놓음
  // 같은 교사가 같은 번호 시간에 두 칸 → 점검이 불가로 잡음
  const two = { ...ct, text: "3-1: 논리학 G1·G2, 스포츠 G3, 미술감상 G4, 논술 G5\n3-2: 심리학 G1·G2, 미술감상 G3, 스포츠 G4, 논술 G5" };
  const tu = buildUnits({ ...noSrc, classes: { 1: 0, 2: 0, 3: 2 }, customTimes: [two] });
  const tst = { ...gst, assign: Object.fromEntries(tu.map((u) => [u.key, T[u.subject]])) };
  assert.ok(precheck(tu, tst, gcls).some((i) => i.level === "불가" && i.text.includes("G5 시간에")));

  // 압핀 시수표: 반 줄은 반·과목 이름, 타임 줄은 타임·칸, 없는 타임(G)은 직접 만든 타임으로
  const ref: Unit[] = [
    { key: "2|2|국어|2-1", grade: 2, sem: 2, kind: "지정", subject: "국어", category: "", target: "2-1", hours: 4, cls: 1 },
    { key: "2|2|수학Ⅰ|2-1", grade: 2, sem: 2, kind: "지정", subject: "수학Ⅰ", category: "", target: "2-1", hours: 3, cls: 1 },
    { key: "2|2|물리학|A·2-1", grade: 2, sem: 2, kind: "선택", subject: "물리학", category: "", target: "A·2-1", hours: 4, time: "A", col: "2-1" },
  ];
  const aw = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(aw, XLSX.utils.aoa_to_sheet([
    ["시수표", "", "학년(계열)", 2, 3, ""],
    ["교사", "과목", "타임(동시수업명)/반", 1, 1, "계"],
    ["갑", "국어", "", 2, "", 2],
    ["을", "국어", "", 2, "", 2],
    ["기", "수학1", "", 3, "", 3],
    ["정", "물리", "A1", 1, "", 1],
    ["정", "물리", "A2", 1, "", 1],
    ["무", "물리", "A3", 1, "", 1],
    ["무", "물리", "A4", 1, "", 1],
    ["가", "논리학", "G1", "", 1, 1],
    ["가", "논리학", "G2", "", 1, 1],
    ["다", "스포츠", "G3", "", 1, 1],
    ["B공강", "BBB", "B", 3, "", 3],
    ["경", "없는과목", "", 2, "", 2],
    ["계", "", "", 15, 3, 18],
  ]), "교사별 시수표");
  const ap = importApin(XLSX.write(aw, { type: "array", bookType: "xlsx" }), ref, 2, [])!;
  assert.ok(ap);
  assert.equal(ap.assign["2|2|국어|2-1"], "갑 2, 을 2");
  assert.equal(ap.assign["2|2|수학Ⅰ|2-1"], "기");
  assert.equal(ap.assign["2|2|물리학|A·2-1"], "정 A1·A2, 무 A3·A4");
  assert.equal(ap.assign["3|2|논리학|G·3-1"], "가");
  assert.equal(ap.customTimes.length, 1);
  assert.deepEqual([ap.customTimes[0].time, ap.customTimes[0].hours, ap.customTimes[0].text], ["G", 3, "3-1: 논리학 G1·G2, 스포츠 G3"]);
  assert.equal(ap.unmatched.length, 2, JSON.stringify(ap.unmatched)); // 공강 줄, 없는 과목
  assert.ok(ap.guessed.some((g) => g.includes("물리 → 물리학")), JSON.stringify(ap.guessed));
  const notApin = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(notApin, XLSX.utils.aoa_to_sheet([["교사", "학년", "학기", "과목", "대상"]]), "담당");
  assert.equal(importApin(XLSX.write(notApin, { type: "array", bookType: "xlsx" }), ref, 2, []), null);
  // 올린 결과를 그대로 읽으면 수업·교사가 맞음
  const au = buildUnits({ ...noSrc, classes: { 1: 0, 2: 0, 3: 1 }, customTimes: ap.customTimes });
  const as = splitUnits(au, ap.assign);
  assert.equal(as.issues.length, 0, JSON.stringify(as.issues));
  assert.deepEqual(as.units.map((u) => `${u.subject}:${as.assign[u.key]}:${u.hourIdx}`), ["논리학:가:0,1", "스포츠:다:2"]);
}

// 4단계 원칙: 반드시·하루 최대·점심 끊기·공강/진로 빼기·몰림 빼기
{
  const wd = withDefaults({ principles: { noTriple: { on: false, weight: 1 } } } as Partial<WeeklyYearState>);
  assert.equal(wd.principles.noTriple.on, false);
  assert.equal(wd.principles.teacherMaxDay.n, 4); // 옛 저장 파일에 없는 원칙은 기본값
  assert.ok(notClassVisit(GONGGANG) && notClassVisit("진 로") && !notClassVisit("진로 영어"));

  const st: WeeklyYearState = { ...defaultYearState(), classFixed: {} };
  st.frame = { ...st.frame, days: ["월", "화", "수", "목", "금"], periods: { 월: 6, 화: 6, 수: 6, 목: 6, 금: 6 }, lunchAfter: 4, fixed: [] };
  const u = (subject: string, cls: number, hours: number, teacher: string, extra: Partial<Unit> = {}): Unit => {
    const key = `1|1|${subject}|1-${cls}`;
    st.assign[key] = teacher;
    return { key, grade: 1, sem: 1, kind: "지정", subject, category: "", target: `1-${cls}`, hours, cls, ...extra };
  };
  const us = [u("국어", 1, 2, "갑"), u("진로", 1, 1, "갑"), u("수학", 1, 3, "을")];
  const cls = { 1: 1, 2: 0, 3: 0 } as Record<Grade, number>;
  const slots = { "1|1|국어|1-1": ["월1", "월2"], "1|1|진로|1-1": ["월3"], "1|1|수학|1-1": ["월4", "월5", "월6"] };
  slots["1|1|진로|1-1"] = ["화1"];
  const v0 = verify(us, st, cls, slots, {});
  assert.equal(v0.soft.classSubjectOnce.length, 2); // 국어·수학 월요일 여러 번
  assert.equal(v0.soft.noTriple.length, 1); // 을 월4~월6 — 점심 포함 이어짐
  assert.equal(v0.soft.teacherMaxDay.length, 0); // 하루 4시간 이하
  // 점심에서 끊기
  const sl = { ...st, principles: { ...st.principles, noTriple: { ...st.principles.noTriple, breakLunch: true } } };
  assert.equal(verify(us, sl, cls, slots, {}).soft.noTriple.length, 0);
  // 일부러 몰아 둔 교사(연강 원칙에서 빼기): 교사 제한이든 묶음이든 연속을 세지 않음, 다른 교사는 그대로
  assert.equal(verify(us, { ...st, limits: { 을: { blocked: [], runsOk: true } } }, cls, slots, {}).soft.noTriple.length, 0);
  assert.equal(verify(us, { ...st, limitGroups: [{ id: "g", name: "몰기", members: ["을"], blocked: [], runsOk: true }] }, cls, slots, {}).soft.noTriple.length, 0);
  assert.equal(verify(us, { ...st, limits: { 갑: { blocked: [], runsOk: true } } }, cls, slots, {}).soft.noTriple.length, 1);
  // 계산기도: 월4~월6에 묶인 을 수학 3시간 — 빼면 원칙 점수가 연강 중요도만큼 줄어듦
  const only = [us[2]];
  const lock = { blocked: frameSlots(st.frame).filter((x) => !["월4", "월5", "월6"].includes(x)) };
  const withRun = solve({ units: only, st: { ...st, limits: { 을: lock } }, classes: cls, seed: 1, iterations: 2000 });
  const noRun = solve({ units: only, st: { ...st, limits: { 을: { ...lock, runsOk: true } } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(withRun.hard, 0);
  assert.equal(withRun.soft - noRun.soft, principleScore(st.principles.noTriple));
  // 중요도 1~10: 옛 낮음·보통·높음은 2·5·8, 보통(5) 점수는 옛 2점 그대로
  assert.deepEqual(([1, 2, 3] as const).map((w) => levelOf({ on: true, weight: w })), [2, 5, 8]);
  assert.equal(levelOf({ on: true, weight: 1, level: 10 }), 10);
  assert.equal(principleScore({ on: true, weight: 2 }), 2);
  const hi = solve({ units: only, st: { ...st, principles: { ...st.principles, noTriple: { on: true, weight: 2, level: 10 } }, limits: { 을: lock } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(hi.soft - noRun.soft, 4); // 10 × 0.4
  // 반드시: 위반으로
  const sm = { ...st, principles: { ...st.principles, classSubjectOnce: { on: true, weight: 2 as const, must: true } } };
  const vm = verify(us, sm, cls, slots, {});
  assert.equal(vm.soft.classSubjectOnce.length, 0);
  assert.ok(vm.hard.some((h) => h.text.includes("반드시: 한 반에 같은 과목은 하루 한 번")), JSON.stringify(vm.hard));
  // 하루 최대 2시간
  const s2 = { ...st, principles: { ...st.principles, teacherMaxDay: { on: true, weight: 2 as const, n: 2 } } };
  assert.equal(verify(us, s2, cls, slots, {}).soft.teacherMaxDay.length, 1); // 을 월 3시간
  assert.equal(verify(us, { ...s2, limits: { 을: { blocked: [], maxPerDay: 3 } } }, cls, slots, {}).soft.teacherMaxDay.length, 0); // 교사별 최대가 있으면 그것만
  // 교사 묶음: 묶음 제한이 든 교사에게 더해짐(계속 연결 — 교사 제한엔 안 적힘)
  const grp = { id: "g", name: "부장", members: ["을"], blocked: ["월1", "월2", "월3", "월4", "월5", "월6", "월7"], maxPerDay: 3 };
  assert.deepEqual(limitOf({ limits: { 을: { blocked: ["화1", "월1"], maxPerDay: 5 } }, limitGroups: [grp] }, "을"), { blocked: ["화1", "월1", "월2", "월3", "월4", "월5", "월6", "월7"], maxPerDay: 3 });
  assert.equal(limitOf({ limits: {}, limitGroups: [grp] }, "갑"), undefined);
  assert.equal(verify(us, { ...s2, limitGroups: [{ ...grp, blocked: [] }] }, cls, slots, {}).soft.teacherMaxDay.length, 0); // 묶음 하루 최대도 교사별 최대
  assert.ok(verify(us, { ...st, limitGroups: [grp] }, cls, slots, {}).hard.some((h) => h.text.startsWith("을 월") && h.text.includes("수업 불가 칸")));
  assert.ok(!verify(us, st, cls, slots, {}).hard.some((h) => h.text.includes("수업 불가 칸")));
  // 공강·진로는 같은 반 두 번에서 빼기
  const sv = { ...slots, "1|1|국어|1-1": ["월1", "화5"], "1|1|진로|1-1": ["월6"], "1|1|수학|1-1": ["화1", "수1", "목1"] };
  assert.equal(verify(us, st, cls, sv, {}).soft.teacherClassOnce.length, 0); // 갑 월: 국어 + 진로
  const hanmun = u("한문", 1, 1, "갑");
  assert.equal(verify([...us, hanmun], st, cls, { ...sv, [hanmun.key]: ["월3"] }, {}).soft.teacherClassOnce.length, 1); // 국어 + 한문은 셈
  // 몰림: 옮길 반 수업이 없는 학년은 세지 않음
  const tu: Unit[] = [{ key: "2|1|물리학|A·2-1", grade: 2, sem: 1, kind: "선택", subject: "물리학", category: "", target: "A·2-1", hours: 3, time: "A", col: "2-1" }];
  assert.equal(verify(tu, st, { 1: 0, 2: 1, 3: 0 } as Record<Grade, number>, { [tu[0].key]: ["월1", "월2", "월3"] }, { "2|A": ["월1", "월2", "월3"] }).soft.noClump.length, 0);
  assert.equal(verify([...tu, { ...us[0], key: "2|1|국어|2-1", grade: 2, target: "2-1" }], st, { 1: 0, 2: 1, 3: 0 } as Record<Grade, number>, { [tu[0].key]: ["월1", "월2", "월3"], "2|1|국어|2-1": ["화1", "화2"] }, { "2|A": ["월1", "월2", "월3"] }).soft.noClump.length, 1);
  // 모든 원칙에 반드시: 검사기는 위반으로, 계산기는 hard로
  const mustOf = (k: PrincipleKey) => ({ ...st, principles: { ...st.principles, [k]: { ...st.principles[k], must: true } } });
  const vt = verify(us, mustOf("noTriple"), cls, slots, {});
  assert.equal(vt.soft.noTriple.length, 0);
  assert.ok(vt.hard.some((h) => h.text.includes("반드시: 교사 3시간 이상 연속 금지")), JSON.stringify(vt.hard));
  const mustRun = solve({ units: only, st: { ...mustOf("noTriple"), limits: { 을: lock } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(mustRun.hard, 1); // 월4~월6에 묶여 피할 수 없음
  assert.equal(withRun.soft - mustRun.soft, principleScore(st.principles.noTriple));
  // 교사 4시간 이상 연속 금지(2026-12-29): 기본 꺼짐(옛 저장 파일도), 켜면 4시간부터만 셈
  assert.equal(st.principles.noQuad.on, false);
  assert.equal(withDefaults({ principles: { noTriple: { on: true, weight: 2 } } } as Partial<WeeklyYearState>).principles.noQuad.on, false);
  const { noQuad: _q, ...oldPr } = st.principles; // eslint-disable-line @typescript-eslint/no-unused-vars
  assert.equal(inputSig({ units: us, st, classes: cls }), inputSig({ units: us, st: { ...st, principles: oldPr as WeeklyYearState["principles"] }, classes: cls })); // 꺼진 noQuad는 지문에 안 들어감 → 옛 결과가 "오래됨"이 안 됨
  const q = { ...st, principles: { ...st.principles, noQuad: { on: true, weight: 2 as const } } };
  assert.notEqual(inputSig({ units: us, st: q, classes: cls }), inputSig({ units: us, st, classes: cls }));
  assert.equal(verify(us, q, cls, slots, {}).soft.noQuad.length, 0); // 을 월4~월6 3시간은 안 셈
  const us4 = [us[0], us[1], { ...us[2], hours: 4 }];
  const s4 = { ...slots, "1|1|수학|1-1": ["월3", "월4", "월5", "월6"] };
  const v4 = verify(us4, q, cls, s4, {});
  assert.deepEqual(v4.soft.noQuad, ["을 월3~월6 4시간 연속"]);
  assert.equal(v4.soft.noTriple.length, 1); // 3시간 원칙도 같이 셈
  assert.equal(verify(us4, { ...q, principles: { ...q.principles, noQuad: { ...q.principles.noQuad, breakLunch: true } } }, cls, s4, {}).soft.noQuad.length, 0); // 월3·4 | 월5·6
  assert.equal(verify(us4, { ...q, limits: { 을: { blocked: [], runsOk: true } } }, cls, s4, {}).soft.noQuad.length, 0); // 연강 원칙에서 빼기
  const qm = { ...q, principles: { ...q.principles, noQuad: { on: true, weight: 2 as const, must: true } } };
  const vq = verify(us4, qm, cls, s4, {});
  assert.equal(vq.soft.noQuad.length, 0);
  assert.ok(vq.hard.some((h) => h.text.includes("을 월3~월6 4시간 연속 (반드시: 교사 4시간 이상 연속 금지)")), JSON.stringify(vq.hard));
  // 계산기: 월3~월6에 묶인 을 수학 4시간 — 4번째 시간 1건만큼
  const only4 = [us4[2]];
  const lock4 = { blocked: frameSlots(st.frame).filter((x) => !["월3", "월4", "월5", "월6"].includes(x)) };
  const base4 = solve({ units: only4, st: { ...st, limits: { 을: lock4 } }, classes: cls, seed: 1, iterations: 2000 });
  const quad4 = solve({ units: only4, st: { ...q, limits: { 을: lock4 } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(quad4.soft - base4.soft, principleScore(q.principles.noQuad));
  assert.equal(solve({ units: only4, st: { ...q, limits: { 을: { ...lock4, runsOk: true } } }, classes: cls, seed: 1, iterations: 2000 }).soft, solve({ units: only4, st: { ...st, limits: { 을: { ...lock4, runsOk: true } } }, classes: cls, seed: 1, iterations: 2000 }).soft);
  const must4 = solve({ units: only4, st: { ...qm, limits: { 을: lock4 } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(must4.hard, 1);
  assert.equal(must4.soft, base4.soft);
  // 1교시 N번 이상 금지·점심 앞뒤 연속 N일 이상 금지(2026-12-29): 기본 꺼짐, 꺼지면 지문에 안 들어감
  assert.ok(!st.principles.firstPeriod.on && !st.principles.lunchJoin.on);
  assert.equal(st.principles.firstPeriod.n, 3);
  const { noQuad: _a, firstPeriod: _b, lunchJoin: _c, ...prePr } = st.principles; // eslint-disable-line @typescript-eslint/no-unused-vars
  assert.equal(inputSig({ units: us, st, classes: cls }), inputSig({ units: us, st: { ...st, principles: prePr as WeeklyYearState["principles"] }, classes: cls }));
  const pr = (k: PrincipleKey, n: number, must = false) => ({ ...st, principles: { ...st.principles, [k]: { on: true, weight: 2 as const, n, must } } });
  // 갑: 월1(국어)·화1(진로) = 1교시 2번
  assert.deepEqual(verify(us, pr("firstPeriod", 2), cls, slots, {}).soft.firstPeriod, ["갑 1교시 주 2번(2번 이상)"]);
  assert.equal(verify(us, pr("firstPeriod", 3), cls, slots, {}).soft.firstPeriod.length, 0);
  assert.ok(verify(us, pr("firstPeriod", 2, true), cls, slots, {}).hard.some((h) => h.text.includes("(반드시: 교사 1교시 수업 주 2번 이상 금지)")));
  // 을: 월4·월5(점심 앞뒤) = 1일
  assert.deepEqual(verify(us, pr("lunchJoin", 1), cls, slots, {}).soft.lunchJoin, ["을 점심 앞뒤(4·5교시) 연속 주 1일(월, 1일 이상)"]);
  assert.equal(verify(us, pr("lunchJoin", 2), cls, slots, {}).soft.lunchJoin.length, 0);
  assert.ok(verify(us, pr("lunchJoin", 1, true), cls, slots, {}).hard.some((h) => h.text.includes("(반드시: 교사 점심 앞뒤 연속 수업 주 1일 이상 금지)")));
  // 계산기: 월1·화1에 묶인 갑 국어 2시간 → n=2면 1건, n=1이면 2건, 반드시면 hard
  const only1 = [us[0]];
  const lock1 = { blocked: frameSlots(st.frame).filter((x) => !["월1", "화1"].includes(x)) };
  const solve1 = (s: WeeklyYearState) => solve({ units: only1, st: { ...s, limits: { 갑: lock1 } }, classes: cls, seed: 1, iterations: 2000 });
  const b1 = solve1(st);
  assert.equal(solve1(pr("firstPeriod", 2)).soft - b1.soft, principleScore(pr("firstPeriod", 2).principles.firstPeriod));
  assert.equal(solve1(pr("firstPeriod", 1)).soft - b1.soft, 2 * principleScore(pr("firstPeriod", 1).principles.firstPeriod));
  assert.equal(solve1(pr("firstPeriod", 3)).soft, b1.soft);
  assert.equal(solve1(pr("firstPeriod", 2, true)).hard, 1);
  // 계산기: 월4~월6에 묶인 을 수학 → 점심 앞뒤 1일
  const solveL = (s: WeeklyYearState) => solve({ units: only, st: { ...s, limits: { 을: lock } }, classes: cls, seed: 1, iterations: 2000 });
  assert.equal(solveL(pr("lunchJoin", 1)).soft - withRun.soft, principleScore(pr("lunchJoin", 1).principles.lunchJoin));
  assert.equal(solveL(pr("lunchJoin", 2)).soft, withRun.soft);
  assert.equal(solveL(pr("lunchJoin", 1, true)).hard, 1);
  // 학년 단위 원칙(같은 타임 하루 한 번): 하루뿐인 틀에 타임 2시간 → 반드시면 위반 1
  const one = { ...st, frame: { ...st.frame, days: ["월"], periods: { 월: 6 } } };
  const tu2: Unit[] = [{ ...tu[0], hours: 2 }];
  const c2 = { 1: 0, 2: 1, 3: 0 } as Record<Grade, number>;
  const tOnce = { ...one, principles: { ...one.principles, timeOnce: { ...one.principles.timeOnce, must: true } } };
  const soft1 = solve({ units: tu2, st: one, classes: c2, seed: 1, iterations: 2000 });
  const hard1 = solve({ units: tu2, st: tOnce, classes: c2, seed: 1, iterations: 2000 });
  assert.equal(soft1.hard, 0);
  assert.equal(hard1.hard, 1);
  assert.ok(verify(tu2, tOnce, c2, hard1.slots, hard1.times).hard.some((h) => h.text.includes("반드시: 같은 타임은 하루 한 번")));

  // 점검: 주 6시간 과목은 5일에 하루 한 번 불가 — 반드시면 '불가'
  const big = [u("영어", 2, 6, "병")];
  assert.ok(precheck(big, st, { 1: 2, 2: 0, 3: 0 } as Record<Grade, number>).some((i) => i.level === "원칙" && i.text.includes("영어 주 6시간")));
  assert.ok(precheck(big, sm, { 1: 2, 2: 0, 3: 0 } as Record<Grade, number>).some((i) => i.level === "불가" && i.text.includes("영어 주 6시간")));
  // 계산: 반드시로 켜면 같은 과목 하루 두 번이 남지 않음
  const sus = [u("국어", 1, 4, "갑"), u("수학", 1, 4, "을"), u("영어", 1, 4, "정"), u("과학", 1, 4, "무")];
  const out = solve({ units: sus, st: sm, classes: cls, seed: 4, iterations: 100_000 });
  const vv = verify(sus, sm, cls, out.slots, out.times);
  assert.equal(out.hard, 0);
  assert.equal(vv.hard.length, 0, JSON.stringify(vv.hard));
  // 하루 최대 반드시: 한 교사 8시간을 하루 2시간까지
  const s3 = { ...st, principles: { ...st.principles, teacherMaxDay: { on: true, weight: 2 as const, n: 2, must: true } } };
  const mu = [u("국어", 1, 4, "갑"), u("국어", 2, 4, "갑")];
  const out3 = solve({ units: mu, st: s3, classes: { 1: 2, 2: 0, 3: 0 } as Record<Grade, number>, seed: 5, iterations: 100_000 });
  assert.equal(out3.hard, 0);
  assert.equal(verify(mu, s3, { 1: 2, 2: 0, 3: 0 } as Record<Grade, number>, out3.slots, out3.times).hard.length, 0);
}

// 시수배정표 양식 내려받기: 7장, 칸 이름(나눈 타임은 반 칸 뒤, 아니면 "A(1)"), 위쪽 과목표·비고, 본조사 교사 블록, 다시 올리면 읽힘
{
  const U = (grade: Grade, kind: Unit["kind"], subject: string, category: string, target: string, hours: number, x: Partial<Unit> = {}): Unit =>
    ({ key: `${grade}|1|${subject}|${target}`, grade, sem: 1, kind, subject, category, target, hours, ...x });
  const tu: Unit[] = [
    U(1, "지정", "공통국어1", "국어", "1-1", 3, { cls: 1 }), U(1, "지정", "공통국어1", "국어", "1-2", 3, { cls: 2 }),
    U(1, "공강", GONGGANG, "", "1-1", 1, { cls: 1 }),
    U(2, "선택", "독서 토론과 글쓰기", "국어", "A·2-1", 3, { time: "A", col: "2-1" }), U(2, "선택", "독서 토론과 글쓰기", "국어", "D·2-2", 3, { time: "D", col: "2-2" }),
    U(2, "선택", "현대사회와 윤리", "사회", "A·2-2", 3, { time: "A", col: "2-2" }),
    U(2, "선택", "현대사회와 윤리1", "사회", "B·2-1", 3, { time: "B", col: "2-1" }), U(2, "선택", "현대사회와 윤리2", "사회", "B·2-2", 3, { time: "B", col: "2-2" }),
    U(3, "선택", "언어생활 탐구", "국어", "A·3-1", 3, { time: "A", col: "3-1" }),
    U(3, "선택", "논리와 사고", "교양", "B·3-1", 3, { time: "B", col: "3-1" }),
  ];
  const hc = { 1: 2, 2: 2, 3: 2 } as Record<Grade, number>;
  assert.deepEqual(hoursCols(tu, 1, 2), ["1", "2"]);
  assert.deepEqual(hoursCols(tu, 2, 2), ["1", "2", "A", "B1", "B2", "D"]); // B에 같은 과목 둘 → 반 칸 뒤에 타임 칸
  assert.deepEqual(hoursCols(tu, 3, 2), ["A(1)", "B(2)"]);
  const main = { teacherCounts: { 국어: 2, 사회: 1 }, headTeacherReductions: { 국어: 1 }, hoursDeductions: [{ name: "부장", category: "국어", sem1: 2, sem2: 0 }] };
  const wb = hoursTemplateBook(tu, 1, 2027, hc, main);
  assert.deepEqual(wb.SheetNames, [...HOURS_SHEETS]);
  const rowsOf = (n: string) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: "" }) as (string | number)[][];
  const kr = rowsOf("국어");
  assert.equal(kr[0][0], "2027학년도 1학기 (국어)과 시수 배정표");
  assert.deepEqual([kr[4][2], kr[4][7], kr[4][12]], ["1학년(6)", "2학년(6)", "3학년(3)"]);
  const line = (rows: (string | number)[][], s: string) => rows.find((r) => r[0] === s);
  assert.equal(line(kr, "공통국어1")?.[2], "3시간*2반=6");
  assert.equal(line(kr, "독서 토론과 글쓰기")?.[7], "3시간*2반(AD)=6");
  assert.equal(line(kr, "언어생활 탐구")?.[12], "3시간*1반(A)=3");
  assert.equal(String(kr[5][17]).split("\n\n")[0], "15-3시간\n수석교사 1시간\n부장 2시간\n평균(2명): 6시간");
  assert.equal(line(rowsOf("사회"), "현대사회와 윤리")?.[7], "3시간*3반(AB1B2)=9"); // 윤리1·2 = B타임을 나눈 것
  assert.ok(!rowsOf("사회").some((r) => r[0] === "현대사회와 윤리1"));
  const reqEnd = wb.Sheets["국어"]["!merges"]!.find((m) => m.s.r === 4 && m.s.c === 27)!.e.c; // 요청사항 칸 끝 = 총계 열(위·아래 표 오른쪽 끝이 같음)
  assert.equal(reqEnd, Math.max(30, kr[kr.findIndex((r) => r[0] === "교사명")].indexOf("총계")));
  for (const n of HOURS_SHEETS) assert.ok(!rowsOf(n).some((r) => r[0] === GONGGANG || r[0] === "논리와 사고"), n); // 공강·교양은 직접 적음
  const T0 = kr.findIndex((r) => r[0] === "교사명");
  assert.deepEqual([kr[T0 + 2][0], kr[T0 + 6][0], kr[T0 + 10][0]], ["국어1", "국어2", "부장"]);
  // 빈 양식을 그대로 올리면 아무것도 안 넣고 오류도 없음
  const buf = (w: XLSX.WorkBook) => XLSX.write(w, { type: "array", bookType: "xlsx" });
  const blank = importHoursTable(buf(wb), tu, 1)!;
  assert.deepEqual([Object.keys(blank.assign).length, blank.unmatched.length, blank.checks.length], [0, 0, 0], JSON.stringify(blank));
  // 채워서 올리면 읽힘: 국어1 = 공통국어1 1-1반 3시간, 사회1 = 현대사회와 윤리 B2 3시간
  const fill = (n: string, set: (rows: (string | number)[][], t0: number, totalC: number) => void) => {
    const rows = rowsOf(n);
    const t0 = rows.findIndex((r) => r[0] === "교사명");
    set(rows, t0, rows[t0].indexOf("총계"));
    wb.Sheets[n] = XLSX.utils.aoa_to_sheet(rows);
  };
  fill("국어", (rows, t0, tot) => Object.assign(rows[t0 + 2], { 1: "공통국어1", 2: 3, [tot]: 3 }));
  fill("사회", (rows, t0, tot) => Object.assign(rows[t0 + 2], { 1: "현대사회와 윤리", [rows[t0 + 1].indexOf("B2")]: 3, [tot]: 3 }));
  const back = importHoursTable(buf(wb), tu, 1)!;
  assert.equal(back.assign["1|1|공통국어1|1-1"], "국어1");
  assert.equal(back.assign["2|1|현대사회와 윤리2|B·2-2"], "사회1");
  assert.equal(back.unmatched.length, 0, JSON.stringify(back.unmatched));
  // 본조사 자료가 없으면 교사 블록 6개
  const noMain = XLSX.utils.sheet_to_json(hoursTemplateBook(tu, 1, 2027, hc).Sheets["수학"], { header: 1, defval: "" }) as string[][];
  assert.deepEqual(noMain.filter((r) => /^수학\d$/.test(r[0])).map((r) => r[0]), ["수학1", "수학2", "수학3", "수학4", "수학5", "수학6"]);
  // 체육·예술·생활·교양: 위쪽 과목표가 영역마다(체육 → 음악 → 미술, 정보 → … → 진로), 빈 영역은 이름만
  const art = [U(2, "선택", "미술 창작", "예술", "A·2-1", 2, { time: "A", col: "2-1" }), U(1, "지정", "음악", "예술", "1-1", 2, { cls: 1 }), U(1, "지정", "체육1", "체육", "1-1", 2, { cls: 1 })];
  const ab = hoursTemplateBook(art, 1, 2027, hc);
  const upper = (n: string) => (XLSX.utils.sheet_to_json(ab.Sheets[n], { header: 1, defval: "" }) as string[][]).slice(5).map((r) => r[0]).filter(Boolean);
  assert.deepEqual(upper("체육·예술").slice(0, 3), ["체육1", "음악", "미술 창작"]);
  assert.deepEqual(upper("생활·교양").slice(0, 6), ["정보", "한문", "일본어", "사서", "보건", "진로"]);
}

// 교과별 시수배정표(수기): 교사 블록, 강사, 3학년 A(1)·숫자 칸, 공강·진로는 반마다 한 명
{
  const U = (grade: Grade, kind: Unit["kind"], subject: string, target: string, hours: number, x: Partial<Unit> = {}): Unit =>
    ({ key: `${grade}|2|${subject}|${target}`, grade, sem: 2, kind, subject, category: "", target, hours, ...x });
  const hu: Unit[] = [
    U(1, "지정", "국어", "1-1", 4, { cls: 1 }), U(1, "지정", "국어", "1-2", 4, { cls: 2 }),
    U(1, "공강", GONGGANG, "1-1", 1, { cls: 1 }), U(1, "공강", GONGGANG, "1-2", 1, { cls: 2 }),
    U(1, "지정", "진로", "1-1", 1, { cls: 1 }), U(1, "지정", "진로", "1-2", 1, { cls: 2 }),
    U(3, "선택", "화법과 언어", "A·3-1", 4, { time: "A", col: "3-1" }),
    U(3, "선택", "논술", "G·3-3", 1, { time: "G", col: "3-3" }),
  ];
  const book = (rows: unknown[][]) => {
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(rows), "국어");
    return XLSX.write(w, { type: "array", bookType: "xlsx" });
  };
  const hr = importHoursTable(book([
    ["", "교과 요청사항: 4시간*2반=8"],
    ["", "과목명", "1학년", "", "소계", "3학년", "", "", "소계", "총계"],
    ["", "", 1, 2, "", "A(1)", "B(2)", 3, "", ""],
    ["국어1", "국어", 4, 2, 6, "", "", "", "", 7],
    ["갑", "공강", 1, "", 1, "", "", "", "", ""],
    ["(을)", "국어", "", 2, 2, "", "", "", "", 6], // 총계 6 ≠ 칸 5
    ["", "화법과언어", "", "", "", 2, "", "", 2, ""],
    ["", "공강시간", 1, "", 1, "", "", "", "", ""], // 1-1에 갑과 겹침
    ["미술 (병)", "화법과 언어", "", "", "", 2, "", "", 2, 6],
    ["", "논술(3)", "", "", "", "", "", 1, 1, ""], // 3학년 숫자 칸 → G타임 3-3 칸
    ["", "진로활동", 1, "", 1, "", "", "", "", ""],
    ["", "공강", "", "", 1, "", "", "", "", ""], // 소계 칸에만 → 반 모름
    ["", "진로(정훈)", "", 1, 1, "", "", "", "", ""], // 강사
  ]), hu, 2)!;
  assert.ok(hr);
  assert.equal(hr.assign["1|2|국어|1-1"], "갑");
  assert.equal(hr.assign["1|2|국어|1-2"], "갑 2, 을 2");
  assert.equal(hr.assign["3|2|화법과 언어|A·3-1"], "을 2, 병 2");
  assert.equal(hr.assign["3|2|논술|G·3-3"], "병");
  assert.equal(hr.assign["1|2|진로|1-1"], "병");
  assert.equal(hr.assign["1|2|진로|1-2"], "정훈");
  assert.equal(hr.assign["1|2|공강|1-1"], undefined); // 둘이 적혀 넣지 않음
  assert.deepEqual(hr.gaps.map((g) => `${g.grade}${g.kind} 겹침:${g.conflicts.map((c) => c.target + "=" + c.claims.map((x) => x.teacher).join("+"))} 빔:${g.holes.map((h) => h.target)} 모름:${g.unknown.map((x) => x.teacher)}`),
    ["1공강 겹침:1-1=갑+을 빔:1-2 모름:병"]);
  assert.deepEqual(hr.gaps[0].claimed, { 갑: 1, 을: 1, 병: 1 });
  assert.ok(hr.checks.some((c) => c.includes("을: 칸에 적힌 시간 5 ≠ 총계 6")), JSON.stringify(hr.checks));
  assert.equal(hr.checks.length, 1, JSON.stringify(hr.checks));
  assert.equal(hr.unmatched.length, 0, JSON.stringify(hr.unmatched));
  assert.equal(importHoursTable(book([["교사", "과목", "타임(동시수업명)/반"]]), hu, 2), null); // 시수배정표 아님
  // "이름(강사)": 괄호 안이 직책이면 괄호 밖이 이름 — 강사 둘이 "강사" 한 명으로 합쳐지던 버그
  const kr = importHoursTable(book([
    ["", "과목명", "1학년", "", "소계", "총계"],
    ["", "", 1, 2, "", ""],
    ["체육3", "국어", 4, "", 4, 5],
    ["무명(강사)", "진로(강사)", 1, "", 1, ""],
    ["정보1", "국어", "", 4, 4, 5],
    ["유명(시간강사)", "진로", "", 1, 1, ""],
  ]), hu, 2)!;
  assert.equal(kr.assign["1|2|국어|1-1"], "무명");
  assert.equal(kr.assign["1|2|국어|1-2"], "유명");
  assert.equal(kr.assign["1|2|진로|1-1"], "무명");
  assert.deepEqual(kr.roles, { 무명: "강사", 유명: "시간강사" });

  // 2027 1학기 모양: 3학년 "A(1)" 칸이 반마다 도는 지정 과목이면 그 반(A타임 아님), 2학년 "B1·B2"는 B타임 안의 첫째·둘째 칸
  const h2: Unit[] = [
    U(3, "지정", "독서와 작문", "3-1", 4, { cls: 1 }), U(3, "지정", "독서와 작문", "3-2", 4, { cls: 2 }), U(3, "지정", "독서와 작문", "3-3", 4, { cls: 3 }),
    U(3, "선택", "미적분Ⅱ", "A·3-1", 3, { time: "A", col: "3-1" }),
    U(3, "지정", "논술", "3-2", 3, { cls: 2 }), // 같은 이름 반 수업이 있어도 한 칸만 적힌 B(2) 논술은 B타임 쪽
    U(3, "선택", "논술", "B·3-1", 3, { time: "B", col: "3-1" }),
    U(2, "선택", "세계사", "B·2-8", 3, { time: "B", col: "2-8" }),
    U(2, "선택", "현대사회와 윤리1", "B·2-5", 3, { time: "B", col: "2-5" }),
    U(2, "선택", "현대사회와 윤리2", "B·2-6", 3, { time: "B", col: "2-6" }),
  ];
  const h2r = importHoursTable(book([
    ["", "과목명", "1학년", "소계", "2학년", "", "", "소계", "3학년", "", "", "소계", "총계"],
    ["", "", 1, "", "A", "B1", "B2", "", "A(1)", "B(2)", 3, "", ""],
    ["국어1", "독서와 작문", "", "", "", "", "", "", 4, 4, 4, 12, 12],
    ["수학1", "미적분Ⅱ", "", "", "", "", "", "", 3, "", "", 3, 6],
    ["", "논술", "", "", "", "", "", "", "", 3, "", 3, ""],
    ["사회1", "세계사", "", "", "", 3, "", 3, "", "", "", "", 9],
    ["", "현대 사회와 윤리", "", "", "", 3, 3, 6, "", "", "", "", ""],
  ]), h2, 2)!;
  assert.equal(h2r.assign["3|2|독서와 작문|3-1"], "국어1");
  assert.equal(h2r.assign["3|2|독서와 작문|3-2"], "국어1");
  assert.equal(h2r.assign["3|2|독서와 작문|3-3"], "국어1");
  assert.equal(h2r.assign["3|2|미적분Ⅱ|A·3-1"], "수학1");
  assert.equal(h2r.assign["3|2|논술|B·3-1"], "수학1");
  assert.equal(h2r.assign["3|2|논술|3-2"], undefined);
  assert.equal(h2r.assign["2|2|세계사|B·2-8"], "사회1");
  assert.equal(h2r.assign["2|2|현대사회와 윤리1|B·2-5"], "사회1");
  assert.equal(h2r.assign["2|2|현대사회와 윤리2|B·2-6"], "사회1");
  assert.equal(h2r.unmatched.length, 0, JSON.stringify(h2r.unmatched));
  assert.equal(h2r.checks.length, 0, JSON.stringify(h2r.checks));
  // ⑤ 점검: 공강·진로가 한 반에 두 명이면 경고, 진로 교사 없는 반 경고
  const pst: WeeklyYearState = { ...defaultYearState(), assign: { "1|2|공강|1-1": "갑 1, 을 1", "1|2|진로|1-1": "병" } };
  const two = hu.filter((u) => u.grade === 1).map((u) => (u.key === "1|2|공강|1-1" ? { ...u, hours: 2 } : u));
  const sp = splitUnits(two, pst.assign);
  const pi = precheck(sp.units, { ...pst, assign: sp.assign }, { 1: 2, 2: 0, 3: 0 });
  assert.ok(pi.some((i) => i.text.includes("공강 교사가 두 명 이상인 반 1-1")), JSON.stringify(pi));
  assert.ok(pi.some((i) => i.text.includes("진로 교사 없는 반 1-2")), JSON.stringify(pi));
}

// ⑤ 점검: 과목별 최소 교사 수 — 칸 10개 중 A타임 4시간이면 반 수업 칸 6개, 3반 × 4시간 = 12 → 2명
{
  const mk = (subject: string, target: string, hours: number, x: Partial<Unit>): Unit => ({ key: `3|1|${subject}|${target}`, grade: 3, sem: 1, kind: "지정", subject, category: "", target, hours, ...x });
  const mu = [1, 2, 3].flatMap((k) => [mk("확통", `3-${k}`, 4, { cls: k }), mk("물리", `A·3-${k}`, 4, { kind: "선택", time: "A", col: `3-${k}` })]);
  const mst: WeeklyYearState = { ...defaultYearState(), frame: { days: ["월", "화"], periods: { 월: 5, 화: 5 }, fixed: [], lunchAfter: 4 } };
  const run = (assign: Record<string, string>) => precheck(mu, { ...mst, assign }, { 1: 0, 2: 0, 3: 3 }).filter((i) => i.text.includes("교사 최소"));
  const one = run({ "3|1|확통|3-1": "갑", "3|1|확통|3-2": "갑", "3|1|확통|3-3": "갑" });
  assert.ok(one.some((i) => i.level === "불가" && i.text.includes("12시간 ÷ 교사 한 명이 맡을 수 있는 6시간") && i.text.includes("최소 2명인데 1명")), JSON.stringify(one));
  assert.deepEqual(run({ "3|1|확통|3-1": "갑", "3|1|확통|3-2": "갑", "3|1|확통|3-3": "을" }), []);
  assert.ok(run({ "3|1|확통|3-1": "갑" }).some((i) => i.level === "정보" && i.text.includes("최소 2명 필요(지금 1명 배정)")));
}


// 압핀 시수표 내려받기: 올리기(importApin)로 다시 읽으면 교사 배정이 그대로
{
  const U = (grade: Grade, kind: Unit["kind"], subject: string, target: string, hours: number, x: Partial<Unit> = {}): Unit =>
    ({ key: `${grade}|1|${subject}|${target}`, grade, sem: 1, kind, subject, category: x.category ?? "", target, hours, ...x });
  const au: Unit[] = [
    U(1, "지정", "국어", "1-1", 4, { cls: 1, category: "국어" }), U(1, "지정", "국어", "1-2", 4, { cls: 2, category: "국어" }),
    U(1, "공강", GONGGANG, "1-1", 1, { cls: 1 }),
    U(3, "선택", "화법과 언어", "A·3-2", 4, { time: "A", col: "3-2", category: "국어" }),
    U(3, "선택", "화법과 언어", "A·3-1", 4, { time: "A", col: "3-1", category: "국어" }),
    U(3, "선택", "기하", "A·3-3", 4, { time: "A", col: "3-3", category: "수학" }),
    U(3, "선택", "논술", "G·3-3", 1, { time: "G", col: "3-3", hourIdx: [4], timeHours: 5 }),
    U(2, "지정", "수학", "2-1", 3, { cls: 1 }), // 교사 없음
    U(3, "선택", "확률과 통계", "B·3-2", 3, { time: "B", col: "3-2", category: "수학" }),
  ];
  const as: Record<string, string> = {
    [au[0].key]: "갑", [au[1].key]: "갑 2, 을 2", [au[2].key]: "갑",
    [au[3].key]: "을 A1·A2, 정 A3·A4", [au[4].key]: "을 2, 병 2", [au[5].key]: "병", [au[6].key]: "병", [au[8].key]: "병",
  };
  const r = apinRows(au, as, 1, { 1: 2, 2: 1, 3: 3 });
  assert.deepEqual(r.aoa[1].slice(0, 3), ["교사", "과목", "타임(동시수업명)/반"]);
  assert.deepEqual(r.aoa[0].slice(3, 9), [1, "", 2, 3, "", ""]); // 학년은 첫 반 열에만
  assert.deepEqual(r.noTeacher, ["2학년 수학 2-1"]);
  assert.deepEqual(r.numbered, ["3학년 화법과 언어 A·3-1"]);
  // 계 = 교사가 있는 수업 시수 합 + 빈 칸 줄(B: 3-1·3-3 각 3, G: 3-1·3-2 각 5, 3-3은 G5만 차서 4)
  assert.equal(r.aoa.at(-1)!.at(-1), 4 + 4 + 1 + 4 + 4 + 4 + 1 + 3 + 6 + 14);
  const all = r.aoa.slice(2, -1);
  assert.deepEqual(all.map((x) => x[0]), ["갑", "갑", "을", "을", "을", "을", "을", "정", "정", ...Array(8).fill("병"), "B공강", ...Array(5).fill("G공강")]); // 시수가 가장 많은 교과(군) 순(병은 수학), 같은 과목·묶음은 한 줄, 빈 칸 줄은 맨 끝
  assert.equal(r.aoa[2][2], "Z"); // 공강은 Z타임
  // 빈 칸 줄: 번호 줄 아닌 B타임은 "B" 한 줄(3-1·3-3 칸), 번호 줄인 G타임은 빈 번호마다(3-3은 G5가 차 있어 G1~G4)
  const gaps = all.filter((x) => /공강$/.test(String(x[0]))).map((x) => [x[1], x[2], ...x.slice(3)].join(","));
  assert.deepEqual(gaps, [
    "BB,B,,,,3,,3,6", "GG,G1,,,,1,1,1,3", "GG,G2,,,,1,1,1,3", "GG,G3,,,,1,1,1,3", "GG,G4,,,,1,1,1,3", "GG,G5,,,,1,1,,2",
  ]);
  const body = all.filter((x) => !/공강$/.test(String(x[0])));
  // 3학년 A타임엔 나눠 맡은 수업이 있어 혼자 맡은 기하도 A1~A4 한 줄씩, 나눈 수업 없는 B타임은 "B" 그대로
  assert.deepEqual(body.filter((x) => x[0] === "병").map((x) => `${x[1]} ${x[2]}`), [
    "화법과 언어 A1", "화법과 언어 A2", "기하 A1", "기하 A2", "기하 A3", "기하 A4", "논술 G5", "확률과 통계 B",
  ]);
  assert.ok(body.filter((x) => x[1] === "기하").every((x) => x.at(-1) === 1));
  assert.equal(r.aoa[2][1], GONGGANG);
  const w = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(r.aoa), "교사별 시수표");
  const back = importApin(XLSX.write(w, { type: "array", bookType: "xlsx" }), au, 1, [])!;
  const norm = (t = "") => t.split(",").map((x) => x.trim()).sort().join(", ");
  assert.equal(back.assign[au[0].key], "갑");
  assert.equal(norm(back.assign[au[1].key]), "갑 2, 을 2");
  assert.equal(norm(back.assign[au[3].key]), "을 A1·A2, 정 A3·A4");
  assert.equal(norm(back.assign[au[4].key]), "병 A1·A2, 을 A3·A4"); // 을은 A·3-2에서 A1·A2를 쓰므로 A3·A4
  assert.equal(back.assign[au[5].key], "병");
  assert.equal(back.assign[au[6].key], "병"); // G5 한 시간을 혼자 맡음
  assert.equal(back.assign[au[8].key], "병");
  assert.deepEqual(back.guessed, []);
  assert.equal(back.unmatched.length, 7); // 공강 줄·빈 칸 줄(B공강 1, G공강 5)은 올리기에서 넣지 않음

  // 배치 결과를 주면 나눠 맡은 시간 번호 = 놓인 칸이 times의 몇 번째인가(반마다 같은 번호 = 같은 칸, 2026-12-28 압핀 미배정 원인)
  const pu = [U(2, "선택", "물리학", "A·2-1", 3, { time: "A", col: "2-1" }), U(2, "선택", "화학", "A·2-2", 3, { time: "A", col: "2-2" })];
  const pa = { [pu[0].key]: "갑 1, 을 2", [pu[1].key]: "병 2, 정 1" };
  const lab = (rr: ApinRows) => rr.aoa.slice(2, -1).map((x) => `${x[0]}${x[2]}`).sort();
  assert.deepEqual(lab(apinRows(pu, pa, 1, { 1: 0, 2: 2, 3: 0 })), ["갑A1", "병A1", "병A2", "을A2", "을A3", "정A3"]); // 앞에서부터
  const placedA = {
    times: { "2|A": ["월1", "화1", "수1"] },
    slots: { [`${pu[0].key}#갑`]: ["수1"], [`${pu[0].key}#을`]: ["화1", "월1"], [`${pu[1].key}#병`]: ["수1", "화1"], [`${pu[1].key}#정`]: ["월1"] },
  };
  assert.deepEqual(lab(apinRows(pu, pa, 1, { 1: 0, 2: 2, 3: 0 }, undefined, placedA)), ["갑A3", "병A2", "병A3", "을A1", "을A2", "정A1"]);
  assert.deepEqual(apinRows(pu, pa, 1, { 1: 0, 2: 2, 3: 0 }, undefined, placedA).numbered, []); // 배치로 정해져 경고 안 함

  // 줄임말로: 과목 칸만 ⑦ 줄임말(타임 글자 없이, 없으면 기본값 — 선택은 앞 3글자), 줄·시간은 그대로.
  // 두 과목 줄임말이 같아도(화언) 같은 교사·같은 번호 줄로 합치지 않음
  const ra = apinRows(au, as, 1, { 1: 2, 2: 1, 3: 3 }, { "화법과 언어": "화언", 기하: "화언", 국어: " 국 " });
  assert.equal(ra.aoa.length, r.aoa.length);
  ra.aoa.forEach((row, i) => assert.deepEqual([row[0], ...row.slice(2)], [r.aoa[i][0], ...r.aoa[i].slice(2)]));
  const sub = new Map(r.aoa.slice(2, -1).map((x, i) => [String(x[1]), String(ra.aoa[i + 2][1])]));
  assert.deepEqual(Object.fromEntries(sub), { [GONGGANG]: GONGGANG, 국어: "국", "화법과 언어": "화언", 기하: "화언", 논술: "논술", "확률과 통계": "확률과", BB: "BB", GG: "GG" });

  // 빈 칸은 기준 반만: 기준 반 2개, 선택 칸 3-4가 있어도 3-3은 채우지 않음
  const bu: Unit[] = [U(3, "선택", "기하", "A·3-1", 4, { time: "A", col: "3-1" }), U(3, "선택", "기하", "A·3-4", 4, { time: "A", col: "3-4" })];
  const br = apinRows(bu, { [bu[0].key]: "갑", [bu[1].key]: "을" }, 1, { 1: 0, 2: 0, 3: 2 });
  assert.deepEqual(br.aoa.slice(2, -1).filter((x) => x[0] === "A공강").map((x) => x.slice(1)), [["AA", "A", "", 4, "", "", 4]]);
}


// 학기 분리: 주간 틀·교사 제한·원칙은 학기마다 따로, 교사 배정 등은 함께. 옛 파일(bySem 없음)은 두 학기가 같은 값
{
  const y0 = withDefaults({ frame: { ...defaultYearState().frame, fixed: ["목7"] }, limits: { 갑: { blocked: ["월1"] } }, assign: { k: "갑" } });
  assert.deepEqual(forSem(y0, 1).frame.fixed, ["목7"]);
  assert.deepEqual(forSem(y0, 2).limits, { 갑: { blocked: ["월1"] } });
  // 1학기만 고침(설정 + 교사 배정)
  const s1 = forSem(y0, 1);
  const y1 = withSem(y0, 1, { ...s1, frame: { ...s1.frame, fixed: ["목7", "금7"] }, limits: {}, principles: { ...s1.principles, noTriple: { on: false, weight: 1 } }, assign: { ...s1.assign, k2: "을" } });
  assert.deepEqual(forSem(y1, 1).frame.fixed, ["목7", "금7"]);
  assert.deepEqual(forSem(y1, 1).limits, {});
  assert.equal(forSem(y1, 1).principles.noTriple.on, false);
  assert.deepEqual(forSem(y1, 2).frame.fixed, ["목7"]); // 2학기는 그대로
  assert.deepEqual(forSem(y1, 2).limits, { 갑: { blocked: ["월1"] } });
  assert.equal(forSem(y1, 2).principles.noTriple.on, true);
  assert.deepEqual(forSem(y1, 2).assign, { k: "갑", k2: "을" }); // 교사 배정은 함께(키에 학기가 들어 있음)
  // 2학기를 고쳐도 1학기는 그대로
  const s2 = forSem(y1, 2);
  const y2 = withSem(y1, 2, { ...s2, frame: { ...s2.frame, periods: { ...s2.frame.periods, 수: 6 } } });
  assert.equal(forSem(y2, 2).frame.periods.수, 6);
  assert.equal(forSem(y2, 1).frame.periods.수, 7);
  assert.deepEqual(forSem(y2, 1).frame.fixed, ["목7", "금7"]);
  // 저장 파일에 없던 새 원칙도 학기 설정에 채워짐
  const y3 = withDefaults({ ...y2, bySem: { ...y2.bySem, 1: { ...y2.bySem![1]!, principles: {} as WeeklyYearState["principles"] } } });
  assert.equal(forSem(y3, 1).principles.noTriple.on, true);
}

// ④ 교과 같은 시간 중복 금지: 타임 칸·구획·전체 시간으로 피할 수 없는 경우만 알림
{
  const sf: WeeklyYearState = { ...defaultYearState(), frame: { days: ["월", "화"], periods: { 월: 3, 화: 3 }, fixed: [], lunchAfter: 2 } };
  const mk = (grade: Grade, kind: Unit["kind"], subject: string, target: string, extra: Partial<Unit>): Unit => ({ key: `${grade}|1|${subject}|${target}`, grade, sem: 1, kind, subject, category: "", target, hours: 2, ...extra });
  const us = [
    mk(3, "선택", "화학실험", "A·3-1", { time: "A", col: "3-1", hours: 3 }),
    mk(3, "선택", "물리실험", "A·3-2", { time: "A", col: "3-2", hours: 3 }),
    mk(2, "구획", "체육", "2-1", { cls: 1, band: "B" }),
    mk(2, "구획", "체육", "2-2", { cls: 2, band: "B" }),
    mk(2, "선택", "문학", "B·2-1", { time: "B", col: "2-1", hours: 3 }),
    mk(1, "지정", "체육1", "1-1", { cls: 1, hours: 3 }),
  ];
  const run = (sameTime: WeeklyYearState["sameTime"]) => sameTimeCheck(us, { ...sf, sameTime }).map((i) => `${i.level} ${i.text}`);
  const lab = (cap: number, must = true) => [{ id: "a", name: "과학실", cap, must, subjects: ["3|화학실험", "3|물리실험"] }];
  assert.ok(run(lab(1)).some((t) => t.startsWith("불가") && t.includes("A타임에 화학실험·물리실험 칸 2개가 같은 시간")), run(lab(1)).join("\n"));
  assert.ok(run(lab(1, false)).some((t) => t.startsWith("원칙")));
  assert.deepEqual(run(lab(2)).filter((t) => !t.startsWith("정보")), []);
  // 구획: 2반 × 2시간 = 4시간 > 1반 × B타임 3시간 → 불가, 2반까지면 됨
  const pe = (cap: number) => [{ id: "b", name: "운동장", cap, must: true, subjects: ["2|체육", "1|체육1"] }];
  assert.ok(run(pe(1)).some((t) => t.includes("B타임 구획 체육 2반 4시간 > 1반 × 3시간")), run(pe(1)).join("\n"));
  assert.ok(run(pe(1)).some((t) => t.includes("주 7시간 > 1반 × 칸 6개")));
  assert.deepEqual(run(pe(2)).filter((t) => !t.startsWith("정보")), []);
  // 이 학기에 묶음 과목이 없으면 정보만
  assert.deepEqual(run([{ id: "c", name: "미술실", cap: 1, must: true, subjects: ["1|미술"] }]), ["정보 1학기 '미술실'(같은 시간 1반까지): 이 학기에 묶음 과목 수업이 없음"]);
}

// ⑦ 계산이 중복 금지를 지킴: 1학년 3반 체육 2시간씩(6시간)을 칸 6개에 1반씩, 2학년 실험은 3학년 A타임(과학실) 시간을 피함
{
  const sf: WeeklyYearState = { ...defaultYearState(), frame: { days: ["월", "화"], periods: { 월: 3, 화: 3 }, fixed: [], lunchAfter: 2 } };
  const mk = (grade: Grade, kind: Unit["kind"], subject: string, target: string, extra: Partial<Unit>): Unit => ({ key: `${grade}|1|${subject}|${target}`, grade, sem: 1, kind, subject, category: "", target, hours: 2, ...extra });
  const us: Unit[] = [1, 2, 3].flatMap((k) => [mk(1, "지정", "체육1", `1-${k}`, { cls: k }), mk(1, "지정", "국어", `1-${k}`, { cls: k, hours: 4 })]);
  us.push(mk(2, "지정", "실험", "2-1", { cls: 1 }), mk(2, "지정", "수학", "2-1", { cls: 1, hours: 4 }), mk(3, "선택", "화학실험", "A·3-1", { time: "A", col: "3-1", hours: 3 }));
  const assign = Object.fromEntries(us.map((u, i) => [u.key, `교사${i}`]));
  const sameTime = [
    { id: "pe", name: "체육", cap: 1, must: true, subjects: ["1|체육1"] },
    { id: "lab", name: "과학실", cap: 1, must: true, subjects: ["2|실험", "3|화학실험"] },
  ];
  const cls = { 1: 3, 2: 1, 3: 0 } as Record<Grade, number>;
  const out = solve({ units: us, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, iterations: 50_000 });
  assert.equal(out.hard, 0);
  const pe = us.filter((u) => u.subject === "체육1").flatMap((u) => out.slots[u.key]);
  assert.equal(new Set(pe).size, 6, pe.join());
  const a = new Set(out.times["3|A"]);
  assert.ok(out.slots["2|1|실험|2-1"].every((x) => !a.has(x)), `${out.slots["2|1|실험|2-1"]} / ${[...a]}`);
  // 묶음이 없으면 체육이 겹쳐도 위반이 아님(같은 입력에서 묶음만 비용을 만든다)
  const free = solve({ units: us, st: { ...sf, assign }, classes: cls, seed: 7, iterations: 50_000 });
  assert.equal(free.hard, 0);
  // 체육 3시간씩(9시간 > 칸 6개 × 1반): 반드시 → 위반 3, 되도록 → 위반 없이 원칙 점수 9(3점 × 3)
  const us9 = us.map((u) => (u.subject === "체육1" ? { ...u, hours: 3 } : u.subject === "국어" ? { ...u, hours: 3 } : u));
  assert.equal(solve({ units: us9, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, iterations: 50_000 }).hard, 3);
  const soft9 = solve({ units: us9, st: { ...sf, assign, sameTime: sameTime.map((x) => ({ ...x, must: false })) }, classes: cls, seed: 7, iterations: 50_000 });
  assert.equal(soft9.hard, 0);
  assert.ok(soft9.soft >= 9, String(soft9.soft));
  // 2단계 담금질: 2단계(원칙 줄이기)에 들어간 뒤로 가장 좋은 배치의 위반은 0에서 늘지 않음
  const phases: number[][] = [];
  const two = solve({ units: us, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, phase1: 50_000, iterations: 50_000 }, (p) => phases.push([p.phase, p.bestHard]));
  assert.equal(two.hard, 0);
  assert.ok(phases.some(([ph]) => ph === 2) && phases.every(([ph, h]) => ph === 1 || h === 0), JSON.stringify(phases.slice(0, 5)));
  // 진행 중에 가장 좋은 배치를 꺼내 봐도(worker가 원칙 어긋남을 세려고) 계산 결과는 그대로, 마지막 best()는 결과와 같음
  let lastBest: { slots: Record<string, string[]>; times: Record<string, string[]> } | null = null;
  const peeked = solve({ units: us, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, phase1: 50_000, iterations: 50_000 }, (_, best) => (lastBest = best()));
  assert.deepEqual([peeked.slots, peeked.times, peeked.hard, peeked.soft], [two.slots, two.times, two.hard, two.soft]);
  assert.deepEqual([lastBest!.slots, lastBest!.times], [two.slots, two.times]);
  // worker: 2단계 진행 보고에 검사기로 센 원칙 어긋남(bestSoft)이 붙고, 1단계엔 없음
  const msgs: { type: string; p?: { phase: number; bestSoft?: number } }[] = [];
  (globalThis as unknown as { self: object }).self = { postMessage: (m: (typeof msgs)[number]) => msgs.push(m) };
  await import("./solver.worker");
  const wIn = { units: us, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, phase1: 50_000, iterations: 50_000 };
  (globalThis as unknown as { self: { onmessage: (e: { data: typeof wIn }) => void } }).self.onmessage({ data: wIn });
  const prog = msgs.filter((m) => m.type === "progress").map((m) => m.p!);
  assert.ok(prog.some((p) => p.phase === 2) && prog.every((p) => (p.phase === 2 ? Number.isInteger(p.bestSoft) && p.bestSoft! >= 0 : p.bestSoft === undefined)), JSON.stringify(prog.slice(0, 3)));
  assert.equal(msgs.at(-1)!.type, "done");
  // 1단계에서 위반을 못 없애면(9시간 > 칸 6개) quitIfHard 로 2단계 없이 끝남
  const quit: number[] = [];
  const q9 = solve({ units: us9, st: { ...sf, assign, sameTime }, classes: cls, seed: 7, phase1: 20_000, iterations: 50_000, quitIfHard: true }, (p) => quit.push(p.phase));
  assert.ok(q9.hard > 0 && !quit.includes(2), `${q9.hard} ${quit}`);
  // 검사기(계산기와 따로 셈): 계산 결과는 위반 0, 체육 두 반을 한 칸에 몰면 위반·되도록이면 원칙
  const sst = { ...sf, assign, sameTime };
  assert.deepEqual(verify(us, sst, cls, out.slots, out.times).hard, []);
  const k1 = "1|1|체육1|1-1", k2 = "1|1|체육1|1-2";
  const piled = { ...out.slots, [k2]: [out.slots[k1][0], out.slots[k2][1]] };
  const pv = verify(us, sst, cls, piled, out.times);
  assert.ok(pv.hard.some((i) => i.text === `'체육' ${out.slots[k1][0]}: 2반 > 같은 시간 1반까지 (체육1 1-1, 체육1 1-2)`), pv.hard.map((i) => i.text).join("\n"));
  const sv = verify(us, { ...sst, sameTime: sameTime.map((x) => ({ ...x, must: false })) }, cls, piled, out.times);
  assert.ok(!sv.hard.some((i) => i.text.startsWith("'체육'")));
  assert.equal(sv.soft.sameTime.length, 1);
  // 손으로 바꾸기 후보도 검사기를 거쳐 중복 금지를 셈: 1-2 체육을 1-1 체육 칸으로 옮기는 후보는 새 위반
  const c12 = candidates(us, sst, cls, { slots: out.slots, times: out.times }, { kind: "L", key: k2, slot: out.slots[k2][0] });
  const into = c12.find((x) => x.to === out.slots[k1][0]);
  assert.ok(into && into.newHard.some((t) => t.startsWith("'체육'")), JSON.stringify(into?.newHard));
}

console.log("selfcheck ok —", units.length, "units");
