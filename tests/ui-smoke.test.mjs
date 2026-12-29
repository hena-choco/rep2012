// 画面スモーク相当の検証（jsdom がある場合のみ実行。なければスキップ）
// 実行: node tests/ui-smoke.test.mjs
//   jsdom の導入例: npm install --no-save jsdom （リポジトリ直下で）
import { readFileSync } from "node:fs";

let JSDOM;
try {
  ({ JSDOM } = await import("jsdom"));
} catch (e) {
  console.log("ui-smoke: jsdom がないためスキップ（静的検証は navigation.test.mjs）");
  process.exit(0);
}

const root = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const scripts = ["js/data.js", "js/engine.js", "js/counting.js", "js/app.js"]
  .map((f) => readFileSync(new URL(f, root), "utf8"));

let ok = true;
function check(label, cond, extra = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"}${extra ? " " + extra : ""}`);
  if (!cond) ok = false;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function load(url, savedSettings) {
  const dom = new JSDOM(html, {
    url, runScripts: "outside-only", pretendToBeVisual: true
  });
  const { window } = dom;
  window.scrollTo = () => {};
  if (window.HTMLElement.prototype.scrollIntoView === undefined) {
    window.HTMLElement.prototype.scrollIntoView = () => {};
  }
  if (savedSettings) {
    window.localStorage.setItem("rep2012-settings-v2", JSON.stringify(savedSettings));
  }
  for (const src of scripts) window.eval(src);
  return window;
}
const activeScreen = (w) =>
  w.document.querySelector(".screen.active")?.id.replace("screen-", "");
const tab = (w, name) =>
  w.document.querySelector(`#tabs button[data-screen="${name}"]`).click();

// ---- ナビ7項目の遷移 ----
{
  const w = load("http://localhost/");
  const tabs = [...w.document.querySelectorAll("#tabs button")];
  check("ナビは7項目", tabs.length === 7,
    `(${tabs.map((b) => b.textContent).join("→")})`);
  for (const name of ["candidates", "prlists", "support", "counting", "pm", "members", "cabinet-pre"]) {
    tab(w, name);
    check(`遷移: ${name}`, activeScreen(w) === name);
  }

  // ---- 支持率・政策: 3セクションと4軸スライダー ----
  tab(w, "support");
  const d = w.document;
  check("支持率スライダーは12区分分",
    d.querySelectorAll("#sliders .slider-row").length === 12);
  check("固定票スライダーは政党11＋諸派4党派分",
    d.querySelectorAll("#fixed-vote-sliders .slider-row").length === 15,
    `(${d.querySelectorAll("#fixed-vote-sliders .slider-row").length}行)`);
  const boxes = d.querySelectorAll("#ideology-sliders .ideology-party");
  check("思想座標は10政党×4軸スライダー（エネルギー軸含む）",
    boxes.length === 10 &&
    [...boxes].every((b) => b.querySelectorAll(".ideology-row").length === 4) &&
    d.querySelector("#ideology-sliders").textContent.includes("エネルギー") &&
    d.querySelector("#ideology-sliders").textContent.includes("原発推進") &&
    d.querySelector("#ideology-sliders").textContent.includes("脱原発"));
  check("配分の重みの例が表示される（民主→未来 約51%）",
    /民主党→日本未来の党への配分の重みは約51%/.test(
      d.querySelector("#transfer-example").textContent),
    `(${d.querySelector("#transfer-example").textContent.slice(0, 40)}…)`);
  // エネルギー軸スライダーを動かすと例の移転率が変わる
  const energy = boxes[5].querySelectorAll("input[type=range]")[3]; // 日本未来の党
  energy.value = "0";
  energy.dispatchEvent(new w.Event("input", { bubbles: true }));
  check("エネルギー軸の調整で配分の重みの例が更新される",
    !/約51%/.test(d.querySelector("#transfer-example").textContent),
    `(${d.querySelector("#transfer-example").textContent.slice(0, 40)}…)`);

  // ---- 開票: 速報／結果の切り替えと終了後の遷移 ----
  tab(w, "counting");
  check("開票は速報表示から始まる",
    !d.querySelector("#counting-live").classList.contains("hidden") &&
    d.querySelector("#counting-results").classList.contains("hidden"));
  d.querySelector("#counting-view-results").click();
  check("結果表示へ切り替えると史実議席が出る（自民294・総480）",
    !d.querySelector("#counting-results").classList.contains("hidden") &&
    d.querySelector("#seat-board").textContent.includes("294"));
  d.querySelector("#counting-view-live").click();
  check("速報表示へ戻れる（進行状態保持）",
    !d.querySelector("#counting-live").classList.contains("hidden"));
  d.querySelector("#counting-finish").click();
  check("開票終了で最終結果ボタンが出る",
    !d.querySelector("#counting-to-results").classList.contains("hidden") &&
    d.querySelector("#counting-progress").textContent.includes("480"));
  await sleep(1800); // 自動で結果表示へ
  check("開票終了後は結果表示へ自動でつながる",
    !d.querySelector("#counting-results").classList.contains("hidden"));

  // ---- 首班指名→組閣の2段 ----
  tab(w, "pm");
  check("首班指名画面は上段（選挙）から始まり組閣段は隠れている",
    activeScreen(w) === "pm" &&
    d.querySelector("#pm-vote").textContent.includes("首班指名の勝者") &&
    d.querySelector("#formation-stage").classList.contains("hidden"));
  d.querySelector("#go-formation").click();
  const postRows = d.querySelectorAll("#cabinet-posts table tr").length - 1;
  check("組閣へ進むと下段が開き、初期ポストは基本15",
    !d.querySelector("#formation-stage").classList.contains("hidden") &&
    postRows === 15, `(${postRows}ポスト)`);
  check("組閣の首相は首班指名の勝者（安倍晋三）",
    d.querySelector("#cabinet-posts").textContent.includes("安倍晋三"));
  check("組閣の初期配置は自動提案（根拠表示・空欄なし）",
    d.querySelector("#cabinet-posts").textContent.includes("自動提案") &&
    d.querySelector("#cabinet-posts").textContent.includes("専門：") &&
    !d.querySelector("#cabinet-posts").textContent.includes("（空席）"));
  d.querySelector("#clear-formation").click();
  check("空欄に戻すと首相以外が空席になる",
    d.querySelector("#cabinet-posts").textContent.includes("安倍晋三") &&
    (d.querySelector("#cabinet-posts").textContent.match(/（空席）/g) || [])
      .length === 14);
  d.querySelector("#reapply-formation").click();
  check("自動提案を再適用すると再び埋まる",
    !d.querySelector("#cabinet-posts").textContent.includes("（空席）") &&
    d.querySelector("#cabinet-posts").textContent.includes("麻生太郎"));
  w.close();
}

// ---- ディープリンク互換 ----
{
  const w1 = load("http://localhost/#results");
  check("#results は開票画面の結果表示を開く",
    activeScreen(w1) === "counting" &&
    !w1.document.querySelector("#counting-results").classList.contains("hidden"));
  w1.close();
  const w2 = load("http://localhost/#formation");
  check("#formation は首班指名画面の組閣段を開く",
    activeScreen(w2) === "pm" &&
    !w2.document.querySelector("#formation-stage").classList.contains("hidden"));
  w2.close();
  const w3 = load("http://localhost/#members");
  check("#members は議員データ（末尾）を開く", activeScreen(w3) === "members");
  w3.close();
}

// ---- 旧設定（version 7・エネルギー軸追加前の座標）の読み込み ----
{
  const legacy = {
    version: 7,
    ideologyCoords: { dpj: [2, 1, -1, 1], mirai: [4, 3, -4, 3] }
  };
  const w = load("http://localhost/", legacy);
  tab(w, "support");
  const boxes = w.document.querySelectorAll("#ideology-sliders .ideology-party");
  const dpjEnergy = boxes[1].querySelectorAll("input[type=range]")[3].value;
  const miraiEnergy = boxes[5].querySelectorAll("input[type=range]")[3].value;
  check("旧設定（version 7以前）は2番目を除きエネルギー初期値（民主0・未来+5）を補う",
    dpjEnergy === "0" && miraiEnergy === "5",
    `(民主${dpjEnergy}・未来${miraiEnergy})`);
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("保存し直すと version 13・4軸座標になる（民主[2,-1,1,0]・未来[4,-4,3,5]）",
    saved.version === 13 &&
    JSON.stringify(saved.ideologyCoords.dpj) === "[2,-1,1,0]" &&
    JSON.stringify(saved.ideologyCoords.mirai) === "[4,-4,3,5]");
  w.close();
}

// ---- 旧設定（version 10・5要素座標）の読み込み ----
{
  const legacy = {
    version: 10,
    ideologyCoords: { dpj: [3, 2, -2, 2, 4], mirai: [4, 3, -4, 3, 5] },
    voteAllocations: { someFrom: { someTo: 42 } }
  };
  const w = load("http://localhost/", legacy);
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("旧設定（5要素）は2番目の要素を除いて version 13・4軸で保存し直される",
    saved.version === 13 &&
    JSON.stringify(saved.ideologyCoords.dpj) === "[3,-2,2,4]" &&
    JSON.stringify(saved.ideologyCoords.mirai) === "[4,-4,3,5]");
  check("旧設定読み込みで手動配分は変更されない",
    saved.voteAllocations.someFrom.someTo === 42);
  w.close();
}

// ---- 旧設定（version 8）の組閣移行 ----
{
  const posts = ["内閣総理大臣", "副総理", "総務大臣", "法務大臣", "外務大臣",
    "財務大臣", "文部科学大臣", "厚生労働大臣", "農林水産大臣", "経済産業大臣",
    "国土交通大臣", "環境大臣", "防衛大臣", "内閣官房長官", "復興大臣"];
  const untouched = { version: 8, formationCabinet: posts.map((post) => ({
    post, member: post === "内閣総理大臣" ? "安倍晋三" : ""
  })) };
  const w1 = load("http://localhost/#formation", untouched);
  check("旧設定の未編集組閣は自動提案の新デフォルトへ移行",
    w1.document.querySelector("#cabinet-posts").textContent
      .includes("自動提案") &&
    !w1.document.querySelector("#cabinet-posts").textContent
      .includes("（空席）"));
  w1.close();
  const manual = { version: 8, formationCabinet: posts.map((post) => ({
    post, member: post === "内閣総理大臣" ? "安倍晋三"
      : post === "財務大臣" ? "麻生太郎" : ""
  })) };
  const w2 = load("http://localhost/#formation", manual);
  const text2 = w2.document.querySelector("#cabinet-posts").textContent;
  check("旧設定の手動配置は保持され、自動提案で上書きされない",
    text2.includes("麻生太郎") &&
    (text2.match(/（空席）/g) || []).length === 13);
  w2.close();
}


// ---- 票の配分UI（自動配分内訳・手動配分・自動配分に戻す） ----
{
  const w = load("http://localhost/");
  const d = w.document;
  tab(w, "candidates");
  // 宮城第1区の未来候補・横田匡人を不出馬にする
  const search = d.querySelector("#district-search");
  search.value = "宮城第1区";
  search.dispatchEvent(new w.Event("input", { bubbles: true }));
  const rows = [...d.querySelectorAll(".cand-row")];
  const miraiRow = rows.find((r) => r.textContent.includes("横田匡人"));
  check("候補者調整で未来候補が見つかる", !!miraiRow);
  miraiRow.querySelector("[data-withdraw]").click();
  const box = d.querySelector(".allocation-row");
  check("不出馬で票の自動配分内訳が表示される（合計80.0%・棄権20.0%・上限の説明）",
    !!box && box.textContent.includes("票の配分（自動）") &&
    box.textContent.includes("郡和子") &&
    box.textContent.includes("合計 80.0%") &&
    box.textContent.includes("棄権・白票 20.0%") &&
    box.textContent.includes("自動配分は合計80%まで、残りは棄権・白票") &&
    box.querySelectorAll("[data-allocation-to]").length === 5,
    `(${box ? box.textContent.replace(/\s+/g, " ").slice(0, 120) : "なし"}…)`);
  check("譲る相手を選ぶUIは廃止されている",
    !d.querySelector("[data-transfer-to]"));
  // 他候補を0にして郡和子へ一本化する（手動配分）
  const sliders = [...box.querySelectorAll("[data-allocation-to]")];
  for (const input of sliders) {
    const line = input.closest(".allocation-line");
    input.value = line.textContent.includes("郡和子") ? "80" : "0";
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    input.dispatchEvent(new w.Event("change", { bubbles: true }));
  }
  const manualBox = d.querySelector(".allocation-row");
  check("スライダーで他候補を0にして一本化できる（手動配分・合計80%）",
    manualBox.textContent.includes("票の配分（手動）") &&
    manualBox.textContent.includes("合計 80%") &&
    manualBox.textContent.includes("棄権・白票 20%") &&
    !!manualBox.querySelector("[data-allocation-auto]"),
    `(${manualBox.textContent.replace(/\s+/g, " ").slice(0, 120)}…)`);
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("手動配分が version 13 設定に保存される",
    saved.version === 13 &&
    Object.values(saved.voteAllocations).some((shares) =>
      Object.values(shares).includes(80)));
  // 手動配分は自動配分の上限80%を超えて合計100%まで配分できる
  const fullSlider = [...manualBox.querySelectorAll("[data-allocation-to]")]
    .find((input) =>
      input.closest(".allocation-line").textContent.includes("郡和子"));
  fullSlider.value = "100";
  fullSlider.dispatchEvent(new w.Event("input", { bubbles: true }));
  fullSlider.dispatchEvent(new w.Event("change", { bubbles: true }));
  const fullBox = d.querySelector(".allocation-row");
  const savedFull = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("手動配分は合計100%まで配分でき一本化100%も可能（棄権0%）",
    fullBox.textContent.includes("票の配分（手動）") &&
    fullBox.textContent.includes("合計 100%") &&
    fullBox.textContent.includes("棄権・白票 0%") &&
    savedFull.version === 13 &&
    Object.values(savedFull.voteAllocations).some((shares) =>
      Object.values(shares).includes(100)));
  // 合計100%超は制限される
  const manualSliders = [...fullBox.querySelectorAll("[data-allocation-to]")];
  const other = manualSliders.find((input) =>
    !input.closest(".allocation-line").textContent.includes("郡和子"));
  other.value = "50";
  other.dispatchEvent(new w.Event("input", { bubbles: true }));
  check("手動配分の合計100%超は制限され警告が出る",
    Number(other.value) <= 0 &&
    fullBox.textContent.includes("合計が100%を超えるため制限しました"),
    `(制限後 ${other.value}%)`);
  other.dispatchEvent(new w.Event("change", { bubbles: true }));
  // 自動配分に戻すと上限80%の自動配分に戻る
  d.querySelector("[data-allocation-auto]").click();
  const autoBox = d.querySelector(".allocation-row");
  check("「自動配分に戻す」で上限80%の自動配分に戻る",
    autoBox.textContent.includes("票の配分（自動）") &&
    autoBox.textContent.includes("合計 80.0%") &&
    autoBox.textContent.includes("棄権・白票 20.0%") &&
    !autoBox.querySelector("[data-allocation-auto]"));
  w.close();
}

// ---- 旧設定（version 9・譲る相手指定）の移行 ----
{
  // 宮城第1区: 横田匡人（未来）→郡和子（民主）へ手動50%で譲渡していた設定。
  // 候補者IDはデータから引く代わりに、保存済み設定の形を再現するため
  // 画面スモークではIDを固定せず、移行結果の形だけを確認する。
  const w0 = load("http://localhost/");
  const data = w0.SIM_DATA;
  const district = data.constituencies.find((x) =>
    x.candidates.some((c) => c.name === "横田匡人"));
  const from = district.candidates.find((c) => c.name === "横田匡人");
  const to = district.candidates.find((c) => c.name === "郡和子");
  w0.close();
  const legacy = {
    version: 9,
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: 50 } }
  };
  const w = load("http://localhost/", legacy);
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("旧設定の譲渡指定は一本化配分として移行し version 13 で保存される",
    saved.version === 13 && !("voteTransfers" in saved) &&
    saved.voteAllocations[from.id][to.id] === 50 &&
    Object.keys(saved.voteAllocations[from.id]).length === 1);
  tab(w, "candidates");
  const search = w.document.querySelector("#district-search");
  search.value = district.districtName;
  search.dispatchEvent(new w.Event("input", { bubbles: true }));
  const box = w.document.querySelector(".allocation-row");
  check("移行後は手動配分として表示される（郡和子50%・棄権50%）",
    !!box && box.textContent.includes("票の配分（手動）") &&
    box.textContent.includes("合計 50%") &&
    box.textContent.includes("棄権・白票 50%"));
  w.close();
  // 自動計算だった譲渡指定は移行時点の自動計算値の一本化配分になる
  const legacyAuto = {
    version: 9,
    withdrawn: { [from.id]: true },
    voteTransfers: { [from.id]: { to: to.id, rate: null } }
  };
  const w2 = load("http://localhost/", legacyAuto);
  const saved2 = JSON.parse(w2.localStorage.getItem("rep2012-settings-v2"));
  const migrated = saved2.voteAllocations[from.id][to.id];
  check("旧設定の自動計算譲渡は自動計算値（未来→民主 約51%）の一本化配分になる",
    Math.abs(migrated - 51.0) < 1 &&
    Object.keys(saved2.voteAllocations[from.id]).length === 1,
    `(${migrated.toFixed(1)}%)`);
  w2.close();
}

