// 한 학생의 변경 기록에서 "과목은 그대로, 타임만 옮김"이 이어진 줄을 하나로 합칩니다.
// 예: 지구과학(A)→지구과학(B), 지구과학(B)→지구과학(D) → 지구과학(A)→지구과학(D).
// 처음 타임으로 되돌아오는 경우는 합치지 않고 두 줄을 그대로 둡니다 — 내보내기는 기록으로 칸을
// 다시 채우므로 두 줄을 지우면 그 칸이 비고(검사로 확인), 전후가 같은 한 줄은 화면에서 헷갈립니다.
// 과목이 바뀌는 줄(사회와 문화(B)→인공지능수학(A))은
// 그 앞의 이동(사회와 문화 C→B)을 지우면 어디서 왔는지 모르게 되므로 합치지 않습니다.
// 합친 줄은 나중 줄 자리에 둡니다 — 리로스쿨·명단 내보내기가 기록을 순서대로 다시 적용해도
// 최종 시간표가 같습니다(mergeMovesSelfcheck.ts가 검사).

type Entry = { beforeStr: string; afterStr: string; status: string };

const parse = (s: string) => {
  const m = /^(.+)\(([^)]+)\)$/.exec(s);
  return m ? { subj: m[1], slot: m[2] } : null;
};

const isMove = (e: Entry) => {
  if (e.status !== "success") return false;
  const b = parse(e.beforeStr);
  const a = parse(e.afterStr);
  return !!b && !!a && b.subj === a.subj && b.slot !== a.slot;
};

export function mergeMoves<T extends Entry>(logs: T[]): T[] {
  const out: (T | null)[] = logs.slice();
  for (let i = 0; i < out.length; i++) {
    const e = out[i];
    if (!e || !isMove(e)) continue;
    // 이 과목이 옮겨 간 자리에서 다시 떠나는 다음 기록
    const j = out.findIndex((f, k) => k > i && !!f && f.status === "success" && f.beforeStr === e.afterStr);
    const next = j < 0 ? null : out[j];
    if (!next || !isMove(next) || next.afterStr === e.beforeStr) continue;
    out[i] = null;
    out[j] = { ...next, beforeStr: e.beforeStr };
  }
  return out.filter((e): e is T => e !== null);
}

