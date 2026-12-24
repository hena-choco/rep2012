// 票の配分（思想座標によるイデオロギー別自動配分・手動配分）と固定票・浮動票分離の検証
// 実行: node tests/transfer-fixed.test.mjs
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
function check(label, cond, extra = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"}${extra ? " " + extra : ""}`);
  if (!cond) ok = false;
}
function near(a, b, eps = 1e-9) { return Math.abs(a - b) <= eps; }
function total(r) {
  return Object.values(r.tally).reduce((a, t) => a + t.total, 0);
}

// ---- 1. 初期値（仕様どおり） ----
check("固定票割合の初期値（自民50・民主40・維新25・公明75・みんな25・未来20・共産70・社民60・大地65・国民新55）",
  JSON.stringify(engine.FIXED_VOTE_DEFAULTS) === JSON.stringify({
    ldp: 50, dpj: 40, ishin: 25, komei: 75, your: 25, mirai: 20,
    jcp: 70, sdp: 60, daichi: 65, pnp: 55, shoha: 50, ind: 70
  }));
check("諸派の党派別固定票割合の初期値（幸福60・新党改革50・新党日本35・その他50）",
  JSON.stringify(engine.SHOHA_FIXED_VOTE_DEFAULTS) === JSON.stringify({
    hrp: 60, kaikaku: 50, nippon: 35, other: 50
  }) &&
  JSON.stringify(engine.SHOHA_PARTIES.map((p) => p.id)) ===
    JSON.stringify(["hrp", "kaikaku", "nippon", "other"]));
check("無所属候補の区分別固定票割合の初期値（現70・前60・元55・新40）",
  JSON.stringify(engine.IND_FIXED_VOTE_DEFAULTS_BY_STATUS) ===
    JSON.stringify({ "現": 70, "前": 60, "元": 55, "新": 40 }) &&
  engine.indFixedVoteDefault("前") === 60 &&
  engine.indFixedVoteDefault("不明") === null);
check("思想座標4軸の軸ラベル（経済／安全保障／価値観／エネルギー）",
  JSON.stringify(engine.IDEOLOGY_AXES.map((a) => [a.name, a.negative, a.positive])) ===
  JSON.stringify([
    ["経済", "市場重視", "再分配"],
    ["安全保障", "護憲", "改憲"],
    ["価値観", "保守", "リベラル"],
    ["エネルギー", "原発推進", "脱原発"]
  ]));
check("思想座標の初期値（4軸・無所属・諸派は座標なし）",
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.ldp) === "[-1,5,-3,-3]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.dpj) === "[2,-1,1,0]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.ishin) === "[-2,4,-3,2]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.komei) === "[2,-1,1,2]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.your) === "[-4,2,0,1]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.mirai) === "[4,-4,3,5]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.jcp) === "[5,-5,4,4]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.sdp) === "[4,-5,5,5]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.daichi) === "[2,-1,0,0]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.pnp) === "[2,2,-3,-2]" &&
  !("shoha" in engine.IDEOLOGY_COORDS_DEFAULT) &&
  !("ind" in engine.IDEOLOGY_COORDS_DEFAULT) &&
  engine.ideologyCoords("ind") === null &&
  engine.ideologyCoords("shoha") === null);
// 旧設定の座標移行: 5要素（version 8〜10）は2番目の要素を除く。
// エネルギー軸追加前（version 7以前）の4要素は2番目の要素を除き、
// エネルギー軸に初期値を補う。現行形式も4要素のため判別は
// 設定バージョンで行う（バージョン不明の4要素は現行形式）。
check("旧設定（5要素）の座標は2番目の要素を除いて読み込む",
  JSON.stringify(engine.migrateIdeologyCoords(
    { dpj: [3, 2, -2, 2, 4] }, 10).dpj) === "[3,-2,2,4]" &&
  JSON.stringify(engine.ideologyCoords("dpj", { dpj: [3, 2, -2, 2, 4] })) ===
    "[3,-2,2,4]" &&
  JSON.stringify(engine.migrateIdeologyCoords(
    { ldp: [-1, 3, 5, -3, -3] }, 8).ldp) ===
    JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.ldp));
check("旧設定（version 7以前・エネルギー軸追加前）の座標は2番目を除きエネルギー初期値を補う",
  JSON.stringify(engine.migrateIdeologyCoords(
    { mirai: [4, 3, -4, 3] }, 7).mirai) === "[4,-4,3,5]" &&
  JSON.stringify(engine.migrateIdeologyCoords(
    { dpj: [2, 1, -1, 1] }, 6).dpj) === "[2,-1,1,0]" &&
  JSON.stringify(engine.migrateIdeologyCoords(
    { ldp: [0, 0, 0, 0] }, 7).ldp) === "[0,0,0,-3]");
check("現行形式（version 11・バージョン不明）の4要素座標はそのまま使う",
  JSON.stringify(engine.migrateIdeologyCoords(
    { dpj: [3, -2, 2, 4] }, 11).dpj) === "[3,-2,2,4]" &&
  JSON.stringify(engine.migrateIdeologyCoords(
    { dpj: [3, -2, 2, 4] }).dpj) === "[3,-2,2,4]" &&
  JSON.stringify(engine.ideologyCoords("mirai", { mirai: [1, 1, 1, 1] })) ===
    "[1,1,1,1]");

// ---- 2. 固定票・浮動票の係数 ----
// 支持率変化率1.0では固定票割合によらず係数1.0（史実再現を維持）
check("変化率1.0では全政党で実効係数1.0",
  engine.DISPLAY_GROUPS.every((g) => engine.voteFactor(g.id, 1.0) === 1.0));
check("共産（固定70%）は支持率2倍でも係数1.3",
  near(engine.voteFactor("jcp", 2.0), 1.3));
check("維新（固定25%）は支持率2倍で係数1.75",
  near(engine.voteFactor("ishin", 2.0), 1.75));
check("公明（固定75%）は支持率2倍で係数1.25・半分で0.875・0で0.75",
  near(engine.voteFactor("komei", 2.0), 1.25) &&
  near(engine.voteFactor("komei", 0.5), 0.875) &&
  near(engine.voteFactor("komei", 0), 0.75));
