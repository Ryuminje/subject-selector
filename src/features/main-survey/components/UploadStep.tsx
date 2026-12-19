"use client";

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import React, { useState } from "react";
import { Upload, File as FileIcon, Trash2, Download, GraduationCap, RotateCcw } from "lucide-react";
import { GradeTabs } from "./GradeTabs";
import { PromotionModal } from "./PromotionModal";
import type { PromotionDecision, RawRow } from "../lib/promotion";
import type { GradeKey, ProcessedStudent } from "../../../types";
import { PreviousRoundsButton, type PreviousRoundsProps } from "../../year-data/components/PreviousRoundsButton";
import { useYearData } from "../../year-data/YearDataContext";
import { countHistoryStudents } from "../../change-survey/lib/semester";
import { cohortOfGradeKey } from "../../year-data/lib/cohortCurriculum";

interface UploadStepProps {
  /** 지난 수강신청 회차에서 이전 수강과목 가져오기(1학년 과목 신청이면 preview 가 null) */
  previousRounds: PreviousRoundsProps;
  activeGrade: GradeKey;
  setActiveGrade: (grade: GradeKey) => void;
  uploadedFiles: { [key in GradeKey]: { name: string, size: number, data: string } | null };
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemoveFile: () => void;
  /** 전입·전출·진급을 반영한 설문 엑셀(수정본) 내려받기. includeOldId 면 옛 학번 열을 덧붙인다. */
  handleDownloadEdited: (includeOldId: boolean) => void;
  /** 이 학년의 학생 원본 행(진급 명단 점검용) */
  rawRows: RawRow[];
  onApplyPromotion: (decisions: PromotionDecision[]) => void;
  onUndoPromotion: () => void;
  /** 진급 적용된 학생이 있는지 */
  isPromoted: boolean;
  setActiveTab: (tab: string) => void;
  previousHistoryFiles: { [key in GradeKey]: { name: string, size: number, data: string } | null };
  handlePrevHistoryFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemovePrevHistoryFile: () => void;
  previousSubjectMap: { [key in GradeKey]: { [studentId: string]: { name: string, subjects: string[] } } };
  processedData: { [key in GradeKey]: ProcessedStudent[] };
}

