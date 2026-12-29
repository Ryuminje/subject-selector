"use client";

// ⑦ 배치 — 계산기(lib/solver.ts)를 Web Worker로 돌리고, 결과를 독립 검사기(lib/verify.ts)로 다시 세어 보여 줍니다.
// 결과는 state.result[학기]에 저장되어 작업 내역 파일에 같이 들어갑니다. 표의 수업을 누르면 손으로 옮길 후보(lib/manual.ts)가 나옵니다.

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Play, Square, Undo2, X } from "lucide-react";
import { saveWorkbook } from "@/lib/saveWorkbook";
import type { WeeklyApi } from "../hooks/useWeeklyTimetable";
import { principlesFor, fixedOf, specLabel, specOf, type Grade, type NoteChoice, type Placement, type Sem } from "../types";
import { inputSig, solve, type SolveInput, type SolveOutput, type SolveProgress } from "../lib/solver";
import { verify } from "../lib/verify";
import { apinRows, exportApin } from "../lib/excel";
import { apinTeacherWorkbook, buildExport, classRowWorkbook, fileNames, sheet1Workbook, timetableWorkbook, tooLong, twoRowWorkbook } from "../lib/export";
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
/** 한 번 시도의 계산 횟수: 1단계(위반 고치기) 최대·2단계(원칙 줄이기). 2026-12-20 실제 자료로 고름(사용자: 시간보다 원칙 줄이기 우선) */
const PHASE1 = 4_000_000;
const PHASE2 = 10_000_000;
/** 최대 몇 번 시도할지(사용자 지시 2026-12-18: 연속 5번 안 나아지면 멈추던 것을 999번까지). 중지로 언제든 멈춤 */
const MAX_TRIES = 999;
type Score = { hard: number; soft: number };
/** 반복 계산 상태: 몇 번째 시도인지, 지금까지 가장 좋은 결과(검사기로 센 수) */
type Loop = { attempt: number; best: (Score & { attempt: number }) | null; lastMs: number; stopped: boolean };

/** 반복 계산 중 진행 창: 몇 번째 시도·이번 시도 진행·지금까지 가장 좋은 결과·중지 */
function SolveDialog({ loop, prog, onStop }: { loop: Loop; prog: SolveProgress | null; onStop: () => void }) {
  const pct = prog ? Math.min(100, Math.round((prog.iter / prog.span) * 100)) : 0;
  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="배치 계산 진행">
      <div className="bg-white rounded-2xl shadow-2xl border border-stone-200 w-full max-w-md p-6">
        <h3 className="font-bold text-stone-800 text-lg mb-1">배치 계산 중 — {loop.attempt}/{MAX_TRIES}회째 시도</h3>
        <p className="text-xs text-stone-500 mb-4">
          한 번 시도는 1단계(반드시 지킬 것 위반을 0건으로, 정해진 횟수까지) → 2단계(위반을 늘리지 않으며 원칙 어긋남 줄이기 — 1단계에서 위반이 남았으면 그것부터 줄임)입니다. 출발점을 바꿔 가며 되풀이하고, {MAX_TRIES}번을 다 하거나 위반·원칙 어긋남이 0건이면 멈춥니다. 이미 위반 0건 결과가 있으면 1단계에서 위반을 못 없앤 시도는 바로 버립니다. 중간에 멈추려면 아래 중지를 누르세요.
          {loop.lastMs > 0 && <> 지난 시도 {Math.round(loop.lastMs / 1000)}초.</>}
        </p>
        <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
          <div className="h-full bg-violet-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-stone-600 mt-1 mb-4">
          이번 시도 {prog?.phase === 2 ? (prog.bestHard ? "2단계(남은 위반 먼저, 원칙도 함께 줄이기)" : "2단계(원칙 줄이기)") : "1단계(위반 고치기)"} {pct}%
          {prog && (
            <>
              {" "}· 이번 시도에서 가장 좋은 배치: 위반 {prog.bestHard}건(계산기 기준)
              {prog.phase === 2 && <> · 원칙 어긋남 {prog.bestSoft === undefined ? "세는 중" : <b className="text-amber-700">{prog.bestSoft}건</b>}(검사기 기준)</>}
            </>
          )}
        </p>
        <div className={`rounded-xl border px-4 py-3 mb-2 ${loop.best ? (loop.best.hard ? "bg-rose-50 border-rose-200" : "bg-emerald-50 border-emerald-200") : "bg-stone-50 border-stone-200"}`}>
          <p className="text-xs text-stone-500 mb-1">지금까지 가장 좋은 결과{loop.best && ` (${loop.best.attempt ? `${loop.best.attempt}회째` : "기존 결과"}, 검사기 기준)`}</p>
          {loop.best ? (
            <p className="text-stone-800">
              반드시 지킬 것 위반 <b className={loop.best.hard ? "text-rose-700 text-xl" : "text-emerald-700 text-xl"}>{loop.best.hard}</b>건 · 원칙 어긋남 <b className="text-amber-700 text-xl">{loop.best.soft}</b>건
            </p>
          ) : (
            <p className="text-sm text-stone-600">아직 끝난 시도가 없습니다.</p>
          )}
        </div>
        <p className="text-xs text-stone-500 mb-4">
          못 놓은 수업은 겹침·불가 칸 같은 &lsquo;반드시 지킬 것 위반&rsquo;으로 셉니다.
        </p>
        <button onClick={onStop} className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-stone-700 hover:bg-stone-600 text-white text-sm font-medium rounded-xl shadow">
          <Square className="w-4 h-4" />중지 — 지금까지 가장 좋은 결과 쓰기
        </button>
        <p className="text-xs text-stone-500 mt-2 text-center">지금 돌고 있는 시도는 버리고, 끝난 시도 중 가장 좋은 결과를 씁니다.</p>
      </div>
    </div>
  );
}

