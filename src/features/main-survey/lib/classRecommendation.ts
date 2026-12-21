// 본조사 3단계(과목 개설 여부)의 반 수 추천·평균 인원 규칙.
// 훅(useMainClassSummary)에서 옮겨 왔습니다 — 훅은 "@/" 별칭을 써서 jiti 자체 검사에서 못 읽으므로,
// 순수 함수만 여기 두고 훅이 다시 내보냅니다(기존 import 경로는 그대로 씀).

export function getClassRecommendation(applicants: number, standardSize: number) {
  if (applicants < 10) return "폐강";
  if (applicants < 0.7 * standardSize) return "논의";

  const k = Math.round(applicants / standardSize);
  const nominalClasses = k < 1 ? 1 : k;

  if (nominalClasses >= 2) {
    const avgSize = applicants / nominalClasses;
    if (avgSize > 1.12 * standardSize) {
      return `${nominalClasses}~${nominalClasses + 1}`;
    }
  }

  return `${nominalClasses}`;
}

/**
 * 신청자 수를 개설 반 수로 나눈 학급당 평균 인원. 폐강/논의처럼 반 수가 정해지지 않은
 * 경우는 표시하지 않습니다. 화면(ClassOpeningStep)과 엑셀 다운로드(handleExportStep5)가
 * 같은 "신청자 수(평균)" 표기를 써야 해서 여기 하나로 모아 둡니다.
 */
export function getAveragePerClass(applicants: number, displayRemark: string): string | null {
  if (displayRemark === "폐강" || displayRemark === "논의") return null;
  const classCount = Number(displayRemark.split("~")[0]);
  if (!classCount || classCount <= 0) return null;
  return (applicants / classCount).toFixed(1);
}