export function UploadStep({
  activeGrade,
  setActiveGrade,
  uploadedFiles,
  handleFileUpload,
  handleRemoveFile,
  handleDownloadEdited,
  rawRows,
  onApplyPromotion,
  onUndoPromotion,
  isPromoted,
  setActiveTab,
  previousHistoryFiles,
  handlePrevHistoryFileUpload,
  handleRemovePrevHistoryFile,
  previousSubjectMap,
  processedData,
  previousRounds,
}: UploadStepProps) {
  const { roster: allRoster, workYear } = useYearData();
  // 학번이 입학년도를 넘어 겹칠 수 있어, 이 학년 자리 학생들의 입학년도 명단으로만 센다
  const roster = allRoster.filter((r) => r.cohort === cohortOfGradeKey(workYear, activeGrade));
  const [isPromotionOpen, setIsPromotionOpen] = useState(false);
  const [withOldId, setWithOldId] = useState(false);
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2 mb-2">
          <Upload className="w-6 h-6 text-rose-700" />
          1단계: 데이터 파일 업로드
        </h2>
        <p className="text-stone-600 text-sm">
          당해년도 수강신청(본조사) 설문 파일과 이전 학년의 이수 이력 데이터(선택)를 업로드해 주세요.
        </p>
      </div>

      <GradeTabs activeGrade={activeGrade} setActiveGrade={setActiveGrade} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. 당해년도 수강신청 파일 업로드 */}
        <div className="space-y-3">
          <h3 className="text-lg font-medium text-stone-800 flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-stone-900 text-xs font-bold">1</span>
            당해년도 수강신청(본조사) 설문 파일 (필수)
          </h3>

          {!uploadedFiles[activeGrade] ? (
            <div
              className="border-2 border-dashed border-stone-300 hover:border-amber-400/50 bg-stone-50 rounded-2xl p-12 text-center transition-all duration-300 group cursor-pointer relative"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) {
                  handleFileUpload({ target: { files: e.dataTransfer.files } } as unknown as React.ChangeEvent<HTMLInputElement>);
                }
              }}
            >
              <input
                key={`curr-${activeGrade}`}
                type="file"
                accept=".xlsx, .xls"
                onChange={handleFileUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 group-hover:scale-105 transition-transform duration-300 border border-stone-200">
                <Upload className="w-6 h-6 text-amber-600" />
              </div>
              <h4 className="text-md font-medium text-stone-800 mb-1">
                리로스쿨 수강신청 통계 파일 업로드
              </h4>
              <p className="text-xs text-stone-600 mb-4 px-4 leading-relaxed">
                &quot;리로스쿨-교육과정-수강신청-통계-엑셀저장&quot;에서 다운받은 수강신청 통계 파일을 업로드하세요.
              </p>
              <button className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-900 text-sm font-medium rounded-lg transition-colors border border-stone-300">
                파일 선택
              </button>
            </div>
          ) : (
            <div className="border border-stone-200 bg-stone-50 rounded-2xl p-6 flex flex-col justify-between gap-3 min-h-[196px]">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-amber-100 text-stone-900 rounded-xl flex items-center justify-center border border-amber-300 flex-shrink-0">
                  <FileIcon className="w-6 h-6" />
                </div>
                <div className="overflow-hidden">
                  <h4 className="text-md font-medium text-stone-800 truncate" title={uploadedFiles[activeGrade]?.name}>
                    {uploadedFiles[activeGrade]?.name}
                  </h4>
                  <p className="text-xs text-stone-600 mt-1">
                    {(uploadedFiles[activeGrade]!.size / 1024).toFixed(1)} KB
                  </p>
                  <span className="inline-block mt-2 px-2 py-0.5 bg-emerald-500/10 text-emerald-700 text-xs font-semibold rounded border border-emerald-500/20">
                    {processedData[activeGrade]?.length ?? 0}명 파싱 완료
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setIsPromotionOpen(true)}
                  title="이전학번·이름·진급학번 명단으로 학번을 진급학번으로 바꿉니다"
                  className="flex-1 py-2 bg-white hover:bg-amber-50 text-amber-800 text-sm font-medium rounded-lg transition-colors border border-amber-500 flex items-center justify-center gap-1.5"
                >
                  <GraduationCap className="w-4 h-4" />
                  진급 학번 적용
                </button>
                {isPromoted && (
                  <button
                    onClick={() => { if (window.confirm("진급 학번 적용을 되돌릴까요?\n(진급 적용 때 삭제한 학생은 돌아오지 않습니다)")) onUndoPromotion(); }}
                    title="진급 적용을 되돌려 옛 학번으로 돌아갑니다"
                    className="px-3 py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-medium rounded-lg transition-colors border border-stone-300 flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    되돌리기
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                <DownloadPreview run={() => handleDownloadEdited(withOldId)} desc="2단계에서 추가·삭제한 전입·전출 학생과 진급 학번을 반영한 설문 엑셀을 내려받습니다">
                  <button
                    onClick={() => handleDownloadEdited(withOldId)}
                    className="w-full py-2 bg-white hover:bg-emerald-50 text-emerald-700 text-sm font-medium rounded-lg transition-colors border border-emerald-600 flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    수정본 엑셀 다운로드
                  </button>
                </DownloadPreview>
                {isPromoted && (
                  <label className="flex items-center gap-1.5 text-xs text-stone-700 cursor-pointer select-none">
                    <input type="checkbox" checked={withOldId} onChange={e => setWithOldId(e.target.checked)} className="w-3.5 h-3.5 accent-emerald-600" />
                    옛 학번도 함께 출력 (오른쪽 끝에 &quot;이전학번&quot; 열 추가)
                  </label>
                )}
              </div>
              <PromotionModal
                isOpen={isPromotionOpen}
                onClose={() => setIsPromotionOpen(false)}
                rawRows={rawRows}
                onApply={onApplyPromotion}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => setActiveTab("preview")}
                  className="flex-1 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5"
                >
                  결과 미리보기
                </button>
                <button
                  onClick={handleRemoveFile}
                  className="px-3 py-2 bg-stone-100 hover:bg-rose-600/20 hover:text-rose-700 text-stone-900 rounded-lg transition-colors border border-stone-200"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 2. 이전 학년 이수 이력 파일 업로드 */}
        <div className="space-y-3">
          <h3 className="text-lg font-medium text-stone-800 flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/20 text-amber-700 text-xs font-bold">2</span>
            이전 학년 이수 이력 파일 (선택)
          </h3>

          <PreviousRoundsButton {...previousRounds} />

          {!previousHistoryFiles[activeGrade] ? (
            <div
              className="border-2 border-dashed border-stone-300 hover:border-amber-500/50 bg-stone-50 rounded-2xl p-12 text-center transition-all duration-300 group cursor-pointer relative"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) {
                  handlePrevHistoryFileUpload({ target: { files: e.dataTransfer.files } } as unknown as React.ChangeEvent<HTMLInputElement>);
                }
              }}
            >
              <input
                key={`prev-${activeGrade}`}
                type="file"
                accept=".xlsx, .xls"
                onChange={handlePrevHistoryFileUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 group-hover:scale-105 transition-transform duration-300 border border-stone-200">
                <Upload className="w-6 h-6 text-amber-700" />
              </div>
              <h4 className="text-md font-medium text-stone-800 mb-1">
                수강신청 통계 파일 업로드
              </h4>
              <p className="text-xs text-stone-600 mb-4 px-4 leading-relaxed">
                &quot;리로스쿨-교육과정-수강신청-통계-엑셀저장&quot;에서 다운받은 수강신청 통계 파일을 업로드하세요.
              </p>
              <button className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-900 text-sm font-medium rounded-lg transition-colors border border-stone-300">
                파일 선택
              </button>
            </div>
          ) : (
            <div className="border border-stone-200 bg-stone-50 rounded-2xl p-6 flex flex-col justify-between h-[196px]">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-amber-500/20 text-amber-700 rounded-xl flex items-center justify-center border border-amber-500/30 flex-shrink-0">
                  <FileIcon className="w-6 h-6" />
                </div>
                <div className="overflow-hidden">
                  <h4 className="text-md font-medium text-stone-800 truncate" title={previousHistoryFiles[activeGrade]?.name}>
                    {previousHistoryFiles[activeGrade]?.name}
                  </h4>
                  <p className="text-xs text-stone-600 mt-1">
                    {previousHistoryFiles[activeGrade]!.size > 0 ? `${(previousHistoryFiles[activeGrade]!.size / 1024).toFixed(1)} KB` : "파일 없음 — 저장된 지난 회차 결과"}
                  </p>
                  <span className="inline-block mt-2 px-2 py-0.5 bg-emerald-500/10 text-emerald-700 text-xs font-semibold rounded border border-emerald-500/20">
                    총 {countHistoryStudents(previousSubjectMap[activeGrade] || {}, roster)}명 연동 완료
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <div className="flex-1 py-2 text-center text-stone-600 text-xs bg-stone-100 rounded-lg flex items-center justify-center border border-stone-200">
                  다년도 위계 검사 자동 적용됨
                </div>
                <button
                  onClick={handleRemovePrevHistoryFile}
                  className="px-3 py-2 bg-stone-100 hover:bg-rose-600/20 hover:text-rose-700 text-stone-900 rounded-lg transition-colors border border-stone-200"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
