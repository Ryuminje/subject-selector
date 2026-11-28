"use client";

import React, { useMemo, useState } from "react";
import { ClipboardCopy, Download, Users } from "lucide-react";
import type { TimeAllocationApi } from "../hooks/useTimeAllocation";
import { useYearData } from "../../year-data/YearDataContext";
import { cohortLabels } from "../../year-data/lib/gradeLabels";
import { blockedBands, classKey, classLabel } from "../lib/bands";
import { studentRowsBySemester, timeLabel, type StudentRowsContext } from "../lib/studentRows";
import { buildSectionLabels } from "../lib/assign";
import { exportStudentTimesXlsx } from "../lib/exportExcel";
import { exportRiroschoolXlsx } from "../lib/exportRiroschool";
import { timetableForTransfer, type TimeAllocTransfer } from "../lib/exportTimetable";

interface Props {
  api: TimeAllocationApi;
  fileLabel: string;
  /** 본조사 탭에 업로드된 원본 엑셀(data URL) — 리로스쿨용 내보내기에만 씁니다. */
  getMainFileData?: (opts?: { includeOldId?: boolean }) => string | undefined;
}

export function StudentResultStep({ api, fileLabel, getMainFileData }: Props) {
  // 체크 해제됐지만 배치가 남은 과목(1학기 결과 등)까지 합쳐진 값을 씁니다.
  const { state, ctx, studentAssign: assign, numTimes, semesterKeys } = api;
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [msg, setMsg] = useState<string>("");
  // 진급 학번을 적용한 학생이 있을 때만 보이는 옵션 — 내보내기에 옛 학번 열을 덧붙인다
  const [withOldId, setWithOldId] = useState(false);
  // 선택과목 변경 탭으로 보낼 학기. 학기마다 같은 타임 문자를 써서 한 파일에 섞이면 변경 탭이 덮어쓰므로
  // 학기가 여럿이면 하나를 고른다(기본: 마지막 학기). "" 는 전체.
  const [changeSemester, setChangeSemester] = useState<string | null>(null);
  const { workYear } = useYearData();
  // Excel 내보내기에 적을 학번 — "cur" = 화면에 보이는 학번, "src" = 처음 불러온 파일의 학번, 1~3 = 그 학년 학번(기초자료 명단)
  const [outId, setOutId] = useState<"cur" | "src" | 1 | 2 | 3>("cur");

  // 분반이 타임 수보다 많아 겹친(A1/A2) 칸의 라벨 — 학생 루프 밖에서 한 번만 계산해 아래
  // 화면·TSV·Excel·리로스쿨 내보내기가 전부 같은 값을 공유합니다. 데이터가 없으면 빈 맵
  // (Hook 은 조건 없이 항상 호출해야 하므로 early return 보다 앞에 둡니다).
  const sectionLabels = useMemo(
    () => (ctx && assign ? buildSectionLabels(ctx, state.placement, assign, state.startLetter) : new Map<string, string>()),
    [ctx, state.placement, assign, state.startLetter],
  );

  if (!state.roster || !ctx || !assign) {
    return <p className="text-sm text-stone-500 py-8">타임 배정을 먼저 실행하세요.</p>;
  }

  const rosterSubjects = state.roster.subjects;
  const rowsCtx: StudentRowsContext = {
    numTimes,
    startLetter: state.startLetter,
    subjects: rosterSubjects,
    students: state.roster.students,
    semesterKeys,
    bySemester: ctx.bySemester,
  };
  // 고를 수 있는 출력 학번: 처음 불러온 파일의 학번은 기준 학번을 바꾼 학생이 있을 때만, 학년 학번은 명단에 있는 학년만
  const hasSrcId = state.roster.students.some((s) => s.srcId);
  const outIdValue = outId === "src" ? (hasSrcId ? "src" : "cur") : outId === "cur" || api.idChoices.some((c) => c.grade === outId) ? outId : "cur";
  // 화면·Excel·리로스쿨 엑셀·복사에 적을 학번(학생 순서 그대로). 화면의 학번이면 undefined — 배정 계산에는 항상 지금 학번을 씁니다.
  const shownIds = outIdValue === "cur" ? undefined : api.idsFor(outIdValue);
  const rosterStudents = state.roster.students;
  const rowOrder = rosterStudents.map((_, i) => i);
  if (shownIds) rowOrder.sort((a, b) => (Number(shownIds[a]) || 0) - (Number(shownIds[b]) || 0));
  const multiSemester = semesterKeys.length > 1;
  const exportSemester = multiSemester
    ? (changeSemester ?? semesterKeys[semesterKeys.length - 1])
    : undefined;

  // 리로스쿨(이동시간표 편성용) 엑셀과 같은 시트 전체를 탭으로 구분해 복사한다 — 엑셀 A1 에 붙여넣으면 내려받은 파일과 같은 표가 된다.
  const copyTsv = async () => {
    const data = getMainFileData?.({ includeOldId: withOldId });
    if (!data) {
      setMsg("본조사 탭에 업로드된 원본 엑셀이 없습니다. 본조사 탭에서 파일을 먼저 올리세요.");
      return;
    }
    let tsv: string | undefined;
    try {
      tsv = exportRiroschoolXlsx(data, rowsCtx, assign, "", undefined, { output: "tsv", displayIds: shownIds }).tsv;
    } catch (e) {
      console.error(e);
      setMsg((e as Error).message || "복사할 표를 만드는 중 오류가 발생했습니다.");
      return;
    }
    try {
      await navigator.clipboard.writeText(tsv ?? "");
      setMsg("복사되었습니다. 엑셀의 A1 칸에 붙여넣으세요.");
    } catch {
      setMsg("클립보드 접근이 거부되었습니다.");
    }
  };

  // 내려받는 파일 이름: "2027학년도 입학생(1학년) {무엇} (261128-2335)" — 학년은 작업 학년도 기준, 시각은 누른 때
  const downloadName = (what: string) => {
    const gradeNo = { pre1: 1, grade1: 2, grade2: 3 }[api.activeGrade];
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const stamp = `${p(now.getFullYear() % 100)}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    return `${cohortLabels(workYear)[api.activeGrade]}(${gradeNo}학년) ${what} (${stamp})`;
  };

  const exportXlsx = () => {
    exportStudentTimesXlsx(rowsCtx, assign, downloadName("타임배정결과"), sectionLabels, withOldId, shownIds);
    setMsg("엑셀 파일을 내려받았습니다.");
  };

  const exportRiro = () => {
    const data = getMainFileData?.({ includeOldId: withOldId });
    if (!data) {
      setMsg("본조사 탭에 업로드된 원본 엑셀이 없습니다. 본조사 탭에서 파일을 먼저 올리세요.");
      return;
    }
    try {
      // 분반이 겹친 B1·B2 도 모두 "B" 로 적는다(sectionLabels 를 넘기지 않으면 타임 문자만 나온다).
      // 변경 탭으로 보내는 쪽(sendToChange)은 변경 탭이 B1·B2 를 구분해 읽으므로 분반 표기를 그대로 둔다.
      const r = exportRiroschoolXlsx(
        data, rowsCtx, assign,
        downloadName("이동시간표 편성용 파일"),
        undefined,
        { displayIds: shownIds },
      );
      setMsg(
        `리로스쿨용 엑셀을 내려받았습니다 (학생 ${r.rows}명 · ${r.filled}칸 채움` +
          (r.unassigned ? ` · 미배정 ${r.unassigned}칸은 원본 값 유지)` : ")"),
      );
    } catch (e) {
      console.error(e);
      setMsg((e as Error).message || "엑셀 생성 중 오류가 발생했습니다.");
    }
  };

  // 선택과목 변경 탭으로 직접 보낸다 — 엑셀을 내려받아 다시 올릴 필요 없이, 같은 내용의 변경용 엑셀과 타임별 시간표를 넘긴다.
  const sendToChange = () => {
    if (api.activeGrade === "pre1") {
      setMsg("예비 1학년(입학 예정자)은 선택과목 변경 대상이 아닙니다. 현 1학년·2학년에서 보내세요.");
      return;
    }
    const data = getMainFileData?.({ includeOldId: false });
    if (!data) {
      setMsg("본조사 탭에 업로드된 원본 엑셀이 없습니다. 본조사 탭에서 파일을 먼저 올리세요.");
      return;
    }
    const send = (window as unknown as { receiveTimeAllocation?: (p: TimeAllocTransfer) => boolean }).receiveTimeAllocation;
    if (!send) {
      setMsg("선택과목 변경 탭을 찾을 수 없습니다.");
      return;
    }
    try {
      const r = exportRiroschoolXlsx(data, rowsCtx, assign, "", sectionLabels, { includeBands: true, semester: exportSemester, output: "binary" });
      if (!r.binary) throw new Error("엑셀 내용을 만들지 못했습니다.");
      const gradeNo = { pre1: 1, grade1: 2, grade2: 3 }[api.activeGrade];
      const timetable = timetableForTransfer(rowsCtx, state.placement, { gradeNo, includeBands: true, semester: exportSemester, pins: state.roomPins });
      const ok = send({
        grade: api.activeGrade,
        semester: exportSemester,
        label: `타임 배정에서 가져옴 (${fileLabel}${exportSemester ? ` · ${exportSemester}` : ""})`,
        binary: r.binary,
        timetable,
      });
      setMsg(ok ? `선택과목 변경 탭으로 보냈습니다 (학생 ${r.rows}명 · 타임 ${timetable.slots.length}개).` : "보내지 않았습니다.");
    } catch (e) {
      console.error(e);
      setMsg((e as Error).message || "보내는 중 오류가 발생했습니다.");
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <h2 className="text-2xl font-semibold text-stone-900 flex items-center gap-2">
        <Users className="w-6 h-6 text-amber-600 shrink-0" />
        학생별 결과
      </h2>

      <div className="flex flex-wrap items-center gap-2">
        {/* 출력 학번: 아래 표와 Excel 내보내기·리로스쿨 엑셀·복사해서 붙여넣기에 모두 적용됩니다(배정 계산과 선택과목 변경 탭으로 보내는 내용은 그대로). */}
        <label
          className="inline-flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-2xl border border-stone-300 bg-white text-sm text-stone-700"
          title="아래 표와 Excel 내보내기·리로스쿨 엑셀·복사해서 붙여넣기에 적는 학번입니다. 배정 결과 자체는 바뀌지 않습니다."
        >
          출력 학번
          <select
            value={outIdValue}
            onChange={(e) => {
              const v = e.target.value;
              setOutId(v === "cur" || v === "src" ? v : (Number(v) as 1 | 2 | 3));
            }}
            className="px-2 py-1.5 border border-stone-300 rounded-lg bg-white text-sm"
          >
            <option value="cur">배정 기준 학번</option>
            {hasSrcId && <option value="src">불러온 파일의 학번</option>}
            {api.idChoices.map((c) => (
              <option key={c.grade} value={c.grade}>{c.grade}학년 학번 ({c.count}/{state.roster!.students.length}명)</option>
            ))}
          </select>
        </label>
        <button
          onClick={exportXlsx}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl"
        >
          <Download className="w-4 h-4" /> 타임배정결과 엑셀
        </button>
        {/* 같은 내용을 파일로 받거나 복사해서 붙여넣는 두 방법이라 한 상자로 묶습니다 */}
        <div className="inline-flex items-center gap-2 p-1 rounded-2xl border border-sky-300 bg-sky-50">
          <button
            onClick={exportRiro}
            title="본조사 원본 파일의 선택 표시(1)를 배정된 타임 문자로 바꿔 내려받습니다."
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold rounded-xl"
          >
            <Download className="w-4 h-4" /> 리로스쿨(이동시간표 편성용) 엑셀
          </button>
          <button
            onClick={copyTsv}
            title="위 엑셀 파일과 같은 내용을 복사합니다. 엑셀의 A1 칸에 붙여넣으세요."
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-sky-100 border border-sky-300 text-sky-800 text-sm font-semibold rounded-xl"
          >
            <ClipboardCopy className="w-4 h-4" /> 복사해서 붙여넣기
          </button>
        </div>
        {/* 학기 선택은 이 버튼에만 적용되므로 한 상자로 묶어 보여 줍니다 */}
        <div className="inline-flex items-center gap-2 pl-3 pr-1 py-1 rounded-2xl border border-rose-300 bg-rose-50">
          {multiSemester && (
            <label className="inline-flex items-center gap-1.5 text-sm text-stone-700" title="학기마다 같은 타임 문자(A, B…)를 쓰므로 선택과목 변경 탭으로는 한 학기만 보냅니다">
              보낼 학기
              <select
                value={exportSemester}
                onChange={(e) => setChangeSemester(e.target.value)}
                className="px-2 py-1.5 border border-stone-300 rounded-lg bg-white text-sm"
              >
                {semesterKeys.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
          <button
            onClick={sendToChange}
            title="선택과목 변경 탭으로 학생별 타임과 타임별 시간표를 바로 보냅니다(엑셀을 내려받아 다시 올릴 필요 없음). 왼쪽에서 고른 학기 기준입니다."
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold rounded-xl"
          >
            선택과목 변경 탭으로 보내기
          </button>
        </div>
        {rosterSubjects && state.roster.students.some((s) => s.oldId) && (
          <label className="inline-flex items-center gap-1.5 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={withOldId}
              onChange={(e) => setWithOldId(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
            옛 학번도 함께 출력
          </label>
        )}
        <label className="inline-flex items-center gap-1.5 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={onlyUnassigned}
            onChange={(e) => setOnlyUnassigned(e.target.checked)}
          />
          미배정 학생만
        </label>
        {msg && <span className="text-sm text-stone-600">{msg}</span>}
      </div>

      <div className="overflow-auto border border-stone-200 rounded-xl">
        <table className="text-[11px] border-collapse whitespace-nowrap">
          <thead className="bg-stone-100">
            {multiSemester && (
              <tr>
                <th className="border border-stone-200 px-2 py-1" colSpan={4} />
                {semesterKeys.map((key) => (
                  <th key={key} className="border border-stone-200 px-2 py-1 bg-amber-50" colSpan={ctx.bySemester[key]?.ownTimes ?? numTimes}>
                    {key}
                  </th>
                ))}
                <th className="border border-stone-200 px-2 py-1" />
              </tr>
            )}
            <tr>
              <th className="border border-stone-200 px-2 py-1">순번</th>
              <th className="border border-stone-200 px-2 py-1">학번</th>
              <th className="border border-stone-200 px-2 py-1">반</th>
              <th className="border border-stone-200 px-2 py-1">이름</th>
              {semesterKeys.flatMap((key) =>
                Array.from({ length: ctx.bySemester[key]?.ownTimes ?? numTimes }, (_, t) => (
                  <th key={`${key}-${t}`} className="border border-stone-200 px-2 py-1">
                    {timeLabel({ startLetter: state.startLetter }, t)}
                  </th>
                )),
              )}
              <th className="border border-stone-200 px-2 py-1">미배정</th>
            </tr>
          </thead>
          <tbody>
            {rowOrder.map((i) => {
              const st = rosterStudents[i];
              const shownId = shownIds?.[i] ?? st.id;
              const u = assign.unassigned[i];
              if (onlyUnassigned && !u.length) return null;
              const bySem = studentRowsBySemester(rowsCtx, assign, i, sectionLabels);
              // 학기별 로컬 타임 인덱스라 차단 목록도 학기별로 따로 둡니다 — 합쳐서 보면
              // 2학기의 막힌 t가 1학기의 같은 번호 칸까지 잘못 물들일 수 있습니다.
              const blockedBySem: Record<string, number[]> = {};
              semesterKeys.forEach((key) => {
                const info = ctx.bySemester[key];
                blockedBySem[key] = info ? blockedBands(st.id, info.common, info.bandTimes) : [];
              });
              return (
                <tr key={st.id + i}>
                  <td className="border border-stone-200 px-2 py-1 text-center">{shownId === st.id ? st.no : shownId.slice(-2)}</td>
                  <td className="border border-stone-200 px-2 py-1">{shownId}</td>
                  <td className="border border-stone-200 px-2 py-1 text-center">
                    {classLabel(classKey(shownId))}
                  </td>
                  <td className="border border-stone-200 px-2 py-1">{st.name}</td>
                  {semesterKeys.flatMap((key) =>
                    (bySem[key] ?? []).map((name, t) => (
                      <td
                        key={`${key}-${t}`}
                        className={`border border-stone-200 px-2 py-1 ${blockedBySem[key]?.includes(t) ? "bg-emerald-50" : ""}`}
                      >
                        {name}
                      </td>
                    )),
                  )}
                  <td className={`border border-stone-200 px-2 py-1 ${u.length ? "text-rose-600" : ""}`}>
                    {u.map((s) => rosterSubjects[s].name).join(", ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
