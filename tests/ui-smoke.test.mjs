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

  // ---- 支持率・政策: 3セクションと5軸スライダー ----
  tab(w, "support");
  const d = w.document;
  check("支持率スライダーは12区分分",
    d.querySelectorAll("#sliders .slider-row").length === 12);
  check("固定票スライダーは政党11＋諸派4党派分",
    d.querySelectorAll("#fixed-vote-sliders .slider-row").length === 15,
    `(${d.querySelectorAll("#fixed-vote-sliders .slider-row").length}行)`);
  const boxes = d.querySelectorAll("#ideology-sliders .ideology-party");
  check("思想座標は10政党×5軸スライダー（エネルギー軸含む）",
    boxes.length === 10 &&
    [...boxes].every((b) => b.querySelectorAll(".ideology-row").length === 5) &&
    d.querySelector("#ideology-sliders").textContent.includes("エネルギー") &&
    d.querySelector("#ideology-sliders").textContent.includes("原発推進") &&
    d.querySelector("#ideology-sliders").textContent.includes("脱原発"));
  check("移転率の例が表示される（民主→未来 約53%）",
    /民主党→日本未来の党の移転率は約53%/.test(
      d.querySelector("#transfer-example").textContent),
    `(${d.querySelector("#transfer-example").textContent.slice(0, 40)}…)`);
  // エネルギー軸スライダーを動かすと例の移転率が変わる
  const energy = boxes[5].querySelectorAll("input[type=range]")[4]; // 日本未来の党
  energy.value = "0";
  energy.dispatchEvent(new w.Event("input", { bubbles: true }));
  check("エネルギー軸の調整で移転率の例が更新される",
    !/約53%/.test(d.querySelector("#transfer-example").textContent),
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

// ---- 旧設定（version 7・思想座標4軸）の読み込み ----
{
  const legacy = {
    version: 7,
    ideologyCoords: { dpj: [2, 1, -1, 1], mirai: [4, 3, -4, 3] }
  };
  const w = load("http://localhost/", legacy);
  tab(w, "support");
  const boxes = w.document.querySelectorAll("#ideology-sliders .ideology-party");
  const dpjEnergy = boxes[1].querySelectorAll("input[type=range]")[4].value;
  const miraiEnergy = boxes[5].querySelectorAll("input[type=range]")[4].value;
  check("旧4軸設定はエネルギー軸に初期値（民主0・未来+5）を補って読み込まれる",
    dpjEnergy === "0" && miraiEnergy === "5",
    `(民主${dpjEnergy}・未来${miraiEnergy})`);
  const saved = JSON.parse(w.localStorage.getItem("rep2012-settings-v2"));
  check("保存し直すと version 9・5軸座標になる",
    saved.version === 9 && saved.ideologyCoords.mirai.length === 5 &&
    saved.ideologyCoords.mirai[4] === 5);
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

console.log(ok ? "\n画面スモーク検証: 全項目OK" : "\n画面スモーク検証: NGあり");
process.exit(ok ? 0 : 1);
