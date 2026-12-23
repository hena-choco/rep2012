// 史実再現の検証: スライダー無変更・候補者調整なしで史実議席と一致するか
// 実行: node app/tests/verify.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");

const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataJs, sandbox);
const data = sandbox.window.SIM_DATA;

const result = engine.simulate(data, {});

const expected = {
  // 表示区分: [小選挙区, 比例, 合計]
  ldp: [237, 57, 294],
  dpj: [27, 30, 57],
  ishin: [14, 40, 54],
  komei: [9, 22, 31],
  your: [4, 14, 18],
  mirai: [2, 7, 9],
  jcp: [0, 8, 8],
  sdp: [1, 1, 2],
  daichi: [0, 1, 1],
  pnp: [1, 0, 1],
  shoha: [0, 0, 0],
  ind: [5, 0, 5],
};

let ok = true;
console.log("区分\t小選挙区\t比例\t合計\t期待値");
for (const g of engine.DISPLAY_GROUPS) {
  const t = result.tally[g.id];
  const e = expected[g.id];
  const match = t.smd === e[0] && t.pr === e[1] && t.total === e[2];
  if (!match) ok = false;
  console.log(`${g.name}\t${t.smd}\t${t.pr}\t${t.total}\t${e.join("/")} ${match ? "OK" : "NG"}`);
}
const total = Object.values(result.tally).reduce((a, t) => a + t.total, 0);
console.log(`総議席: ${total} (期待値 480)`);
if (total !== 480) ok = false;

// スライダーを動かした場合に結果が変わることも確認（民主支持率を2倍）
const moved = engine.simulate(data, { supportFactors: { dpj: 2.0 } });
console.log(`民主支持率2倍時: 民主党合計 ${moved.tally.dpj.total}議席 (史実57)`);
if (moved.tally.dpj.total <= 57) ok = false;

// 候補者撤退が効くことも確認（自民候補を全員撤退）
const withdrawn = {};
for (const d of data.constituencies)
  for (const c of d.candidates) if (c.party === "ldp") withdrawn[c.id] = true;
const noLdp = engine.simulate(data, { withdrawn });
console.log(`自民候補全撤退時: 自民党合計 ${noLdp.tally.ldp.total}議席 (比例のみ残る想定)`);
if (noLdp.tally.ldp.smd !== 0) ok = false;

console.log(ok ? "\n検証: 全項目OK" : "\n検証: NGあり");
process.exit(ok ? 0 : 1);
