"use client";

// 「저장하기」 옆의 작은 버튼 — 압축하지 않은 일반 JSON 파일로 내보냅니다(메모장으로 열어 보거나 다른 프로그램에 쓸 때).
export function JsonExportButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title="압축하지 않은 일반 JSON 파일로 저장합니다(메모장으로 열 수 있고, 용량은 약 9배 큽니다)"
      className="flex items-center gap-2 px-3 py-2 bg-white hover:bg-stone-50 text-stone-600 text-xs font-medium rounded-xl transition-all border border-stone-300 shadow-sm whitespace-nowrap"
    >
      JSON으로 내보내기
    </button>
  );
}
