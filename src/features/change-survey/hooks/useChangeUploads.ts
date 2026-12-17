import { useCohortState } from "../../year-data/useCohortState";
import { CHANGE_OFFSETS } from "../../year-data/lib/cohortStore";
import * as XLSX from "xlsx-js-style";
import type { StudentTimeData } from "../../../types";
import type { ChangeGradeKey } from "../types";
import { changeStoreName, type ChangeSemester } from "../lib/semester";

/**
 * 타임별 선택과목 엑셀(2행 머리글, 학번 B열·이름 C열, 과목 열 H열부터 값 = 타임 문자) → 학생별 타임 맵.
 * 파일 업로드와 "타임 배정에서 직접 받기"가 같은 해석을 쓴다. 읽을 수 없으면 null.
 */
export function parseSampleBinary(bstr: string): StudentTimeData[] | null {
  const wb = XLSX.read(bstr, { type: "binary" });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];

  const json = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
  if (json.length < 2) return null;

  const subjectHeaders = json[1];
  const students: StudentTimeData[] = [];

  // H열(0-indexed 7)부터가 보통 첫 과목 열입니다(A순번~G과목수 = 7칸). 다만 학교마다
  // H열에 "반배정" 결과 열을 하나 더 끼워 넣는 경우가 있어, 그 헤더면 과목 열이 아니라고
  // 보고 I열(8)부터 읽습니다.
  const startCol = String(subjectHeaders[7] || "").trim() === "반배정" ? 8 : 7;

  for (let r = 2; r < json.length; r++) {
    const row = json[r];
    // 학번 칸이 "합계"인 행(있을 수도 없을 수도 있음)은 학생이 아니라 집계 행이므로 건너뜁니다.
    if (!row || row.length === 0 || !row[1] || String(row[1]).trim() === '합계') continue;

    const id = String(row[1]).trim();
    const name = String(row[2] || "");

    const timeSlotMap: Record<string, string> = {};
    // 타임 배정에서 같은 타임에 분반이 둘 이상인 과목은 칸 값이 "B1"/"B2"(타임 문자 + 분반 번호)로 온다.
    // 타임은 "B"로, 분반 번호는 따로(sections) 보관한다 — 그래야 학생이 B타임에서 빠지지 않고 알맞은 반에 들어간다.
    const sections: Record<string, number> = {};
    for (let c = startCol; c < row.length; c++) {
      const timeVal = row[c];
      if (timeVal !== undefined && timeVal !== null && subjectHeaders[c]) {
        const timeKey = String(timeVal).trim();
        if (timeKey) {
          const m = /^([A-Za-z])(\d+)$/.exec(timeKey);
          const slot = m ? m[1].toUpperCase() : timeKey;
          timeSlotMap[slot] = String(subjectHeaders[c]).trim();
          if (m) sections[slot] = Number(m[2]);
        }
      }
    }

    students.push({ id, name, timeSlotMap, ...(Object.keys(sections).length > 0 ? { sections } : {}) });
  }
  return students;
}

