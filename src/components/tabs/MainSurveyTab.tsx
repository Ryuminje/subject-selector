"use client";

import React, { useState, useRef, useMemo } from "react";
import { Upload, FileText, CheckCircle2, Save, FolderOpen, Calculator } from "lucide-react";
import { useMainCurriculum } from "../../features/main-survey/hooks/useMainCurriculum";
import { useMainUploads } from "../../features/main-survey/hooks/useMainUploads";
import { useMainClassSummary } from "../../features/main-survey/hooks/useMainClassSummary";
import { BaseDataNotice } from "../../features/year-data/components/BaseDataNotice";
import { AddStudentModal } from "../../features/main-survey/components/AddStudentModal";
import { useYearData } from "../../features/year-data/YearDataContext";
import { useEffectiveTotalClasses } from "../../features/year-data/useEffectiveTotalClasses";
import { useCohortState, usePrefixedCohortMap } from "../../features/year-data/useCohortState";
import { GRADE_OFFSETS, KEY_PREFIX_BY_GRADE, KEY_PREFIX_BY_LABEL, roundKeyOfGradeKey } from "../../features/year-data/lib/cohortStore";
import { DemandCarryOver } from "../../features/main-survey/components/DemandCarryOver";
import { outcomeKey } from "../../features/year-data/lib/demandOutcome";
import { excludedIdSet, fileStudentsFromRows, isExcludedRow } from "../../features/year-data/lib/roster";
import { UploadStep } from "../../features/main-survey/components/UploadStep";
import { PreviewStep } from "../../features/main-survey/components/PreviewStep";
import { ClassOpeningStep } from "../../features/main-survey/components/ClassOpeningStep";
import { CategorySummaryStep } from "../../features/main-survey/components/CategorySummaryStep";
import { HoursSimStep, type CurriculumCandidate } from "../../features/main-survey/components/HoursSimStep";
import { fromSummaryRows, type SimBaseline, type SimCategory, type SimPlan } from "../../features/main-survey/lib/hoursSim";
import type { ManualSubject } from "../../features/main-survey/lib/manualSubjects";
import type { HoursDeduction } from "../../features/main-survey/lib/hoursDeductions";
import type { GradeKey } from "../../types";
import { GuideLink } from "@/features/guide/components/GuideLink";
import { WorkYearSelect } from "../../features/year-data/components/WorkYearSelect";
import { BACKUP_ACCEPT, readBackupFile, saveBackupFile } from "@/features/year-data/lib/backupFile";
import { JsonExportButton } from "@/features/year-data/components/JsonExportButton";

