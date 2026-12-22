// 内閣布陣の補正と首班指名選挙の検証
// 実行: node tests/cabinet.test.mjs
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
function check(label, cond, detail = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"} ${detail}`);
  if (!cond) ok = false;
}

// 政党カラー・表示名
const expectedColors = {
  ldp: "#D32F2F", dpj: "#1976D2", ishin: "#8BC34A", komei: "#F06292",
  your: "#80B745", mirai: "#49A25A", jcp: "#7957DA", ind: "#BDBDBD",
  sdp: "#4FC3F7", daichi: "#2E7D32", pnp: "#D08C3F", shoha: "#757575",
};
check("政党カラー統一",
  engine.DISPLAY_GROUPS.every((g) => g.color === expectedColors[g.id]));
check("政党カラー背景の文字色は全て白",
  engine.DISPLAY_GROUPS.every((g) => g.text === "#fff"));
check("日本維新の会の表示名",
  engine.DISPLAY_GROUPS.find((g) => g.id === "ishin").name === "日本維新の会");

// 史実内閣がデフォルトで、補正は全政党ちょうど1.0
check("史実内閣は19ポスト", engine.HISTORICAL_CABINET.length === 19,
  `(${engine.HISTORICAL_CABINET.length})`);
const hist = engine.cabinetFactors(engine.HISTORICAL_CABINET, data.profiles, data.senateProfiles);
check("史実内閣の補正係数は全政党1.0",
  Object.values(hist.factors).every((f) => Math.abs(f - 1) < 1e-9),
  JSON.stringify(hist.factors));
const ministerFactors = engine.ministerDistrictFactors(engine.HISTORICAL_CABINET, data.profiles, data.senateProfiles);
check("史実閣僚の選挙区補正は1.0",
  Object.values(ministerFactors).every((f) => Math.abs(f - 1) < 1e-9));

// 無変更で史実議席を完全再現
const base = engine.simulate(data, { cabinetLineup: engine.HISTORICAL_CABINET });
const expected = { ldp: 294, dpj: 57, ishin: 54, komei: 31, your: 18, mirai: 9,
  jcp: 8, sdp: 2, daichi: 1, pnp: 1, shoha: 0, ind: 5 };
check("史実内閣・無変更で史実議席を完全再現",
  Object.entries(expected).every(([g, n]) => base.tally[g].total === n),
  JSON.stringify(Object.fromEntries(Object.entries(base.tally).map(([g, t]) => [g, t.total]))));

// 布陣を弱くすると民主党の議席が減り、強くすると増える
const weak = engine.HISTORICAL_CABINET.map((m) => ({ ...m, ability: 70, candidateId: undefined }));
const weakResult = engine.simulate(data, { cabinetLineup: weak });
check("弱い布陣で民主党の補正係数が1未満",
  weakResult.cabinetFactors.dpj < 1, `(×${weakResult.cabinetFactors.dpj.toFixed(3)})`);
check("弱い布陣で民主党の議席が減る",
  weakResult.tally.dpj.total < 57, `(57→${weakResult.tally.dpj.total})`);

const strong = engine.HISTORICAL_CABINET.map((m) => ({ ...m, ability: 145 }));
const strongResult = engine.simulate(data, { cabinetLineup: strong });
check("強い布陣で民主党の補正係数が1超",
  strongResult.cabinetFactors.dpj > 1, `(×${strongResult.cabinetFactors.dpj.toFixed(3)})`);
check("強い布陣で民主党の議席が増える",
  strongResult.tally.dpj.total > 57, `(57→${strongResult.tally.dpj.total})`);

// 閣僚1人の交代でも結果が動く（副総理を能力の低い新人へ）
const oneWeak = engine.HISTORICAL_CABINET.map((m, i) =>
  i === 1 ? { ...m, name: "新人", candidateId: undefined, ability: 70 } : m);
const oneWeakResult = engine.simulate(data, { cabinetLineup: oneWeak });
check("閣僚1人の交代でも議席が動く",
  oneWeakResult.tally.dpj.total !== 57, `(57→${oneWeakResult.tally.dpj.total})`);

// 他党の閣僚を加えるとその政党に補正が掛かる
const ldpCabinet = engine.HISTORICAL_CABINET.map((m) => ({ ...m, group: "ldp", ability: 130 }));
const ldpResult = engine.simulate(data, { cabinetLineup: ldpCabinet });
check("自民党中心の布陣で自民党にプラス補正",
  ldpResult.cabinetFactors.ldp > 1 && ldpResult.tally.ldp.total > 294,
  `(×${ldpResult.cabinetFactors.ldp.toFixed(3)}, 294→${ldpResult.tally.ldp.total})`);

// 首班指名: 史実議席で各党が自党候補へ投票すると安倍晋三が過半数で勝つ
const houseTally = Object.fromEntries(
  Object.entries(base.tally).map(([g, t]) => [g, t.total]));
const senateTally = {};
for (const g of engine.DISPLAY_GROUPS) senateTally[g.id] = 0;
const MEMBER_GROUP = { "自由民主党": "ldp", "民主党": "dpj", "日本維新の会": "ishin",
  "公明党": "komei", "みんなの党": "your", "国民の生活が第一": "mirai",
  "社会民主党": "sdp", "日本共産党": "jcp", "国民新党": "pnp", "無所属": "ind",
  "たちあがれ日本": "shoha", "新党改革": "shoha", "沖縄社会大衆党": "sdp" };
