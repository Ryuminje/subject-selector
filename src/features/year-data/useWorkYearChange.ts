"use client";

// 작업 학년도를 바꿀 때 쓰는 훅.
// 학년도가 바뀌면 다섯 탭(안 보이는 탭 포함)이 모두 다시 계산돼 화면이 잠깐 멈춘다(자료가 많으면 0.5초 안팎).
// 그래서 바꾸는 일을 "급하지 않은 작업"(transition)으로 돌려, 목록은 곧바로 새 값으로 바뀌고 탭 내용은 뒤따라 바뀌게 한다.
// 계산량 자체는 같다 — 멈춘 느낌만 줄인다. (파일 불러오기가 학년도를 바꿀 때는 이 훅을 거치지 않고 한 번에 반영한다.)

import { useState, useTransition } from "react";
import { useYearData } from "./YearDataContext";

export function useWorkYearChange() {
  const { workYear, setWorkYear } = useYearData();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState(workYear);

  const change = (year: number) => {
    setTarget(year); // 목록은 바로 새 값을 보이게(급한 갱신)
    startTransition(() => setWorkYear(year)); // 탭 내용은 뒤따라(급하지 않은 갱신)
  };

  return {
    /** 목록에 보여 줄 학년도 — 바꾸는 중에는 고른 값, 아니면 실제 작업 학년도 */
    shownYear: pending ? target : workYear,
    /** 탭 내용이 새 학년도로 바뀌는 중인가 */
    pending,
    change,
  };
}