check("未来（固定20%）は支持率2倍で係数1.80・半分で0.60",
  near(engine.voteFactor("mirai", 2.0), 1.8) &&
  near(engine.voteFactor("mirai", 0.5), 0.6));
check("全政党で支持率2倍/半分の係数が式（固定+浮動×変化率）どおり",
  ["ldp", "dpj", "ishin", "komei", "your", "mirai", "jcp", "sdp",
   "daichi", "pnp"].every((g) => {
    const f = engine.FIXED_VOTE_DEFAULTS[g] / 100;
    return near(engine.voteFactor(g, 2.0), f + (1 - f) * 2) &&
      near(engine.voteFactor(g, 0.5), f + (1 - f) * 0.5);
  }));
check("固定票割合の上書き: 0%なら従来どおり変化率そのまま",
  near(engine.voteFactor("jcp", 2.0, { jcp: 0 }), 2.0));
check("固定票割合の上書き: 100%なら支持率が動いても係数1.0",
  near(engine.voteFactor("jcp", 2.0, { jcp: 100 }), 1.0));
// 諸派は党派別（幸福60%→2倍で1.4、新党日本35%→1.65、新党改革・その他50%→1.5）
check("諸派の党派別係数（hrp1.4・nippon1.65・kaikaku/other1.5）",
  near(engine.voteFactor("hrp", 2.0), 1.4) &&
  near(engine.voteFactor("nippon", 2.0), 1.65) &&
  near(engine.voteFactor("kaikaku", 2.0), 1.5) &&
  near(engine.voteFactor("other", 2.0), 1.5) &&
  near(engine.voteFactor("hrp", 0.5), 0.8));
check("諸派の党派別上書きが効く（hrpを0%にすると2倍）",
  near(engine.voteFactor("hrp", 2.0, { shoha: 50 }, { hrp: 0 }), 2.0) &&
  near(engine.voteFactor("hrp", 2.0, { shoha: 0 }), 1.4));
check("党派別初期値のない諸派コードは諸派グループ値（デフォルト50%）を使う",
  near(engine.voteFactor("unknown-party", 2.0), 1.5) &&
  near(engine.voteFactor("shoha", 2.0), 1.5));
// 無所属候補は候補者別（区分の初期値・上書き・グループ値フォールバック）
check("無所属候補の係数は区分の初期値どおり（前60%→2倍で1.4、新40%→1.6、元55%→1.45、現70%→1.3）",
  near(engine.candidateVoteFactor({ id: "a", party: "ind", status: "前" }, 2.0), 1.4) &&
  near(engine.candidateVoteFactor({ id: "b", party: "ind", status: "新" }, 2.0), 1.6) &&
  near(engine.candidateVoteFactor({ id: "c", party: "ind", status: "元" }, 2.0), 1.45) &&
  near(engine.candidateVoteFactor({ id: "d", party: "ind", status: "現" }, 2.0), 1.3) &&
  near(engine.candidateVoteFactor({ id: "b", party: "ind", status: "新" }, 0.5), 0.7));
check("無所属候補の候補者別上書きが効く（0%→2倍、100%→1.0）",
  near(engine.candidateVoteFactor({ id: "a", party: "ind", status: "前" },
    2.0, {}, {}, { a: 0 }), 2.0) &&
  near(engine.candidateVoteFactor({ id: "a", party: "ind", status: "前" },
    2.0, {}, {}, { a: 100 }), 1.0) &&
  engine.candidateFixedVoteShare({ id: "a", party: "ind", status: "前" },
    {}, {}, { a: 33 }) === 33);
check("区分不明の無所属はグループ値（初期値70%→2倍で1.3）を使う",
  near(engine.candidateVoteFactor({ id: "x", party: "ind", status: "" }, 2.0), 1.3) &&
  near(engine.voteFactor("ind", 2.0), 1.3));

// ---- 3. 無変更で史実再現（固定票・座標を変えても支持率無変更なら不変） ----
const base = engine.simulate(data, {});
check("無変更: 史実議席を完全再現（総480・自民294（小237・比57）・民主57・維新54・公明31・みんな18・未来9・共産8・社民2・大地1・国民新1・無所属5）",
  total(base) === 480 &&
  base.tally.ldp.smd === 237 && base.tally.ldp.pr === 57 &&
  base.tally.ldp.total === 294 && base.tally.dpj.total === 57 &&
  base.tally.ishin.total === 54 && base.tally.komei.total === 31 &&
  base.tally.your.total === 18 && base.tally.mirai.total === 9 &&
  base.tally.jcp.total === 8 && base.tally.sdp.total === 2 &&
  base.tally.daichi.total === 1 && base.tally.pnp.total === 1 &&
  base.tally.ind.total === 5);
{
  const allZero = {}, allFull = {};
  for (const g of engine.DISPLAY_GROUPS) { allZero[g.id] = 0; allFull[g.id] = 100; }
  const shohaZero = {}, shohaFull = {}, indZero = {}, indFull = {};
  for (const p of engine.SHOHA_PARTIES) { shohaZero[p.id] = 0; shohaFull[p.id] = 100; }
  for (const c of data.constituencies.flatMap((d) => d.candidates)) {
    if (c.party === "ind") { indZero[c.id] = 0; indFull[c.id] = 100; }
  }
  const r0 = engine.simulate(data, {
    fixedVoteShares: allZero, shohaFixedVoteShares: shohaZero,
    indFixedVoteShares: indZero
  });
  const r100 = engine.simulate(data, {
    fixedVoteShares: allFull, shohaFixedVoteShares: shohaFull,
    indFixedVoteShares: indFull
  });
  check("固定票0%でも100%でも、支持率無変更なら史実議席のまま",
    total(r0) === 480 && r0.tally.ldp.total === 294 && r0.tally.dpj.total === 57 &&
    total(r100) === 480 && r100.tally.ldp.total === 294 && r100.tally.dpj.total === 57);
  const rCoords = engine.simulate(data, {
    ideologyCoords: { ldp: [5, -5, 5, 5], jcp: [-5, 5, -5, -5] }
  });
  check("思想座標だけ変えても議席は変わらない（移転時のみ使用）",
    total(rCoords) === 480 && rCoords.tally.ldp.total === 294);
}

