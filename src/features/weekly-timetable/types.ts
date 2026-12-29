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
  /** 분담 수업으로 나뉜 선택 수업: 타임의 몇 시간만 씀(어느 시간인지는 계산기가 그 칸 안에서 고름). timeHours = 그 타임 전체 시수 */
  partial?: boolean;
  timeHours?: number;
  /** 타임 안에서 이 수업이 듣는 시간 번호(0부터, 압핀의 A1·A2 = [0,1]). 있으면 계산이 바꾸지 않음 — 같은 번호끼리 같은 칸 */
  hourIdx?: number[];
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

/** 선택과목 변경 탭에 없는 타임(예: 3학년 G)을 이 탭에서 만든 것. text 한 줄 = 칸 하나("3-1: 논리학 G1·G2, 스포츠 G3, …") */
export interface CustomTime {
  id: string;
  grade: Grade;
  sem: Sem;
  time: string;
  hours: number;
  text: string;
}

export interface FixedSpec {
  kind: "비움" | "창체" | "공강" | "과목";
  label?: string; // 창체 이름(자율·동아리 등)
  subject?: string; // 과목 지정
}

export interface TeacherLimit {
  blocked: string[]; // 수업 불가 칸
  maxPerDay?: number;
  runsOk?: boolean; // 일부러 몰아 둔 교사: '교사 3시간 이상 연속 금지' 원칙을 세지 않음
}

/** 교사 묶음(부장교사 등): 든 교사 모두에게 같은 제한을 더함. 교사 제한에 옮겨 적지 않고 계산할 때마다 limitOf로 합침 */
export interface LimitGroup extends TeacherLimit {
  id: string;
  name: string;
  members: string[];
  note?: string; // 두 줄 시간표 비고 칸에 적을 말("부장"). 비면 안 적음
}

export type NoteChoice = "role" | "group" | "both";

/** 교과 같은 시간 중복 금지(운동장을 같이 쓰는 체육, 같은 특별실을 쓰는 과목 등): 한 칸에 묶음 과목 수업이 cap개를 넘지 않게.
 *  반 수업 1시간 = 1, 선택 타임은 칸(교실) 하나 = 1 */
export interface SameTimeLimit {
  id: string;
  name: string;
  cap: number; // 같은 시간에 열 수 있는 반(수업) 수
  subjects: string[]; // `${학년}|${과목}` — 묶음에 든 과목
  must: boolean; // true = 반드시 지킴(어기면 위반), false = 되도록(원칙 점수)
}
export const sameTimeKey = (grade: Grade, subject: string) => `${grade}|${subject}`;
/** "되도록" 묶음을 넘긴 수업 1개의 원칙 점수(원칙 중요도 7.5와 같음 — principleScore 참고) */
export const SAME_TIME_WEIGHT = 3;

/** 교사 한 명의 실제 제한 = 자기 제한 + 든 묶음들(불가 칸은 합침, 하루 최대는 가장 작은 값) */
export function limitOf(st: Pick<WeeklyYearState, "limits" | "limitGroups">, t: string): TeacherLimit | undefined {
  const own = st.limits[t];
  const gs = (st.limitGroups ?? []).filter((g) => g.members.includes(t));
  if (!gs.length) return own;
  const all: TeacherLimit[] = own ? [own, ...gs] : gs;
  const maxes = all.flatMap((l) => (l.maxPerDay ? [l.maxPerDay] : []));
  return { blocked: [...new Set(all.flatMap((l) => l.blocked))], ...(maxes.length ? { maxPerDay: Math.min(...maxes) } : {}), ...(all.some((l) => l.runsOk) ? { runsOk: true } : {}) };
}

export type PrincipleKey = "noTriple" | "noQuad" | "teacherMaxDay" | "firstPeriod" | "lunchJoin" | "teacherClassOnce" | "classSubjectOnce" | "timeOnce" | "amPm" | "noClump";
export interface Principle {
  on: boolean;
  weight: 1 | 2 | 3; // 옛 낮음·보통·높음 — level이 없을 때만 읽음
  level?: number; // 중요도 1~10(2026-12-28~)
  must?: boolean; // 반드시 지킴(어기면 위반)
  n?: number; // teacherMaxDay: 하루 최대 시간(이만큼까지 됨). firstPeriod·lunchJoin: 주에 이 수 이상이면 셈(이름의 N)
  breakLunch?: boolean; // noTriple·noQuad: 점심에서 끊어 셈
}

