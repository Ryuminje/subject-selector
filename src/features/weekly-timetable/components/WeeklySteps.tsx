"use client";

// 요일·교시 배치 탭의 단계 화면 ①~⑥. 상태는 전부 useWeeklyTimetable(api) 하나에서 옵니다.

import { DownloadPreview } from "@/components/ui/DownloadPreview";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, Upload, X } from "lucide-react";
import type { WeeklyApi } from "../hooks/useWeeklyTimetable";
import { PRINCIPLES, frameSlots, levelOf, limitOf, slotName, specLabel, specOf, type CustomTime, type LimitGroup, type SameTimeLimit, sameTimeKey, type FixedSpec, type Grade, type Sem, type SemSettings, type TeacherLimit, type Unit, type WeeklyFrame, type WeeklyYearState } from "../types";
import { crossGroups, crossKey, defaultFirstHalf, hourLabel, makeExtras, parseCustomTime, sortForAssign, subjectKey, unitShares } from "../lib/units";
import { apinRows, exportApin, exportHoursTemplate, importApin, type MainHours, importHoursTable, importWorkbook, gapKind, type GapReport } from "../lib/excel";

const card = "bg-white/90 border border-stone-200 rounded-2xl shadow-sm p-5";
const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${on ? "bg-amber-500 text-white border-amber-500" : "bg-white text-stone-600 border-stone-300 hover:bg-stone-50"}`;
const numBox = "w-16 px-2 py-1 border border-stone-300 rounded-lg text-center bg-white";

/** 학년 고르기(수업 목록·교사 배정이 같이 씀). 학기는 탭 맨 위에서 고름 */
function GradePicker({ grade, onGrade, all }: { grade: Grade | 0; onGrade: (g: Grade | 0) => void; all?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {all && <button className={chip(grade === 0)} onClick={() => onGrade(0)}>전체 학년</button>}
      {([1, 2, 3] as Grade[]).map((g) => (
        <button key={g} className={chip(grade === g)} onClick={() => onGrade(g)}>{g}학년</button>
      ))}
    </div>
  );
}

/** ①④⑥: 학기마다 따로 저장하는 설정 — 다른 학기 것을 통째로 가져오기 */
function CopyOtherSem({ api, keys, what }: { api: WeeklyApi; keys: (keyof SemSettings)[]; what: string }) {
  const { sem, otherSem, copyFromOther } = api;
  return (
    <p className="text-xs text-violet-800 bg-violet-50 border border-violet-200 rounded-lg px-3 py-1.5 mb-3 flex flex-wrap items-center gap-2">
      <span>{sem}학기 {what}입니다(학기마다 따로 저장).</span>
      <button
        className="px-2 py-0.5 rounded-md border border-violet-300 bg-white hover:bg-violet-100 font-medium"
        onClick={() => window.confirm(`${otherSem}학기 ${what}을(를) ${sem}학기로 가져올까요? 지금 ${sem}학기 ${what}은(는) 바뀝니다.`) && copyFromOther(keys)}
      >
        {otherSem}학기 설정 가져오기
      </button>
    </p>
  );
}

type CellLook = { text: string; cls: string; title?: string };

/** 요일 × 교시 격자. look 이 있으면 그 칸 글·색을 쓰고, pop 이 있으면 칸을 눌렀을 때 그 아래에 선택 창을 띄웁니다 */
function SlotGrid({ frame, marked, dim, dimText, onToggle, markClass, look, pop }: {
  frame: WeeklyFrame;
  marked?: Set<string>;
  dim?: Set<string>;
  dimText?: (s: string) => string;
  onToggle?: (s: string) => void;
  markClass?: string;
  look?: (s: string) => CellLook | undefined;
  pop?: (s: string, close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const openRef = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!openRef.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", esc); };
  }, [open]);
  const max = Math.max(0, ...frame.days.map((d) => frame.periods[d] ?? 0));
  return (
    <table className="border-collapse text-sm">
      <thead>
        <tr>
          <th className="w-12" />
          {frame.days.map((d) => (
            <th key={d} className="w-16 py-1 text-stone-600 font-semibold">{d}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: max }, (_, i) => i + 1).map((p) => (
          <React.Fragment key={p}>
            <tr>
              <td className="text-right pr-2 text-stone-500">{p}교시</td>
              {frame.days.map((d) => {
                const s = slotName(d, p);
                if (p > (frame.periods[d] ?? 0)) return <td key={d} className="border border-stone-100 bg-stone-100/60" />;
                const lk = look?.(s);
                const on = !lk && marked?.has(s);
                const off = dim?.has(s);
                const cls = lk ? lk.cls : on ? markClass : off ? "bg-stone-200 text-stone-400 cursor-not-allowed" : "bg-white hover:bg-amber-50 text-stone-300";
                return (
                  <td key={d} ref={open === s ? openRef : undefined} className={`border border-stone-200 p-0 ${pop ? "relative" : ""}`}>
                    <button
                      disabled={off}
                      onClick={() => (pop ? setOpen(open === s ? null : s) : onToggle?.(s))}
                      title={lk?.title}
                      className={`w-16 h-9 px-1 text-xs truncate transition-colors ${cls} ${open === s ? "outline-2 outline-amber-500" : ""}`}
                    >
                      {lk ? lk.text : on ? "●" : off ? (dimText?.(s) ?? "고정") : s}
                    </button>
                    {pop && open === s && (
                      <div className="absolute z-30 left-0 top-full mt-1 w-60 bg-white border border-stone-200 rounded-xl shadow-lg p-2 text-left">
                        {pop(s, () => setOpen(null))}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
            {p === frame.lunchAfter && (
              <tr>
                <td />
                <td colSpan={frame.days.length} className="text-center text-[11px] text-stone-400 py-0.5">― 점심 ―</td>
              </tr>
            )}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  );
}

/** 칸 종류별 색: [따로 정함(진하게), 기본 따름(옅게)] */
const KIND_LOOK: Record<FixedSpec["kind"], [string, string]> = {
  창체: ["bg-sky-500 text-white", "bg-sky-100 text-sky-800"],
  공강: ["bg-violet-500 text-white", "bg-violet-100 text-violet-800"],
  과목: ["bg-amber-500 text-white", "bg-amber-100 text-amber-800"],
  비움: ["bg-stone-500 text-white", "bg-stone-200 text-stone-700"],
};
const EMPTY_SPEC: FixedSpec = { kind: "비움" };
const cellText = (sp: FixedSpec) => (sp.kind === "비움" ? "고정" : specLabel(sp));
const specLook = (sp: FixedSpec, strong = true): CellLook => ({
  text: cellText(sp),
  cls: KIND_LOOK[sp.kind][strong ? 0 : 1],
  title: sp.kind === "비움" ? "고정 칸(비움) — ② '고정 칸 OK' 과목만 들어감" : sp.kind === "과목" ? `과목 지정: ${sp.subject ?? ""}` : specLabel(sp),
});

function SpecLegend({ perClass }: { perClass?: boolean }) {
  const dot = (k: FixedSpec["kind"], t: string) => <span key={k} className={`px-1.5 py-0.5 rounded ${KIND_LOOK[k][0]}`}>{t}</span>;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
      {dot("창체", "창체")}{dot("공강", "공강")}{dot("과목", "과목 지정")}{dot("비움", "고정(비움)")}
      <span>칸을 누르면 고릅니다.</span>
      {perClass && <span>옅은 색 = 기본 따름, 파란 테두리 = 이 반만 수업 칸.</span>}
    </p>
  );
}

/** 칸 선택 창에서 고른 것: 고정 칸 내용, 수업 칸(고정 아님), 기본 따름(반별 화면) */
type SlotPick = FixedSpec | "수업" | "기본";

function SpecPicker({ slot, cur, base, subjects, onPick, close }: { slot: string; cur: SlotPick | null; base?: string; subjects: string[]; onPick: (p: SlotPick) => void; close: () => void }) {
  // cur null = 학년 전체를 고쳤는데 반마다 달라 지금 값이 하나가 아님
  const kind = cur === null ? "" : typeof cur === "string" ? cur : cur.kind;
  const sp = cur === null || typeof cur === "string" ? undefined : cur;
  const pick = (p: SlotPick, stay = false) => { onPick(p); if (!stay) close(); };
  const opt = (k: string, label: string, hint: string, p: SlotPick, stay = false) => (
    <button
      key={k} onClick={() => pick(p, stay)}
      className={`w-full text-left px-2 py-1.5 rounded-lg text-sm ${kind === k ? "bg-amber-100 text-amber-900 font-semibold" : "hover:bg-stone-100 text-stone-700"}`}
    >
      {label} <span className="text-xs font-normal text-stone-400">{hint}</span>
    </button>
  );
  const box = "w-full my-1 px-2 py-1 border border-stone-300 rounded-lg text-sm bg-white";
  return (
    <div>
      <p className="px-2 pb-1 text-xs font-semibold text-stone-500">{slot}</p>
      {opt("수업", "수업 칸", "고정 아님", "수업")}
      {base !== undefined && opt("기본", "기본 따름", base, "기본")}
      {opt("창체", "창체", "교사 없음", { kind: "창체", label: sp?.kind === "창체" ? sp.label : "창체" }, true)}
      {sp?.kind === "창체" && (
        <input autoFocus className={box} value={sp.label ?? ""} placeholder="이름(자율·동아리 등)" onChange={(e) => onPick({ kind: "창체", label: e.target.value })} onKeyDown={(e) => e.key === "Enter" && close()} />
      )}
      {opt("공강", "공강", "반마다 교사 1명", { kind: "공강" })}
      {opt("과목", "과목 지정", "그 반의 그 과목 1시간", { kind: "과목", subject: sp?.kind === "과목" ? sp.subject : subjects[0] ?? "" }, true)}
      {sp?.kind === "과목" && (
        <select className={box} value={sp.subject ?? ""} onChange={(e) => onPick({ kind: "과목", subject: e.target.value })}>
          {!subjects.includes(sp.subject ?? "") && <option value={sp.subject ?? ""}>{sp.subject || "과목 고르기"}</option>}
          {subjects.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      )}
      {opt("비움", "비움", "② '고정 칸 OK' 과목만", { kind: "비움" })}
    </div>
  );
}

/** 과목 지정에 고를 수 있는 과목: 반 수업(타임 안 구획·선택·공강 제외) */
const pinnable = (units: Unit[], grade?: Grade, cls?: number) =>
  [...new Set(units.filter((u) => u.cls && !u.band && u.kind !== "공강" && (!grade || (u.grade === grade && u.cls === cls))).map((u) => u.subject))].sort((a, b) => a.localeCompare(b, "ko"));

// ① 주간 틀 ──────────────────────────────────────────
export function FrameStep({ api }: { api: WeeklyApi }) {
  const { state, update, classes, autoClasses, units } = api;
  const f = state.frame;
  const fixed = new Set(f.fixed);
  const teach = frameSlots(f).filter((s) => !fixed.has(s)).length;
  const setFrame = (fn: (f: WeeklyFrame) => WeeklyFrame) => update((s) => ({ ...s, frame: fn(s.frame) }));
  // 수업 칸 → 고정 풀고 내용 지움 / 그 밖 → 고정 칸으로 두고 내용 저장(비움은 따로 안 적음)
  const pickFrame = (s: string, p: SlotPick) =>
    update((st) => {
      const want = p !== "수업" && p !== "기본";
      const has = st.frame.fixed.includes(s);
      const fx = want === has ? st.frame.fixed : want ? [...st.frame.fixed, s] : st.frame.fixed.filter((x) => x !== s);
      const m = { ...st.fixedSpec };
      if (typeof p !== "string" && p.kind !== "비움") m[s] = p;
      else delete m[s];
      return { ...st, frame: { ...st.frame, fixed: fx }, fixedSpec: m };
    });
  return (
    <div className="grid lg:grid-cols-[auto_1fr] gap-5">
      <div className={card}>
        <h3 className="font-bold text-stone-800 mb-1">요일별 교시 수와 기본 고정 칸</h3>
        <CopyOtherSem api={api} keys={["frame", "classFixed", "fixedSpec", "classFixedSpec", "fixedSubjects"]} what="주간 틀·고정 칸" />
        <p className="text-sm text-stone-500 mb-4">칸을 눌러 무엇이 들어가는지 고르세요(수업 칸·창체·공강·과목 지정·비움). 공강은 반마다 &lsquo;공강&rsquo; 수업이 생겨 ③ 교사 배정에서 교사를 정하고(교사 시수에 들어감), 과목 지정은 그 반의 그 과목 1시간을 그 칸에 고정합니다. 반마다 다르면 오른쪽 &lsquo;반별 고정 칸&rsquo;에서 고칩니다.</p>
        <div className="flex flex-wrap gap-3 mb-4">
          {f.days.map((d) => (
            <label key={d} className="flex items-center gap-1.5 text-sm text-stone-700">
              {d}
              <input
                type="number" min={1} max={10} className={numBox} value={f.periods[d] ?? 0}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                  setFrame((fr) => ({ ...fr, periods: { ...fr.periods, [d]: n }, fixed: fr.fixed.filter((s) => !(s.startsWith(d) && Number(s.slice(d.length)) > n)) }));
                }}
              />
            </label>
          ))}
          <label className="flex items-center gap-1.5 text-sm text-stone-700">
            점심 앞 교시
            <input type="number" min={1} max={9} className={numBox} value={f.lunchAfter} onChange={(e) => setFrame((fr) => ({ ...fr, lunchAfter: Number(e.target.value) || 4 }))} />
          </label>
        </div>
        <SlotGrid
          frame={f}
          look={(s) => (fixed.has(s) ? specLook(state.fixedSpec[s] ?? EMPTY_SPEC) : undefined)}
          pop={(s, close) => (
            <SpecPicker slot={s} cur={fixed.has(s) ? state.fixedSpec[s] ?? EMPTY_SPEC : "수업"} subjects={pinnable(units)} onPick={(p) => pickFrame(s, p)} close={close} />
          )}
        />
        <SpecLegend />
        <p className="mt-3 text-sm text-stone-700">수업 칸 <b className="text-amber-700">{teach}개</b> (고정 {f.fixed.length}칸 제외)</p>
      </div>
      <div className="space-y-5">
      <ClassFixedCard api={api} />
      <div className={card}>
        <h3 className="font-bold text-stone-800 mb-1">학년별 반 수</h3>
        <p className="text-sm text-stone-500 mb-4">비워 두면 기초자료 학생 명단에서 세거나(2·3학년), 없으면 8반으로 봅니다.</p>
        <div className="flex flex-wrap gap-4">
          {([1, 2, 3] as Grade[]).map((g) => (
            <label key={g} className="flex items-center gap-2 text-sm text-stone-700">
              {g}학년
              <input
                type="number" min={1} max={30} className={numBox} placeholder={String(autoClasses[g] ?? 8)} value={state.classes[g] ?? ""}
                onChange={(e) => update((s) => ({ ...s, classes: { ...s.classes, [g]: e.target.value ? Number(e.target.value) : undefined } }))}
              />
              <span className="text-stone-400">→ {classes[g]}반</span>
            </label>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}

/** 반별 고정 칸: 고른 반만(또는 학년 전체 반을 한꺼번에) 기본 고정 칸과 다르게. cls 0 = 학년 전체 */
function ClassFixedCard({ api }: { api: WeeklyApi }) {
  const { state, update, classes, units } = api;
  const [grade, setGrade] = useState<Grade>(1);
  const [cls, setCls] = useState(1);
  const all = cls === 0;
  const keyOf = (c: number) => `${grade}-${c}`;
  const clsList = Array.from({ length: classes[grade] }, (_, i) => i + 1);
  const targets = all ? clsList : [cls]; // 고치는 반들
  const key = all ? `${grade}학년 전체` : keyOf(cls);
  const isChanged = (k: string) => !!state.classFixed[k] || Object.keys(state.classFixedSpec[k] ?? {}).length > 0;
  const changed = [...new Set([...Object.keys(state.classFixed), ...Object.keys(state.classFixedSpec)])].filter(isChanged).sort();
  const defFixed = new Set(state.frame.fixed);
  // 기본 따름 → 고정 여부·내용 모두 기본대로 / 수업 칸 → 이 반만 고정 풀기 / 그 밖 → 이 반만 그 내용으로.
  // 고정 칸 목록이 기본과 같아지면 반별 목록은 지웁니다(“따로 정함” 표시가 남지 않게).
  const pickOne = (st: WeeklyYearState, k: string, s: string, p: SlotPick): WeeklyYearState => {
    const def = st.frame.fixed;
    const base = st.classFixed[k] ?? def;
    const want = p === "기본" ? def.includes(s) : p !== "수업";
    const list = want === base.includes(s) ? base : want ? [...base, s] : base.filter((x) => x !== s);
    const cf = { ...st.classFixed };
    if (list.length === def.length && list.every((x) => def.includes(x))) delete cf[k];
    else cf[k] = list;
    const sp = { ...(st.classFixedSpec[k] ?? {}) };
    if (typeof p === "string") delete sp[s];
    else sp[s] = p;
    const cfs = { ...st.classFixedSpec };
    if (Object.keys(sp).length) cfs[k] = sp;
    else delete cfs[k];
    return { ...st, classFixed: cf, classFixedSpec: cfs };
  };
  const pick = (s: string, p: SlotPick) => update((st) => targets.reduce((acc, c) => pickOne(acc, keyOf(c), s, p), st));
  const curOf = (c: number) => new Set(state.classFixed[keyOf(c)] ?? state.frame.fixed);
  const pickOf = (c: number, s: string): SlotPick => {
    const cur = curOf(c);
    return state.classFixedSpec[keyOf(c)]?.[s] ?? (cur.has(s) === defFixed.has(s) ? "기본" : cur.has(s) ? specOf(state, grade, c, s) : "수업");
  };
  const lookOf = (c: number, s: string): CellLook | undefined =>
    curOf(c).has(s)
      ? specLook(specOf(state, grade, c, s), !!state.classFixedSpec[keyOf(c)]?.[s] || !defFixed.has(s))
      : defFixed.has(s)
        ? { text: "수업", cls: "bg-white text-stone-600 ring-2 ring-inset ring-sky-400", title: "기본은 고정 칸인데 이 반만 수업 칸" }
        : undefined;
  // 학년 전체: 모든 반이 같으면 그 값, 다르면 "반마다 다름"
  const same = (s: string) => new Set(targets.map((c) => JSON.stringify(pickOf(c, s)))).size === 1;
  const curPick = (s: string): SlotPick | null => (same(s) ? pickOf(targets[0], s) : null);
  const look = (s: string): CellLook | undefined =>
    same(s) ? lookOf(targets[0], s) : { text: "반마다 다름", cls: "bg-stone-100 text-stone-500 italic", title: "이 학년 반들의 내용이 서로 다름 — 고르면 모든 반이 같아짐" };
  const baseText = (s: string) => (defFixed.has(s) ? cellText(state.fixedSpec[s] ?? EMPTY_SPEC) : "수업 칸");
  const subjects = [...new Set(targets.flatMap((c) => pinnable(units, grade, c)))].sort((a, b) => a.localeCompare(b, "ko"));
  const reset = (ks: string[]) =>
    update((st) => {
      const m = { ...st.classFixed };
      const sp = { ...st.classFixedSpec };
      for (const k of ks) {
        delete m[k];
        delete sp[k];
      }
      return { ...st, classFixed: m, classFixedSpec: sp };
    });
  const own = all ? undefined : state.classFixed[key];
  const nChanged = targets.filter((c) => isChanged(keyOf(c))).length;
  return (
    <div className={card}>
      <h3 className="font-bold text-stone-800 mb-1">반별 고정 칸</h3>
      <p className="text-sm text-stone-500 mb-3">반을 고르고 칸을 눌러 그 반만 다르게 정합니다(&lsquo;기본 따름&rsquo;을 고르면 되돌아감). &lsquo;학년 전체&rsquo;를 고르면 그 학년 모든 반이 한꺼번에 바뀝니다. 선택과목 타임은 학년 전체가 함께 움직이므로 그 학년 어느 반이라도 고정 칸인 칸에는 놓지 않습니다.</p>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {([1, 2, 3] as Grade[]).map((g) => <button key={g} className={chip(grade === g)} onClick={() => { setGrade(g); setCls(1); }}>{g}학년</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <button className={chip(all)} onClick={() => setCls(0)}>학년 전체</button>
        {clsList.map((c) => (
          <button key={c} className={`${chip(cls === c)} ${isChanged(keyOf(c)) ? "ring-2 ring-sky-300" : ""}`} onClick={() => setCls(c)}>{grade}-{c}</button>
        ))}
      </div>
      <SlotGrid
        frame={state.frame} look={look}
        pop={(s, close) => <SpecPicker slot={`${all ? key : `${key}반`} ${s}`} cur={curPick(s)} base={baseText(s)} subjects={subjects} onPick={(p) => pick(s, p)} close={close} />}
      />
      <SpecLegend perClass />
      <div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
        {all ? (
          <span className="text-stone-700">{key}: {nChanged ? <b className="text-sky-700">따로 정한 반 {nChanged}개</b> : "모든 반이 기본과 같음"}</span>
        ) : (
          <span className="text-stone-700">{key}반: {isChanged(key) ? <b className="text-sky-700">따로 정함{own ? `(${own.length}칸)` : "(내용만)"}</b> : "기본과 같음"}</span>
        )}
        {nChanged > 0 && (
          <button className="px-2 py-1 rounded-lg border border-stone-300 hover:bg-stone-50" onClick={() => reset(targets.map(keyOf))}>{all ? "학년 전체 기본으로 되돌리기" : "기본으로 되돌리기"}</button>
        )}
      </div>
      {changed.length > 0 && (
        <p className="mt-2 text-xs text-stone-500">따로 정한 반: {changed.map((k) => <button key={k} className="mr-2 text-sky-700 hover:underline" onClick={() => { const [g, c] = k.split("-").map(Number); setGrade(g as Grade); setCls(c); }}>{k}</button>)}</p>
      )}
    </div>
  );
}

// ② 수업 목록 ──────────────────────────────────────────
export function UnitsStep({ api }: { api: WeeklyApi }) {
  const { units, state, update, classes, designatedSubjects, sem } = api;
  const [grade, setGrade] = useState<Grade | 0>(1);
  const shown = units.filter((u) => !grade || u.grade === grade);
  const rows = useMemo(() => {
    const m = new Map<string, { u: Unit; n: number; total: number }>();
    for (const u of shown) {
      const k = subjectKey(u.grade, u.sem, u.subject) + "|" + u.kind;
      const r = m.get(k) ?? { u, n: 0, total: 0 };
      r.n++;
      r.total += u.hours;
      m.set(k, r);
    }
    return [...m.values()];
  }, [shown]);
  const des = grade === 1 ? designatedSubjects.pre1 : grade === 2 ? designatedSubjects.grade1 : grade === 3 ? designatedSubjects.grade2 : [];
  const groups = grade ? crossGroups(des) : [];
  const toggleFixedOk = (subj: string) => update((s) => ({ ...s, fixedSubjects: s.fixedSubjects.includes(subj) ? s.fixedSubjects.filter((x) => x !== subj) : [...s.fixedSubjects, subj] }));
  // 구획 과목: 반마다 들어가는 타임 요약(예: "1~4반 E, 5~8반 F" 대신 "E 4반·F 4반")
  // 구획 과목이 반마다 어느 타임에 들어가는지 + 같은 구획으로 묶인 과목(예: "E타임: 3-1·3-2 / F타임: 3-3·3-4 · 같은 구획: 진로 1시간")
  const bandSummary = (u: Unit) => {
    const same = shown.filter((x) => x.grade === u.grade && x.sem === u.sem && x.band);
    const by = new Map<string, string[]>();
    for (const x of same) if (x.subject === u.subject) by.set(x.band!, [...(by.get(x.band!) ?? []), x.target]);
    const where = [...by].sort().map(([t, cs]) => `${t}타임: ${cs.join("·")}`).join(" / ");
    const mates = [...new Map(same.filter((x) => x.cls === u.cls && x.band === u.band && x.subject !== u.subject).map((x) => [x.subject, x.hours])).entries()];
    return where + (mates.length ? ` · 같은 구획: ${mates.map(([s, h]) => `${s} ${h}시간`).join(", ")}` : "");
  };
  const toggleExclude = (k: string) => update((s) => ({ ...s, excluded: s.excluded.includes(k) ? s.excluded.filter((x) => x !== k) : [...s.excluded, k] }));
  const removeExtra = (g: Grade, subj: string) => update((s) => ({ ...s, extraSubjects: s.extraSubjects.filter((x) => !(x.grade === g && x.subject.trim() === subj)) }));

  return (
    <div className="space-y-5">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <GradePicker grade={grade} onGrade={setGrade} all />
          <span className="text-sm text-stone-600">{sem}학기 수업 <b>{shown.length}</b>개 · 주당 합계 <b>{shown.reduce((a, u) => a + u.hours, 0)}</b>시간</span>
        </div>
        <p className="text-sm text-stone-500 mb-3">
          편성표(지정 과목·교차이수), 타임 배정(구획), 선택과목 변경 탭의 타임별 시간표(선택 — 칸 하나가 분반 하나)에서 자동으로 만듭니다. 여기서 직접 고치지 않고 그 탭에서 고칩니다. 어디에도 없는 반별 수업은 아래 &lsquo;수업 직접 추가&rsquo;에서 넣습니다.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-stone-100 text-stone-700">
                {["학년", "학기", "구분", "과목", "교과(군)", "반·칸 수", "시수", "합계", "고정 칸", "안내", ""].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-semibold border-b border-stone-200">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ u, n, total }) => (
                <tr key={u.key} className="border-b border-stone-100 hover:bg-amber-50/40">
                  <td className="px-3 py-1.5">{u.grade}</td>
                  <td className="px-3 py-1.5">{u.sem}</td>
                  <td className="px-3 py-1.5"><span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 text-xs">{u.kind}</span></td>
                  <td className="px-3 py-1.5 font-medium text-stone-800">{u.subject}</td>
                  <td className="px-3 py-1.5 text-stone-600">{u.category || <span className="text-rose-700">모름</span>}</td>
                  <td className="px-3 py-1.5">{n}</td>
                  <td className="px-3 py-1.5">{u.hours}</td>
                  <td className="px-3 py-1.5">{total}</td>
                  <td className="px-3 py-1.5">
                    {u.kind !== "선택" && (
                      <input type="checkbox" title="고정 칸에 들어가도 되는 과목" checked={state.fixedSubjects.includes(u.subject)} onChange={() => toggleFixedOk(u.subject)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-amber-700 text-xs">{u.band ? `${bandSummary(u)} ` : ""}{u.note && <span className="block">{u.note}</span>}</td>
                  <td className="px-3 py-1.5 text-right">
                    {u.kind === "추가" ? (
                      <button className="text-xs text-stone-500 hover:text-rose-700" onClick={() => removeExtra(u.grade, u.subject)} title="직접 추가한 수업을 목록에서 지움(두 학기 모두)">지우기</button>
                    ) : (
                      <button className="text-xs text-stone-500 hover:text-rose-700" onClick={() => toggleExclude(subjectKey(u.grade, u.sem, u.subject))}>빼기</button>
                    )}
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={11} className="px-3 py-6 text-center text-stone-500">수업이 없습니다. 기초자료 탭의 편성표나 선택과목 변경 탭의 타임별 시간표를 먼저 채우세요.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {state.excluded.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-stone-600">뺀 과목:</span>
            {state.excluded.map((k) => {
              const [g, s, subj] = k.split("|");
              return (
                <button key={k} onClick={() => toggleExclude(k)} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700">
                  {g}학년 {s}학기 {subj} <X className="w-3 h-3" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      <ExtraSubjectsCard api={api} grade={grade || 1} onRemove={removeExtra} />

      <CustomTimesCard api={api} grade={grade || 3} sem={sem} />

      {groups.length > 0 && grade !== 0 && (
        <div className={card}>
          <h3 className="font-bold text-stone-800 mb-1">교차이수 ({grade}학년)</h3>
          <p className="text-sm text-stone-500 mb-4">편성표에 `A↔B`로 적힌 과목입니다. 표시한 반은 1학기에 앞 과목, 2학기에 뒤 과목을 듣고, 나머지 반은 반대로 듣습니다. 학교 방식과 다르면 알려 주세요(확인 필요).</p>
          {groups.map((g) => {
            const key = crossKey(grade, g);
            const first = state.cross[key] ?? defaultFirstHalf(classes[grade]);
            return (
              <div key={key} className="flex flex-wrap items-center gap-2 mb-3">
                <span className="text-sm font-medium text-stone-800 w-40">{g.join(" ↔ ")}</span>
                <span className="text-xs text-stone-500">1학기 {g[0]}:</span>
                {Array.from({ length: classes[grade] }, (_, i) => i + 1).map((c) => (
                  <button
                    key={c}
                    className={chip(first.includes(c))}
                    onClick={() => update((s) => ({ ...s, cross: { ...s.cross, [key]: first.includes(c) ? first.filter((x) => x !== c) : [...first, c].sort((a, b) => a - b) } }))}
                  >
                    {grade}-{c}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** ② 직접 만든 타임: 선택과목 변경 탭에 없는 타임(예: 3학년 G). 한 줄 = 칸 하나, 과목마다 시간 수 또는 시간 번호 */
function CustomTimesCard({ api, grade, sem }: { api: WeeklyApi; grade: Grade; sem: Sem }) {
  const { state, update } = api;
  const box = "px-2 py-1 border border-stone-300 rounded-lg text-sm bg-white";
  const set = (id: string, patch: Partial<CustomTime>) => update((s) => ({ ...s, customTimes: s.customTimes.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const add = () => update((s) => ({ ...s, customTimes: [...s.customTimes, { id: `${Date.now()}`, grade, sem, time: "G", hours: 5, text: "" }] }));
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h3 className="font-bold text-stone-800">직접 만든 타임</h3>
        <button onClick={add} className="px-3 py-1.5 rounded-lg text-sm font-medium bg-amber-500 text-white hover:bg-amber-600">타임 추가</button>
      </div>
      <p className="text-sm text-stone-500 mb-3">
        선택과목 변경 탭에 없는 타임(예: 칸마다 2시간 선택 + 논술·스포츠·미술감상 1시간씩 도는 G타임)을 만듭니다. 한 줄에 칸 하나를 적습니다:{" "}
        <b className="text-stone-700">3-1: 논리학 G1·G2, 스포츠 G3, 미술감상 G4, 논술 G5</b>. 같은 번호(G1)는 모든 칸이 같은 시간에 듣습니다. 번호 대신 <b className="text-stone-700">논리학 2, 스포츠 1</b>처럼 시간 수만 적으면 어느 시간인지는 계산이 정합니다.
        엑셀에서 칸·과목 열을 복사해 붙여도 됩니다. 교사는 ③에서 칸·과목마다 정하고, 압핀 시수표를 올리면 저절로 만들어집니다.
      </p>
      {state.customTimes.filter((c) => c.sem === sem).map((c) => {
        const { cols, errors } = parseCustomTime(c);
        return (
          <div key={c.id} className="mb-4 rounded-xl border border-stone-200 p-3">
            <div className="flex flex-wrap items-end gap-3 mb-2">
              <label className="text-sm text-stone-700">학년<br />
                <select className={box} value={c.grade} onChange={(e) => set(c.id, { grade: Number(e.target.value) as Grade })}>
                  {([1, 2, 3] as Grade[]).map((x) => <option key={x} value={x}>{x}학년</option>)}
                </select>
              </label>
              <label className="text-sm text-stone-700">타임 이름<br /><input className={`${box} w-16`} value={c.time} onChange={(e) => set(c.id, { time: e.target.value.trim() })} /></label>
              <label className="text-sm text-stone-700">타임 시수<br /><input type="number" min={1} max={10} className={numBox} value={c.hours} onChange={(e) => set(c.id, { hours: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} /></label>
              <span className="text-sm text-stone-600">칸 {cols.length}개</span>
              <button className="ml-auto text-xs text-stone-500 hover:text-rose-700" onClick={() => update((s) => ({ ...s, customTimes: s.customTimes.filter((x) => x.id !== c.id) }))}>지우기</button>
            </div>
            <textarea
              value={c.text} onChange={(e) => set(c.id, { text: e.target.value })} rows={Math.min(12, Math.max(4, c.text.split("\n").length + 1))}
              placeholder={"3-1: 논리학 G1·G2, 스포츠 G3, 미술감상 G4, 논술 G5\n3-2: 심리학1 G1·G2, 미술감상 G3, 스포츠 G4, 논술 G5"}
              className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${errors.length ? "border-rose-400 bg-rose-50/40" : "border-stone-300 bg-white"}`}
            />
            {errors.map((x) => <p key={x} className="text-xs text-rose-700 mt-0.5">{x}</p>)}
          </div>
        );
      })}
      {!state.customTimes.some((c) => c.sem === sem) && <p className="text-sm text-stone-400">{sem}학기에는 아직 없습니다.</p>}
    </div>
  );
}

