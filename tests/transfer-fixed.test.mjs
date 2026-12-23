// 票の移転率（思想座標による自動計算）と固定票・浮動票分離の検証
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
check("思想座標5軸の軸ラベル（経済／市場介入／安全保障／価値観／エネルギー）",
  JSON.stringify(engine.IDEOLOGY_AXES.map((a) => [a.name, a.negative, a.positive])) ===
  JSON.stringify([
    ["経済", "市場重視", "再分配"],
    ["市場介入", "民間主導", "国家主導"],
    ["安全保障", "護憲", "改憲"],
    ["価値観", "保守", "リベラル"],
    ["エネルギー", "原発推進", "脱原発"]
  ]));
check("思想座標の初期値（5軸・無所属・諸派は座標なし）",
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.ldp) === "[-1,3,5,-3,-3]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.dpj) === "[2,1,-1,1,0]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.ishin) === "[-2,-4,4,-3,2]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.komei) === "[2,1,-1,1,2]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.your) === "[-4,-5,2,0,1]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.mirai) === "[4,3,-4,3,5]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.jcp) === "[5,4,-5,4,4]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.sdp) === "[4,3,-5,5,5]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.daichi) === "[2,4,-1,0,0]" &&
  JSON.stringify(engine.IDEOLOGY_COORDS_DEFAULT.pnp) === "[2,5,2,-3,-2]" &&
  !("shoha" in engine.IDEOLOGY_COORDS_DEFAULT) &&
  !("ind" in engine.IDEOLOGY_COORDS_DEFAULT) &&
  engine.ideologyCoords("ind") === null &&
  engine.ideologyCoords("shoha") === null);
check("旧設定の4軸座標はエネルギー軸に初期値を補う",
  JSON.stringify(engine.ideologyCoords("mirai", { mirai: [1, 1, 1, 1] })) ===
    "[1,1,1,1,5]" &&
  JSON.stringify(engine.ideologyCoords("ldp", { ldp: [0, 0, 0, 0] })) ===
    "[0,0,0,0,-3]");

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
check("無変更: 総480・自民294・民主57・維新54・公明31・共産8",
  total(base) === 480 && base.tally.ldp.total === 294 &&
  base.tally.dpj.total === 57 && base.tally.ishin.total === 54 &&
  base.tally.komei.total === 31 && base.tally.jcp.total === 8);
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
    ideologyCoords: { ldp: [5, 5, -5, 5, 5], jcp: [-5, -5, 5, -5, -5] }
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

