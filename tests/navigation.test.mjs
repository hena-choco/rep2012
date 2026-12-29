// ナビゲーション再編（9項目→7項目）と画面統合の検証
// 実行: node tests/navigation.test.mjs
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/style.css", import.meta.url), "utf8");

let ok = true;
function check(label, cond, extra = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"}${extra ? " " + extra : ""}`);
  if (!cond) ok = false;
}

// ナビは7項目で、指定の順序・名称どおり
const nav = [...html.matchAll(/<button data-screen="([^"]+)"[^>]*>([^<]+)<\/button>/g)]
  .map((m) => [m[1], m[2]]);
check("ナビ7項目（内閣編成→候補者調整→比例名簿→支持率・政策→開票→首班指名→議員データ）",
  JSON.stringify(nav) === JSON.stringify([
    ["cabinet-pre", "内閣編成"], ["candidates", "候補者調整"],
    ["prlists", "比例名簿"], ["support", "支持率・政策"],
    ["counting", "開票"], ["pm", "首班指名"], ["members", "議員データ"]
  ]), `(${nav.map((n) => n[1]).join(",")})`);

// 画面セクションも7つで、議員データが末尾。旧画面は残っていない
const sections = [...html.matchAll(/<section id="screen-([^"]+)"/g)].map((m) => m[1]);
check("画面セクション7つ・議員データは末尾・旧results/formation画面なし",
  JSON.stringify(sections) === JSON.stringify(
    ["cabinet-pre", "candidates", "prlists", "support", "counting", "pm", "members"]));

// 開票画面: 速報／結果の切り替えと、既存の開票エンジン要素・結果要素を内包
check("開票画面に速報／結果の切り替えボタンがある",
  html.includes('id="counting-view-live"') && html.includes('id="counting-view-results"') &&
  html.includes('id="counting-live"') && html.includes('id="counting-results"'));
check("開票画面に既存の速報要素（マップ・テロップ・議席ボード）と結果要素が残っている",
  ["counting-map", "ticker", "counting-board", "counting-pr", "counting-to-results",
   "seat-board", "block-results", "district-results", "run-election"]
    .every((id) => html.includes(`id="${id}"`)));

// 首班指名画面: 首班指名選挙（上段）→組閣（下段）の2段構成
check("首班指名画面は首班指名選挙→組閣の2段構成（組閣段は初期非表示）",
  html.includes('id="pm-stage"') && html.includes('id="pm-vote"') &&
  html.includes('<div id="formation-stage" class="hidden">') &&
  html.includes('id="cabinet-posts"') &&
  html.indexOf('id="pm-stage"') < html.indexOf('id="formation-stage"'));

// 支持率・政策画面: 2017年版型の3セクション分離と短い説明
check("支持率・政策画面は支持率／固定票・浮動票／思想座標の3セクション",
  html.includes('id="sliders"') && html.includes('id="fixed-vote-sliders"') &&
  html.includes('id="ideology-sliders"') && html.includes('id="transfer-example"') &&
  html.includes("<h3>政党支持率</h3>") && html.includes("<h3>固定票・浮動票（仮定値）</h3>") &&
  html.includes("<h3>思想座標（公約に基づく暫定評価）</h3>"));
check("支持率・政策画面の説明は短縮され、仮定・暫定評価の明記がある",
  html.includes("初期値は仮定です。自由に変更できます。") &&
  html.includes("初期値は暫定評価です。自由に変更できます。"));

// 遷移・ディープリンク互換（旧画面名 #results / #formation）
check("旧画面名のディープリンク（#results→開票結果表示、#formation→組閣段）を受け付ける",
  app.includes('name === "results"') && app.includes('opts.countingView = "results"') &&
  app.includes('name === "formation"') && app.includes("opts.formation = true") &&
  app.includes("applyHashScreen"));
check("開票終了後に結果表示へつなげる（自動遷移＋最終結果ボタン）",
  app.includes("countingAutoTimer") && app.includes('setCountingView("results")'));
check("組閣段は首班指名の結果から開く（unlockFormation）",
  app.includes("function unlockFormation") && app.includes("formationUnlocked"));
check("設定はversion 13（思想座標4軸・票の自動配分・首班指名の参院議員指名・同名別人のID併記、旧設定は移行）",
  app.includes("version: 13") && app.includes("pmVoteIds: state.pmVoteIds") && app.includes("sanitizeIdeologyCoords") &&
  html.includes("4軸座標") &&
  app.includes("settingsVersion < 9") &&
  app.includes("voteAllocations") &&
  app.includes("sanitizeVoteAllocations(c.voteAllocations, c.voteTransfers)"));
check("票の配分UIは自動配分内訳＋配分先ごとのスライダー（譲る相手選択は廃止）",
  app.includes("allocationRowHtml") &&
  app.includes("data-allocation-to") &&
  app.includes("自動配分に戻す") &&
  app.includes("棄権・白票") &&
  !app.includes("data-transfer-to") &&
  !html.includes("票を譲る相手") &&
  html.includes("票の配分"));
check("自動配分は合計80%まで・手動配分は合計100%までの説明がある",
  html.includes("自動配分は合計80%まで、残りは棄権・白票") &&
  html.includes("手動では合計100%まで配分できます") &&
  app.includes("自動配分は合計80%まで、残りは棄権・白票です") &&
  app.includes("合計100%まで配分できます"));
check("組閣は自動提案の初期配置＋根拠表示＋空欄／再適用ボタン",
  app.includes("suggestFormationCabinet") &&
  app.includes("初期配置は自動提案です") &&
  app.includes('id="clear-formation"') &&
  app.includes('id="reapply-formation"') &&
  app.includes("basisLabel"));
// 議員ピッカーは該当者全員を表示する（先頭200人の上限があると氏名順の
// 後半の議員が検索なしでは選択できず、他党候補を選べないように見える）。
// 絞り込み初期値は全政党・全会派、首班指名・決選とも衆院当選議員＋参院議員全員がプール。
check("議員ピッカーに表示上限がなく、絞り込み初期値は全政党・全会派",
  !app.includes("rows.slice(0, 200)") &&
  !app.includes("先頭200人を表示") &&
  app.includes("var shown = rows;") &&
  app.includes('document.getElementById("picker-party").value = "";') &&
  app.includes('document.getElementById("picker-caucus").value = "";') &&
  html.includes('<option value="">全政党</option>') &&
  html.includes('<option value="">全会派</option>'));
check("首班指名・決選投票のピッカーは衆院当選議員＋参院議員全員（nominees）をプールにする",
  (app.match(/pool: nominees,/g) || []).length === 2 &&
  app.includes("function nomineeMembers(result)") &&
  app.includes("data-pick-pm-vote") && app.includes("data-pick-pm-runoff"));
check("思想座標スライダーは4軸分を描画する（IDEOLOGY_AXES駆動）",
  app.includes("engine.IDEOLOGY_AXES.forEach") &&
  app.includes("ideology-party") && css.includes(".ideology-row"));

console.log(ok ? "\nナビゲーション検証: 全項目OK" : "\nナビゲーション検証: NGあり");
process.exit(ok ? 0 : 1);
