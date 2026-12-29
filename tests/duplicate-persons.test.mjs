// 重複人物（参院から衆院へ転じた10人・同名の別人）の検証
// - 対応表（参院ID↔候補者ID）と当選6人・落選4人
// - 首班指名・決選投票・組閣プールに同一人物が2行出ない
// - 参院集計から10票除かれる（母数232・過半数117）
// - 落選4人が組閣プールに出ない
// - 不出馬切替（比例単独は名簿無効化）で参院議員として戻る
// - 同名の別人（金子恵美2人）の区別と表記違い（髙木義明／高木義明）の照合
// - 首班指名・決選投票で同名別人への投票が合算されないこと
// - 設定往復（氏名＋ID併記・version 13）でIDが保持されること
// - 旧設定（IDなし）の曖昧氏名が別人へ帰属しないこと
// - 内閣構成サマリーの兼任一意化はID基準
// 実行: node tests/duplicate-persons.test.mjs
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

// ---- 対応表 ----
const transfers = engine.SENATE_TO_HOUSE_TRANSFERS;
check("対応表は10人（当選6人・落選4人の氏名どおり）",
  transfers.length === 10 &&
  JSON.stringify(transfers.map((t) => t.name)) === JSON.stringify([
    "藤井孝男", "義家弘介", "岸信夫", "上野宏史", "小熊慎司", "桜内文城",
    "中村哲治", "友近聡朗", "外山斎", "姫井由美子"]),
  transfers.map((t) => `${t.name}:${t.senateId}↔${t.candidateId}`).join(" / "));

const senateById = Object.fromEntries(data.senateMembers.map((m) => [m.id, m]));
const candidateById = {};
for (const d of data.constituencies) {
  for (const c of d.candidates) candidateById[c.id] = { ...c, districtName: d.districtName };
}
for (const [block, lists] of Object.entries(data.proportionalLists)) {
  for (const [party, entries] of Object.entries(lists)) {
    for (const e of entries) {
      if (!candidateById[e.candidateId]) {
        candidateById[e.candidateId] = { ...e, party, prBlock: block };
      }
    }
  }
}
check("対応表の参院ID・候補者IDが実データに存在し氏名が一致する",
  transfers.every((t) => senateById[t.senateId]?.name === t.name &&
    candidateById[t.candidateId]?.name === t.name));
check("藤井孝男のみ比例単独（prOnly）",
  transfers.filter((t) => t.prOnly).map((t) => t.name).join() === "藤井孝男" &&
  candidateById["pr-tokai-ishin-1"].dual === false);

// ---- 無変更時の史実議席・当選／落選 ----
const result = engine.simulate(data, {});
const expected = { ldp: 294, dpj: 57, ishin: 54, komei: 31, your: 18,
  mirai: 9, jcp: 8, sdp: 2, daichi: 1, pnp: 1, shoha: 0, ind: 5 };
const houseTally = Object.fromEntries(
  Object.entries(result.tally).map(([g, t]) => [g, t.total]));
check("無変更で史実議席を完全再現（総480）",
  Object.entries(expected).every(([g, n]) => houseTally[g] === n) &&
  Object.values(houseTally).reduce((a, n) => a + n, 0) === 480,
  JSON.stringify(houseTally));

function electedList(res) {
  const list = [], seen = new Set();
  for (const dr of res.districtResults) {
    if (dr.winner && !seen.has(dr.winner.id)) {
      seen.add(dr.winner.id);
      list.push({ name: dr.winner.name, house: "衆", candidateId: dr.winner.id,
        group: engine.PARTY_TO_GROUP[dr.winner.party] || "shoha" });
    }
  }
  for (const [id, w] of Object.entries(res.prWinners)) {
    if (!seen.has(id)) {
      seen.add(id);
      list.push({ name: w.entry.name, house: "衆", candidateId: id,
        group: engine.PARTY_TO_GROUP[w.party] || "shoha" });
    }
  }
  return list;
}
const elected = electedList(result);
const electedIds = new Set(elected.map((m) => m.candidateId));
const winners = transfers.filter((t) => electedIds.has(t.candidateId));
const losers = transfers.filter((t) => !electedIds.has(t.candidateId));
check("当選6人（藤井・義家・岸・上野・小熊・桜内）・落選4人（中村・友近・外山・姫井）",
  JSON.stringify(winners.map((t) => t.name)) === JSON.stringify(
    ["藤井孝男", "義家弘介", "岸信夫", "上野宏史", "小熊慎司", "桜内文城"]) &&
  JSON.stringify(losers.map((t) => t.name)) === JSON.stringify(
    ["中村哲治", "友近聡朗", "外山斎", "姫井由美子"]));

