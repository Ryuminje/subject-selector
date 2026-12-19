// 내려받기 버튼의 "미리보기"를 위한 저장 창구.
// 평소에는 XLSX.writeFile 과 똑같이 파일을 저장하고, capturePreview() 안에서 불렸을 때만 저장하지 않고
// 그 통합문서의 앞부분을 가로챕니다 — 미리보기가 실제 내려받기와 같은 코드를 돌리므로 둘이 어긋나지 않습니다.
import * as XLSX from "xlsx-js-style";

export interface SheetPreview {
  name: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
  /** 보이는 범위 안의 병합 칸(0부터, rows 기준). */
  merges: { r: number; c: number; rs: number; cs: number }[];
}

export interface FilePreview {
  fileName: string;
  sheets: SheetPreview[];
  /** 문서(docx)일 때 앞부분 글줄. 표 한 줄은 칸을 " | "로 잇습니다. */
  lines?: string[];
}

export const MAX_ROWS = 15;
export const MAX_COLS = 15;

let catcher: ((p: FilePreview | Promise<FilePreview>) => void) | null = null;

/** xlsx·xlsx-js-style 어느 쪽 통합문서든 받습니다(구조가 같음). */
type AnyWorkBook = { SheetNames: string[]; Sheets: Record<string, unknown> };

function sheetPreview(name: string, ws: XLSX.WorkSheet): SheetPreview {
  // 빈 줄도 남겨야 병합 칸 위치가 맞습니다(엑셀에서 보이는 모양 그대로).
  const all = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: "", blankrows: true });
  const totalCols = all.reduce((m, r) => Math.max(m, r.length), 0);
  const origin = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).s : { r: 0, c: 0 };
  const merges = (ws["!merges"] ?? [])
    .map((m) => ({ r: m.s.r - origin.r, c: m.s.c - origin.c, er: m.e.r - origin.r, ec: m.e.c - origin.c }))
    .filter((m) => m.r >= 0 && m.c >= 0 && m.r < MAX_ROWS && m.c < MAX_COLS)
    .map((m) => ({ r: m.r, c: m.c, rs: Math.min(m.er, MAX_ROWS - 1) - m.r + 1, cs: Math.min(m.ec, MAX_COLS - 1) - m.c + 1 }));
  return {
    name,
    rows: all.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map((v) => String(v ?? ""))),
    totalRows: all.length,
    totalCols,
    merges,
  };
}

export function workbookPreview(wb: AnyWorkBook, fileName: string): FilePreview {
  const book = wb as unknown as XLSX.WorkBook;
  return { fileName, sheets: book.SheetNames.map((n) => sheetPreview(n, book.Sheets[n])) };
}

/** XLSX.writeFile 대신 쓰세요. 미리보기 중이면 저장하지 않고 앞부분만 넘깁니다. */
export function saveWorkbook(wb: AnyWorkBook, fileName: string): void {
  if (catcher) {
    catcher(workbookPreview(wb, fileName));
    return;
  }
  XLSX.writeFile(wb as unknown as XLSX.WorkBook, fileName);
}

/** 엑셀이 아닌 저장(Blob)도 같은 창구로 — 평소엔 save 를 그대로 부르고, 미리보기 중이면 파일 내용을 읽어 넘깁니다. */
export function saveBlob(blob: Blob, fileName: string, save: (b: Blob, n: string) => void | Promise<void>): void | Promise<void> {
  if (catcher) {
    catcher(blobPreview(blob, fileName));
    return;
  }
  return save(blob, fileName);
}

async function blobPreview(blob: Blob, fileName: string): Promise<FilePreview> {
  const buf = await blob.arrayBuffer();
  if (/\.docx$/i.test(fileName)) return { fileName, sheets: [], lines: await docxLines(buf) };
  return workbookPreview(XLSX.read(buf, { type: "array" }), fileName);
}

/** docx 본문을 문단·표 줄 순서대로 앞부분만 글로 뽑습니다. */
async function docxLines(buf: ArrayBuffer): Promise<string[]> {
  const { default: JSZip } = await import("jszip");
  const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")?.async("string");
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const textOf = (el: Element) => Array.from(el.getElementsByTagNameNS(W, "t")).map((t) => t.textContent ?? "").join("");
  const out: string[] = [];
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (out.length >= MAX_ROWS * 2) return;
      if (child.localName === "p") {
        const t = textOf(child).trim();
        if (t) out.push(t);
      } else if (child.localName === "tbl") {
        for (const tr of Array.from(child.getElementsByTagNameNS(W, "tr"))) {
          const cells = Array.from(tr.getElementsByTagNameNS(W, "tc")).map((tc) => textOf(tc).trim());
          if (cells.some(Boolean)) out.push(cells.join(" | "));
          if (out.length >= MAX_ROWS * 2) return;
        }
      } else walk(child);
    }
  };
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  if (body) walk(body);
  return out;
}

/**
 * run(실제 내려받기 함수)을 저장 없이 한 번 돌려 무엇이 저장될지 돌려줍니다.
 * run 이 Promise 를 돌려주면 끝날 때까지 기다립니다.
 * 그 사이 뜨는 알림·확인창(데이터 없음 등)과 던진 오류는 창 대신 note 로 돌려줍니다.
 */
export function capturePreview(run: () => unknown): Promise<{ preview: FilePreview | null; note?: string }> {
  // 미리보기끼리 겹치지 않게 차례로(가로채기 창구가 하나뿐이라)
  const job = (busy ?? Promise.resolve()).then(() => captureOnce(run));
  const mine = job.then(() => {});
  busy = mine;
  void mine.then(() => {
    if (busy === mine) busy = null;
  });
  return job;
}

let busy: Promise<void> | null = null;

/** 미리보기를 만드는 중이면 끝날 때 풀리는 Promise, 아니면 null. 그 사이 실제 내려받기는 끝난 뒤로 미뤄야 합니다. */
export function previewBusy(): Promise<void> | null {
  return busy;
}

async function captureOnce(run: () => unknown): Promise<{ preview: FilePreview | null; note?: string }> {
  let got: FilePreview | Promise<FilePreview> | null = null;
  let note: string | undefined;
  const realAlert = window.alert;
  const realConfirm = window.confirm;
  catcher = (p) => {
    got = p;
  };
  window.alert = (m?: unknown) => {
    note = String(m ?? "");
  };
  // 확인창은 "계속"으로 보고 진행(저장은 가로채므로 아무 일도 안 일어남), 물은 내용은 note 로 보여 줌
  window.confirm = (m?: string) => {
    note = String(m ?? "");
    return true;
  };
  let preview: FilePreview | null = null;
  try {
    await run();
    preview = got ? await got : null;
  } catch (e) {
    note = (e as Error)?.message || "미리보기를 만들지 못했습니다.";
  } finally {
    catcher = null;
    window.alert = realAlert;
    window.confirm = realConfirm;
  }
  return { preview, note };
}