// ---- 議員ピッカー全件表示と首班指名の他党指名 ----
// 以前は先頭200人しか表示されず、氏名順で200人目以降の議員（野田佳彦など）は
// 検索しないと選択できなかった。該当者全員が表示・選択できることを確認する。
{
  const pickerButtons = (d) =>
    [...d.querySelectorAll("#picker-list [data-picker-select]")];
  const pickByName = (d, name) => {
    const b = pickerButtons(d).find((x) => x.dataset.pickerName === name);
    if (b) b.click();
    return !!b;
  };

  const w = load("http://localhost/");
  const d = w.document;
  tab(w, "pm");
  check("首班指名デフォルトは安倍晋三325票（自民294＋公明31）",
    d.querySelector("#pm-vote").textContent.includes("安倍晋三 325票"));
  // 民主党の投票先ピッカー: 全政党・全会派が初期値で衆院当選議員480＋
  // 参院232（転じた10人の参院側を除く）＝712人全員を表示
  d.querySelector('[data-pick-pm-vote="dpj"]').click();
  const buttons = pickerButtons(d);
  const nodaIndex = buttons.findIndex(
    (b) => b.dataset.pickerName === "野田佳彦");
  check("首班指名ピッカーは衆院当選議員＋参院議員712人全員を表示（200人超・上限なし）",
    buttons.length === 712 &&
    d.querySelector("#picker-note").textContent.includes("該当 712人（全員表示）") &&
    nodaIndex >= 200,
    `(${buttons.length}人, 野田佳彦は${nodaIndex + 1}番目)`);
  check("ピッカー絞り込み初期値は全政党・全会派（任意に絞り込める）",
    d.querySelector("#picker-party").value === "" &&
    d.querySelector("#picker-caucus").value === "" &&
    d.querySelector("#picker-party").options[0].textContent === "全政党" &&
    d.querySelector("#picker-caucus").options[0].textContent === "全会派" &&
    d.querySelector("#picker-party").options.length > 2);
  check("民主党が他党候補・安倍晋三を検索なしで指名できる",
    pickByName(d, "安倍晋三") &&
    d.querySelector("#pm-vote").textContent.includes("安倍晋三 382票"));
  // 自民党の投票先ピッカーでも全員表示され、他党候補を選べる
  d.querySelector('[data-pick-pm-vote="ldp"]').click();
  check("自民党ピッカーも712人全員を表示し、海江田万里を指名できる",
    pickerButtons(d).length === 712 && pickByName(d, "海江田万里") &&
    d.querySelector("#pm-vote").textContent.includes("海江田万里 294票") &&
    d.querySelector("#pm-vote").textContent.includes("首班指名の勝者: 海江田万里"));
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("他党指名が設定に保存される（民主→安倍晋三・自民→海江田万里・公明デフォルト維持）",
    saved.pmVotes.dpj === "安倍晋三" && saved.pmVotes.ldp === "海江田万里" &&
    saved.pmVotes.komei === "安倍晋三",
    `(${JSON.stringify(saved.pmVotes)})`);
  w.close();

  // 保存設定を読み込み直しても他党指名が保持される
  const w2 = load("http://localhost/", saved);
  tab(w2, "pm");
  check("設定読み込み後も他党指名を保持（海江田万里294票・安倍晋三88票）",
    w2.document.querySelector("#pm-vote").textContent
      .includes("海江田万里 294票") &&
    w2.document.querySelector("#pm-vote").textContent
      .includes("安倍晋三 88票"));
  w2.close();

  // 内閣編成・組閣のピッカーでも同じく全員表示される
  const w3 = load("http://localhost/");
  const d3 = w3.document;
  tab(w3, "cabinet-pre");
  d3.querySelector("[data-pick-lineup]").click();
  check("内閣編成ピッカーは衆参＋民間722人全員を表示",
    pickerButtons(d3).length === 722,
    `(${pickerButtons(d3).length}人)`);
  d3.querySelector("#picker-cancel").click();
  tab(w3, "pm");
  d3.querySelector("#go-formation").click();
  d3.querySelectorAll("[data-pick-formation]")[1].click();
  check("組閣ピッカーも母体議員424人（衆325＋参99）を全員表示",
    pickerButtons(d3).length === 424 &&
    d3.querySelector("#picker-note").textContent
      .includes(`該当 ${pickerButtons(d3).length}人（全員表示）`),
    `(${pickerButtons(d3).length}人)`);
  d3.querySelector("#picker-cancel").click();
  w3.close();

  // 決選投票: 自民支持率を半分にし公明が野田佳彦へ投票すると過半数に
  // 届かず決選になる。決選ピッカーでも全員表示・他党指名ができる。
  const w4 = load("http://localhost/", {
    version: 10, support: { ldp: 12.35 }, pmVotes: { komei: "野田佳彦" }
  });
  const d4 = w4.document;
  tab(w4, "pm");
  check("過半数に届かない場合は決選投票の投票先欄が出る",
    !!d4.querySelector('[data-pick-pm-runoff="dpj"]') &&
    d4.querySelector("#pm-vote").textContent.includes("決選投票"));
  d4.querySelector('[data-pick-pm-runoff="dpj"]').click();
  check("決選投票ピッカーも衆院当選議員＋参院議員712人全員を表示（全政党・全会派が初期値）",
    pickerButtons(d4).length === 712 &&
    d4.querySelector("#picker-party").value === "" &&
    d4.querySelector("#picker-caucus").value === "",
    `(${pickerButtons(d4).length}人)`);
  check("民主党が決選投票で他党候補・安倍晋三を指名できる",
    pickByName(d4, "安倍晋三") &&
    d4.querySelector("#pm-vote").textContent.includes("首班指名の勝者: 安倍晋三"));
  const saved4 = JSON.parse(w4.localStorage.getItem("rep2012-settings-v2"));
  check("決選投票の他党指名が設定に保存される",
    saved4.pmRunoffVotes.dpj === "安倍晋三",
    `(${JSON.stringify(saved4.pmRunoffVotes)})`);
  w4.close();
}

