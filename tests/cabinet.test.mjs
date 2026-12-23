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
  ldp: "#357945", dpj: "#BC3533", ishin: "#8BC34A", komei: "#F06292",
  your: "#4598DA", mirai: "#49A25A", jcp: "#7957DA", ind: "#BDBDBD",
  sdp: "#4FC3F7", daichi: "#2E7D32", pnp: "#FFA500", shoha: "#757575",
};
check("政党カラー統一",
  engine.DISPLAY_GROUPS.every((g) => g.color === expectedColors[g.id]));
check("政党カラー背景の文字色は全て白",
  engine.DISPLAY_GROUPS.every((g) => g.text === "#fff"));
check("日本維新の会の表示名",
  engine.DISPLAY_GROUPS.find((g) => g.id === "ishin").name === "日本維新の会");

// 史実内閣がデフォルトで、補正は全政党ちょうど1.0
// 兼務ポストは1ポスト1行に分割され、全28ポストを19人が兼任する
check("史実内閣は28ポスト・19人",
  engine.HISTORICAL_CABINET.length === 28 &&
  engine.HISTORICAL_MINISTER_COUNT === 19 &&
  engine.uniqueMinisters(engine.HISTORICAL_CABINET).length === 19,
  `(${engine.HISTORICAL_CABINET.length}ポスト・${engine.HISTORICAL_MINISTER_COUNT}人)`);
const postCountByName = {};
for (const e of engine.HISTORICAL_CABINET) {
  postCountByName[e.name] = (postCountByName[e.name] || 0) + 1;
}
check("史実内閣の兼任者（岡田2・樽床2・小平2・中塚4・前原3・下地2）",
  postCountByName["岡田克也"] === 2 && postCountByName["樽床伸二"] === 2 &&
  postCountByName["小平忠正"] === 2 && postCountByName["中塚一宏"] === 4 &&
  postCountByName["前原誠司"] === 3 && postCountByName["下地幹郎"] === 2 &&
  Object.values(postCountByName).filter((n) => n > 1).length === 6,
  JSON.stringify(Object.fromEntries(
    Object.entries(postCountByName).filter(([, n]) => n > 1))));
check("分割後のポスト名に結合表記（・）が残っていない",
  engine.HISTORICAL_CABINET.every((e) => !e.post.includes("・")),
  engine.HISTORICAL_CABINET.map((e) => e.post).join(" / "));

// 旧形式の結合ポストは兼任形式へ展開できる（担当者を保持）
const expandedOld = engine.expandCabinetPosts([
  { post: "副総理・内閣府特命担当大臣（行政刷新）", name: "岡田克也", group: "dpj" },
  { post: "総務大臣・内閣府特命担当大臣（沖縄及び北方対策）国家公安委員会委員長・内閣府特命担当大臣（消費者）",
    name: "小平忠正", group: "dpj" },
  { post: "内閣府特命担当大臣（金融・新しい公共・少子化対策・男女共同参画）",
    member: "中塚一宏" },
  { post: "内閣府特命担当大臣（経済財政政策・科学技術政策）・国家戦略担当大臣",
    name: "前原誠司", group: "dpj" },
  { post: "内閣府特命担当大臣（防災）・郵政民営化担当大臣", name: "下地幹郎", group: "pnp" },
]);
check("旧形式の結合ポストを分割展開できる",
  expandedOld.length === 2 + 4 + 4 + 3 + 2 &&
  expandedOld.filter((e) => e.name === "岡田克也").length === 2 &&
  expandedOld.filter((e) => e.name === "小平忠正").length === 4 &&
  expandedOld.filter((e) => e.member === "中塚一宏").length === 4 &&
  expandedOld.every((e) => !e.post.includes("・")),
  expandedOld.map((e) => `${e.post}:${e.name || e.member}`).join(" / "));
const hist = engine.cabinetFactors(engine.HISTORICAL_CABINET, data.profiles, data.senateProfiles);
check("史実内閣の補正係数は全政党1.0",
  Object.values(hist.factors).every((f) => Math.abs(f - 1) < 1e-9),
  JSON.stringify(hist.factors));
const ministerFactors = engine.ministerDistrictFactors(engine.HISTORICAL_CABINET, data.profiles, data.senateProfiles);
check("史実閣僚の選挙区補正は1.0",
  Object.values(ministerFactors).every((f) => Math.abs(f - 1) < 1e-9));

