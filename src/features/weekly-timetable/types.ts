// 요일·교시 배치 탭의 자료 모양.
// 이 탭이 새로 받는 것은 주간 틀·교사 배정·교사 제한·원칙뿐이고, 수업 목록은 다른 탭 자료(편성표·타임별 시간표·타임 배정)에서 계산합니다.

export type Grade = 1 | 2 | 3;
export type Sem = 1 | 2;
export type UnitKind = "지정" | "교차이수" | "구획" | "선택" | "공강" | "추가" | "전원선택";
/** 공강 수업의 과목 이름(고정 칸을 공강으로 정하면 반마다 생기는 수업) */
export const GONGGANG = "공강";

/** 수업 하나 = 교사 한 명이 맡는 주당 몇 시간짜리 수업(반 하나 또는 타임 칸 하나) */
export interface Unit {
  key: string; // `${grade}|${sem}|${subject}|${target}` — 교사 배정의 키
  grade: Grade;
  sem: Sem;
  kind: UnitKind;
  subject: string;
  category: string; // 교과(군). 모르면 ""
  target: string; // 반 "1-3" 또는 타임 칸 "A·3-5"
  cls?: number; // 반 고정 수업의 반 번호
  time?: string; // 선택 수업의 타임(A~)
  col?: string; // 선택 수업의 칸("3-5")
  room?: string; // 선택 수업의 교실 = 선택과목 변경 탭 칸 이름 그대로("3-9 (정보실)")
  band?: string; // 구획 수업이 들어가는 타임(A~). 타임 배정 탭의 계산(computeFixedBands)을 그대로 다시 돌려 얻음
  hours: number;
  pin?: string[]; // 꼭 이 칸에 놓을 시간(고정 칸 내용 = 공강·과목 지정). 계산은 이 시간을 움직이지 않음
  note?: string; // "확인 필요" 등 화면 안내
}

/** 주간 틀. 칸 이름은 요일+교시("월1") */
export interface WeeklyFrame {
  days: string[];
  periods: Record<string, number>;
  fixed: string[]; // 기본 고정 칸(창체 등). 반별로 다르면 WeeklyYearState.classFixed
  lunchAfter: number; // 이 교시 뒤가 점심(연속 계산엔 이어진 것으로 셈)
}

/** 고정 칸 하나에 들어갈 것. 비움 = 예전과 같음(② '고정 칸 OK' 과목만 들어감) */
/** ② 수업 목록에서 직접 추가한 반 수업(편성표·타임 배정에서 못 가져오는 것). 지정 과목처럼 반마다 하나 */
export interface ExtraSubject {
  id: string;
  grade: Grade;
  subject: string;
  category: string;
  hours: Record<Sem, number>; // 학기별 주당 시수(0 = 그 학기 없음)
  classes: number[]; // 대상 반. 비어 있으면 학년 전체 반
}

export interface FixedSpec {
  kind: "비움" | "창체" | "공강" | "과목";
  label?: string; // 창체 이름(자율·동아리 등)
  subject?: string; // 과목 지정
}

export interface TeacherLimit {
  blocked: string[]; // 수업 불가 칸
  maxPerDay?: number;
}

export type PrincipleKey = "noTriple" | "teacherClassOnce" | "classSubjectOnce" | "timeOnce" | "amPm" | "noClump";
export interface Principle {
  on: boolean;
  weight: 1 | 2 | 3; // 낮음·보통·높음
}

export interface WeeklyYearState {
  frame: WeeklyFrame;
  classes: Partial<Record<Grade, number>>; // 비어 있으면 자동(명단) 또는 8
  assign: Record<string, string>; // Unit.key → 교사
  limits: Record<string, TeacherLimit>;
  principles: Record<PrincipleKey, Principle>;
  /** 교차이수 짝 → 1학기에 짝의 첫 과목을 듣는 반 번호. 없으면 앞쪽 절반 */
  cross: Record<string, number[]>;
  excluded: string[]; // `${grade}|${sem}|${subject}` — 수업 목록에서 뺀 과목
  extraSubjects: ExtraSubject[];
  /** 반("1-3") → 그 반의 고정 칸 전체. 없으면 frame.fixed */
  classFixed: Record<string, string[]>;
  /** 고정 칸에 들어가도 되는 과목 이름(다른 칸에도 들어갈 수 있음) */
  fixedSubjects: string[];
  /** 기본 고정 칸 내용: 칸 → 내용. 없으면 비움 */
  fixedSpec: Record<string, FixedSpec>;
  /** 반별 예외: "1-3" → 칸 → 내용. 없으면 기본(fixedSpec)을 따름 */
  classFixedSpec: Record<string, Record<string, FixedSpec>>;
  /** 배치 계산 결과(학기별) */
  result: Partial<Record<Sem, Placement>>;
}

/** 배치 결과. 칸 이름 목록은 시수만큼(같은 칸이 두 번 나올 수 있음 = 겹침) */
export interface Placement {
  at: string; // 계산한 때(ISO)
  sig: string; // 계산에 쓴 입력의 지문 — 입력이 바뀌면 "결과가 오래됨"
  seed: number;
  slots: Record<string, string[]>; // Unit.key → 칸들(선택 수업은 타임의 칸)
  times: Record<string, string[]>; // `${grade}|${time}` → 칸들
  hard: number; // 반드시 지킬 것 위반 수(계산기 기준)
  soft: number;
  edits?: { at: string; text: string }[]; // ⑦에서 손으로 바꾼 기록(다시 계산하면 사라짐)
}

