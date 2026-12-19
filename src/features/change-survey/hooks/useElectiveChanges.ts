import { useEffect, useMemo } from "react";
import { useCohortState } from "../../year-data/useCohortState";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";
import type { ChangeGradeKey, ElectiveChange, GradeStringArrays, TimetableData } from "../types";
import type { StudentTimeData } from "../../../types";
import { normalizeSubject, sameSubject } from "../lib/subjectMatch";
import { changeStoreName, lookupHistoryById, type ChangeSemester } from "../lib/semester";
import { useYearData } from "../../year-data/YearDataContext";
import type { RosterStudent } from "../../year-data/lib/roster";
import { mergeMoves } from "../lib/mergeMoves";

export interface ChangeLogEntry {
  beforeStr: string;
  afterStr: string;
  status: 'success' | 'failed';
  reason?: string;
  source?: 'applicant' | 'arbitrary';
  pinned?: boolean;
  /** 3단계 교체(과목 3개가 함께 움직임)로 성공한 묶음이면 3 — 결과 내역에 "3단계" 표시. */
  chain?: 3;
  /** 신청한 변경후 과목을 이 학생이 다른 타임에 이미 듣고 있었던 경우의 경고 문구. */
  warning?: string;
}

interface PreConfirmSnapshot {
  confirmedLog: Record<string, ChangeLogEntry[]>;
  confirmedBaseSchedules: Record<string, Record<string, string>>;
  electiveChanges: ElectiveChange[];
  electiveChangesArbitrary: ElectiveChange[];
}