// ---- 4. 固定票の効き方（小選挙区・比例とも同じ割合） ----
{
  // 比例: 共産支持率2倍 → 得票率は基礎票×1.3（固定70%）
  const r = engine.simulate(data, { supportFactors: { jcp: 2.0 } });
  const bBase = base.blockResults.find((b) => b.block.id === "tokyo")
    .partyResults.jcp.votesShare;
  const bMoved = r.blockResults.find((b) => b.block.id === "tokyo")
    .partyResults.jcp.votesShare;
  check("比例: 共産支持率2倍で得票率×1.3",
    near(bMoved, bBase * 1.3, 1e-9), `(${bBase.toFixed(2)}→${bMoved.toFixed(2)})`);
  // 小選挙区: 同じ候補の予測得票率も×1.3
  const jcpCand = data.constituencies.flatMap((d) => d.candidates)
    .find((c) => c.party === "jcp");
  check("小選挙区: 共産候補の予測得票率も×1.3",
    near(r.candResult[jcpCand.id].share, base.candResult[jcpCand.id].share * 1.3, 1e-9));
  // 維新（固定25%）は支持率2倍で×1.75と、固定票の薄い政党ほど大きく動く
  const rIshin = engine.simulate(data, { supportFactors: { ishin: 2.0 } });
  const ishinCand = data.constituencies.flatMap((d) => d.candidates)
    .find((c) => c.party === "ishin");
  check("小選挙区: 維新候補は支持率2倍で予測得票率×1.75",
    near(rIshin.candResult[ishinCand.id].share,
      base.candResult[ishinCand.id].share * 1.75, 1e-9));
  // 固定票を0%に上書きすると従来どおり2倍になる
  const rNoFixed = engine.simulate(data, {
    supportFactors: { jcp: 2.0 }, fixedVoteShares: { jcp: 0 }
  });
  check("固定票0%に上書きすると共産支持率2倍で得票率×2.0",
    near(rNoFixed.blockResults.find((b) => b.block.id === "tokyo")
      .partyResults.jcp.votesShare, bBase * 2.0, 1e-9));
}

// ---- 4b. 諸派の党派別・無所属の候補者別固定票（シミュレーション） ----
{
  const allCands = data.constituencies.flatMap((d) => d.candidates);
  // 諸派: 支持率（諸派グループ）2倍で、幸福実現党候補は×1.4、
  // 新党日本候補は×1.65、その他の諸派候補は×1.5
  const rShoha = engine.simulate(data, { supportFactors: { shoha: 2.0 } });
  const hrpCand = allCands.find((c) => c.party === "hrp");
  const nipponCand = allCands.find((c) => c.party === "nippon");
  const otherCand = allCands.find((c) => c.party === "other");
  check("小選挙区: 諸派は党派別係数（幸福×1.4・新党日本×1.65・その他×1.5）",
    near(rShoha.candResult[hrpCand.id].share,
      base.candResult[hrpCand.id].share * 1.4, 1e-9) &&
    near(rShoha.candResult[nipponCand.id].share,
      base.candResult[nipponCand.id].share * 1.65, 1e-9) &&
    near(rShoha.candResult[otherCand.id].share,
      base.candResult[otherCand.id].share * 1.5, 1e-9));
  // 比例: 幸福実現党（東京）×1.4、新党改革（東京）×1.5
  const tokyoBase = base.blockResults.find((b) => b.block.id === "tokyo");
  const tokyoMoved = rShoha.blockResults.find((b) => b.block.id === "tokyo");
  check("比例: 諸派は党派別係数（幸福×1.4・新党改革×1.5）",
    near(tokyoMoved.partyResults.hrp.votesShare,
      tokyoBase.partyResults.hrp.votesShare * 1.4, 1e-9) &&
    near(tokyoMoved.partyResults.kaikaku.votesShare,
      tokyoBase.partyResults.kaikaku.votesShare * 1.5, 1e-9));
  // 党派別上書き: 幸福を0%にすると小選挙区・比例とも×2.0
  const rShohaOverride = engine.simulate(data, {
    supportFactors: { shoha: 2.0 }, shohaFixedVoteShares: { hrp: 0 }
  });
  check("諸派の党派別上書きが小選挙区・比例に効く",
    near(rShohaOverride.candResult[hrpCand.id].share,
      base.candResult[hrpCand.id].share * 2.0, 1e-9) &&
    near(rShohaOverride.blockResults.find((b) => b.block.id === "tokyo")
      .partyResults.hrp.votesShare,
      tokyoBase.partyResults.hrp.votesShare * 2.0, 1e-9));

  // 無所属: 支持率2倍で、前職候補×1.4・新人候補×1.6・元職候補×1.45
  const rInd = engine.simulate(data, { supportFactors: { ind: 2.0 } });
  const indMae = allCands.find((c) => c.party === "ind" && c.status === "前");
  const indShin = allCands.find((c) => c.party === "ind" && c.status === "新");
  const indMoto = allCands.find((c) => c.party === "ind" && c.status === "元");
  check("小選挙区: 無所属は区分別係数（前×1.4・新×1.6・元×1.45）",
    near(rInd.candResult[indMae.id].share,
      base.candResult[indMae.id].share * 1.4, 1e-9) &&
    near(rInd.candResult[indShin.id].share,
      base.candResult[indShin.id].share * 1.6, 1e-9) &&
    near(rInd.candResult[indMoto.id].share,
      base.candResult[indMoto.id].share * 1.45, 1e-9),
    `(${indMae.name}/${indShin.name}/${indMoto.name})`);
  // 候補者別上書き: その候補だけ×2.0（0%）／×1.0（100%）になり、
  // 他の無所属候補は区分の初期値のまま
  const rIndOverride = engine.simulate(data, {
    supportFactors: { ind: 2.0 },
    indFixedVoteShares: { [indMae.id]: 0, [indShin.id]: 100 }
  });
  check("無所属の候補者別上書きはその候補だけに効く",
    near(rIndOverride.candResult[indMae.id].share,
      base.candResult[indMae.id].share * 2.0, 1e-9) &&
    near(rIndOverride.candResult[indShin.id].share,
      base.candResult[indShin.id].share * 1.0, 1e-9) &&
    near(rIndOverride.candResult[indMoto.id].share,
      base.candResult[indMoto.id].share * 1.45, 1e-9));
  // 無所属グループ値を変えても、小選挙区の無所属候補（区分の初期値）は
  // 変わらない（グループ値は比例の無所属等に使う）
  const rIndGroup = engine.simulate(data, {
    supportFactors: { ind: 2.0 }, fixedVoteShares: { ind: 0 }
  });
  check("無所属グループ値は小選挙区候補の区分別初期値を上書きしない",
    near(rIndGroup.candResult[indMae.id].share,
      base.candResult[indMae.id].share * 1.4, 1e-9));
  // 政党変更で無所属になった候補にも区分の初期値が適用される
  const ldpMae = allCands.find((c) => c.party === "ldp" && c.status === "前");
  const rToInd = engine.simulate(data, {
    supportFactors: { ind: 2.0 },
    partyOverrides: { [ldpMae.id]: "ind" }
  });
  const rToIndBase = engine.simulate(data, {
    partyOverrides: { [ldpMae.id]: "ind" }
  });
  check("政党変更で無所属になった前職候補は×1.4（前職60%）",
    near(rToInd.candResult[ldpMae.id].share,
      rToIndBase.candResult[ldpMae.id].share * 1.4, 1e-9));
}

