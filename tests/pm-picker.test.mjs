// 首班指名の参議院議員指名: 指名対象（衆院当選議員480＋参院242）、
// デフォルト投票先（史実の首班指名候補・公明は連立で安倍晋三）、
// 参院過半数122、設定保存・読み込みと旧設定移行の検証
// 実行: node tests/pm-picker.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataJs, sandbox);
const data = sandbox.window.SIM_DATA;

let ok = true;
function check(label, cond, detail = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"} ${detail}`);
  if (!cond) ok = false;
}

// 無変更で史実議席を完全再現（総480）
const result = engine.simulate(data, {});
const expected = { ldp: 294, dpj: 57, ishin: 54, komei: 31, your: 18,
  mirai: 9, jcp: 8, sdp: 2, daichi: 1, pnp: 1, shoha: 0, ind: 5 };
const houseTally = Object.fromEntries(
  Object.entries(result.tally).map(([g, t]) => [g, t.total]));
check("無変更で史実議席を完全再現（総480）",
  Object.entries(expected).every(([g, n]) => houseTally[g] === n) &&
  Object.values(houseTally).reduce((a, n) => a + n, 0) === 480,
  JSON.stringify(houseTally));

// 指名対象は衆院当選議員480人＋参議院議員242人＝722人
const seen = new Set();
const electedNames = [];
for (const dr of result.districtResults) {
  if (dr.winner && !seen.has(dr.winner.id)) {
    seen.add(dr.winner.id);
    electedNames.push(dr.winner.name);
  }
}
for (const id of Object.keys(result.prWinners)) {
  if (!seen.has(id)) {
    seen.add(id);
    electedNames.push(result.prWinners[id].entry.name);
  }
}
const senateByName = Object.fromEntries(
  data.senateMembers.map((m) => [m.name, m]));
check("指名対象は衆院当選議員480人＋参院242人＝722人",
  electedNames.length === 480 && data.senateMembers.length === 242 &&
  electedNames.length + data.senateMembers.length === 722,
  `(${electedNames.length}+${data.senateMembers.length})`);
check("山口那津男・森裕子・福島瑞穂・自見庄三郎は参院議員（指名対象）",
  senateByName["山口那津男"].party === "公明党" &&
  senateByName["森裕子"].party === "国民の生活が第一" &&
  senateByName["福島瑞穂"].party === "社会民主党" &&
  senateByName["自見庄三郎"].party === "国民新党" &&
  !electedNames.includes("山口那津男"));

// 首班指名・決選投票ともpoolは衆院当選議員＋参院議員全員（政党で絞らない）
check("首班指名・決選投票のpoolは衆院当選議員＋参院議員全員（政党で絞らない）",
  (app.match(/pool: nominees,/g) || []).length === 2 &&
  app.includes("function nomineeMembers(result)") &&
  app.includes('if (m.house === "参") list.push(m);') &&
  app.includes("data-pick-pm-vote") && app.includes("data-pick-pm-runoff"));
check("説明文に指名対象（衆院当選議員・参議院議員）がある",
  html.includes("投票先は衆院当選議員・参議院議員から選べます") &&
  app.includes("投票先は衆院当選議員・参議院議員から変更できます"));

// デフォルト党首（史実の首班指名候補）。公明の党首は山口那津男だが、
// 連立デフォルトで安倍晋三を指名する。大地・諸派・無所属は党首を置かない
check("デフォルト党首は史実の首班指名候補（海江田・森・福島・自見・山口）",
  app.includes('dpj: "海江田万里"') && app.includes('mirai: "森裕子"') &&
  app.includes('sdp: "福島瑞穂"') && app.includes('pnp: "自見庄三郎"') &&
  app.includes('komei: "山口那津男"') &&
  !app.includes('daichi: "鈴木宗男"') &&
  engine.PM_COALITION_DEFAULTS.komei === "安倍晋三");

// 参議院集計（app.js の MEMBER_PARTY_GROUP と同じ区分）
const senateTally = {};
for (const g of engine.DISPLAY_GROUPS) senateTally[g.id] = 0;
const MEMBER_GROUP = { "自由民主党": "ldp", "民主党": "dpj",
  "日本維新の会": "ishin", "公明党": "komei", "みんなの党": "your",
  "国民の生活が第一": "mirai", "社会民主党": "sdp",
  "沖縄社会大衆党": "sdp", "日本共産党": "jcp", "国民新党": "pnp",
  "新党大地・真民主": "daichi", "たちあがれ日本": "shoha",
  "新党改革": "shoha", "無所属": "ind" };