export interface WeeklyYearState {
  frame: WeeklyFrame;
  classes: Partial<Record<Grade, number>>; // 비어 있으면 자동(명단) 또는 8
  assign: Record<string, string>; // Unit.key → 교사. 분담 수업은 "김교사 2, 이교사 1"(lib/units.ts parseShares)
  homeroom: Record<string, string>; // 반 "1-3" → 담임 교사(두 줄 시간표 내보내기의 담임 열)
  roles?: Record<string, string>; // 교사 → 직책(시수배정표 "이름(강사)"에서 읽음). 두 줄 시간표 비고에 씀. 옛 저장 파일엔 없음
  /** 직책과 교사 묶음 비고가 둘 다 있는 교사 → 비고에 적을 것. 없으면 둘 다 */
  noteChoice?: Record<string, NoteChoice>;
  abbr: Record<string, string>; // 과목(또는 창체 이름) → 두 줄 시간표 칸에 적을 줄임말. 없으면 lib/export.ts shortName 기본값
  limits: Record<string, TeacherLimit>;
  limitGroups?: LimitGroup[]; // 옛 저장 파일엔 없음
  sameTime?: SameTimeLimit[]; // ④ 교과 같은 시간 중복 금지. 옛 저장 파일엔 없음
  principles: Record<PrincipleKey, Principle>;
  /** 교차이수 짝 → 1학기에 짝의 첫 과목을 듣는 반 번호. 없으면 앞쪽 절반 */
  cross: Record<string, number[]>;
  excluded: string[]; // `${grade}|${sem}|${subject}` — 수업 목록에서 뺀 과목
  extraSubjects: ExtraSubject[];
  customTimes: CustomTime[];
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
  /** 학기마다 따로 쓰는 설정(① 주간 틀·고정 칸, ④ 교사 제한, ⑥ 원칙). 없는 학기는 위의 같은 이름 값(옛 저장 파일 = 두 학기 공통)을 씀 */
  bySem?: Partial<Record<Sem, SemSettings>>;
}

/** 학기마다 따로 저장하는 항목 */
export const SEM_FIELDS = ["frame", "classFixed", "fixedSubjects", "fixedSpec", "classFixedSpec", "limits", "limitGroups", "sameTime", "principles"] as const;
export type SemSettings = Pick<WeeklyYearState, (typeof SEM_FIELDS)[number]>;
export const pickSem = (y: WeeklyYearState) => Object.fromEntries(SEM_FIELDS.map((k) => [k, y[k]])) as SemSettings;
/** 그 학기 설정을 위 항목에 펼친 상태 — 화면·계산은 이것만 봄 */
export function forSem(y: WeeklyYearState, sem: Sem): WeeklyYearState {
  const p = y.bySem?.[sem];
  return p ? { ...y, ...p, principles: { ...defaultYearState().principles, ...p.principles } } : y;
}
/** forSem 상태를 고친 결과 next를 저장용으로 되돌림: 학기 설정은 bySem[sem]에만, 위 항목(다른 학기의 기본값)은 그대로 */
export function withSem(y: WeeklyYearState, sem: Sem, next: WeeklyYearState): WeeklyYearState {
  return { ...next, ...pickSem(y), bySem: { ...y.bySem, ...next.bySem, [sem]: pickSem(next) } };
}