// ---- 参院集計（-10票・母数・過半数） ----
const memberPartyGroup = Object.fromEntries(
  [...app.match(/var MEMBER_PARTY_GROUP = \{[^}]+\};/)[0]
    .matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
function senateTally(withdrawn = {}, prDisabled = {}) {
  const tally = {};
  for (const g of engine.DISPLAY_GROUPS) tally[g.id] = 0;
  for (const m of engine.filterSenateMembers(
      data.senateMembers, withdrawn, prDisabled)) {
    const gid = memberPartyGroup[m.party];
    if (gid) tally[gid]++;
  }
  return tally;
}
function senateTallyAll() {
  const tally = {};
  for (const g of engine.DISPLAY_GROUPS) tally[g.id] = 0;
  for (const m of data.senateMembers) {
    const gid = memberPartyGroup[m.party];
    if (gid) tally[gid]++;
  }
  return tally;
}
const tallyBefore = senateTallyAll();
const tallyAfter = senateTally();
const total = (t) => Object.values(t).reduce((a, n) => a + n, 0);
check("参院集計は10票減る（母数242→232）",
  total(tallyBefore) === 242 && total(tallyAfter) === 232,
  `(${JSON.stringify(tallyAfter)})`);
check("党派別: 自民82→80・みんな11→8・未来12→8・諸派5→4、他は不変",
  tallyBefore.ldp === 82 && tallyAfter.ldp === 80 &&
  tallyBefore.your === 11 && tallyAfter.your === 8 &&
  tallyBefore.mirai === 12 && tallyAfter.mirai === 8 &&
  tallyBefore.shoha === 5 && tallyAfter.shoha === 4 &&
  ["dpj", "komei", "jcp", "sdp", "daichi", "pnp", "ind", "ishin"]
    .every((g) => tallyBefore[g] === tallyAfter[g]),
  `(前=${JSON.stringify(tallyBefore)} 後=${JSON.stringify(tallyAfter)})`);

// デフォルト投票先（諸派は藤井孝男の参院側が除かれるため片山虎之助）
const defaultVotes = { ldp: "安倍晋三", dpj: "海江田万里",
  ishin: "石原慎太郎", komei: engine.PM_COALITION_DEFAULTS.komei,
  your: "渡辺喜美", mirai: "森裕子", jcp: "志位和夫", sdp: "福島瑞穂",
  daichi: "石川知裕", pnp: "自見庄三郎", shoha: "片山虎之助",
  ind: "中村喜四郎" };
const pmDefault = engine.pmElection(houseTally, tallyAfter, defaultVotes, {});
check("首班指名デフォルト安倍325票維持（衆院・自民294＋公明31）",
  pmDefault.winner === "安倍晋三" &&
  pmDefault.house.round1["安倍晋三"] === 325 &&
  JSON.stringify(pmDefault.nominatingParties) === JSON.stringify(["ldp", "komei"]));
check("参院デフォルト: 安倍99票（自民80＋公明19）・海江田87票・片山4票、母数232・過半数117で決選",
  pmDefault.senate.total === 232 && pmDefault.senate.majority === 117 &&
  pmDefault.senate.round1["安倍晋三"] === 99 &&
  pmDefault.senate.round1["海江田万里"] === 87 &&
  pmDefault.senate.round1["片山虎之助"] === 4 &&
  pmDefault.senate.decisiveRound === 2 &&
  pmDefault.senate.runoff["安倍晋三"] === 99,
  JSON.stringify(pmDefault.senate.round1));
check("参院過半数は母数から計算（117票で第1回決定・116票は決選）",
  engine.pmElection(houseTally, { ldp: 117, dpj: 115 },
    { ldp: "安倍晋三", dpj: "海江田万里" }, {}).senate.decisiveRound === 1 &&
  engine.pmElection(houseTally, { ldp: 116, dpj: 116 },
    { ldp: "安倍晋三", dpj: "海江田万里" }, {}).senate.decisiveRound === 2);

// ---- 指名対象プール（同一人物2行なし） ----
function senatePool(withdrawn = {}, prDisabled = {}) {
  return engine.filterSenateMembers(data.senateMembers, withdrawn, prDisabled)
    .map((m) => ({ name: m.name, house: "参", senateId: m.id,
      group: memberPartyGroup[m.party] || "ind" }));
}
const nominees = elected.concat(senatePool());
const nomineeKeys = nominees.map((m) => engine.personKey(m));
check("指名対象は衆院当選480＋参院232＝712人で、人物キーの重複がない",
  elected.length === 480 && senatePool().length === 232 &&
  nominees.length === 712 && new Set(nomineeKeys).size === 712,
  `(${elected.length}+${senatePool().length}=${nominees.length})`);
for (const t of transfers) {
  const rows = nominees.filter((m) => m.name === t.name);
  const shouldBeHouse = winners.includes(t);
  check(`指名対象に${t.name}は1行のみ（${shouldBeHouse ? "衆院当選議員" : "落選のため不在"}）`,
    rows.length === (shouldBeHouse ? 1 : 0) &&
    (!shouldBeHouse || (rows[0].house === "衆" &&
      rows[0].candidateId === t.candidateId)));
}
// 同名の別人・金子恵美は2行（民主参院と自民当選）でキーが異なる
const kanekoRows = nominees.filter((m) => m.name === "金子恵美");
check("金子恵美は同名の別人として2行（衆・自民 niigata-4-1／参・民主 senate-028）",
  kanekoRows.length === 2 &&
  kanekoRows.some((m) => m.house === "衆" && m.candidateId === "niigata-4-1" &&
    m.group === "ldp") &&
  kanekoRows.some((m) => m.house === "参" && m.senateId === "senate-028" &&
    m.group === "dpj") &&
  engine.personKey(kanekoRows[0]) !== engine.personKey(kanekoRows[1]),
  JSON.stringify(kanekoRows));

// ---- 組閣プール（落選4人が出ない） ----
function formationPool(groups, res = result, withdrawn = {}, prDisabled = {}) {
  const pool = electedList(res).filter((m) => groups.includes(m.group));
  for (const m of senatePool(withdrawn, prDisabled)) {
    if (groups.includes(m.group)) pool.push(m);
  }
  return pool;
}
const allGroups = engine.DISPLAY_GROUPS.map((g) => g.id);
const poolAll = formationPool(allGroups);
check("組閣プール（全政党母体）にも同一人物の2行がなく712人",
  poolAll.length === 712 &&
  new Set(poolAll.map((m) => engine.personKey(m))).size === 712);
for (const t of losers) {
  check(`落選した${t.name}は組閣プールに出ない（未来母体でも）`,
    !formationPool(["mirai"]).some((m) => m.name === t.name) &&
    !poolAll.some((m) => m.name === t.name));
}
const poolLdpKomei = formationPool(["ldp", "komei"]);
check("組閣プール（自民＋公明母体）は衆325＋参99＝424人",
  poolLdpKomei.length === 424 &&
  poolLdpKomei.filter((m) => m.house === "衆").length === 325 &&
  poolLdpKomei.filter((m) => m.house === "参").length === 99,
  `(${poolLdpKomei.length}人)`);

// ---- 不出馬切替で参院に戻る ----
{
  // 義家弘介（小選挙区）を不出馬にすると参院議員として戻る
  const withdrawn = { "kanagawa-16-1": true };
  const excluded = engine.excludedSenateIds(withdrawn, {});
  check("義家弘介を不出馬にすると参院側の除外が解ける（除外は9人）",
    !excluded["senate-125"] && Object.keys(excluded).length === 9);
  const tally = senateTally(withdrawn);
  check("不出馬で参院集計に戻る（自民80→81・母数232→233）",
    tally.ldp === 81 && total(tally) === 233, JSON.stringify(tally));
  const res = engine.simulate(data, { withdrawn });
  const pool = electedList(res).concat(senatePool(withdrawn));
  const rows = pool.filter((m) => m.name === "義家弘介");
  check("不出馬後は義家弘介が参院議員として1行だけ出る",
    rows.length === 1 && rows[0].house === "参" &&
    rows[0].senateId === "senate-125");
  const fpool = formationPool(["ldp"], res, withdrawn);
  check("不出馬後は義家弘介が参院議員として組閣プールに戻る",
    fpool.filter((m) => m.name === "義家弘介").length === 1 &&
    fpool.find((m) => m.name === "義家弘介").house === "参");
}
{
  // 藤井孝男（比例単独）は比例名簿の無効化で参院に戻る
  const prDisabled = { "pr-tokai-ishin-1": true };
  const excluded = engine.excludedSenateIds({}, prDisabled);
  check("藤井孝男の比例名簿を無効化すると参院側の除外が解ける",
    !excluded["senate-108"] && Object.keys(excluded).length === 9);
  const tally = senateTally({}, prDisabled);
  check("名簿無効化で参院集計に戻る（諸派4→5・母数232→233）",
    tally.shoha === 5 && total(tally) === 233, JSON.stringify(tally));
  const res = engine.simulate(data, { prDisabled });
  const pool = electedList(res).concat(senatePool({}, prDisabled));
  const rows = pool.filter((m) => m.name === "藤井孝男");
  check("名簿無効化後は藤井孝男が参院議員として1行だけ出る",
    rows.length === 1 && rows[0].house === "参" &&
    rows[0].senateId === "senate-108");
}
{
  // 小選挙区候補の比例名簿無効化だけでは参院に戻らない（出馬は続く）
  const excluded = engine.excludedSenateIds({}, { "kanagawa-16-1": true });
  check("義家弘介の比例名簿無効化だけでは参院に戻らない",
    excluded["senate-125"] === true &&
    Object.keys(excluded).length === 10);
  // 落選4人も不出馬にすれば参院に戻る
  const withdrawn = { "nara-2-4": true };
  const pool = formationPool(["mirai"], engine.simulate(data, { withdrawn }),
    withdrawn);
  check("落選した中村哲治も不出馬にすれば参院議員として組閣プールに戻る",
    pool.filter((m) => m.name === "中村哲治").length === 1 &&
    pool.find((m) => m.name === "中村哲治").house === "参" &&
    senateTally(withdrawn).mirai === 9);
}

// ---- 人物キー・同名区別・表記違い・再任照合 ----
check("人物キーは候補者ID・参院ID優先（転じた議員は両IDで同一キー）",
  engine.personKey({ name: "義家弘介", candidateId: "kanagawa-16-1" }) ===
    engine.personKey({ name: "義家弘介", senateId: "senate-125" }) &&
  engine.personKey({ name: "金子恵美", candidateId: "niigata-4-1" }) !==
    engine.personKey({ name: "金子恵美", senateId: "senate-028" }) &&
  engine.personKey({ name: "森本敏" }) === "name:森本敏" &&
  engine.personKey({ member: "" }) === null);
{
  // 再任: 解散前内閣の参院・金子恵美は、プールに両方の金子恵美が
  // いても参院側だけに引き継がれる
  const pool = [
    { name: "勝者", candidateId: "winner-1", tags: ["minister"], wins: 5 },
    { name: "金子恵美", candidateId: "niigata-4-1", house: "衆",
      tags: ["minister", "specFinance"], wins: 1 },
    { name: "金子恵美", senateId: "senate-028", house: "参",
      tags: ["minister", "specFinance"], wins: 1 },
  ];
  const rows = engine.suggestFormationCabinet({
    winner: "勝者", winnerKey: "candidate:winner-1", pool,
    preCabinet: [{ post: "財務大臣", name: "金子恵美", senateId: "senate-028" }],
  });
  const finance = rows.find((r) => r.post === "財務大臣");
  check("再任照合は同名の別人を区別する（参院・金子恵美を引き継ぐ）",
    finance.member === "金子恵美" && finance.basis === "reappointed" &&
    finance.senateId === "senate-028" && !finance.candidateId,
    JSON.stringify(finance));
  // プールに衆院・金子恵美しかいなければ再任にならない
  const rows2 = engine.suggestFormationCabinet({
    winner: "勝者", winnerKey: "candidate:winner-1",
    pool: pool.filter((m) => m.senateId !== "senate-028"),
    preCabinet: [{ post: "財務大臣", name: "金子恵美", senateId: "senate-028" }],
  });
  const finance2 = rows2.find((r) => r.post === "財務大臣");
  check("同名の別人のみがプールにいる場合は再任にしない",
    finance2.basis !== "reappointed", JSON.stringify(finance2));
  // 勝者も人物キーで特定できる（参院・金子恵美が勝者）
  const rows3 = engine.suggestFormationCabinet({
    winner: "金子恵美", winnerKey: "senate:senate-028", pool,
    preCabinet: [],
  });
  const pmRow = rows3.find((r) => r.post === "内閣総理大臣");
  check("勝者は人物キーで特定できる（参院・金子恵美が首相）",
    pmRow.member === "金子恵美" && pmRow.senateId === "senate-028" &&
    !pmRow.candidateId, JSON.stringify(pmRow));
}
{
  // 表記違い: 解散前衆院の髙木義明（candidateId nagasaki-1-2）と
  // 当選議員の高木義明（同ID）が再任として照合できる
  const houseTakagi = data.houseMembers.find(
    (m) => m.candidateId2012 === "nagasaki-1-2");
  check("表記違いの実データ（解散前・髙木義明／候補者・高木義明）",
    houseTakagi.name === "髙木義明" &&
    candidateById["nagasaki-1-2"].name === "高木義明");
  const pool = [
    { name: "勝者", candidateId: "winner-1", tags: ["minister"], wins: 5 },
    { name: "高木義明", candidateId: "nagasaki-1-2", house: "衆",
      tags: ["minister", "specEducation"], wins: 7 },
  ];
  const rows = engine.suggestFormationCabinet({
    winner: "勝者", pool,
    preCabinet: [{ post: "文部科学大臣", name: "髙木義明",
      candidateId: "nagasaki-1-2" }],
  });
  const edu = rows.find((r) => r.post === "文部科学大臣");
  check("表記違いでも候補者IDで再任照合できる（髙木義明→高木義明）",
    edu.member === "高木義明" && edu.basis === "reappointed" &&
    edu.candidateId === "nagasaki-1-2", JSON.stringify(edu));
}
{
  // 転じた議員: 解散前内閣の参院・義家弘介が当選衆院議員として再任
  const pool = [
    { name: "勝者", candidateId: "winner-1", tags: ["minister"], wins: 5 },
    { name: "義家弘介", candidateId: "kanagawa-16-1", house: "衆",
      tags: ["minister", "specEducation"], wins: 1 },
  ];
  const rows = engine.suggestFormationCabinet({
    winner: "勝者", pool,
    preCabinet: [{ post: "文部科学大臣", name: "義家弘介",
      senateId: "senate-125" }],
  });
  const edu = rows.find((r) => r.post === "文部科学大臣");
  check("転じた議員は参院ID↔候補者IDで再任照合できる（義家弘介）",
    edu.member === "義家弘介" && edu.basis === "reappointed" &&
    edu.candidateId === "kanagawa-16-1", JSON.stringify(edu));
}

// ---- 内閣構成サマリーのID基準一意化 ----
{
  const info = {
    "candidate:niigata-4-1": { age: 34, house: "衆", cabinetExperience: false },
    "senate:senate-028": { age: 47, house: "参", cabinetExperience: false },
    "candidate:kanagawa-16-1": { age: 41, house: "衆", cabinetExperience: false },
  };
  const summary = engine.cabinetSummary([
    { post: "財務大臣", member: "金子恵美", candidateId: "niigata-4-1" },
    { post: "総務大臣", member: "金子恵美", senateId: "senate-028" },
    { post: "文部科学大臣", member: "義家弘介", candidateId: "kanagawa-16-1" },
    { post: "内閣府特命担当大臣（教育）", member: "義家弘介", senateId: "senate-125" },
  ], info);
  check("構成サマリー: 同名の別人は2人・転じた議員の両表記は1人（計3人）",
    summary.people === 3 && summary.posts === 4 &&
    summary.house === 2 && summary.senate === 1 &&
    summary.ageKnown === 3,
    JSON.stringify(summary));
  check("uniqueMinisters もID基準（金子恵美2人・義家弘介1人）",
    engine.uniqueMinisters([
      { name: "金子恵美", candidateId: "niigata-4-1" },
      { name: "金子恵美", senateId: "senate-028" },
      { name: "義家弘介", candidateId: "kanagawa-16-1" },
      { name: "義家弘介", senateId: "senate-125" },
    ]).length === 3);
}

// ---- 同名の別人・金子恵美2人: 首班指名・決選投票で合算しない ----
const kanekoHouse = { name: "金子恵美", house: "衆", group: "ldp",
  candidateId: "niigata-4-1", partyName: "自民党",
  constituency: "新潟第4区", tags: [], wins: 1 };
const kanekoSenate = { name: "金子恵美", house: "参", group: "dpj",
  senateId: "senate-028", partyName: "民主党",
  constituency: "福島県選挙区", tags: [], wins: 1 };
const kanekoPool = [kanekoHouse, kanekoSenate];
check("氏名だけでは同名の別人を特定できない（一意な場合だけ解決）",
  engine.resolveUniquePersonByName(kanekoPool, "金子恵美") === null &&
  engine.resolveUniquePersonByName([kanekoHouse], "金子恵美") ===
    kanekoHouse &&
  engine.dedupePersonPool(kanekoPool).length === 2 &&
  engine.dedupePersonPool([
    { name: "義家弘介", house: "参", senateId: "senate-125" },
    { name: "義家弘介", house: "衆", candidateId: "kanagawa-16-1" },
  ]).length === 1 &&
  engine.dedupePersonPool([
    { name: "義家弘介", house: "参", senateId: "senate-125" },
    { name: "義家弘介", house: "衆", candidateId: "kanagawa-16-1" },
  ])[0].house === "衆" &&
  engine.hasPersonId(kanekoHouse) && engine.hasPersonId(kanekoSenate) &&
  !engine.hasPersonId({ name: "金子恵美" }));
const pmKaneko = engine.pmElection(houseTally, tallyAfter, {
  ldp: "candidate:niigata-4-1", dpj: "senate:senate-028",
  komei: { name: "金子恵美", candidateId: "niigata-4-1" },
}, {});
check("首班指名: 金子恵美2人への投票は合算されずIDで勝者が決まる",
  pmKaneko.house.round1["candidate:niigata-4-1"] === 325 &&
  pmKaneko.house.round1["senate:senate-028"] === 57 &&
  !("金子恵美" in pmKaneko.house.round1) &&
  pmKaneko.senate.round1["candidate:niigata-4-1"] === 99 &&
  pmKaneko.senate.round1["senate:senate-028"] === 87 &&
  pmKaneko.winner === "candidate:niigata-4-1" &&
  JSON.stringify(pmKaneko.nominatingParties) ===
    JSON.stringify(["ldp", "komei"]),
  JSON.stringify(pmKaneko.house.round1));
const pmRunoffKaneko = engine.pmElection(
  { ldp: 200, dpj: 150, komei: 130 }, { ldp: 80, dpj: 87, komei: 19 },
  { ldp: "candidate:niigata-4-1", dpj: "senate:senate-028",
    komei: "安倍晋三" },
  { komei: "senate:senate-028" });
check("決選投票: 金子恵美2人が決選の2人になりIDで勝者が決まる",
  pmRunoffKaneko.house.decisiveRound === 2 &&
  pmRunoffKaneko.house.finalists.includes("candidate:niigata-4-1") &&
  pmRunoffKaneko.house.finalists.includes("senate:senate-028") &&
  pmRunoffKaneko.house.runoff["senate:senate-028"] === 280 &&
  pmRunoffKaneko.house.runoff["candidate:niigata-4-1"] === 200 &&
  pmRunoffKaneko.winner === "senate:senate-028",
  JSON.stringify(pmRunoffKaneko.house));
check("投票先の正規化: 転じた議員の参院IDは候補者IDへ寄せ、同名別人は分ける",
  engine.pmVoteKey("senate:senate-125") === "candidate:kanagawa-16-1" &&
  engine.pmVoteKey({ name: "金子恵美", senateId: "senate-028" }) ===
    "senate:senate-028" &&
  engine.pmVoteKey({ name: "金子恵美", candidateId: "niigata-4-1" }) ===
    "candidate:niigata-4-1" &&
  engine.pmVoteKey("安倍晋三") === "安倍晋三");
// デフォルト投票先を人物キーで渡しても安倍晋三325票・参99票を維持
const pmDefaultById = engine.pmElection(houseTally, tallyAfter, {
  ...defaultVotes,
  ldp: "candidate:yamaguchi-4-1", komei: "candidate:yamaguchi-4-1",
}, {});
check("首班指名デフォルト: 人物キー投票でも安倍晋三 衆325票・参99票",
  pmDefaultById.winner === "candidate:yamaguchi-4-1" &&
  pmDefaultById.house.round1["candidate:yamaguchi-4-1"] === 325 &&
  pmDefaultById.senate.round1["candidate:yamaguchi-4-1"] === 99 &&
  pmDefaultById.nominatingParties.length === 2);

// ---- 組閣の勝者・旧設定の曖昧氏名・設定往復 ----
{
  const pool = [
    { name: "勝者", candidateId: "winner-1", tags: ["minister"], wins: 5 },
    kanekoHouse, kanekoSenate,
  ];
  const winnerSenate = engine.suggestFormationCabinet({
    posts: ["内閣総理大臣", "財務大臣"],
    winner: kanekoSenate, preCabinet: [], pool,
  });
  const winnerAmbiguous = engine.suggestFormationCabinet({
    posts: ["内閣総理大臣", "財務大臣"],
    winner: "金子恵美", preCabinet: [], pool,
  });
  check("組閣の勝者: ID付きなら同名の本人（参院・金子恵美）、氏名だけでは特定できず空欄",
    winnerSenate[0].member === "金子恵美" &&
    winnerSenate[0].senateId === "senate-028" &&
    !winnerSenate[0].candidateId &&
    winnerAmbiguous[0].member === "");
  const cleared = engine.clearFormationCabinet(winnerSenate, kanekoSenate);
  check("空欄に戻す: 同名の別人のうち勝者本人（参院・金子恵美）をID付きで首相に残す",
    cleared[0].member === "金子恵美" &&
    cleared[0].senateId === "senate-028" &&
    cleared[0].basis === "pm" &&
    cleared[1].member === "" && !cleared[1].senateId);
  // 旧設定（IDなし）の解散前内閣行: 同名の別人が複数いれば引き継がず、
  // プール内で一意ならIDを補完して引き継ぐ
  const legacyAmbiguous = engine.suggestFormationCabinet({
    posts: ["内閣総理大臣", "財務大臣"],
    winner: pool[0],
    preCabinet: [{ post: "財務大臣", name: "金子恵美", group: "ldp" }],
    pool,
  });
  const legacyUnique = engine.suggestFormationCabinet({
    posts: ["内閣総理大臣", "財務大臣"],
    winner: pool[0],
    preCabinet: [{ post: "財務大臣", name: "金子恵美", group: "dpj" }],
    pool: [pool[0], kanekoSenate],
  });
  check("旧設定の曖昧氏名は別人へ帰属させず、一意な氏名はID補完して引き継ぐ",
    legacyAmbiguous.find((r) => r.post === "財務大臣").member === "" &&
    legacyAmbiguous.find((r) => r.post === "財務大臣").basis === "" &&
    legacyUnique.find((r) => r.post === "財務大臣").member === "金子恵美" &&
    legacyUnique.find((r) => r.post === "財務大臣").senateId ===
      "senate-028" &&
    legacyUnique.find((r) => r.post === "財務大臣").basis ===
      "reappointed");
  // 設定往復（JSON化→正規化）で組閣行のIDが保持される
  const formationRows = engine.suggestFormationCabinet({
    posts: ["内閣総理大臣", "財務大臣", "総務大臣"],
    winner: pool[0],
    preCabinet: [
      { post: "財務大臣", name: "金子恵美", senateId: "senate-028" },
      { post: "総務大臣", name: "金子恵美", candidateId: "niigata-4-1" },
    ],
    pool,
  });
  const roundTrip = engine.normalizeFormationCabinet(
    JSON.parse(JSON.stringify(formationRows)));
  check("設定往復: 組閣行は氏名＋ID併記で金子恵美2人のIDが保持される",
    roundTrip.find((r) => r.post === "財務大臣").senateId ===
      "senate-028" &&
    !roundTrip.find((r) => r.post === "財務大臣").candidateId &&
    roundTrip.find((r) => r.post === "総務大臣").candidateId ===
      "niigata-4-1" &&
    !roundTrip.find((r) => r.post === "総務大臣").senateId &&
    roundTrip.every((r) => "basis" in r && "basisLabel" in r),
    JSON.stringify(roundTrip));
  // 組閣行の正規化: memberCandidateId 表記も受け、空席行ではIDを落とす
  const normalizedIds = engine.normalizeFormationCabinet([
    { post: "財務大臣", member: "金子恵美",
      memberCandidateId: "niigata-4-1", basis: "manual",
      basisLabel: "手動" },
    { post: "総務大臣", member: "金子恵美" },
    { post: "法務大臣", member: "", candidateId: "niigata-4-1" },
  ]);
  check("組閣行: ID併記を保持し、空席行ではIDを落とし、旧形式も読める",
    normalizedIds[0].candidateId === "niigata-4-1" &&
    normalizedIds[0].basis === "manual" &&
    normalizedIds[1].member === "金子恵美" &&
    !("candidateId" in normalizedIds[1]) &&
    !("candidateId" in normalizedIds[2]) &&
    engine.cabinetSummary([
      { post: "財務大臣", member: "金子恵美",
        memberCandidateId: "niigata-4-1" },
      { post: "総務大臣", member: "金子恵美",
        memberSenateId: "senate-028" },
    ], {}).people === 2);
}

// ---- app.js / index.html の配線（静的確認） ----
check("首班指名・組閣・参院集計が filterSenateMembers で参院側を除く",
  (app.match(/engine\.filterSenateMembers\(/g) || []).length >= 3 &&
  app.includes("function senateTally()") &&
  app.includes("function nomineeMembers(result)"));
check("ピッカー選択は人物キーで特定する（同名行の取り違え防止）",
  app.includes('data-picker-select="\' + esc(engine.personKey(m))') &&
  app.includes("engine.personKey(m) === b.dataset.pickerSelect"));
check("画面: 氏名保存＋ID併記（version 13）で旧設定を一意照合で補完する",
  app.includes("version: 13") &&
  app.includes("pmVotes: state.pmVotes, pmVoteIds: state.pmVoteIds") &&
  app.includes("pmRunoffVotes: state.pmRunoffVotes, pmRunoffVoteIds: state.pmRunoffVoteIds") &&
  app.includes("state.pmVoteIds = c.pmVoteIds || {};") &&
  app.includes("state.pmRunoffVoteIds = c.pmRunoffVoteIds || {};") &&
  app.includes("out.candidateId = row.candidateId;") &&
  app.includes("out.senateId = row.senateId;") &&
  app.includes("backfillCabinetLineupIds();") &&
  app.includes("resolveUniquePoolByName(memberPool, row.name)"));
check("画面: 首班指名は人物キーで集計し、特定できない旧設定はデフォルトへ戻す",
  app.includes("function defaultPmVoteEntries(nominees)") &&
  app.includes("function setPmVote(votes, voteIds, gid, entry)") &&
  app.includes("state.pmVotes[g.id], state.pmVoteIds[g.id], nominees") &&
  app.includes("if (!entry) entry = defaults[g.id] || null;") &&
  app.includes("voteKeys(state.pmVotes, state.pmVoteIds)") &&
  app.includes("voteKeys(state.pmRunoffVotes, state.pmRunoffVoteIds)") &&
  app.includes("pm.winnerEntry = pm.winner") &&
  app.includes("engine.dedupePersonPool(list)"));
check("画面: 組閣は勝者本人をID基準で引き継ぎ、曖昧な旧設定行は空欄へ戻す",
  app.includes("function resolveFormationRowEntry(row, pool, universe)") &&
  app.includes("resolveFormationRowEntry(row, pool, ctx.nominees)") &&
  app.includes('assignFormationRowEntry(row, winnerEntry, "pm"') &&
  app.includes('assignFormationRowEntry(row, null, "", "")') &&
  app.includes("winner: winnerEntry,") &&
  app.includes("state.formationCabinet, winnerEntry)") &&
  app.includes("engine.dedupePersonPool(pool)"));
check("画面: 同名の別人には衆/参・政党・選挙区を添えて表示し、兼任バッジは人物キー基準",
  app.includes("function personDisplayLabel(entry, pool)") &&
  app.includes("personDisplayLabel(entry, nominees)") &&
  app.includes("personDisplayLabel(info, ctx.nominees)") &&
  app.includes("function otherPostsByPerson(rows, excludeIndex, pool)") &&
  app.includes("assignments[engine.personKey(m)]"));
check("説明文に参院側を数えない旨と母数・過半数がある",
  html.includes("参院から衆院へ") && html.includes("参院232票") &&
  html.includes("過半数117票") &&
  app.includes("参院から衆院へ立候補した議員は参院側に数えません"));
check("内閣編成（解散前）・議員データは現行どおり全員表示",
  html.includes("閣僚は衆院479人・参院242人（＋森本敏）から自由に選べます") &&
  html.includes("参議院（242人）"));

console.log(ok ? "\n重複人物検証: 全項目OK" : "\n重複人物検証: NGあり");
process.exit(ok ? 0 : 1);
