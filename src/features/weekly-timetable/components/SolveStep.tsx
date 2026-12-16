"use client";

// ⑦ 배치 — 계산기(lib/solver.ts)를 Web Worker로 돌리고, 결과를 독립 검사기(lib/verify.ts)로 다시 세어 보여 줍니다.
// 결과는 state.result[학기]에 저장되어 작업 내역 파일에 같이 들어갑니다. 표의 수업을 누르면 손으로 옮길 후보(lib/manual.ts)가 나옵니다.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Play, Square, Undo2, X } from "lucide-react";
import * as XLSX from "xlsx-js-style";
import type { WeeklyApi } from "../hooks/useWeeklyTimetable";
import { PRINCIPLES, fixedOf, specLabel, specOf, type Grade, type Placement, type Sem } from "../types";
import { inputSig, solve, type SolveInput, type SolveOutput, type SolveProgress } from "../lib/solver";
import { verify } from "../lib/verify";
import { buildExport, fileNames, sheet1Workbook, timetableWorkbook, tooLong, twoRowWorkbook } from "../lib/export";
import { schoolName } from "@/config/hub";
import { candidates, cellsFor, pickLabel, samePick, type Candidate, type Picked } from "../lib/manual";

const card = "bg-white/90 border border-stone-200 rounded-2xl shadow-sm p-5";
const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${on ? "bg-amber-500 text-white border-amber-500" : "bg-white text-stone-600 border-stone-300 hover:bg-stone-50"}`;
const CAND_BG = { emerald: "bg-emerald-100 hover:bg-emerald-200", amber: "bg-amber-100 hover:bg-amber-200", rose: "bg-rose-100 hover:bg-rose-200" };
const CAND_ROW = {
  emerald: "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100",
  amber: "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100",
  rose: "bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100",
};
const EFFORT = [
  { n: 300_000, label: "빠르게" },
  { n: 1_000_000, label: "보통" },
  { n: 3_000_000, label: "꼼꼼히" },
];

export function SolveStep({ api }: { api: WeeklyApi }) {
  // 분담 수업을 교사마다 나눈 목록·교사 배정으로 계산·검사(저장은 update로 원래 상태에)
  const { update, classes, workYear, sem } = api;
  const { units, st: state } = api.plan;
  const [effort, setEffort] = useState(1_000_000);
  const [prog, setProg] = useState<SolveProgress | null>(null);
  const [view, setView] = useState<"class" | "teacher">("class");
  const [who, setWho] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [preview, setPreview] = useState<Candidate | null>(null);
  const [showBad, setShowBad] = useState(false);
  const [undo, setUndo] = useState<{ sem: Sem; res: Placement }[]>([]);
  const worker = useRef<Worker | null>(null);
  // 화면을 떠나면(맨 위에서 학기를 바꾸면 탭이 key로 새로 그림) 돌던 계산을 멈춤
  useEffect(() => () => worker.current?.terminate(), []);

  const semUnits = useMemo(() => units.filter((u) => u.sem === sem), [units, sem]);
  const sig = useMemo(() => inputSig({ units: semUnits, st: state, classes }), [semUnits, state, classes]);
  const res = state.result[sem];
  const checked = useMemo(() => (res ? verify(semUnits, state, classes, res.slots, res.times) : null), [res, semUnits, state, classes]);

  const save = (out: SolveOutput, seed: number) => {
    update((s) => ({ ...s, result: { ...s.result, [sem]: { at: new Date().toISOString(), sig, seed, slots: out.slots, times: out.times, hard: out.hard, soft: out.soft } } }));
    setProg(null);
  };
  const run = () => {
    if (res?.edits?.length && !window.confirm(`손으로 바꾼 ${res.edits.length}건이 사라집니다. 다시 계산할까요?`)) return;
    setPicked(null);
    setUndo((u) => u.filter((x) => x.sem !== sem));
    const seed = (res?.seed ?? 0) + 1; // 다시 누르면 다른 출발점
    const input: SolveInput = { units: semUnits, st: state, classes, seed, iterations: effort };
    setProg({ iter: 0, total: 0, best: 0, bestHard: 0 });
    try {
      const w = new Worker(new URL("../lib/solver.worker.ts", import.meta.url));
      worker.current = w;
      w.onmessage = (e: MessageEvent<{ type: "progress"; p: SolveProgress } | { type: "done"; out: SolveOutput }>) => {
        if (e.data.type === "progress") setProg(e.data.p);
        else {
          save(e.data.out, seed);
          w.terminate();
          worker.current = null;
        }
      };
      w.postMessage(input);
    } catch {
      // Worker를 못 쓰는 환경: 화면이 잠깐 멈추더라도 그냥 계산
      setTimeout(() => save(solve(input), seed), 30);
    }
  };
  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setProg(null);
  };

  const exp = useMemo(() => (res ? buildExport(semUnits, state, res, classes) : null), [res, semUnits, state, classes]);
  const download = (kind: "timetable" | "sheet1" | "twoRow") => {
    if (!exp || !checked || !res) return;
    const warn = [
      checked.hard.length ? `반드시 지킬 것 위반이 ${checked.hard.length}건 남아 있습니다.` : "",
      res.sig !== sig ? "결과를 계산한 뒤 입력이 바뀌었습니다." : "",
      kind !== "timetable" && exp.noTeacher.length ? `교사가 비어 있는 수업 ${exp.noTeacher.length}개는 이 파일에서 빠집니다.` : "",
    ].filter(Boolean);
    if (warn.length && !window.confirm([...warn, "그래도 내려받을까요?"].join("\n"))) return;
    const names = fileNames(workYear, sem);
    if (kind === "timetable") XLSX.writeFile(timetableWorkbook(exp, state.frame), names.timetable);
    else if (kind === "twoRow") XLSX.writeFile(twoRowWorkbook(exp, state.frame, `${workYear}학년도 ${sem}학기 전체 교사 시간표`, `${workYear} 학년도 ${sem}학기`, schoolName), names.twoRow);
    else XLSX.writeFile(sheet1Workbook(exp, state.frame, `${workYear}학년도 ${sem}학기 시간표 — 시간표 작성 탭에서 만듦`), names.sheet1);
  };
  const setAbbr = (name: string, v: string) =>
    update((s) => {
      const abbr = { ...s.abbr };
      if (v) abbr[name] = v; // 친 그대로 저장(앞뒤 공백은 쓸 때 뺌) — 입력 중 띄어쓰기가 사라지지 않게
      else delete abbr[name];
      return { ...s, abbr };
    });

  const frame = state.frame;
  const maxP = Math.max(...frame.days.map((d) => frame.periods[d] ?? 0));
  const grid = checked ? (view === "class" ? checked.byClass : checked.byTeacher) : {};
  const names = Object.keys(grid).sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
  const cur = names.includes(who) ? who : names[0] ?? "";
  const pickBtn = (n: string) => (
    <button
      key={n}
      type="button"
      onClick={() => setWho(n)}
      title={n}
      className={`px-1 py-1 rounded text-sm truncate ${n === cur ? "bg-amber-500 text-white font-semibold shadow-sm" : "bg-white border border-stone-200 text-stone-700 hover:bg-amber-50"}`}
    >
      {n}
    </button>
  );
  const curFixed = view === "class" && cur ? new Set(fixedOf(state, Number(cur.split("-")[0]) as Grade, Number(cur.split("-")[1]))) : new Set<string>();
  const lines = res && cur ? cellsFor(semUnits, state, res, view, cur) : {};
  const cands = useMemo(() => (res && picked ? candidates(semUnits, state, classes, res, picked) : []), [res, picked, semUnits, state, classes]);
  const shown = cands.filter((c) => showBad || !c.newHard.length);
  const candAt: Record<string, Candidate> = Object.fromEntries([...shown].reverse().map((c) => [c.to, c])); // 칸마다 가장 좋은 후보
  const tone = (c: Candidate) => (c.newHard.length ? "rose" : c.softDelta > 0 ? "amber" : "emerald");
  const softText = (c: Candidate) =>
    PRINCIPLES.filter((p) => c.soft[p.key]).map((p) => `${p.label} ${c.soft[p.key]! > 0 ? "+" : ""}${c.soft[p.key]}`).join(" · ");
  const apply = (c: Candidate) => {
    if (!res || !picked) return;
    setUndo((u) => [...u, { sem, res }]);
    const text = `${pickLabel(semUnits, state, picked).replace(/ \(.*$/, "")} → ${c.label}`;
    update((s) => ({ ...s, result: { ...s.result, [sem]: { ...res, slots: c.next.slots, times: c.next.times, edits: [...(res.edits ?? []), { at: new Date().toISOString(), text }] } } }));
    setPreview(null);
    setPicked(null);
  };
  const undoLast = () => {
    const last = undo.filter((x) => x.sem === sem).at(-1);
    if (!last) return;
    setUndo((u) => u.filter((x) => x !== last));
    update((s) => ({ ...s, result: { ...s.result, [sem]: last.res } }));
    setPicked(null);
  };
  const canUndo = undo.some((x) => x.sem === sem);
  const softTotal = checked ? Object.values(checked.soft).reduce((a, v) => a + v.length, 0) : 0;

  return (
    <div className="space-y-5">
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2">
          {EFFORT.map((e) => (
            <button key={e.n} className={chip(effort === e.n)} onClick={() => setEffort(e.n)} disabled={!!prog}>{e.label}</button>
          ))}
          {!prog ? (
            <button onClick={run} disabled={!semUnits.length} className="ml-2 flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-sm font-medium rounded-xl shadow">
              <Play className="w-4 h-4" />{res ? "다시 계산(다른 출발점)" : "배치 계산"}
            </button>
          ) : (
            <button onClick={stop} className="ml-2 flex items-center gap-2 px-4 py-2 bg-stone-700 hover:bg-stone-600 text-white text-sm font-medium rounded-xl shadow">
              <Square className="w-4 h-4" />중단
            </button>
          )}
          <span className="text-sm text-stone-500 ml-2">{sem}학기 수업 {semUnits.length}개</span>
        </div>
        {prog && (
          <div className="mt-3">
            <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
              <div className="h-full bg-violet-500 transition-all" style={{ width: `${Math.round((prog.iter / effort) * 100)}%` }} />
            </div>
            <p className="text-sm text-stone-600 mt-1">계산 중… {Math.round((prog.iter / effort) * 100)}% · 지금까지 가장 좋은 배치의 반드시 지킬 것 위반 {prog.bestHard}건 (중단하면 결과는 버려집니다)</p>
          </div>
        )}
        {res && res.sig !== sig && !prog && (
          <p className="mt-3 text-sm border rounded-lg px-3 py-1.5 bg-amber-50 border-amber-300 text-amber-800">
            결과를 계산한 뒤 입력(틀·수업·교사·제한·원칙)이 바뀌었습니다. 아래 결과는 지금 입력으로 다시 검사한 것이며, 다시 계산하는 것이 좋습니다.
          </p>
        )}
      </div>

      {checked && res && (
        <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-5">
          <div className={card}>
            <h3 className="font-bold text-stone-800 mb-1 flex items-center gap-2">
              {checked.hard.length ? <AlertTriangle className="w-5 h-5 text-rose-600" /> : <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
              {sem}학기 결과 검사
            </h3>
            <p className="text-sm text-stone-500 mb-3">{new Date(res.at).toLocaleString("ko-KR")} 계산 · 계산과 따로 만든 검사기로 다시 센 숫자입니다.</p>
            <div className={`rounded-lg px-3 py-2 mb-3 text-sm font-medium ${checked.hard.length ? "bg-rose-50 text-rose-800 border border-rose-300" : "bg-emerald-50 text-emerald-800 border border-emerald-300"}`}>
              반드시 지킬 것 위반 {checked.hard.length}건 · 원칙 어긋남 {softTotal}건
            </div>
            {checked.hard.length > 0 && (
              <ul className="space-y-1 mb-3 max-h-64 overflow-y-auto">
                {checked.hard.map((i, k) => <li key={k} className="text-sm border rounded-lg px-3 py-1 bg-rose-50 border-rose-200 text-rose-800">{i.text}</li>)}
              </ul>
            )}
            {checked.hard.length > 0 && <p className="text-xs text-stone-500 mb-3">⑤ 시수·점검에 &lsquo;불가&rsquo;가 남아 있으면 계산으로는 0이 될 수 없습니다. 그것부터 고친 뒤 다시 계산하세요.</p>}
            <div className="space-y-1">
              {PRINCIPLES.filter((p) => state.principles[p.key]?.on && !state.principles[p.key].must).map((p) => (
                <details key={p.key} className="text-sm">
                  <summary className="cursor-pointer text-stone-700">{p.label} <b className={checked.soft[p.key].length ? "text-amber-700" : "text-emerald-700"}>{checked.soft[p.key].length}</b></summary>
                  <ul className="ml-4 mt-1 text-stone-600 max-h-40 overflow-y-auto">{checked.soft[p.key].map((t, k) => <li key={k}>{t}</li>)}</ul>
                </details>
              ))}
            </div>
          </div>

          <div className={card}>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <button className={chip(view === "class")} onClick={() => setView("class")}>반별</button>
              <button className={chip(view === "teacher")} onClick={() => setView("teacher")}>교사별</button>
              <span className="ml-2 text-sm font-semibold text-stone-700">{view === "class" ? `${cur}반` : cur}</span>
            </div>
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
              {!picked ? (
                <div className="flex flex-wrap items-center gap-2 text-stone-600">
                  <span>바꾸고 싶은 수업을 누르면 옮길 수 있는 칸이 색으로 표시됩니다.</span>
                  {canUndo && (
                    <button onClick={undoLast} className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-700">
                      <Undo2 className="w-4 h-4" />되돌리기
                    </button>
                  )}
                </div>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-stone-800">{pickLabel(semUnits, state, picked)}</b>
                    <label className="ml-auto flex items-center gap-1 text-xs text-stone-600">
                      <input type="checkbox" checked={showBad} onChange={(e) => setShowBad(e.target.checked)} />위반이 생기는 것도 보기
                    </label>
                    <button onClick={() => setPicked(null)} className="p-1 rounded hover:bg-amber-100" title="선택 취소"><X className="w-4 h-4" /></button>
                  </div>
                  <p className="text-xs text-stone-500 mt-1">
                    <span className="inline-block w-3 h-3 align-middle rounded bg-emerald-200 mr-1" />원칙이 나빠지지 않음
                    <span className="inline-block w-3 h-3 align-middle rounded bg-amber-200 ml-3 mr-1" />원칙이 나빠짐
                    {showBad && <><span className="inline-block w-3 h-3 align-middle rounded bg-rose-200 ml-3 mr-1" />반드시 지킬 것 위반이 생김</>}
                    {" "}· 칸이나 아래 목록을 누르면 바뀌는 수업을 먼저 보여 줍니다.
                  </p>
                  {shown.length ? (
                    <ul className="mt-2 max-h-40 overflow-y-auto space-y-1">
                      {shown.map((c, k) => (
                        <li key={k}>
                          <button onClick={() => setPreview(c)} className={`w-full text-left rounded-lg border px-2 py-1 ${CAND_ROW[tone(c)]}`}>
                            {c.label} <span className="text-xs">({c.changes.length}개 수업 이동{softText(c) ? ` · ${softText(c)}` : ""}{c.newHard.length ? ` · 위반 ${c.newHard.length}건` : ""})</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-stone-600">위반 없이 옮길 수 있는 칸이 없습니다.{cands.length > 0 && " '위반이 생기는 것도 보기'를 켜면 나머지가 보입니다."}</p>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-col-reverse lg:flex-row gap-3">
            <table className="flex-1 min-w-0 text-sm border-collapse table-fixed">
              <thead>
                <tr><th className="w-10" />{frame.days.map((d) => <th key={d} className="py-1 text-stone-600">{d}</th>)}</tr>
              </thead>
              <tbody>
                {Array.from({ length: maxP }, (_, i) => i + 1).map((p) => (
                  <tr key={p} className={p === frame.lunchAfter ? "border-b-4 border-stone-200" : ""}>
                    <td className="text-center text-stone-500">{p}</td>
                    {frame.days.map((d) => {
                      if (p > (frame.periods[d] ?? 0)) return <td key={d} className="bg-stone-100 border border-stone-200" />;
                      const s = `${d}${p}`;
                      const v = lines[s] ?? [];
                      const c = candAt[s];
                      const bg = c ? CAND_BG[tone(c)] : v.length > 1 ? "bg-rose-100" : curFixed.has(s) ? "bg-stone-50" : "";
                      return (
                        <td key={d} onClick={() => c && setPreview(c)} className={`border border-stone-200 px-1.5 py-1 align-top h-12 ${bg} ${c ? "cursor-pointer" : ""}`}>
                          {v.map((l, k) => {
                            const on = samePick(picked, l.pick);
                            return (
                              <button
                                key={k}
                                type="button"
                                disabled={l.locked && !c}
                                title={l.locked ? "고정 칸 내용(공강·과목 지정)으로 자리가 정해진 시간이라 옮길 수 없습니다" : undefined}
                                onClick={(e) => {
                                  if (c) return; // 후보 칸이면 칸 클릭(미리보기)으로
                                  e.stopPropagation();
                                  setPreview(null);
                                  setPicked(on ? null : l.pick);
                                }}
                                className={`block w-full text-left rounded px-1 hover:bg-amber-100 disabled:hover:bg-transparent disabled:cursor-default ${on ? "ring-2 ring-amber-500 bg-amber-50" : ""} ${l.pick.kind === "T" && view === "class" ? "font-semibold text-violet-800" : "text-stone-800"}`}
                              >
                                {l.label}
                                {l.sub && <span className="block text-xs text-stone-500">{l.sub}</span>}
                              </button>
                            );
                          })}
                          {!v.length && curFixed.has(s) && <span className="text-xs text-stone-500">{specLabel(specOf(state, Number(cur.split("-")[0]) as Grade, Number(cur.split("-")[1]), s))}</span>}
                          {c && <span className="block text-xs text-stone-600 mt-0.5">{c.label.includes("맞바꾸기") ? "↔ 맞바꾸기" : "→ 옮기기"}{c.newHard.length ? ` · 위반 ${c.newHard.length}` : ""}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {/* 반·교사 목록: 넓은 화면에선 표 높이에 맞추고 넘치면 목록만 스크롤 */}
            <div className="relative lg:w-56 shrink-0">
              <div className="max-h-60 lg:max-h-none lg:absolute lg:inset-0 overflow-y-auto rounded-lg border border-stone-200 bg-stone-50/60 p-2">
                {view === "class" ? (
                  [1, 2, 3].map((g) => {
                    const cs = names.filter((n) => n.startsWith(`${g}-`));
                    return cs.length ? (
                      <div key={g} className="mb-2 last:mb-0">
                        <div className="text-xs font-semibold text-stone-500 mb-1">{g}학년</div>
                        <div className="grid grid-cols-4 gap-1">{cs.map((n) => pickBtn(n))}</div>
                      </div>
                    ) : null;
                  })
                ) : (
                  <div className="grid grid-cols-3 gap-1">{names.map((n) => pickBtn(n))}</div>
                )}
              </div>
            </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-stone-200">
              <button onClick={() => download("timetable")} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-xl shadow">
                <Download className="w-4 h-4" />시간표 엑셀(반·교사·교실)
              </button>
              <button onClick={() => download("sheet1")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                <Download className="w-4 h-4" />교체 도우미용 시트1
              </button>
              <button onClick={() => download("twoRow")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                <Download className="w-4 h-4" />전체 교사 시간표(두 줄)
              </button>
              <span className="text-xs text-stone-500">시트1은 내려받기만 합니다. 교체 도우미 관리자 화면의 &lsquo;시간표 업로드&rsquo;로 직접 올리세요.</span>
            </div>
            {exp && (
              <details className="text-sm mt-2 text-stone-700" open={exp.names.some((x) => tooLong(x, state.abbr[x.name])) || undefined}>
                <summary className="cursor-pointer">
                  두 줄 시간표 줄임말 — {exp.names.length}개 중 {exp.names.filter((x) => state.abbr[x.name]?.trim()).length}개 적음
                  {exp.names.some((x) => tooLong(x, state.abbr[x.name])) && <b className="ml-2 text-rose-700">두 줄 넘음 {exp.names.filter((x) => tooLong(x, state.abbr[x.name])).length}개 — 칸에서 잘립니다</b>}
                </summary>
                <p className="text-xs text-stone-500 mt-1">
                  칸은 두 줄, 한 줄에 한글 2자(영문·숫자는 반 글자: G심리/학2)까지 들어가고 띄어쓰기는 빼고 셉니다. 두 줄을 넘는 뒤쪽은 빠집니다. 비워 두면 회색 글자대로 씁니다(선택과목은 띄어쓰기를 뺀 앞 3글자, 나머지는 이름 그대로). <span className="text-violet-700">타임+</span> 표시 과목은 적은 줄임말 앞에도 타임 글자가 붙습니다(A매체의). 모든 반이 같은 창체인 칸(예: 목5 창체)은 모든 교사 줄에 적힙니다.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-1 mt-2">
                  {exp.names.map((x) => (
                    <label key={x.name} className="flex items-center gap-2">
                      <span className="flex-1 truncate" title={x.name}>{x.name}</span>
                      {x.sel && <span className="text-xs text-violet-700">타임+</span>}
                      {tooLong(x, state.abbr[x.name]) && <span className="text-xs font-bold text-rose-700">두 줄 넘음</span>}
                      <input value={state.abbr[x.name] ?? ""} placeholder={x.def} onChange={(e) => setAbbr(x.name, e.target.value)}
                        className="w-24 px-2 py-0.5 border border-stone-300 rounded-md text-sm placeholder:text-stone-400" />
                    </label>
                  ))}
                </div>
              </details>
            )}
            {exp && exp.noTeacher.length > 0 && (
              <details className="text-sm mt-2 text-amber-800">
                <summary className="cursor-pointer">교사가 비어 있는 수업 {exp.noTeacher.length}개 — 교사별 표·시트1·두 줄 시간표에서 빠집니다</summary>
                <ul className="ml-4 mt-1 max-h-32 overflow-y-auto">{exp.noTeacher.map((t) => <li key={t}>{t}</li>)}</ul>
              </details>
            )}
            <p className="text-xs text-stone-500 mt-2">보라색 &lsquo;○타임&rsquo; = 선택과목 이동수업 · 그 타임에 구획(예: 체육/진로)을 듣는 반은 그 시간 과목 하나만 적힘 · 빨간 칸 = 겹침</p>
            {res.edits && res.edits.length > 0 && (
              <details className="text-sm mt-2 text-stone-600">
                <summary className="cursor-pointer">손으로 바꾼 기록 {res.edits.length}건 (다시 계산하면 사라집니다)</summary>
                <ul className="ml-4 mt-1 max-h-32 overflow-y-auto">{res.edits.map((e, k) => <li key={k}>{new Date(e.at).toLocaleString("ko-KR")} — {e.text}</li>)}</ul>
              </details>
            )}
          </div>
        </div>
      )}

      {preview && picked && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="bg-white rounded-2xl shadow-xl max-w-[80vw] w-[640px] max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-stone-800">이렇게 바뀝니다</h3>
            <p className="text-sm text-stone-600 mt-1">{pickLabel(semUnits, state, picked)} → {preview.label}</p>
            <table className="w-full text-sm mt-3 border-collapse">
              <thead>
                <tr className="bg-stone-100 text-stone-600"><th className="border border-stone-200 px-2 py-1 text-left">교사</th><th className="border border-stone-200 px-2 py-1 text-left">수업</th><th className="border border-stone-200 px-2 py-1">전</th><th className="border border-stone-200 px-2 py-1">후</th></tr>
              </thead>
              <tbody>
                {[...preview.changes].sort((a, b) => a.who.localeCompare(b.who, "ko")).map((c, k) => (
                  <tr key={k}><td className="border border-stone-200 px-2 py-1">{c.who}</td><td className="border border-stone-200 px-2 py-1">{c.what}</td><td className="border border-stone-200 px-2 py-1 text-center">{c.from}</td><td className="border border-stone-200 px-2 py-1 text-center font-semibold">{c.to}</td></tr>
                ))}
              </tbody>
            </table>
            {preview.newHard.length > 0 && (
              <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                새로 생기는 반드시 지킬 것 위반 {preview.newHard.length}건
                <ul className="ml-4 list-disc">{preview.newHard.map((t, k) => <li key={k}>{t}</li>)}</ul>
              </div>
            )}
            <p className="mt-3 text-sm text-stone-700">원칙: {softText(preview) || "변화 없음"}</p>
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setPreview(null)} className="px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-sm">취소</button>
              <button onClick={() => apply(preview)} className={`px-4 py-2 rounded-xl text-white text-sm font-medium shadow ${preview.newHard.length ? "bg-rose-600 hover:bg-rose-500" : "bg-amber-600 hover:bg-amber-500"}`}>이대로 바꾸기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