/** ② 수업 직접 추가: 편성표·타임 배정에 없는 반별 수업. 지정 과목처럼 반마다 하나씩 생김 */
function ExtraSubjectsCard({ api, grade: g0, onRemove }: { api: WeeklyApi; grade: Grade; onRemove: (g: Grade, subj: string) => void }) {
  const { units, state, update, classes } = api;
  const [g, setG] = useState<Grade | 0>(g0); // 0 = 전 학년(학년마다 하나씩, 반은 학년 전체)
  const [name, setName] = useState("");
  const [cat, setCat] = useState("");
  const [h1, setH1] = useState(1);
  const [h2, setH2] = useState(1);
  const [cls, setCls] = useState<number[]>([]);
  const n = g ? classes[g] : 0;
  const nm = name.trim();
  // 같은 학년의 다른 직접 추가 과목, 또는 시수를 넣은 학기에 같은 이름 수업이 있는 학년은 건너뜀(다른 학기에만 있으면 됨)
  const make = (id: string) => makeExtras(g ? [g] : [1, 2, 3], { subject: nm, category: cat.trim(), hours: { 1: Math.max(0, h1), 2: Math.max(0, h2) }, classes: [...cls].sort((a, b) => a - b) }, units, state.extraSubjects, id);
  const made = make("");
  const err = !nm ? "" : nm === "공강" ? "‘공강’은 ① 고정 칸 내용에서 정합니다." : !made.added.length ? (g ? `${g}학년 시수를 넣은 학기에 이미 있는 과목입니다.` : "세 학년 모두 이미 있는 과목입니다.") : !(h1 > 0 || h2 > 0) ? "두 학기 시수가 모두 0입니다." : "";
  const skipNote = nm && !err && made.skipped.length ? `${made.skipped.map((x) => `${x}학년`).join("·")}은 이미 있어 건너뜁니다.` : "";
  const add = () => {
    if (!nm || err) return;
    const added = make(`${Date.now()}`).added;
    update((s) => ({ ...s, extraSubjects: [...s.extraSubjects, ...added] }));
    setName("");
    setCat("");
    setCls([]);
  };
  const setHours = (id: string, sem: Sem, v: number) =>
    update((s) => ({ ...s, extraSubjects: s.extraSubjects.map((x) => (x.id === id ? { ...x, hours: { ...x.hours, [sem]: Math.max(0, Math.min(10, v || 0)) } } : x)) }));
  const box = "px-2 py-1 border border-stone-300 rounded-lg text-sm bg-white";
  const list = [...state.extraSubjects].sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject, "ko"));
  return (
    <div className={card}>
      <h3 className="font-bold text-stone-800 mb-1">수업 직접 추가</h3>
      <p className="text-sm text-stone-500 mb-3">편성표·타임 배정·선택과목 변경 탭 어디에도 없지만 반마다 돌아가는 수업을 넣습니다. 지정 과목처럼 반마다 하나씩 생겨 ③ 교사 배정·계산·출력에 함께 들어갑니다. 반을 고르지 않으면 학년 전체 반입니다.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-stone-700">학년<br />
          <select className={box} value={g} onChange={(e) => { setG(Number(e.target.value) as Grade); setCls([]); }}>
            {([1, 2, 3] as Grade[]).map((x) => <option key={x} value={x}>{x}학년</option>)}
            <option value={0}>전 학년</option>
          </select>
        </label>
        <label className="text-sm text-stone-700">과목<br /><input className={`${box} w-40`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="예: 보건" /></label>
        <label className="text-sm text-stone-700">교과(군)<br /><input className={`${box} w-28`} value={cat} onChange={(e) => setCat(e.target.value)} placeholder="비워도 됨" /></label>
        <label className="text-sm text-stone-700">1학기 시수<br /><input type="number" min={0} max={10} className={numBox} value={h1} onChange={(e) => setH1(Number(e.target.value) || 0)} /></label>
        <label className="text-sm text-stone-700">2학기 시수<br /><input type="number" min={0} max={10} className={numBox} value={h2} onChange={(e) => setH2(Number(e.target.value) || 0)} /></label>
        <button disabled={!nm || !!err} onClick={add} className="px-4 py-1.5 rounded-lg text-sm font-medium bg-amber-500 text-white hover:bg-amber-600 disabled:bg-stone-200 disabled:text-stone-400">추가</button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-3">
        <span className="text-sm text-stone-600 mr-1">대상 반:</span>
        {g ? (
          <>
            <button className={chip(!cls.length)} onClick={() => setCls([])}>전체 {n}반</button>
            {Array.from({ length: n }, (_, i) => i + 1).map((c) => (
              <button key={c} className={chip(cls.includes(c))} onClick={() => setCls((v) => (v.includes(c) ? v.filter((x) => x !== c) : [...v, c]))}>{g}-{c}</button>
            ))}
          </>
        ) : (
          <span className="text-sm text-stone-500">학년마다 전체 반 ({([1, 2, 3] as Grade[]).map((x) => `${x}학년 ${classes[x]}반`).join(" · ")}) — 학년마다 한 줄씩 생겨 따로 고칠 수 있습니다</span>
        )}
      </div>
      {err && <p className="mt-2 text-sm text-rose-700">{err}</p>}
      {skipNote && <p className="mt-2 text-sm text-amber-700">{skipNote}</p>}
      {list.length > 0 && (
        <table className="mt-4 text-sm border-collapse">
          <thead>
            <tr className="bg-stone-100 text-stone-700">
              {["학년", "과목", "교과(군)", "1학기", "2학기", "대상 반", "", ""].map((h, i) => <th key={i} className="px-3 py-1.5 text-left font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => {
              // 시수를 넣었는데 목록에 안 들어간 학기: 빼기로 뺐거나, 그 학기에 같은 이름 수업(편성표·구획 등)이 이미 있음. 수업 목록은 고른 학기 것뿐이라 그 학기만 봄
              const missing = ([api.sem] as Sem[]).filter((s) => x.hours[s] > 0 && !units.some((u) => u.kind === "추가" && u.grade === x.grade && u.sem === s && u.subject === x.subject.trim()));
              const note = missing.map((s) => `${s}학기: ${state.excluded.includes(subjectKey(x.grade, s, x.subject.trim())) ? "빼기로 뺀 상태" : "같은 이름 수업이 이미 있어 빠짐 — 확인 필요"}`).join(" · ");
              return (
                <tr key={x.id} className="border-b border-stone-100">
                  <td className="px-3 py-1">{x.grade}</td>
                  <td className="px-3 py-1 font-medium text-stone-800">{x.subject}</td>
                  <td className="px-3 py-1 text-stone-600">{x.category || "—"}</td>
                  {([1, 2] as Sem[]).map((sem) => (
                    <td key={sem} className="px-3 py-1"><input type="number" min={0} max={10} className={numBox} value={x.hours[sem] ?? 0} onChange={(e) => setHours(x.id, sem, Number(e.target.value))} /></td>
                  ))}
                  <td className="px-3 py-1 text-stone-600">{x.classes.length ? x.classes.map((c) => `${x.grade}-${c}`).join(", ") : `전체 ${classes[x.grade]}반`}</td>
                  <td className="px-3 py-1 text-xs text-amber-700">{note}</td>
                  <td className="px-3 py-1 text-right"><button className="text-xs text-stone-500 hover:text-rose-700" onClick={() => onRemove(x.grade, x.subject.trim())}>지우기</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ③ 담임 — 두 줄 시간표 내보내기의 담임 열에 씀. 엑셀에서 이름 한 열을 붙여 넣으면 1-1부터 차례로 채움
function HomeroomCard({ api }: { api: WeeklyApi }) {
  const { state, update, classes } = api;
  const all = ([1, 2, 3] as Grade[]).flatMap((g) => Array.from({ length: classes[g] }, (_, i) => `${g}-${i + 1}`));
  const filled = all.filter((c) => state.homeroom[c]?.trim()).length;
  const setMany = (pairs: [string, string][]) =>
    update((s) => {
      const homeroom = { ...s.homeroom };
      for (const [c, t] of pairs) {
        if (t.trim()) homeroom[c] = t.trim();
        else delete homeroom[c];
      }
      return { ...s, homeroom };
    });
  const onPaste = (e: React.ClipboardEvent, idx: number) => {
    const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.split("\t")[0]);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    setMany(lines.map((t, i) => [all[idx + i], t] as [string, string]).filter(([c]) => c));
  };
  return (
    <details className="mb-3 rounded-xl border border-stone-200 bg-stone-50/60">
      <summary className="px-3 py-2 cursor-pointer text-sm font-semibold text-stone-700">담임 {filled}/{all.length}반 <span className="font-normal text-stone-500">— 두 줄 시간표 엑셀의 담임 열에 씁니다</span></summary>
      <div className="px-3 pb-3 space-y-2">
        {([1, 2, 3] as Grade[]).map((g) => (
          <div key={g} className="flex flex-wrap items-center gap-2">
            <span className="w-12 text-sm font-semibold text-stone-600">{g}학년</span>
            {all.filter((c) => c.startsWith(`${g}-`)).map((c) => (
              <label key={c} className="flex items-center gap-1 text-xs text-stone-600">
                {c}
                <input
                  list="weekly-teachers" value={state.homeroom[c] ?? ""} onPaste={(e) => onPaste(e, all.indexOf(c))}
                  onChange={(e) => setMany([[c, e.target.value]])}
                  className="w-20 px-1.5 py-0.5 border border-stone-300 rounded bg-white text-sm"
                />
              </label>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

// ③ 교사 배정 ──────────────────────────────────────────
export function AssignStep({ api }: { api: WeeklyApi }) {
  const { units, state, update, teachers, workYear } = api;
  const [grade, setGrade] = useState<Grade | 0>(1);
  const sem = api.sem;
  const [q, setQ] = useState("");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [msg, setMsg] = useState<{ ok: string; errs: string[] } | null>(null);
  const [apinAbbr, setApinAbbr] = useState(false); // 압핀 시수표 과목 칸: 그대로 / ⑦ 줄임말
  const [gaps, setGaps] = useState<{ sem: Sem; list: GapReport[] }>({ sem: 1, list: [] });
  const fileRef = useRef<HTMLInputElement>(null);

  const ordered = useMemo(() => sortForAssign(units), [units]);
  const shown = ordered.filter(
    (u) => (!grade || u.grade === grade) && (!q || u.subject.includes(q) || (state.assign[u.key] ?? "").includes(q)) && (!onlyEmpty || !state.assign[u.key]?.trim()),
  );
  const setMany = (pairs: [string, string][]) => update((s) => {
    const assign = { ...s.assign };
    // 글은 그대로 둔다(타자 중 "김교사 " 뒤 띄어쓰기가 지워지면 "김교사 2"를 칠 수 없음). 읽는 쪽에서 trim
    for (const [k, t] of pairs) {
      if (t.trim()) assign[k] = pairs.length > 1 ? t.trim() : t;
      else delete assign[k];
    }
    return { ...s, assign };
  });
  // 엑셀에서 한 열을 복사해 붙이면 아래 줄로 이어서 채운다
  const onPaste = (e: React.ClipboardEvent, idx: number) => {
    const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.split("\t")[0]);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    setMany(lines.map((t, i) => [shown[idx + i]?.key, t] as [string, string]).filter(([k]) => k));
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const ap = importApin(buf, units, sem, state.customTimes);
      if (ap) {
        const same = (c: CustomTime) => ap.customTimes.some((x) => x.grade === c.grade && x.sem === c.sem && x.time.trim() === c.time.trim());
        update((s) => ({ ...s, assign: { ...s.assign, ...ap.assign }, customTimes: [...s.customTimes.filter((c) => !same(c)), ...ap.customTimes] }));
        setMsg({
          ok: `압핀 시수표(${sem}학기): 수업 ${Object.keys(ap.assign).length}개에 교사를 넣었습니다.${ap.customTimes.length ? ` 선택과목 변경 탭에 없는 ${ap.customTimes.map((c) => `${c.grade}학년 ${c.time}타임(${c.hours}시간)`).join("·")}을 ② 직접 만든 타임으로 만들었습니다.` : ""}${ap.unmatched.length ? ` 수업을 찾지 못한 줄 ${ap.unmatched.length}건.` : ""}${ap.guessed.length ? ` 이름이 달라 짐작한 것 ${ap.guessed.length}건 — 맞는지 확인하세요.` : ""}`,
          errs: [...ap.unmatched.map((x) => `수업을 찾지 못함: ${x}`), ...ap.guessed.map((x) => `이름이 달라 짐작함: ${x}`)],
        });
        return;
      }
      const hr = importHoursTable(buf, units, sem);
      if (hr) {
        update((s) => ({ ...s, assign: { ...s.assign, ...hr.assign }, roles: { ...s.roles, ...hr.roles } }));
        setGaps({ sem, list: hr.gaps });
        const roles = Object.entries(hr.roles);
        const nGap = hr.gaps.reduce((a, g) => a + g.conflicts.length + g.holes.length + g.unknown.length, 0);
        setMsg({
          ok: `시수배정표(${sem}학기): 수업 ${Object.keys(hr.assign).length}개에 교사를 넣었습니다.${roles.length ? ` 직책 ${roles.map(([t, r]) => `${t}(${r})`).join("·")} — 두 줄 시간표 비고에 적습니다.` : ""}${nGap ? ` 공강·진로 정리할 것 ${nGap}건 — 아래 '공강·진로 정리'에서 고르세요.` : ""}${hr.unmatched.length ? ` 수업을 찾지 못한 칸 ${hr.unmatched.length}건.` : ""}${hr.guessed.length ? ` 이름이 달라 짐작한 것 ${hr.guessed.length}건 — 맞는지 확인하세요.` : ""}${hr.checks.length ? ` 확인할 것 ${hr.checks.length}건.` : ""}`,
          errs: [...hr.unmatched.map((x) => `수업을 찾지 못함: ${x}`), ...hr.guessed.map((x) => `이름이 달라 짐작함: ${x}`), ...hr.checks.map((x) => `확인: ${x}`)],
        });
        return;
      }
      const r = importWorkbook(buf, units, state.frame);
      // 엑셀 양식에 없는 '연강 원칙에서 빼기'는 올려도 그대로 둠
      const keepRuns = (t: string, l: TeacherLimit) => (state.limits[t]?.runsOk ? { ...l, runsOk: true } : l);
      update((s) => ({ ...s, assign: { ...s.assign, ...r.assign }, limits: { ...s.limits, ...Object.fromEntries(Object.entries(r.limits).map(([t, l]) => [t, keepRuns(t, l)])) }, homeroom: { ...s.homeroom, ...r.homeroom } }));
      setMsg({
        ok: `교사 ${Object.keys(r.assign).length}줄, 교사 제한 ${Object.keys(r.limits).length}명, 담임 ${Object.keys(r.homeroom).length}반을 넣었습니다.`,
        errs: [...r.unmatched.map((x) => `수업을 찾지 못함: ${x}`), ...r.badSlots.map((x) => `불가시간을 읽지 못함: ${x}`)],
      });
    } catch (err) {
      setMsg({ ok: "", errs: [err instanceof Error ? err.message : "엑셀을 읽지 못했습니다."] });
    }
  };

  const assigned = units.filter((u) => state.assign[u.key]?.trim()).length;
  // 본조사 4단계 교사 수·감축·가져가는 사람: 모든 탭이 한 페이지에 떠 있어 window.getMainBackup으로 읽음(타임 배정 탭과 같은 방식)
  const saveHours = () => {
    const main = (window as unknown as { getMainBackup?: () => MainHours }).getMainBackup?.();
    exportHoursTemplate(units, sem, workYear, api.classes, main, `${workYear}학년도 ${sem}학기 교과별 시수 배정표(양식).xlsx`);
  };
  const saveApin = () => {
    const r = apinRows(units, state.assign, sem, api.classes, apinAbbr ? state.abbr : undefined);
    exportApin(r, `${workYear}학년도 ${sem}학기 압핀 시수표${apinAbbr ? "(줄임말)" : ""}.xlsx`);
    return r;
  };
  const downloadApin = () => {
    const r = saveApin();
    setMsg({
      ok: `${sem}학기 압핀 시수표를 내려받았습니다(${r.aoa.length - 3}줄${apinAbbr ? ", 과목은 ⑦ 줄임말" : ""}).`,
      errs: [
        ...(apinAbbr ? ["줄임말로 받은 파일은 과목명이 달라 '엑셀 올리기'로 다시 올리면 수업을 찾지 못합니다. 다시 올릴 파일은 '과목명 그대로'로 받으세요."] : []),
        ...(r.noTeacher.length ? [`교사가 없거나 교사 칸을 읽지 못해 빠진 수업 ${r.noTeacher.length}개:`, ...r.noTeacher] : []),
        ...(r.numbered.length ? [`시간 수로 나눈 수업에 앞에서부터 시간 번호(A1·A2…)를 붙였습니다 ${r.numbered.length}개 — 번호를 정하려면 교사 칸에 "김교사 A1·A2"로 적으세요:`, ...r.numbered] : []),
      ],
    });
  };
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <GradePicker grade={grade} onGrade={setGrade} all />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-stone-600">배정 {assigned}/{units.length}</span>
          <DownloadPreview run={saveHours} desc="학교 교과별 시수배정표 모양(교과 7장)입니다. 교사 칸·시간을 채워 '엑셀 올리기'로 다시 올리면 됩니다">
            <button onClick={saveHours} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm bg-white border border-stone-300 hover:bg-stone-50">
              <Download className="w-4 h-4" /> 엑셀 양식 내려받기
            </button>
          </DownloadPreview>
          <DownloadPreview run={saveApin} desc="압핀에서 시간표를 짤 때 쓰는 시수표입니다. 나눠 맡은 시간 번호(A1·A2…)는 앞에서부터 붙이고, 실제 시간은 압핀이 정합니다. ⑦에서 짠 시간표를 압핀에 불러올 때는 ⑦의 '압핀 시수표(배치 순서)'를 쓰세요">
            <button onClick={downloadApin} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm bg-white border border-stone-300 hover:bg-stone-50">
              <Download className="w-4 h-4" /> 압핀 시수표 내려받기
            </button>
          </DownloadPreview>
          <select value={apinAbbr ? "abbr" : "full"} onChange={(e) => setApinAbbr(e.target.value === "abbr")} aria-label="압핀 시수표 과목명" className="px-2 py-2 rounded-xl text-sm bg-white border border-stone-300">
            <option value="full">과목명 그대로</option>
            <option value="abbr">⑦ 줄임말로</option>
          </select>
          <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm bg-amber-600 hover:bg-amber-500 text-white">
            <Upload className="w-4 h-4" /> 엑셀 올리기
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} />
        </div>
      </div>
      <p className="text-sm text-stone-500 mb-1">교사 칸에 직접 적거나, 엑셀에서 교사 이름 한 열을 복사해 첫 칸에 붙여 넣으면 아래로 이어 채웁니다. &lsquo;엑셀 양식 내려받기&rsquo;는 맨 위에서 고른 학기의 학교 교과별 시수배정표 모양(교과 7장)입니다 — 위쪽 과목표·비고는 수업 목록과 본조사 4단계(교사 수·수석교사 감축·시수를 가져가는 사람)로 채우고, 아래 교사 표는 본조사 교사 수만큼 &lsquo;국어1&rsquo;… 칸을 둡니다. 공강·진로·교양은 비워 두니 직접 적으세요. 교사 이름·시간을 채워 그대로 올리면 됩니다.</p>
      <p className="text-sm text-stone-500 mb-3">
        한 수업을 여러 교사가 나눠 맡으면 <b className="text-stone-700">김교사 2, 이교사 1</b>처럼 이름 뒤에 띄어 시간을 적습니다. 한 사람은 시간을 빼도 됩니다(남은 시간을 맡음). 선택과목 칸을 나누면 그 타임 안에서 교사마다 몇 시간씩 맡고, 어느 시간인지는 계산이 정합니다.
        압핀처럼 시간 번호를 정하려면 <b className="text-stone-700">김교사 A1·A2, 이교사 A3·A4</b>로 적습니다 — 같은 번호(A1)는 모든 칸이 같은 시간에 듣습니다.
      </p>
      <p className="text-sm text-stone-500 mb-1">&lsquo;압핀 시수표 내려받기&rsquo;는 맨 위에서 고른 학기의 교사 배정을 압핀 교사별 시수표(교사 | 과목 | 타임(동시수업명)/반 | 반별 시간) 모양으로 내려받습니다. 혼자 맡은 타임 수업은 &lsquo;A&rsquo;, 나눠 맡은 것은 시간마다 &lsquo;A1&rsquo;·&lsquo;A2&rsquo; 한 줄씩입니다. 같은 학년·타임에 나눠 맡은 수업이 하나라도 있으면 그 타임은 혼자 맡은 수업도 시간마다 한 줄씩 씁니다. 공강은 &lsquo;Z&rsquo; 타임으로 적고, 기준 반 칸에 그 타임 수업이 모자라면 맨 끝에 &lsquo;A공강 | AA | A&rsquo; 줄로 채웁니다. 옆 칸에서 &lsquo;⑦ 줄임말로&rsquo;를 고르면 과목 칸에 ⑦ 배치의 두 줄 시간표 줄임말(적지 않은 과목은 기본값, 타임 글자 없이)을 씁니다 — 이 파일은 다시 올리면 과목을 찾지 못하니, 다시 올릴 파일은 &lsquo;과목명 그대로&rsquo;로 받으세요. 이 시수표는 압핀에서 시간표를 짤 때 씁니다(나눠 맡은 시간 번호는 앞에서부터 붙이고 실제 시간은 압핀이 정함). ⑦에서 짠 시간표를 압핀에 불러올 때는 ⑦의 &lsquo;압핀 시수표(배치 순서)&rsquo;를 쓰세요.</p>
      <p className="text-sm text-stone-500 mb-1">교과별 시수배정표(시트마다 교과, &lsquo;과목명 | 1학년 … 총계&rsquo; 머리글)도 올릴 수 있습니다(맨 위에서 고른 학기로 넣음). 공강·진로는 반마다 교사 한 명이어야 해서, 한 반에 둘 이상 적혔거나 반을 알 수 없으면 넣지 않고 &lsquo;공강·진로 정리&rsquo;에서 고르게 합니다.</p>
      <p className="text-sm text-stone-500 mb-3">압핀 시수표(교사·과목·타임(동시수업명)/반 열)를 그대로 올려도 됩니다. 맨 위에서 고른 학기로 교사를 넣고, 선택과목 변경 탭에 없는 타임(예: G)은 ② 직접 만든 타임으로 만듭니다.</p>
      <HomeroomCard api={api} />
      {msg && (
        <div className={`mb-3 rounded-xl border p-3 text-sm ${msg.errs.length ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50"}`}>
          {msg.ok && <p className="text-emerald-800">{msg.ok}</p>}
          {msg.errs.slice(0, 40).map((x) => <p key={x} className="text-amber-800">{x}</p>)}
          {msg.errs.length > 40 && <p className="text-amber-800">…외 {msg.errs.length - 40}건</p>}
        </div>
      )}
      {gaps.list.length > 0 && gaps.sem === sem && <GapFixer gaps={gaps.list} sem={gaps.sem} units={units} assign={state.assign} onPick={(k, t) => setMany([[k, t]])} onClose={() => setGaps({ sem: 1, list: [] })} />}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="과목·교사 찾기" className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm w-56" />
        <label className="flex items-center gap-1.5 text-sm text-stone-600"><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} /> 빈 칸만</label>
      </div>
      <datalist id="weekly-teachers">{teachers.map((t) => <option key={t} value={t} />)}</datalist>
      <div className="overflow-x-auto max-h-[65vh] overflow-y-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 bg-stone-100">
            <tr className="text-stone-700">
              {["학년", "학기", "구분", "과목", "대상", "시수", "교사"].map((h) => <th key={h} className="px-3 py-2 text-left font-semibold border-b border-stone-200">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((u, i) => {
              const head = i === 0 || shown[i - 1].subject !== u.subject || shown[i - 1].sem !== u.sem || shown[i - 1].grade !== u.grade;
              return (
                <React.Fragment key={u.key}>
                  {head && (
                    <tr className="bg-amber-50/60">
                      <td colSpan={6} className="px-3 py-1 text-xs text-amber-800 font-semibold">{[`${u.grade}학년 ${u.sem}학기`, u.kind === "공강" ? "" : u.category || "교과 모름", u.subject].filter(Boolean).join(" · ")}</td>
                      <td className="px-3 py-1">
                        <input
                          list="weekly-teachers" placeholder="이 과목 전체에 같은 교사"
                          className="w-full px-2 py-0.5 border border-amber-200 rounded text-xs bg-white"
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return;
                            const t = (e.target as HTMLInputElement).value;
                            setMany(shown.filter((x) => x.grade === u.grade && x.sem === u.sem && x.subject === u.subject).map((x) => [x.key, t]));
                            (e.target as HTMLInputElement).value = "";
                          }}
                        />
                      </td>
                    </tr>
                  )}
                  <tr className="border-b border-stone-100 hover:bg-stone-50">
                    <td className="px-3 py-1">{u.grade}</td>
                    <td className="px-3 py-1">{u.sem}</td>
                    <td className="px-3 py-1 text-stone-500">{u.kind}</td>
                    <td className="px-3 py-1">{u.subject}</td>
                    <td className="px-3 py-1 font-mono text-stone-700">{u.target}</td>
                    <td className="px-3 py-1">{u.hours}</td>
                    <td className="px-3 py-1">
                      {(() => {
                        const v = state.assign[u.key] ?? "";
                        const { shares, error } = unitShares(u, v);
                        return (
                          <>
                            <input
                              list="weekly-teachers" value={v} onPaste={(e) => onPaste(e, i)}
                              onChange={(e) => setMany([[u.key, e.target.value]])}
                              className={`w-full px-2 py-1 border rounded-lg ${error ? "border-rose-400 bg-rose-50" : v.trim() ? "border-stone-300 bg-white" : "border-rose-200 bg-rose-50/40"}`}
                            />
                            {error ? <p className="text-xs text-rose-700 mt-0.5">{error}</p> : shares.length > 1 ? (
                              <p className="text-xs text-stone-500 mt-0.5">나눠 맡음: {shares.map((s) => `${s.teacher} ${s.idx ? hourLabel(u.time!, s.idx) : `${s.hours}시간`}`).join(" · ")}</p>
                            ) : (shares[0]?.idx ?? u.hourIdx) ? (
                              <p className="text-xs text-stone-500 mt-0.5">시간: {hourLabel(u.time!, (shares[0]?.idx ?? u.hourIdx)!)}</p>
                            ) : null}
                          </>
                        );
                      })()}
                    </td>
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        <p className="text-xs text-stone-400 mt-2">“이 과목 전체에 같은 교사” 칸은 이름을 적고 Enter를 누르면 지금 보이는 그 과목 줄에 모두 들어갑니다.</p>
      </div>
    </div>
  );
}

/** 시수배정표를 올린 뒤 공강·진로가 반마다 한 명이 되도록 고르는 칸. 지금 교사 배정을 보고 끝난 것은 지움 */
function GapFixer({ gaps, sem, units, assign, onPick, onClose }: { gaps: GapReport[]; sem: Sem; units: Unit[]; assign: Record<string, string>; onPick: (key: string, teacher: string) => void; onClose: () => void }) {
  const now = (k: string) => (assign[k] ?? "").trim();
  return (
    <div className="mb-3 rounded-xl border border-violet-300 bg-violet-50/60 p-3 text-sm">
      <div className="flex items-center justify-between mb-2">
        <p className="font-semibold text-violet-900">공강·진로 정리 — 반마다 교사 한 명</p>
        <button onClick={onClose} className="text-violet-700 hover:text-violet-900" title="닫기"><X className="w-4 h-4" /></button>
      </div>
      {gaps.map((g) => {
        // 후보: 이 학년 이 수업을 적은 교사 중 아직 적은 시간만큼 반을 못 받은 사람 먼저
        const mine = units.filter((u) => u.grade === g.grade && u.sem === sem && !!u.cls && !u.time && (g.kind === "공강" ? u.kind === "공강" : gapKind(u.subject) === "진로"));
        const given = (t: string) => mine.filter((u) => now(u.key) === t).reduce((a, u) => a + u.hours, 0);
        const left = Object.entries(g.claimed).filter(([t, h]) => given(t) < h).map(([t]) => t);
        const pick = (key: string, opts: string[]) => (
          <span className="inline-flex flex-wrap gap-1 ml-2">
            {opts.map((t) => (
              <button key={t} onClick={() => onPick(key, t)} className={`px-2 py-0.5 rounded border text-xs ${now(key) === t ? "bg-violet-600 text-white border-violet-600" : "bg-white border-violet-300 text-violet-800 hover:bg-violet-100"}`}>{t}</button>
            ))}
          </span>
        );
        return (
          <div key={`${g.grade}${g.kind}`} className="mb-2">
            <p className="text-violet-800 font-medium">{g.grade}학년 {g.kind}</p>
            {g.conflicts.map((c) => (
              <p key={c.key} className="ml-2 py-0.5">
                <b className="font-mono">{c.target}</b> 한 반에 {new Set(c.claims.map((x) => x.teacher)).size}명이 적힘({c.claims.map((x) => `${x.teacher} ${x.where}`).join(", ")}) — 한 명 고르기:
                {pick(c.key, [...new Set(c.claims.map((x) => x.teacher))])}
                {now(c.key) && <span className="ml-2 text-emerald-700">✓ {now(c.key)}</span>}
              </p>
            ))}
            {g.unknown.length > 0 && <p className="ml-2 py-0.5 text-amber-800">반을 알 수 없음: {g.unknown.map((x) => `${x.teacher} ${x.hours}시간(${x.where})`).join(", ")}</p>}
            {g.holes.map((h) => (
              <p key={h.key} className="ml-2 py-0.5">
                <b className="font-mono">{h.target}</b> 아무도 적히지 않음{now(h.key) ? <span className="ml-2 text-emerald-700">✓ {now(h.key)}</span> : " — 고르기:"}
                {pick(h.key, left.length ? left : Object.keys(g.claimed))}
              </p>
            ))}
          </div>
        );
      })}
      <p className="text-xs text-violet-700 mt-1">단추는 아직 적은 시간만큼 반을 받지 못한 교사를 먼저 보여 줍니다. 아래 표의 교사 칸에서 직접 고쳐도 됩니다. ⑤ 점검에도 &lsquo;교사 없는 반·두 명 이상인 반&rsquo;이 계속 뜹니다.</p>
    </div>
  );
}

// ④ 제한사항 설정 ── 탭: 교사별 수업 불가 시간 설정(개별 교사 | 교사 묶음) · 교과 중복 금지 ──
const tabBtn = (on: boolean) =>
  `px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${on ? "bg-white text-stone-900 shadow border border-stone-200" : "text-stone-500 hover:text-stone-800"}`;

export function LimitsStep({ api }: { api: WeeklyApi }) {
  const { state, update, teachers, loads } = api;
  const [tab, setTab] = useState<"teacher" | "same">("teacher");
  const [sub, setSub] = useState<"one" | "group">("one");
  const [gid, setGid] = useState("");
  const openGroup = (id: string) => { setGid(id); setSub("group"); };
  const [who, setWho] = useState("");
  const [newName, setNewName] = useState("");
  const t = who || teachers[0] || "";
  const lim = state.limits[t] ?? { blocked: [] };
  const setLim = (fn: (l: typeof lim) => typeof lim) => update((s) => ({ ...s, limits: { ...s.limits, [t]: fn(s.limits[t] ?? { blocked: [] }) } }));
  const load = loads.find((l) => l.teacher === t);
  const groups = state.limitGroups ?? [];
  const withLimits = teachers.filter((x) => limitOf(state, x)?.blocked.length || limitOf(state, x)?.maxPerDay || limitOf(state, x)?.runsOk);
  const myGroups = groups.filter((g) => g.members.includes(t));
  // 묶음 때문에 막힌 칸 → 묶음 이름(교사 화면에서는 못 풂)
  const groupHit = (s: string) => myGroups.filter((g) => g.blocked.includes(s)).map((g) => g.name).join("·");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1 border border-stone-200" role="tablist" aria-label="제한사항">
          <button role="tab" aria-selected={tab === "teacher"} className={tabBtn(tab === "teacher")} onClick={() => setTab("teacher")}>
            교사별 수업 불가 시간 설정 <span className="ml-1 text-xs font-normal text-stone-500">{withLimits.length}명</span>
          </button>
          <button role="tab" aria-selected={tab === "same"} className={tabBtn(tab === "same")} onClick={() => setTab("same")}>
            교과 중복 금지 <span className="ml-1 text-xs font-normal text-stone-500">{(state.sameTime ?? []).length}개</span>
          </button>
        </div>
        <div className="ml-auto [&>p]:mb-0">
          <CopyOtherSem api={api} keys={["limits", "limitGroups", "sameTime"]} what="제한사항(교사·묶음·교과 중복 금지)" />
        </div>
      </div>
      {tab === "same" && <SameTimeCard api={api} />}
      {tab === "teacher" && (
        <div className="flex gap-1.5">
          <button className={chip(sub === "one")} onClick={() => setSub("one")}>개별 교사</button>
          <button className={chip(sub === "group")} onClick={() => setSub("group")}>교사 묶음 ({groups.length})</button>
        </div>
      )}
      {tab === "teacher" && (
    <div className="grid lg:grid-cols-[auto_1fr] gap-5 items-start">
        {sub === "group" ? <GroupCard api={api} gid={gid} setGid={setGid} /> : (
        <div className={card}>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <select value={t} onChange={(e) => setWho(e.target.value)} className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm bg-white">
              {!teachers.length && <option value="">교사 없음 — ③에서 먼저 배정하세요</option>}
              {teachers.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="새 교사 이름" className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm w-32" />
            <button
              className="px-3 py-1.5 rounded-lg text-sm bg-stone-100 hover:bg-stone-200 border border-stone-300"
              onClick={() => {
                const n = newName.trim();
                if (!n) return;
                update((s) => ({ ...s, limits: { ...s.limits, [n]: s.limits[n] ?? { blocked: [] } } }));
                setWho(n);
                setNewName("");
              }}
            >추가</button>
          </div>
          {t && (
            <>
              <p className="text-sm text-stone-600 mb-3">
                <b className="text-stone-800">{t}</b> — 수업 불가 칸을 누르세요.
                {load && <> {api.sem}학기 시수 {load.hours[api.sem]}</>}
              </p>
              {myGroups.length > 0 && (
                <p className="text-xs text-violet-800 mb-2">
                  묶음:{" "}
                  {myGroups.map((g, i) => (
                    <React.Fragment key={g.id}>{i > 0 && ", "}<button className="font-semibold underline hover:text-violet-600" onClick={() => openGroup(g.id)}>{g.name}</button></React.Fragment>
                  ))}{" "}
                  — 보라색 칸은 묶음에서 막은 칸이라 &lsquo;교사 묶음&rsquo;에서 고칩니다(이름을 누르면 열림).
                </p>
              )}
              <SlotGrid
                frame={state.frame} marked={new Set(lim.blocked)} dim={new Set(state.frame.fixed)} dimText={(s) => cellText(state.fixedSpec[s] ?? EMPTY_SPEC)} markClass="bg-rose-500 text-white"
                look={(s) => (!state.frame.fixed.includes(s) && groupHit(s) ? { text: groupHit(s), cls: "bg-violet-500 text-white cursor-not-allowed", title: `${groupHit(s)} 묶음에서 막은 칸` } : undefined)}
                onToggle={(s) => !groupHit(s) && setLim((l) => ({ ...l, blocked: l.blocked.includes(s) ? l.blocked.filter((x) => x !== s) : [...l.blocked, s] }))}
              />
              <label className="flex items-center gap-2 mt-4 text-sm text-stone-700">
                하루 최대
                <input
                  type="number" min={1} max={10} className={numBox} value={lim.maxPerDay ?? ""} placeholder="없음"
                  onChange={(e) => setLim((l) => ({ ...l, maxPerDay: e.target.value ? Number(e.target.value) : undefined }))}
                />
                시간
                {limitOf(state, t)?.maxPerDay !== lim.maxPerDay && <span className="text-xs text-violet-800">(묶음 때문에 {limitOf(state, t)?.maxPerDay}시간)</span>}
              </label>
              <RunsOkBox on={!!lim.runsOk} viaGroup={!lim.runsOk && !!limitOf(state, t)?.runsOk} set={(v) => setLim((l) => ({ ...l, runsOk: v || undefined }))} />
            </>
          )}
        </div>
        )}
      <div className={card}>
        <h3 className="font-bold text-stone-800 mb-3">제한이 있는 교사 {withLimits.length}명</h3>
        <p className="text-sm text-stone-500 mb-3">수업교체 도우미의 &lsquo;교체 불가 시간&rsquo;은 뜻이 달라(교체만 막음) 여기로 가져오지 않습니다. 불가 칸·하루 최대는 묶음까지 합친 값입니다.</p>
        <table className="w-full text-sm">
          <thead><tr className="text-stone-600 border-b border-stone-200"><th className="text-left py-1.5">교사</th><th className="text-left">불가 칸</th><th className="text-left">하루 최대</th><th className="text-left">연강</th><th className="text-left">묶음</th><th /></tr></thead>
          <tbody>
            {withLimits.map((x) => (
              <tr key={x} className="border-b border-stone-100">
                <td className="py-1.5"><button className="text-amber-700 hover:underline" onClick={() => { setWho(x); setSub("one"); }}>{x}</button></td>
                <td className="text-stone-600">{limitOf(state, x)?.blocked.length ?? 0}칸</td>
                <td>{limitOf(state, x)?.maxPerDay ?? "—"}</td>
                <td className="text-stone-600">{limitOf(state, x)?.runsOk ? "원칙 제외" : ""}</td>
                <td className="text-violet-800">
                  {groups.filter((g) => g.members.includes(x)).map((g, i) => (
                    <React.Fragment key={g.id}>{i > 0 && ", "}<button className="hover:underline" onClick={() => openGroup(g.id)}>{g.name}</button></React.Fragment>
                  ))}
                </td>
                <td className="text-right">
                  {state.limits[x] && (
                    <button className="text-xs text-stone-500 hover:text-rose-700" onClick={() => update((s) => { const l = { ...s.limits }; delete l[x]; return { ...s, limits: l }; })}>지우기</button>
                  )}
                </td>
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

/** ④ 교사 묶음: 부장교사처럼 여러 교사에게 같은 제한. 교사 제한에 옮겨 적지 않으므로 묶음을 고치면 든 교사 모두에게 바로 반영 */
function GroupCard({ api, gid, setGid }: { api: WeeklyApi; gid: string; setGid: (id: string) => void }) {
  const { state, update, teachers } = api;
  const groups = state.limitGroups ?? [];
  const [newName, setNewName] = useState("");
  const g = groups.find((x) => x.id === gid) ?? groups[0];
  const setG = (fn: (x: LimitGroup) => LimitGroup) => g && update((s) => ({ ...s, limitGroups: (s.limitGroups ?? []).map((x) => (x.id === g.id ? fn(x) : x)) }));
  const names = [...new Set([...teachers, ...(g?.members ?? [])])];

  return (
    <div className={`${card} max-w-xl`}>
      <div>
      <h3 className="font-bold text-stone-800 mb-1">교사 묶음</h3>
      <p className="text-xs text-stone-500 mb-3 max-w-md">부장교사처럼 여러 교사에게 같은 불가 칸을 줄 때 씁니다. 묶음을 고치면 든 교사 모두에게 바로 반영됩니다.</p>
      {/* 새 묶음 만들기는 고칠 묶음 고르기와 따로 둠(나란히 있으면 헷갈림) */}
      <div className="flex flex-wrap items-center gap-2 mb-4 rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-3 py-2">
        <span className="text-sm font-semibold text-stone-600">새 묶음 만들기</span>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="묶음 이름(예: 부장교사)" className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm w-44 bg-white" />
        <button
          className="px-3 py-1.5 rounded-lg text-sm bg-stone-100 hover:bg-stone-200 border border-stone-300"
          onClick={() => {
            const n = newName.trim();
            if (!n) return;
            const id = `${Date.now()}`;
            update((s) => ({ ...s, limitGroups: [...(s.limitGroups ?? []), { id, name: n, members: [], blocked: [] }] }));
            setGid(id);
            setNewName("");
          }}
        >만들기</button>
      </div>
      {g ? (
        <div className="flex flex-wrap items-center gap-2 mb-3 pt-4 border-t border-stone-200">
          <span className="text-sm font-semibold text-stone-700">고칠 묶음</span>
          <select value={g.id} onChange={(e) => setGid(e.target.value)} className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm bg-white">
            {groups.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.members.length}명)</option>)}
          </select>
          <button
            className="ml-auto text-xs text-stone-500 hover:text-rose-700"
            onClick={() => window.confirm(`'${g.name}' 묶음을 지울까요? 든 교사들의 묶음 제한이 풀립니다.`) && update((s) => ({ ...s, limitGroups: (s.limitGroups ?? []).filter((x) => x.id !== g.id) }))}
          >이 묶음 지우기</button>
        </div>
      ) : (
        <p className="text-sm text-stone-500 pt-4 border-t border-stone-200">아직 묶음이 없습니다. 위에서 새 묶음을 만드세요.</p>
      )}
      {g && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3 text-sm text-stone-700">
            <label className="flex items-center gap-1.5">이름 <input value={g.name} onChange={(e) => setG((x) => ({ ...x, name: e.target.value }))} className="px-2 py-1 border border-stone-300 rounded-lg w-28" /></label>
            <label className="flex items-center gap-1.5">
              두 줄 시간표 비고 <input value={g.note ?? ""} onChange={(e) => setG((x) => ({ ...x, note: e.target.value }))} placeholder="예: 부장" className="px-2 py-1 border border-stone-300 rounded-lg w-20" />
            </label>
          </div>
          <p className="text-xs text-stone-500 mb-1.5">든 교사 {g.members.length}명 — 눌러서 넣고 뺍니다.</p>
          <div className="flex flex-wrap gap-1.5">
            {names.map((x) => {
              const on = g.members.includes(x);
              return (
                <button
                  key={x}
                  onClick={() => setG((y) => ({ ...y, members: on ? y.members.filter((m) => m !== x) : [...y.members, x] }))}
                  className={`px-2 py-0.5 rounded-full text-xs border ${on ? "bg-violet-600 text-white border-violet-600" : "bg-white text-stone-600 border-stone-300 hover:bg-violet-50"}`}
                >{x}</button>
              );
            })}
          </div>
        </>
      )}
      </div>
      {g && (
        <div className="mt-5">
          <p className="text-sm text-stone-600 mb-2">묶음 전체의 수업 불가 칸</p>
          <SlotGrid
            frame={state.frame} marked={new Set(g.blocked)} dim={new Set(state.frame.fixed)} dimText={(s) => cellText(state.fixedSpec[s] ?? EMPTY_SPEC)} markClass="bg-violet-500 text-white"
            onToggle={(s) => setG((x) => ({ ...x, blocked: x.blocked.includes(s) ? x.blocked.filter((y) => y !== s) : [...x.blocked, s] }))}
          />
          <label className="flex items-center gap-2 mt-4 text-sm text-stone-700">
            하루 최대
            <input
              type="number" min={1} max={10} className={numBox} value={g.maxPerDay ?? ""} placeholder="없음"
              onChange={(e) => setG((x) => ({ ...x, maxPerDay: e.target.value ? Number(e.target.value) : undefined }))}
            />
            시간
          </label>
          <RunsOkBox on={!!g.runsOk} set={(v) => setG((x) => ({ ...x, runsOk: v || undefined }))} group />
        </div>
      )}
    </div>
  );
}

/** ④ '연강 원칙에서 빼기' 체크: 일부러 몇 칸에 몰아 둔 교사는 3·4시간 이상 연속을 원칙 어긋남으로 세지 않음 */
function RunsOkBox({ on, set, viaGroup, group }: { on: boolean; set: (v: boolean) => void; viaGroup?: boolean; group?: boolean }) {
  return (
    <label className="flex items-center gap-2 mt-2 text-sm text-stone-700" title="6단계 원칙 '교사 3시간 이상 연속 금지'·'교사 4시간 이상 연속 금지'를 이 교사에게는 세지 않습니다">
      <input type="checkbox" checked={on || !!viaGroup} disabled={viaGroup} onChange={(e) => set(e.target.checked)} />
      연강 원칙에서 빼기{group ? "(묶음 교사 모두)" : ""}
      <span className="text-xs text-stone-500">— 일부러 몰아 둔 시간이라 3·4시간 이상 연속을 원칙 어긋남으로 세지 않음{viaGroup ? " (묶음에서 켬)" : ""}</span>
    </label>
  );
}

/** ④ 교과 같은 시간 중복 금지: 같은 시간에 함께 수업하면 안 되는 교과·과목을 묶고, 같은 시간에 최대 몇 반까지 겹쳐도 되는지 정함
 *  (예: 운동장 하나를 쓰는 체육 → 2반까지, 실험실 하나를 쓰는 과학 실험 → 1반 = 겹침 금지) */
function SameTimeCard({ api }: { api: WeeklyApi }) {
  const { state, update, units } = api;
  const groups = state.sameTime ?? [];
  const [pid, setPid] = useState("");
  const [newName, setNewName] = useState("");
  const p = groups.find((x) => x.id === pid) ?? groups[0];
  const setP = (fn: (x: SameTimeLimit) => SameTimeLimit) => p && update((s) => ({ ...s, sameTime: (s.sameTime ?? []).map((x) => (x.id === p.id ? fn(x) : x)) }));

  // 이번 학기 과목(공강 빼고) → 주당 시간(반 수업 1시간·선택 타임 칸 1시간씩), 교과(군) → 과목들
  const hoursOf = new Map<string, number>();
  const byCat = new Map<string, Set<string>>();
  for (const u of units) {
    if (u.kind === "공강") continue;
    const k = sameTimeKey(u.grade, u.subject);
    hoursOf.set(k, (hoursOf.get(k) ?? 0) + u.hours);
    if (u.category) byCat.set(u.category, (byCat.get(u.category) ?? new Set()).add(k));
  }
  const keys = [...new Set([...hoursOf.keys(), ...(p?.subjects ?? [])])];
  const byGrade = ([1, 2, 3] as Grade[]).map((g) => ({ g, ks: keys.filter((k) => k.startsWith(`${g}|`)) })).filter((x) => x.ks.length);
  const total = (p?.subjects ?? []).reduce((a, k) => a + (hoursOf.get(k) ?? 0), 0);
  const toggle = (ks: string[], on: boolean) => setP((x) => ({ ...x, subjects: on ? x.subjects.filter((y) => !ks.includes(y)) : [...new Set([...x.subjects, ...ks])] }));

  return (
    <div className={`${card} grid xl:grid-cols-[24rem_minmax(0,1fr)] gap-8 items-start`}>
      {/* 왼쪽: 묶음 만들기·고르기·설정 / 오른쪽: 묶음에 넣을 과목(넓게) */}
      <div>
      <h3 className="font-bold text-stone-800 mb-1">교과 같은 시간 중복 금지</h3>
      <p className="text-xs text-stone-500 mb-3">
        같은 시간에 함께 수업하면 안 되는 교과를 묶고, 같은 시간에 최대 몇 반까지 겹쳐도 되는지 정합니다. 예: 운동장이 하나인 체육은 2반까지, 실험실이 하나인 과학 실험은 1반(겹침 금지). 묶음에 든 과목 수업은 한 칸에 그 수를 넘지 않게 배치합니다(선택과목은 칸 하나를 한 반으로 셈).
      </p>
      <div className="flex flex-wrap items-center gap-2 mb-4 rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-3 py-2">
        <span className="text-sm font-semibold text-stone-600">새 묶음 만들기</span>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="묶음 이름(예: 체육)" className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm w-40 bg-white" />
        <button
          className="px-3 py-1.5 rounded-lg text-sm bg-stone-100 hover:bg-stone-200 border border-stone-300"
          onClick={() => {
            const n = newName.trim();
            if (!n) return;
            const id = `${Date.now()}`;
            update((s) => ({ ...s, sameTime: [...(s.sameTime ?? []), { id, name: n, cap: 1, subjects: [], must: true }] }));
            setPid(id);
            setNewName("");
          }}
        >만들기</button>
      </div>
      {p ? (
        <div className="pt-4 border-t border-stone-200 space-y-3 text-sm text-stone-700">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">고칠 묶음</span>
            <select value={p.id} onChange={(e) => setPid(e.target.value)} className="px-3 py-1.5 border border-stone-300 rounded-lg bg-white">
              {groups.map((x) => <option key={x.id} value={x.id}>{x.name} (같은 시간 {x.cap}반까지, 과목 {x.subjects.length}개)</option>)}
            </select>
            <button
              className="ml-auto text-xs text-stone-500 hover:text-rose-700"
              onClick={() => window.confirm(`'${p.name}' 중복 금지 묶음을 지울까요?`) && update((s) => ({ ...s, sameTime: (s.sameTime ?? []).filter((x) => x.id !== p.id) }))}
            >이 묶음 지우기</button>
          </div>
          <label className="flex items-center gap-1.5">이름 <input value={p.name} onChange={(e) => setP((x) => ({ ...x, name: e.target.value }))} className="px-2 py-1 border border-stone-300 rounded-lg w-36" /></label>
          <label className="flex items-center gap-1.5">
            같은 시간에 최대
            <input type="number" min={1} max={20} className={numBox} value={p.cap} onChange={(e) => setP((x) => ({ ...x, cap: Math.max(1, Math.floor(Number(e.target.value)) || 1) }))} />
            반까지 {p.cap === 1 && <span className="text-xs text-stone-500">(겹침 금지)</span>}
          </label>
          <span className="flex items-center gap-1">
            <button className={chip(p.must)} onClick={() => setP((x) => ({ ...x, must: true }))} title="넘으면 위반으로 셈">반드시 지킴</button>
            <button className={chip(!p.must)} onClick={() => setP((x) => ({ ...x, must: false }))} title="넘으면 원칙 점수로 셈(중요도 8 정도)">되도록</button>
          </span>
        </div>
      ) : (
        <p className="text-sm text-stone-500 pt-4 border-t border-stone-200">아직 묶음이 없습니다. 위에서 새 묶음을 만드세요.</p>
      )}
      </div>
      {p && (
        <div>
          <p className="text-sm font-semibold text-stone-700 mb-2">
            &lsquo;{p.name}&rsquo; 묶음에 넣을 과목 <span className="font-normal text-xs text-stone-500">— 과목 {p.subjects.length}개{total > 0 && <> · {api.sem}학기 주 {total}시간</>}</span>
          </p>
          {byCat.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <span className="text-xs font-semibold text-stone-500 w-16">교과로</span>
              {[...byCat].map(([cat, set]) => {
                const ks = [...set];
                const n = ks.filter((k) => p.subjects.includes(k)).length;
                const on = n === ks.length;
                return (
                  <button
                    key={cat}
                    onClick={() => toggle(ks, on)}
                    className={`px-2.5 py-0.5 rounded-full text-xs border ${on ? "bg-teal-600 text-white border-teal-600" : n ? "bg-teal-50 text-teal-800 border-teal-400" : "bg-white text-stone-600 border-stone-300 hover:bg-teal-50"}`}
                    title={`${cat} 과목 ${ks.length}개(${ks.map((k) => k.replace("|", "학년 ")).join(", ")}) — 눌러서 모두 넣고 뺍니다`}
                  >{cat}{n > 0 && !on && ` ${n}/${ks.length}`}</button>
                );
              })}
            </div>
          )}
          <p className="text-xs text-stone-500 mb-1.5">과목 따로 고르기 — 눌러서 넣고 뺍니다.</p>
          <div className="space-y-2">
            {byGrade.map(({ g, ks }) => (
              <div key={g} className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2">
                <span className="text-xs font-semibold text-stone-500 w-16">{g}학년</span>
                {ks.map((k) => {
                  const on = p.subjects.includes(k);
                  const h = hoursOf.get(k);
                  return (
                    <button
                      key={k}
                      onClick={() => toggle([k], on)}
                      className={`px-2 py-0.5 rounded-full text-xs border ${on ? "bg-teal-600 text-white border-teal-600" : "bg-white text-stone-600 border-stone-300 hover:bg-teal-50"} ${h ? "" : "opacity-60"}`}
                      title={h ? `${api.sem}학기 주 ${h}시간` : `${api.sem}학기에는 이 과목 수업이 없습니다`}
                    >{k.slice(2)}</button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ⑤ 시수·점검 ──────────────────────────────────────────
const LEVEL_STYLE = {
  불가: "bg-rose-50 border-rose-200 text-rose-800",
  원칙: "bg-amber-50 border-amber-200 text-amber-800",
  경고: "bg-yellow-50 border-yellow-200 text-yellow-800",
  정보: "bg-sky-50 border-sky-200 text-sky-800",
};
export function CheckStep({ api }: { api: WeeklyApi }) {
  const { issues, loads, sem } = api;
  const [sort, setSort] = useState<"name" | "hours">("hours");
  const rows = [...loads].sort((a, b) => (sort === "name" ? a.teacher.localeCompare(b.teacher, "ko") : b.hours[sem] - a.hours[sem]));
  const count = (lv: string) => issues.filter((i) => i.level === lv).length;
  return (
    <div className="grid xl:grid-cols-2 gap-5">
      <div className={card}>
        <h3 className="font-bold text-stone-800 mb-1 flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-amber-600" /> 배치 전 점검</h3>
        <p className="text-sm text-stone-500 mb-3">
          {sem}학기를 배치하기 전에 숫자로 알 수 있는 문제입니다. 불가 {count("불가")} · 원칙 충돌 {count("원칙")} · 경고 {count("경고")} · 정보 {count("정보")}. 3연강처럼 배치해 봐야 아는 것은 다음 단계에서 봅니다.
        </p>
        <ul className="space-y-1.5">
          {issues.map((i, k) => (
            <li key={k} className={`border rounded-lg px-3 py-1.5 text-sm ${LEVEL_STYLE[i.level]}`}><b className="mr-2">{i.level}</b>{i.text}</li>
          ))}
          {!issues.length && <li className="text-sm text-emerald-700">문제가 없습니다.</li>}
        </ul>
      </div>
      <div className={card}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-stone-800">{sem}학기 교사별 시수 (자동 계산) {loads.length}명</h3>
          <div className="flex gap-1">
            <button className={chip(sort === "hours")} onClick={() => setSort("hours")}>시수순</button>
            <button className={chip(sort === "name")} onClick={() => setSort("name")}>이름순</button>
          </div>
        </div>
        <div className="max-h-[65vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white"><tr className="text-stone-600 border-b border-stone-200"><th className="text-left py-1.5">교사</th><th className="text-left">교과(군)</th><th className="text-left">학년</th><th className="text-right pr-2">시수</th></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.teacher} className="border-b border-stone-100">
                  <td className="py-1.5 font-medium text-stone-800">{l.teacher}</td>
                  <td className="text-stone-600">{l.categories.join(", ")}</td>
                  <td className={l.grades.length > 1 ? "text-amber-700" : "text-stone-600"}>{l.grades.join("·")}</td>
                  <td className={`text-right pr-2 ${l.hours[sem] >= 20 ? "text-rose-700 font-bold" : ""}`}>{l.hours[sem]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ⑥ 원칙 ──────────────────────────────────────────
export function PrinciplesStep({ api }: { api: WeeklyApi }) {
  const { state, update } = api;
  return (
    <div className={card}>
      <h3 className="font-bold text-stone-800 mb-1">시간표 원칙</h3>
      <CopyOtherSem api={api} keys={["principles"]} what="원칙" />
      <p className="text-sm text-stone-500 mb-4">다음 단계(배치 계산)에서 씁니다. 다 지킬 수 없으면 중요도가 낮은 원칙부터 양보하고, 그 이유를 숫자로 알려 줍니다. 중요도는 1(낮음)~10(높음)이고, &lsquo;반드시&rsquo;는 어기면 위반으로 셉니다.</p>
      <ul className="divide-y divide-stone-100">
        {PRINCIPLES.map((p) => {
          const v = state.principles[p.key];
          const set = (patch: Partial<typeof v>) => update((s) => ({ ...s, principles: { ...s.principles, [p.key]: { ...v, ...patch } } }));
          return (
            <li key={p.key} className="flex flex-wrap items-center gap-3 py-3">
              <label className="flex items-center gap-2 min-w-72 font-medium text-stone-800">
                <input type="checkbox" checked={v.on} onChange={(e) => set({ on: e.target.checked })} />
                {p.label.includes("N") ? (
                  <span className="flex items-center gap-1 whitespace-nowrap">
                    {p.label.split("N")[0]}
                    <input type="number" min={1} max={7} disabled={!v.on} className={`${numBox} disabled:opacity-40`} value={v.n ?? 3} onChange={(e) => set({ n: Math.max(1, Math.min(7, Number(e.target.value) || 3)) })} />
                    {p.label.split("N")[1]}
                  </span>
                ) : (
                  p.label
                )}
                {p.key === "teacherMaxDay" && (
                  <input type="number" min={1} max={10} disabled={!v.on} className={`${numBox} disabled:opacity-40`} value={v.n ?? 4} onChange={(e) => set({ n: Math.max(1, Math.min(10, Number(e.target.value) || 4)) })} />
                )}
              </label>
              <div className="flex gap-1">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((w) => (
                  <button key={w} disabled={!v.on} className={`${chip(levelOf(v) === w && v.on && !v.must)} !px-0 w-8 disabled:opacity-40`} onClick={() => set({ level: w, must: false })} title={`중요도 ${w}`}>
                    {w}
                  </button>
                ))}
                <button disabled={!v.on} className={`${chip(!!v.must && v.on)} disabled:opacity-40`} onClick={() => set({ must: true })} title="어기면 위반으로 셉니다">
                  반드시
                </button>
              </div>
              {(p.key === "noTriple" || p.key === "noQuad") && (
                <label className="flex items-center gap-1.5 text-sm text-stone-600">
                  <input type="checkbox" disabled={!v.on} checked={!!v.breakLunch} onChange={(e) => set({ breakLunch: e.target.checked })} />
                  점심시간에서 끊어 셈({state.frame.lunchAfter}교시와 {state.frame.lunchAfter + 1}교시는 이어지지 않은 것으로)
                </label>
              )}
              {p.hint && <span className="text-xs text-stone-500">{p.hint}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