export function SolveStep({ api }: { api: WeeklyApi }) {
  // 분담 수업을 교사마다 나눈 목록·교사 배정으로 계산·검사(저장은 update로 원래 상태에)
  const { update, classes, workYear, sem } = api;
  const { units, st: state } = api.plan;
  const [prog, setProg] = useState<SolveProgress | null>(null);
  const [loop, setLoop] = useState<Loop | null>(null); // 돌고 있을 때만 있음 — 진행 창
  const [note, setNote] = useState(""); // 반복이 끝난 뒤 안내
  const loopRef = useRef<Loop | null>(null);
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

  const save = (out: SolveOutput, seed: number) =>
    update((s) => ({ ...s, result: { ...s.result, [sem]: { at: new Date().toISOString(), sig, seed, lastSeed: seed, slots: out.slots, times: out.times, hard: out.hard, soft: out.soft } } }));
  /** 더 낫지 않아 안 쓴 시도도 번호는 남김 — 다시 계산하면 그다음 번호부터(같은 번호는 같은 결과) */
  const markTried = (seed: number) =>
    update((s) => {
      const r = s.result[sem];
      return r && (r.lastSeed ?? r.seed) < seed ? { ...s, result: { ...s.result, [sem]: { ...r, lastSeed: seed } } } : s;
    });
  /** 한 번 시도: Worker로 계산(못 쓰면 화면에서) → done */
  const solveOnce = (input: SolveInput, done: (out: SolveOutput) => void) => {
    try {
      const w = new Worker(new URL("../lib/solver.worker.ts", import.meta.url));
      worker.current = w;
      w.onmessage = (e: MessageEvent<{ type: "progress"; p: SolveProgress } | { type: "done"; out: SolveOutput }>) => {
        if (e.data.type === "progress") setProg(e.data.p);
        else {
          w.terminate();
          worker.current = null;
          done(e.data.out);
        }
      };
      w.postMessage(input);
    } catch {
      // Worker를 못 쓰는 환경: 화면이 잠깐 멈추더라도 그냥 계산
      setTimeout(() => done(solve(input)), 30);
    }
  };
  const scoreText = (b: Score & { attempt: number }) => `${b.attempt ? `${b.attempt}회째` : "기존 결과"}: 반드시 지킬 것 위반 ${b.hard}건 · 원칙 어긋남 ${b.soft}건`;
  const finish = (msg: string) => {
    loopRef.current = null;
    setLoop(null);
    setProg(null);
    setNote(msg);
  };
  // 2단계 계산(위반 고치기 → 원칙 줄이기)을 출발점을 바꿔 가며 되풀이. 위반 0 결과가 이미 있으면 1단계에서 위반을 못 없앤 시도는 바로 버림(quitIfHard). 끝날 때마다 검사기로 세어 더 나으면(위반 적은 것 → 원칙 어긋남 적은 것) 바로 저장하므로
  // 중지하면 끝난 시도 중 가장 좋은 결과가 남음. 위반·어긋남 0이거나 MAX_TRIES번을 다 하면 멈춤.
  // 기존 결과(입력이 그대로일 때만)가 처음 기준 — 그보다 나은 시도가 없으면 기존 결과·손으로 바꾼 기록이 그대로 남음
  const run = () => {
    const keep = res && checked && res.sig === sig ? { hard: checked.hard.length, soft: Object.values(checked.soft).reduce((a, x) => a + x.length, 0), attempt: 0 } : null;
    if (res?.edits?.length && !window.confirm(`${keep ? "더 나은 결과가 나오면 " : ""}손으로 바꾼 ${res.edits.length}건이 사라집니다. 다시 계산할까요?`)) return;
    setPicked(null);
    setNote("");
    const base = { units: semUnits, st: state, classes, phase1: PHASE1, iterations: PHASE2 };
    const start = Math.max(res?.seed ?? 0, res?.lastSeed ?? 0); // 다시 누르면 이미 끝낸 번호 다음부터(중지로 버린 시도는 다시 함)
    const L: Loop = { attempt: 0, best: keep, lastMs: 0, stopped: false };
    loopRef.current = L;
    const next = () => {
      L.attempt++;
      setLoop({ ...L });
      setProg({ phase: 1, iter: 0, span: PHASE1, total: 0, best: 0, bestHard: 0 });
      const seed = start + L.attempt;
      solveOnce({ ...base, seed, quitIfHard: L.best?.hard === 0 }, (out) => {
        if (L.stopped) return;
        const v = verify(base.units, base.st, base.classes, out.slots, out.times);
        const sc = { hard: v.hard.length, soft: Object.values(v.soft).reduce((a, x) => a + x.length, 0) };
        L.lastMs = out.ms;
        if (!L.best || sc.hard < L.best.hard || (sc.hard === L.best.hard && sc.soft < L.best.soft)) {
          L.best = { ...sc, attempt: L.attempt };
          setUndo((u) => u.filter((x) => x.sem !== sem));
          save(out, seed);
        } else markTried(seed);
        const kept = !L.best.attempt;
        if (!L.best.hard && !L.best.soft) finish(kept ? `기존 결과가 이미 위반·원칙 어긋남 0건이라 그대로 둡니다.` : `${L.attempt}번 시도 — 위반·원칙 어긋남이 모두 0건이라 멈췄습니다.`);
        else if (L.attempt >= MAX_TRIES) finish(kept ? `${L.attempt}번 시도했지만 더 나은 결과가 없어 그대로 둡니다(${scoreText(L.best)}).` : `${L.attempt}번 시도를 모두 마쳤습니다. 가장 좋은 결과(${scoreText(L.best)})를 썼습니다.`);
        else next();
      });
    };
    next();
  };
  const stop = () => {
    const L = loopRef.current;
    worker.current?.terminate();
    worker.current = null;
    if (!L) return;
    L.stopped = true;
    finish(
      L.best && !L.best.attempt
        ? `중지 — 끝난 시도 ${L.attempt - 1}번 중 더 나은 것이 없어 그대로 둡니다(${scoreText(L.best)}).`
        : L.best
        ? `중지 — 끝난 시도 ${L.attempt - 1}번 중 가장 좋은 결과(${scoreText(L.best)})를 썼습니다. 돌던 ${L.attempt}회째 시도는 버렸습니다.`
        : `중지 — 끝난 시도가 없어 ${res ? "이전 결과를 그대로 둡니다" : "결과가 없습니다"}.`,
    );
  };

  const exp = useMemo(() => (res ? buildExport(semUnits, state, res, classes) : null), [res, semUnits, state, classes]);
  const download = (kind: "timetable" | "sheet1" | "twoRow" | "classRow" | "apin" | "apinHours") => {
    if (!exp || !checked || !res) return;
    const warn = [
      checked.hard.length ? `반드시 지킬 것 위반이 ${checked.hard.length}건 남아 있습니다.` : "",
      res.sig !== sig ? "결과를 계산한 뒤 입력이 바뀌었습니다." : "",
      (kind === "sheet1" || kind === "twoRow" || kind === "apin") && exp.noTeacher.length ?`교사가 비어 있는 수업 ${exp.noTeacher.length}개는 이 파일에서 빠집니다.` : "",
      (kind === "twoRow" || kind === "apin") && exp.noteConflicts.some((c) => !c.chosen)
        ? `직책과 교사 묶음 비고가 함께 있는 교사 ${exp.noteConflicts.filter((c) => !c.chosen).map((c) => c.teacher).join("·")} — 고르지 않아 비고에 둘 다 적습니다.`
        : "",
    ].filter(Boolean);
    if (warn.length && !window.confirm([...warn, "그래도 내려받을까요?"].join("\n"))) return;
    const names = fileNames(workYear, sem);
    if (kind === "timetable") saveWorkbook(timetableWorkbook(exp, state.frame), names.timetable);
    else if (kind === "classRow") saveWorkbook(classRowWorkbook(exp, state.frame, `${workYear}학년도 ${sem}학기 전체 학반 시간표`, `${workYear} 학년도 ${sem}학기`, schoolName), names.classRow);
    // 압핀 시수표: 나눠 맡은 수업의 시간 번호를 이 배치의 칸에 맞춤(압핀에 압핀용 전체교사시간표와 함께 넣는 용도)
    else if (kind === "apinHours") exportApin(apinRows(api.units, api.state.assign, sem, classes, undefined, res), `${workYear}학년도 ${sem}학기 압핀 시수표(배치 순서).xlsx`);
    else if (kind === "apin") saveWorkbook(apinTeacherWorkbook(exp, state.frame, `${workYear} 학년도`, schoolName), names.apin);
    else if (kind === "twoRow") saveWorkbook(twoRowWorkbook(exp, state.frame, `${workYear}학년도 ${sem}학기 전체 교사 시간표`, `${workYear} 학년도 ${sem}학기`, schoolName), names.twoRow);
    else saveWorkbook(sheet1Workbook(exp, state.frame, `${workYear}학년도 ${sem}학기 시간표 — 시간표 작성 탭에서 만듦`), names.sheet1);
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
    [...principlesFor(state.principles), { key: "sameTime" as const, label: "교과 중복 금지" }].filter((p) => c.soft[p.key]).map((p) => `${p.label} ${c.soft[p.key]! > 0 ? "+" : ""}${c.soft[p.key]}`).join(" · ");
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
          <button onClick={run} disabled={!semUnits.length || !!loop} className="flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-sm font-medium rounded-xl shadow">
            <Play className="w-4 h-4" />{res ? "다시 계산(다른 출발점)" : "배치 계산"}
          </button>
          <span className="text-sm text-stone-500 ml-2">{sem}학기 수업 {semUnits.length}개 · 위반을 0건으로 만든 뒤 원칙 어긋남을 줄이는 계산을 출발점을 바꿔 최대 {MAX_TRIES}번 되풀이합니다(한 번에 몇 분 걸릴 수 있음, 중지하면 그때까지 가장 좋은 결과)</span>
        </div>
        {note && !loop && <p className="mt-3 text-sm border rounded-lg px-3 py-1.5 bg-violet-50 border-violet-200 text-violet-900">{note}</p>}
        {loop && <SolveDialog loop={loop} prog={prog} onStop={stop} />}
        {res && res.sig !== sig && !loop && (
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
              {[...principlesFor(state.principles).filter((p) => state.principles[p.key]?.on && !state.principles[p.key].must), ...((state.sameTime ?? []).some((g) => !g.must) ? [{ key: "sameTime" as const, label: "교과 같은 시간 중복 금지(되도록)" }] : [])].map((p) => (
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
            <table className="flex-1 min-w-0 w-full text-sm border-collapse table-fixed">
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
              <DownloadPreview run={() => download("timetable")}>
                <button onClick={() => download("timetable")} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-xl shadow">
                  <Download className="w-4 h-4" />시간표 엑셀(반·교사·교실)
                </button>
              </DownloadPreview>
              <DownloadPreview run={() => download("sheet1")}>
                <button onClick={() => download("sheet1")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                  <Download className="w-4 h-4" />교체 도우미용 시트1
                </button>
              </DownloadPreview>
              <DownloadPreview run={() => download("twoRow")}>
                <button onClick={() => download("twoRow")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                  <Download className="w-4 h-4" />전체 교사 시간표(두 줄)
                </button>
              </DownloadPreview>
              <DownloadPreview run={() => download("classRow")}>
                <button onClick={() => download("classRow")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                  <Download className="w-4 h-4" />전체 학반 시간표
                </button>
              </DownloadPreview>
              <span className="text-xs text-stone-500">시트1은 내려받기만 합니다. 교체 도우미 관리자 화면의 &lsquo;시간표 업로드&rsquo;로 직접 올리세요.</span>
            </div>
            {/* 압핀에 불러올 두 파일은 따로 한 줄(사용자 요청 2026-12-29): 시수표 먼저, 시간표 다음 */}
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="text-xs font-semibold text-stone-500">압핀</span>
              <DownloadPreview run={() => download("apinHours")} desc="여기서 짠 시간표(압핀용 전체교사시간표)를 압핀에 불러올 때 함께 넣는 시수표입니다. 나눠 맡은 시간 번호(A1·A2…)를 이 배치에 놓인 칸에 맞췄습니다">
                <button onClick={() => download("apinHours")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                  <Download className="w-4 h-4" />압핀 시수표(배치 순서)
                </button>
              </DownloadPreview>
              <DownloadPreview run={() => download("apin")} desc="압핀 양식 모양(교사마다 과목·반·빈 줄)의 전체 교사 시간표입니다. 과목은 압핀처럼 줄여 적습니다">
                <button onClick={() => download("apin")} className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-sm font-medium rounded-xl border border-stone-300 shadow-sm">
                  <Download className="w-4 h-4" />압핀용 전체교사시간표
                </button>
              </DownloadPreview>
              <span className="text-xs text-stone-500">압핀용 전체교사시간표는 과목을 압핀처럼 줄여 적고(줄임말 안 씀), 인쇄 배율은 인쇄할 때 맞추세요. 여기서 짠 시간표를 압핀에 불러올 때는 시수표도 여기 &lsquo;압핀 시수표(배치 순서)&rsquo;로 받으세요 — ③의 시수표는 압핀에서 시간표를 짤 때 쓰는 것이라 나눠 맡은 시간 번호가 이 배치와 어긋날 수 있습니다.</span>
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
            {exp && exp.noteConflicts.length > 0 && (
              <div className="text-sm mt-2 p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900">
                <p className="font-semibold">두 줄 시간표 비고 — 직책과 교사 묶음 비고가 함께 있는 교사 {exp.noteConflicts.length}명{exp.noteConflicts.some((c) => !c.chosen) && <span className="font-normal"> (고르지 않으면 둘 다 적습니다)</span>}</p>
                <ul className="mt-1.5 space-y-1">
                  {exp.noteConflicts.map((c) => {
                    const cur = state.noteChoice?.[c.teacher];
                    const opts: [NoteChoice, string][] = [["role", `직책 "${c.role}"`], ["group", `묶음 "${c.group}"`], ["both", `둘 다 "${c.role}·${c.group}"`]];
                    return (
                      <li key={c.teacher} className="flex flex-wrap items-center gap-1.5">
                        <span className="w-20 font-medium">{c.teacher}</span>
                        {opts.map(([k, label]) => (
                          <button key={k} type="button" onClick={() => update((s) => ({ ...s, noteChoice: { ...s.noteChoice, [c.teacher]: k } }))}
                            className={`px-2 py-0.5 rounded-lg border text-xs ${cur === k ? "bg-amber-600 border-amber-600 text-white" : "bg-white border-amber-300 hover:bg-amber-100"}`}>{label}</button>
                        ))}
                      </li>
                    );
                  })}
                </ul>
              </div>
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
