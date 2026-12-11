// 배치 계산을 화면과 따로 돌리는 Web Worker. 받는 것: SolveInput. 보내는 것: {type:"progress"} 여러 번, 끝에 {type:"done"}.
// solve는 동기라 도중에 멈춤 메시지를 받을 틈이 없다 — 멈춤은 화면 쪽에서 worker.terminate()로 한다(마지막 진행 보고까지의 최선 결과는 버려짐).
import { solve, type SolveInput } from "./solver";

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
self.onmessage = (e: MessageEvent<SolveInput>) => {
  const out = solve(e.data, (p) => post({ type: "progress", p }));
  post({ type: "done", out });
};
