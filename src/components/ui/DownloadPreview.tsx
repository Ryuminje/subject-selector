"use client";

// 내려받기 버튼을 감싸, 마우스를 올리면 그 버튼이 저장할 파일의 앞부분을 작은 표로 보여 줍니다.
// run 에는 실제 내려받기 함수(저장만 하는 부분)를 넘기세요 — 화면 메시지를 바꾸는 코드는 빼고.
// 저장은 src/lib/saveWorkbook.ts 의 saveWorkbook 을 거쳐야 가로챌 수 있습니다.
import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { capturePreview, previewBusy, MAX_COLS as COLS, type FilePreview } from "@/lib/saveWorkbook";

interface Props {
  run: () => unknown;
  /** 미리보기 위에 붙는 한 줄 설명(예전 title 문구). */
  desc?: string;
  /** 감싸는 칸의 클래스. 기본 contents — 칸이 배치에 끼지 않아 버튼 모양·줄바꿈이 감싸기 전과 똑같습니다. */
  className?: string;
  children: ReactNode;
}

const OPEN_DELAY = 300;
const WIDTH = 900;

export function DownloadPreview({ run, desc, className = "contents", children }: Props) {
  const wrap = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const [view, setView] = useState<{ preview: FilePreview | null; note?: string; top?: number; bottom?: number; maxHeight: number; left: number; width: number } | null>(null);

  const open = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // contents 칸은 자기 크기가 없으므로 안의 버튼 위치를 잽니다
      const r = (wrap.current?.firstElementChild ?? wrap.current)?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(WIDTH, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      // 아래가 모자라면(표 15줄 ≈ 460px) 공간이 더 넓은 쪽으로 띄우고, 그 공간을 넘는 부분은 잘라 냄
      const below = window.innerHeight - r.bottom - 14;
      const above = r.top - 14;
      const up = below < 460 && above > below;
      const pos = up ? { bottom: window.innerHeight - r.top + 6, maxHeight: above } : { top: r.bottom + 6, maxHeight: below };
      const id = ++seq.current;
      void capturePreview(run).then((res) => {
        if (id === seq.current) setView({ ...res, ...pos, left, width });
      });
    }, OPEN_DELAY);
  };
  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    seq.current++;
    setView(null);
  };
  // 미리보기를 만드는 도중에 누르면 그 저장이 가로채이므로, 다 만든 뒤에 다시 누른 것으로 처리
  const deferClick = (e: ReactMouseEvent) => {
    const busy = previewBusy();
    if (!busy) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.target as HTMLElement;
    void busy.then(() => target.click());
  };

  const s = view?.preview?.sheets[0];
  return (
    <span ref={wrap} className={className} onMouseEnter={open} onMouseLeave={close} onFocus={open} onBlur={close} onClickCapture={deferClick}>
      {children}
      {view && createPortal(
        <div
          role="tooltip"
          style={{ position: "fixed", top: view.top, bottom: view.bottom, left: view.left, width: view.width, maxHeight: view.maxHeight, overflow: "hidden" }}
          className="z-[10000] rounded-xl border border-stone-200 bg-white shadow-2xl p-3 text-xs text-stone-700 pointer-events-none print:hidden"
        >
          {desc && <p className="mb-2 text-stone-600 leading-relaxed">{desc}</p>}
          {view.preview ? (
            <>
              <p className="mb-1.5 font-semibold text-stone-800 truncate">{view.preview.fileName}</p>
              {view.note && <p className="mb-1.5 text-amber-700 whitespace-pre-line">{view.note}</p>}
              {view.preview.sheets.length > 1 && (
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {view.preview.sheets.map((sh, i) => (
                    <span
                      key={sh.name + i}
                      className={`px-1.5 py-0.5 rounded border ${i === 0 ? "border-emerald-400 bg-emerald-50 text-emerald-800 font-semibold" : "border-stone-200 text-stone-500"}`}
                    >
                      {sh.name}
                    </span>
                  ))}
                </div>
              )}
              {view.preview.lines ? (
                view.preview.lines.length ? (
                  <div className="rounded border border-stone-300 px-2 py-1.5 space-y-0.5 text-[11px] leading-snug">
                    {view.preview.lines.map((l, i) => (
                      <p key={i} className="truncate">{l}</p>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500">빈 문서입니다.</p>
                )
              ) : s && s.rows.length ? (
                <table className="w-full table-fixed border-collapse border border-stone-300">
                  <tbody>
                    {s.rows.map((row, ri) => (
                      <tr key={ri}>
                        {Array.from({ length: Math.min(s.totalCols, COLS) }, (_, ci) => {
                          const m = s.merges.find((x) => x.r === ri && x.c === ci);
                          // 다른 병합 칸에 덮인 칸은 그리지 않음
                          if (!m && s.merges.some((x) => ri >= x.r && ri < x.r + x.rs && ci >= x.c && ci < x.c + x.cs)) return null;
                          return (
                            <td
                              key={ci}
                              rowSpan={m?.rs}
                              colSpan={m?.cs}
                              className={`h-5 border border-stone-200 px-1 py-0.5 truncate ${m ? "text-center font-semibold bg-stone-50" : ""}`}
                            >
                              {row[ci] ?? ""}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-stone-500">빈 시트입니다.</p>
              )}
              {s && (s.totalRows > s.rows.length || s.totalCols > COLS) && (
                <p className="mt-1 text-[11px] text-stone-500">
                  전체 {s.totalRows}행 × {s.totalCols}열 중 앞부분
                </p>
              )}
            </>
          ) : (
            <p className="text-rose-600">{view.note || "지금은 내려받을 내용이 없습니다."}</p>
          )}
        </div>,
        // body 로 내보냄 — transform 이 걸린 조상(animate-in 등) 안에서는 position:fixed 가 화면 기준이 아니게 되어 창이 밀려남
        document.body,
      )}
    </span>
  );
}
