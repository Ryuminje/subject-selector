/**
 * 4단계 「교과(군)별 시수 정리」 표 아래의 "시수를 가져가는 사람" 목록 한 줄.
 * 이 시수는 그 교과(군)의 학기별 총 시수에서 빠집니다(수석교사 감축 시수와는 별개로 더 빼는 값).
 */
export interface HoursDeduction {
  id: string;
  /** 이름·구분(예: "부장 ○○○"). 화면 표기용이라 계산에는 쓰지 않습니다. */
  name: string;
  /** 시수를 뺄 교과(군). 표에 있는 교과 이름과 같아야 계산에 들어갑니다. */
  category: string;
  sem1: number;
  sem2: number;
  note: string;
}

export function newHoursDeduction(): HoursDeduction {
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    category: "",
    sem1: 0,
    sem2: 0,
    note: "",
  };
}

/**
 * 교과(군)를 고르지 않았거나 표에 없는 교과를 가리키는 줄의 학기별 시수 합.
 * 어느 교과 총 시수에서도 빠지지 않고, 맨 아래 총계(전체 시수)에서만 빠집니다.
 */
export function unassignedDeduction(list: HoursDeduction[], categories: string[]): { sem1: number; sem2: number } {
  const known = new Set(categories.map((c) => c.trim()));
  return list
    .filter((d) => !known.has(d.category.trim()))
    .reduce((acc, d) => ({ sem1: acc.sem1 + (d.sem1 || 0), sem2: acc.sem2 + (d.sem2 || 0) }), { sem1: 0, sem2: 0 });
}

/** 한 교과(군)에서 학기별로 빠지는 시수의 합. */
export function deductionOf(list: HoursDeduction[], category: string): { sem1: number; sem2: number } {
  const cat = category.trim();
  return list
    .filter((d) => d.category.trim() === cat)
    .reduce((acc, d) => ({ sem1: acc.sem1 + (d.sem1 || 0), sem2: acc.sem2 + (d.sem2 || 0) }), { sem1: 0, sem2: 0 });
}
