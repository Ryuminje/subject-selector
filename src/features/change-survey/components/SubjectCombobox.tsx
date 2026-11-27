"use client";

// 과목명 입력 칸 — 칸을 누르면 (이미 과목이 적혀 있어도) 전체 과목 목록이 펼쳐지고, 글자를 치면 그 글자가 든 과목만 걸러 보입니다.
// 브라우저 기본 <datalist>는 칸에 적힌 글자와 맞는 과목만 보여 줘서, 이미 입력된 칸에서는 다른 과목을 고르기 어려웠습니다.
// 목록은 표의 가로 스크롤 영역에 잘리지 않도록 화면 위에 따로(portal) 띄웁니다.

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Props {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  /** 입력 칸에서 초점이 빠질 때(목록을 고르는 동안은 호출되지 않음) */
  onBlur?: () => void;
  /** 목록 맨 위 안내 문구(글자를 치기 전). 없으면 "전체 N개 — 고르거나 직접 입력" */
  hint?: string;
  placeholder?: string;
  title?: string;
  /** 입력 칸(input)의 모양 */
  className?: string;
}

interface Pos {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxH: number;
}

const squash = (s: string) => s.replace(/\s+/g, "");

export function SubjectCombobox({ value, options, onChange, onPaste, onBlur, hint, placeholder, title, className }: Props) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  // null = 아직 글자를 고치지 않음(전체 목록), 문자열 = 사용자가 친 글자(이것이 든 과목만 보임)
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);

  const shown = query ? options.filter((o) => squash(o).includes(squash(query))) : options;

  const openList = () => {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const flip = below < 180 && above > below; // 아래 공간이 좁으면 위로 펼침
    setPos({
      left: Math.max(4, Math.min(r.left, window.innerWidth - 240)),
      width: Math.max(r.width, 220),
      top: flip ? undefined : r.bottom,
      bottom: flip ? window.innerHeight - r.top : undefined,
      maxH: Math.max(120, Math.min(300, flip ? above : below)),
    });
    setQuery(null);
    setActive(options.indexOf(value));
    setOpen(true);
  };

  // 표나 화면이 스크롤되면 목록 위치가 어긋나므로 닫습니다(목록 안쪽 스크롤은 제외).
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && boxRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  // 키보드로 고르는 항목이 보이게 스크롤
  useEffect(() => {
    if (open && active >= 0) (listRef.current?.children[active] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (opt: string) => {
    onChange(opt);
    setOpen(false);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        className={className}
        value={value}
        placeholder={placeholder}
        title={title}
        onFocus={openList}
        onClick={() => !open && openList()}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
        onPaste={(e) => {
          setOpen(false);
          onPaste?.(e);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery(e.target.value);
          setActive(-1);
          if (!open) openList();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) openList();
            else setActive((i) => Math.min(shown.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && open && active >= 0 && shown[active] !== undefined) {
            e.preventDefault();
            pick(shown[active]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {open &&
        pos &&
        createPortal(
          <div
            ref={boxRef}
            style={{ position: "fixed", left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, zIndex: 60 }}
            className="bg-white border border-stone-300 rounded-lg shadow-xl overflow-hidden text-sm text-left"
          >
            <div className="px-3 py-1 text-[11px] text-stone-500 bg-stone-50 border-b border-stone-200">
              {options.length === 0 ? "학생 데이터에 과목이 없습니다" : query ? `${shown.length}개 일치 — 목록에 없으면 그대로 입력` : (hint ?? `전체 ${options.length}개 — 고르거나 직접 입력`)}
            </div>
            <ul id={listId} role="listbox" ref={listRef} style={{ maxHeight: pos.maxH }} className="overflow-y-auto py-1">
              {shown.map((o, i) => (
                <li
                  key={`${o}-${i}`}
                  role="option"
                  aria-selected={o === value}
                  // 마우스로 누를 때 입력 칸의 초점이 빠져 목록이 닫히지 않게 합니다
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  onMouseEnter={() => setActive(i)}
                  className={`px-3 py-1.5 cursor-pointer ${i === active ? "bg-amber-100" : "hover:bg-amber-50"} ${o === value ? "font-semibold text-amber-800" : "text-stone-800"}`}
                >
                  {o}
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
