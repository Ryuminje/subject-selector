"use client";

// 선택과목 타임(구획) 배정 탭 — enrollment-helper 4번째 사이드바 탭.
// 3단계(데이터 입력 / 타임 배정 / 학생별 결과) + 학년 전환(pre1/grade1/grade2).
// 저장은 기존 탭들의 "저장/불러오기" 번들에 window.getTimeAllocBackup/loadTimeAllocBackup 로 합류.

import React, { useRef } from "react";
import { Calculator, FolderOpen, LayoutGrid, Save, Upload, Users } from "lucide-react";
import type { GradeKey } from "../../types";
import { GradeTabs } from "../../features/main-survey/components/GradeTabs";
import { useTimeAllocation } from "../../features/time-allocation/hooks/useTimeAllocation";
import { DataInputStep } from "../../features/time-allocation/components/DataInputStep";
import { AllocationGridStep } from "../../features/time-allocation/components/AllocationGridStep";
import { StudentResultStep } from "../../features/time-allocation/components/StudentResultStep";
import { TeacherPlanStep } from "../../features/time-allocation/components/TeacherPlanStep";
import type { MainSurveySnapshot } from "../../features/time-allocation/lib/fromMainSurvey";
import { editedSurveyDataUrl } from "../../features/main-survey/lib/surveySheet";
import { useYearData } from "../../features/year-data/YearDataContext";
import { BaseDataNotice } from "../../features/year-data/components/BaseDataNotice";
import { excludedIdSet, isExcludedRow } from "../../features/year-data/lib/roster";
import { GuideLink } from "@/features/guide/components/GuideLink";
import { WorkYearSelect } from "../../features/year-data/components/WorkYearSelect";
import { BACKUP_ACCEPT, readBackupFile, saveBackupFile } from "@/features/year-data/lib/backupFile";
import { JsonExportButton } from "@/features/year-data/components/JsonExportButton";

