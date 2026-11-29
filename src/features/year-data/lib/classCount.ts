// 기초자료 학생 명단의 학번에서 학년별 "전체 반 수"를 셉니다.
// 교과(군)별 시수 정리가 쓰는 반 수는 "다음 학년도 그 학년"의 반 수라서, 명단에 그 학년 학번이 있으면 그것을,
// 아직 없으면(진급 학번을 올리기 전) 있는 가장 가까운 학년 학번의 반 수를 그대로 이어 씁니다.
// 예비 1학년(아직 입학 전)은 명단에 없으므로 여기서 세지 않고 직접 입력합니다.

import type { GradeKey } from "../../../types";
import { GRADE_OFFSETS } from "./cohortStore";
import { isExcluded, type RosterStudent } from "./roster";

/** 시수 정리 화면의 학년(예비1·현1·현2) → 다음 학년도의 학년 */
const NEXT_GRADE: Record<GradeKey, 1 | 2 | 3> = { pre1: 1, grade1: 2, grade2: 3 };

export interface AutoClassCount {
  /** 몇 반까지 있는지(가장 큰 반 번호) */
  count: number;
  /** 어느 학년 때 학번에서 센 값인지 */
  fromGrade: number;
  /** 센 학생들의 입학년도 */
  cohort: number;
}

/** 현 1학년·현 2학년 자리의 반 수. 명단에 학번이 없는 학년은 결과에 없다(직접 입력). */
export function autoClassCounts(roster: RosterStudent[], workYear: number): Partial<Record<GradeKey, AutoClassCount>> {
  const out: Partial<Record<GradeKey, AutoClassCount>> = {};
  (["grade1", "grade2"] as GradeKey[]).forEach((g) => {
    const cohort = workYear - GRADE_OFFSETS[g];
    const students = roster.filter((r) => r.cohort === cohort && !isExcluded(r));
    // 다음 학년도 학번이 있으면 그것을, 없으면 더 낮은 학년 학번 중 가장 가까운 것을 쓴다(반 수는 학년이 올라가도 거의 그대로)
    for (let grade = NEXT_GRADE[g]; grade >= 1; grade--) {
      let max = 0;
      students.forEach((s) => {
        const id = s.ids[grade as 1 | 2 | 3];
        if (!id) return;
        // 학번 = 학년(1) + 반(1~2) + 번호(2) — 앞 학년 자리와 뒤 번호 두 자리를 뺀 가운데가 반
        const cls = Number(String(id).trim().slice(1, -2));
        if (cls > max) max = cls;
      });
      if (max > 0) {
        out[g] = { count: max, fromGrade: grade, cohort };
        break;
      }
    }
  });
  return out;
}
