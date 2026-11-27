import { useCohortState } from "../../year-data/useCohortState";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";
import type { ChangeGradeKey, TimetableData } from "../types";
import { changeStoreName, type ChangeSemester } from "../lib/semester";

const initialTimeSlots = ["A", "B", "C", "D", "E", "F", "G"];
const initialColsG2 = Array.from({ length: 9 }, (_, i) => `2-${i + 1}`);
const initialColsG3 = Array.from({ length: 9 }, (_, i) => `3-${i + 1}`);

export function useTimetableData(changeActiveGrade: ChangeGradeKey, semester: ChangeSemester) {
  // 학년 자리(2학년/3학년)별 시간표는 입학년도 기준으로 보관한다(작업 학년도를 바꿔도 입학년도를 따라감). 학기마다 따로 보관한다.
  const [timeSlots, setTimeSlots] = useCohortState<ChangeGradeKey, string[]>(changeStoreName(semester, "timeSlots"), CHANGE_OFFSETS, () => [...initialTimeSlots]);
  const [classCols, setClassCols] = useCohortState<ChangeGradeKey, string[]>(changeStoreName(semester, "classCols"), CHANGE_OFFSETS, (k) => (k === "grade2" ? [...initialColsG2] : [...initialColsG3]));
  const [timetableData, setTimetableData] = useCohortState<ChangeGradeKey, TimetableData[ChangeGradeKey]>(changeStoreName(semester, "timetableData"), CHANGE_OFFSETS, {});

  const handleTimetablePaste = (e: React.ClipboardEvent, startRowIndex: number, startColIndex: number, field: "subject" | "teacher") => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData("Text");
    if (!pastedText) return;

    const rows = pastedText.split(/\r\n|\n|\r/).filter(row => row.trim() !== "");
    const newData = { ...timetableData[changeActiveGrade] };

    const currentCols = classCols[changeActiveGrade];
    const currentRows = timeSlots[changeActiveGrade];
    const remainingSlots = currentRows.length - startRowIndex;

    // Auto-detect interleaved format: if pasting on "subject" field
    // and the number of rows is roughly 2x the remaining time slots,
    // treat odd rows as subjects and even rows as teachers.
    if (field === "subject" && rows.length > remainingSlots && rows.length >= remainingSlots * 2) {
      for (let pairIdx = 0; pairIdx < remainingSlots; pairIdx++) {
        const subjectRow = rows[pairIdx * 2];
        const teacherRow = rows[pairIdx * 2 + 1];
        const targetRow = currentRows[startRowIndex + pairIdx];
        if (!targetRow) continue;
        if (!newData[targetRow]) newData[targetRow] = {};

        if (subjectRow) {
          const subjectCells = subjectRow.split('\t');
          subjectCells.forEach((cell, cIdx) => {
            const targetCol = currentCols[startColIndex + cIdx];
            if (targetCol) {
              const existingCell = newData[targetRow][targetCol] || { subject: "", teacher: "" };
              newData[targetRow][targetCol] = { ...existingCell, subject: cell.trim() };
            }
          });
        }

        if (teacherRow) {
          const teacherCells = teacherRow.split('\t');
          teacherCells.forEach((cell, cIdx) => {
            const targetCol = currentCols[startColIndex + cIdx];
            if (targetCol) {
              const existingCell = newData[targetRow][targetCol] || { subject: "", teacher: "" };
              newData[targetRow][targetCol] = { ...existingCell, teacher: cell.trim() };
            }
          });
        }
      }
    } else {
      // Original single-field paste logic
      rows.forEach((row, rIdx) => {
        const cells = row.split('\t');
        const targetRow = currentRows[startRowIndex + rIdx];
        if (targetRow) {
          if (!newData[targetRow]) newData[targetRow] = {};
          cells.forEach((cell, cIdx) => {
            const targetCol = currentCols[startColIndex + cIdx];
            if (targetCol) {
              const existingCell = newData[targetRow][targetCol] || { subject: "", teacher: "" };
              newData[targetRow][targetCol] = { ...existingCell, [field]: cell.trim() };
            }
          });
        }
      });
    }

    setTimetableData(prev => ({
      ...prev,
      [changeActiveGrade]: newData
    }));
  };

  const addTimeSlot = () => {
    setTimeSlots(prev => {
      const current = prev[changeActiveGrade];
      const nextChar = String.fromCharCode(65 + current.length); // A, B, C...
      return { ...prev, [changeActiveGrade]: [...current, nextChar] };
    });
  };

  const addClassCol = () => {
    setClassCols(prev => {
      const current = prev[changeActiveGrade];
      const prefix = changeActiveGrade === "grade2" ? "2-" : "3-";
      return { ...prev, [changeActiveGrade]: [...current, `${prefix}${current.length + 1}`] };
    });
  };

  const removeTimeSlot = (idx: number) => {
    setTimeSlots(prev => {
      const current = [...prev[changeActiveGrade]];
      current.splice(idx, 1);
      return { ...prev, [changeActiveGrade]: current };
    });
  };

  const removeClassCol = (idx: number) => {
    setClassCols(prev => {
      const current = [...prev[changeActiveGrade]];
      current.splice(idx, 1);
      return { ...prev, [changeActiveGrade]: current };
    });
  };

  const updateTimetableCell = (row: string, col: string, field: "subject" | "teacher", value: string) => {
    setTimetableData(prev => ({
      ...prev,
      [changeActiveGrade]: {
        ...prev[changeActiveGrade],
        [row]: {
          ...(prev[changeActiveGrade][row] || {}),
          [col]: {
            ...(prev[changeActiveGrade][row]?.[col] || { subject: "", teacher: "" }),
            [field]: value
          }
        }
      }
    }));
  };

  // 칸 내용(과목명·교사명)만 비웁니다 — 타임/반 자체를 없애는 removeTimeSlot·removeClassCol과 다릅니다.
  // row만 주면 그 타임 행, col만 주면 그 반 열, 둘 다 없으면 이 학년 시간표 전체.
  const clearTimetable = ({ row, col }: { row?: string; col?: string } = {}) => {
    setTimetableData(prev => {
      const grade = { ...prev[changeActiveGrade] };
      Object.keys(grade).forEach(r => {
        if (row && r !== row) return;
        grade[r] = { ...grade[r] };
        Object.keys(grade[r]).forEach(c => {
          if (!col || c === col) delete grade[r][c];
        });
      });
      return { ...prev, [changeActiveGrade]: grade };
    });
  };

  // 두 반(열)의 칸 내용(과목명·교사명)을 서로 맞바꿉니다. 반 이름(2-3 등)은 그대로입니다.
  const swapColumns = (a: string, b: string) => {
    if (a === b) return;
    setTimetableData(prev => {
      const grade = { ...prev[changeActiveGrade] };
      Object.keys(grade).forEach(r => {
        const row = { ...grade[r] };
        const ca = row[a];
        const cb = row[b];
        if (cb !== undefined) row[a] = cb; else delete row[a];
        if (ca !== undefined) row[b] = ca; else delete row[b];
        grade[r] = row;
      });
      return { ...prev, [changeActiveGrade]: grade };
    });
  };

  return {
    clearTimetable,
    swapColumns,
    timeSlots,
    setTimeSlots,
    classCols,
    setClassCols,
    timetableData,
    setTimetableData,
    handleTimetablePaste,
    addTimeSlot,
    addClassCol,
    removeTimeSlot,
    removeClassCol,
    updateTimetableCell,
  };
}
