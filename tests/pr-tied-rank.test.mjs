// 比例名簿の同順位と惜敗率による当選者決定の検証
// 実行: node tests/pr-tied-rank.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");

const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataJs, sandbox);
const data = sandbox.window.SIM_DATA;

let ok = true;
function check(label, cond) {
  console.log(`${label}: ${cond ? "OK" : "NG"}`);
  if (!cond) ok = false;
}
function total(r) {
  return Object.values(r.tally).reduce((a, t) => a + t.total, 0);
}
function partyResult(r, block, party) {
  return r.blockResults.find((b) => b.block.id === block).partyResults[party];
}
function winnerNames(r, block, party) {
  return partyResult(r, block, party).winners.map((e) => e.name);
}

// 0. 史実名簿の同順位候補数と、無変更時の史実再現
{
  let tied = 0, groups = 0;
  for (const parties of Object.values(data.proportionalLists)) {
    for (const entries of Object.values(parties)) {
      const counts = {};
      entries.forEach((e) => { counts[e.rank] = (counts[e.rank] || 0) + 1; });
      Object.values(counts).forEach((n) => { if (n > 1) { tied += n; groups++; } });
    }
  }
  check(`史実名簿の同順位候補 ${tied}人（${groups}グループ）`, tied === 886 && groups === 65);
}
const base = engine.simulate(data, {});
check("無変更: 史実議席を完全再現（総480）",
  total(base) === 480 && base.tally.ldp.total === 294 && base.tally.dpj.total === 57 &&
  base.tally.ishin.total === 54 && base.tally.komei.total === 31 &&
  base.tally.your.total === 18 && base.tally.mirai.total === 9 &&
  base.tally.jcp.total === 8 && base.tally.sdp.total === 2 &&
  base.tally.daichi.total === 1 && base.tally.pnp.total === 1 &&
  base.tally.ind.total === 5);

// 東北ブロック・日本維新の会（配分2議席）で確認する。
// 史実: 1位 小熊慎司（惜敗率約69.7%）、2位同順位 村岡敏英（約76.6%）・
// 升田世喜男（約64.7%）。当選は小熊・村岡。
const block = "tohoku", party = "ishin", key = `${block}|${party}`;
const list = data.proportionalLists[block][party];
const idOf = (name) => list.find((e) => e.name === name).candidateId;
check("史実: 同順位グループの途中で議席が切れ、惜敗率の高い村岡が当選",
  JSON.stringify(winnerNames(base, block, party)) ===
  JSON.stringify(["小熊慎司", "村岡敏英"]));

// 1. 下位候補を上位と同順位にすると、惜敗率順で当選者が決まる
{
  // 村岡（2位）を小熊（1位）と同順位にすると、惜敗率の高い村岡が先に当選する
  const r = engine.simulate(data, {
    prRanks: { [key]: { [idOf("村岡敏英")]: 1 } }
  });
  check("同順位化: 惜敗率の高い方が先に当選（村岡→小熊）",
    JSON.stringify(winnerNames(r, block, party)) ===
    JSON.stringify(["村岡敏英", "小熊慎司"]));
  check("同順位化: 実効順位が両者とも1位",
    partyResult(r, block, party).winners.every((e) => e.effRank === 1));
}

// 2. 配分議席が同順位グループの途中で切れるケース
{
  // 小熊・村岡・升田を全員1位同順位にすると、惜敗率上位2人（村岡・小熊）が当選
  const r = engine.simulate(data, {
    prRanks: { [key]: {
      [idOf("小熊慎司")]: 1, [idOf("村岡敏英")]: 1, [idOf("升田世喜男")]: 1
    } }
  });
  check("同順位グループ途中で切れる: 惜敗率上位2人が当選",
    JSON.stringify(winnerNames(r, block, party)) ===
    JSON.stringify(["村岡敏英", "小熊慎司"]));
  // 升田だけを1位に上げると、惜敗率が村岡より低くても順位優先で当選する
  const r2 = engine.simulate(data, {
    prRanks: { [key]: { [idOf("升田世喜男")]: 1 } }
  });
  check("順位優先: 1位同順位の升田が当選し、2位の村岡は落選",
    JSON.stringify(winnerNames(r2, block, party)) ===
    JSON.stringify(["小熊慎司", "升田世喜男"]));
}

