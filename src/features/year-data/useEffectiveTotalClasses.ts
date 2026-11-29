"use client";

import { useMemo } from "react";
import type { GradeKey } from "../../types";
import { useYearData } from "./YearDataContext";
import { autoClassCounts } from "./lib/classCount";

/**
 * 시수 정리에 쓰는 학년별 전체 반 수. 현 1·2학년 자리는 기초자료 학생 명단에서 자동으로 세고(명단에 학번이 없으면 저장된 값),
 * 예비 1학년은 저장된 값(직접 입력)을 그대로 씁니다. auto 는 화면에서 "자동" 표시를 할 학년 목록입니다.
 */
export function useEffectiveTotalClasses(totalClasses: Record<GradeKey, number>) {
  const { roster, workYear } = useYearData();
  const auto = useMemo(() => autoClassCounts(roster, workYear), [roster, workYear]);
  const effective = useMemo<Record<GradeKey, number>>(
    () => ({
      pre1: totalClasses.pre1,
      grade1: auto.grade1?.count ?? totalClasses.grade1,
      grade2: auto.grade2?.count ?? totalClasses.grade2,
    }),
    [totalClasses, auto],
  );
  return { effective, auto };
}