// ---- 5. 配分の重みの自動計算（従来の移転率式・代表例） ----
{
  const ldpJcp = engine.autoTransferRate({ fromParty: "ldp", toParty: "jcp" });
  // 4軸RMS: 差(6,10,7,7) → 距離√(234/4)=7.65 → 5+70exp(-(7.65/5)²)=11.7%
  check("自民→共産の移転率は約11.7%（4軸RMS）",
    Math.abs(ldpJcp.rate - 11.7) < 0.1 && ldpJcp.kind === "distance" &&
    near(ldpJcp.distance, Math.sqrt(234 / 4), 1e-9),
    `(${ldpJcp.rate.toFixed(1)}%, 距離${ldpJcp.distance.toFixed(2)})`);
  check("同政党内は90%",
    engine.autoTransferRate({ fromParty: "dpj", toParty: "dpj" }).rate === 90);
  check("無所属が関わる場合は一律30%（無所属→自民／自民→無所属／無所属同士）",
    engine.autoTransferRate({ fromParty: "ind", toParty: "ldp" }).rate === 30 &&
    engine.autoTransferRate({ fromParty: "ldp", toParty: "ind" }).rate === 30 &&
    engine.autoTransferRate({ fromParty: "ind", toParty: "ind" }).rate === 30);
  check("諸派が関わる場合は一律30%（幸福実現党→共産）",
    engine.autoTransferRate({ fromParty: "hrp", toParty: "jcp" }).rate === 30);
  const ldpKomei = engine.autoTransferRate({ fromParty: "ldp", toParty: "komei" });
  // 4軸RMS: 差(3,6,4,5) → 距離√(86/4)=4.64 → 基礎34.6%+15=49.6%
  check("自民→公明は連立・推薦関係で+15（約49.6%）",
    ldpKomei.allied && ldpKomei.kind === "allied" &&
    Math.abs(ldpKomei.rate - 49.6) < 0.05 &&
    near(ldpKomei.distance, Math.sqrt(86 / 4), 1e-9),
    `(${ldpKomei.rate.toFixed(1)}%)`);
  check("民主→国民新／維新→みんな／未来→大地も連立・推薦関係",
    engine.autoTransferRate({ fromParty: "dpj", toParty: "pnp" }).allied &&
    engine.autoTransferRate({ fromParty: "ishin", toParty: "your" }).allied &&
    engine.autoTransferRate({ fromParty: "mirai", toParty: "daichi" }).allied);
  const miraiDpj = engine.autoTransferRate({ fromParty: "mirai", toParty: "dpj" });
  const dpjMirai = engine.autoTransferRate({ fromParty: "dpj", toParty: "mirai" });
  // 4軸RMS: 差(2,3,2,5) → 距離√(42/4)=3.24 → 51.0%。
  check("民主→未来／未来→民主は約51.0%（4軸RMS）",
    !miraiDpj.allied && Math.abs(miraiDpj.rate - 51.0) < 0.05 &&
    near(dpjMirai.rate, miraiDpj.rate, 1e-9) &&
    near(miraiDpj.distance, Math.sqrt(42 / 4), 1e-9),
    `(${miraiDpj.rate.toFixed(1)}%)`);
  const ishinLdp = engine.autoTransferRate({ fromParty: "ishin", toParty: "ldp" });
  // 4軸RMS: 差(1,1,0,5) → 距離√(27/4)=2.60 → 58.4%。
  check("維新→自民は約58.4%（4軸RMS）",
    !ishinLdp.allied && Math.abs(ishinLdp.rate - 58.4) < 0.05 &&
    near(ishinLdp.distance, Math.sqrt(27 / 4), 1e-9),
    `(${ishinLdp.rate.toFixed(1)}%)`);
  // 座標が同一で連立・推薦関係なら 75+15=90 → 上限85
  const capped = engine.autoTransferRate({
    fromParty: "dpj", toParty: "pnp",
    coords: { dpj: [0, 0, 0, 0], pnp: [0, 0, 0, 0] }
  });
  check("連立・推薦ボーナスの上限は85%", capped.rate === 85);
  // 座標を上書きすれば移転率も変わる（自民の座標を共産に合わせると75%）
  const moved = engine.autoTransferRate({
    fromParty: "ldp", toParty: "jcp",
    coords: { ldp: engine.IDEOLOGY_COORDS_DEFAULT.jcp }
  });
  check("思想座標の上書きで移転率が変わる（距離0で75%）", near(moved.rate, 75));
  // プロフィールの推薦・支持欄に相手政党があれば推薦関係として+15
  const rec = engine.autoTransferRate({
    fromParty: "mirai", toParty: "sdp",
    fromProfile: { recommendation: "社民" }
  });
  const noRec = engine.autoTransferRate({ fromParty: "mirai", toParty: "sdp" });
  check("推薦・支持欄による推薦関係でも+15",
    rec.allied && near(rec.rate, Math.min(85, noRec.rate + 15), 1e-9));
}

