import type { GradeKey } from "../../../types";

/**
 * 4단계 「교과(군)별 시수 정리」에 사용자가 직접 보태는 과목(예: 편성표·수강신청에 없는 과목).
 * 학기마다 학점·반 수를 따로 두며, 학점이 0인 학기에는 나타나지 않습니다.
 * 반 수를 비워 두면 그 학년의 전체 반 수를 씁니다(지정과목과 같은 방식).
 */
export interface ManualSubject {
  id: string;
  /** 교과(군) 이름. 이미 있는 교과와 같은 이름이면 그 교과에 합쳐집니다. */
  category: string;
  gradeLabel: "1" | "2" | "3";
  subject: string;
  sem1Credits: number;
  sem1Classes?: number;
  sem2Credits: number;
  sem2Classes?: number;
}

export const MANUAL_GRADE_KEY: Record<ManualSubject["gradeLabel"], GradeKey> = {
  "1": "pre1",
  "2": "grade1",
  "3": "grade2",
};

export function newManualSubject(): ManualSubject {
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    category: "",
    gradeLabel: "1",
    subject: "",
    sem1Credits: 0,
    sem2Credits: 0,
  };
}

/** 교과군·과목명이 모두 적힌 것만 계산에 넣습니다(적는 중인 빈 줄은 무시). */
export const isCompleteManual = (m: ManualSubject) => !!m.category.trim() && !!m.subject.trim();