export function useElectiveChanges(
  changeActiveGrade: ChangeGradeKey,
  parsedSampleData: { grade2: StudentTimeData[]; grade3: StudentTimeData[] },
  timetableData: TimetableData,
  timeSlots: GradeStringArrays,
  classCols: GradeStringArrays,
  /** "다년도 분석"(useStep6Data)과 같은 형태의 이전 학기 이수 과목 기록 — 학번 → 과목명 배열. */
  grade2HistoryData: Record<string, Record<string, string[]>> = {},
  grade3Sem1HistoryData: Record<string, Record<string, string[]>> = {},
  /** 1학기/2학기 — 저장소 이름이 학기마다 따로다(lib/semester.ts) */
  semester: ChangeSemester = "s2",
) {
  // 진급으로 학번이 바뀐 학생도 이전 수강과목을 찾을 수 있게, 기초자료 명단의 모든 학번으로 조회한다.
  const { roster, workYear } = useYearData();
  const n = (field: string) => changeStoreName(semester, field);
  // 학년 자리(2학년/3학년)별 신청·설정은 입학년도 기준으로 보관한다(작업 학년도를 바꿔도 입학년도를 따라감)
  const [electiveChanges, setElectiveChanges] = useCohortState<ChangeGradeKey, any[]>(n("electiveChanges"), CHANGE_OFFSETS, []);
  const [electiveChangesArbitrary, setElectiveChangesArbitrary] = useCohortState<ChangeGradeKey, any[]>(n("electiveChangesArbitrary"), CHANGE_OFFSETS, []);
  // 학년별로 독립적으로 켜고 끌 수 있도록 학년별 boolean으로 관리한다.
  const [enableOptimization, setEnableOptimization] = useCohortState<ChangeGradeKey, boolean>(n("enableOptimization"), CHANGE_OFFSETS, false);
  // 교체 불가 과목(논술·체육+진로처럼 학급 기준으로 들어가는 과목). 학생 단위로 고정한다 —
  // 이 과목을 듣는 학생의 그 타임은 바뀌지 않지만, 같은 타임의 다른 과목을 듣는 학생은 교체할 수 있다.
  const [lockedSubjects, setLockedSubjects] = useCohortState<ChangeGradeKey, string[]>(n("lockedSubjects"), CHANGE_OFFSETS, []);

  // 확정(freeze): 확정된 학생의 최종 스케줄/로그를 얼려두고, 이후 계산은
  // 이 값을 출발점으로 삼아 확정된 학생을 다시 건드리지 않도록 한다.
  const [confirmedLog, setConfirmedLog] = useCohortState<ChangeGradeKey, Record<string, ChangeLogEntry[]>>(n("confirmedLog"), CHANGE_OFFSETS, {});
  const [confirmedBaseSchedules, setConfirmedBaseSchedules] = useCohortState<ChangeGradeKey, Record<string, Record<string, string>>>(n("confirmedBaseSchedules"), CHANGE_OFFSETS, {});
  // 확정을 여러 번 반복해도(확정→추가→확정→추가…) 매번의 직전 상태를 스택으로
  // 쌓아두고, 확정 취소를 누를 때마다 한 단계씩 그 이전 상태로 되돌아간다.
  const [confirmHistory, setConfirmHistory] = useCohortState<ChangeGradeKey, PreConfirmSnapshot[]>(n("confirmHistory"), CHANGE_OFFSETS, []);

  const runCtx = useMemo<RunCtx>(() => ({
    parsedSampleData, confirmedBaseSchedules, timetableData, timeSlots, classCols, lockedSubjects,
    grade2HistoryData, grade3Sem1HistoryData, roster, workYear,
  }), [parsedSampleData, confirmedBaseSchedules, timetableData, timeSlots, classCols, lockedSubjects, grade2HistoryData, grade3Sem1HistoryData, roster, workYear]);

  // 신청자만 적용한 결과(학년별). 자동 분배 목록에 기대지 않아야 아래 effect와 서로 물고 돌지 않는다.
  const applicantResult = useMemo(() => {
    const out: Record<ChangeGradeKey, RunResult> = { grade2: { log: {}, finalSchedules: {} }, grade3: { log: {}, finalSchedules: {} } };
    if (!parsedSampleData || (!parsedSampleData.grade2.length && !parsedSampleData.grade3.length) || !electiveChanges) return out;
    (['grade2', 'grade3'] as ChangeGradeKey[]).forEach(grade => {
      const changes = (electiveChanges[grade] || []).map(c => ({ ...c, source: 'applicant' as const }));
      out[grade] = runChanges(runCtx, grade, changes, !!enableOptimization[grade]);
    });
    return out;
  }, [runCtx, parsedSampleData, electiveChanges, enableOptimization]);

  // --- Global Load Balancer (Auto-Balancing) ---
  useEffect(() => {
    if (!enableOptimization[changeActiveGrade]) {
      setElectiveChangesArbitrary(prev => ({ ...prev, [changeActiveGrade]: [] }));
      return;
    }

    const students = parsedSampleData[changeActiveGrade] || [];
    if (students.length === 0) return;

    const manualChanges = electiveChanges[changeActiveGrade] || [];
    const gradeTimetable = timetableData[changeActiveGrade] || {};
    const gradeTimeSlots = timeSlots[changeActiveGrade] || [];
    const gradeCols = classCols[changeActiveGrade] || [];

    const subjectsInTimeSlot: Record<string, Set<string>> = {};
    gradeTimeSlots.forEach((slot) => {
      subjectsInTimeSlot[slot] = new Set();
      gradeCols.forEach((col) => {
        const subj = gradeTimetable[slot]?.[col]?.subject?.trim();
        if (subj) subjectsInTimeSlot[slot].add(subj);
      });
    });

    const subjectExistsInSlot = (subject: string, slot: string) => {
      const subjects = subjectsInTimeSlot[slot];
      if (!subjects) return false;
      for (const s of subjects) if (sameSubject(s, subject)) return true;
      return false;
    };

    const gradeConfirmedSchedules = confirmedBaseSchedules[changeActiveGrade] || {};
    const lockedList = lockedSubjects[changeActiveGrade] || [];
    const isLockedSubject = (subject: string | undefined) => !!subject && lockedList.some(l => sameSubject(l, subject));

    const vSchedules: Record<string, Record<string, string>> = {};
    const lockedStudents = new Set([
      ...manualChanges.map(c => String(c.studentId)),
      ...Object.keys(gradeConfirmedSchedules),
    ]);

    // 신청자는 신청을 반영한 최종 시간표로 센다 — 신청 때문에 생긴 쏠림까지 보고 남은 학생을 옮긴다.
    const applicantFinal = applicantResult[changeActiveGrade].finalSchedules;
    students.forEach(s => {
      vSchedules[s.id] = { ...(applicantFinal[s.id] ?? gradeConfirmedSchedules[s.id] ?? s.timeSlotMap) };
    });

    // 인원은 "반(칸)" 단위로 센다. 같은 타임에 같은 과목이 여러 칸(현대사회와 윤리1·윤리2)으로 열려 있으면
    // 타임 단위로 합쳐 세면 반이 둘인 타임이 항상 "너무 크다"고 오판한다(과목명 끝 숫자를 떼는 정규화는 그대로).
    // 목표 인원 = 과목 총원 ÷ 그 과목이 열린 전체 반 수. 분반 번호가 있는 학생은 원래 반을 유지하고
    // (변경 후 명단과 같은 규칙), 바뀌어 들어온 학생은 인원이 적은 반으로 들어간다고 보고 계산한다.
    type Unit = { w: number; sec: number[]; pool: number };
    const wOf: Record<string, number> = {}; // "타임::과목" → 그 타임에 열린 반 수
    const subjW: Record<string, number> = {}; // 과목 → 전체 반 수
    gradeTimeSlots.forEach(slot => {
       gradeCols.forEach(col => {
          const subj = gradeTimetable[slot]?.[col]?.subject?.trim();
          if (!subj) return;
          const ns = normalizeSubject(subj);
          wOf[slot + "::" + ns] = (wOf[slot + "::" + ns] || 0) + 1;
          subjW[ns] = (subjW[ns] || 0) + 1;
       });
    });

    const units: Record<string, Unit> = {};
    const unitOf = (key: string): Unit => {
       if (!units[key]) {
          const w = Math.max(1, wOf[key] || 1);
          units[key] = { w, sec: new Array(w).fill(0), pool: 0 };
       }
       return units[key];
    };
    Object.keys(wOf).forEach(unitOf); // 학생이 한 명도 없는 열린 반도 목표 대상

    // 학생·타임 → 그 학생이 지금 "원래 분반 번호로" 세어져 있는 번호(없으면 인원이 적은 반 몫)
    const secOf: Record<string, Record<string, number>> = {};
    students.forEach(s => {
       Object.entries(vSchedules[s.id]).forEach(([slot, subj]) => {
          const u = unitOf(slot + "::" + normalizeSubject(subj));
          const n = s.sections?.[slot];
          if (n && n >= 1 && n <= u.w && sameSubject(subj, s.timeSlotMap[slot] ?? "")) {
             u.sec[n - 1]++;
             (secOf[s.id] ??= {})[slot] = n;
          } else {
             u.pool++;
          }
       });
    });

    // 반별 인원: 번호가 있는 학생은 그 반에, 나머지는 인원이 가장 적은 반에 차례로 넣는다(변경 후 명단의 배치 규칙과 같다).
    const classSizes = (u: Unit): number[] => {
       const a = u.sec.slice();
       for (let k = 0; k < u.pool; k++) {
          let m = 0;
          for (let i = 1; i < a.length; i++) if (a[i] < a[m]) m = i;
          a[m]++;
       }
       return a;
    };

    const idealSizes: Record<string, number> = {};
    Object.keys(units).forEach(key => {
       const subj = key.split('::')[1];
       const u = units[key];
       idealSizes[subj] = (idealSizes[subj] || 0) + u.sec.reduce((a, b) => a + b, 0) + u.pool;
    });
    Object.keys(idealSizes).forEach(subj => {
       if (subjW[subj]) idealSizes[subj] /= subjW[subj];
       else delete idealSizes[subj];
    });

    const unitCost = (u: Unit, ideal: number | undefined) =>
       ideal === undefined ? 0 : classSizes(u).reduce((a, x) => a + Math.pow(x - ideal, 2), 0);

    const MAX_ITER = 2000;
    let iterations = 0;

    const generated: any[] = [];

    while (iterations < MAX_ITER) {
       // 반 하나라도 목표에서 크게 벗어난 (타임, 과목)부터
       const deviations: { key: string; slot: string; subj: string; diff: number }[] = [];
       Object.keys(units).forEach(key => {
          const [slot, subj] = key.split('::');
          if (idealSizes[subj] !== undefined) {
             const diff = Math.max(...classSizes(units[key]).map(x => Math.abs(x - idealSizes[subj])));
             deviations.push({ key, slot, subj, diff });
          }
       });

       // Sort by largest absolute deviation first
       deviations.sort((a, b) => b.diff - a.diff);

       let swapMade = false;

       for (const target of deviations) {
           // Skip if this class is already well-balanced (difference <= 1.0)
           // This prevents the algorithm from making trivial swaps just to fix fractions of a student.
           if (target.diff <= 1.0) continue;

           let bestSwap = null;
           let bestCostReduction = 0;

           for (const s of students) {
              if (lockedStudents.has(String(s.id))) continue;

              const sched = vSchedules[s.id];
              const slots = Object.keys(sched);

              for (let i = 0; i < slots.length; i++) {
                 for (let j = i + 1; j < slots.length; j++) {
                    const slotA = slots[i];
                    const slotB = slots[j];
                    const subjA = sched[slotA];
                    const subjB = sched[slotB];

                    if (!subjA || !subjB) continue;
                    // 교체 불가 과목을 듣는 학생의 그 칸은 맞바꾸지 않는다
                    if (isLockedSubject(subjA) || isLockedSubject(subjB)) continue;

                    const normA = normalizeSubject(subjA);
                    const normB = normalizeSubject(subjB);
                    if (normA === normB) continue;

                    // Does this swap involve the target class?
                    const involvesTarget = (slotA === target.slot && normA === target.subj) ||
                                           (slotB === target.slot && normB === target.subj) ||
                                           (slotA === target.slot && normB === target.subj) ||
                                           (slotB === target.slot && normA === target.subj);

                    if (!involvesTarget) continue;

                    if (subjectExistsInSlot(subjA, slotB) && subjectExistsInSlot(subjB, slotA)) {
                       // 바뀌는 네 칸(반 묶음)만 복사해 전·후 비용을 비교한다
                       const kA = slotA + "::" + normA, kB = slotB + "::" + normB;
                       const kBA = slotB + "::" + normA, kAB = slotA + "::" + normB;
                       const copy = (k: string): Unit => { const u = unitOf(k); return { w: u.w, sec: u.sec.slice(), pool: u.pool }; };
                       const uA = copy(kA), uB = copy(kB), uBA = copy(kBA), uAB = copy(kAB);
                       const take = (u: Unit, slot: string) => { const n = secOf[s.id]?.[slot]; if (n) u.sec[n - 1]--; else u.pool--; };
                       take(uA, slotA); take(uB, slotB); uBA.pool++; uAB.pool++;

                       const oldCost = unitCost(unitOf(kA), idealSizes[normA]) + unitCost(unitOf(kB), idealSizes[normB])
                                     + unitCost(unitOf(kBA), idealSizes[normA]) + unitCost(unitOf(kAB), idealSizes[normB]);
                       const newCost = unitCost(uA, idealSizes[normA]) + unitCost(uB, idealSizes[normB])
                                     + unitCost(uBA, idealSizes[normA]) + unitCost(uAB, idealSizes[normB]);
                       const reduction = oldCost - newCost;

                       if (reduction > 0.01 && reduction > bestCostReduction) {
                           bestCostReduction = reduction;
                           bestSwap = { studentId: s.id, slotA, slotB, subjA, subjB, normA, normB };
                       }
                    }
                 }
              }
           }

           if (bestSwap) {
              vSchedules[bestSwap.studentId][bestSwap.slotA] = bestSwap.subjB;
              vSchedules[bestSwap.studentId][bestSwap.slotB] = bestSwap.subjA;

              const sw = bestSwap;
              const takeReal = (slot: string, norm: string) => {
                 const u = unitOf(slot + "::" + norm);
                 const n = secOf[sw.studentId]?.[slot];
                 if (n) { u.sec[n - 1]--; delete secOf[sw.studentId][slot]; } else u.pool--;
              };
              takeReal(sw.slotA, sw.normA);
              takeReal(sw.slotB, sw.normB);
              unitOf(sw.slotB + "::" + sw.normA).pool++;
              unitOf(sw.slotA + "::" + sw.normB).pool++;

              generated.push({
                 id: Date.now() + Math.random().toString(),
                 studentId: bestSwap.studentId,
                 studentName: students.find(s => s.id === bestSwap.studentId)?.name || "",
                 beforeSubject: bestSwap.subjA,
                 afterSubject: bestSwap.subjA,
                 _targetSlot: bestSwap.slotB
              });

              swapMade = true;
              break;
           }
       }

       if (!swapMade) {
           break; // Local minimum or fully balanced
       }
       iterations++;
    }

    const sortedGenerated = generated.sort((a, b) => {
       const valA = String(a.studentId || "");
       const valB = String(b.studentId || "");
       if (valA === "" && valB !== "") return 1;
       if (valA !== "" && valB === "") return -1;
       return valA.localeCompare(valB);
    });

    setElectiveChangesArbitrary(prev => ({
       ...prev,
       [changeActiveGrade]: sortedGenerated
    }));

  }, [enableOptimization, electiveChanges, applicantResult, parsedSampleData, timetableData, timeSlots, classCols, changeActiveGrade, confirmedBaseSchedules, lockedSubjects, setElectiveChangesArbitrary]);

  // 신청자 결과 — 자동 분배(위 effect)가 이 결과를 고정한 채 남은 학생을 옮기므로 자동 분배 목록에는 기대지 않는다.
  // 화면·내보내기에 쓰는 전체 결과 = 신청자 결과 + 자동 분배(신청자가 아닌 학생의 타임 맞바꾸기)를 차례로 적용한 결과.
  const pendingResult = useMemo(() => {
    // 학년별로 따로 담습니다 — 학번이 두 학년 명단에 겹치면(예: 학년 초 학번 미갱신) 한 맵에
    // 합칠 경우 3학년 신청 결과가 2학년 화면·명단·내보내기에도 섞여 나옵니다(실제로 겪음).
    const logByGrade: Record<ChangeGradeKey, Record<string, ChangeLogEntry[]>> = { grade2: {}, grade3: {} };
    const finalSchedules: Record<ChangeGradeKey, Record<string, Record<string, string>>> = { grade2: {}, grade3: {} };
    (['grade2', 'grade3'] as ChangeGradeKey[]).forEach(grade => {
      const a = applicantResult[grade];
      const applicantIds = new Set((electiveChanges[grade] || []).map(c => String(c.studentId)));
      const arbitrary = (electiveChangesArbitrary[grade] || [])
        .filter(c => !applicantIds.has(String(c.studentId)))
        .map(c => ({ ...c, source: 'arbitrary' as const }));
      const b = runChanges(runCtx, grade, arbitrary, false);
      logByGrade[grade] = { ...a.log, ...b.log };
      finalSchedules[grade] = { ...a.finalSchedules, ...b.finalSchedules };
    });
    return { log: logByGrade, finalSchedules };
  }, [applicantResult, runCtx, electiveChanges, electiveChangesArbitrary]);

  // 변경이 모두 반영된 뒤 학생별 수강과목(타임 순서 무관) — 1학기 결과를 2학기로 넘길 때 쓴다.
  // 신청이 있는 학생은 방금 계산한 최종 시간표, 확정된 학생은 확정본, 나머지는 처음 시간표 그대로.
  const finalSubjects = useMemo(() => {
    const out: Record<ChangeGradeKey, Record<string, string[]>> = { grade2: {}, grade3: {} };
    (["grade2", "grade3"] as ChangeGradeKey[]).forEach((g) => {
      (parsedSampleData[g] || []).forEach((s) => {
        const sched = pendingResult.finalSchedules[g][s.id] ?? confirmedBaseSchedules[g]?.[s.id] ?? s.timeSlotMap;
        out[g][s.id] = Object.values(sched).filter(Boolean);
      });
    });
    return out;
  }, [parsedSampleData, pendingResult, confirmedBaseSchedules]);

  // 확정된(얼려둔) 로그와, 지금 표에 남아있는 신청을 계산한 결과를 학년별로 합쳐서 보여준다.
  const adjustmentLogByGrade = useMemo(() => {
    const out: Record<ChangeGradeKey, Record<string, ChangeLogEntry[]>> = { grade2: {}, grade3: {} };
    (['grade2', 'grade3'] as ChangeGradeKey[]).forEach(grade => {
      const merged = out[grade];
      [confirmedLog[grade] || {}, pendingResult.log[grade]].forEach(src => {
        Object.entries(src).forEach(([sid, entries]) => {
          merged[sid] = [...(merged[sid] || []), ...entries];
        });
      });
      // 타임만 옮긴 이동이 이어지면 한 줄로(지구과학 A→B, B→D → A→D) — 화면·확정 내역·엑셀 모두 이 기록을 쓴다
      Object.keys(merged).forEach(sid => { merged[sid] = mergeMoves(merged[sid]); });
    });
    return out;
  }, [pendingResult, confirmedLog]);
  const adjustmentLog = adjustmentLogByGrade[changeActiveGrade];

  const handleConfirm = (grade: ChangeGradeKey) => {
    const gradeChanges = electiveChanges[grade] || [];
    const gradeArbitrary = electiveChangesArbitrary[grade] || [];
    const touchedIds = Array.from(new Set(
      [...gradeChanges, ...gradeArbitrary].map(c => String(c.studentId)).filter(Boolean)
    ));
    if (touchedIds.length === 0) return;

    setConfirmHistory(prev => ({
      ...prev,
      [grade]: [
        ...prev[grade],
        {
          confirmedLog: confirmedLog[grade] || {},
          confirmedBaseSchedules: confirmedBaseSchedules[grade] || {},
          electiveChanges: gradeChanges,
          electiveChangesArbitrary: gradeArbitrary,
        },
      ],
    }));

    setConfirmedBaseSchedules(prev => {
      const nextGrade = { ...prev[grade] };
      touchedIds.forEach(id => {
        const sched = pendingResult.finalSchedules[grade]?.[id];
        if (sched) nextGrade[id] = sched;
      });
      return { ...prev, [grade]: nextGrade };
    });

    setConfirmedLog(prev => {
      const nextGrade = { ...prev[grade] };
      touchedIds.forEach(id => {
        const entries = pendingResult.log[grade][id];
        if (entries && entries.length > 0) {
          nextGrade[id] = [...(nextGrade[id] || []), ...entries];
        }
      });
      return { ...prev, [grade]: nextGrade };
    });

    setElectiveChanges(prev => ({ ...prev, [grade]: [] }));
    setElectiveChangesArbitrary(prev => ({ ...prev, [grade]: [] }));
  };

  const handleUndoConfirm = (grade: ChangeGradeKey) => {
    const stack = confirmHistory[grade];
    if (!stack || stack.length === 0) return;
    // 확정 이후 새로 입력된 신청이 있으면, 되돌리기가 그 내용을 스냅샷 값으로
    // 덮어써서 조용히 사라지게 만들 수 있으므로 안전하게 거부한다.
    const hasNewPending = (electiveChanges[grade] || []).length > 0 || (electiveChangesArbitrary[grade] || []).length > 0;
    if (hasNewPending) return;
    const snap = stack[stack.length - 1];
    setConfirmedLog(prev => ({ ...prev, [grade]: snap.confirmedLog }));
    setConfirmedBaseSchedules(prev => ({ ...prev, [grade]: snap.confirmedBaseSchedules }));
    setElectiveChanges(prev => ({ ...prev, [grade]: snap.electiveChanges }));
    setElectiveChangesArbitrary(prev => ({ ...prev, [grade]: snap.electiveChangesArbitrary }));
    setConfirmHistory(prev => ({ ...prev, [grade]: stack.slice(0, -1) }));
  };

  // 이 학년의 확정 내역을 통째로 지웁니다. 확정 취소 스택도 함께 비워야 나중에 "확정 취소"가
  // 지운 내역을 되살리지 않습니다. 아직 확정 안 한 신청 표는 건드리지 않습니다.
  const handleClearConfirmed = (grade: ChangeGradeKey) => {
    setConfirmedLog(prev => ({ ...prev, [grade]: {} }));
    setConfirmedBaseSchedules(prev => ({ ...prev, [grade]: {} }));
    setConfirmHistory(prev => ({ ...prev, [grade]: [] }));
  };

  return {
    handleClearConfirmed,
    finalSubjects,
    electiveChanges, setElectiveChanges,
    electiveChangesArbitrary, setElectiveChangesArbitrary,
    enableOptimization, setEnableOptimization,
    lockedSubjects, setLockedSubjects,
    adjustmentLog,
    adjustmentLogByGrade,
    confirmedBaseSchedules, setConfirmedBaseSchedules,
    confirmedLog, setConfirmedLog,
    confirmHistory, setConfirmHistory,
    canUndoConfirm: { grade2: confirmHistory.grade2.length > 0, grade3: confirmHistory.grade3.length > 0 },
    handleConfirm,
    handleUndoConfirm,
  };
}

