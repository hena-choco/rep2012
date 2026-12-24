// 組閣デフォルト配置（解散前内閣の引き継ぎ＋専門タグ自動提案）の検証
// 実行: node tests/formation-suggestion.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");

let ok = true;
function check(label, cond, extra = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"}${extra ? " " + extra : ""}`);
  if (!cond) ok = false;
}
const byPost = (rows) => Object.fromEntries(rows.map((r) => [r.post, r]));

// ---- 合成シナリオ: 再任・兼任引き継ぎ・落選除外・専門タグ提案 ----
{
  const pool = [
    { name: "勝者", tags: ["minister"], wins: 5 },
    { name: "外相再任", tags: ["minister", "specForeign"], wins: 6 },
    { name: "兼任再任", tags: ["minister", "specInternal", "specCabinet"], wins: 4 },
    { name: "財務適任", tags: ["minister", "specFinance"], wins: 3 },
    { name: "財務次点", tags: ["viceMinister", "specFinance"], wins: 9 },
    { name: "元首相", tags: ["pm", "minister"], wins: 10 },
    { name: "防衛適任", tags: ["minister", "specDefense"], wins: 2 },
  ];
  const preCabinet = [
    { post: "内閣総理大臣", name: "旧首相" }, // プール外（母体外・落選相当）
    { post: "外務大臣", name: "外相再任" },
    { post: "総務大臣", name: "兼任再任" },
    { post: "内閣官房長官", name: "兼任再任" }, // 兼任の引き継ぎ
    { post: "財務大臣", name: "落選閣僚" }, // プールにいないため置かれない
    { post: "内閣府特命担当大臣（金融）", name: "財務適任" }, // 基本15外
  ];
  const rows = engine.suggestFormationCabinet({
    winner: "勝者", preCabinet, pool,
  });
  const m = byPost(rows);
  check("初期ポストは基本15のみ", rows.length === 15 &&
    rows.every((r) => engine.FORMATION_DEFAULT_POSTS.includes(r.post)));
  check("首相は首班指名の勝者", m["内閣総理大臣"].member === "勝者" &&
    m["内閣総理大臣"].basis === "pm");
  check("当選・母体内の解散前閣僚は同じポストへ再任",
    m["外務大臣"].member === "外相再任" &&
    m["外務大臣"].basis === "reappointed" &&
    m["外務大臣"].basisLabel.includes("再任"));
  check("兼任も引き継ぐ（総務大臣＋内閣官房長官）",
    m["総務大臣"].member === "兼任再任" &&
    m["内閣官房長官"].member === "兼任再任" &&
    m["総務大臣"].basis === "reappointed" &&
    m["内閣官房長官"].basis === "reappointed");
  check("落選・母体外の閣僚は置かれない",
    rows.every((r) => r.member !== "落選閣僚" && r.member !== "旧首相"));
  check("空きポストには専門タグ一致の閣僚経験者を提案",
    m["財務大臣"].member === "財務適任" &&
    m["財務大臣"].basis === "suggested" &&
    m["財務大臣"].basisLabel.includes("専門：財務・金融") &&
    m["財務大臣"].basisLabel.includes("閣僚経験"),
    `(${m["財務大臣"].member} / ${m["財務大臣"].basisLabel})`);
  check("防衛大臣にも専門タグ一致を提案",
    m["防衛大臣"].member === "防衛適任" &&
    m["防衛大臣"].basisLabel.includes("専門：防衛"));
  check("副総理には首相経験者を優先",
    m["副総理"].member === "元首相" &&
    m["副総理"].basisLabel.includes("首相経験"));
  const suggestedNames = rows.filter((r) => r.basis === "suggested")
    .map((r) => r.member);
  check("自動提案で同一人物を重複配置しない",
    new Set(suggestedNames).size === suggestedNames.length &&
    !suggestedNames.includes("勝者") &&
    !suggestedNames.includes("兼任再任"));
  check("根拠のある候補がいないポストは空欄のまま",
    rows.some((r) => !r.member && r.basis === ""));

  // 追加ポストには自動提案を適用しない
  const withExtra = engine.suggestFormationCabinet({
    winner: "勝者", preCabinet, pool,
    posts: engine.FORMATION_DEFAULT_POSTS.concat(["国家公安委員会委員長"]),
  });
  check("追加ポストには自動提案を適用しない",
    byPost(withExtra)["国家公安委員会委員長"].member === "");

  // 空欄に戻す（首相以外）
  const cleared = engine.clearFormationCabinet(rows);
  check("空欄に戻すと首相以外が空欄になる",
    byPost(cleared)["内閣総理大臣"].member === "勝者" &&
    cleared.filter((r) => r.post !== "内閣総理大臣")
      .every((r) => !r.member && !r.basis && !r.basisLabel));
}

