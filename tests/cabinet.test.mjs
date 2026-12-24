// 内閣布陣（選挙結果に影響しないこと）・特性タグ・構成サマリー・首班指名選挙の検証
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

// 史実内閣がデフォルト。兼務ポストは1ポスト1行に分割され、全28ポストを19人が兼任する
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
// 無変更で史実議席を完全再現
const base = engine.simulate(data, { cabinetLineup: engine.HISTORICAL_CABINET });
const expected = { ldp: 294, dpj: 57, ishin: 54, komei: 31, your: 18, mirai: 9,
  jcp: 8, sdp: 2, daichi: 1, pnp: 1, shoha: 0, ind: 5 };
check("史実内閣・無変更で史実議席を完全再現",
  Object.entries(expected).every(([g, n]) => base.tally[g].total === n),
  JSON.stringify(Object.fromEntries(Object.entries(base.tally).map(([g, t]) => [g, t.total]))));
check("simulate の戻り値に内閣補正係数が含まれない",
  !("cabinetFactors" in base));

// 布陣を変更しても議席は変わらない（内閣布陣補正は廃止）
const extraConcurrent = [
  ...engine.HISTORICAL_CABINET,
  { post: "内閣府特命担当大臣（兼任テスト）", name: "岡田克也", group: "dpj",
    candidateId: "mie-3-1" },
];
const lineups = {
  "兼任ポスト追加": extraConcurrent,
  "全閣僚を新人に交代": engine.HISTORICAL_CABINET.map((m) => ({
    ...m, name: "新人", candidateId: undefined, senateId: undefined })),
  "自民党中心の布陣": engine.HISTORICAL_CABINET.map((m) => ({ ...m, group: "ldp" })),
  "空席のみ": engine.HISTORICAL_CABINET.map((m) => ({ post: m.post, name: "", group: "ind" })),
  "布陣なし（空配列）": [],
  // 旧設定に能力値項目が残っていても壊れず、結果にも影響しない
  "旧設定（ability項目付き）": engine.HISTORICAL_CABINET.map((m) => ({ ...m, ability: 70 })),
};
for (const [label, lineup] of Object.entries(lineups)) {
  const r = engine.simulate(data, { cabinetLineup: lineup });
  check(`布陣変更で議席が変わらない: ${label}`,
    Object.entries(expected).every(([g, n]) => r.tally[g].total === n),
    JSON.stringify(Object.fromEntries(
      Object.entries(r.tally).map(([g, t]) => [g, t.total]))));
}
// 支持率を動かせば従来どおり結果が動く（布陣への評価はスライダーで表現）
const supportMoved = engine.simulate(data, { supportFactors: { dpj: 2.0 } });
check("支持率変更では議席が動く（民主2倍で57議席超）",
  supportMoved.tally.dpj.total > 57, `(57→${supportMoved.tally.dpj.total})`);

// 能力値関連のAPIがエンジンに残っていない
check("能力値APIが削除されている",
  ["candidateAbility", "memberAbility", "ministerAbility", "cabinetFactors",
   "ministerDistrictFactors", "rawAbilityScore", "abilityFromRaw",
   "ABILITY_CALIBRATION"].every((k) => !(k in engine)));

// 特性タグ抽出の代表例
const houseProfileByName = {};
for (const m of data.houseMembers) {
  if (data.profiles[m.candidateId2012]) houseProfileByName[m.name] = data.profiles[m.candidateId2012];
}
const senateProfileByName = {};
for (const m of data.senateMembers) senateProfileByName[m.name] = data.senateProfiles[m.id];
function tagsOf(name) {
  return engine.traitTags(houseProfileByName[name] || senateProfileByName[name]);
}
check("特性タグ: 野田佳彦は首相経験・閣僚経験・専門：財務・金融",
  ["pm", "minister", "specFinance"].every((t) => tagsOf("野田佳彦").includes(t)),
  engine.traitTagLabels(houseProfileByName["野田佳彦"]).join("・"));