// ---- 6. 自動配分（上限80%・近さ・棄権分） ----
{
  check("自動配分の上限は80%",
    engine.AUTO_VOTE_ALLOCATION_CAP === 80);
  // 重み合計が80%超なら比例縮小して合計80%（棄権20%）
  const many = engine.autoVoteAllocation({
    fromParty: "mirai",
    recipients: [
      { id: "a", party: "jcp" }, { id: "b", party: "sdp" },
      { id: "c", party: "dpj" }, { id: "d", party: "ldp" }
    ]
  });
  check("自動配分: 重み合計80%超は比例縮小して合計80%・棄権20%",
    many.normalized && many.totalWeight > 80 &&
    near(many.totalShare, 80, 1e-9) && near(many.abstentionShare, 20, 1e-9) &&
    many.allocations.every((x) =>
      near(x.share, x.weight * 80 / many.totalWeight, 1e-9)),
    `(重み合計${many.totalWeight.toFixed(1)}%)`);
  check("自動配分: 比例縮小しても配分比率は重みの比率のまま",
    many.allocations.every((x) =>
      near(x.share / many.totalShare, x.weight / many.totalWeight, 1e-12)) &&
    near(many.allocations[0].share / many.allocations[3].share,
      many.allocations[0].weight / many.allocations[3].weight, 1e-12));
  // 重み合計が80%以下ならそのまま配分し、残りは棄権・白票
  const few = engine.autoVoteAllocation({
    fromParty: "ldp",
    recipients: [{ id: "a", party: "jcp" }, { id: "b", party: "sdp" }]
  });
  check("自動配分: 重み合計80%以下はそのまま・残りは棄権",
    !few.normalized && few.totalWeight <= 80 &&
    near(few.totalShare, few.totalWeight, 1e-9) &&
    near(few.abstentionShare, 100 - few.totalWeight, 1e-9) &&
    few.allocations.every((x) => near(x.share, x.weight, 1e-9)),
    `(合計${few.totalShare.toFixed(1)}%・棄権${few.abstentionShare.toFixed(1)}%)`);
  // 重み合計60%（無所属への一律30%×2人）なら配分合計60%・棄権40%
  const sixty = engine.autoVoteAllocation({
    fromParty: "dpj",
    recipients: [{ id: "a", party: "ind" }, { id: "b", party: "ind" }]
  });
  check("自動配分: 重み合計60%なら配分は重みどおり合計60%・棄権40%",
    !sixty.normalized && near(sixty.totalWeight, 60, 1e-9) &&
    near(sixty.totalShare, 60, 1e-9) &&
    near(sixty.abstentionShare, 40, 1e-9) &&
    sixty.allocations.every((x) => near(x.share, 30, 1e-9)));
  // 同政党内90%の重み1人だけでも上限80%に縮小される
  const sameParty = engine.autoVoteAllocation({
    fromParty: "dpj",
    recipients: [{ id: "a", party: "dpj" }]
  });
  check("自動配分: 同政党内90%の重みでも合計80%・棄権20%",
    sameParty.normalized && near(sameParty.allocations[0].weight, 90, 1e-9) &&
    near(sameParty.totalShare, 80, 1e-9) &&
    near(sameParty.abstentionShare, 20, 1e-9));
  check("自動配分: 合計は常に80%以下・棄権は常に20%以上",
    [many, few, sixty, sameParty].every((r) =>
      r.totalShare <= 80 + 1e-9 && r.abstentionShare >= 20 - 1e-9));
  // 近い政党ほど配分が多い（未来→共産・社民 > 民主 > 自民）
  const shareOf = (r, id) => r.allocations.find((x) => x.toId === id).share;
  check("自動配分: 近い政党ほど配分が多い（未来→共産・社民>民主>自民）",
    shareOf(many, "a") > shareOf(many, "c") &&
    shareOf(many, "b") > shareOf(many, "c") &&
    shareOf(many, "c") > shareOf(many, "d"),
    `(共産${shareOf(many, "a").toFixed(1)}%・民主${shareOf(many, "c").toFixed(1)}%` +
    `・自民${shareOf(many, "d").toFixed(1)}%)`);
  // 残存候補がいなければ全て棄権
  const none = engine.autoVoteAllocation({ fromParty: "dpj", recipients: [] });
  check("自動配分: 残存候補なしは全て棄権",
    none.totalShare === 0 && none.abstentionShare === 100);
}

