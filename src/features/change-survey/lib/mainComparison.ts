// 본조사 "과목 개설 여부"와 선택과목 변경 후 인원 비교 — 수강신청 회차 하나(입학년도·신청 학년)의 표 줄을 만듭니다.
// 본조사 값은 본조사 3단계 표·내려받기와 같은 규칙(손으로 고친 반 수가 있으면 그 값, 없으면 추천값).
// 변경 후 인원은 변경 후 타임별 학생 명단(change.finalSubjects / change.s1.finalSubjects)에서 그 과목을 듣는 학생 수.
// 과목 이름은 변경 탭 공통 규칙(normalizeSubject)으로 맞춥니다. 변경 후 명단에만 있는 과목(논술·체육/진로 같은 반 고정 과목)은
// 본조사 비교 대상이 아니라 넣지 않습니다(사용자 결정 2026-12-21).

import type { SubjectStat } from "../../../types";
import { getAveragePerClass, getClassRecommendation } from "../../main-survey/lib/classRecommendation";
import { normalizeSubject } from "./subjectMatch";

/** 학번 → 그 학기에 듣는 과목 이름들 */
export type FinalSubjects = Record<string, string[]>;

export interface MainComparisonInput {
  /** 본조사 과목별 신청자 수(회차 단위 저장값 main.subjectStats) */
  stats: SubjectStat[];
  /** 본조사 3단계에서 손으로 고친 반 수 — 회차 단위 저장값이라 키는 `${학기}_${과목}` */
  manual?: Record<string, string>;
  /** 학급당 기준 인원(없으면 25명, 본조사 화면 기본값과 같음) */
  standardSize?: number;
  /** 1학기·2학기 변경 후 명단. 그 학기 변경을 안 했으면 없음 */
  final1?: FinalSubjects;
  final2?: FinalSubjects;
}

export interface MainComparisonRow {
  group: string;
  semester: string;
  subject: string;
  /** 본조사 신청자 수 */
  applicants: number;
  /** "184명 (23.0명)" — 본조사 표와 같은 표기 */
  applicantsDisplay: string;
  /** 개설 반 수(손으로 고친 값 우선) — "3", "2~3", "논의", "폐강" */
  classes: string;
  /** "확정" | "폐강" | "미정" */
  status: string;
  /** 그 학기 변경 후 인원 — null 이면 그 학기 과목이 아니거나 그 학기 변경 자료 없음.
   *  NOT_IN_LIST 는 변경 후 명단에 그 과목이 아예 없음(반 고정 과목처럼 변경 시간표 밖이거나 모두 빠짐) — 0명으로 단정하지 않음 */
  after1: number | typeof NOT_IN_LIST | null;
  after2: number | typeof NOT_IN_LIST | null;
}

export const NOT_IN_LIST = "명단에 없음";

const has = (m: FinalSubjects | undefined): m is FinalSubjects => !!m && Object.keys(m).length > 0;

/** 과목(정규화 이름) → 듣는 학생 수 */
function countSubjects(final: FinalSubjects): Map<string, number> {
  const out = new Map<string, number>();
  for (const subs of Object.values(final)) {
    // 한 학생이 같은 과목을 두 타임에 들어도 한 명
    for (const n of new Set(subs.map((s) => normalizeSubject(s ?? "")).filter(Boolean))) out.set(n, (out.get(n) ?? 0) + 1);
  }
  return out;
}

export function compareWithMainSurvey({ stats, manual = {}, standardSize = 25, final1, final2 }: MainComparisonInput): MainComparisonRow[] {
  const c1 = has(final1) ? countSubjects(final1) : null;
  const c2 = has(final2) ? countSubjects(final2) : null;
  return stats.map((s) => {
    const classes = manual[`${s.semester}_${s.subject}`] ?? getClassRecommendation(s.applicants, standardSize);
    const avg = getAveragePerClass(s.applicants, classes);
    const n = normalizeSubject(s.subject);
    // "1학기" / "2학기" / "1~2학기"
    const in1 = s.semester.includes("1");
    const in2 = s.semester.includes("2");
    return {
      group: s.group,
      semester: s.semester,
      subject: s.subject,
      applicants: s.applicants,
      applicantsDisplay: `${s.applicants}명${avg !== null ? ` (${avg}명)` : ""}`,
      classes,
      status: classes === "폐강" ? "폐강" : Number.isNaN(Number(classes)) ? "미정" : "확정",
      after1: in1 && c1 ? (c1.get(n) ?? NOT_IN_LIST) : null,
      after2: in2 && c2 ? (c2.get(n) ?? NOT_IN_LIST) : null,
    };
  });
}