// ---- 首班指名の参議院議員指名（山口那津男など）・デフォルト・設定移行 ----
{
  const pickerButtons = (d) =>
    [...d.querySelectorAll("#picker-list [data-picker-select]")];
  const pickByName = (d, name) => {
    const b = pickerButtons(d).find((x) => x.dataset.pickerName === name);
    if (b) b.click();
    return !!b;
  };

  const w = load("http://localhost/");
  const d = w.document;
  tab(w, "pm");
  const pmText = d.querySelector("#pm-vote").textContent;
  check("デフォルト投票先は史実の首班指名候補（安倍325・海江田57・森9・福島2・自見1）",
    pmText.includes("安倍晋三 325票") && pmText.includes("海江田万里 57票") &&
    pmText.includes("石原慎太郎 54票") && pmText.includes("渡辺喜美 18票") &&
    pmText.includes("森裕子 9票") && pmText.includes("志位和夫 8票") &&
    pmText.includes("福島瑞穂 2票") && pmText.includes("自見庄三郎 1票") &&
    pmText.includes("石川知裕 1票") && pmText.includes("中村喜四郎 5票"));
  check("参院デフォルトは安倍99票・海江田87票で決選（母数232・過半数117票）",
    pmText.includes("参議院 第1回投票") && pmText.includes("安倍晋三 99票") &&
    pmText.includes("海江田万里 87票") && pmText.includes("片山虎之助 4票") &&
    pmText.includes("参院 232票・過半数117票"));
  // 公明党が自党党首・山口那津男（参院議員）を指名できる
  d.querySelector('[data-pick-pm-vote="komei"]').click();
  check("公明党ピッカーに参院議員・山口那津男が含まれる（712人全員表示）",
    pickerButtons(d).length === 712 &&
    pickerButtons(d).some((b) => b.dataset.pickerName === "山口那津男"));
  check("公明党が山口那津男を指名できる（山口31票・安倍294票）",
    pickByName(d, "山口那津男") &&
    d.querySelector("#pm-vote").textContent.includes("山口那津男 31票") &&
    d.querySelector("#pm-vote").textContent.includes("安倍晋三 294票"));
  // 他党（民主党）も山口那津男を指名できる
  d.querySelector('[data-pick-pm-vote="dpj"]').click();
  check("民主党も山口那津男を指名できる（31＋57＝88票）",
    pickByName(d, "山口那津男") &&
    d.querySelector("#pm-vote").textContent.includes("山口那津男 88票"));
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("参院議員への投票先が設定に保存される（version 13・ID併記）",
    saved.version === 13 && saved.pmVotes.komei === "山口那津男" &&
    saved.pmVotes.dpj === "山口那津男" &&
    saved.pmVoteIds.komei.senateId &&
    saved.pmVoteIds.komei.senateId === saved.pmVoteIds.dpj.senateId,
    `(${JSON.stringify(saved.pmVotes)} / ${JSON.stringify(saved.pmVoteIds)})`);
  w.close();

  const w2 = load("http://localhost/", saved);
  tab(w2, "pm");
  check("設定読み込み後も参院議員への投票先を保持（山口那津男88票）",
    w2.document.querySelector("#pm-vote").textContent
      .includes("山口那津男 88票"));
  w2.close();

  // 決選投票でも参院議員を指名できる
  const w3 = load("http://localhost/", {
    version: 12, support: { ldp: 12.35 }, pmVotes: { komei: "山口那津男" }
  });
  const d3 = w3.document;
  tab(w3, "pm");
  d3.querySelector('[data-pick-pm-runoff="dpj"]').click();
  check("決選投票ピッカーでも山口那津男を指名できる（712人全員表示）",
    pickerButtons(d3).length === 712 && pickByName(d3, "山口那津男"));
  const saved3 = JSON.parse(w3.localStorage.getItem("rep2012-settings-v2"));
  check("決選投票の参院議員指名が設定に保存される",
    saved3.pmRunoffVotes.dpj === "山口那津男",
    `(${JSON.stringify(saved3.pmRunoffVotes)})`);
  w3.close();

  // 勝者が組閣母体外の参院議員（自民＋民主が山口那津男を指名）でも
  // 首相ポストに山口那津男が置かれる
  const w4 = load("http://localhost/", {
    version: 12, pmVotes: { ldp: "山口那津男", dpj: "山口那津男" }
  });
  const d4 = w4.document;
  tab(w4, "pm");
  check("参院議員・山口那津男が首班指名の勝者になる（351票）",
    d4.querySelector("#pm-vote").textContent
      .includes("首班指名の勝者: 山口那津男"));
  d4.querySelector("#go-formation").click();
  const pmRow = [...d4.querySelectorAll("#cabinet-posts table tr")]
    .find((tr) => tr.textContent.includes("内閣総理大臣"));
  check("組閣母体外の参院議員でも首相ポストに置かれる",
    !!pmRow && pmRow.textContent.includes("山口那津男") &&
    pmRow.textContent.includes("首班指名の勝者"),
    `(${pmRow ? pmRow.textContent.trim() : "首相行なし"})`);
  w4.close();

  // 旧設定（version 11）の旧デフォルト投票先は新デフォルトへ移行し、
  // 手動選択（自民→海江田万里）は保持される
  const w5 = load("http://localhost/", {
    version: 11,
    pmVotes: { dpj: "野田佳彦", mirai: "小沢一郎", sdp: "照屋寛徳",
               pnp: "野間健", ldp: "海江田万里" }
  });
  tab(w5, "pm");
  const saved5 = JSON.parse(w5.localStorage.getItem("rep2012-settings-v2"));
  const pmText5 = w5.document.querySelector("#pm-vote").textContent;
  check("旧設定の旧デフォルトは新デフォルトへ移行（海江田・森・福島・自見）",
    saved5.version === 13 &&
    !Object.values(saved5.pmVotes).includes("野田佳彦") &&
    !Object.values(saved5.pmVotes).includes("小沢一郎") &&
    pmText5.includes("森裕子 9票") && pmText5.includes("福島瑞穂 2票") &&
    pmText5.includes("自見庄三郎 1票"),
    `(${JSON.stringify(saved5.pmVotes)})`);
  check("旧設定の手動選択は保持される（自民→海江田万里）",
    saved5.pmVotes.ldp === "海江田万里" &&
    w5.document.querySelector("#pm-vote").textContent
      .includes("海江田万里 351票"));
  w5.close();
}