// 兼任者は補正計算で1人として数える: 史実内閣に岡田克也の兼任ポストを
// 追加しても、人数・平均能力値・補正係数は変わらない
const extraConcurrent = [
  ...engine.HISTORICAL_CABINET,
  { post: "内閣府特命担当大臣（兼任テスト）", name: "岡田克也", group: "dpj",
    candidateId: "mie-3-1" },
  { post: "内閣府特命担当大臣（兼任テスト2）", name: "中塚一宏", group: "dpj",
    candidateId: "kanagawa-12-3" },
];
const extraFactors = engine.cabinetFactors(extraConcurrent, data.profiles, data.senateProfiles);
check("兼任ポストを追加しても補正は全政党1.0のまま（人数ベース）",
  Object.values(extraFactors.factors).every((f) => Math.abs(f - 1) < 1e-9) &&
  extraFactors.counts.dpj === hist.counts.dpj &&
  extraFactors.counts.pnp === hist.counts.pnp,
  `(dpj閣僚数=${extraFactors.counts.dpj}人, pnp=${extraFactors.counts.pnp}人)`);
// 同一人物を何ポストに任命しても、1ポストだけの場合と同じ補正になる
const singlePost = [{ post: "副総理", name: "兼任テスト大臣", group: "dpj", ability: 130 }];
const manyPosts = Array.from({ length: 5 }, (_, i) => ({
  post: `ポスト${i + 1}`, name: "兼任テスト大臣", group: "dpj", ability: 130 }));
check("同一人物の複数ポスト任命は1人分として計算される",
  engine.cabinetFactors(singlePost, data.profiles).factors.dpj ===
  engine.cabinetFactors(manyPosts, data.profiles).factors.dpj &&
  engine.cabinetFactors(manyPosts, data.profiles).counts.dpj === 1);

// 無変更で史実議席を完全再現
const base = engine.simulate(data, { cabinetLineup: engine.HISTORICAL_CABINET });
const expected = { ldp: 294, dpj: 57, ishin: 54, komei: 31, your: 18, mirai: 9,
  jcp: 8, sdp: 2, daichi: 1, pnp: 1, shoha: 0, ind: 5 };
check("史実内閣・無変更で史実議席を完全再現",
  Object.entries(expected).every(([g, n]) => base.tally[g].total === n),
  JSON.stringify(Object.fromEntries(Object.entries(base.tally).map(([g, t]) => [g, t.total]))));

// 兼任ポストを追加しただけでは結果は変わらない
const extraResult = engine.simulate(data, { cabinetLineup: extraConcurrent });
check("兼任ポスト追加のみでは史実議席のまま",
  Object.entries(expected).every(([g, n]) => extraResult.tally[g].total === n),
  JSON.stringify(Object.fromEntries(
    Object.entries(extraResult.tally).map(([g, t]) => [g, t.total]))));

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

// 閣僚1人の交代でも結果が動く（岡田克也の担当2ポストとも能力の低い新人へ）
const oneWeak = engine.HISTORICAL_CABINET.map((m) =>
  m.name === "岡田克也"
    ? { ...m, name: "新人", candidateId: undefined, ability: 70 } : m);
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
  "たちあがれ日本": "shoha", "新党改革": "shoha", "沖縄社会大衆党": "sdp",
  "新党大地・真民主": "daichi" };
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

// 連立デフォルト: 公明党は安倍晋三を指名し、自民＋公明が組閣母体
check("首班指名デフォルト: 公明は安倍晋三を指名",
  engine.PM_COALITION_DEFAULTS.komei === "安倍晋三",
  JSON.stringify(engine.PM_COALITION_DEFAULTS));
const pmCoalition = engine.pmElection(houseTally, senateTally,
  { ...votes, ...engine.PM_COALITION_DEFAULTS }, {});
check("連立指名: 安倍晋三325票・組閣母体は自民＋公明",
  pmCoalition.winner === "安倍晋三" &&
  pmCoalition.house.round1["安倍晋三"] === 325 &&
  ["ldp", "komei"].every((g) => pmCoalition.nominatingParties.includes(g)),
  JSON.stringify(pmCoalition.nominatingParties));