const STEPS = [
  { key: "input", label: "데이터 입력", icon: Upload },
  { key: "alloc", label: "타임 배정", icon: LayoutGrid },
  { key: "student", label: "학생별 결과", icon: Users },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

const GRADE_FILE_LABEL: Record<GradeKey, string> = {
  pre1: "예비1학년",
  grade1: "1학년",
  grade2: "2학년",
};

export function TimeAllocationTab() {
  const api = useTimeAllocation();
  const [step, setStep] = React.useState<StepKey | "teacher">("input");
  const { roster } = useYearData();
  const excludedIds = React.useMemo(() => excludedIdSet(roster), [roster]);

  // 프로젝트 JSON 저장 번들에 합류 (기존 탭들의 handleSaveBackup / handleLoadBackup 가 호출).
  React.useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.getTimeAllocBackup = () => api.getBackup();
    w.loadTimeAllocBackup = (obj: unknown) => api.loadBackup(obj);
    return () => {
      delete w.getTimeAllocBackup;
      delete w.loadTimeAllocBackup;
    };
  }, [api]);

  const loadFromMain = () => {
    const getMain = (window as unknown as { getMainBackup?: () => MainSurveySnapshot }).getMainBackup;
    if (!getMain) {
      window.alert("본조사 탭을 찾을 수 없습니다.");
      return;
    }
    api.loadFromMain(getMain() ?? {});
  };


  // 리로스쿨용 내보내기는 본조사 탭이 들고 있는 "원본 업로드 파일"을 다시 엽니다.
  // 4단계에서 전입생을 추가하거나 전출 학생을 삭제했다면 그 변경을 먼저 원본에 입힌 파일을 씁니다
  // (원본 그대로 열면 전입생 행이 없어 결과에서 빠집니다).
  const mainFileData = () => {
    const getMain = (window as unknown as { getMainBackup?: () => MainSurveySnapshot }).getMainBackup;
    const snap = getMain?.();
    const data = snap?.uploadedFiles?.[api.activeGrade]?.data;
    const allRows = snap?.rawSheetData?.[api.activeGrade];
    if (!data || !allRows) return data;
    // 기초자료 명단에서 전출·퇴학으로 표시된 학생은 내보내는 파일에서도 뺀다
    const rows = allRows.filter((r) => !isExcludedRow(r, excludedIds));
    return editedSurveyDataUrl(data, rows) ?? data;
  };

  // 다른 탭들과 동일한 저장/불러오기 번들 — MainSurveyTab.tsx 의 handleSaveBackup/handleLoadBackup 과 같은 로직.
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveBackup = async (compress: boolean) => {
    const w = window as unknown as Record<string, () => unknown>;
    const fullBackup = {
      version: 3,
      demand: w.getDemandBackup?.() || {},
      main: w.getMainBackup?.() || {},
      change: w.getChangeBackup?.() || {},
      timeAlloc: w.getTimeAllocBackup?.() || {},
      base: w.getBaseBackup?.() || {},
    };

    // 압축 저장이 기본(.json.gz), compress=false 면 압축 없는 .json (공용 함수: year-data/lib/backupFile.ts)
    await saveBackupFile(fullBackup, "2026학년도 타임(구획) 배정", compress);
  };

  const handleLoadBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    readBackupFile(file).then((content) => {
      try {
        const parsed = JSON.parse(content);
        const w = window as unknown as Record<string, (obj: unknown) => void>;

        if (parsed.version >= 2) {
          w.loadDemandBackup?.(parsed.demand || {});
          w.loadMainBackup?.(parsed.main || {});
          w.loadChangeBackup?.(parsed.change || {});
          w.loadTimeAllocBackup?.(parsed.timeAlloc || {});
          w.loadBaseBackup?.(parsed.base || {});
        } else {
          w.loadDemandBackup?.(parsed);
          w.loadMainBackup?.(parsed);
          w.loadChangeBackup?.(parsed);
        }

        window.alert("작업 내역을 성공적으로 불러왔습니다.");
      } catch (err) {
        console.error("Failed to parse file:", err);
        window.alert("파일 형식이 잘못되었습니다.");
      }
    }).catch((err) => {
      console.error("Failed to read file:", err);
      window.alert("파일을 읽을 수 없습니다.");
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <>
      <header className="flex-none px-10 py-5 border-b border-stone-200 bg-white/60 backdrop-blur-sm flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap w-full">
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 break-keep">
            명신고등학교 선택과목 타임(구획) 배정
          </h1>
          <div className="flex flex-wrap gap-2 min-w-0 sm:shrink-0">
            <input
              type="file"
              accept={BACKUP_ACCEPT}
              className="hidden"
              ref={fileInputRef}
              onChange={handleLoadBackup}
            />
            <WorkYearSelect />
            <GuideLink slug="enrollment" className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl transition-all border border-stone-300 shadow-sm whitespace-nowrap" />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium rounded-xl transition-all border border-stone-300 shadow-sm"
            >
              <FolderOpen className="w-4 h-4" />
              불러오기
            </button>
            <button
              onClick={() => handleSaveBackup(true)}
              className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium rounded-xl transition-all border border-amber-500/50 shadow-md shadow-amber-500/20"
            >
              <Save className="w-4 h-4" />
              저장하기
            </button>
            <JsonExportButton onClick={() => handleSaveBackup(false)} />
          </div>
        </div>
        <div className="w-full flex flex-wrap items-center gap-2">
          <div className="flex gap-2 p-1 bg-stone-100/80 backdrop-blur-md rounded-2xl border border-stone-200 w-fit overflow-x-auto max-w-[calc(100vw-120px)] scrollbar-hide">
            {STEPS.map((s, i) => (
              <button key={s.key} onClick={() => setStep(s.key)} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${step === s.key ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}>
                <span className="text-[10px] tracking-wider font-semibold opacity-50">{i + 1}단계</span>
                <div className="flex items-center gap-1.5"><s.icon className="w-4 h-4" /><span>{s.label}</span></div>
              </button>
            ))}
          </div>
          <div className="ml-auto flex gap-2 p-1 bg-stone-100/80 backdrop-blur-md rounded-2xl border border-stone-200 w-fit overflow-x-auto max-w-[calc(100vw-120px)] scrollbar-hide">
            <button
              onClick={() => setStep("teacher")}
              title="한 구획에 함께 돌릴 과목·학점과 반 수로 최소 교사 수를 계산하고 실제 배치표를 만듭니다."
              className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${step === "teacher" ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}
            >
              <span className="text-[10px] tracking-wider font-semibold opacity-50">도구</span>
              <div className="flex items-center gap-1.5"><Calculator className="w-4 h-4" /><span>교사 수 계산기</span></div>
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 pb-24">
        {step === "input" && (
          <BaseDataNotice
            grade={api.activeGrade}
            students={(api.state.roster?.students ?? []).map((s) => ({ id: s.id, name: s.name }))}
          />
        )}
        <div className="bg-white/70 backdrop-blur-xl border border-stone-200 rounded-3xl p-8 shadow-xl">
        <GradeTabs activeGrade={api.activeGrade} setActiveGrade={api.setActiveGrade} />
        {step === "input" &&<DataInputStep api={api} onLoadFromMain={loadFromMain} />}
        {step === "alloc" && <AllocationGridStep api={api} fileLabel={GRADE_FILE_LABEL[api.activeGrade]} />}
        {/* 계산기는 끄지 않고 숨기기만 합니다 — 단계를 옮겼다 오면 입력이 지워져 버립니다(실제로 겪음). */}
        <div className={step === "teacher" ? "block" : "hidden"}>
          <TeacherPlanStep />
        </div>
        {step === "student" && (
          <StudentResultStep
            api={api}
            fileLabel={GRADE_FILE_LABEL[api.activeGrade]}
            getMainFileData={mainFileData}
          />
        )}
        </div>
      </div>
    </>
  );
}