// 3. 比例単独候補の同順位: 惜敗率がないため名簿内の並び順で決まる
{
  const extras = [
    { id: "extra-tie-1", name: "比例甲", party: "dpj", status: "新",
      districtId: data.constituencies[0].districtId, dual: false, prOnly: true,
      prBlock: "tokyo", prRank: 1 },
    { id: "extra-tie-2", name: "比例乙", party: "dpj", status: "新",
      districtId: data.constituencies[0].districtId, dual: false, prOnly: true,
      prBlock: "tokyo", prRank: 1 }
  ];
  // 史実候補を全員下位に下げ、比例単独2人の同順位だけで競わせる
  const ranks = {};
  data.proportionalLists.tokyo.dpj.forEach((e) => { ranks[e.candidateId] = 99; });
  const r = engine.simulate(data, {
    extraCandidates: extras, prRanks: { "tokyo|dpj": ranks }
  });
  const winners = winnerNames(r, "tokyo", "dpj");
  check("比例単独同順位: 名簿内の並び順（甲→乙）で当選",
    winners[0] === "比例甲" && winners[1] === "比例乙");
  // 並び順（prOrder）を入れ替えると当選順も入れ替わる
  const order = ["extra-tie-2", "extra-tie-1",
    ...data.proportionalLists.tokyo.dpj.map((e) => e.candidateId)];
  const r2 = engine.simulate(data, {
    extraCandidates: extras, prRanks: { "tokyo|dpj": ranks },
    prOrder: { "tokyo|dpj": order }
  });
  const winners2 = winnerNames(r2, "tokyo", "dpj");
  check("比例単独同順位: 並び順を変えると当選順も変わる（乙→甲）",
    winners2[0] === "比例乙" && winners2[1] === "比例甲");
}

// 4. 重複候補と比例単独が同順位の場合: 惜敗率のある重複候補が先
{
  const extras = [
    { id: "extra-tie-3", name: "比例丙", party: "ishin", status: "新",
      districtId: data.constituencies[0].districtId, dual: false, prOnly: true,
      prBlock: block, prRank: 1 }
  ];
  const r = engine.simulate(data, { extraCandidates: extras });
  check("重複＋比例単独の同順位: 重複候補（小熊）が比例単独より先に当選",
    winnerNames(r, block, party)[0] === "小熊慎司" &&
    winnerNames(r, block, party)[1] === "比例丙");
}

// 5. 旧形式設定（prOrder のみ）からの移行: 並び順の位置が順位になる
{
  const order = list.map((e) => e.candidateId).reverse();
  const r = engine.simulate(data, { prOrder: { [key]: order } });
  const eligible = partyResult(r, block, party).eligible;
  check("旧形式 prOrder: 実効順位が並び順どおり一意になる",
    eligible.every((e, i) => e.effRank === i + 1 ||
      // 小選挙区当選者等で対象外になった候補の分だけ順位が飛ぶ
      e.effRank > i + 1));
  check("旧形式 prOrder: 先頭に置いた候補が当選する",
    !!r.prWinners[order.find((id) =>
      partyResult(r, block, party).eligible.some((e) => e.candidateId === id))]);
}

// 6. 設定の書き出し／読み込み（JSON往復）で同順位が保持される
{
  const settings = { prRanks: { [key]: { [idOf("村岡敏英")]: 1 } },
                     prOrder: { [key]: list.map((e) => e.candidateId) } };
  const restored = JSON.parse(JSON.stringify(settings));
  const r = engine.simulate(data, restored);
  check("JSON往復後も同順位が保持され惜敗率順で当選",
    JSON.stringify(winnerNames(r, block, party)) ===
    JSON.stringify(["村岡敏英", "小熊慎司"]));
}

// 7. 名簿不足時の再配分と整合（同順位編集＋支持率を極端に上げる）
{
  const r = engine.simulate(data, {
    supportFactors: { dpj: 5 },
    prRanks: { [key]: { [idOf("村岡敏英")]: 1 } }
  });
  check("同順位編集＋名簿不足でも再配分で総480議席", total(r) === 480);
}

console.log(ok ? "\n同順位検証: 全項目OK" : "\n同順位検証: NGあり");
process.exit(ok ? 0 : 1);