for (const m of data.senateMembers) {
  const gid = MEMBER_GROUP[m.party];
  if (gid) senateTally[gid]++;
}
check("参院実数は242人（区分別集計の合計）",
  Object.values(senateTally).reduce((a, n) => a + n, 0) === 242,
  JSON.stringify(senateTally));

// デフォルト投票先一覧（全12区分）。大地・諸派・無所属は当選回数最多
// （大地=石川知裕、諸派=藤井孝男、無所属=中村喜四郎）
const defaultVotes = { ldp: "安倍晋三", dpj: "海江田万里",
  ishin: "石原慎太郎", komei: engine.PM_COALITION_DEFAULTS.komei,
  your: "渡辺喜美", mirai: "森裕子", jcp: "志位和夫", sdp: "福島瑞穂",
  daichi: "石川知裕", pnp: "自見庄三郎", shoha: "藤井孝男",
  ind: "中村喜四郎" };
const pmDefault = engine.pmElection(houseTally, senateTally, defaultVotes, {});
check("デフォルト: 安倍晋三325票（自民294＋公明31）を維持・組閣母体は自民＋公明",
  pmDefault.winner === "安倍晋三" &&
  pmDefault.house.round1["安倍晋三"] === 325 &&
  pmDefault.house.decisiveRound === 1 &&
  JSON.stringify(pmDefault.nominatingParties) ===
    JSON.stringify(["ldp", "komei"]),
  JSON.stringify(pmDefault.house.round1));
check("デフォルト衆院: 海江田57・石原54・渡辺18・森9・志位8・福島2・自見1",
  pmDefault.house.round1["海江田万里"] === 57 &&
  pmDefault.house.round1["石原慎太郎"] === 54 &&
  pmDefault.house.round1["渡辺喜美"] === 18 &&
  pmDefault.house.round1["森裕子"] === 9 &&
  pmDefault.house.round1["志位和夫"] === 8 &&
  pmDefault.house.round1["福島瑞穂"] === 2 &&
  pmDefault.house.round1["自見庄三郎"] === 1 &&
  pmDefault.house.round1["石川知裕"] === 1 &&
  pmDefault.house.round1["中村喜四郎"] === 5,
  JSON.stringify(pmDefault.house.round1));
check("デフォルト参院: 安倍101票（自民82＋公明19）で過半数122に届かず決選",
  pmDefault.senate.round1["安倍晋三"] === 101 &&
  pmDefault.senate.round1["海江田万里"] === 87 &&
  pmDefault.senate.decisiveRound === 2 &&
  pmDefault.senate.runoff["安倍晋三"] === 101 &&
  pmDefault.senate.runoff["海江田万里"] === 87,
  JSON.stringify(pmDefault.senate.round1));

// 参院過半数は122票（実数242人）: 121票では決選、122票で第1回当選
const pm121 = engine.pmElection(houseTally, { ldp: 121, dpj: 121 },
  { ldp: "安倍晋三", dpj: "海江田万里" }, {});
const pm122 = engine.pmElection(houseTally, { ldp: 122, dpj: 120 },
  { ldp: "安倍晋三", dpj: "海江田万里" }, {});
check("参院過半数は122票（121票は決選・122票は第1回で決定）",
  pm121.senate.decisiveRound === 2 && pm122.senate.decisiveRound === 1 &&
  pm122.senate.winner === "安倍晋三" &&
  app.includes('pmGraphHtml("参議院 第1回投票", pm.senate.breakdown1, 242, 122)'));

// 公明党が自党党首・山口那津男（参院議員）を指名できる
const pmKomeiYamaguchi = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, komei: "山口那津男" }, {});
check("公明党が山口那津男を指名できる（衆31票・参19票、安倍は294票）",
  pmKomeiYamaguchi.house.round1["山口那津男"] === 31 &&
  pmKomeiYamaguchi.senate.round1["山口那津男"] === 19 &&
  pmKomeiYamaguchi.house.round1["安倍晋三"] === 294 &&
  pmKomeiYamaguchi.winner === "安倍晋三",
  JSON.stringify(pmKomeiYamaguchi.house.round1));