/** 배치 결과. 칸 이름 목록은 시수만큼(같은 칸이 두 번 나올 수 있음 = 겹침) */
export interface Placement {
  at: string; // 계산한 때(ISO)
  sig: string; // 계산에 쓴 입력의 지문 — 입력이 바뀌면 "결과가 오래됨"
  seed: number;
  lastSeed?: number; // 마지막으로 끝낸 시도의 번호 — 다시 계산하면 그다음부터(같은 번호는 같은 결과라 되풀이 안 함). 옛 저장엔 없음 → seed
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

/** 중요도 1~10. 옛 저장값(낮음·보통·높음)은 2·5·8 */
export const levelOf = (p?: Principle) => p?.level ?? ({ 1: 2, 2: 5, 3: 8 } as const)[p?.weight ?? 2] ?? 5;
/** 계산기 점수. × 0.4라 보통(5)이 옛 2점과 같음 — 담금질 온도·SAME_TIME_WEIGHT(3점)를 다시 맞추지 않으려고 */
export const principleScore = (p?: Principle) => (levelOf(p) * 2) / 5;

export const PRINCIPLES: { key: PrincipleKey; label: string; hint: string }[] = [
  { key: "noTriple", label: "교사 3시간 이상 연속 금지", hint: "" },
  { key: "noQuad", label: "교사 4시간 이상 연속 금지", hint: "3시간 원칙과 따로 정합니다(예: 3시간은 되도록, 4시간은 반드시)." },
  { key: "teacherMaxDay", label: "교사 하루 최대 시간", hint: "④에서 교사마다 따로 정한 하루 최대는 반드시 지킵니다." },
  { key: "firstPeriod", label: "교사 1교시 수업 주 N번 이상 금지", hint: "교사마다 한 주 1교시 수업이 그 번째가 되는 때부터 1건씩 셉니다(3이면 2번까지 괜찮음)." },
  { key: "lunchJoin", label: "교사 점심 앞뒤 연속 수업 주 N일 이상 금지", hint: "점심 바로 앞·뒤 교시(① 주간 틀의 점심 위치)를 같은 날 모두 수업한 날이 그 수가 되는 때부터 1건씩 셉니다(3이면 2일까지 괜찮음)." },
  { key: "teacherClassOnce", label: "교사가 하루에 같은 반 두 번 금지", hint: "두 과목을 같은 반에 가르쳐도 하루 한 번만 들어갑니다. 공강·진로는 세지 않습니다." },
  { key: "classSubjectOnce", label: "한 반에 같은 과목은 하루 한 번", hint: "" },
  { key: "timeOnce", label: "같은 타임은 하루 한 번", hint: "선택과목 타임(A~)이 하루에 두 번 나오지 않게 합니다." },
  { key: "amPm", label: "오전·오후 균형", hint: "타임마다 오전·오후를 섞고, 시수가 많은 과목은 오전·오후 모두에 둡니다." },
  { key: "noClump", label: "요일·교시 몰림 금지", hint: "이동수업 3시간 연속 같은 몰림을 피합니다. 반 수업을 옮길 수 없는 학년(모든 칸이 타임·고정)은 세지 않습니다." },
];

/** 나중에 생긴 원칙(기본 꺼짐). 꺼져 있으면 결과 지문(inputSig)에서 빼서 그 전에 저장한 배치가 "오래됨"이 안 되게 */
export const LATE_PRINCIPLES: PrincipleKey[] = ["noQuad", "firstPeriod", "lunchJoin"];
/** 이름의 N을 그 원칙 숫자로 바꾼 원칙 목록(화면·검사 결과 문구용) */
export const principlesFor = (pr: Partial<Record<PrincipleKey, Principle>>) => PRINCIPLES.map((p) => ({ ...p, label: p.label.replace("N", String(pr[p.key]?.n ?? 3)) }));

export function defaultYearState(): WeeklyYearState {
  return {
    // 확인 필요: 학교 실제 틀로 바꿔 쓰는 기본값
    frame: { days: ["월", "화", "수", "목", "금"], periods: { 월: 7, 화: 7, 수: 7, 목: 7, 금: 7 }, fixed: [], lunchAfter: 4 },
    classes: {},
    assign: {},
    homeroom: {},
    abbr: {},
    limits: {},
    principles: { ...(Object.fromEntries(PRINCIPLES.map((p) => [p.key, { on: true, weight: 2 }])) as Record<PrincipleKey, Principle>), teacherMaxDay: { on: true, weight: 2, n: 4 }, noQuad: { on: false, weight: 2 }, firstPeriod: { on: false, weight: 2, n: 3 }, lunchJoin: { on: false, weight: 2, n: 3 } }, // LATE_PRINCIPLES는 옛 저장 파일을 열 때 저절로 켜지지 않게 꺼 둠
    cross: {},
    excluded: [],
    extraSubjects: [],
    customTimes: [],
    classFixed: {},
    fixedSubjects: [],
    fixedSpec: {},
    classFixedSpec: {},
    result: {},
  };
}

/** 저장된 상태 + 기본값. 원칙은 새로 생긴 원칙(옛 저장 파일에 없음)도 채움 */
export function withDefaults(y: Partial<WeeklyYearState> | undefined): WeeklyYearState {
  const d = defaultYearState();
  return { ...d, ...y, principles: { ...d.principles, ...y?.principles } };
}

/** 공강·진로는 '교사가 하루에 같은 반 두 번'에서 세지 않음(담임이 자기 반 공강·진로를 맡는 경우가 많음) */
export const notClassVisit = (subject: string) => subject === GONGGANG || subject.replace(/\s/g, "") === "진로";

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