export function useChangeUploads(
  changeActiveGrade: ChangeGradeKey,
  semester: ChangeSemester,
  /** 학생 파일을 다시 올렸을 때 신청·확정 기록의 학번을 새 파일에 맞춰 옮긴다(lib/remapIds). 돌려준 문구를 완료 알림에 덧붙인다. */
  onStudentsReplaced?: (grade: ChangeGradeKey, oldStudents: StudentTimeData[], newStudents: StudentTimeData[]) => string,
) {
  // 학년 자리(2학년/3학년)별 데이터는 입학년도 기준으로 보관한다(작업 학년도를 바꿔도 입학년도를 따라감 — year-data/useCohortState)
  // 학기(1학기/2학기)마다 저장소 이름이 따로다(lib/semester.ts).
  const n = (field: string) => changeStoreName(semester, field);
  const [sampleRawData, setSampleRawData] = useCohortState<ChangeGradeKey, string | null>(n("sampleRawData"), CHANGE_OFFSETS, null);
  const [parsedSampleData, setParsedSampleData] = useCohortState<ChangeGradeKey, StudentTimeData[]>(n("parsedSampleData"), CHANGE_OFFSETS, []);

  const [grade2HistoryData, setGrade2HistoryData] = useCohortState<ChangeGradeKey, Record<string, string[]>>(n("grade2HistoryData"), CHANGE_OFFSETS, {});
  const [grade3Sem1HistoryData, setGrade3Sem1HistoryData] = useCohortState<ChangeGradeKey, Record<string, string[]>>(n("grade3Sem1HistoryData"), CHANGE_OFFSETS, {});
  const [extraUploads, setExtraUploads] = useCohortState<ChangeGradeKey, { grade2Optional: boolean; grade3Sem1: boolean }>(n("extraUploads"), CHANGE_OFFSETS, { grade2Optional: false, grade3Sem1: false });
  const [changeUploadNames, setChangeUploadNames] = useCohortState<ChangeGradeKey, { timetable: string | null; grade2Optional: string | null; grade3Sem1: string | null }>(n("changeUploadNames"), CHANGE_OFFSETS, { timetable: null, grade2Optional: null, grade3Sem1: null });

  const handleDeleteSampleUpload = () => {
    if (confirm("업로드된 파일을 삭제하시겠습니까?")) {
      setParsedSampleData(prev => ({ ...prev, [changeActiveGrade]: [] }));
      setChangeUploadNames(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], timetable: null } }));
    }
  };

  const handleDeleteExtraUpload = (key: 'grade2Optional' | 'grade3Sem1') => {
    if (confirm("업로드된 파일을 삭제하시겠습니까?")) {
      if (key === 'grade2Optional') {
        setGrade2HistoryData(prev => ({ ...prev, [changeActiveGrade]: {} }));
      } else {
        setGrade3Sem1HistoryData(prev => ({ ...prev, [changeActiveGrade]: {} }));
      }
      setExtraUploads(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], [key]: false } }));
      setChangeUploadNames(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], [key]: null } }));
    }
  };

  const handleExtraUpload = (key: 'grade2Optional' | 'grade3Sem1') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: "binary" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });

      const parsedData: Record<string, string[]> = {};

      if (key === 'grade2Optional') {
        if (json.length >= 2) {
          const headers = json[1];
          // handleChangeSampleUpload와 같은 이유(H열에 "반배정" 결과 열이 끼어드는 경우)로
          // 같은 자동 판별을 씁니다.
          const startCol = String(headers[7] || "").trim() === "반배정" ? 8 : 7;
          for (let i = 2; i < json.length; i++) {
            const row = json[i];
            if (!row || row.length === 0 || !row[1] || String(row[1]) === '합계') continue;
            const studentId = String(row[1]).trim();
            const subjects: string[] = [];
            for (let c = startCol; c < headers.length; c++) {
              if (row[c] && headers[c]) {
                const subj = String(headers[c]).trim();
                if (subj) subjects.push(subj);
              }
            }
            parsedData[studentId] = subjects;
          }
          setGrade2HistoryData(prev => ({ ...prev, [changeActiveGrade]: parsedData }));
        }
      } else if (key === 'grade3Sem1') {
        if (json.length >= 2) {
          const superHeaders = json[0];
          const headers = json[1];
          const startCol = String(headers[7] || "").trim() === "반배정" ? 8 : 7;

          for (let i = 2; i < json.length; i++) {
            const row = json[i];
            if (!row || row.length === 0 || !row[1] || String(row[1]) === '합계') continue;
            const studentId = String(row[1]).trim();
            const subjects: string[] = [];

            let currentSuper = "";
            for (let c = startCol; c < headers.length; c++) {
              const sHeader = String(superHeaders[c] || "").trim();
              if (sHeader) currentSuper = sHeader;

              if (currentSuper.includes('1학기') || currentSuper.includes('1,2학기')) {
                if (row[c] && headers[c]) {
                  const subj = String(headers[c]).trim();
                  if (subj) subjects.push(subj);
                }
              }
            }
            parsedData[studentId] = subjects;
          }
          setGrade3Sem1HistoryData(prev => ({ ...prev, [changeActiveGrade]: parsedData }));
        }
      }

      setExtraUploads(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], [key]: true } }));
      setChangeUploadNames(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], [key]: file.name } }));
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  };

  const handleChangeSampleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result as string;
      setSampleRawData(prev => ({ ...prev, [changeActiveGrade]: bstr }));
      const students = parseSampleBinary(bstr);
      if (!students) return;
      const oldStudents = parsedSampleData[changeActiveGrade] || [];

      setParsedSampleData(prev => ({
        ...prev,
        [changeActiveGrade]: students
      }));
      setChangeUploadNames(prev => ({ ...prev, [changeActiveGrade]: { ...prev[changeActiveGrade], timetable: file.name } }));

      const note = onStudentsReplaced?.(changeActiveGrade, oldStudents, students) ?? "";
      alert(`${changeActiveGrade === "grade2" ? "2학년" : "3학년"} 학생 데이터 ${students.length}명 파싱 완료!${note ? `\n\n${note}` : ""}`);
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  };

  return {
    sampleRawData, setSampleRawData,
    parsedSampleData, setParsedSampleData,
    grade2HistoryData, setGrade2HistoryData,
    grade3Sem1HistoryData, setGrade3Sem1HistoryData,
    extraUploads, setExtraUploads,
    changeUploadNames, setChangeUploadNames,
    handleDeleteSampleUpload,
    handleDeleteExtraUpload,
    handleExtraUpload,
    handleChangeSampleUpload,
  };
}
