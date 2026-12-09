# 교과서 교환 명단 구현 계획

**Goal:** 5단계에서 교과서 교환 명단을 미리 보고 엑셀로 받는다.
**Architecture:** 계산과 표 구성은 순수 함수 한 파일, 화면과 엑셀은 같은 표 데이터를 쓴다.
**Spec:** `docs/superpowers/specs/2026-12-08-textbook-exchange-design.md`

## Global Constraints
- 새 의존성 없음(`xlsx-js-style` 사용), 새로 저장하는 상태 없음, 실제 학생 정보는 파일에 넣지 않음.
- 과목 비교는 `normalizeSubject`, 학번 표기는 `displayIdOf`. 커밋은 사용자가 요청할 때만.

## Review Focus
- 타임만 옮긴 학생은 명단에 없어야 한다.
- 한 책(빠짐 1건, 필요 1건)은 한 번만 배정된다.
- 과목별 교환 수 = min(빠짐, 필요).
- 한 학생이 여러 과목을 바꿔도 자기 자신과 짝이 되지 않는다.
- 변경이 없으면 빈 안내를 보이고 엑셀 버튼을 막는다.

## Task 1: 계산 `src/features/change-survey/lib/textbookExchange.ts`
- `computeTextbookExchange(students: {id,name,displayId,before:string[],after:string[]}[]): ExchangeResult`
- `exchangeTables(result, sort: SortMode): {name,header,rows}[]` (교환 안내, 과목별 변경 명단, 선생님 처리)
- [ ] 가상 데이터 검사 스크립트(임시 폴더) 작성, 실패 확인
- [ ] 구현, `npx tsx` 통과 확인

## Task 2: 화면과 연결
- Create `components/TextbookExchangePanel.tsx` (요약, 표 전환, 엑셀 받기)
- Modify `components/RosterAfterStep.tsx` (전환 버튼), `components/tabs/ChangeSurveyTab.tsx` (`finalSubjects`, `semesterLabel` 전달),
  `hooks/useChangeExports.ts` (`fileStamp` export), `config/guide.ts`, `.agents/HISTORY.md`
- [ ] `npx tsc --noEmit`, `npx eslint` 새 파일, 브라우저에서 가상 데이터로 확인
