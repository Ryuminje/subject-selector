"use client";

// 요일·교시 배치 탭 — enrollment-helper 6번째 사이드바 탭(선택과목 변경 다음).
// 이 탭 자료는 cohortStore("weekly.year")에 있어 기초자료 번들(base)로 저장·불러오기됩니다. 저장/불러오기 버튼은 다른 탭과 같은 번들 로직.

import React, { useRef, useState } from "react";
import { Ban, ClipboardCheck, FolderOpen, LayoutGrid, List, Play, Save, Scale, UserCheck } from "lucide-react";
import { useWeeklyTimetable } from "@/features/weekly-timetable/hooks/useWeeklyTimetable";
import { AssignStep, CheckStep, FrameStep, LimitsStep, PrinciplesStep, UnitsStep } from "@/features/weekly-timetable/components/WeeklySteps";
import { SolveStep } from "@/features/weekly-timetable/components/SolveStep";
import { GuideLink } from "@/features/guide/components/GuideLink";
import { WorkYearSelect } from "@/features/year-data/components/WorkYearSelect";
import { BACKUP_ACCEPT, readBackupFile, saveBackupFile } from "@/features/year-data/lib/backupFile";
import { JsonExportButton } from "@/features/year-data/components/JsonExportButton";

const STEPS = [
  { key: "frame", label: "주간 틀", icon: LayoutGrid },
  { key: "units", label: "수업 목록", icon: List },
  { key: "assign", label: "교사 배정", icon: UserCheck },
  { key: "limits", label: "교사 제한", icon: Ban },
  { key: "check", label: "시수·점검", icon: ClipboardCheck },
  { key: "principles", label: "원칙", icon: Scale },
  { key: "solve", label: "배치", icon: Play },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

export function WeeklyTimetableTab() {
  const api = useWeeklyTimetable();
  const [step, setStep] = useState<StepKey>("frame");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blockers = api.issues.filter((i) => i.level === "불가").length;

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
    await saveBackupFile(fullBackup, `${api.workYear}학년도 시간표 작성`, compress);
  };

  const handleLoadBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;
    readBackupFile(file)
      .then((content) => {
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
      })
      .catch((err) => {
        console.error("Failed to load backup:", err);
        window.alert("파일을 읽을 수 없거나 형식이 잘못되었습니다.");
      });
  };

  return (
    <>
      <header className="flex-none px-10 py-5 border-b border-stone-200 bg-white/60 backdrop-blur-sm flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap w-full">
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 break-keep">
            명신고등학교 시간표 작성
          </h1>
          <div className="flex flex-wrap gap-2 min-w-0 sm:shrink-0">
            <input type="file" accept={BACKUP_ACCEPT} className="hidden" ref={fileInputRef} onChange={handleLoadBackup} />
            <WorkYearSelect />
            <GuideLink slug="enrollment" className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl transition-all border border-stone-300 shadow-sm whitespace-nowrap" />
            <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium rounded-xl transition-all border border-stone-300 shadow-sm">
              <FolderOpen className="w-4 h-4" />
              불러오기
            </button>
            <button onClick={() => handleSaveBackup(true)} className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium rounded-xl transition-all border border-amber-500/50 shadow-md shadow-amber-500/20">
              <Save className="w-4 h-4" />
              저장하기
            </button>
            <JsonExportButton onClick={() => handleSaveBackup(false)} />
          </div>
        </div>
        <div className="w-full">
          <div className="flex gap-2 p-1 bg-stone-100/80 backdrop-blur-md rounded-2xl border border-stone-200 w-fit overflow-x-auto max-w-[calc(100vw-120px)] scrollbar-hide">
            {STEPS.map((s, i) => (
              <button key={s.key} onClick={() => setStep(s.key)} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${step === s.key ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}>
                <span className="text-[10px] tracking-wider font-semibold opacity-50">{i + 1}단계</span>
                <div className="flex items-center gap-1.5"><s.icon className="w-4 h-4" /><span>{s.label}</span>
                  {s.key === "check" && blockers > 0 && <span className="px-1.5 rounded-full bg-rose-600 text-white text-xs">{blockers}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 pb-24">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white/70 px-4 py-3">
          {/* 학기 하나씩 짠다: 1~7단계 모두 고른 학기만 다룸(주간 틀·교사 제한·원칙도 학기마다 따로) */}
          <div className="flex gap-1 rounded-xl bg-stone-100 p-1 border border-stone-200" role="group" aria-label="학기">
            {([1, 2] as const).map((s) => (
              <button
                key={s}
                onClick={() => api.setSem(s)}
                aria-pressed={api.sem === s}
                className={`px-5 py-1.5 rounded-lg text-sm font-semibold transition-all ${api.sem === s ? "bg-white text-violet-700 shadow border border-stone-200" : "text-stone-500 hover:text-stone-800"}`}
              >
                {s}학기
              </button>
            ))}
          </div>
          <span className="ml-auto text-sm text-stone-500">{api.sem}학기 수업 {api.units.length}개 · 교사 {api.loads.length}명</span>
        </div>
        <div className="bg-white/70 backdrop-blur-xl border border-stone-200 rounded-3xl p-8 shadow-xl" key={api.sem}>
        {step === "frame" && <FrameStep api={api} />}
        {step === "units" && <UnitsStep api={api} />}
        {step === "assign" && <AssignStep api={api} />}
        {step === "limits" && <LimitsStep api={api} />}
        {step === "check" && <CheckStep api={api} />}
        {step === "principles" && <PrinciplesStep api={api} />}
        {step === "solve" && <SolveStep api={api} />}
        </div>
      </div>
    </>
  );
}
