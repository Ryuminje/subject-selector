// 배치 계산을 화면과 따로 돌리는 Web Worker. 받는 것: SolveInput. 보내는 것: {type:"progress"} 여러 번, 끝에 {type:"done"}.
// solve는 동기라 도중에 멈춤 메시지를 받을 틈이 없다 — 멈춤은 화면 쪽에서 worker.terminate()로 한다(마지막 진행 보고까지의 최선 결과는 버려짐).
// 2단계에서는 가장 좋은 배치를 검사기로 세어 원칙 어긋남 건수(bestSoft)를 붙인다 — 계산기는 건수가 아니라 점수로만 세기 때문.
// 가장 좋은 배치가 바뀌었을 때만, 1초에 한 번까지(검사기가 계산보다 느려서).
import { solve, type SolveInput } from "./solver";
import { verify } from "./verify";

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
self.onmessage = (e: MessageEvent<SolveInput>) => {
  const inp = e.data;
  let at = 0;
  let seen = NaN;
  let soft: number | undefined;
  const out = solve(inp, (p, best) => {
    if (p.phase === 2 && p.best !== seen && Date.now() - at >= 1000) {
      const b = best();
      soft = Object.values(verify(inp.units, inp.st, inp.classes, b.slots, b.times).soft).reduce((a, x) => a + x.length, 0);
      seen = p.best;
      at = Date.now();
    }
    post({ type: "progress", p: p.phase === 2 ? { ...p, bestSoft: soft } : p });
  });
  post({ type: "done", out });
};