// 他党も山口那津男を指名できる（民主党→山口那津男）
const pmDpJToYamaguchi = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, komei: "山口那津男", dpj: "山口那津男" }, {});
check("他党も山口那津男を指名できる（民主57＋公明31＝88票・母体に民主＋公明）",
  pmDpJToYamaguchi.house.round1["山口那津男"] === 88 &&
  pmDpJToYamaguchi.house.breakdown1["山口那津男"].byParty.dpj === 57 &&
  pmDpJToYamaguchi.house.breakdown1["山口那津男"].byParty.komei === 31);
// 参院議員が勝者になる場合（自民＋民主が山口那津男を指名）
const pmYamaguchiWins = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, ldp: "山口那津男", dpj: "山口那津男" }, {});
check("参院議員・山口那津男が勝者になれる（351票・母体は自民＋民主）",
  pmYamaguchiWins.winner === "山口那津男" &&
  pmYamaguchiWins.house.round1["山口那津男"] === 351 &&
  ["ldp", "dpj"].every((g) => pmYamaguchiWins.nominatingParties.includes(g)) &&
  !pmYamaguchiWins.nominatingParties.includes("komei"),
  JSON.stringify(pmYamaguchiWins.nominatingParties));
// 決選投票でも参院議員を指名できる
const pmRunoffYamaguchi = engine.pmElection(
  { ldp: 200, dpj: 150, komei: 130 }, { ldp: 82, dpj: 87, komei: 19 },
  { ldp: "安倍晋三", dpj: "海江田万里", komei: "山口那津男" },
  { komei: "海江田万里", dpj: "山口那津男" });
check("決選投票でも参院議員を指名できる（脱落候補への投票は棄権）",
  pmRunoffYamaguchi.house.decisiveRound === 2 &&
  pmRunoffYamaguchi.winner === "安倍晋三" &&
  pmRunoffYamaguchi.house.runoff["安倍晋三"] === 200 &&
  pmRunoffYamaguchi.house.runoff["海江田万里"] === 130,
  JSON.stringify(pmRunoffYamaguchi.house.runoff));

// 勝者が組閣母体に含まれない参院議員でも首相ポストに置ける保証
check("組閣プールに勝者を必ず加える（母体外の参院議員でも首相に置ける）",
  app.includes("勝者が参院議員で組閣母体に含まれない場合も首相ポストに置けるよう加える") &&
  app.includes("elected.concat(memberPool)"));
const formation = engine.suggestFormationCabinet({
  winner: "山口那津男", preCabinet: engine.HISTORICAL_CABINET,
  pool: [{ name: "山口那津男", house: "参", group: "komei", tags: [], wins: 2 }]
});
check("自動提案でも勝者・山口那津男が首相ポストに入る",
  formation.find((r) => r.post === "内閣総理大臣").member === "山口那津男");

// 設定保存・読み込みで参院議員への投票先を保持し、旧デフォルトは移行する
check("設定保存・読み込みで投票先を保持（pmVotes/pmRunoffVotes往復・version 12）",
  app.includes("version: 12") &&
  app.includes("pmVotes: state.pmVotes, pmRunoffVotes: state.pmRunoffVotes") &&
  app.includes("state.pmVotes = c.pmVotes || {};") &&
  app.includes("state.pmRunoffVotes = c.pmRunoffVotes || {};"));
check("指名対象（衆院当選議員・参院議員）への投票先はデフォルトで上書きされない",
  app.includes("if (!state.pmVotes[g.id] || !nomineeNames[state.pmVotes[g.id]])"));
check("旧設定（version 11以前）の旧デフォルト投票先だけを破棄して移行する",
  app.includes("PM_OLD_DEFAULTS_V11") &&
  app.includes('dpj: "野田佳彦", mirai: "小沢一郎", sdp: "照屋寛徳", pnp: "野間健"') &&
  app.includes("settingsVersion < 12"));

console.log(ok ? "\n首班指名ピッカー検証: 全項目OK" : "\n首班指名ピッカー検証: NGあり");
process.exit(ok ? 0 : 1);
