// mergeMoves 자체 검사. 실행: npx jiti src/features/change-survey/lib/mergeMovesSelfcheck.ts
// 과목 이름만 쓰고 학생 정보는 없습니다.
import assert from "node:assert/strict";
import { mergeMoves } from "./mergeMoves";

type L = { beforeStr: string; afterStr: string; status: "success" | "failed" };
type Sched = Record<string, string>;
const ok = (b: string, a: string): L => ({ beforeStr: b, afterStr: a, status: "success" });
const at = (subj: string, slot: string) => `${subj}(${slot})`;
const split = (s: string) => { const m = /^(.+)\(([^)]+)\)$/.exec(s)!; return [m[1], m[2]] as const; };

// 리로스쿨 내보내기(useChangeExports)와 같은 규칙으로 기록을 다시 적용
const replayExport = (orig: Sched, logs: L[]): Sched => {
  const map = { ...orig };
  for (const l of logs) {
    if (l.status !== "success") continue;
    const [bs, bSlot] = split(l.beforeStr);
    const [as, aSlot] = split(l.afterStr);
    if (map[bSlot] === bs) delete map[bSlot];
    map[aSlot] = as;
  }
  return map;
};
// 변경 후 명단(useChangeExports·RosterAfterStep)과 같은 규칙: 타임마다 마지막으로 들어온 과목
const replayRoster = (orig: Sched, logs: L[]): Sched => {
  const out: Sched = {};
  for (const slot of Object.keys(orig)) {
    let into: string | null = null;
    let movedOut = false;
    for (const l of logs) {
      if (l.status !== "success") continue;
      const [bs, bSlot] = split(l.beforeStr);
      const [as, aSlot] = split(l.afterStr);
      if (bSlot === slot && bs === orig[slot]) movedOut = true;
      if (aSlot === slot) into = as;
    }
    const v = into ?? (movedOut ? null : orig[slot]);
    if (v) out[slot] = v;
  }
  return out;
};

// 1) 화면에서 본 예: 지구과학 A→B→D는 한 줄, 사회와 문화 C→B는 그대로
{
  const logs = [
    ok(at("사회와 문화", "C"), at("사회와 문화", "B")),
    ok(at("세계사", "B"), at("물리학", "C")),
    ok(at("지구과학", "A"), at("지구과학", "B")),
    ok(at("사회와 문화", "B"), at("인공지능수학", "A")),
    ok(at("지구과학", "B"), at("지구과학", "D")),
    ok(at("현대사회와 윤리", "D"), at("화학", "B")),
  ];
  const m = mergeMoves(logs);
  assert.equal(m.length, 5);
  assert.deepEqual(m.filter((l) => l.beforeStr.startsWith("지구과학")).map((l) => [l.beforeStr, l.afterStr]), [["지구과학(A)", "지구과학(D)"]]);
  assert.ok(m.some((l) => l.beforeStr === "사회와 문화(C)" && l.afterStr === "사회와 문화(B)"));
}
// 2) 제자리로 돌아오면 합치지 않음, 세 번 옮겨 돌아오면 앞 두 줄만 합침
{
  const fail: L = { beforeStr: "가", afterStr: "나", status: "failed" };
  const back = [ok("미술(A)", "미술(B)"), fail, ok("미술(B)", "미술(A)")];
  assert.deepEqual(mergeMoves(back), back);
  assert.deepEqual(mergeMoves([ok("미술(A)", "미술(B)"), ok("미술(B)", "미술(C)"), ok("미술(C)", "미술(A)")]),
    [ok("미술(A)", "미술(C)"), ok("미술(C)", "미술(A)")]);
}

// 3) 무작위: 알고리즘이 남기는 세 가지 모양(같은 타임·2단계·3단계)으로 기록을 만들고
//    합치기 전후 모두 실제 최종 시간표와 같게 되살아나는지 확인
let seed = 7;
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const SLOTS = ["A", "B", "C", "D", "E"];
let merged = 0;
for (let t = 0; t < 3000; t++) {
  const orig: Sched = {};
  SLOTS.forEach((s, i) => { orig[s] = `과목${i}`; });
  const cur = { ...orig };
  const logs: L[] = [];
  let fresh = 100;
  for (let k = 0, n = 1 + rnd(6); k < n; k++) {
    const kind = rnd(4);
    const b = SLOTS[rnd(5)];
    let a = SLOTS[rnd(5)];
    while (a === b) a = SLOTS[rnd(5)];
    const want = rnd(3) === 0 ? cur[b] : `과목${fresh++}`; // 같은 과목 = 자동 분배의 타임 맞바꾸기
    if (kind === 0) { // 같은 타임에서 바꾸기
      if (want === cur[b]) continue;
      logs.push(ok(at(cur[b], b), at(want, b)));
      cur[b] = want;
    } else if (kind < 3) { // 2단계: a의 과목이 b로, b의 과목이 신청 과목이 되어 a로
      const y = cur[a];
      logs.push(ok(at(y, a), at(y, b)), ok(at(cur[b], b), at(want, a)));
      cur[b] = y; cur[a] = want;
    } else { // 3단계: z의 과목이 b로, a의 과목이 z로, 신청 과목이 a로
      const z = SLOTS.find((s) => s !== a && s !== b)!;
      const [y, w] = [cur[a], cur[z]];
      logs.push(ok(at(w, z), at(w, b)), ok(at(y, a), at(y, z)), ok(at(cur[b], b), at(want, a)));
      cur[b] = w; cur[z] = y; cur[a] = want;
    }
  }
  const m = mergeMoves(logs);
  if (m.length < logs.length) merged++;
  assert.deepEqual(replayExport(orig, logs), cur, "합치기 전 내보내기");
  assert.deepEqual(replayExport(orig, m), cur, `합친 뒤 내보내기 #${t}`);
  assert.deepEqual(replayRoster(orig, m), replayRoster(orig, logs), `합친 뒤 명단 #${t}`);
}
assert.ok(merged > 100, "합쳐지는 경우가 충분히 나와야 함");
console.log(`mergeMoves selfcheck ok — 무작위 3000건 중 ${merged}건 합쳐짐`);
