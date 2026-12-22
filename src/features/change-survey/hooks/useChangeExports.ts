import * as XLSX from "xlsx-js-style";
import { saveWorkbook } from "@/lib/saveWorkbook";
import type { ChangeGradeKey, GradeStringArrays, Step6Row, TimetableData } from "../types";
import type { StudentTimeData } from "../../../types";
import { sameSubject } from "../lib/subjectMatch";
import { splitIntoColumns } from "../lib/sectionSplit";
import { riroColumns } from "../lib/riroColumns";
import { countPicks, repairShiftedFormulas } from "../lib/repairFormulas";
import { diagnoseIds, displayIdOf, makeIdLookup, makeShownId, sortForDisplay,type IdMode, type SortMode } from "../lib/rosterView";
import type { RosterStudent } from "../../year-data/lib/roster";

interface AdjustmentLogEntry {
  beforeStr: string;
  afterStr: string;
  status: 'success' | 'failed';
  reason?: string;
  source?: 'applicant' | 'arbitrary';
}

const thinBorder = {
  top: { style: "thin", color: { rgb: "000000" } },
  bottom: { style: "thin", color: { rgb: "000000" } },
  left: { style: "thin", color: { rgb: "000000" } },
  right: { style: "thin", color: { rgb: "000000" } }
};

/** 내려받는 파일 이름에 붙이는 시각 — 2026년 11월 28일 오후 11:35 → "261128-2335" */
export const fileStamp = () => {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(now.getFullYear() % 100)}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
};

