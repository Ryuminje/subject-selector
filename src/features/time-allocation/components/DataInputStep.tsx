"use client";

import React from "react";
import { Database, FileDown, GraduationCap, Trash2, Upload } from "lucide-react";
import type { TimeAllocationApi } from "../hooks/useTimeAllocation";

interface Props {
  api: TimeAllocationApi;
  onLoadFromMain: () => void;
  /** 이미 만든 배정은 두고 학번·반만 진급 학번으로 갱신 */
  onUpdateIds: () => void;
}

const SAMPLE_URL = "/sample-time-allocation.tsv";

export function DataInputStep({ api, onLoadFromMain, onUpdateIds }: Props) {
  const { state, message } = api;
  const roster = state.roster;

  const loadSample = async () => {
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error(`샘플 파일을 불러오지 못했습니다 (${res.status})`);
      api.loadSampleText(await res.text());
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2">
        <Upload className="w-6 h-6 text-amber-600 shrink-0" />
        데이터 입력
      </h2>
      <p className="text-sm text-stone-600">
        본조사(수강신청) 탭에서 바로 불러오거나, 엑셀에서 헤더 2줄(학기/택N 행 + 과목명 행)과 학생 행을
        복사해 붙여넣으세요. 과목은 <b>열 위치</b>로 구분하므로 1·2학기에 같은 이름이 있어도 섞이지 않습니다.
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={onLoadFromMain}
          className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl transition-colors"
        >
          <Database className="w-4 h-4" /> 본조사에서 불러오기
        </button>
        {roster && (
          <button
            onClick={onUpdateIds}
            title="이미 만든 배정(과목 배치·설정)은 그대로 두고, 명단의 학번·반만 본조사의 진급 학번으로 바꿉니다"
            className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-amber-50 text-amber-800 text-sm font-semibold rounded-xl border border-amber-500 transition-colors"
          >
            <GraduationCap className="w-4 h-4" /> 진급 학번 갱신 (배정 유지)
          </button>
        )}
        <button
          onClick={loadSample}
          className="inline-flex items-center gap-2 px-4 py-2 bg-stone-200 hover:bg-stone-300 text-stone-800 text-sm font-semibold rounded-xl transition-colors"
        >
          <FileDown className="w-4 h-4" /> 샘플 불러오기
        </button>
      </div>

      {roster && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 space-y-2">
          <div className="text-sm font-semibold text-stone-800">기준 학번</div>
          <p className="text-xs text-stone-600">
            반 고정 공통과목(구획)은 학번의 반으로 계산합니다. 기초자료 학생 명단에 있는 학번 중 어느 학년 학번으로 배정할지 고르세요.
            {state.idGrade ? "" : " 지금은 불러온 파일의 학번 그대로입니다."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => api.setIdGrade(null)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                !state.idGrade ? "bg-amber-500 text-white border-amber-500" : "bg-white text-stone-700 border-stone-300 hover:bg-amber-50"
              }`}
            >
              불러온 파일의 학번
            </button>
            {api.idChoices.map((c) => (
              <button
                key={c.grade}
                onClick={() => api.setIdGrade(c.grade)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                  state.idGrade === c.grade ? "bg-amber-500 text-white border-amber-500" : "bg-white text-stone-700 border-stone-300 hover:bg-amber-50"
                }`}
              >
                {c.grade}학년 학번 <span className="opacity-80">({c.count}/{roster.students.length}명)</span>
              </button>
            ))}
          </div>
          {api.idChoices.length === 0 && (
            <p className="text-xs text-stone-500">기초자료 탭의 학생 명단에 이 학생들의 학번이 없어 고를 수 있는 학년이 없습니다.</p>
          )}
        </div>
      )}

      <textarea
        value={state.rawText}
        onChange={(e) => api.setRawText(e.target.value)}
        placeholder="여기에 탭으로 구분된 데이터를 붙여넣기…"
        rows={10}
        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={api.loadFromPaste}
          className="inline-flex items-center gap-2 px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold rounded-xl transition-colors"
        >
          <Upload className="w-4 h-4" /> 붙여넣기 불러오기
        </button>
        <button
          onClick={() => api.setRawText("")}
          className="inline-flex items-center gap-2 px-4 py-2 text-stone-600 hover:bg-stone-200 text-sm font-semibold rounded-xl transition-colors"
        >
          <Trash2 className="w-4 h-4" /> 지우기
        </button>
        {message && (
          <span className={`text-sm ${message.kind === "error" ? "text-rose-600" : "text-stone-600"}`}>
            {message.text}
          </span>
        )}
      </div>

      {roster && (
        <div className="rounded-xl border border-stone-200 overflow-hidden">
          <div className="px-4 py-2 bg-stone-100 text-sm text-stone-700">
            학생 <b>{roster.students.length}</b>명 · 과목 <b>{roster.subjects.length}</b>개 · 그룹{" "}
            {roster.groups.map((g) => `${g.name}(${g.cols.length})`).join(", ")}
            {state.source === "main" && " · 본조사 연동"}
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-stone-50 sticky top-0">
                <tr>
                  <th className="px-3 py-1.5 text-left font-semibold text-stone-600">그룹</th>
                  <th className="px-3 py-1.5 text-left font-semibold text-stone-600">과목</th>
                  <th className="px-3 py-1.5 text-right font-semibold text-stone-600">인원</th>
                </tr>
              </thead>
              <tbody>
                {roster.subjects.map((s) => (
                  <tr key={s.idx} className="border-t border-stone-100">
                    <td className="px-3 py-1 text-stone-500">{roster.groups[s.group]?.name}</td>
                    <td className="px-3 py-1">
                      {s.name}
                      {s.semester ? <span className="text-stone-400"> · {s.semester}</span> : null}
                    </td>
                    <td className="px-3 py-1 text-right tabular-nums">{s.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