// 無所属議員の所属政党見直し: 2012年総選挙で政党から出馬した解散前無所属議員は
// その政党表示とし、亀井静香は日本未来の党（候補者データでも未来・中国ブロック重複）
const houseByName = Object.fromEntries(data.houseMembers.map((m) => [m.name, m]));
check("無所属見直し: 亀井静香・木内孝胤は日本未来の党、中津川博郷は日本維新の会、平智之はみんなの党",
  houseByName["亀井静香"].party === "日本未来の党" &&
  houseByName["木内孝胤"].party === "日本未来の党" &&
  houseByName["中津川博郷"].party === "日本維新の会" &&
  houseByName["平智之"].party === "みんなの党",
  ["亀井静香", "木内孝胤", "中津川博郷", "平智之"]
    .map((n) => `${n}=${houseByName[n].party}`).join(" / "));
const senateByName = Object.fromEntries(data.senateMembers.map((m) => [m.name, m]));
check("無所属見直し: 平山誠・横峯良郎は新党大地・真民主",
  senateByName["平山誠"].party === "新党大地・真民主" &&
  senateByName["横峯良郎"].party === "新党大地・真民主" &&
  senateTally.daichi === 2 && senateTally.ind === 9,
  `(参院 大地=${senateTally.daichi}, 無所属=${senateTally.ind})`);
const indCandidates = data.constituencies.flatMap((d) =>
  d.candidates.filter((c) => c.party === "ind"));
check("無所属候補者は48人・当選5人（届出政党ベースで史実どおり）",
  indCandidates.length === 48 &&
  indCandidates.filter((c) => c.historicalResult === "smd").length === 5,
  `(候補=${indCandidates.length}, 当選=${indCandidates.filter((c) => c.historicalResult === "smd").length})`);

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


// 建制順: 兼任ポストが担当者ごとに固まらず、建制順の位置に分散する
const sortedPosts = engine.sortCabinetPosts(engine.HISTORICAL_CABINET).map((e) => e.post);
const ranks = sortedPosts.map((post) => engine.cabinetPostRank(post));
check("建制順ソート: ランクが単調非減少",
  ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), sortedPosts.join(" / "));
check("建制順: 総理→副総理→総務→法務→外務→財務の順",
  sortedPosts.slice(0, 6).join(",") ===
  "内閣総理大臣,副総理,総務大臣,法務大臣,外務大臣,財務大臣",
  sortedPosts.slice(0, 6).join(","));
check("建制順: 特命担当大臣は国家公安委員会委員長の後、その他の担当大臣は最後",
  sortedPosts.indexOf("国家公安委員会委員長") <
    sortedPosts.findIndex((post) => post.startsWith("内閣府特命担当大臣")) &&
  sortedPosts.findIndex((post) => post.startsWith("内閣府特命担当大臣")) <
    sortedPosts.findIndex((post) => engine.cabinetPostRank(post) === 50));
// 追加ポストも建制順の位置へ入る
const withAdded = engine.sortCabinetPosts(
  engine.formationDefaultCabinet().concat([
    { post: "内閣府特命担当大臣（防災）", member: "" },
    { post: "国家公安委員会委員長", member: "" },
    { post: "○○担当大臣", member: "" },
  ])).map((e) => e.post);
check("追加ポストの建制順挿入（公安→特命→その他担当）",
  withAdded.indexOf("復興大臣") < withAdded.indexOf("国家公安委員会委員長") &&
  withAdded.indexOf("国家公安委員会委員長") <
    withAdded.indexOf("内閣府特命担当大臣（防災）") &&
  withAdded[withAdded.length - 1] === "○○担当大臣", withAdded.join(" / "));
// 組閣の初期ポストは基本15ポストのみ
const formationDefault = engine.formationDefaultCabinet();
check("組閣初期ポストは基本15ポストのみ（公安・特命・その他担当なし）",
  formationDefault.length === 15 &&
  formationDefault[0].post === "内閣総理大臣" &&
  formationDefault.every((e) => e.post !== "国家公安委員会委員長" &&
    !e.post.startsWith("内閣府特命担当大臣") &&
    engine.cabinetPostRank(e.post) <= 31),
  formationDefault.map((e) => e.post).join(" / "));

console.log(ok ? "\n内閣・首班指名検証: 全項目OK" : "\n内閣・首班指名検証: NGあり");
process.exit(ok ? 0 : 1);
