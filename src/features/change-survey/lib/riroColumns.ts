// 리로스쿨 원본 파일에서 과목 이름 → 열 찾기.
// 원본엔 1학기 열과 2학기 열이 함께 있고, 두 학기에 모두 열린 과목은 같은 이름의 열이 두 개다
// (1행 학기 머리글만 다름). 이름만으로 찾으면 뒤쪽(2학기) 열에 적히므로 지금 학기의 열에서만 찾는다.
// @/ 별칭을 쓰지 않는다(jiti 자체 검사가 불러옴).

export type RiroSemester = "1학기" | "2학기";

/** 1행 머리글 글자 → 그 구역의 학기. 학기 말이 없으면 null(모름) */
function semestersOf(text: string): RiroSemester[] | null {
  if (/1\s*[,~·]\s*2\s*학기/.test(text)) return ["1학기", "2학기"];
  if (text.includes("2학기")) return ["2학기"];
  if (text.includes("1학기")) return ["1학기"];
  return null;
}

/**
 * startCol~endCol 중 지금 학기에 속하는 열과 과목 이름 → 열 지도.
 * 1행 머리글은 병합이라 구역 첫 칸에만 있어 다음 머리글이 나올 때까지 이어 쓴다.
 * 학기를 모르는 열은 어느 학기에나 넣되, 같은 이름이면 학기가 맞는 열이 이긴다.
 * semester가 없거나 파일에 학기 정보가 없으면 예전과 같다(모든 열, 같은 이름은 뒤쪽 열).
 */
export function riroColumns(
  superRow: unknown[],
  headerRow: unknown[],
  startCol: number,
  endCol: number,
  semester: string,
  norm: (s: string) => string,
): { colMap: Record<string, number>; cols: number[] } {
  const want = semester.includes("2학기") ? "2학기" : semester.includes("1학기") ? "1학기" : null;
  const colMap: Record<string, number> = {};
  const matched = new Set<string>();
  const cols: number[] = [];
  let current: RiroSemester[] | null = null;
  for (let c = startCol; c <= endCol; c++) {
    const sup = String(superRow?.[c] ?? "").trim();
    if (sup) current = semestersOf(sup);
    const hit = want !== null && current !== null && current.includes(want);
    if (want !== null && current !== null && !hit) continue;
    cols.push(c);
    const name = String(headerRow?.[c] ?? "").trim();
    if (!name) continue;
    const key = norm(name);
    if (matched.has(key) && !hit) continue;
    colMap[key] = c;
    if (hit) matched.add(key);
  }
  return { colMap, cols };
}