// ---- 史実シナリオ: 野田内閣→自公母体では再任0・提案14 ----
{
  const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(dataJs, sandbox);
  const data = sandbox.window.SIM_DATA;
  const result = engine.simulate(data, {});
  const total = Object.values(result.tally).reduce((a, t) => a + t.total, 0);
  check("無変更で史実議席（自民294・民主57・総480）",
    result.tally.ldp.total === 294 && result.tally.dpj.total === 57 &&
    total === 480, `(総${total})`);

  // 組閣母体（自民＋公明）のプール: 当選衆院議員＋参院議員
  // （衆院に立候補している転じた議員の参院側レコードは除く）
  const pool = [], seen = new Set();
  const addHouse = (id, name, party) => {
    if (seen.has(id)) return;
    seen.add(id);
    const g = engine.PARTY_TO_GROUP[party] || "shoha";
    if (g !== "ldp" && g !== "komei") return;
    const p = data.profiles[id];
    pool.push({ name, group: g, house: "衆", candidateId: id,
      tags: engine.traitTags(p),
      wins: p && typeof p.houseWins === "number" ? p.houseWins : null });
  };
  result.districtResults.forEach((dr) => {
    if (dr.winner) addHouse(dr.winner.id, dr.winner.name, dr.winner.party);
  });
  Object.keys(result.prWinners).forEach((id) => {
    const w = result.prWinners[id];
    addHouse(id, w.entry.name, w.party);
  });
  const senGroup = { "自由民主党": "ldp", "公明党": "komei" };
  engine.filterSenateMembers(data.senateMembers, {}, {}).forEach((mem) => {
    const g = senGroup[mem.party];
    if (!g) return;
    const p = data.senateProfiles[mem.id];
    pool.push({ name: mem.name, group: g, house: "参", senateId: mem.id,
      tags: engine.traitTags(p),
      wins: p && typeof p.senateWins === "number" ? p.senateWins : null });
  });
  check("史実シナリオ: 組閣プールは衆325＋参99＝424人で同一人物の2行がない",
    pool.length === 424 &&
    new Set(pool.map((m) => engine.personKey(m))).size === 424,
    `(${pool.length}人)`);

  const rows = engine.suggestFormationCabinet({
    winner: "安倍晋三", preCabinet: engine.HISTORICAL_CABINET, pool,
  });
  const counts = rows.reduce((a, r) => {
    a[r.basis || "empty"] = (a[r.basis || "empty"] || 0) + 1; return a;
  }, {});
  const m = byPost(rows);
  console.log("史実シナリオ初期配置: " +
    rows.map((r) => `${r.post}=${r.member || "空欄"}(${r.basisLabel})`).join(" / "));
  check("史実シナリオ: 首相は安倍晋三", m["内閣総理大臣"].member === "安倍晋三");
  check("史実シナリオ: 野田内閣（民主・国民新）から自公母体への再任は0",
    (counts.reappointed || 0) === 0, `(再任${counts.reappointed || 0})`);
  check("史実シナリオ: 空き14ポストすべてに自動提案・空欄0",
    counts.suggested === 14 && !counts.empty,
    `(提案${counts.suggested}・空欄${counts.empty || 0})`);
  const ministryPosts = engine.FORMATION_DEFAULT_POSTS.filter(
    (post) => engine.FORMATION_POST_SPECIALTY[post]);
  check("史実シナリオ: 専門ポストは全て専門タグ一致＋閣僚経験で提案",
    ministryPosts.every((post) =>
      m[post].basisLabel.includes("専門：") &&
      m[post].basisLabel.includes("閣僚経験")));
  const names = rows.map((r) => r.member).filter(Boolean);
  check("史実シナリオ: 同一人物の重複配置なし",
    new Set(names).size === names.length);
  check("史実シナリオ: 提案者は全員プール内（当選衆院＋参院・自公）",
    names.every((n) => pool.some((p) => p.name === n)));
}

console.log(ok ? "\n組閣自動提案検証: 全項目OK" : "\n組閣自動提案検証: NGあり");
process.exit(ok ? 0 : 1);