for (const m of data.senateMembers) {
  const gid = MEMBER_GROUP[m.party];
  if (gid) senateTally[gid]++;
}
const votes = { ldp: "安倍晋三", dpj: "野田佳彦", ishin: "石原慎太郎",
  komei: "山口那津男", your: "渡辺喜美", mirai: "小沢一郎", jcp: "志位和夫",
  sdp: "吉田忠智", daichi: "鈴木宗男", pnp: "野間健", ind: "鳩山邦夫" };
const pm = engine.pmElection(houseTally, senateTally, votes, {});
check("首班指名: 安倍晋三が衆議院で過半数（294票）",
  pm.winner === "安倍晋三" && pm.house.round1["安倍晋三"] === 294 &&
  pm.house.decisiveRound === 1,
  JSON.stringify(pm.house.round1));
check("組閣の母体は勝者を指名した政党のみ",
  JSON.stringify(pm.nominatingParties) === JSON.stringify(["ldp"]),
  JSON.stringify(pm.nominatingParties));

// 投票先変更: 公明党が安倍晋三へ投票すると母体に公明党が加わる
const pm2 = engine.pmElection(houseTally, senateTally,
  { ...votes, komei: "安倍晋三" }, {});
check("投票先変更で組閣の母体が変わる",
  pm2.house.round1["安倍晋三"] === 325 &&
  pm2.nominatingParties.includes("ldp") && pm2.nominatingParties.includes("komei"),
  JSON.stringify(pm2.nominatingParties));

// 決選投票: 過半数に届かない場合は上位2名で相対多数
const pm3 = engine.pmElection(
  { ldp: 200, dpj: 150, ishin: 130 }, { ldp: 80, dpj: 90, ishin: 72 },
  { ldp: "候補A", dpj: "候補B", ishin: "候補C" },
  { ishin: "候補B" });
check("決選投票で相対多数の候補が勝つ",
  pm3.house.decisiveRound === 2 && pm3.winner === "候補B" &&
  pm3.house.runoff["候補B"] === 280,
  JSON.stringify(pm3.house));
check("決選投票で勝者を指名した政党が組閣の母体",
  pm3.nominatingParties.includes("dpj") && pm3.nominatingParties.includes("ishin") &&
  !pm3.nominatingParties.includes("ldp"),
  JSON.stringify(pm3.nominatingParties));

// 能力値分布: 解散前衆参721人で平均約100・標準偏差約15
const abilities = [
  ...data.houseMembers.map((m) =>
    engine.memberAbility(m, data.profiles[m.candidateId2012], "house")),
  ...data.senateMembers.map((m) =>
    engine.memberAbility(m, data.senateProfiles[m.id], "senate")),
];
// 参院プロフィールの充足率
const senateProfiles = Object.values(data.senateProfiles || {});
check("参院プロフィール242人分（略歴・読み全員、学歴241人、当選回数239人）",
  senateProfiles.length === 242 &&
  senateProfiles.every((p) => p.career && p.reading) &&
  senateProfiles.filter((p) => p.education).length === 241 &&
  senateProfiles.filter((p) => typeof p.senateWins === "number").length === 239,
  `(n=${senateProfiles.length})`);
const mean = abilities.reduce((a, b) => a + b, 0) / abilities.length;
const sd = Math.sqrt(abilities.reduce((a, b) => a + (b - mean) ** 2, 0) / abilities.length);
check("能力値分布: 721人・平均約100・標準偏差約15",
  abilities.length === 721 && Math.abs(mean - 100) < 0.5 && Math.abs(sd - 15) < 0.5,
  `(n=${abilities.length}, 平均=${mean.toFixed(2)}, SD=${sd.toFixed(2)}, ` +
  `範囲=${Math.min(...abilities).toFixed(0)}〜${Math.max(...abilities).toFixed(0)})`);

// 首班指名グラフ用 breakdown: 票数合計が衆480・参242と一致
function breakdownTotal(bd) {
  return Object.values(bd || {}).reduce((a, r) => a + r.total, 0);
}
function breakdownPartyTotal(bd) {
  return Object.values(bd || {}).reduce(
    (a, r) => a + Object.values(r.byParty).reduce((x, y) => x + y, 0), 0);
}
check("首班指名 breakdown 合計: 衆480・参242",
  breakdownTotal(pm.house.breakdown1) === 480 &&
  breakdownPartyTotal(pm.house.breakdown1) === 480 &&
  breakdownTotal(pm.senate.breakdown1) === 242 &&
  breakdownPartyTotal(pm.senate.breakdown1) === 242,
  `(衆=${breakdownTotal(pm.house.breakdown1)}, 参=${breakdownTotal(pm.senate.breakdown1)})`);
check("首班指名 breakdown: 安倍晋三294票は自民党票のみ",
  pm.house.breakdown1["安倍晋三"].total === 294 &&
  pm.house.breakdown1["安倍晋三"].byParty.ldp === 294);
check("決選投票 breakdown 合計も衆480・参242",
  breakdownTotal(pm3.house.runoffBreakdown) === 480 &&
  breakdownTotal(pm3.senate.runoffBreakdown) === 242,
  `(衆=${breakdownTotal(pm3.house.runoffBreakdown)}, 参=${breakdownTotal(pm3.senate.runoffBreakdown)})`);

console.log(ok ? "\n内閣・首班指名検証: 全項目OK" : "\n内閣・首班指名検証: NGあり");
process.exit(ok ? 0 : 1);