// ---- 5. 移転率の自動計算（代表例） ----
{
  const ldpJcp = engine.autoTransferRate({ fromParty: "ldp", toParty: "jcp" });
  // 5軸RMS: 差(6,1,10,7,7) → 距離√(235/5)=6.86 → 5+70exp(-(6.86/5)²)=15.7%
  check("自民→共産の移転率は約15.7%（5軸RMS）",
    Math.abs(ldpJcp.rate - 15.7) < 0.1 && ldpJcp.kind === "distance" &&
    near(ldpJcp.distance, Math.sqrt(235 / 5), 1e-9),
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
  // 5軸RMS: 差(3,2,6,4,5) → 距離√(90/5)=4.24 → 基礎39.1%+15=54.1%
  check("自民→公明は連立・推薦関係で+15（約54.1%）",
    ldpKomei.allied && ldpKomei.kind === "allied" &&
    Math.abs(ldpKomei.rate - 54.1) < 0.1 &&
    near(ldpKomei.distance, Math.sqrt(90 / 5), 1e-9),
    `(${ldpKomei.rate.toFixed(1)}%)`);
  check("民主→国民新／維新→みんな／未来→大地も連立・推薦関係",
    engine.autoTransferRate({ fromParty: "dpj", toParty: "pnp" }).allied &&
    engine.autoTransferRate({ fromParty: "ishin", toParty: "your" }).allied &&
    engine.autoTransferRate({ fromParty: "mirai", toParty: "daichi" }).allied);
  const miraiDpj = engine.autoTransferRate({ fromParty: "mirai", toParty: "dpj" });
  const dpjMirai = engine.autoTransferRate({ fromParty: "dpj", toParty: "mirai" });
  // 5軸RMS: 差(2,2,3,2,5) → 距離√(46/5)=3.03 → 53.5%。
  // エネルギー軸（民主0・未来+5）の差により、4軸時代の61.7%より下がる。
  check("民主→未来／未来→民主は約53.5%（5軸化で4軸時代の61.7%より低下）",
    !miraiDpj.allied && Math.abs(miraiDpj.rate - 53.5) < 0.1 &&
    near(dpjMirai.rate, miraiDpj.rate, 1e-9) &&
    near(miraiDpj.distance, Math.sqrt(46 / 5), 1e-9),
    `(${miraiDpj.rate.toFixed(1)}%)`);
  // 座標が同一で連立・推薦関係なら 75+15=90 → 上限85
  const capped = engine.autoTransferRate({
    fromParty: "dpj", toParty: "pnp",
    coords: { dpj: [0, 0, 0, 0, 0], pnp: [0, 0, 0, 0, 0] }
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

// ---- 6. 撤退時に譲る相手へ票が移る ----
{
  // 自民・民主・共産の候補がいる選挙区で確認する
  const district = data.constituencies.find((d) =>
    ["ldp", "dpj", "jcp"].every((p) => d.candidates.some((c) => c.party === p)));
  const from = district.candidates.find((c) => c.party === "dpj");
  const to = district.candidates.find((c) => c.party === "ldp");
  const baseToShare = base.candResult[to.id].share;

  // 譲る相手を選ばなければ従来どおり票は消える
  const noTransfer = engine.simulate(data, { withdrawn: { [from.id]: true } });
  check("譲渡なしの撤退: 相手の得票は変わらない",
    near(noTransfer.candResult[to.id].share, baseToShare, 1e-9) &&
    !noTransfer.candResult[from.id]);
  check("撤退候補の予測得票率が取得できる",
    near(noTransfer.withdrawnShares[from.id], base.candResult[from.id].share, 1e-9));

  // 移転率を手動で50%に上書き
  const manual = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  });
  const expected = baseToShare + manual.withdrawnShares[from.id] * 0.5;
  check("撤退＋譲渡（手動50%）: 予測得票×50%が相手に上乗せされる",
    near(manual.candResult[to.id].share, expected, 1e-9),
    `(${baseToShare.toFixed(1)}→${manual.candResult[to.id].share.toFixed(1)})`);
  const rec = manual.districtResults
    .find((dr) => dr.district.districtId === district.districtId).transfers[0];
  check("移転の記録（譲渡元・先・移転率・上乗せ量）が残る",
    rec && rec.fromId === from.id && rec.toId === to.id && rec.manual &&
    rec.rate === 50 && near(rec.amount, manual.withdrawnShares[from.id] * 0.5, 1e-9));

  // 移転率を自動計算（rate: null）にすると思想座標から決まる
  const auto = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: null } }
  });
  const autoRate = engine.autoTransferRate({
    fromParty: "dpj", toParty: "ldp",
    fromProfile: data.profiles[from.id], toProfile: data.profiles[to.id]
  }).rate;
  check("撤退＋譲渡（自動計算）: 座標から求めた移転率で上乗せされる",
    near(auto.candResult[to.id].share,
      baseToShare + auto.withdrawnShares[from.id] * autoRate / 100, 1e-9),
    `(移転率${autoRate.toFixed(1)}%)`);

  // 譲渡先も不出馬なら移転しない
  const bothOut = engine.simulate(data, {
    withdrawn: { [from.id]: true, [to.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  });
  check("譲渡先も不出馬なら移転しない",
    bothOut.districtResults
      .find((dr) => dr.district.districtId === district.districtId)
      .transfers.length === 0);

  // 譲渡先が他選挙区の候補なら移転しない（候補者単位の譲渡）
  const other = data.constituencies.find((d) => d.districtId !== district.districtId)
    .candidates[0];
  const crossDistrict = engine.simulate(data, {
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: other.id, rate: 50 } }
  });
  check("譲渡先が他選挙区なら移転しない",
    near(crossDistrict.candResult[to.id].share, baseToShare, 1e-9) &&
    crossDistrict.districtResults.every((dr) => dr.transfers.length === 0));

  // 出馬中の候補に譲渡設定が残っていても移転は起きない（不出馬時に有効）
  const dormant = engine.simulate(data, {
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  });
  check("出馬中は譲渡設定があっても得票は変わらない",
    near(dormant.candResult[to.id].share, baseToShare, 1e-9) &&
    total(dormant) === 480 && dormant.tally.ldp.total === 294);

  // 複数の撤退候補から同じ相手への移転は合算される
  const third = district.candidates.find((c) => c.party === "jcp");
  const multi = engine.simulate(data, {
    withdrawn: { [from.id]: true, [third.id]: true },
    voteTransfers: {
      [from.id]: { to: to.id, rate: 50 },
      [third.id]: { to: to.id, rate: 100 }
    }
  });
  check("複数の撤退候補からの移転は合算される",
    near(multi.candResult[to.id].share,
      baseToShare + multi.withdrawnShares[from.id] * 0.5 +
        multi.withdrawnShares[third.id], 1e-9));
}