// ---- 7. 撤退時の自動配分（シミュレーション） ----
{
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const remaining = district.candidates.filter((c) => c.id !== from.id);
  const auto = engine.simulate(data, { withdrawn: { [from.id]: true } });
  const summary = auto.allocationResults[from.id];
  check("撤退: 設定なしでも残存候補全員へ自動配分される（合計80%以下・棄権20%以上）",
    summary && !summary.manual &&
    summary.allocations.length === remaining.length &&
    summary.totalShare <= 80 + 1e-9 &&
    summary.abstentionShare >= 20 - 1e-9 &&
    near(summary.totalShare + summary.abstentionShare, 100, 1e-9),
    `(合計${summary.totalShare.toFixed(1)}%・棄権${summary.abstentionShare.toFixed(1)}%)`);
  check("撤退: 各残存候補に予測得票×配分%が上乗せされる",
    summary.allocations.every((a) => near(
      auto.candResult[a.toId].share,
      base.candResult[a.toId].share +
        auto.withdrawnShares[from.id] * a.share / 100, 1e-9)));
  check("撤退候補の予測得票率が取得できる",
    near(auto.withdrawnShares[from.id], base.candResult[from.id].share, 1e-9));
  const dr = auto.districtResults
    .find((x) => x.district.districtId === district.districtId);
  check("配分の記録（配分元・先・配分%・上乗せ量・棄権分）が残る",
    dr.allocations.length === 1 && dr.transfers.length > 0 &&
    dr.transfers.every((t) => t.fromId === from.id &&
      near(t.amount, t.fromShare * t.share / 100, 1e-9)));
  // 出馬中の候補には配分は起きない
  check("出馬中は配分が起きず史実議席のまま",
    total(base) === 480 &&
    Object.keys(base.allocationResults).length === 0);
  // 代表例: 未来候補が撤退した選挙区の配分内訳
  const miraiDistrict = data.constituencies.find((d) =>
    d.candidates.some((c) => c.party === "mirai") && d.candidates.length >= 6);
  const mirai = miraiDistrict.candidates.find((c) => c.party === "mirai");
  const miraiResult = engine.simulate(data, { withdrawn: { [mirai.id]: true } });
  const ma = miraiResult.allocationResults[mirai.id];
  const byParty = {};
  for (const a of ma.allocations) byParty[a.toParty] = a.share;
  check("代表例: 未来候補撤退時は共産・社民への配分が民主・自民より多い（合計80%・棄権20%）",
    byParty.jcp > byParty.dpj && byParty.sdp > byParty.dpj &&
    byParty.dpj > byParty.ldp && near(ma.totalShare, 80, 1e-9) &&
    near(ma.abstentionShare, 20, 1e-9),
    `(${miraiDistrict.districtName} ${mirai.name}: ` +
    ma.allocations.map((a) => {
      const c = miraiDistrict.candidates.find((x) => x.id === a.toId);
      return `${c.name}(${a.toParty})${a.share.toFixed(1)}%`;
    }).join("・") + `／棄権${ma.abstentionShare.toFixed(1)}%)`);
  // 代表例（固定）: 宮城第1区で横田匡人（日本未来の党）が撤退
  const miyagi = data.constituencies.find((d) => d.districtName === "宮城第1区");
  const yokota = miyagi.candidates.find((c) => c.name === "横田匡人");
  const yokotaResult = engine.simulate(data, {
    withdrawn: { [yokota.id]: true }
  });
  const ya = yokotaResult.allocationResults[yokota.id];
  const yByParty = {};
  for (const a of ya.allocations) yByParty[a.toParty] = a.share;
  check("代表例: 宮城第1区・横田匡人撤退時の配分内訳（上限80%）",
    yokota.party === "mirai" && !ya.manual && ya.normalized &&
    near(yByParty.jcp, 24.7, 0.05) && near(yByParty.sdp, 24.5, 0.05) &&
    near(yByParty.dpj, 17.4, 0.05) && near(yByParty.your, 8.6, 0.05) &&
    near(yByParty.ldp, 4.8, 0.05) &&
    near(ya.totalShare, 80, 1e-9) && near(ya.abstentionShare, 20, 1e-9),
    `(共産${yByParty.jcp.toFixed(1)}%・社民${yByParty.sdp.toFixed(1)}%・` +
    `民主${yByParty.dpj.toFixed(1)}%・みんな${yByParty.your.toFixed(1)}%・` +
    `自民${yByParty.ldp.toFixed(1)}%／棄権${ya.abstentionShare.toFixed(1)}%)`);
}

// ---- 8. 手動配分（一本化・合計制限・座標変更で不変） ----
{
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const third = district.candidates.find((c) => c.party === "jcp");
  const baseToShare = base.candResult[to.id].share;
  // 他候補を0にして一本化（配分先にない候補は0%）
  const unified = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [to.id]: 50 } }
  });
  check("手動配分: 他候補を0にして一本化できる",
    near(unified.candResult[to.id].share,
      baseToShare + unified.withdrawnShares[from.id] * 0.5, 1e-9) &&
    near(unified.candResult[third.id].share,
      base.candResult[third.id].share, 1e-9) &&
    unified.allocationResults[from.id].manual &&
    near(unified.allocationResults[from.id].abstentionShare, 50, 1e-9));
  // 手動配分には自動配分の上限80%は適用されず、合計100%まで配分できる
  const manualFull = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [to.id]: 100 } }
  });
  check("手動配分: 合計100%まで配分でき、一本化100%も可能（棄権0%）",
    manualFull.allocationResults[from.id].manual &&
    near(manualFull.allocationResults[from.id].totalShare, 100, 1e-9) &&
    near(manualFull.allocationResults[from.id].abstentionShare, 0, 1e-9) &&
    near(manualFull.candResult[to.id].share,
      baseToShare + manualFull.withdrawnShares[from.id], 1e-9) &&
    near(manualFull.candResult[third.id].share,
      base.candResult[third.id].share, 1e-9));
  const manualSplitFull = engine.resolveVoteAllocation({
    fromParty: "dpj",
    recipients: [{ id: to.id, party: "ldp" }, { id: third.id, party: "jcp" }],
    manualShares: { [to.id]: 60, [third.id]: 40 }
  });
  check("手動配分: 複数配分先でも合計100%まで配分できる",
    manualSplitFull.manual && !manualSplitFull.normalized &&
    near(manualSplitFull.totalShare, 100, 1e-9) &&
    near(manualSplitFull.abstentionShare, 0, 1e-9));
  // 全て0（空の手動配分）は全て棄権
  const allAbstain = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: {} }
  });
  check("手動配分: 空配分は全て棄権で誰にも上乗せされない",
    near(allAbstain.candResult[to.id].share, baseToShare, 1e-9) &&
    allAbstain.allocationResults[from.id].abstentionShare === 100);
  // 合計100%超の手動配分は比例縮小される（画面側でも制限する）
  const over = engine.resolveVoteAllocation({
    fromParty: "dpj",
    recipients: [{ id: to.id, party: "ldp" }, { id: third.id, party: "jcp" }],
    manualShares: { [to.id]: 80, [third.id]: 80 }
  });
  check("手動配分: 合計100%超は比例縮小して100%以内に収める",
    over.normalized && near(over.totalShare, 100, 1e-9) &&
    over.allocations.every((a) => near(a.share, 50, 1e-9)));
  check("手動配分設定の検証でも合計100%超は比例縮小される",
    near(Object.values(engine.sanitizeVoteAllocations(
      { x: { a: 80, b: 80 } }).x).reduce((a, v) => a + v, 0), 100, 1e-9) &&
    JSON.stringify(engine.sanitizeVoteAllocations({ x: {} })) ===
      JSON.stringify({ x: {} }));
  // 手動配分は思想座標を変更しても上書きされず、自動配分は追従する
  const coords = { dpj: [-5, 5, -5, -5], ldp: [5, -5, 5, 5] };
  const manualMoved = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [to.id]: 50 } },
    ideologyCoords: coords
  });
  const autoMoved = engine.simulate(data, {
    withdrawn: { [from.id]: true }, ideologyCoords: coords
  });
  const autoBefore = engine.simulate(data, { withdrawn: { [from.id]: true } });
  const shareTo = (r) => r.allocationResults[from.id].allocations
    .find((a) => a.toId === to.id).share;
  check("手動配分は思想座標の変更で上書きされない",
    near(shareTo(manualMoved), 50, 1e-9));
  check("自動配分は思想座標の変更に追従する",
    !near(shareTo(autoMoved), shareTo(autoBefore), 1e-6),
    `(${shareTo(autoBefore).toFixed(1)}%→${shareTo(autoMoved).toFixed(1)}%)`);
  // 出馬中の候補に手動配分が残っていても配分は起きない
  const dormant = engine.simulate(data, {
    voteAllocations: { [from.id]: { [to.id]: 100 } }
  });
  check("出馬中は手動配分設定があっても得票は変わらない",
    near(dormant.candResult[to.id].share, baseToShare, 1e-9) &&
    total(dormant) === 480 && dormant.tally.ldp.total === 294);
  // 他選挙区の候補への手動配分は棄権扱い
  const other = data.constituencies.find((d) => d.districtId !== district.districtId)
    .candidates[0];
  const cross = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [other.id]: 60 } }
  });
  check("他選挙区への手動配分は再正規化せず棄権扱い",
    near(cross.candResult[to.id].share, baseToShare, 1e-9) &&
    near(cross.allocationResults[from.id].lostShare, 60, 1e-9) &&
    cross.allocationResults[from.id].abstentionShare === 100);
}