export function useChangeExports(
  changeActiveGrade: ChangeGradeKey,
  parsedSampleData: { grade2: StudentTimeData[]; grade3: StudentTimeData[] },
  sampleRawData: { grade2: string | null; grade3: string | null },
  timetableData: TimetableData,
  timeSlots: GradeStringArrays,
  classCols: GradeStringArrays,
  adjustmentLogByGrade: Record<ChangeGradeKey, Record<string, AdjustmentLogEntry[]>>,
  step6Data: Step6Row[],
  /** 엑셀의 학번 기준과 타임별 명단 정렬(화면과 같은 설정). 반 배치에는 영향이 없다. */
  /** cohortOf = 학년 자리 → 그 학생들의 입학년도(리로스쿨 파일은 지금 보는 학년이 아닌 학년도 내려받으므로 따로 받는다) */
  rosterView: { idMode: IdMode; sortMode: SortMode; roster: RosterStudent[]; cohort?: number; cohortOf?: (g: ChangeGradeKey) => number } = { idMode: "file", sortMode: "id", roster: [] },
  /** 지금 보는 학기 이름("1학기"/"2학기") — 내려받는 파일 이름에 넣는다 */
  semesterLabel = "",
) {
  const idLookup = makeIdLookup(rosterView.roster, rosterView.cohort);
  const handleExportRoster = (isAfter: boolean) => {
    const wb = XLSX.utils.book_new();
    const grade = changeActiveGrade;
    const adjustmentLog = adjustmentLogByGrade[grade];
    const allStudents = parsedSampleData[grade] || [];
    const tSlots = timeSlots[grade] || [];
    const cols = classCols[grade] || [];
    const gTimetable = timetableData[grade] || {};

    if (tSlots.length === 0) {
      alert("다운로드할 데이터가 없습니다.");
      return;
    }

    tSlots.forEach(timeSlot => {
      const colStudents: Record<string, any[]> = {};
      cols.forEach(col => { colStudents[col] = []; });

      const subjectGroups: Record<string, { col: string, num: number, original: string }[]> = {};
      cols.forEach(col => {
        const cellSubject = gTimetable[timeSlot]?.[col]?.subject?.trim();
        if (!cellSubject) return;

        const match = cellSubject.match(/^(.*?)([\d\s]*)$/);
        const base = match ? match[1].trim() : cellSubject;
        const numMatch = cellSubject.match(/\d+/);
        const num = numMatch ? parseInt(numMatch[0], 10) : 1;

        if (!subjectGroups[base]) subjectGroups[base] = [];
        subjectGroups[base].push({ col, num, original: cellSubject });
      });

      Object.values(subjectGroups).forEach(group => {
        group.sort((a, b) => a.num - b.num);
      });

      const studentsByBase: Record<string, any[]> = {};
      allStudents.forEach(student => {
        const chosenSubject = student.timeSlotMap[timeSlot];
        if (!chosenSubject) return;

        let effectiveSubject = chosenSubject;
        if (isAfter) {
          const studentLogs = adjustmentLog[student.id];
          if (studentLogs) {
            let movedInto = null;
            let movedOut = false;
            for (const entry of studentLogs) {
              if (entry.status !== 'success') continue;
              const beforeMatch = entry.beforeStr.match(/^(.+)\(([^)]+)\)$/);
              const afterMatch = entry.afterStr.match(/^(.+)\(([^)]+)\)$/);
              if (beforeMatch && afterMatch) {
                const logBeforeSubject = beforeMatch[1];
                const logBeforeSlot = beforeMatch[2];
                const logAfterSubject = afterMatch[1];
                const logAfterSlot = afterMatch[2];

                if (logBeforeSlot === timeSlot && logBeforeSubject === chosenSubject) {
                  movedOut = true;
                }
                if (logAfterSlot === timeSlot) {
                  movedInto = logAfterSubject;
                }
              }
            }
            if (movedInto) {
              effectiveSubject = movedInto;
            } else if (movedOut) {
              effectiveSubject = '__REMOVED__';
            }
          }
        }
        if (effectiveSubject === '__REMOVED__') return;

        const matchedBase = Object.keys(subjectGroups).find(base => sameSubject(base, effectiveSubject));

        if (matchedBase) {
          if (!studentsByBase[matchedBase]) studentsByBase[matchedBase] = [];
          // 과목을 바꾸지 않은 학생만 처음 분반 번호를 유지한다
          studentsByBase[matchedBase].push(effectiveSubject === chosenSubject ? student : { ...student, sections: undefined });
        }
      });

      Object.keys(subjectGroups).forEach(base => {
        const students = studentsByBase[base] || [];
        students.sort((a, b) => {
          const numA = parseInt(a.id) || 0;
          const numB = parseInt(b.id) || 0;
          return numA - numB;
        });

        const group = subjectGroups[base];
        if (group.length === 0) return;

        // 타임 배정에서 온 분반 번호(B1/B2)가 있으면 그 반에, 없으면 학번순으로 같은 인원씩
        const split = splitIntoColumns(students, group, (s) => s.sections?.[timeSlot]);
        group.forEach(classInfo => {
          colStudents[classInfo.col] = split[classInfo.col];
        });
      });

      // 반 배치는 위에서 끝났다. 칸 안의 순서와 학번만 화면에서 고른 기준으로 바꾼다.
      const idOf = (s: { id: string }) => displayIdOf(s.id, idLookup, rosterView.idMode);
      Object.keys(colStudents).forEach(k => {
        colStudents[k] = sortForDisplay(colStudents[k], idOf, rosterView.sortMode);
      });

      const maxRows = Math.max(0, ...Object.values(colStudents).map(arr => arr.length));
      const wsData: any[][] = [];

      const row1: any[] = ["과목명"];
      const row2: any[] = ["강의실"];
      const row3: any[] = ["교사"];
      const row4: any[] = ["순번"];
      const merges: any[] = [];

      let currentColIdx = 1;
      cols.forEach((col) => {
        const teacher = gTimetable[timeSlot]?.[col]?.teacher || "-";
        const subject = gTimetable[timeSlot]?.[col]?.subject || "-";

        row1.push(subject, "");
        row2.push(col, "");
        row3.push(teacher, "");
        row4.push("학번", "이름");

        merges.push({ s: { r: 0, c: currentColIdx }, e: { r: 0, c: currentColIdx + 1 } });
        merges.push({ s: { r: 1, c: currentColIdx }, e: { r: 1, c: currentColIdx + 1 } });
        merges.push({ s: { r: 2, c: currentColIdx }, e: { r: 2, c: currentColIdx + 1 } });
        currentColIdx += 2;
      });

      wsData.push(row1, row2, row3, row4);

      for (let i = 0; i < maxRows; i++) {
        const dataRow: any[] = [i + 1];
        cols.forEach(col => {
          const student = colStudents[col][i];
          if (student) {
            dataRow.push(idOf(student), student.name);
          } else {
            dataRow.push("", "");
          }
        });
        wsData.push(dataRow);
      }

      const totalRow: any[] = ["총 인원"];
      let tColIdx = 1;
      cols.forEach(col => {
        const count = colStudents[col].length;
        totalRow.push(`${count}명`, "");
        merges.push({ s: { r: wsData.length, c: tColIdx }, e: { r: wsData.length, c: tColIdx + 1 } });
        tColIdx += 2;
      });
      wsData.push(totalRow);

      const ws = XLSX.utils.aoa_to_sheet(wsData);
      ws['!merges'] = merges;

      for (const cell in ws) {
        if (cell[0] === '!') continue;
        if (!ws[cell].s) ws[cell].s = {};
        ws[cell].s = {
          alignment: { horizontal: "center", vertical: "center" },
          border: thinBorder
        };
      }

      const wscols = [{ wpx: 60 }];
      for (let i = 0; i < cols.length * 2; i++) {
        wscols.push({ wpx: 80 });
      }
      ws['!cols'] = wscols;

      XLSX.utils.book_append_sheet(wb, ws, `${timeSlot}타임`);
    });

    const prefix = grade === 'grade2' ? '2학년' : '3학년';
    // 파일명: "2026학년도 입학생(2학년) 1학기 타임별 출석부 (261128-2335).xlsx" — 변경 후 명단(5단계)은 "출석부(최종)"
    // 입학년도·학년은 이 탭의 학년 기준
    const who = rosterView.cohort ? `${rosterView.cohort}학년도 입학생(${prefix})` : prefix;
    const kind = isAfter ? "타임별 출석부(최종)" : "타임별 출석부";
    saveWorkbook(wb, `${who} ${semesterLabel ? `${semesterLabel} ` : ""}${kind} (${fileStamp()}).xlsx`);
  };

  const handleExportAttendanceRoster = () => {
    const wb = XLSX.utils.book_new();
    const grade = changeActiveGrade;
    const adjustmentLog = adjustmentLogByGrade[grade];
    const allStudents = parsedSampleData[grade] || [];
    const tSlots = timeSlots[grade] || [];
    const cols = classCols[grade] || [];
    const gTimetable = timetableData[grade] || {};

    if (tSlots.length === 0) {
      alert("다운로드할 데이터가 없습니다.");
      return;
    }

    const wsData: any[][] = [];

    const headerRow: any[] = ["학년", "반"];
    tSlots.forEach(t => headerRow.push(`${t}타임`));
    headerRow.push("교사", "타임", "과목");
    for (let i = 1; i <= 34; i++) headerRow.push(`${i}`);
    for (let i = 1; i <= 34; i++) headerRow.push(`학번${i}`);
    wsData.push(headerRow);

    const tempRows: { gradeNum: number, classNum: number, timeSlot: string, row: any[] }[] = [];

    tSlots.forEach(timeSlot => {
      const colStudents: Record<string, any[]> = {};
      cols.forEach(col => { colStudents[col] = []; });

      const subjectGroups: Record<string, { col: string, num: number, original: string }[]> = {};
      cols.forEach(col => {
        const cellSubject = gTimetable[timeSlot]?.[col]?.subject?.trim();
        if (!cellSubject) return;

        const match = cellSubject.match(/^(.*?)([\d\s]*)$/);
        const base = match ? match[1].trim() : cellSubject;
        const numMatch = cellSubject.match(/\d+/);
        const num = numMatch ? parseInt(numMatch[0], 10) : 1;

        if (!subjectGroups[base]) subjectGroups[base] = [];
        subjectGroups[base].push({ col, num, original: cellSubject });
      });

      Object.values(subjectGroups).forEach(group => {
        group.sort((a, b) => a.num - b.num);
      });

      const studentsByBase: Record<string, any[]> = {};
      allStudents.forEach(student => {
        const chosenSubject = student.timeSlotMap[timeSlot];
        if (!chosenSubject) return;

        let effectiveSubject = chosenSubject;
        const studentLogs = adjustmentLog[student.id];
        if (studentLogs) {
          let movedInto = null;
          let movedOut = false;
          for (const entry of studentLogs) {
            if (entry.status !== 'success') continue;
            const beforeMatch = entry.beforeStr.match(/^(.+)\(([^)]+)\)$/);
            const afterMatch = entry.afterStr.match(/^(.+)\(([^)]+)\)$/);
            if (beforeMatch && afterMatch) {
              const logBeforeSubject = beforeMatch[1];
              const logBeforeSlot = beforeMatch[2];
              const logAfterSubject = afterMatch[1];
              const logAfterSlot = afterMatch[2];

              if (logBeforeSlot === timeSlot && logBeforeSubject === chosenSubject) {
                movedOut = true;
              }
              if (logAfterSlot === timeSlot) {
                movedInto = logAfterSubject;
              }
            }
          }
          if (movedInto) {
            effectiveSubject = movedInto;
          } else if (movedOut) {
            effectiveSubject = '__REMOVED__';
          }
        }
        if (effectiveSubject === '__REMOVED__') return;

        const matchedBase = Object.keys(subjectGroups).find(base => sameSubject(base, effectiveSubject));

        if (matchedBase) {
          if (!studentsByBase[matchedBase]) studentsByBase[matchedBase] = [];
          // 과목을 바꾸지 않은 학생만 처음 분반 번호를 유지한다
          studentsByBase[matchedBase].push(effectiveSubject === chosenSubject ? student : { ...student, sections: undefined });
        }
      });

      Object.keys(subjectGroups).forEach(base => {
        const students = studentsByBase[base] || [];
        students.sort((a, b) => {
          const numA = parseInt(a.id) || 0;
          const numB = parseInt(b.id) || 0;
          return numA - numB;
        });

        const group = subjectGroups[base];
        if (group.length === 0) return;

        // 타임 배정에서 온 분반 번호(B1/B2)가 있으면 그 반에, 없으면 학번순으로 같은 인원씩
        const split = splitIntoColumns(students, group, (s) => s.sections?.[timeSlot]);
        group.forEach(classInfo => {
          colStudents[classInfo.col] = split[classInfo.col];
        });
      });

      // 반 배치는 위에서 끝났다. 칸 안의 순서와 학번만 화면에서 고른 학번 기준으로 바꾼다.
      const idOf = (s: { id: string }) => displayIdOf(s.id, idLookup, rosterView.idMode);

      cols.forEach(col => {
        const teacher = gTimetable[timeSlot]?.[col]?.teacher || "-";
        const subjectRaw = gTimetable[timeSlot]?.[col]?.subject;
        if (!subjectRaw) return;

        const match = subjectRaw.match(/^(.*?)([\d\s]*)$/);
        const baseSubject = match ? match[1].trim() : subjectRaw;

        const students = sortForDisplay(colStudents[col] || [], idOf, "id");

        let gradeStr = "";
        let classStr = "";
        const colMatch = col.match(/^(\d+)-(\d+)$/);
        if (colMatch) {
          gradeStr = colMatch[1];
          classStr = colMatch[2];
        } else {
          gradeStr = col;
        }

        const row: any[] = [gradeStr, classStr];
        tSlots.forEach(t => {
          if (t === timeSlot) {
            row.push(baseSubject);
          } else {
            row.push("");
          }
        });
        row.push(teacher, timeSlot, baseSubject);

        for (let i = 0; i < 34; i++) {
          row.push(students[i] ? students[i].name : "");
        }
        for (let i = 0; i < 34; i++) {
          row.push(students[i] ? idOf(students[i]) : "");
        }

        tempRows.push({
          gradeNum: parseInt(gradeStr) || 0,
          classNum: parseInt(classStr) || 0,
          timeSlot: timeSlot,
          row: row
        });
      });
    });

    tempRows.sort((a, b) => {
      if (a.gradeNum !== b.gradeNum) return a.gradeNum - b.gradeNum;
      if (a.classNum !== b.classNum) return a.classNum - b.classNum;
      return a.timeSlot.localeCompare(b.timeSlot);
    });

    tempRows.forEach(item => wsData.push(item.row));

    const ws = XLSX.utils.aoa_to_sheet(wsData);

    for (const cell in ws) {
      if (cell[0] === '!') continue;
      if (!ws[cell].s) ws[cell].s = {};
      ws[cell].s = {
        alignment: { horizontal: "center", vertical: "center" },
        border: thinBorder
      };
    }

    const prefix = grade === 'grade2' ? '2학년' : '3학년';
    XLSX.utils.book_append_sheet(wb, ws, `출석부 명단`);
    // 파일명: "2026학년도 입학생(2학년) 1학기 출석부 표지 명단 (261128-2335).xlsx"
    const who = rosterView.cohort ? `${rosterView.cohort}학년도 입학생(${prefix})` : prefix;
    saveWorkbook(wb, `${who} ${semesterLabel ? `${semesterLabel} ` : ""}출석부 표지 명단 (${fileStamp()}).xlsx`);
  };

  const handleExportChanges = () => {
    const grade = changeActiveGrade;
    const adjustmentLog = adjustmentLogByGrade[grade];
    const gradeNum = grade === 'grade2' ? '2' : '3';

    // 화면의 결과 표처럼 변경 기록(adjustmentLog)에서 학생을 뽑는다 — "확정"하면 신청 표는 비워지므로 신청 표에서 뽑으면 확정분이 빠진다.
    const gradeStudents = parsedSampleData[grade] || [];
    const nameById = new Map(gradeStudents.map(s => [String(s.id), s.name]));
    const shownId = makeShownId(gradeStudents, idLookup, rosterView.idMode);
    const studentIds = Object.keys(adjustmentLog)
      .filter(id => nameById.has(id))
      .sort((a, b) => shownId(a).localeCompare(shownId(b), undefined, { numeric: true }));

    const createSheet = (title: string, sourceFilter: string) => {
      const rows: any[][] = [];
      const merges: any[] = [];
      let changeIndex = 1;
      let count = 0;

      studentIds.forEach(studentId => {
        const logs = adjustmentLog[studentId] || [];
        const studentName = nameById.get(studentId) || "";
        const validLogs = logs.filter(log => log.status === 'success' && log.source === sourceFilter);

        if (validLogs.length > 0) {
          validLogs.forEach((log, index) => {
            rows.push([
              index === 0 ? changeIndex : "",
              index === 0 ? shownId(studentId) : "",
              index === 0 ? studentName : "",
              log.beforeStr,
              "→",
              log.afterStr
            ]);
          });

          if (validLogs.length > 1) {
            const startRow = rows.length - validLogs.length + 2;
            const endRow = rows.length + 1;
            merges.push({ s: { r: startRow, c: 0 }, e: { r: endRow, c: 0 } });
            merges.push({ s: { r: startRow, c: 1 }, e: { r: endRow, c: 1 } });
            merges.push({ s: { r: startRow, c: 2 }, e: { r: endRow, c: 2 } });
          }
          changeIndex++;
          count++;
        }
      });

      if (count === 0) return null;

      const wsData = [
        [`${title} (${count}명)`, "", "", "", "", ""],
        ["순번", "학번", "이름", "변경전", "→", "변경후"],
        ...rows
      ];

      const ws = XLSX.utils.aoa_to_sheet(wsData);
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } });
      ws['!merges'] = merges;

      for (const cell in ws) {
        if (cell[0] === '!') continue;
        if (!ws[cell].s) ws[cell].s = {};

        const rowIndex = parseInt(cell.replace(/\D/g, '')) - 1;

        ws[cell].s = {
          alignment: { horizontal: "center", vertical: "center" },
          border: thinBorder
        };

        if (rowIndex === 0) {
          ws[cell].s.font = { sz: 16, bold: true };
        } else if (rowIndex === 1) {
          ws[cell].s.font = { bold: true };
        }
      }

      ws['!cols'] = [
        { wpx: 40 },
        { wpx: 70 },
        { wpx: 80 },
        { wpx: 180 },
        { wpx: 30 },
        { wpx: 180 },
      ];

      return ws;
    };

    const wsApplicant = createSheet(`${gradeNum}학년 ${semesterLabel} 수동 신청 변경 내역`, 'applicant');
    const wsArbitrary = createSheet(`${gradeNum}학년 ${semesterLabel} 인원 균등 분배 임의 변경 내역`, 'arbitrary');

    if (!wsApplicant && !wsArbitrary) {
      alert("다운로드할 변경 내역이 없습니다.");
      return;
    }

    const wb = XLSX.utils.book_new();
    if (wsApplicant) XLSX.utils.book_append_sheet(wb, wsApplicant, "신청자 변경내역");
    if (wsArbitrary) XLSX.utils.book_append_sheet(wb, wsArbitrary, "임의 변경내역");

    saveWorkbook(wb, `${gradeNum}학년_선택과목_변경내역.xlsx`);
  };

  const handleDownloadRiroschool = (grade: "grade2" | "grade3") => {
    const adjustmentLog = adjustmentLogByGrade[grade];
    const rawData = sampleRawData[grade];
    if (!rawData) {
      alert("원본 엑셀 데이터가 없습니다. 1단계에서 파일을 다시 업로드해주세요.");
      return;
    }

    try {
      const wb = XLSX.read(rawData, { type: "binary" });
      const sheetName = wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
      if (json.length < 2) {
        alert("데이터 형식이 올바르지 않습니다.");
        return;
      }

      // 학번 칸은 화면의 "학번 기준"대로 적는다(변경이 없는 학생도). 학생은 파일 학번으로 찾고 칸만 바꾼다.
      const lookup = makeIdLookup(rosterView.roster, rosterView.cohortOf?.(grade) ?? rosterView.cohort);
      const isStudentRow = (row: unknown[] | undefined) => !!row && row.length > 0 && !!row[1] && String(row[1]).trim() !== "합계";
      if (rosterView.idMode !== "file") {
        const ids = json.slice(2).filter(isStudentRow).map((row) => String(row[1]).trim());
        const { notInRoster, noGradeId } = diagnoseIds(ids, lookup, rosterView.idMode);
        const miss = [...notInRoster, ...noGradeId];
        if (miss.length > 0 && !window.confirm(`${ids.length}명 중 ${miss.length}명은 학생 명단에서 ${rosterView.idMode}학년 때 학번을 찾지 못해 파일의 학번 그대로 나갑니다(예: ${miss.slice(0, 3).join(", ")}).\n계속할까요?`)) return;
      }

      const subjectHeaders = json[1];
      const norm = (s: string) => s.replace(/\s+/g, '').replace(/Ⅰ/g, 'I').replace(/Ⅱ/g, 'II').replace(/Ⅲ/g, 'III');
      // 과목 열 시작은 올릴 때(useChangeUploads)와 같은 규칙: H열 머리글이 "반배정"이면 I열, 아니면 H열부터.
      // 예전엔 I열로 고정돼 반배정 열이 없는 파일이면 H열 과목의 변경이 빠졌다.
      const startCol = String(subjectHeaders[7] || "").trim() === "반배정" ? 8 : 7;
      // 1·2학기에 모두 열린 과목은 같은 이름 열이 둘이라 지금 학기 열에서만 찾는다(lib/riroColumns).
      // 칸 지우기도 그 학기 열만 — 다른 학기 표시는 건드리지 않는다.
      const lastCol = XLSX.utils.decode_range(sheet['!ref'] || "A1:A1").e.c;
      const { colMap: subjectColMap, cols: semesterCols } = riroColumns(json[0] ?? [], subjectHeaders, startCol, lastCol, semesterLabel, norm);

      for (let r = 2; r < json.length; r++) {
        const row = json[r];
        if (!isStudentRow(row)) continue;
        const studentId = String(row[1]).trim();

        const shownId = displayIdOf(studentId, lookup, rosterView.idMode);
        if (shownId !== studentId) {
          const addr = XLSX.utils.encode_cell({ r, c: 1 });
          const old = sheet[addr];
          const asNumber = old?.t === "n" && Number.isFinite(Number(shownId));
          const next = { ...(old ?? {}), t: asNumber ? "n" : "s", v: asNumber ? Number(shownId) : shownId };
          delete next.w;
          sheet[addr] = next;
        }

        const logs = adjustmentLog[studentId];
        const hasChanges = logs && logs.some(l => l.status === 'success' && (l.source === 'applicant' || l.source === 'arbitrary'));

        if (hasChanges) {
          const studentInitData = parsedSampleData[grade].find(s => s.id === studentId);
          if (!studentInitData) continue;

          const finalTimeSlotMap = { ...studentInitData.timeSlotMap };

          logs.forEach(l => {
            if (l.status !== 'success' || (l.source !== 'applicant' && l.source !== 'arbitrary')) return;

            let beforeSubj = l.beforeStr;
            let afterSubj = l.afterStr;
            let beforeSlot = "";
            let afterSlot = "";

            const timeSlotsForGrade = timeSlots[grade] || [];
            for (const slot of timeSlotsForGrade) {
              if (l.beforeStr.endsWith(`(${slot})`)) {
                beforeSubj = l.beforeStr.slice(0, -(slot.length + 2));
                beforeSlot = slot;
              }
              if (l.afterStr.endsWith(`(${slot})`)) {
                afterSubj = l.afterStr.slice(0, -(slot.length + 2));
                afterSlot = slot;
              }
            }
            if (!beforeSlot) {
              const match = l.beforeStr.match(/^(.+)\(([^)]+)\)$/);
              if (match) { beforeSubj = match[1]; beforeSlot = match[2]; }
            }
            if (!afterSlot) {
              const match = l.afterStr.match(/^(.+)\(([^)]+)\)$/);
              if (match) { afterSubj = match[1]; afterSlot = match[2]; }
            }

            if (beforeSlot && finalTimeSlotMap[beforeSlot] && norm(finalTimeSlotMap[beforeSlot]) === norm(beforeSubj)) {
              delete finalTimeSlotMap[beforeSlot];
            }
            if (afterSlot) {
              finalTimeSlotMap[afterSlot] = afterSubj;
            }
          });

          for (const c of semesterCols) {
            const cellRef = XLSX.utils.encode_cell({ r, c });
            if (sheet[cellRef]) {
              delete sheet[cellRef];
            }
          }

          Object.entries(finalTimeSlotMap).forEach(([slot, subj]) => {
            const col = subjectColMap[norm(subj)];
            if (col !== undefined) {
              sheet[XLSX.utils.encode_cell({ r, c: col })] = { t: 's', v: slot };
            }
          });
        }
      }

      // 옛 수정본에서 온 파일은 합계·과목수 수식이 한 행씩 밀려 있다(순환 참조 경고) — 행은 두고 수식만 고친다
      repairShiftedFormulas(sheet);
      // 선택 칸이 1이 아니라 타임 글자라 SUM은 0 — 과목수·합계를 COUNTA로 세고 값도 채운다
      countPicks(sheet);
      saveWorkbook(wb, `${grade === 'grade2' ? '2학년' : '3학년'}_리로스쿨_업로드용_최종.xlsx`);
    } catch (e) {
      console.error(e);
      alert("엑셀 생성 중 오류가 발생했습니다.");
    }
  };

  const handleExportStep6 = () => {
    if (step6Data.length === 0) return;

    const aoa: any[][] = [];
    const gradeNum = changeActiveGrade === "grade2" ? 2 : 3;

    aoa.push([`${gradeNum}학년 다년도 분석 결과`]);
    const timeSlotsForGrade = timeSlots[changeActiveGrade] || [];

    aoa.push([
      "순번", "학번", "이름", "과거 이수 과목", `${semesterLabel} 과목`,...timeSlotsForGrade.slice(1).map(() => ""), "기초과목", "사회", "과학", "비고(중복/위계)"
    ]);
    aoa.push([
      "", "", "", "", ...timeSlotsForGrade, "", "", "", ""
    ]);

    const shownId = makeShownId(step6Data, idLookup, rosterView.idMode);
    sortForDisplay(step6Data, (r) => shownId(r.id), "id").forEach((student, idx) => {
      const remarks: string[] = [];
      if (student.basicCount >= 10) remarks.push("기초과목 최대학점 초과");
      if (student.duplicateSubjects?.length) remarks.push(`중복: ${student.duplicateSubjects.join(", ")}`);
      if (student.hierarchyViolations?.length) remarks.push(student.hierarchyViolations.map((v: any) => v.message).join(", "));
      if (student.missingCategories?.length) remarks.push(student.missingCategories.map((c) => `${c} 과목 이수 필요`).join(", "));

      aoa.push([
        idx + 1,
        shownId(student.id),
        student.name,
        student.completedBefore.join(", "),
        ...timeSlotsForGrade.map(slot => student.currentSubjectsMap?.[slot] || ""),
        student.basicCount || 0,
        student.socialCount || 0,
        student.scienceCount || 0,
        remarks.join(" / ")
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    const tc = 4 + timeSlotsForGrade.length;
    ws["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: tc + 3 } },
      { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
      { s: { r: 1, c: 1 }, e: { r: 2, c: 1 } },
      { s: { r: 1, c: 2 }, e: { r: 2, c: 2 } },
      { s: { r: 1, c: 3 }, e: { r: 2, c: 3 } },
      { s: { r: 1, c: 4 }, e: { r: 1, c: tc - 1 } },
      { s: { r: 1, c: tc }, e: { r: 2, c: tc } },
      { s: { r: 1, c: tc + 1 }, e: { r: 2, c: tc + 1 } },
      { s: { r: 1, c: tc + 2 }, e: { r: 2, c: tc + 2 } },
      { s: { r: 1, c: tc + 3 }, e: { r: 2, c: tc + 3 } }
    ];

    ws["!cols"] = [
      { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 40 }, ...timeSlotsForGrade.map(() => ({ wch: 12 })), { wch: 10 }, { wch: 8 }, { wch: 8 }, { wch: 40 }
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "다년도분석");
    saveWorkbook(wb, `${gradeNum}학년_다년도분석결과.xlsx`);
  };

  const handleExportTimetable = () => {
    const gradeLabel = changeActiveGrade === "grade2" ? "2학년" : "3학년";
    const gradeData = timetableData[changeActiveGrade];
    if (!gradeData) return;

    const cols = classCols[changeActiveGrade] || [];
    const slots = timeSlots[changeActiveGrade] || [];

    const aoa: any[][] = [];

    // Title
    aoa.push([`${gradeLabel} 타임별 시간표`]);
    aoa.push([]);

    // Headers
    const headerRow = ["타임", ...cols];
    aoa.push(headerRow);

    // Data
    slots.forEach(slot => {
      const row1: any[] = [slot]; // Subject row
      const row2: any[] = [""];   // Teacher row
      cols.forEach(col => {
        const subject = gradeData[slot]?.[col]?.subject || "";
        const teacher = gradeData[slot]?.[col]?.teacher || "";

        row1.push(subject);
        row2.push(teacher);
      });
      aoa.push(row1);
      aoa.push(row2);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    const merges = [];
    merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: cols.length } }); // Title

    // Merge time col for each slot
    let currentR = 3;
    slots.forEach(() => {
      merges.push({ s: { r: currentR, c: 0 }, e: { r: currentR + 1, c: 0 } });
      currentR += 2;
    });

    ws["!merges"] = merges;

    // Styles
    const range = XLSX.utils.decode_range(ws["!ref"]!);
    const borderAll = thinBorder;
    const centerAlign = { vertical: "center", horizontal: "center", wrapText: true };
    const headerFill = { fgColor: { rgb: "E0E7FF" } }; // Light Indigo
    const timeColFill = { fgColor: { rgb: "F1F5F9" } }; // Slate 100

    for (let R = range.s.r; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
        if (!ws[cellRef]) ws[cellRef] = { t: 's', v: '' };

        ws[cellRef].s = {
          font: { name: "맑은 고딕", sz: 11, color: { rgb: "000000" } },
          alignment: centerAlign,
          border: borderAll
        };

        if (R === 0) {
          ws[cellRef].s.font.sz = 16;
          ws[cellRef].s.font.bold = true;
          ws[cellRef].s.border = {};
        } else if (R === 1) {
          ws[cellRef].s.border = {};
        } else if (R === 2) {
          ws[cellRef].s.fill = headerFill;
          ws[cellRef].s.font.bold = true;
        } else if (C === 0 && R > 2) {
          ws[cellRef].s.fill = timeColFill;
          ws[cellRef].s.font.bold = true;
        }

        // Bold the subject row (odd rows starting from 3)
        if (R % 2 === 1 && R >= 3 && C > 0) {
          ws[cellRef].s.font.bold = true;
        }
      }
    }

    // Col width
    const colWidths = [{ wch: 10 }];
    cols.forEach(() => {
      colWidths.push({ wch: 18 });
    });
    ws["!cols"] = colWidths;

    // Row height
    const rowHeights = [];
    for (let i = 0; i <= range.e.r; i++) {
      rowHeights.push({ hpt: 20 });
    }
    ws["!rows"] = rowHeights;

    XLSX.utils.book_append_sheet(wb, ws, "타임별시간표");
    // 파일명: "2026학년도 입학생(2학년) 1학기 타임별 시간표 (261128-2335).xlsx" — 입학년도·학년은 이 탭의 학년 기준
    const who = rosterView.cohort ? `${rosterView.cohort}학년도 입학생(${gradeLabel})` : gradeLabel;
    saveWorkbook(wb, `${who} ${semesterLabel ? `${semesterLabel} ` : ""}타임별 시간표 (${fileStamp()}).xlsx`);
  };

  return {
    handleExportRoster,
    handleExportAttendanceRoster,
    handleExportChanges,
    handleDownloadRiroschool,
    handleExportStep6,
    handleExportTimetable,
  };
}