check("特性タグ: 岡田克也は閣僚経験・党役員経験・官僚出身（通産省職員）",
  ["minister", "partyOfficer", "bureaucrat"].every((t) => tagsOf("岡田克也").includes(t)),
  engine.traitTagLabels(houseProfileByName["岡田克也"]).join("・"));
check("特性タグ: 横路孝弘は地方首長経験（道知事）・弁護士",
  ["localChief", "lawyer"].every((t) => tagsOf("横路孝弘").includes(t)),
  engine.traitTagLabels(houseProfileByName["横路孝弘"]).join("・"));
// 史実内閣の参院閣僚は、参院略歴が入閣前の記載でも閣僚経験タグが付く
// （郡司彰・羽田雄一郎・長浜博行・平野達男）。長浜博行の
// 「党次の内閣環境相」自体は専門：環境の根拠にはしない。
check("特性タグ: 史実内閣の参院閣僚4人に閣僚経験タグが付く",
  ["郡司彰", "羽田雄一郎", "長浜博行", "平野達男"]
    .every((n) => tagsOf(n).includes("minister") &&
      engine.hasCabinetExperience(senateProfileByName[n]) === true) &&
  tagsOf("郡司彰").includes("viceMinister") &&
  tagsOf("郡司彰").includes("specAgriculture") &&
  !tagsOf("長浜博行").includes("specEnvironment"),
  ["郡司彰", "羽田雄一郎", "長浜博行", "平野達男"]
    .map((n) => `${n}=${engine.traitTagLabels(senateProfileByName[n]).join("・")}`)
    .join(" / "));
check("特性タグ: 副知事経験者は地方首長経験に数えない（大泉博子・斎藤健）",
  !tagsOf("大泉博子").includes("localChief") &&
  !tagsOf("斎藤健").includes("localChief"));
check("特性タグ: 略歴がない人にはタグを付けない",
  engine.traitTags(null).length === 0 &&
  engine.traitTags({}).length === 0 &&
  engine.hasCabinetExperience(null) === null &&
  engine.hasCabinetExperience({}) === null);
// タグ付与人数（解散前衆院479人・参院242人のうちプロフィールがある678人）
const poolProfiles = [
  ...data.houseMembers.map((m) => data.profiles[m.candidateId2012]),
  ...data.senateMembers.map((m) => data.senateProfiles[m.id]),
].filter(Boolean);
const tagCounts = {};
for (const profile of poolProfiles) {
  for (const t of engine.traitTags(profile)) tagCounts[t] = (tagCounts[t] || 0) + 1;
}
check("特性タグ付与人数: 首相経験4人・閣僚経験107人・地方首長経験23人",
  poolProfiles.length === 678 && tagCounts.pm === 4 &&
  tagCounts.minister === 107 && tagCounts.localChief === 23,
  JSON.stringify(tagCounts));

// 内閣構成サマリー: 史実内閣（28ポスト・19人、兼任者は1人）
const infoByName = {};
for (const m of data.houseMembers) {
  const profile = data.profiles[m.candidateId2012];
  infoByName[m.name] = {
    age: profile && typeof profile.age === "number" ? profile.age : null,
    house: "衆",
    cabinetExperience: engine.hasCabinetExperience(profile),
  };
}
for (const m of data.senateMembers) {
  const profile = data.senateProfiles[m.id];
  infoByName[m.name] = {
    age: profile.ageAtElection + (2012 - profile.electionYear),
    house: "参",
    cabinetExperience: engine.hasCabinetExperience(profile),
  };
}
infoByName["森本敏"] = { age: null, house: "民間",
  cabinetExperience: engine.hasCabinetExperience(
    { career: "防衛大臣（民間人）・防衛大学校教授" }) };
infoByName["滝実"] = { age: null, house: "衆",
  cabinetExperience: engine.hasCabinetExperience(
    { career: "法務大臣〈元〉衆院議員" }) };
