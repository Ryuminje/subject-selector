export type SubjectCategory = "기초" | "사회" | "과학" | "기타";
export type GradeKey = "pre1" | "grade1" | "grade2";

export interface SubjectMap {
  [subjectName: string]: SubjectCategory;
}

export interface HierarchyRule {
  id: string;
  prereq: string;
  advanced: string;
}

export interface ProcessedStudent {
  originalIndex: number;
  studentId: string;
  name: string;
  grade: string;
  classNum: string;
  num: string;
  semester1: string[];
  semester1_2?: string[];
  semester2: string[];
  basicCount: number;
  socialCount: number;
  scienceCount: number;
  duplicateSubjects: string[];
  hierarchyViolations: { subject: string; prereq: string; message: string }[];
  missingCategories?: ("사회" | "과학")[];
  originalRow: any;
  completedBefore?: string[];
}

export interface StudentTimeData {
  id: string;
  name: string;
  timeSlotMap: Record<string, string>;
  /** 타임 → 분반 번호(1부터). 한 타임에 같은 과목의 반이 여럿일 때만 있다(타임 배정의 "B1"/"B2"). 없으면 반 구분 정보 없음. */
  sections?: Record<string, number>;
}

export interface SubjectStat {
  group: string;
  semester: string;
  subject: string;
  applicants: number;
}

export interface DesignatedSubject {
  subject: string;
  category: SubjectCategory;
  detailedCategory: string;
  isSplit?: boolean;
  /** 편성표 한 칸에 `A↔B`로 함께 적힌 과목 전부(교차이수 짝). isSplit 일 때만. 옛 저장 파일엔 없음. */
  splitWith?: string[];
  sem1: number;
  sem2: number;
}

export interface SelectedSubjectHours {
  subject: string;
  category: SubjectCategory;
  detailedCategory: string;
  sem1: number;
  sem2: number;
}

export interface ParsedCurriculumSubject {
  type: "지정" | "선택";
  subject: string;
  category: string;
  credits: number;
  sem1: number;
  sem2: number;
  semesters: string;
}

export interface ValidationLog {
  studentId: string;
  name: string;
  message: string;
}

export interface ExchangeLogEntry {
  status: 'success' | 'fail';
  beforeStr: string;
  afterStr: string;
  studentA: { id: string, name: string };
  studentB?: { id: string, name: string };
  reason?: string;
}