// ---- 7. 一本化で当選者が変わる例 ----
{
  // 3位候補が撤退して票を2位へ譲ると1位を逆転できる選挙区を探す
  let flipped = null;
  for (const dr of base.districtResults) {
    if (dr.rows.length < 3) continue;
    const [first, second, third] = dr.rows;
    if (second.share + third.share > first.share && third.share > 0) {
      const r = engine.simulate(data, {
        withdrawn: { [third.candidate.id]: true },
        voteTransfers: { [third.candidate.id]: { to: second.candidate.id, rate: 100 } }
      });
      const after = r.districtResults
        .find((x) => x.district.districtId === dr.district.districtId);
      if (after.winner.id === second.candidate.id) {
        flipped = { district: dr.district, first, second, third };
        break;
      }
    }
  }
  check("候補者一本化（撤退＋譲渡）で当選者が変わる選挙区がある",
    !!flipped,
    flipped ? `(${flipped.district.districtName}: ${flipped.third.candidate.name}→` +
      `${flipped.second.candidate.name}が${flipped.first.candidate.name}を逆転)` : "");
}

// ---- 8. 設定のJSON往復（固定票・座標・譲渡先/移転率） ----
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
    ideologyCoords: { dpj: [3, 2, -2, 2, 4] },
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: 42 } }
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
  // version 6以前の設定にあった形（fixedVoteShares のみ）でも壊れない
  const legacy = engine.simulate(data, {
    supportFactors: { komei: 2.0 },
    fixedVoteShares: {
      ldp: 55, dpj: 45, ishin: 25, komei: 70, your: 30, mirai: 30,
      jcp: 70, sdp: 60, daichi: 65, pnp: 55, shoha: 50, ind: 70
    }
  });
  check("旧形式（version 6）の固定票設定でもシミュレーションできる",
    total(legacy) === 480);
  // 旧設定（version 7以前）の4軸座標でも、エネルギー軸に初期値を補って
  // 移転率が計算される（4軸を手動変更していた政党もその値を保持する）
  const legacyCoords = { dpj: [2, 1, -1, 1], mirai: [4, 3, -4, 3] };
  check("旧4軸座標の移転率はエネルギー軸初期値補完後の5軸計算と一致する",
    near(engine.autoTransferRate({
      fromParty: "dpj", toParty: "mirai", coords: legacyCoords
    }).rate, 53.45, 0.01));
  check("旧4軸座標を含む状態でもシミュレーションできる",
    total(engine.simulate(data, { ideologyCoords: legacyCoords })) === 480);
}

console.log(ok ? "\n移転率・固定票検証: 全項目OK" : "\n移転率・固定票検証: NGあり");
process.exit(ok ? 0 : 1);