// ---- 重複人物（転じた10人・同名の別人）の画面確認 ----
{
  const pickerButtons = (d) =>
    [...d.querySelectorAll("#picker-list [data-picker-select]")];
  const rowsByName = (d, name) => pickerButtons(d)
    .filter((b) => b.dataset.pickerName === name)
    .map((b) => b.closest("tr").textContent.replace(/\s+/g, " "));

  const w = load("http://localhost/");
  const d = w.document;
  tab(w, "pm");
  d.querySelector('[data-pick-pm-vote="dpj"]').click();
  check("首班指名ピッカーで転じた当選6人は衆院議員として1行のみ",
    ["藤井孝男", "義家弘介", "岸信夫", "上野宏史", "小熊慎司", "桜内文城"]
      .every((n) => {
        const rows = rowsByName(d, n);
        return rows.length === 1 && rows[0].startsWith("衆");
      }),
    `(${["藤井孝男", "義家弘介"].map((n) => rowsByName(d, n).join("|")).join(" / ")})`);
  check("首班指名ピッカーに落選4人は出ない",
    ["中村哲治", "友近聡朗", "外山斎", "姫井由美子"]
      .every((n) => rowsByName(d, n).length === 0));
  const kaneko = rowsByName(d, "金子恵美");
  check("金子恵美は同名の別人として2行（衆・自民／参・民主）",
    kaneko.length === 2 &&
    kaneko.some((r) => r.startsWith("衆") && r.includes("自民党")) &&
    kaneko.some((r) => r.startsWith("参") && r.includes("民主党")),
    `(${kaneko.join(" / ")})`);
  // 参院・金子恵美の行を選ぶと、その人物が投票先になる（氏名で保存）
  const senateKanekoBtn = pickerButtons(d).find((b) =>
    b.dataset.pickerName === "金子恵美" &&
    b.closest("tr").textContent.replace(/\s+/g, " ").startsWith("参"));
  senateKanekoBtn.click();
  const savedKaneko = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("参院・金子恵美を選べる（設定は氏名＋参院ID併記・表示で区別）",
    savedKaneko.version === 13 &&
    savedKaneko.pmVotes.dpj === "金子恵美" &&
    savedKaneko.pmVoteIds.dpj.senateId === "senate-028" &&
    !savedKaneko.pmVoteIds.dpj.candidateId &&
    d.querySelector("#pm-vote").textContent
      .includes("金子恵美（参・民主党・福島県選挙区） 57票"));
  w.close();

  // 設定往復: 衆院・金子恵美と参院・金子恵美への投票が合算されず、
  // リロード後もIDで区別される
  const wKaneko = load("http://localhost/", {
    version: 13,
    pmVotes: { ldp: "金子恵美", dpj: "金子恵美", komei: "金子恵美" },
    pmVoteIds: {
      ldp: { candidateId: "niigata-4-1" },
      dpj: { senateId: "senate-028" },
      komei: { candidateId: "niigata-4-1" }
    }
  });
  tab(wKaneko, "pm");
  const kanekoText = wKaneko.document.querySelector("#pm-vote").textContent;
  const savedKaneko2 =
    JSON.parse(wKaneko.localStorage.getItem("rep2012-settings-v2"));
  check("金子恵美2人への投票は合算されず設定往復でID保持（衆325票・参57票）",
    kanekoText.includes("金子恵美（衆・自民党・新潟第4区） 325票") &&
    kanekoText.includes("金子恵美（参・民主党・福島県選挙区） 57票") &&
    kanekoText.includes(
      "首班指名の勝者: 金子恵美（衆・自民党・新潟第4区）") &&
    savedKaneko2.pmVoteIds.ldp.candidateId === "niigata-4-1" &&
    savedKaneko2.pmVoteIds.dpj.senateId === "senate-028");
  wKaneko.document.querySelector("#go-formation").click();
  const kanekoPmRow = [...wKaneko.document
    .querySelectorAll("#cabinet-posts table tr")]
    .find((tr) => tr.textContent.includes("内閣総理大臣"));
  check("勝者の組閣引き継ぎもID基準（衆院・金子恵美が首相）",
    !!kanekoPmRow &&
    kanekoPmRow.textContent.includes("金子恵美（衆・自民党・新潟第4区）"),
    `(${kanekoPmRow ? kanekoPmRow.textContent.trim() : "首相行なし"})`);
  wKaneko.close();

  // 旧設定（version 12・IDなし）の曖昧氏名・金子恵美は別人へ帰属させず
  // デフォルト投票先へ戻し、一意な氏名はIDを補完する。組閣配置も、
  // 母体（自民＋民主）に金子恵美2人がいる曖昧氏名は空欄へ戻し、
  // ID付き配置は保持される
  const formationPosts = ["内閣総理大臣", "副総理", "総務大臣", "法務大臣",
    "外務大臣", "財務大臣", "文部科学大臣", "厚生労働大臣",
    "農林水産大臣", "経済産業大臣", "国土交通大臣", "環境大臣",
    "防衛大臣", "内閣官房長官", "復興大臣"];
  const wLegacy = load("http://localhost/#formation", {
    version: 12,
    pmVotes: { ishin: "金子恵美", dpj: "安倍晋三", komei: "山口那津男" },
    pmRunoffVotes: { ishin: "金子恵美" },
    formationCabinet: formationPosts.map((post) => ({
      post,
      member: post === "内閣総理大臣" ? "安倍晋三"
        : post === "財務大臣" || post === "総務大臣" ? "金子恵美" : "",
      ...(post === "総務大臣" ? { senateId: "senate-028" } : {}),
      basis: "manual", basisLabel: "手動"
    }))
  });
  await sleep(1700); // 自動保存（定期チェック）で移行結果が保存される
  const savedLegacy =
    JSON.parse(wLegacy.localStorage.getItem("rep2012-settings-v2"));
  check("旧設定の曖昧氏名はデフォルトへ戻り、一意な氏名はID補完される",
    savedLegacy.version === 13 &&
    savedLegacy.pmVotes.ishin === "石原慎太郎" &&
    !savedLegacy.pmRunoffVotes.ishin &&
    savedLegacy.pmVotes.komei === "山口那津男" &&
    !!savedLegacy.pmVoteIds.komei.senateId &&
    wLegacy.document.querySelector("#pm-vote").textContent
      .includes("石原慎太郎 54票"),
    `(${JSON.stringify(savedLegacy.pmVotes)} / ` +
    `${JSON.stringify(savedLegacy.pmVoteIds)})`);
  const formationRows = [...wLegacy.document
    .querySelectorAll("#cabinet-posts table tr")];
  const financeRow = formationRows.find((tr) =>
    tr.textContent.includes("財務大臣"));
  const somuRow = formationRows.find((tr) =>
    tr.textContent.includes("総務大臣"));
  check("旧設定の組閣・曖昧氏名は空欄へ戻り、ID付き配置は保持される",
    !!financeRow && financeRow.textContent.includes("（空席）") &&
    !!somuRow &&
    somuRow.textContent.includes("金子恵美（参・民主党・福島県選挙区）"),
    `(${financeRow ? financeRow.textContent.trim() : "財務行なし"} / ` +
    `${somuRow ? somuRow.textContent.trim() : "総務行なし"})`);
  wLegacy.close();

  // 義家弘介を不出馬にすると参院議員として戻る（参院母数233）
  const w2 = load("http://localhost/", {
    version: 12, withdrawn: { "kanagawa-16-1": true }
  });
  const d2 = w2.document;
  tab(w2, "pm");
  check("義家弘介の不出馬で参院母数が233票に戻る",
    d2.querySelector("#pm-vote").textContent.includes("参院 233票・過半数117票"));
  d2.querySelector('[data-pick-pm-vote="ldp"]').click();
  const yoshie = rowsByName(d2, "義家弘介");
  check("不出馬後は義家弘介が参院議員として1行だけ出る",
    yoshie.length === 1 && yoshie[0].startsWith("参"),
    `(${yoshie.join(" / ")})`);
  w2.close();

  // 藤井孝男（比例単独）の名簿無効化でも参院議員として戻る
  const w3 = load("http://localhost/", {
    version: 12, prDisabled: { "pr-tokai-ishin-1": true }
  });
  const d3 = w3.document;
  tab(w3, "pm");
  d3.querySelector('[data-pick-pm-vote="ishin"]').click();
  const fujii = rowsByName(d3, "藤井孝男");
  check("名簿無効化後は藤井孝男が参院議員として1行だけ出る",
    fujii.length === 1 && fujii[0].startsWith("参"),
    `(${fujii.join(" / ")})`);
  w3.close();
}

console.log(ok ? "\n画面スモーク検証: 全項目OK" : "\n画面スモーク検証: NGあり");
process.exit(ok ? 0 : 1);