export function MainSurveyTab() {
  // 교육과정 편성표·위계는 「기초자료」 탭에서 한 번만 입력하므로 이 탭은 데이터 업로드부터 시작합니다.
  const [activeTab, setActiveTab] = useState("upload");
  const [activeGrade, setActiveGrade] = useState<GradeKey>("grade1");
  // 기초자료 학생 명단: 전출·퇴학은 이 탭의 계산에서 빼고, 전입생은 명단에서 골라 과목만 입력한다
  const { roster, demandResults, workYear } = useYearData();
  // 수요조사에서 가져온 과목별 결과(3단계 과목 개설 여부 표의 비교 열에 쓴다)
  const demandOutcomes = useMemo(() => {
    const r = demandResults[roundKeyOfGradeKey(workYear, activeGrade)];
    return r ? new Map(r.outcomes.map((o) => [outcomeKey(o.semester, o.subject), o])) : undefined;
  }, [demandResults, workYear, activeGrade]);
  const excludedIds = useMemo(() => excludedIdSet(roster), [roster]);
  const [addTarget, setAddTarget] = useState<{ id: string; name: string } | null>(null);

  const {
    parsedCurriculumList, setParsedCurriculumList,
    subjectMap, setSubjectMap,
    isCurriculumParsed, setIsCurriculumParsed,
    hierarchyRules, setHierarchyRules,
    designatedSubjects, setDesignatedSubjects,
    selectedSubjectHours, setSelectedSubjectHours,
  } = useMainCurriculum(activeGrade);

  const {
    uploadedFiles, setUploadedFiles,
    processedData, setProcessedData,
    rawSheetData, setRawSheetData,
    previousHistoryFiles, setPreviousHistoryFiles,
    previousSubjectMap, setPreviousSubjectMap,
    subjectStats, setSubjectStats,
    totalClasses, setTotalClasses,
    addStudent,
    downloadEditedFile,
    applyPromotionDecisions,
    undoPromotionAll,
    isPromoted,
    handleFileUpload,
    handlePrevHistoryFileUpload,
    handleRemoveFile,
    handleRemovePrevHistoryFile,
    previousRoundsPreview, previousRoundsDescription, importPreviousRounds,
  } = useMainUploads(activeGrade, parsedCurriculumList, subjectMap, hierarchyRules, excludedIds);

  // 시수 정리의 학년별 전체 반: 현 1·2학년 자리는 기초자료 학생 명단의 학번에서 자동으로 세고, 예비 1학년만 직접 입력한 값(totalClasses)을 쓴다
  const { effective: effectiveTotalClasses, auto: autoClassCounts } = useEffectiveTotalClasses(totalClasses);

  // 학년 자리별 값은 입학년도 기준으로 보관(작업 학년도를 바꿔도 입학년도를 따라감)
  const [standardClassSize, setStandardClassSize] = useCohortState<GradeKey, number>("main.standardClassSize", GRADE_OFFSETS, 25);
  const [manualClassCounts, setManualClassCounts] = usePrefixedCohortMap<number>("main.manualClassCounts", KEY_PREFIX_BY_LABEL);
  const [editingClasses, setEditingClasses] = useState<{ [subjectKey: string]: boolean }>({});
  const [teacherCounts, setTeacherCounts] = useState<{ [category: string]: number }>({});
  const [headTeacherReductions, setHeadTeacherReductions] = useState<{ [category: string]: number }>({});
  const [headTeacherCategoryInput, setHeadTeacherCategoryInput] = useState<string>("");
  const [editingTeachers, setEditingTeachers] = useState<{ [category: string]: boolean }>({});
  // 4단계 「추가 과목」: 편성표·수강신청에 없어 사용자가 직접 보탠 과목(교과군·학년·과목명·학점·반 수)
  const [manualSubjects, setManualSubjects] = useState<ManualSubject[]>([]);
  // 4단계 시수표 아래 「시수를 가져가는 사람」: 적은 시수는 그 교과의 학기별 총 시수에서 빠진다
  const [hoursDeductions, setHoursDeductions] = useState<HoursDeduction[]>([]);
  const [manualStep5Classes, setManualStep5Classes] = usePrefixedCohortMap<string>("main.manualStep5Classes", KEY_PREFIX_BY_GRADE);
  const [editingStep5Classes, setEditingStep5Classes] = useState<{ [key: string]: boolean }>({});
  // 7단계(교과별 시수 조정) — 6단계와 완전히 따로 쓰는 연습판
  const [hoursSim, setHoursSim] = useState<SimCategory[]>([]);
  const [hoursSimPlans, setHoursSimPlans] = useState<SimPlan[]>([]);
  const [activeSimPlanId, setActiveSimPlanId] = useState<string | null>(null);
  const [hoursSimBaseline, setHoursSimBaseline] = useState<SimBaseline | null>(null);


  const fileInputRef = useRef<HTMLInputElement>(null);

  if (typeof window !== "undefined") {
    (window as any).getMainBackup = () => ({
    activeGrade,
    parsedCurriculumList,
    subjectMap,
    isCurriculumParsed,
    hierarchyRules,
    uploadedFiles,
    processedData,
    rawSheetData,
    previousHistoryFiles,
    previousSubjectMap,
    subjectStats,
    standardClassSize,
    totalClasses,
    manualClassCounts,
    manualStep5Classes,
    teacherCounts,
    designatedSubjects,
    selectedSubjectHours,
    headTeacherReductions,
    manualSubjects,
    hoursDeductions,
    hoursSim,
    hoursSimPlans,
    activeSimPlanId,
    hoursSimBaseline
  });

  (window as any).loadMainBackup = (parsed: any) => {
    if (parsed.activeGrade) setActiveGrade(parsed.activeGrade);
    if (parsed.parsedCurriculumList) setParsedCurriculumList({ pre1: [], grade1: [], grade2: [], ...parsed.parsedCurriculumList });
    if (parsed.subjectMap) setSubjectMap({ pre1: {}, grade1: {}, grade2: {}, ...parsed.subjectMap });
    if (parsed.isCurriculumParsed) setIsCurriculumParsed({ pre1: false, ...parsed.isCurriculumParsed });
    if (parsed.hierarchyRules) setHierarchyRules({ pre1: [], ...parsed.hierarchyRules });
    if (parsed.uploadedFiles) setUploadedFiles({ pre1: null, grade1: null, grade2: null, ...parsed.uploadedFiles });
    if (parsed.processedData) setProcessedData({ pre1: [], grade1: [], grade2: [], ...parsed.processedData });
    if (parsed.rawSheetData) setRawSheetData({ pre1: [], grade1: [], grade2: [], ...parsed.rawSheetData });
    if (parsed.previousHistoryFiles) setPreviousHistoryFiles({ pre1: null, grade1: null, grade2: null, ...parsed.previousHistoryFiles });
    if (parsed.previousSubjectMap) setPreviousSubjectMap({ pre1: {}, grade1: {}, grade2: {}, ...parsed.previousSubjectMap });
    if (parsed.subjectStats) setSubjectStats({ pre1: [], grade1: [], grade2: [], ...parsed.subjectStats });
    if (parsed.standardClassSize) setStandardClassSize({ pre1: 25, ...parsed.standardClassSize });
    if (parsed.totalClasses) setTotalClasses({ pre1: 10, grade1: 10, grade2: 10, ...parsed.totalClasses });
    if (parsed.manualClassCounts) setManualClassCounts(parsed.manualClassCounts);
    if (parsed.manualStep5Classes) setManualStep5Classes(parsed.manualStep5Classes);
    if (parsed.teacherCounts) setTeacherCounts(parsed.teacherCounts);
    if (parsed.headTeacherReductions) setHeadTeacherReductions(parsed.headTeacherReductions);
    // 예전 백업엔 없는 항목이라 없으면 빈 목록으로 비웁니다
    setManualSubjects(Array.isArray(parsed.manualSubjects) ? parsed.manualSubjects : []);
    setHoursDeductions(Array.isArray(parsed.hoursDeductions) ? parsed.hoursDeductions : []);
    if (parsed.designatedSubjects) setDesignatedSubjects({ pre1: [], ...parsed.designatedSubjects });
    if (parsed.selectedSubjectHours) setSelectedSubjectHours({ pre1: [], ...parsed.selectedSubjectHours });
    setHoursSim(Array.isArray(parsed.hoursSim) ? parsed.hoursSim : []);
    setHoursSimPlans(Array.isArray(parsed.hoursSimPlans) ? parsed.hoursSimPlans : []);
    setActiveSimPlanId(typeof parsed.activeSimPlanId === "string" ? parsed.activeSimPlanId : null);
    setHoursSimBaseline(parsed.hoursSimBaseline && Array.isArray(parsed.hoursSimBaseline.cats) ? parsed.hoursSimBaseline : null);
  };
  }

  const handleSaveBackup = async (compress: boolean) => {
    const fullBackup = {
      version: 3,
      demand: (window as any).getDemandBackup?.() || {},
      main: (window as any).getMainBackup?.() || {},
      change: (window as any).getChangeBackup?.() || {},
      timeAlloc: (window as any).getTimeAllocBackup?.() || {},
      base: (window as any).getBaseBackup?.() || {}
    };
    
    // 압축 저장이 기본(.json.gz), compress=false 면 압축 없는 .json (공용 함수: year-data/lib/backupFile.ts)
    await saveBackupFile(fullBackup, "2026학년도 수강신청(본조사) 및 선택과목 변경", compress);
  };

  const handleLoadBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    readBackupFile(file).then((content) => {
      try {
        const parsed = JSON.parse(content);
        
        if (parsed.version >= 2) {
          (window as any).loadDemandBackup?.(parsed.demand || {});
          (window as any).loadMainBackup?.(parsed.main || {});
          (window as any).loadChangeBackup?.(parsed.change || {});
          (window as any).loadTimeAllocBackup?.(parsed.timeAlloc || {});
          (window as any).loadBaseBackup?.(parsed.base || {});
        } else {
          (window as any).loadDemandBackup?.(parsed);
          (window as any).loadMainBackup?.(parsed);
          (window as any).loadChangeBackup?.(parsed);
        }
        
        alert("작업 내역을 성공적으로 불러왔습니다.");
      } catch (err) {
        console.error("Failed to parse file:", err);
        alert("파일 형식이 잘못되었습니다.");
      }
    }).catch((err) => {
      console.error("Failed to read file:", err);
      window.alert("파일을 읽을 수 없습니다.");
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };


  const activeData = processedData[activeGrade];

  const {
    handleExport,
    handleExportStep5,
    categorySummaryData,
    handleExportCategorySummary,
  } = useMainClassSummary(
    activeGrade,
    processedData,
    subjectStats,
    standardClassSize,
    manualStep5Classes,
    designatedSubjects,
    manualClassCounts,
    effectiveTotalClasses,
    teacherCounts,
    headTeacherReductions,
    parsedCurriculumList,
    subjectMap,
    manualSubjects,
    hoursDeductions,
  );

  // 7단계 과목명 후보 — 편성표(1단계)에 있는 과목. 학년 탭마다 같은 편성표 전체를 읽으므로 이름으로 한 번씩만 둡니다.
  const curriculumCandidates = useMemo<CurriculumCandidate[]>(() => {
    const seen = new Map<string, CurriculumCandidate>();
    (["pre1", "grade1", "grade2"] as GradeKey[]).forEach(g =>
      (parsedCurriculumList[g] || []).forEach(p => {
        if (!seen.has(p.subject)) seen.set(p.subject, { subject: p.subject, type: p.type, credits: p.credits });
      }),
    );
    return [...seen.values()];
  }, [parsedCurriculumList]);



  return ( <>
        {/* Global Header */}
        <header className="flex-none px-10 py-5 border-b border-stone-200 bg-white/60 backdrop-blur-sm flex flex-col gap-4">
          {/* DemandSurveyTab.tsx와 같은 이유로 flex-wrap·break-keep을 둡니다 — 자세한 설명은 그쪽 주석 참고. */}
          <div className="flex items-center justify-between gap-3 flex-wrap w-full">
            <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 break-keep">
              명신고등학교 수강신청(본조사) 데이터 정리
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
          
          <div className="w-full">
            <div className="flex gap-2 p-1 bg-stone-100/80 backdrop-blur-md rounded-2xl border border-stone-200 w-fit overflow-x-auto max-w-[calc(100vw-120px)] scrollbar-hide">
                  <button onClick={() => setActiveTab('upload')} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${activeTab === 'upload' ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}><span className="text-[10px] tracking-wider font-semibold opacity-50">1단계</span><div className="flex items-center gap-1.5"><Upload className="w-4 h-4" /><span>데이터 업로드</span></div></button>
                  <button onClick={() => setActiveTab('preview')} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${activeTab === 'preview' ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}><span className="text-[10px] tracking-wider font-semibold opacity-50">2단계</span><div className="flex items-center gap-1.5"><FileText className="w-4 h-4" /><span>수강신청(본조사) 결과</span></div></button>
                  <button onClick={() => setActiveTab('classOpening')} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${activeTab === 'classOpening' ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}><span className="text-[10px] tracking-wider font-semibold opacity-50">3단계</span><div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /><span>과목 개설 여부</span></div></button>
                  <button onClick={() => setActiveTab('categorySummary')} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${activeTab === 'categorySummary' ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}><span className="text-[10px] tracking-wider font-semibold opacity-50">4단계</span><div className="flex items-center gap-1.5"><FileText className="w-4 h-4" /><span>교과(군)별 시수 정리</span></div></button>
                  <button onClick={() => setActiveTab('hoursSim')} className={`flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl font-medium transition-all duration-300 whitespace-nowrap shrink-0 ${activeTab === 'hoursSim' ? 'bg-white text-stone-900 shadow-md border border-stone-200' : 'text-stone-500 hover:text-stone-800 hover:bg-white/70'}`}><span className="text-[10px] tracking-wider font-semibold opacity-50">5단계</span><div className="flex items-center gap-1.5"><Calculator className="w-4 h-4" /><span>교과별 시수 조정</span></div></button>
                </div>
          </div>
        </header>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-4 pb-24">
          <div className="w-full mx-auto">

                <BaseDataNotice
                  grade={activeGrade}
                  students={fileStudentsFromRows(rawSheetData[activeGrade] || [])}
                  // 전입생의 학번: 진급 학번을 적용한 뒤라면 진급학번, 아니면 올해 학번으로 설문 행에 넣는다
                  onEnterSubjects={(s) => setAddTarget({ id: isPromoted && s.newId ? s.newId : s.id, name: s.name })}
                />
                <DemandCarryOver grade={activeGrade} mainStats={subjectStats[activeGrade] || []} />
                <div className="bg-white/70 backdrop-blur-xl border border-stone-200 rounded-3xl p-8 shadow-xl">
                  {activeTab === "upload" && (
                    <UploadStep
                      activeGrade={activeGrade}
                      setActiveGrade={setActiveGrade}
                      uploadedFiles={uploadedFiles}
                      handleFileUpload={handleFileUpload}
                      handleRemoveFile={handleRemoveFile}
                      handleDownloadEdited={downloadEditedFile}
                      rawRows={(rawSheetData[activeGrade] || []).filter((r: Record<string, unknown>) => !isExcludedRow(r, excludedIds))}
                      onApplyPromotion={applyPromotionDecisions}
                      onUndoPromotion={undoPromotionAll}
                      isPromoted={isPromoted}
                      setActiveTab={setActiveTab}
                      previousHistoryFiles={previousHistoryFiles}
                      handlePrevHistoryFileUpload={handlePrevHistoryFileUpload}
                      handleRemovePrevHistoryFile={handleRemovePrevHistoryFile}
                      previousSubjectMap={previousSubjectMap}
                      processedData={processedData}
                      previousRounds={{ preview: previousRoundsPreview, description: previousRoundsDescription, onImport: importPreviousRounds }}
                    />
                  )}
                  {activeTab === "preview" && (
                    <PreviewStep
                      activeGrade={activeGrade}
                      setActiveGrade={setActiveGrade}
                      handleExport={handleExport}
                      activeData={activeData}
                      selectedSubjectHours={selectedSubjectHours[activeGrade]}
                      subjectMap={subjectMap[activeGrade]}
                    />
                  )}
                  {activeTab === "classOpening" && (
                    <ClassOpeningStep
                      activeGrade={activeGrade}
                      setActiveGrade={setActiveGrade}
                      handleExportStep5={handleExportStep5}
                      subjectStats={subjectStats}
                      standardClassSize={standardClassSize}
                      setStandardClassSize={setStandardClassSize}
                      manualStep5Classes={manualStep5Classes}
                      setManualStep5Classes={setManualStep5Classes}
                      editingStep5Classes={editingStep5Classes}
                      setEditingStep5Classes={setEditingStep5Classes}
                      demandOutcomes={demandOutcomes}
                    />
                  )}
                  {activeTab === "categorySummary" && (
                    <CategorySummaryStep
                      handleExportCategorySummary={handleExportCategorySummary}
                      categorySummaryData={categorySummaryData}
                      totalClasses={effectiveTotalClasses}
                      setTotalClasses={setTotalClasses}
                      autoClassCounts={autoClassCounts}
                      setManualClassCounts={setManualClassCounts}
                      headTeacherCategoryInput={headTeacherCategoryInput}
                      setHeadTeacherCategoryInput={setHeadTeacherCategoryInput}
                      headTeacherReductions={headTeacherReductions}
                      setHeadTeacherReductions={setHeadTeacherReductions}
                      teacherCounts={teacherCounts}
                      setTeacherCounts={setTeacherCounts}
                      editingTeachers={editingTeachers}
                      setEditingTeachers={setEditingTeachers}
                      manualClassCounts={manualClassCounts}
                      editingClasses={editingClasses}
                      setEditingClasses={setEditingClasses}
                      manualSubjects={manualSubjects}
                      setManualSubjects={setManualSubjects}
                      hoursDeductions={hoursDeductions}
                      setHoursDeductions={setHoursDeductions}
                    />
                  )}
                  {activeTab === "hoursSim" && (
                    <HoursSimStep
                      cats={hoursSim}
                      setCats={setHoursSim}
                      canImport={categorySummaryData.length > 0}
                      onImport={() => fromSummaryRows(categorySummaryData, teacherCounts, headTeacherReductions, manualClassCounts)}
                      candidates={curriculumCandidates}
                      plans={hoursSimPlans}
                      setPlans={setHoursSimPlans}
                      activePlanId={activeSimPlanId}
                      setActivePlanId={setActiveSimPlanId}
                      baseline={hoursSimBaseline}
                      setBaseline={setHoursSimBaseline}
                    />
                  )}
                </div>

          </div>
        </div>
      <AddStudentModal
        key={addTarget?.id ?? "none"}
        isOpen={!!addTarget}
        onClose={() => setAddTarget(null)}
        rawRows={rawSheetData[activeGrade] || []}
        onAdd={addStudent}
        initial={addTarget}
      />
      </> );
}
