"use client";

// 3단계 "개설 반 수" 드롭다운 — 수요조사·본조사 공용.
// 저장값은 예전 글자 입력과 같은 문자열("폐강", "1"~"N")이라 합계·개설여부·4단계·엑셀·옛 저장 파일이 그대로 읽는다.
// "자동"을 고르면 직접 고친 값을 지워 학급 기준 인원으로 계산한 추천값으로 돌아간다.
const AUTO = "__auto__";
const MAX_CLASSES = 10;

interface Props {
  /** 학급 기준 인원으로 계산한 추천값(getClassRecommendation) — "폐강", "논의", "3", "2~3" 등 */
  recommended: string;
  /** 직접 고른 값. 없으면 자동 */
  value: string | undefined;
  /** undefined = 자동으로 되돌림 */
  onChange: (v: string | undefined) => void;
}

export function ClassCountSelect({ recommended, value, onChange }: Props) {
  // 10반이 넘는 값이 이미 있으면 목록을 그만큼 늘림
  const top = Math.max(MAX_CLASSES, Math.floor(Number(value)) || 0);
  const nums = Array.from({ length: top }, (_, i) => String(i + 1));
  // 옛 파일에 손으로 친 다른 글자(예: "3반")는 목록에 그대로 넣어 잃지 않게
  const known = value === undefined || value === "폐강" || nums.includes(value);
  const manual = value !== undefined;

  return (
    <select
      aria-label="개설 반 수"
      value={value ?? AUTO}
      onChange={(e) => onChange(e.target.value === AUTO ? undefined : e.target.value)}
      className={`w-36 rounded-lg border px-2 py-1 text-sm text-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500 ${
        manual ? "border-amber-400 bg-amber-50 font-bold text-amber-800" : "border-stone-300 bg-white font-medium text-stone-600"
      }`}
      title={manual ? "직접 고른 값입니다 — \"자동\"을 고르면 추천값으로 돌아갑니다" : "추천값을 쓰는 중입니다"}
    >
      <option value={AUTO}>자동 (추천: {recommended})</option>
      <option value="폐강">폐강</option>
      {nums.map((n) => (
        <option key={n} value={n}>
          {n}반
        </option>
      ))}
      {!known && <option value={value}>{value} (예전에 입력한 값)</option>}
    </select>
  );
}