const histSummary = engine.cabinetSummary(engine.HISTORICAL_CABINET, infoByName);
check("構成サマリー: 史実内閣は28ポスト・19人（兼任者は1人）",
  histSummary.posts === 28 && histSummary.people === 19,
  JSON.stringify(histSummary));
check("構成サマリー: 参院議員4人（郡司・羽田・長浜・平野）・衆院議員14人・民間人等1人（森本敏）",
  histSummary.senate === 4 && histSummary.house === 14 &&
  histSummary.otherHouse === 1, JSON.stringify(histSummary));
check("構成サマリー: 閣僚経験者19人・初入閣0人（略歴判定可能19人）",
  histSummary.cabinetExperienced === 19 && histSummary.firstTime === 0 &&
  histSummary.experienceKnown === 19, JSON.stringify(histSummary));
check("構成サマリー: 平均年齢は年齢判明17人で計算される",
  histSummary.ageKnown === 17 &&
  Math.abs(histSummary.averageAge - 56.8) < 0.15,
  `(平均=${histSummary.averageAge && histSummary.averageAge.toFixed(2)}歳, 判明=${histSummary.ageKnown}人)`);
// 兼任ポストを増やしても人数・平均年齢は変わらない
const extraSummary = engine.cabinetSummary(extraConcurrent, infoByName);
check("構成サマリー: 兼任ポスト追加で人数・平均年齢は不変",
  extraSummary.people === histSummary.people &&
  extraSummary.averageAge === histSummary.averageAge &&
  extraSummary.posts === histSummary.posts + 1);
// 空席・判定不能な人は数えない／分母に入れない
const sparseSummary = engine.cabinetSummary([
  { post: "内閣総理大臣", name: "野田佳彦" },
  { post: "副総理", name: "" },
  { post: "総務大臣", name: "鳩山由紀夫" }, // プロフィールなし→閣僚経験は判定不能
], infoByName);
check("構成サマリー: 空席は数えず、判定不能は分母に入れない",
  sparseSummary.people === 2 && sparseSummary.posts === 2 &&
  sparseSummary.experienceKnown === 1 &&
  sparseSummary.cabinetExperienced === 1 && sparseSummary.firstTime === 0,
  JSON.stringify(sparseSummary));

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
// 参院集計からは衆院に立候補している転じた10人の参院側を除く（母数232）
for (const m of engine.filterSenateMembers(data.senateMembers, {}, {})) {
  const gid = MEMBER_GROUP[m.party];
  if (gid) senateTally[gid]++;
}
const votes = { ldp: "安倍晋三", dpj: "海江田万里", ishin: "石原慎太郎",
  komei: "山口那津男", your: "渡辺喜美", mirai: "森裕子", jcp: "志位和夫",
  sdp: "福島瑞穂", daichi: "石川知裕", pnp: "自見庄三郎", shoha: "片山虎之助",
  ind: "中村喜四郎" };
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

// 他党候補の指名: どの政党からも他党の当選議員を指名できる
// （民主党→安倍晋三、自民党→海江田万里。票数と組閣母体に反映される）
const pmCross = engine.pmElection(houseTally, senateTally,
  { ...votes, komei: "安倍晋三", dpj: "安倍晋三", ldp: "海江田万里" }, {});
check("他党指名: 民主党は安倍晋三、自民党は海江田万里を指名できる",
  pmCross.house.round1["安倍晋三"] === 31 + 57 &&
  pmCross.house.round1["海江田万里"] === 294 &&
  pmCross.winner === "海江田万里" &&
  JSON.stringify(pmCross.nominatingParties) === JSON.stringify(["ldp"]),
  JSON.stringify(pmCross.house.round1));

// 決選投票でも他党候補を指名できる（民主党が決選で安倍晋三へ、
// 日本維新の会が決選で海江田万里へ投票するケース）
const pmRunoffCross = engine.pmElection(
  { ldp: 200, dpj: 150, ishin: 130 }, { ldp: 80, dpj: 90, ishin: 72 },
  { ldp: "安倍晋三", dpj: "野田佳彦", ishin: "石原慎太郎" },
  { dpj: "安倍晋三" });