export const fixedOf = (st: Pick<WeeklyYearState, "frame" | "classFixed">, grade: Grade, cls: number) =>
  st.classFixed[`${grade}-${cls}`] ?? st.frame.fixed;

export type FixedSt = Pick<WeeklyYearState, "frame" | "classFixed" | "fixedSpec" | "classFixedSpec" | "fixedSubjects">;
const EMPTY: FixedSpec = { kind: "비움" };
/** 반의 고정 칸 s에 들어갈 것(반별 예외 → 기본 → 비움). 옛 저장 파일엔 fixedSpec이 없을 수 있음 */
export const specOf = (st: Pick<FixedSt, "fixedSpec" | "classFixedSpec">, grade: Grade, cls: number, s: string): FixedSpec =>
  st.classFixedSpec?.[`${grade}-${cls}`]?.[s] ?? st.fixedSpec?.[s] ?? EMPTY;
/** 고정 칸 s에 이 과목이 들어가도 되는지 */
export function fixedAllows(st: FixedSt, grade: Grade, cls: number, s: string, subject: string): boolean {
  const sp = specOf(st, grade, cls, s);
  if (sp.kind === "비움") return st.fixedSubjects.includes(subject);
  if (sp.kind === "과목") return sp.subject === subject;
  if (sp.kind === "공강") return subject === GONGGANG;
  return false; // 창체
}
/** 화면·엑셀에 적을 이름. 비움은 "고정 칸" */
export const specLabel = (sp: FixedSpec) =>
  sp.kind === "창체" ? sp.label?.trim() || "창체" : sp.kind === "공강" ? GONGGANG : sp.kind === "과목" ? sp.subject || "과목 지정" : "고정 칸";

export const PRINCIPLES: { key: PrincipleKey; label: string; hint: string }[] = [
  { key: "noTriple", label: "교사 3시간 이상 연속 금지", hint: "점심을 사이에 둔 4·5교시도 이어진 것으로 셉니다." },
  { key: "teacherClassOnce", label: "교사가 하루에 같은 반 두 번 금지", hint: "두 과목을 같은 반에 가르쳐도 하루 한 번만 들어갑니다." },
  { key: "classSubjectOnce", label: "한 반에 같은 과목은 하루 한 번", hint: "" },
  { key: "timeOnce", label: "같은 타임은 하루 한 번", hint: "선택과목 타임(A~)이 하루에 두 번 나오지 않게 합니다." },
  { key: "amPm", label: "오전·오후 균형", hint: "타임마다 오전·오후를 섞고, 시수가 많은 과목은 오전·오후 모두에 둡니다." },
  { key: "noClump", label: "요일·교시 몰림 금지", hint: "이동수업 3시간 연속 같은 몰림을 피합니다." },
];

export function defaultYearState(): WeeklyYearState {
  return {
    // 확인 필요: 학교 실제 틀로 바꿔 쓰는 기본값
    frame: { days: ["월", "화", "수", "목", "금"], periods: { 월: 7, 화: 7, 수: 7, 목: 7, 금: 7 }, fixed: [], lunchAfter: 4 },
    classes: {},
    assign: {},
    limits: {},
    principles: Object.fromEntries(PRINCIPLES.map((p) => [p.key, { on: true, weight: 2 }])) as Record<PrincipleKey, Principle>,
    cross: {},
    excluded: [],
    extraSubjects: [],
    classFixed: {},
    fixedSubjects: [],
    fixedSpec: {},
    classFixedSpec: {},
    result: {},
  };
}

export const slotName = (day: string, period: number) => `${day}${period}`;

export function frameSlots(f: WeeklyFrame): string[] {
  return f.days.flatMap((d) => Array.from({ length: f.periods[d] ?? 0 }, (_, i) => slotName(d, i + 1)));
}

/** "월1 월3-5, 화" → ["월1","월3","월4","월5","화1".."화7"]. 모르는 토큰은 bad 로 돌려줌 */
export function parseSlots(text: string, f: WeeklyFrame): { slots: string[]; bad: string[] } {
  const slots: string[] = [];
  const bad: string[] = [];
  for (const tok of text.split(/[\s,]+/).filter(Boolean)) {
    const m = tok.match(/^([월화수목금토])(?:(\d+)(?:[-~](\d+))?)?$/);
    if (!m || !f.days.includes(m[1])) {
      bad.push(tok);
      continue;
    }
    const max = f.periods[m[1]] ?? 0;
    const a = m[2] ? Number(m[2]) : 1;
    const b = m[3] ? Number(m[3]) : m[2] ? a : max;
    if (a < 1 || a > max) {
      bad.push(tok); // 그 요일에 없는 교시 — 오타일 수 있어 조용히 버리지 않는다
      continue;
    }
    for (let p = a; p <= Math.min(b, max); p++) slots.push(slotName(m[1], p));
  }
  return { slots: [...new Set(slots)], bad };
}