// ---- 9. 配分先が後から不出馬になった場合 ----
{
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp", "ishin"].every((p) =>
      d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const third = district.candidates.find((c) => c.party === "jcp");
  // 自動配分: 残存候補で再計算（上限80%適用）され、残りの配分が増える
  const before = engine.simulate(data, { withdrawn: { [from.id]: true } });
  const after = engine.simulate(data, {
    withdrawn: { [from.id]: true, [third.id]: true }
  });
  const shareTo = (r) => r.allocationResults[from.id].allocations
    .find((a) => a.toId === to.id).share;
  check("自動配分: 配分先が不出馬になると残存候補で再計算される（上限80%・棄権20%以上）",
    after.allocationResults[from.id].allocations
      .every((a) => a.toId !== third.id) &&
    after.allocationResults[from.id].totalShare <= 80 + 1e-9 &&
    after.allocationResults[from.id].abstentionShare >= 20 - 1e-9 &&
    shareTo(after) > shareTo(before),
    `(自民への配分 ${shareTo(before).toFixed(1)}%→${shareTo(after).toFixed(1)}%)`);
  // 手動配分: 再正規化せず、不出馬になった配分先の分は棄権
  const manual = engine.simulate(data, {
    withdrawn: { [from.id]: true, [third.id]: true },
    voteAllocations: { [from.id]: { [to.id]: 50, [third.id]: 30 } }
  });
  const ms = manual.allocationResults[from.id];
  check("手動配分: 配分先が不出馬になった分は再正規化せず棄権",
    near(ms.totalShare, 50, 1e-9) && near(ms.lostShare, 30, 1e-9) &&
    near(ms.abstentionShare, 50, 1e-9) &&
    // 自民候補の上乗せは民主候補の手動50%分＋共産候補自身の自動配分分
    near(manual.candResult[to.id].transferredIn,
      manual.withdrawnShares[from.id] * 0.5 +
        manual.withdrawnShares[third.id] *
          manual.allocationResults[third.id].allocations
            .find((a) => a.toId === to.id).share / 100, 1e-9));
}

// ---- 10. 複数候補の撤退は独立に配分して合算 ----
{
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const third = district.candidates.find((c) => c.party === "jcp");
  const multi = engine.simulate(data, {
    withdrawn: { [from.id]: true, [third.id]: true },
    voteAllocations: {
      [from.id]: { [to.id]: 50 },
      [third.id]: { [to.id]: 100 }
    }
  });
  check("複数撤退: 手動配分の上乗せは合算される",
    near(multi.candResult[to.id].share,
      base.candResult[to.id].share + multi.withdrawnShares[from.id] * 0.5 +
        multi.withdrawnShares[third.id], 1e-9) &&
    near(multi.candResult[to.id].transferredIn,
      multi.withdrawnShares[from.id] * 0.5 + multi.withdrawnShares[third.id],
      1e-9));
  const multiAuto = engine.simulate(data, {
    withdrawn: { [from.id]: true, [third.id]: true }
  });
  const expectedIn = [from.id, third.id].reduce((sum, id) => {
    const a = multiAuto.allocationResults[id].allocations
      .find((x) => x.toId === to.id);
    return sum + (a ? multiAuto.withdrawnShares[id] * a.share / 100 : 0);
  }, 0);
  check("複数撤退: 自動配分もそれぞれ独立に配分して合算される（各合計80%以下）",
    near(multiAuto.candResult[to.id].transferredIn, expectedIn, 1e-9) &&
    [from.id, third.id].every((id) =>
      multiAuto.allocationResults[id].totalShare <= 80 + 1e-9 &&
      multiAuto.allocationResults[id].abstentionShare >= 20 - 1e-9));
}

// ---- 11. 一本化で当選者が変わる例 ----
{
  let flipped = null;
  for (const dr of base.districtResults) {
    if (dr.rows.length < 3) continue;
    const [first, second, third] = dr.rows;
    if (second.share + third.share > first.share && third.share > 0) {
      const r = engine.simulate(data, {
        withdrawn: { [third.candidate.id]: true },
        voteAllocations: {
          [third.candidate.id]: { [second.candidate.id]: 100 }
        }
      });
      const after = r.districtResults
        .find((x) => x.district.districtId === dr.district.districtId);
      if (after.winner.id === second.candidate.id) {
        flipped = { district: dr.district, first, second, third };
        break;
      }
    }
  }
  check("候補者一本化（撤退＋手動配分100%）で当選者が変わる選挙区がある",
    !!flipped,
    flipped ? `(${flipped.district.districtName}: ${flipped.third.candidate.name}→` +
      `${flipped.second.candidate.name}が${flipped.first.candidate.name}を逆転)` : "");
}

