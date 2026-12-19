// 작업 내역(저장하기·불러오기) 파일을 읽고 쓰는 공용 함수.
// 6개 탭(기초자료·수요조사·본조사·타임배정·선택과목 변경·시간표 작성)이 같은 파일을 쓰므로 한곳에 둡니다.
//
// 저장: 기본은 gzip 으로 압축한 `.json.gz` (실제 학교 자료 기준 용량이 약 1/9). "JSON으로 내보내기"는 압축 없는 `.json`.
// 불러오기: 파일 맨 앞 두 바이트(1f 8b)로 압축 여부를 알아보므로 옛 `.json` 도 새 `.json.gz` 도 그대로 열립니다.

/** 불러오기 입력창이 받을 파일 종류 */
export const BACKUP_ACCEPT = ".json,.gz";

const isGzip = (bytes: Uint8Array) => bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

/** 저장 파일을 글자(JSON 문자열)로 읽습니다. 압축 파일이면 풀어서 돌려줍니다. */
export async function readBackupFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  if (isGzip(new Uint8Array(buf))) {
    if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 압축 파일을 풀 수 없습니다.");
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }
  return new TextDecoder("utf-8").decode(buf);
}

type PickerHandle = { createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> };

/**
 * 작업 내역을 파일로 저장합니다.
 * 저장 위치를 직접 고르게 showSaveFilePicker 를 먼저 시도하고, 안 되는 환경(임베디드 미리보기 등)에서는
 * 사용자가 취소한 게 아닌 한 일반 다운로드로 대체합니다 — 실패한 저장이 빈 파일을 남겨 나중에 불러올 때
 * 오류가 나는 걸 막기 위함입니다(실제로 겪음).
 * @param baseName 확장자를 뺀 파일 이름
 * @param compress true 면 `.json.gz`, false 면 압축 없는 `.json`
 */
export async function saveBackupFile(data: unknown, baseName: string, compress: boolean): Promise<void> {
  const json = JSON.stringify(data); // 들여쓰기 없이 한 줄로(용량 절감)
  // 압축을 못 하는 오래된 브라우저에서는 압축 없이 저장합니다.
  const gz = compress && typeof CompressionStream !== "undefined";
  const blob = gz
    ? await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).blob()
    : new Blob([json], { type: "application/json" });
  const suggestedName = baseName + (gz ? ".json.gz" : ".json");

  let saved = false;
  if ("showSaveFilePicker" in window) {
    try {
      const pick = (window as unknown as { showSaveFilePicker: (opts: unknown) => Promise<PickerHandle> }).showSaveFilePicker;
      const handle = await pick({
        suggestedName,
        types: [
          gz
            ? { description: "압축한 작업 파일", accept: { "application/gzip": [".gz"] } }
            : { description: "JSON 파일", accept: { "application/json": [".json"] } },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      saved = true;
    } catch (err) {
      if ((err as Error).name === "AbortError") return; // 사용자가 대화상자를 닫음 — 조용히 종료
      console.warn("showSaveFilePicker 저장 실패, 다운로드로 대체합니다:", err);
    }
  }
  if (!saved) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = suggestedName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Failed to save file:", err);
      window.alert("파일 저장 중 오류가 발생했습니다.");
    }
  }
}

// 각 탭이 window 에 올려 두는 묶음 읽기/쓰기 함수(getDemandBackup, loadDemandBackup 등).
type BackupWindow = Record<string, ((arg?: unknown) => unknown) | undefined>;

/** 모든 탭의 작업 내역을 한 묶음(version 3)으로 모아 저장합니다. 어느 탭에서 눌러도 같은 파일이 나옵니다. */
export async function saveAllBackups(baseName: string, compress: boolean): Promise<void> {
  const w = window as unknown as BackupWindow;
  const fullBackup = {
    version: 3,
    demand: w.getDemandBackup?.() || {},
    main: w.getMainBackup?.() || {},
    change: w.getChangeBackup?.() || {},
    timeAlloc: w.getTimeAllocBackup?.() || {},
    base: w.getBaseBackup?.() || {},
  };
  await saveBackupFile(fullBackup, baseName, compress);
}

/**
 * 저장 파일을 읽어 모든 탭에 나눠 넣습니다. version 1(묶음 이전) 파일도 받습니다.
 * @param invalidMsg 내용이 잘못됐을 때 띄울 문구(탭마다 예전 문구를 그대로 씀)
 * @param unreadableMsg 파일 자체를 못 읽었을 때 띄울 문구
 */
export async function loadAllBackups(
  file: File,
  invalidMsg = "파일 형식이 잘못되었습니다.",
  unreadableMsg = "파일을 읽을 수 없습니다.",
): Promise<void> {
  let content: string;
  try {
    content = await readBackupFile(file);
  } catch (err) {
    console.error("Failed to read file:", err);
    window.alert(unreadableMsg);
    return;
  }
  try {
    const parsed = JSON.parse(content);
    const w = window as unknown as BackupWindow;
    if (parsed.version >= 2) {
      w.loadDemandBackup?.(parsed.demand || {});
      w.loadMainBackup?.(parsed.main || {});
      w.loadChangeBackup?.(parsed.change || {});
      w.loadTimeAllocBackup?.(parsed.timeAlloc || {});
      w.loadBaseBackup?.(parsed.base || {});
    } else {
      w.loadDemandBackup?.(parsed);
      w.loadMainBackup?.(parsed);
      w.loadChangeBackup?.(parsed);
    }
    window.alert("작업 내역을 성공적으로 불러왔습니다.");
  } catch (err) {
    console.error("Failed to parse file:", err);
    window.alert(invalidMsg);
  }
}