check("決選投票の他党指名: 民主党が安倍晋三へ投票して勝者・母体に反映",
  pmRunoffCross.house.decisiveRound === 2 &&
  pmRunoffCross.house.runoff["安倍晋三"] === 350 &&
  pmRunoffCross.winner === "安倍晋三" &&
  pmRunoffCross.nominatingParties.includes("ldp") &&
  pmRunoffCross.nominatingParties.includes("dpj"),
  JSON.stringify(pmRunoffCross.house));
const pmRunoffCross2 = engine.pmElection(
  { ldp: 200, dpj: 150, ishin: 130 }, { ldp: 80, dpj: 90, ishin: 72 },
  { ldp: "安倍晋三", dpj: "海江田万里", ishin: "石原慎太郎" },
  { ishin: "海江田万里" });
check("決選投票の他党指名: 日本維新の会が海江田万里へ投票して勝者・母体に反映",
  pmRunoffCross2.house.decisiveRound === 2 &&
  pmRunoffCross2.house.runoff["海江田万里"] === 280 &&
  pmRunoffCross2.winner === "海江田万里" &&
  pmRunoffCross2.nominatingParties.includes("dpj") &&
  pmRunoffCross2.nominatingParties.includes("ishin"),
  JSON.stringify(pmRunoffCross2.house));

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
// MEMBER_PARTY_GROUP で日本未来の党が mirai に解決し、解散前衆参プールの
// mirai は65人（亀井静香・木内孝胤を含む）になる
{
  const appJs = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const memberPartyGroup = Object.fromEntries(
    [...appJs.match(/var MEMBER_PARTY_GROUP = \{[^}]+\};/)[0]
      .matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const poolGroups = [...data.houseMembers, ...data.senateMembers]
    .map((m) => memberPartyGroup[m.party] || "ind");
  check("日本未来の党はmirai区分（プール65人、亀井・木内を含む）",
    memberPartyGroup["日本未来の党"] === "mirai" &&
    poolGroups.filter((g) => g === "mirai").length === 65 &&
    ["亀井静香", "木内孝胤"].every(
      (n) => memberPartyGroup[houseByName[n].party] === "mirai"),
    `(mirai=${poolGroups.filter((g) => g === "mirai").length}人)`);
}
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

// 参院プロフィールの充足率
const senateProfiles = Object.values(data.senateProfiles || {});
check("参院プロフィール242人分（略歴・読み全員、学歴241人、当選回数239人）",
  senateProfiles.length === 242 &&
  senateProfiles.every((p) => p.career && p.reading) &&
  senateProfiles.filter((p) => p.education).length === 241 &&
  senateProfiles.filter((p) => typeof p.senateWins === "number").length === 239,
  `(n=${senateProfiles.length})`);
// 首班指名グラフ用 breakdown: 票数合計が衆480・参232（転じた10人の参院側を除く）と一致
function breakdownTotal(bd) {
  return Object.values(bd || {}).reduce((a, r) => a + r.total, 0);
}
function breakdownPartyTotal(bd) {
  return Object.values(bd || {}).reduce(
    (a, r) => a + Object.values(r.byParty).reduce((x, y) => x + y, 0), 0);
}
check("首班指名 breakdown 合計: 衆480・参232",
  breakdownTotal(pm.house.breakdown1) === 480 &&
  breakdownPartyTotal(pm.house.breakdown1) === 480 &&
  breakdownTotal(pm.senate.breakdown1) === 232 &&
  breakdownPartyTotal(pm.senate.breakdown1) === 232,
  `(衆=${breakdownTotal(pm.house.breakdown1)}, 参=${breakdownTotal(pm.senate.breakdown1)})`);
check("首班指名 breakdown: 安倍晋三294票は自民党票のみ",
  pm.house.breakdown1["安倍晋三"].total === 294 &&
  pm.house.breakdown1["安倍晋三"].byParty.ldp === 294);
check("決選投票 breakdown 合計も衆480・参242（合成集計の母数どおり）",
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