// ---- 12. 旧設定（譲る相手指定）の移行 ----
{
  check("旧設定移行: 手動移転率はその相手への一本化配分になる",
    JSON.stringify(engine.migrateLegacyVoteTransfer(
      { to: "x", rate: 42 }, 70)) === JSON.stringify({ x: 42 }));
  check("旧設定移行: 自動計算だった場合は移行時点の自動計算値を使う",
    JSON.stringify(engine.migrateLegacyVoteTransfer(
      { to: "x", rate: null }, 51.0)) === JSON.stringify({ x: 51.0 }) &&
    engine.migrateLegacyVoteTransfer(null, 50) === null &&
    engine.migrateLegacyVoteTransfer({}, 50) === null);
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const third = district.candidates.find((c) => c.party === "jcp");
  // エンジンに旧形式を渡しても一本化配分として扱われる
  const legacyManual = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  });
  check("旧設定移行: voteTransfers（手動50%）は一本化配分として効く",
    near(legacyManual.candResult[to.id].share,
      base.candResult[to.id].share +
        legacyManual.withdrawnShares[from.id] * 0.5, 1e-9) &&
    near(legacyManual.candResult[third.id].share,
      base.candResult[third.id].share, 1e-9) &&
    legacyManual.allocationResults[from.id].manual);
  const legacyAuto = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: null } }
  });
  const autoRate = engine.autoTransferRate({
    fromParty: "dpj", toParty: "ldp",
    fromProfile: data.profiles[from.id], toProfile: data.profiles[to.id]
  }).rate;
  check("旧設定移行: voteTransfers（自動計算）は自動計算値の一本化配分になる",
    near(legacyAuto.candResult[to.id].share,
      base.candResult[to.id].share +
        legacyAuto.withdrawnShares[from.id] * autoRate / 100, 1e-9) &&
    near(legacyAuto.candResult[third.id].share,
      base.candResult[third.id].share, 1e-9),
    `(配分${autoRate.toFixed(1)}%)`);
  // 新形式がある候補では新形式を優先する
  const both = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [third.id]: 100 } },
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  });
  check("旧設定移行: voteAllocations がある場合はそちらを優先する",
    near(both.candResult[to.id].share, base.candResult[to.id].share, 1e-9));
}

// ---- 13. 設定のJSON往復（固定票・座標・手動配分） ----
{
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const indCand = data.constituencies.flatMap((d) => d.candidates)
    .find((c) => c.party === "ind" && c.status === "前");
  const state = {
    supportFactors: { dpj: 1.5, jcp: 2.0, shoha: 2.0, ind: 2.0 },
    fixedVoteShares: { dpj: 30, jcp: 80 },
    shohaFixedVoteShares: { hrp: 10, nippon: 90 },
    indFixedVoteShares: { [indCand.id]: 15 },
    ideologyCoords: { dpj: [3, -2, 2, 4] },
    withdrawn: { [from.id]: true },
    voteAllocations: { [from.id]: { [to.id]: 42 } }
  };
  const restored = JSON.parse(JSON.stringify(state));
  const r1 = engine.simulate(data, state);
  const r2 = engine.simulate(data, restored);
  check("設定JSON往復で結果が一致する（諸派党派別・無所属候補者別を含む）",
    JSON.stringify(r1.tally) === JSON.stringify(r2.tally) &&
    near(r1.candResult[to.id].share, r2.candResult[to.id].share, 1e-12) &&
    near(r1.candResult[indCand.id].share,
      base.candResult[indCand.id].share * (0.15 + 0.85 * 2), 1e-9));
  check("新項目のない旧形式の状態でも史実再現する",
    total(engine.simulate(data, { supportFactors: {}, withdrawn: {} })) === 480);
  const legacy = engine.simulate(data, {
    supportFactors: { komei: 2.0 },
    fixedVoteShares: {
      ldp: 55, dpj: 45, ishin: 25, komei: 70, your: 30, mirai: 30,
      jcp: 70, sdp: 60, daichi: 65, pnp: 55, shoha: 50, ind: 70
    }
  });
  check("旧形式（version 6）の固定票設定でもシミュレーションできる",
    total(legacy) === 480);
  // 旧設定（5要素）は2番目の要素を除いて読み込み、配分の重みは
  // 現行4軸の初期値同士の計算（民主→未来51.0%）と一致する。
  const legacy5Coords = engine.migrateIdeologyCoords(
    { dpj: [2, 1, -1, 1, 0], mirai: [4, 3, -4, 3, 5] }, 10);
  check("旧設定（5要素）移行後の配分の重みは現行4軸計算と一致する（51.0%）",
    near(engine.autoTransferRate({
      fromParty: "dpj", toParty: "mirai", coords: legacy5Coords
    }).rate, 51.0, 0.05) &&
    near(engine.autoTransferRate({
      fromParty: "dpj", toParty: "mirai",
      coords: { dpj: [2, 1, -1, 1, 0], mirai: [4, 3, -4, 3, 5] }
    }).rate, 51.0, 0.05));
  check("旧設定（5要素）座標を含む状態でもシミュレーションできる",
    total(engine.simulate(data, { ideologyCoords: legacy5Coords })) === 480);
  // エネルギー軸追加前（version 7以前）の4要素も、2番目を除き
  // エネルギー初期値を補えば同じ51.0%になる。
  const legacy4Coords = engine.migrateIdeologyCoords(
    { dpj: [2, 1, -1, 1], mirai: [4, 3, -4, 3] }, 7);
  check("旧設定（version 7以前）移行後の配分の重みも51.0%と一致する",
    near(engine.autoTransferRate({
      fromParty: "dpj", toParty: "mirai", coords: legacy4Coords
    }).rate, 51.0, 0.05) &&
    total(engine.simulate(data, { ideologyCoords: legacy4Coords })) === 480);
}

console.log(ok ? "\n票の配分・固定票検証: 全項目OK" : "\n票の配分・固定票検証: NGあり");
process.exit(ok ? 0 : 1);
