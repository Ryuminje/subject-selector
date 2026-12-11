"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Settings, FileText, GitBranch, CalendarClock, CalendarDays, Database } from "lucide-react";
import { BaseDataTab } from "@/components/tabs/BaseDataTab";
import { OPEN_BASE_DATA_EVENT } from "@/features/year-data/components/BaseDataNotice";
import { DemandSurveyTab } from "@/components/tabs/DemandSurveyTab";
import { ChangeSurveyTab } from "@/components/tabs/ChangeSurveyTab";
import { MainSurveyTab } from "@/components/tabs/MainSurveyTab";
import { TimeAllocationTab } from "@/components/tabs/TimeAllocationTab";
import { WeeklyTimetableTab } from "@/components/tabs/WeeklyTimetableTab";
import { YearDataProvider } from "@/features/year-data/YearDataContext";

export default function EnrollmentHelperPage() {
  const [activeSidebarTab, setActiveSidebarTab] = useState<"base" | "survey" | "main" | "change" | "timealloc" | "weekly">("base");

  // 다른 탭 맨 위의 「기초자료 탭 열기」 버튼이 보내는 신호
  useEffect(() => {
    const open = () => setActiveSidebarTab("base");
    window.addEventListener(OPEN_BASE_DATA_EVENT, open);
    return () => window.removeEventListener(OPEN_BASE_DATA_EVENT, open);
  }, []);

  return (
    <YearDataProvider>
    <div className="flex min-h-screen bg-orange-50 text-stone-900 selection:bg-amber-300/40 font-sans">
      {/* Background Gradients */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-amber-300/25 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-rose-300/20 blur-[120px]" />
      </div>

      {/* Sidebar Container */}
      <aside className="fixed top-12 left-0 h-[calc(100vh-3rem)] z-[999] flex flex-col gap-6 pointer-events-none w-16">

        {/* Logo/Brand (back to hub) */}
        <Link
          href="/"
          className="flex items-center h-[72px] w-16 hover:w-64 p-4 bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] pointer-events-auto transition-all duration-300 overflow-hidden group"
        >
          <div className="w-8 h-8 flex flex-shrink-0 justify-center items-center text-amber-500">
            <Settings className="w-6 h-6 group-hover:rotate-90 transition-transform duration-500" />
          </div>
          <span className="ml-4 font-bold text-lg whitespace-nowrap tracking-wide bg-gradient-to-r from-amber-500 to-amber-700 bg-clip-text text-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
            명신고 도구 모음
          </span>
        </Link>

        {/* Navigation Tabs */}
        <nav className="flex flex-col gap-4 pointer-events-auto">

          <button
            onClick={() => setActiveSidebarTab("base")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "base" ? 'border-r-sky-500/60 bg-sky-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "base" ? 'bg-sky-500/15 text-sky-600 shadow-[0_0_15px_rgba(14,165,233,0.15)]' : 'text-stone-400 group-hover:text-sky-600'}`}>
              <Database className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "base" ? 'text-sky-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              기초자료 입력 탭
            </span>
            {activeSidebarTab === "base" && (
              <div className="absolute left-0 w-1 h-8 bg-sky-500 rounded-r-full shadow-[0_0_10px_rgba(14,165,233,0.4)]" />
            )}
          </button>

          <button
            onClick={() => setActiveSidebarTab("survey")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "survey" ? 'border-r-amber-500/60 bg-amber-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "survey" ? 'bg-amber-500/15 text-amber-600 shadow-[0_0_15px_rgba(217,119,6,0.15)]' : 'text-stone-400 group-hover:text-amber-600'}`}>
              <FileText className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "survey" ? 'text-amber-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              수요조사 탭
            </span>
            {activeSidebarTab === "survey" && (
              <div className="absolute left-0 w-1 h-8 bg-amber-500 rounded-r-full shadow-[0_0_10px_rgba(217,119,6,0.4)]" />
            )}
          </button>

          <button
            onClick={() => setActiveSidebarTab("main")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "main" ? 'border-r-emerald-500/60 bg-emerald-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "main" ? 'bg-emerald-500/15 text-emerald-600 shadow-[0_0_15px_rgba(16,185,129,0.15)]' : 'text-stone-400 group-hover:text-emerald-600'}`}>
              <FileText className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "main" ? 'text-emerald-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              수강신청(본조사) 탭
            </span>
            {activeSidebarTab === "main" && (
              <div className="absolute left-0 w-1 h-8 bg-emerald-500 rounded-r-full shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
            )}
          </button>

          <button
            onClick={() => setActiveSidebarTab("timealloc")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "timealloc" ? 'border-r-amber-500/60 bg-amber-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "timealloc" ? 'bg-amber-500/15 text-amber-600 shadow-[0_0_15px_rgba(217,119,6,0.15)]' : 'text-stone-400 group-hover:text-amber-600'}`}>
              <CalendarClock className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "timealloc" ? 'text-amber-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              타임(구획) 배정 탭
            </span>
            {activeSidebarTab === "timealloc" && (
              <div className="absolute left-0 w-1 h-8 bg-amber-500 rounded-r-full shadow-[0_0_10px_rgba(217,119,6,0.4)]" />
            )}
          </button>

          <button
            onClick={() => setActiveSidebarTab("change")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "change" ? 'border-r-rose-500/60 bg-rose-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "change" ? 'bg-rose-500/15 text-rose-600 shadow-[0_0_15px_rgba(225,29,72,0.15)]' : 'text-stone-400 group-hover:text-rose-500'}`}>
              <GitBranch className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "change" ? 'text-rose-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              선택과목 변경 탭
            </span>
            {activeSidebarTab === "change" && (
              <div className="absolute left-0 w-1 h-8 bg-rose-500 rounded-r-full shadow-[0_0_10px_rgba(225,29,72,0.4)]" />
            )}
          </button>

          <button
            onClick={() => setActiveSidebarTab("weekly")}
            className={`relative flex items-center px-4 h-[60px] transition-all duration-300 group overflow-hidden bg-white/95 backdrop-blur-xl border-y border-r border-stone-200 rounded-r-2xl shadow-[4px_0_15px_rgba(0,0,0,0.08)] w-16 hover:w-64 ${activeSidebarTab === "weekly" ? 'border-r-violet-500/60 bg-violet-50' : 'hover:bg-stone-50'}`}
          >
            <div className={`w-8 h-8 flex flex-shrink-0 justify-center items-center rounded-xl transition-all duration-300 ${activeSidebarTab === "weekly" ? 'bg-violet-500/15 text-violet-600 shadow-[0_0_15px_rgba(139,92,246,0.15)]' : 'text-stone-400 group-hover:text-violet-600'}`}>
              <CalendarDays className="w-5 h-5" />
            </div>
            <span className={`ml-4 font-medium whitespace-nowrap transition-all duration-300 ${activeSidebarTab === "weekly" ? 'text-violet-700 opacity-100' : 'text-stone-500 opacity-0 group-hover:opacity-100'}`}>
              요일·교시 배치 탭
            </span>
            {activeSidebarTab === "weekly" && (
              <div className="absolute left-0 w-1 h-8 bg-violet-500 rounded-r-full shadow-[0_0_10px_rgba(139,92,246,0.4)]" />
            )}
          </button>
        </nav>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 relative z-10 overflow-x-hidden overflow-y-auto ml-16 transition-none">
        <div className={activeSidebarTab === "base" ? "block" : "hidden"}>
          <BaseDataTab />
        </div>
        <div className={activeSidebarTab === "survey" ? "block" : "hidden"}>
          <DemandSurveyTab />
        </div>
        <div className={activeSidebarTab === "main" ? "block" : "hidden"}>
          <MainSurveyTab />
        </div>
        <div className={activeSidebarTab === "change" ? "block" : "hidden"}>
          <ChangeSurveyTab />
        </div>
        <div className={activeSidebarTab === "timealloc" ? "block" : "hidden"}>
          <TimeAllocationTab />
        </div>
        <div className={activeSidebarTab === "weekly" ? "block" : "hidden"}>
          <WeeklyTimetableTab />
        </div>
      </main>
    </div>
    </YearDataProvider>
  );
}