type RunCtx = {
  parsedSampleData: { grade2: StudentTimeData[]; grade3: StudentTimeData[] };
  confirmedBaseSchedules: Record<ChangeGradeKey, Record<string, Record<string, string>>>;
  timetableData: TimetableData;
  timeSlots: GradeStringArrays;
  classCols: GradeStringArrays;
  lockedSubjects: Record<ChangeGradeKey, string[]>;
  grade2HistoryData: Record<string, Record<string, string[]>>;
  grade3Sem1HistoryData: Record<string, Record<string, string[]>>;
  roster: RosterStudent[];
  workYear: number;
};
type RunResult = { log: Record<string, ChangeLogEntry[]>; finalSchedules: Record<string, Record<string, string>> };

// 신청 목록을 한 학년 시간표에 적용합니다. optimize면 신청자끼리 반 인원이 고르게 되는 경로를 찾고(동적 밸런싱),
// 아니면 차례로 적용합니다. 신청자 결과(자동 분배가 이것을 고정한 채 인원을 맞춤)와 자동 분배 결과를
// 따로 계산하려고 훅 밖으로 뺐습니다 — 계산 방법은 예전과 같습니다.
type RunChange = ElectiveChange & { source: 'applicant' | 'arbitrary'; _targetSlot?: string };
function runChanges(ctx: RunCtx, grade: ChangeGradeKey, changes: RunChange[], optimize: boolean): RunResult {
  const { parsedSampleData, confirmedBaseSchedules, timetableData, timeSlots, classCols, lockedSubjects, grade2HistoryData, grade3Sem1HistoryData, roster, workYear } = ctx;
  const log: Record<string, ChangeLogEntry[]> = {};
  const finalSchedules: Record<string, Record<string, string>> = {};
  const gradeConfirmedSchedules = confirmedBaseSchedules[grade] || {};
  const studentsInGrade = parsedSampleData[grade] || [];
  const gradeTimetable = timetableData[grade] || {};
  const gradeTimeSlots = timeSlots[grade] || [];
  const gradeCols = classCols[grade] || [];
  // 교체 불가 과목: 변경 전·후 과목이 될 수 없고, 이 과목을 듣는 학생의 그 칸은 다른 교체로 밀려 옮겨지지도 않는다.
  const gradeLocked = lockedSubjects[grade] || [];
  const isLocked = (subject: string | undefined): boolean => !!subject && gradeLocked.some(l => sameSubject(l, subject));
  const lockedRequestSubject = (c: { beforeSubject: string; afterSubject: string }): string | undefined =>
    [c.beforeSubject, c.afterSubject].find(s => isLocked(s));

  // Build a map: timeslot -> Set of subjects available in that timeslot
  const subjectsInTimeSlot: Record<string, Set<string>> = {};
  gradeTimeSlots.forEach((slot: string) => {
    subjectsInTimeSlot[slot] = new Set<string>();
    gradeCols.forEach((col: string) => {
      const subj = gradeTimetable[slot]?.[col]?.subject?.trim();
      if (subj) {
        subjectsInTimeSlot[slot].add(subj);
      }
    });
  });

  const subjectExistsInSlot = (subject: string, slot: string): boolean => {
    const subjects = subjectsInTimeSlot[slot];
    if (!subjects) return false;
    for (const s of subjects) if (sameSubject(s, subject)) return true;
    return false;
  };

  const findSlotsWithSubject = (subject: string): string[] => {
    const slots: string[] = [];
    for (const slot of gradeTimeSlots) {
      if (subjectExistsInSlot(subject, slot)) slots.push(slot);
    }
    return slots;
  };

  // 학생이 beforeSlot 이 아닌 다른 타임에 이미 신청한 afterSubject 를 듣고 있으면 그
  // 타임을 돌려줍니다. 매칭 알고리즘은 "한 타임에 한 과목"만 보고 동작해서, 이미 다른
  // 타임에 같은 과목을 듣는 학생이 그 과목으로 변경 신청해도 그냥 정상 처리해버립니다
  // (그 학생이 같은 과목을 두 타임에 걸쳐 듣게 됨) — 이걸 잡아 경고로 보여주는 용도.
  const findExistingSlot = (sched: Record<string, string>, subject: string, excludeSlot: string): string | null => {
    for (const [slot, subj] of Object.entries(sched)) {
      if (slot !== excludeSlot && subj && sameSubject(subj, subject)) return slot;
    }
    return null;
  };
  // "다년도 분석"(useStep6Data)과 같은 이전 학기 이수 기록 — 신청후 과목을 예전에 이미
  // 들었으면(2학년: 1학기 기록, 3학년: 2학년 전체 + 3학년 1학기 기록) 잡아냅니다.
  // 진급으로 학번이 바뀐 학생은 명단의 다른 학번으로도 찾는다.
  const lookupHistory = (map: Record<string, string[]>, studentId: string): string[] =>
    // 학번이 입학년도를 넘어 겹칠 수 있어, 이 학년 자리 학생들의 입학년도 명단으로만 다른 학번을 찾는다
    lookupHistoryById(map, studentId, roster.filter((r) => r.cohort === workYear - CHANGE_OFFSETS[grade]));
  const completedBeforeOf = (studentId: string): string[] => {
    if (grade === "grade2") return lookupHistory(grade2HistoryData.grade2 || {}, studentId);
    return [
      ...lookupHistory(grade2HistoryData.grade3 || {}, studentId),
      ...lookupHistory(grade3Sem1HistoryData.grade3 || {}, studentId),
    ];
  };
  const dupWarningFor = (sched: Record<string, string>, subject: string, excludeSlot: string, studentId: string): string | undefined => {
    const dupSlot = findExistingSlot(sched, subject, excludeSlot);
    if (dupSlot) return `이미 ${dupSlot}타임에 같은 과목을 수강 중입니다`;
    if (completedBeforeOf(studentId).some(s => sameSubject(s, subject))) return "1학기에 이미 수강한 과목입니다.";
    return undefined;
  };

  // 3단계 교체 — 2단계(Y타임 과목을 X타임으로)가 막혔을 때만 씁니다.
  // X(변경전 자리) ← Z타임 과목, Y ← 변경후 과목, Z ← Y타임 과목. Z는 X·Y가 아닌 타임.
  const findThreeStepSwaps = (sched: Record<string, string>, beforeSlot: string, afterSlot: string) => {
    const subjY = sched[afterSlot];
    if (!subjY || isLocked(subjY)) return [];
    return gradeTimeSlots
      .filter((z: string) =>
        z !== beforeSlot && z !== afterSlot && !!sched[z] && !isLocked(sched[z]) &&
        subjectExistsInSlot(subjY, z) && subjectExistsInSlot(sched[z], beforeSlot))
      .map((z: string) => ({ zSlot: z, subjY, subjZ: sched[z] }));
  };
  const threeStepLogs = (
    c: { beforeSubject: string; afterSubject: string; source?: 'applicant' | 'arbitrary' },
    beforeSlot: string, afterSlot: string,
    m: { zSlot: string; subjY: string; subjZ: string },
    pinned: boolean,
    warning?: string,
  ): ChangeLogEntry[] => [
    // 이 순서(옮겨지는 과목 먼저, 신청 과목 마지막)를 리로스쿨/명단 내보내기가 전제합니다.
    { beforeStr: `${m.subjZ}(${m.zSlot})`, afterStr: `${m.subjZ}(${beforeSlot})`, status: 'success', source: c.source, pinned, chain: 3 },
    { beforeStr: `${m.subjY}(${afterSlot})`, afterStr: `${m.subjY}(${m.zSlot})`, status: 'success', source: c.source, pinned, chain: 3 },
    { beforeStr: `${c.beforeSubject}(${beforeSlot})`, afterStr: `${c.afterSubject}(${afterSlot})`, status: 'success', source: c.source, pinned, chain: 3, warning },
  ];

  if (!optimize) {
    // --- 기존 순차 매칭 알고리즘 (Original sequential greedy matching) ---
    const studentSchedules: Record<string, Record<string, string>> = {};

    // 고정(pinnedSlot)된 요청은 같은 학생의 다른 요청보다 항상 먼저 적용해서
    // 이후 요청이 실수로 고정된 타임을 건드리지 않도록 한다.
    const orderedChanges = [...changes].sort((a, b) => {
      const aPinned = (a.pinnedSlot || a._targetSlot) ? 0 : 1;
      const bPinned = (b.pinnedSlot || b._targetSlot) ? 0 : 1;
      return aPinned - bPinned;
    });

    orderedChanges.forEach(c => {
      if (!c.studentId || !c.beforeSubject || !c.afterSubject) return;

      const targetStudent = studentsInGrade.find(s => s.id === c.studentId);
      if (!targetStudent) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({ beforeStr: c.beforeSubject, afterStr: c.afterSubject, status: 'failed', reason: '학생을 찾을 수 없음', source: c.source });
        return;
      }

      const lockedReq = lockedRequestSubject(c);
      if (lockedReq) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({ beforeStr: c.beforeSubject, afterStr: c.afterSubject, status: 'failed', reason: `교체 불가 과목: '${lockedReq}'`, source: c.source });
        return;
      }

      if (!studentSchedules[c.studentId]) {
        studentSchedules[c.studentId] = { ...(gradeConfirmedSchedules[c.studentId] ?? targetStudent.timeSlotMap) };
      }
      const currentSchedule = studentSchedules[c.studentId];

      let beforeSlot: string | null = null;
      for (const [slot, subject] of Object.entries(currentSchedule)) {
        if (sameSubject(subject as string, c.beforeSubject)) {
          beforeSlot = slot;
          break;
        }
      }
      if (!beforeSlot) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({ beforeStr: c.beforeSubject, afterStr: c.afterSubject, status: 'failed', reason: `현재 수강중인 과목이 아님`, source: c.source });
        return;
      }

      const pinnedSlot = c.pinnedSlot || c._targetSlot;
      const dupWarning = dupWarningFor(currentSchedule, c.afterSubject, beforeSlot, c.studentId);

      if ((!pinnedSlot || pinnedSlot === beforeSlot) && subjectExistsInSlot(c.afterSubject, beforeSlot)) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({
          beforeStr: `${c.beforeSubject}(${beforeSlot})`,
          afterStr: `${c.afterSubject}(${beforeSlot})`,
          status: 'success',
          source: c.source,
          pinned: !!pinnedSlot,
          warning: dupWarning
        });
        currentSchedule[beforeSlot] = c.afterSubject;
        return;
      }

      let afterSlots = findSlotsWithSubject(c.afterSubject);
      if (pinnedSlot) {
        afterSlots = afterSlots.filter(s => s === pinnedSlot);
      }
      if (afterSlots.length === 0) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({
          beforeStr: c.beforeSubject,
          afterStr: c.afterSubject,
          status: 'failed',
          reason: pinnedSlot ? `고정한 ${pinnedSlot} 타임에 '${c.afterSubject}' 과목이 개설되지 않음` : `시간표에 개설되지 않은 과목`,
          source: c.source,
          pinned: !!pinnedSlot
        });
        return;
      }

      let swapSuccess = false;
      let lastFailedReason = "";

      for (const afterSlot of afterSlots) {
        const studentSubjectInAfterSlot = currentSchedule[afterSlot] as string;
        if (!studentSubjectInAfterSlot) {
          lastFailedReason = `${afterSlot}타임 수강 과목 없음`;
          continue;
        }
        if (isLocked(studentSubjectInAfterSlot)) {
          lastFailedReason = `${afterSlot}타임에 교체 불가 과목('${studentSubjectInAfterSlot}')을 수강 중`;
          continue;
        }

        if (subjectExistsInSlot(studentSubjectInAfterSlot, beforeSlot)) {
          if (!log[c.studentId]) log[c.studentId] = [];
          log[c.studentId].push({
            beforeStr: `${studentSubjectInAfterSlot}(${afterSlot})`,
            afterStr: `${studentSubjectInAfterSlot}(${beforeSlot})`,
            status: 'success',
            source: c.source,
            pinned: !!pinnedSlot
          });
          log[c.studentId].push({
            beforeStr: `${c.beforeSubject}(${beforeSlot})`,
            afterStr: `${c.afterSubject}(${afterSlot})`,
            status: 'success',
            source: c.source,
            pinned: !!pinnedSlot,
            warning: dupWarning
          });

          currentSchedule[beforeSlot] = studentSubjectInAfterSlot;
          currentSchedule[afterSlot] = c.afterSubject;

          swapSuccess = true;
          break;
        } else {
          lastFailedReason = `2단계 변경 불가: '${studentSubjectInAfterSlot}' 과목이 ${beforeSlot}타임에 개설되지 않음`;
        }
      }

      if (!swapSuccess) {
        for (const afterSlot of afterSlots) {
          if (afterSlot === beforeSlot) continue;
          const m = findThreeStepSwaps(currentSchedule, beforeSlot, afterSlot)[0];
          if (!m) continue;
          if (!log[c.studentId]) log[c.studentId] = [];
          log[c.studentId].push(...threeStepLogs(c, beforeSlot, afterSlot, m, !!pinnedSlot, dupWarning));
          currentSchedule[beforeSlot] = m.subjZ;
          currentSchedule[afterSlot] = c.afterSubject;
          currentSchedule[m.zSlot] = m.subjY;
          swapSuccess = true;
          break;
        }
      }

      if (!swapSuccess) {
        if (!log[c.studentId]) log[c.studentId] = [];
        log[c.studentId].push({
          beforeStr: c.beforeSubject,
          afterStr: c.afterSubject,
          status: 'failed',
          reason: pinnedSlot
            ? `고정한 ${pinnedSlot} 타임으로 변경 불가(2·3단계 교체 모두 불가): ${lastFailedReason}`
            : (afterSlots.length > 1 ? `모든 가능한 타임(${afterSlots.join(', ')})에서 2·3단계 교체 모두 불가` : `2·3단계 교체 모두 불가 (${lastFailedReason})`),
          source: c.source,
          pinned: !!pinnedSlot
        });
      }
    });

    Object.entries(studentSchedules).forEach(([sid, sched]) => {
      finalSchedules[sid] = sched;
    });
  } else {
    // --- 동적 밸런싱 최적화 알고리즘 (Dynamic Balancing Optimization) ---
    const classSizes: Record<string, number> = {};

    // 초기 모든 학생의 반별 인원수 계산 (확정된 학생은 확정된 최종 배정 기준)
    studentsInGrade.forEach(student => {
      const sched = gradeConfirmedSchedules[student.id] ?? student.timeSlotMap;
      Object.entries(sched).forEach(([slot, subject]) => {
         const key = `${slot}::${normalizeSubject(subject as string)}`;
         classSizes[key] = (classSizes[key] || 0) + 1;
      });
    });

    // 수강정정 신청자 목록 (고유값)
    const studentsWithChanges = Array.from(new Set(changes.map(c => c.studentId)));

    // 신청자별 현재 최적 스케줄 및 로그 관리
    const optimizedSchedules: Record<string, Record<string, string>> = {};
    const optimizedLogs: Record<string, any[]> = {};

    // 1. 초기값: 모든 신청자의 시간표를 원본(또는 확정된 최종 배정)으로 설정
    studentsWithChanges.forEach(id => {
       const student = studentsInGrade.find(s => s.id === id);
       if (student) optimizedSchedules[id] = { ...(gradeConfirmedSchedules[id] ?? student.timeSlotMap) };
    });

    let isOptimized = false;
    let iterations = 0;

    // Hill Climbing: 인원수 편차를 최소화하는 방향으로 반복 탐색
    while (!isOptimized && iterations < 5) {
      isOptimized = true;

      studentsWithChanges.forEach(studentId => {
        const student = studentsInGrade.find(s => s.id === studentId);
        if (!student) return;

        // 1. 현재 이 학생이 기여하고 있는 인원수를 뺀다 (시뮬레이션을 위해)
        const currentSched = optimizedSchedules[studentId];
        Object.entries(currentSched).forEach(([slot, subject]) => {
           const key = `${slot}::${normalizeSubject(subject as string)}`;
           if (classSizes[key] > 0) classSizes[key]--;
        });

        // 2. 이 학생의 원래(또는 확정된) 시간표에서부터 변경 신청을 순차적으로 적용하여 최적의 경로 찾기
        const studentBaseSched = gradeConfirmedSchedules[studentId] ?? student.timeSlotMap;
        let newSched = { ...studentBaseSched };
        const studentLog: any[] = [];
        // 고정(pinnedSlot)된 요청을 먼저 반영해서 항상 그 결과가 유지되도록 한다.
        const studentChanges = changes.filter(c => c.studentId === studentId).sort((a, b) => {
          const aPinned = (a.pinnedSlot || a._targetSlot) ? 0 : 1;
          const bPinned = (b.pinnedSlot || b._targetSlot) ? 0 : 1;
          return aPinned - bPinned;
        });

        let bestSequence: { sched: Record<string, string>, logs: any[], maxCost: number, successCount: number } | null = null;

        const dfs = (changeIndex: number, currentSched: Record<string, string>, currentLogs: any[], currentMaxCost: number, successCount: number) => {
          if (changeIndex >= studentChanges.length) {
            if (!bestSequence ||
                successCount > bestSequence.successCount ||
                (successCount === bestSequence.successCount && currentMaxCost < bestSequence.maxCost)) {
              bestSequence = { sched: currentSched, logs: currentLogs, maxCost: currentMaxCost, successCount };
            }
            return;
          }

          const c = studentChanges[changeIndex];
          const lockedReq = lockedRequestSubject(c);
          if (lockedReq) {
            dfs(changeIndex + 1, currentSched, [...currentLogs, { beforeStr: c.beforeSubject, afterStr: c.afterSubject, status: 'failed', reason: `교체 불가 과목: '${lockedReq}'`, source: c.source }], currentMaxCost, successCount);
            return;
          }
          let beforeSlot: string | null = null;
          for (const [slot, subject] of Object.entries(currentSched)) {
            if (sameSubject(subject as string, c.beforeSubject)) {
              beforeSlot = slot;
              break;
            }
          }

          if (!beforeSlot) {
            dfs(changeIndex + 1, currentSched, [...currentLogs, { beforeStr: c.beforeSubject, afterStr: c.afterSubject, status: 'failed', reason: `현재 수강중인 과목이 아님`, source: c.source }], currentMaxCost, successCount);
            return;
          }

          const pinnedSlot = c.pinnedSlot || c._targetSlot;
          const dupWarning = dupWarningFor(currentSched, c.afterSubject, beforeSlot, c.studentId);

          let afterSlots = findSlotsWithSubject(c.afterSubject);
          if (pinnedSlot) {
            afterSlots = afterSlots.filter(s => s === pinnedSlot);
          }

          if (afterSlots.length === 0) {
            dfs(changeIndex + 1, currentSched, [...currentLogs, {
              beforeStr: c.beforeSubject,
              afterStr: c.afterSubject,
              status: 'failed',
              reason: pinnedSlot ? `고정한 ${pinnedSlot} 타임에 '${c.afterSubject}' 과목이 개설되지 않음` : `시간표에 개설되지 않은 과목`,
              source: c.source,
              pinned: !!pinnedSlot
            }], currentMaxCost, successCount);
            return;
          }

          let validChoiceFound = false;
          let lastFailedReason = "";

          for (const afterSlot of afterSlots) {
            if (afterSlot === beforeSlot) {
               const costKey = `${beforeSlot}::${normalizeSubject(c.afterSubject)}`;
               const cost = classSizes[costKey] || 0;
               const nextSched = { ...currentSched };
               nextSched[beforeSlot] = c.afterSubject;
               const nextLogs = [...currentLogs];
               if (c.beforeSubject !== c.afterSubject) {
                 nextLogs.push({ beforeStr: `${c.beforeSubject}(${beforeSlot})`, afterStr: `${c.afterSubject}(${beforeSlot})`, status: 'success', source: c.source, pinned: !!pinnedSlot, warning: dupWarning });
               }
               validChoiceFound = true;
               dfs(changeIndex + 1, nextSched, nextLogs, Math.max(currentMaxCost, cost), successCount + 1);
               continue;
            }

            const studentSubjectInAfterSlot = currentSched[afterSlot] as string;
            if (!studentSubjectInAfterSlot) {
              lastFailedReason = `${afterSlot}타임 수강 과목 없음`;
              continue;
            }
            if (isLocked(studentSubjectInAfterSlot)) {
              lastFailedReason = `${afterSlot}타임에 교체 불가 과목('${studentSubjectInAfterSlot}')을 수강 중`;
              continue;
            }

            if (subjectExistsInSlot(studentSubjectInAfterSlot, beforeSlot)) {
               const cost1Key = `${afterSlot}::${normalizeSubject(c.afterSubject)}`;
               const cost2Key = `${beforeSlot}::${normalizeSubject(studentSubjectInAfterSlot)}`;
               const cost = Math.max(classSizes[cost1Key] || 0, classSizes[cost2Key] || 0);

               const nextSched = { ...currentSched };
               nextSched[beforeSlot] = studentSubjectInAfterSlot;
               nextSched[afterSlot] = c.afterSubject;

               const nextLogs = [...currentLogs];
               nextLogs.push({ beforeStr: `${studentSubjectInAfterSlot}(${afterSlot})`, afterStr: `${studentSubjectInAfterSlot}(${beforeSlot})`, status: 'success', source: c.source, pinned: !!pinnedSlot });
               nextLogs.push({ beforeStr: `${c.beforeSubject}(${beforeSlot})`, afterStr: `${c.afterSubject}(${afterSlot})`, status: 'success', source: c.source, pinned: !!pinnedSlot, warning: dupWarning });

               validChoiceFound = true;
               dfs(changeIndex + 1, nextSched, nextLogs, Math.max(currentMaxCost, cost), successCount + 1);
            } else {
               lastFailedReason = `2단계 변경 불가: '${studentSubjectInAfterSlot}' 과목이 ${beforeSlot}타임에 개설되지 않음`;
            }
          }

          if (!validChoiceFound) {
            for (const afterSlot of afterSlots) {
              if (afterSlot === beforeSlot) continue;
              for (const m of findThreeStepSwaps(currentSched, beforeSlot, afterSlot)) {
                const cost = Math.max(
                  classSizes[`${afterSlot}::${normalizeSubject(c.afterSubject)}`] || 0,
                  classSizes[`${m.zSlot}::${normalizeSubject(m.subjY)}`] || 0,
                  classSizes[`${beforeSlot}::${normalizeSubject(m.subjZ)}`] || 0,
                );
                const nextSched = { ...currentSched, [beforeSlot]: m.subjZ, [afterSlot]: c.afterSubject, [m.zSlot]: m.subjY };
                validChoiceFound = true;
                dfs(changeIndex + 1, nextSched, [...currentLogs, ...threeStepLogs(c, beforeSlot, afterSlot, m, !!pinnedSlot, dupWarning)], Math.max(currentMaxCost, cost), successCount + 1);
              }
            }
          }

          if (!validChoiceFound) {
             dfs(changeIndex + 1, currentSched, [...currentLogs, {
               beforeStr: c.beforeSubject,
               afterStr: c.afterSubject,
               status: 'failed',
               reason: pinnedSlot
                 ? `고정한 ${pinnedSlot} 타임으로 변경 불가(2·3단계 교체 모두 불가): ${lastFailedReason}`
                 : (afterSlots.length > 1 ? `모든 가능한 타임(${afterSlots.join(', ')})에서 2·3단계 교체 모두 불가` : `2·3단계 교체 모두 불가 (${lastFailedReason})`),
               source: c.source,
               pinned: !!pinnedSlot
             }], currentMaxCost, successCount);
          }
        };

        dfs(0, { ...studentBaseSched }, [], 0, 0);

        const finalSeq: any = bestSequence;
        if (finalSeq) {
           newSched = finalSeq.sched;
           studentLog.push(...finalSeq.logs);
        }

        // 3. 새로 계산된 이 학생의 시간표를 전체 인원수에 다시 더함
        Object.entries(newSched).forEach(([slot, subject]) => {
           const key = `${slot}::${normalizeSubject(subject as string)}`;
           classSizes[key] = (classSizes[key] || 0) + 1;
        });

        // 4. 기존 최적 스케줄과 다른 변동사항이 있으면 아직 완벽히 수렴(최적화)된 게 아님
        if (JSON.stringify(currentSched) !== JSON.stringify(newSched)) {
           isOptimized = false;
        }

        optimizedSchedules[studentId] = newSched;
        optimizedLogs[studentId] = studentLog;
      });

      iterations++;
    }

    // 반복이 끝나면 가장 최적화된 로그를 전체 log 객체에 병합
    studentsWithChanges.forEach(studentId => {
      if (!log[studentId]) log[studentId] = [];
      if (optimizedLogs[studentId]) {
        log[studentId].push(...optimizedLogs[studentId]);
      }
      if (optimizedSchedules[studentId]) {
        finalSchedules[studentId] = optimizedSchedules[studentId];
      }
    });
  }

  return { log, finalSchedules };
}
