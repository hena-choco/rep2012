/* 衆議院議員選挙シミュレーター2012 UI */
(function () {
  "use strict";
  var data = window.SIM_DATA;
  var engine = window.SimEngine;
  var GROUPS = engine.DISPLAY_GROUPS;
  var groupById = {};
  GROUPS.forEach(function (g) { groupById[g.id] = g; });

  var PARTY_CODES = [
    ["ldp", "自民党"], ["dpj", "民主党"], ["ishin", "維新の会"], ["komei", "公明党"],
    ["your", "みんなの党"], ["mirai", "日本未来の党"], ["sdp", "社民党"], ["jcp", "共産党"],
    ["daichi", "新党大地"], ["pnp", "国民新党"], ["other", "諸派"], ["ind", "無所属"]
  ];
  var MEMBER_PARTY_GROUP = {
    "自由民主党": "ldp", "民主党": "dpj", "日本維新の会": "ishin", "太陽の党": "ishin",
    "公明党": "komei", "みんなの党": "your",
    "国民の生活が第一": "mirai", "減税日本": "mirai", "新党きづな": "mirai",
    "社会民主党": "sdp", "沖縄社会大衆党": "sdp", "日本共産党": "jcp",
    "新党大地・真民主": "daichi", "国民新党": "pnp",
    "新党日本": "shoha", "新党改革": "shoha", "改革の志士": "shoha",
    "たちあがれ日本": "shoha", "無所属": "ind"
  };

  var state = {
    selectedParty: "dpj",
    support: {},        // groupId -> スライダー値（支持率%）
    supportRef: {},     // groupId -> 基準支持率
    withdrawn: {},
    placement: {},      // candidateId -> districtId
    partyOverrides: {}, // candidateId -> partyCode
    extraCandidates: [],// 新規擁立
    prDisabled: {},     // candidateId -> true（比例名簿無効）
    prOrder: {},        // "blockId|partyCode" -> [candidateId]
    swapSource: null,   // 入れ替え元 candidateId
    moveSource: null,   // 移動元 candidateId
    result: null,
    coalition: { dpj: true, pnp: true },
    preCabinet: null,   // 解散前の内閣編成 [{post, member}]
    cabinet: null       // 開票後の組閣 [{post, member}]
  };

  // 支持率の初期値: NHK支持率。ない政党は史実比例得票率を基準値とする
  GROUPS.forEach(function (g) {
    var ref = data.support.reference[g.id];
    if (typeof ref !== "number") {
      ref = g.id === "shoha"
        ? (data.support.calibratedPrShare.hrp + data.support.calibratedPrShare.kaikaku)
        : g.id === "ind" ? 1.69
        : data.support.calibratedPrShare[g.id] || 0.1;
    }
    state.supportRef[g.id] = ref;
    state.support[g.id] = ref;
  });

  function supportFactors() {
    var f = {};
    GROUPS.forEach(function (g) {
      var ref = state.supportRef[g.id];
      f[g.id] = ref > 0 ? state.support[g.id] / ref : 1;
    });
    return f;
  }

  // ---- 設定の保存・書き出し・読み込み ----
  var SETTINGS_KEY = "rep2012-settings-v1";
  function collectSettings() {
    return {
      version: 1, selectedParty: state.selectedParty, support: state.support,
      withdrawn: state.withdrawn, placement: state.placement,
      partyOverrides: state.partyOverrides, extraCandidates: state.extraCandidates,
      prDisabled: state.prDisabled, prOrder: state.prOrder,
      coalition: state.coalition, preCabinet: state.preCabinet, cabinet: state.cabinet
    };
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(collectSettings())); } catch (e) {}
  }
  function applySettings(c) {
    if (!c || typeof c !== "object") throw new Error("設定形式が不正です");
    if (c.selectedParty && groupById[c.selectedParty]) state.selectedParty = c.selectedParty;
    if (c.support) GROUPS.forEach(function (g) {
      if (typeof c.support[g.id] === "number") state.support[g.id] = c.support[g.id];
    });
    state.withdrawn = c.withdrawn || {};
    state.placement = c.placement || {};
    state.partyOverrides = c.partyOverrides || {};
    state.extraCandidates = Array.isArray(c.extraCandidates) ? c.extraCandidates : [];
    state.prDisabled = c.prDisabled || {};
    state.prOrder = c.prOrder || {};
    state.coalition = c.coalition || { dpj: true, pnp: true };
    state.preCabinet = c.preCabinet || null;
    state.cabinet = c.cabinet || null;
    state.swapSource = null; state.moveSource = null; state.result = null;
    rebuildCandHome();
    renderSliders(); renderCandidates(); renderPrLists();
    document.querySelectorAll("#party-grid .party-card").forEach(function (card, i) {
      card.classList.toggle("selected", GROUPS[i].id === state.selectedParty);
    });
    document.getElementById("selected-party-note").textContent =
      "操作政党: " + groupById[state.selectedParty].name + "（支持率・候補者調整は全政党分を変更できます）";
    saveSettings();
  }
  function bindSettings() {
    document.getElementById("export-settings").addEventListener("click", function () {
      var blob = new Blob([JSON.stringify(collectSettings(), null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "rep2012-settings.json";
      a.click();
      URL.revokeObjectURL(a.href);
      document.getElementById("settings-note").textContent = "設定を書き出しました";
    });
    document.getElementById("import-settings").addEventListener("change", function (e) {
      var file = e.target.files[0];
      if (!file) return;
      file.text().then(function (text) {
        applySettings(JSON.parse(text));
        document.getElementById("settings-note").textContent = "設定を読み込みました";
      }).catch(function (err) {
        document.getElementById("settings-note").textContent = "読み込み失敗: " + err.message;
      });
      e.target.value = "";
    });
    document.getElementById("reset-all").addEventListener("click", function () {
      try { localStorage.removeItem(SETTINGS_KEY); } catch (e) {}
      GROUPS.forEach(function (g) { state.support[g.id] = state.supportRef[g.id]; });
      applySettings({ selectedParty: "dpj", coalition: { dpj: true, pnp: true } });
      document.getElementById("settings-note").textContent = "すべての設定をリセットしました";
    });
    // 自動保存: 主要操作の後に呼ぶ代わりに、変更を定期チェックする
    var last = "";
    setInterval(function () {
      var cur = JSON.stringify(collectSettings());
      if (cur !== last) { last = cur; saveSettings(); }
    }, 1500);
    // 前回設定の復元
    try {
      var saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) applySettings(JSON.parse(saved));
    } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function partyTag(party) {
    var g = groupById[engine.PARTY_TO_GROUP[party] || "shoha"];
    return '<span class="party-tag" style="background:' + g.color + '">' + esc(g.name) + "</span>";
  }

  // ---- タブ ----
  document.querySelectorAll("#tabs button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      document.querySelectorAll(".screen").forEach(function (s) { s.classList.remove("active"); });
      document.getElementById("screen-" + btn.dataset.screen).classList.add("active");
      if (btn.dataset.screen === "counting") initCounting();
      if (btn.dataset.screen === "results") renderResults();
      if (btn.dataset.screen === "cabinet") renderCabinet();
      if (btn.dataset.screen === "prlists") renderPrLists();
      if (btn.dataset.screen === "members") renderMembers();
    });
  });

  // ---- 政党選択 ----
  var grid = document.getElementById("party-grid");
  GROUPS.forEach(function (g) {
    var b = document.createElement("button");
    b.className = "party-card" + (g.id === state.selectedParty ? " selected" : "");
    b.innerHTML = '<span class="swatch" style="background:' + g.color + '"></span>' + esc(g.name);
    b.addEventListener("click", function () {
      state.selectedParty = g.id;
      grid.querySelectorAll(".party-card").forEach(function (c) { c.classList.remove("selected"); });
      b.classList.add("selected");
      document.getElementById("selected-party-note").textContent =
        "操作政党: " + g.name + "（支持率・候補者調整は全政党分を変更できます）";
    });
    grid.appendChild(b);
  });
  document.getElementById("selected-party-note").textContent =
    "操作政党: " + groupById[state.selectedParty].name + "（支持率・候補者調整は全政党分を変更できます）";

  // ---- 支持率スライダー ----
  function renderSliders() {
    var wrap = document.getElementById("sliders");
    wrap.innerHTML = "";
    GROUPS.forEach(function (g) {
      var row = document.createElement("div");
      row.className = "slider-row";
      var ref = state.supportRef[g.id];
      var max = Math.max(40, ref * 3);
      row.innerHTML =
        '<span class="name"><span class="party-tag" style="background:' + g.color + '">' + esc(g.name) + "</span></span>" +
        '<input type="range" min="0" max="' + max.toFixed(1) + '" step="0.1" value="' + state.support[g.id] + '">' +
        '<span class="val"></span>';
      var input = row.querySelector("input");
      var val = row.querySelector(".val");
      function show() {
        var v = parseFloat(input.value);
        state.support[g.id] = v;
        var factor = ref > 0 ? v / ref : 1;
        val.textContent = v.toFixed(1) + "%（基準 " + ref.toFixed(1) + "% / 変化率 ×" + factor.toFixed(2) + "）";
      }
      input.addEventListener("input", show);
      show();
      wrap.appendChild(row);
    });
  }
  renderSliders();
  document.getElementById("reset-support").addEventListener("click", function () {
    GROUPS.forEach(function (g) { state.support[g.id] = state.supportRef[g.id]; });
    renderSliders();
  });

  // ---- 候補者調整 ----
  var candHome = {};   // id -> {candidate, district}
  var districtById = {};
  data.constituencies.forEach(function (d) { districtById[d.districtId] = d; });
  function rebuildCandHome() {
    candHome = {};
    data.constituencies.forEach(function (d) {
      d.candidates.forEach(function (c) { candHome[c.id] = { candidate: c, district: d }; });
    });
    state.extraCandidates.forEach(function (c) {
      var d = districtById[c.districtId];
      if (!d) return;
      candHome[c.id] = {
        candidate: { id: c.id, name: c.name, party: c.party, status: c.status || "新",
                     baseSupport: 0, dual: !!c.dual, isExtra: true, prOnly: !!c.prOnly },
        district: d
      };
    });
  }
  rebuildCandHome();
  function effParty(c) { return state.partyOverrides[c.id] || c.party; }
  var prefs = [];
  data.constituencies.forEach(function (d) {
    if (prefs.indexOf(d.prefecture) < 0) prefs.push(d.prefecture);
  });
  var prefFilter = document.getElementById("pref-filter");
  prefs.forEach(function (p) {
    var o = document.createElement("option");
    o.value = p; o.textContent = p;
    prefFilter.appendChild(o);
  });

  var candPartyFilter = document.getElementById("cand-party-filter");
  GROUPS.forEach(function (g) {
    var o = document.createElement("option");
    o.value = g.id; o.textContent = g.name;
    candPartyFilter.appendChild(o);
  });
  candPartyFilter.addEventListener("change", renderCandidates);
  (function initNewCandidateForm() {
    var partySel = document.getElementById("new-cand-party");
    PARTY_CODES.forEach(function (pc) {
      var o = document.createElement("option");
      o.value = pc[0]; o.textContent = pc[1];
      partySel.appendChild(o);
    });
    var distSel = document.getElementById("new-cand-district");
    data.constituencies.forEach(function (d) {
      var o = document.createElement("option");
      o.value = d.districtId; o.textContent = d.districtName;
      distSel.appendChild(o);
    });
    document.getElementById("add-candidate").addEventListener("click", function () {
      var name = document.getElementById("new-cand-name").value.trim();
      if (!name) { alert("候補者名を入力してください"); return; }
      var districtId = distSel.value;
      var id = "extra-" + Date.now().toString(36) + "-" +
        Math.floor(Math.random() * 1e6).toString(36);
      state.extraCandidates.push({
        id: id, name: name, party: partySel.value,
        status: document.getElementById("new-cand-status").value,
        districtId: districtId,
        dual: document.getElementById("new-cand-dual").checked,
        prOnly: document.getElementById("new-cand-pronly").checked,
        prBlock: districtById[districtId].proportionalBlock,
        prRank: parseInt(document.getElementById("new-cand-rank").value, 10) || 1
      });
      document.getElementById("new-cand-name").value = "";
      rebuildCandHome();
      renderCandidates(); renderPrLists(); saveSettings();
    });
  })();

  function currentDistrictOf(id) {
    return state.placement[id] || candHome[id].district.districtId;
  }

  function renderCandidates() {
    var q = document.getElementById("district-search").value.trim();
    var pref = prefFilter.value;
    var partyFilter = candPartyFilter.value;
    var wrap = document.getElementById("district-list");
    wrap.innerHTML = "";
    // 配置後の選挙区 -> 候補者
    var byDistrict = {};
    Object.keys(candHome).forEach(function (id) {
      var did = currentDistrictOf(id);
      (byDistrict[did] = byDistrict[did] || []).push(candHome[id].candidate);
    });
    var shown = 0;
    data.constituencies.forEach(function (d) {
      if (pref && d.prefecture !== pref) return;
      var cands = (byDistrict[d.districtId] || []).slice().sort(function (a, b) {
        return b.baseSupport - a.baseSupport;
      });
      if (partyFilter) cands = cands.filter(function (c) {
        return (engine.PARTY_TO_GROUP[effParty(c)] || "shoha") === partyFilter;
      });
      if ((q || partyFilter) && !cands.length) return;
      if (q && d.districtName.indexOf(q) < 0 &&
          !cands.some(function (c) { return c.name.indexOf(q) >= 0; })) return;
      shown++;
      var div = document.createElement("div");
      div.className = "district";
      var html = "<h4>" + esc(d.districtName) +
        (state.moveSource && currentDistrictOf(state.moveSource) !== d.districtId
          ? ' <button data-move-here="' + d.districtId + '">移動中の候補者をここへ移す</button>' : "") +
        "</h4>";
      cands.forEach(function (c) {
        var p = data.profiles[c.id] || {};
        var withdrawn = !!state.withdrawn[c.id];
        var moved = currentDistrictOf(c.id) !== candHome[c.id].district.districtId;
        var partyOptions = PARTY_CODES.map(function (pc) {
          return '<option value="' + pc[0] + '"' +
            (effParty(c) === pc[0] ? " selected" : "") + ">" + pc[1] + "</option>";
        }).join("");
        html += '<div class="cand-row' + (withdrawn ? " withdrawn" : "") + '">' +
          '<label class="switch" title="出馬／不出馬の切り替え">' +
          '<input type="checkbox" data-run-toggle="' + c.id + '"' + (withdrawn ? "" : " checked") + ">" +
          '<span class="switch-label">' + (withdrawn ? "不出馬" : "出馬") + "</span></label>" +
          partyTag(effParty(c)) +
          '<button class="cand-name" data-profile="' + c.id + '">' + esc(c.name) + "</button>" +
          '<span class="meta">' + esc(c.status || "") +
          (typeof p.houseWins === "number" ? "・当選" + p.houseWins + "回" : "") +
          (c.dual ? "・比例重複" : "") + (c.prOnly ? "・比例単独" : "") +
          (c.isExtra ? "・新規擁立" : "・史実得票率" + c.baseSupport.toFixed(1) + "%") +
          (moved ? "・" + esc(candHome[c.id].district.districtName) + "から移動" : "") +
          "</span>" +
          '<span class="ops">' +
          '<select data-party-change="' + c.id + '" title="所属政党の変更">' + partyOptions + "</select>" +
          '<button data-withdraw="' + c.id + '">' + (withdrawn ? "復帰" : "撤退") + "</button>" +
          '<button data-move="' + c.id + '">' +
          (state.moveSource === c.id ? "移動取消" : "移動") + "</button>" +
          '<button data-swap="' + c.id + '">' +
          (state.swapSource === c.id ? "入れ替え取消" : state.swapSource ? "ここへ入れ替え" : "入れ替え") +
          "</button>" +
          (c.isExtra ? '<button data-delete-extra="' + c.id + '">擁立取消</button>' : "") +
          "</span></div>";
      });
      div.innerHTML = html;
      wrap.appendChild(div);
    });
    var nWithdrawn = Object.keys(state.withdrawn).filter(function (k) { return state.withdrawn[k]; }).length;
    var nMoved = Object.keys(state.placement).length;
    document.getElementById("adjust-note").textContent =
      "表示 " + shown + "選挙区 / 不出馬 " + nWithdrawn + "人 / 移動済み " + nMoved +
      "人 / 新規擁立 " + state.extraCandidates.length + "人（全政党分を編集可能）";
    var banner = document.getElementById("swap-banner");
    if (state.moveSource && candHome[state.moveSource]) {
      var mv = candHome[state.moveSource].candidate;
      banner.classList.remove("hidden");
      banner.textContent = "移動中: " + mv.name + "（" +
        districtById[currentDistrictOf(mv.id)].districtName +
        "）。移動先の選挙区見出しの「移動中の候補者をここへ移す」を押してください。";
    } else if (state.swapSource) {
      var src = candHome[state.swapSource].candidate;
      banner.classList.remove("hidden");
      banner.textContent = "入れ替え元: " + src.name + "（" +
        districtById[currentDistrictOf(src.id)].districtName +
        "）。入れ替え先の候補者の「ここへ入れ替え」を押してください。";
    } else {
      banner.classList.add("hidden");
    }
    bindCandidateButtons(wrap);
  }

  function bindCandidateButtons(wrap) {
    wrap.querySelectorAll("[data-run-toggle]").forEach(function (b) {
      b.addEventListener("change", function () {
        if (b.checked) delete state.withdrawn[b.dataset.runToggle];
        else state.withdrawn[b.dataset.runToggle] = true;
        renderCandidates(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-party-change]").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var id = sel.dataset.partyChange;
        var orig = candHome[id] ? candHome[id].candidate.party : null;
        if (sel.value === orig) delete state.partyOverrides[id];
        else state.partyOverrides[id] = sel.value;
        renderCandidates(); renderPrLists(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-move]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.moveSource = state.moveSource === b.dataset.move ? null : b.dataset.move;
        state.swapSource = null;
        renderCandidates();
      });
    });
    wrap.querySelectorAll("[data-move-here]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!state.moveSource) return;
        var id = state.moveSource;
        state.placement[id] = b.dataset.moveHere;
        if (state.placement[id] === candHome[id].district.districtId) delete state.placement[id];
        state.moveSource = null;
        renderCandidates(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-delete-extra]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.dataset.deleteExtra;
        state.extraCandidates = state.extraCandidates.filter(function (c) { return c.id !== id; });
        delete state.withdrawn[id]; delete state.placement[id];
        delete state.partyOverrides[id]; delete state.prDisabled[id];
        rebuildCandHome();
        renderCandidates(); renderPrLists(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-profile]").forEach(function (b) {
      b.addEventListener("click", function () { showProfile(b.dataset.profile); });
    });
    wrap.querySelectorAll("[data-withdraw]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.dataset.withdraw;
        if (state.withdrawn[id]) delete state.withdrawn[id];
        else state.withdrawn[id] = true;
        renderCandidates();
      });
    });
    wrap.querySelectorAll("[data-swap]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.dataset.swap;
        if (!state.swapSource) {
          state.swapSource = id;
        } else if (state.swapSource === id) {
          state.swapSource = null;
        } else {
          var a = state.swapSource, bId = id;
          var da = currentDistrictOf(a), db = currentDistrictOf(bId);
          state.placement[a] = db;
          state.placement[bId] = da;
          if (state.placement[a] === candHome[a].district.districtId) delete state.placement[a];
          if (state.placement[bId] === candHome[bId].district.districtId) delete state.placement[bId];
          state.swapSource = null;
        }
        renderCandidates();
      });
    });
  }
  document.getElementById("district-search").addEventListener("input", renderCandidates);
  prefFilter.addEventListener("change", renderCandidates);
  document.getElementById("reset-candidates").addEventListener("click", function () {
    state.withdrawn = {}; state.placement = {}; state.partyOverrides = {};
    state.extraCandidates = []; state.swapSource = null; state.moveSource = null;
    rebuildCandHome();
    renderCandidates(); renderPrLists(); saveSettings();
  });
  renderCandidates();

  // ---- プロフィール ----
  var POLICY_Q = ["憲法改正", "集団的自衛権", "財政出動", "消費税引き上げ", "原発再開"];
  function showProfile(id) {
    var p = data.profiles[id];
    if (!p && candHome[id]) {
      var c = candHome[id].candidate;
      p = { name: c.name, partyName: (PARTY_CODES.filter(function (pc) {
              return pc[0] === effParty(c); })[0] || [])[1] || effParty(c),
            districtName: districtById[currentDistrictOf(id)].districtName,
            dual: c.dual, status: c.status, career: "新規擁立候補" };
    }
    if (!p) return;
    var html = "<h3>" + esc(p.name) + (p.reading ? "（" + esc(p.reading) + "）" : "") + "</h3><dl>";
    html += "<dt>政党</dt><dd>" + esc(p.partyName || "") + "</dd>";
    if (p.districtName) html += "<dt>選挙区</dt><dd>" + esc(p.districtName) + (p.dual ? "（比例重複）" : "") + "</dd>";
    html += "<dt>新・前・元 / 当選回数</dt><dd>" + esc(p.status || "—") + " / " +
      (typeof p.houseWins === "number" ? p.houseWins + "回（2012年当選分を含む表示）" : "—") + "</dd>";
    if (p.age) html += "<dt>年齢</dt><dd>" + p.age + "歳</dd>";
    if (p.career) html += "<dt>略歴</dt><dd>" + esc(p.career) + "</dd>";
    if (p.education) html += "<dt>学歴</dt><dd>" + esc(p.education) + "</dd>";
    if (p.localExperience && p.localExperience.length)
      html += "<dt>地方経験</dt><dd>" + esc(p.localExperience.join("・")) + "</dd>";
    if (p.recommendation) html += "<dt>推薦・支持</dt><dd>" + esc(p.recommendation) + "</dd>";
    if (p.policy) {
      html += "<dt>政策スタンス（朝日・東大谷口研究室調査）</dt><dd>" +
        p.policy.map(function (a, i) { return POLICY_Q[i] + ": " + esc(a); }).join("<br>") + "</dd>";
    }
    html += "</dl>";
    document.getElementById("profile-body").innerHTML = html;
    document.getElementById("profile-modal").classList.remove("hidden");
  }
  document.getElementById("profile-close").addEventListener("click", function () {
    document.getElementById("profile-modal").classList.add("hidden");
  });
  document.getElementById("profile-modal").addEventListener("click", function (e) {
    if (e.target === this) this.classList.add("hidden");
  });

  // ---- 開票結果 ----
  function runSimulation() {
    state.result = engine.simulate(data, {
      supportFactors: supportFactors(),
      withdrawn: state.withdrawn,
      placement: state.placement,
      partyOverrides: state.partyOverrides,
      extraCandidates: state.extraCandidates,
      prDisabled: state.prDisabled,
      prOrder: state.prOrder
    });
    return state.result;
  }
  function renderResults() {
    var r = runSimulation();
    var maxTotal = Math.max.apply(null, GROUPS.map(function (g) { return r.tally[g.id].total; }).concat([1]));
    var html = "<table><tr><th>政党</th><th class='num'>小選挙区</th><th class='num'>比例</th><th class='num'>合計</th><th></th></tr>";
    GROUPS.slice().sort(function (a, b) { return r.tally[b.id].total - r.tally[a.id].total; })
      .forEach(function (g) {
        var t = r.tally[g.id];
        html += "<tr><td>" + partyTag(g.id) + "</td><td class='num'>" + t.smd +
          "</td><td class='num'>" + t.pr + "</td><td class='num'><strong>" + t.total + "</strong></td>" +
          "<td style='width:40%'><div class='seat-bar' style='background:" + g.color +
          ";width:" + (t.total / maxTotal * 100) + "%'></div></td></tr>";
      });
    html += "</table><p>過半数 241議席 / 3分の2 320議席</p>";
    document.getElementById("seat-board").innerHTML = html;

    var bh = "<table><tr><th>ブロック</th><th class='num'>定数</th><th>政党別議席（得票率）</th></tr>";
    r.blockResults.forEach(function (br) {
      var parts = Object.keys(br.partyResults)
        .filter(function (p) { return br.partyResults[p].seats > 0; })
        .sort(function (a, b) { return br.partyResults[b].seats - br.partyResults[a].seats; })
        .map(function (p) {
          var pr = br.partyResults[p];
          var names = pr.winners.map(function (e) {
            return '<button class="cand-name" data-profile="' + e.candidateId + '">' + esc(e.name) + "</button>";
          }).join("、");
          return partyTag(p) + " " + pr.seats + "議席（" + pr.votesShare.toFixed(1) + "%）: " + names;
        }).join("<br>");
      bh += "<tr><td>" + esc(br.block.name) + "</td><td class='num'>" + br.block.seats +
        "</td><td>" + parts + "</td></tr>";
    });
    bh += "</table>";
    var blockWrap = document.getElementById("block-results");
    blockWrap.innerHTML = bh;
    bindCandidateButtons(blockWrap);

    renderDistrictResults();
  }
  function renderDistrictResults() {
    if (!state.result) return;
    var q = document.getElementById("result-search").value.trim();
    var html = "<table><tr><th>選挙区</th><th>当選者</th><th>政党</th><th class='num'>予測得票率</th><th>次点</th><th class='num'>惜敗率</th></tr>";
    state.result.districtResults.forEach(function (dr) {
      var w = dr.winner;
      if (!w) return;
      if (q && dr.district.districtName.indexOf(q) < 0 && w.name.indexOf(q) < 0) return;
      var second = dr.rows[1];
      html += "<tr><td>" + esc(dr.district.districtName) + "</td>" +
        '<td><button class="cand-name" data-profile="' + w.id + '">' + esc(w.name) + "</button></td>" +
        "<td>" + partyTag(w.party) + "</td>" +
        "<td class='num'>" + dr.rows[0].share.toFixed(1) + "%</td>" +
        "<td>" + (second ? esc(second.candidate.name) : "—") + "</td>" +
        "<td class='num'>" + (second ? (second.share / dr.rows[0].share * 100).toFixed(1) + "%" : "—") + "</td></tr>";
    });
    html += "</table>";
    var wrap = document.getElementById("district-results");
    wrap.innerHTML = html;
    bindCandidateButtons(wrap);
  }
  document.getElementById("run-election").addEventListener("click", renderResults);
  document.getElementById("result-search").addEventListener("input", renderDistrictResults);


  // ---- 比例名簿編集（全ブロック・全政党） ----
  var prBlockFilter = document.getElementById("pr-block-filter");
  var prPartyFilter = document.getElementById("pr-party-filter");
  data.blocks.forEach(function (b) {
    var o = document.createElement("option");
    o.value = b.id; o.textContent = b.name + "ブロック（定数" + b.seats + "）";
    prBlockFilter.appendChild(o);
  });
  (function () {
    var all = document.createElement("option");
    all.value = ""; all.textContent = "全政党";
    prPartyFilter.appendChild(all);
    PARTY_CODES.forEach(function (pc) {
      var o = document.createElement("option");
      o.value = pc[0]; o.textContent = pc[1];
      prPartyFilter.appendChild(o);
    });
    // 諸派の内訳政党も選べるようにする
    [["hrp", "幸福実現党"], ["kaikaku", "新党改革"], ["nippon", "新党日本"]].forEach(function (pc) {
      var o = document.createElement("option");
      o.value = pc[0]; o.textContent = pc[1] + "（諸派）";
      prPartyFilter.appendChild(o);
    });
  })();

  // 現在の名簿（史実名簿＋新規擁立、編集順序を反映）
  function currentPrList(blockId, party) {
    var entries = ((data.proportionalLists[blockId] || {})[party] || []).slice();
    state.extraCandidates.forEach(function (c) {
      if (!c.dual && !c.prOnly) return;
      var b = c.prBlock || (districtById[c.districtId] || {}).proportionalBlock;
      if (b !== blockId) return;
      if ((state.partyOverrides[c.id] || c.party) !== party) return;
      entries.push({ name: c.name, rank: c.prRank || 999, candidateId: c.id,
                     dual: !!c.dual, status: c.status || "新", isExtra: true });
    });
    var order = state.prOrder[blockId + "|" + party];
    entries.sort(function (a, b2) {
      if (order) {
        var ia = order.indexOf(a.candidateId), ib = order.indexOf(b2.candidateId);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
      }
      if (a.rank !== b2.rank) return a.rank - b2.rank;
      return String(a.name).localeCompare(String(b2.name), "ja");
    });
    return entries;
  }
  function setPrOrder(blockId, party, entries) {
    state.prOrder[blockId + "|" + party] = entries.map(function (e) { return e.candidateId; });
  }

  function renderPrLists() {
    var wrap = document.getElementById("pr-list");
    if (!wrap) return;
    var blockId = prBlockFilter.value || data.blocks[0].id;
    var partyFilter = prPartyFilter.value;
    var q = document.getElementById("pr-search").value.trim();
    var lists = data.proportionalLists[blockId] || {};
    var parties = Object.keys(lists);
    state.extraCandidates.forEach(function (c) {
      var b = c.prBlock || (districtById[c.districtId] || {}).proportionalBlock;
      var party = state.partyOverrides[c.id] || c.party;
      if (b === blockId && parties.indexOf(party) < 0) parties.push(party);
    });
    parties.sort(function (a, b2) {
      return (lists[b2] || []).length - (lists[a] || []).length;
    });
    wrap.innerHTML = "";
    var shown = 0, disabled = 0;
    parties.forEach(function (party) {
      if (partyFilter && party !== partyFilter) return;
      var entries = currentPrList(blockId, party);
      var visible = entries.filter(function (e) { return !q || e.name.indexOf(q) >= 0; });
      if (!visible.length) return;
      shown += visible.length;
      var div = document.createElement("div");
      div.className = "district";
      var html = "<h4>" + partyTag(party) + " 名簿 " + entries.length + "人</h4>";
      visible.forEach(function (e) {
        var idx = entries.indexOf(e);
        var off = !!state.prDisabled[e.candidateId];
        if (off) disabled++;
        var home = candHome[e.candidateId];
        html += '<div class="cand-row' + (off ? " withdrawn" : "") + '">' +
          '<label class="switch" title="比例名簿の有効／無効">' +
          '<input type="checkbox" data-pr-toggle="' + e.candidateId + '"' + (off ? "" : " checked") + ">" +
          '<span class="switch-label">' + (off ? "無効" : "有効") + "</span></label>" +
          '<span class="meta">順位</span>' +
          '<input type="number" min="1" value="' + (idx + 1) + '" style="width:4em" ' +
          'data-pr-rank="' + e.candidateId + '" data-pr-block="' + blockId +
          '" data-pr-party="' + party + '">' +
          '<button class="cand-name" data-profile="' + e.candidateId + '">' + esc(e.name) + "</button>" +
          '<span class="meta">' + esc(e.status || "") +
          (e.dual ? "・比例重複" + (home ? "（" + esc(districtById[currentDistrictOf(e.candidateId)].districtName) + "）" : "") : "・比例単独") +
          "・史実順位" + e.rank + (e.isExtra ? "・新規擁立" : "") + "</span>" +
          '<span class="ops">' +
          '<button data-pr-up="' + e.candidateId + '" data-pr-block="' + blockId +
          '" data-pr-party="' + party + '">↑</button>' +
          '<button data-pr-down="' + e.candidateId + '" data-pr-block="' + blockId +
          '" data-pr-party="' + party + '">↓</button></span></div>';
      });
      div.innerHTML = html;
      wrap.appendChild(div);
    });
    document.getElementById("pr-note").textContent =
      "表示 " + shown + "人 / 名簿無効 " + disabled + "人（全政党分を編集可能）";
    bindCandidateButtons(wrap);
    wrap.querySelectorAll("[data-pr-toggle]").forEach(function (b) {
      b.addEventListener("change", function () {
        if (b.checked) delete state.prDisabled[b.dataset.prToggle];
        else state.prDisabled[b.dataset.prToggle] = true;
        renderPrLists(); saveSettings();
      });
    });
    function movePr(btn, delta) {
      var entries = currentPrList(btn.dataset.prBlock, btn.dataset.prParty);
      var id = btn.dataset.prUp || btn.dataset.prDown;
      var idx = entries.findIndex(function (e) { return e.candidateId === id; });
      var to = idx + delta;
      if (idx < 0 || to < 0 || to >= entries.length) return;
      var tmp = entries[idx]; entries[idx] = entries[to]; entries[to] = tmp;
      setPrOrder(btn.dataset.prBlock, btn.dataset.prParty, entries);
      renderPrLists(); saveSettings();
    }
    wrap.querySelectorAll("[data-pr-up]").forEach(function (b) {
      b.addEventListener("click", function () { movePr(b, -1); });
    });
    wrap.querySelectorAll("[data-pr-down]").forEach(function (b) {
      b.addEventListener("click", function () { movePr(b, 1); });
    });
    wrap.querySelectorAll("[data-pr-rank]").forEach(function (input) {
      input.addEventListener("change", function () {
        var entries = currentPrList(input.dataset.prBlock, input.dataset.prParty);
        var idx = entries.findIndex(function (e) { return e.candidateId === input.dataset.prRank; });
        var to = Math.max(0, Math.min(entries.length - 1, (parseInt(input.value, 10) || 1) - 1));
        if (idx < 0) return;
        var moved = entries.splice(idx, 1)[0];
        entries.splice(to, 0, moved);
        setPrOrder(input.dataset.prBlock, input.dataset.prParty, entries);
        renderPrLists(); saveSettings();
      });
    });
  }
  prBlockFilter.addEventListener("change", renderPrLists);
  prPartyFilter.addEventListener("change", renderPrLists);
  document.getElementById("pr-search").addEventListener("input", renderPrLists);
  document.getElementById("reset-pr").addEventListener("click", function () {
    state.prDisabled = {}; state.prOrder = {};
    renderPrLists(); saveSettings();
  });

  // ---- 議員データ参照（解散前衆院479人・参院242人） ----
  var memberHouse = document.getElementById("member-house");
  var memberGroupFilter = document.getElementById("member-group-filter");
  var memberPartyFilter = document.getElementById("member-party-filter");
  function refreshMemberFilters() {
    var members = memberHouse.value === "senate" ? data.senateMembers : data.houseMembers;
    var groups = [], parties = [];
    members.forEach(function (m) {
      var g = memberHouse.value === "senate" ? m.group : m.caucus;
      if (g && groups.indexOf(g) < 0) groups.push(g);
      if (m.party && parties.indexOf(m.party) < 0) parties.push(m.party);
    });
    memberGroupFilter.innerHTML = '<option value="">全会派</option>' + groups.sort().map(function (g) {
      return '<option value="' + esc(g) + '">' + esc(g) + "</option>";
    }).join("");
    memberPartyFilter.innerHTML = '<option value="">全政党</option>' + parties.sort().map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(p) + "</option>";
    }).join("");
  }
  function renderMembers() {
    var isSenate = memberHouse.value === "senate";
    var members = isSenate ? data.senateMembers : data.houseMembers;
    var q = document.getElementById("member-search").value.trim();
    var gf = memberGroupFilter.value, pf = memberPartyFilter.value;
    var rows = members.filter(function (m) {
      var g = isSenate ? m.group : m.caucus;
      if (gf && g !== gf) return false;
      if (pf && m.party !== pf) return false;
      if (q && (m.name + " " + (m.constituency || "") + " " + (m.party || "")).indexOf(q) < 0) return false;
      return true;
    });
    var html = "<table><tr><th>氏名</th><th>政党</th><th>会派</th><th>選挙区・区分</th><th>" +
      (isSenate ? "改選年" : "2012年出馬") + "</th></tr>";
    rows.forEach(function (m) {
      var groupId = MEMBER_PARTY_GROUP[m.party];
      html += "<tr><td>" +
        (m.candidateId2012
          ? '<button class="cand-name" data-profile="' + m.candidateId2012 + '">' + esc(m.name) + "</button>"
          : "<strong>" + esc(m.name) + "</strong>") +
        "</td><td>" + (groupId ? partyTag(groupId) + " " : "") + esc(m.party || "") +
        "</td><td>" + esc((isSenate ? m.group : m.caucus) || "") +
        "</td><td>" + esc(m.constituency || m.proportionalBlock || "") +
        (m.note ? '<div class="meta">' + esc(m.note) + "</div>" : "") +
        "</td><td>" + (isSenate ? esc(m.termEndYear || "") : (m.ranIn2012 ? "出馬" : "不出馬")) +
        "</td></tr>";
    });
    html += "</table>";
    var wrap = document.getElementById("member-list");
    wrap.innerHTML = html;
    bindCandidateButtons(wrap);
    document.getElementById("member-note").textContent =
      (isSenate ? "参議院" : "衆議院（解散前）") + " 表示 " + rows.length + " / " + members.length + "人";
  }
  memberHouse.addEventListener("change", function () { refreshMemberFilters(); renderMembers(); });
  memberGroupFilter.addEventListener("change", renderMembers);
  memberPartyFilter.addEventListener("change", renderMembers);
  document.getElementById("member-search").addEventListener("input", renderMembers);
  refreshMemberFilters();

  // ---- 開票速報（地図・テロップ演出）----
  var counting = window.SimCounting;
  // 都道府県タイル配置 [列, 行]（日本列島の形を近似）
  var PREF_TILES = {
    "北海道": [11, 0], "青森県": [11, 1], "岩手県": [11, 2], "宮城県": [11, 3],
    "秋田県": [10, 2], "山形県": [10, 3], "福島県": [10, 4], "茨城県": [11, 5],
    "栃木県": [10, 5], "群馬県": [9, 5], "埼玉県": [10, 6], "千葉県": [11, 6],
    "東京都": [10, 7], "神奈川県": [10, 8], "新潟県": [9, 4], "富山県": [8, 5],
    "石川県": [7, 5], "福井県": [7, 6], "山梨県": [9, 6], "長野県": [8, 6],
    "岐阜県": [8, 7], "静岡県": [9, 7], "愛知県": [8, 8], "三重県": [7, 8],
    "滋賀県": [7, 7], "京都府": [6, 7], "大阪府": [6, 8], "兵庫県": [5, 7],
    "奈良県": [6, 9], "和歌山県": [5, 9], "鳥取県": [4, 7], "島根県": [3, 7],
    "岡山県": [4, 8], "広島県": [3, 8], "山口県": [2, 8], "徳島県": [5, 10],
    "香川県": [4, 10], "愛媛県": [3, 10], "高知県": [4, 11], "福岡県": [1, 9],
    "佐賀県": [0, 9], "長崎県": [0, 10], "熊本県": [1, 10], "大分県": [2, 9],
    "宮崎県": [2, 11], "鹿児島県": [1, 11], "沖縄県": [0, 12]
  };
  var cs = null; // 開票速報の状態

  function buildCountingMap() {
    var byPref = {};
    data.constituencies.forEach(function (d) {
      (byPref[d.prefecture] = byPref[d.prefecture] || []).push(d);
    });
    var TILE = 56, GAP = 3;
    var cols = 12, rows = 13;
    var svg = '<svg viewBox="0 0 ' + (cols * (TILE + GAP)) + " " + (rows * (TILE + GAP)) +
      '" role="img" aria-label="選挙区マップ">';
    Object.keys(PREF_TILES).forEach(function (pref) {
      var pos = PREF_TILES[pref];
      var x = pos[0] * (TILE + GAP), y = pos[1] * (TILE + GAP);
      var districts = (byPref[pref] || []).slice().sort(function (a, b) { return a.number - b.number; });
      var n = districts.length;
      var gridCols = Math.ceil(Math.sqrt(n));
      var gridRows = Math.ceil(n / gridCols);
      var cellW = TILE / gridCols, cellH = (TILE - 12) / gridRows;
      svg += '<text class="pref-label" x="' + (x + 2) + '" y="' + (y + 9) + '">' +
        esc(pref.replace(/[都道府県]$/, "")) + "</text>";
      districts.forEach(function (d, i) {
        var cx = x + (i % gridCols) * cellW;
        var cy = y + 12 + Math.floor(i / gridCols) * cellH;
        svg += '<rect class="district-cell uncalled" id="cell-' + d.districtId +
          '" x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) +
          '" width="' + Math.max(cellW - 0.8, 2).toFixed(1) +
          '" height="' + Math.max(cellH - 0.8, 2).toFixed(1) +
          '"><title>' + esc(d.districtName) + "</title></rect>";
      });
    });
    svg += "</svg>";
    document.getElementById("counting-map").innerHTML = svg;
    document.getElementById("counting-legend").innerHTML = GROUPS.map(function (g) {
      return '<span><span class="swatch" style="background:' + g.color + '"></span>' + esc(g.name) + "</span>";
    }).join("") + '<span><span class="swatch" style="background:#d5dbdb"></span>未確定</span>';
  }

  function initCounting() {
    if (cs && cs.timer) clearInterval(cs.timer);
    var result = runSimulation();
    cs = {
      result: result,
      timeline: counting.buildTimeline(result, engine),
      minute: -1,       // 未開始
      eventIndex: 0,    // 次に消化するイベント
      timer: null,
      finished: false
    };
    buildCountingMap();
    document.getElementById("ticker-log").innerHTML = "";
    document.getElementById("counting-recent").innerHTML = "";
    document.getElementById("ticker-text").textContent = "開票開始を押してください";
    document.getElementById("counting-to-results").classList.add("hidden");
    document.getElementById("counting-start").disabled = false;
    document.getElementById("counting-pause").disabled = true;
    renderCountingBoard();
    updateCountingClock();
  }

  function updateCountingClock() {
    var m = Math.max(cs.minute, 0);
    document.getElementById("counting-clock").textContent = counting.clockLabel(m);
    var t = counting.tallyAt(cs.timeline, m, engine);
    document.getElementById("counting-progress").textContent =
      "開票率 約" + (cs.minute < 0 ? 0 : counting.countingRate(m)) + "% / 確定 " +
      t.seats + "・" + cs.timeline.totalSeats + "議席（小選挙区 " + t.calledDistricts +
      "/300・比例ブロック " + t.calledBlocks + "/11）";
  }

  function renderCountingBoard() {
    var t = counting.tallyAt(cs.timeline, Math.max(cs.minute, 0), engine);
    var maxTotal = Math.max.apply(null, GROUPS.map(function (g) { return t.tally[g.id]; }).concat([241]));
    var html = "<table><tr><th>政党</th><th class='num'>確定議席</th><th></th></tr>";
    GROUPS.slice().sort(function (a, b) { return t.tally[b.id] - t.tally[a.id]; }).forEach(function (g) {
      html += "<tr><td>" + partyTag(g.id) + "</td><td class='num'><strong>" + t.tally[g.id] +
        "</strong></td><td style='width:45%'><div class='seat-bar' style='background:" + g.color +
        ";width:" + (t.tally[g.id] / maxTotal * 100) + "%'></div></td></tr>";
    });
    html += "</table><p>過半数 241議席 / 3分の2 320議席</p>";
    document.getElementById("counting-board").innerHTML = html;
  }

  function pushTicker(minute, text) {
    var tt = document.getElementById("ticker-text");
    tt.textContent = text;
    tt.classList.remove("flash");
    void tt.offsetWidth; // アニメーション再始動
    tt.classList.add("flash");
    var li = document.createElement("li");
    li.innerHTML = '<span class="time">' + counting.clockLabel(minute) + "</span>" + esc(text);
    var log = document.getElementById("ticker-log");
    log.insertBefore(li, log.firstChild);
  }

  // minute まで時刻を進め、跨いだイベントを消化する
  function advanceCountingTo(minute) {
    if (!cs || cs.finished && minute <= cs.minute) return;
    cs.minute = Math.min(minute, cs.timeline.finalMinute);
    var recent = [];
    while (cs.eventIndex < cs.timeline.events.length &&
           cs.timeline.events[cs.eventIndex].minute <= cs.minute) {
      var ev = cs.timeline.events[cs.eventIndex++];
      if (ev.type === "district") {
        var dr = ev.districtResult;
        var cell = document.getElementById("cell-" + dr.district.districtId);
        if (cell) {
          var g = groupById[engine.PARTY_TO_GROUP[dr.winner.party] || "shoha"];
          cell.setAttribute("class", "district-cell just-called");
          cell.setAttribute("fill", g.color);
          cell.querySelector("title").textContent =
            dr.district.districtName + " " + dr.winner.name + "（" + g.name + "）当選確実 " +
            counting.clockLabel(ev.minute);
          (function (c) { setTimeout(function () { c.setAttribute("class", "district-cell"); }, 1600); })(cell);
        }
        recent.push(ev);
      }
      ev.tickers.forEach(function (text) { pushTicker(ev.minute, text); });
    }
    if (recent.length) {
      var ul = document.getElementById("counting-recent");
      recent.slice(-8).reverse().forEach(function (ev) {
        var dr = ev.districtResult;
        var li = document.createElement("li");
        li.innerHTML = '<span class="time">' + counting.clockLabel(ev.minute) + "</span> " +
          esc(dr.district.districtName) + " " + partyTag(dr.winner.party) + " " +
          '<button class="cand-name" data-profile="' + dr.winner.id + '">' + esc(dr.winner.name) +
          "</button> 当選確実";
        ul.insertBefore(li, ul.firstChild);
      });
      while (ul.children.length > 10) ul.removeChild(ul.lastChild);
      bindCandidateButtons(ul);
    }
    renderCountingBoard();
    updateCountingClock();
    if (cs.eventIndex >= cs.timeline.events.length) finishCounting();
  }

  function finishCounting() {
    if (cs.finished) return;
    cs.finished = true;
    if (cs.timer) { clearInterval(cs.timer); cs.timer = null; }
    document.getElementById("counting-pause").disabled = true;
    document.getElementById("counting-start").disabled = true;
    document.getElementById("counting-to-results").classList.remove("hidden");
  }

  document.getElementById("counting-start").addEventListener("click", function () {
    if (!cs) initCounting();
    if (cs.timer || cs.finished) return;
    if (cs.minute < 0) advanceCountingTo(0);
    document.getElementById("counting-start").disabled = true;
    document.getElementById("counting-pause").disabled = false;
    cs.timer = setInterval(function () {
      var speed = parseFloat(document.getElementById("counting-speed").value); // 1秒あたりの進行分
      advanceCountingTo(cs.minute + speed * 0.1);
    }, 100);
  });
  document.getElementById("counting-pause").addEventListener("click", function () {
    if (cs && cs.timer) { clearInterval(cs.timer); cs.timer = null; }
    document.getElementById("counting-start").disabled = false;
    document.getElementById("counting-start").textContent = "再開";
    document.getElementById("counting-pause").disabled = true;
  });
  document.getElementById("counting-skip").addEventListener("click", function () {
    if (!cs) initCounting();
    advanceCountingTo(Math.max(cs.minute, 0) + 30);
  });
  document.getElementById("counting-finish").addEventListener("click", function () {
    if (!cs) initCounting();
    advanceCountingTo(cs.timeline.finalMinute);
  });
  document.getElementById("counting-reset").addEventListener("click", function () {
    document.getElementById("counting-start").textContent = "開票開始";
    initCounting();
  });
  document.getElementById("counting-to-results").addEventListener("click", function () {
    document.querySelector('#tabs button[data-screen="results"]').click();
  });

  // ---- 内閣編成・連立・首相指名・組閣 ----
  var DEFAULT_POSTS = ["内閣総理大臣", "総務大臣", "法務大臣", "外務大臣", "財務大臣",
    "文部科学大臣", "厚生労働大臣", "農林水産大臣", "経済産業大臣", "国土交通大臣",
    "環境大臣", "防衛大臣", "内閣官房長官", "国家公安委員会委員長", "復興大臣",
    "郵政民営化担当大臣", "内閣府特命担当大臣（経済財政政策）",
    "内閣府特命担当大臣（消費者・少子化・男女共同参画）"];
  function defaultCabinet() {
    return DEFAULT_POSTS.map(function (post) { return { post: post, member: "" }; });
  }
  function coalitionGroups() {
    return GROUPS.filter(function (g) { return state.coalition[g.id]; });
  }
  function preElectionPool() {
    var groups = {};
    coalitionGroups().forEach(function (g) { groups[g.id] = true; });
    var pool = [];
    data.houseMembers.forEach(function (m) {
      if (groups[MEMBER_PARTY_GROUP[m.party]])
        pool.push(m.name + "（衆・" + m.party + "）");
    });
    data.senateMembers.forEach(function (m) {
      if (groups[MEMBER_PARTY_GROUP[m.party]])
        pool.push(m.name + "（参・" + m.party + "）");
    });
    return pool;
  }
  function postElectionPool(result) {
    var groups = {};
    coalitionGroups().forEach(function (g) { groups[g.id] = true; });
    var seen = {}, pool = [];
    function add(name, label) {
      if (seen[name]) return;
      seen[name] = true;
      pool.push(name + label);
    }
    result.districtResults.forEach(function (dr) {
      if (dr.winner && groups[engine.PARTY_TO_GROUP[dr.winner.party] || "shoha"])
        add(dr.winner.name, "（衆・" + groupById[engine.PARTY_TO_GROUP[dr.winner.party]].name + "）");
    });
    Object.keys(result.prWinners).forEach(function (id) {
      var w = result.prWinners[id];
      if (groups[engine.PARTY_TO_GROUP[w.party] || "shoha"])
        add(w.entry.name, "（衆・" + groupById[engine.PARTY_TO_GROUP[w.party]].name + "）");
    });
    data.senateMembers.forEach(function (m) {
      if (groups[MEMBER_PARTY_GROUP[m.party]])
        add(m.name, "（参・" + m.party + "）");
    });
    return pool;
  }
  function renderCabinetTable(elId, cabinet, pool, stateKey) {
    var options = '<option value="">— 未定 —</option>' + pool.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + "</option>";
    }).join("");
    var html = "<p>閣僚候補プール: " + pool.length + "人</p><table>" +
      "<tr><th>ポスト</th><th>大臣</th><th></th></tr>";
    cabinet.forEach(function (row, i) {
      html += "<tr><td>" + esc(row.post) + '</td><td><select class="cabinet-select" data-cabinet="' +
        stateKey + '" data-index="' + i + '">' + options + "</select></td>" +
        '<td><button data-remove-post="' + stateKey + '" data-index="' + i + '">ポスト削除</button></td></tr>';
    });
    html += "</table>" +
      '<div class="toolbar"><input type="text" id="new-post-' + stateKey +
      '" placeholder="内閣府特命担当大臣（○○担当）">' +
      '<button data-add-post="' + stateKey + '">特命担当大臣を創設</button></div>';
    var wrap = document.getElementById(elId);
    wrap.innerHTML = html;
    wrap.querySelectorAll("select[data-cabinet]").forEach(function (sel) {
      sel.value = cabinet[parseInt(sel.dataset.index, 10)].member || "";
      sel.addEventListener("change", function () {
        cabinet[parseInt(sel.dataset.index, 10)].member = sel.value;
        saveSettings();
      });
    });
    wrap.querySelectorAll("[data-remove-post]").forEach(function (b) {
      b.addEventListener("click", function () {
        cabinet.splice(parseInt(b.dataset.index, 10), 1);
        renderCabinet(); saveSettings();
      });
    });
    wrap.querySelector("[data-add-post]").addEventListener("click", function () {
      var input = document.getElementById("new-post-" + stateKey);
      var name = input.value.trim() || "内閣府特命担当大臣";
      if (name.indexOf("特命担当大臣") < 0) name = "内閣府特命担当大臣（" + name + "）";
      cabinet.push({ post: name, member: "" });
      renderCabinet(); saveSettings();
    });
  }

  function renderCabinet() {
    var r = state.result || runSimulation();
    if (!state.preCabinet) state.preCabinet = defaultCabinet();
    if (!state.cabinet) state.cabinet = defaultCabinet();

    // 解散前の内閣編成（どの政党でも自由に編成可能）
    document.getElementById("pre-cabinet").innerHTML =
      "<h3>内閣編成（解散前・自由編成）</h3>" +
      "<p>連立相手（下の連立選択と共通。デフォルトは民主党＋国民新党）の衆参議員 " +
      "（解散前衆院479人・参院242人）から閣僚を選べます。ポストは野田第3次改造内閣がデフォルトです。</p>" +
      '<div id="pre-cabinet-table"></div>';
    renderCabinetTable("pre-cabinet-table", state.preCabinet, preElectionPool(), "preCabinet");

    var wrap = document.getElementById("coalition");
    wrap.innerHTML = "<h3>連立相手の選択（開票後）</h3>";
    GROUPS.forEach(function (g) {
      var row = document.createElement("label");
      row.className = "coalition-row";
      row.innerHTML = '<input type="checkbox" ' + (state.coalition[g.id] ? "checked" : "") + "> " +
        partyTag(g.id) + " " + r.tally[g.id].total + "議席";
      row.querySelector("input").addEventListener("change", function (e) {
        state.coalition[g.id] = e.target.checked;
        renderCabinet(); saveSettings();
      });
      wrap.appendChild(row);
    });
    var coalitionSeats = GROUPS.reduce(function (a, g) {
      return a + (state.coalition[g.id] ? r.tally[g.id].total : 0);
    }, 0);
    // 参議院の政党別議席（2012年12月時点、政党表示12区分へ集約）
    var senateTally = {};
    GROUPS.forEach(function (g) { senateTally[g.id] = 0; });
    data.senateMembers.forEach(function (m) {
      var gid = MEMBER_PARTY_GROUP[m.party];
      if (gid) senateTally[gid]++;
    });
    var coalitionSenate = GROUPS.reduce(function (a, g) {
      return a + (state.coalition[g.id] ? senateTally[g.id] : 0);
    }, 0);
    // 首相指名: 各党は自党候補へ投票する前提。連立は最大政党の候補に集約
    var pmHtml = "<h3>首相指名投票（前提: 各党は自党候補へ投票、連立は集約）</h3>" +
      "<p>連立合計: 衆議院 <strong>" + coalitionSeats + "議席</strong>（過半数241）／" +
      "参議院 <strong>" + coalitionSenate + "議席</strong>（過半数122）" +
      (coalitionSeats >= 241 ? "。衆議院で過半数を確保しています。" :
        "。衆議院で過半数に届かないため、決選投票や他党の協力が必要です。") +
      "</p><table><tr><th>政党</th><th class='num'>衆議院票数</th><th class='num'>参議院票数</th></tr>";
    GROUPS.filter(function (g) { return r.tally[g.id].total > 0 || senateTally[g.id] > 0; })
      .sort(function (a, b) { return r.tally[b.id].total - r.tally[a.id].total; })
      .forEach(function (g) {
        pmHtml += "<tr><td>" + partyTag(g.id) + (state.coalition[g.id] ? "（連立）" : "") +
          "</td><td class='num'>" + r.tally[g.id].total +
          "</td><td class='num'>" + senateTally[g.id] + "</td></tr>";
      });
    pmHtml += "</table>";
    document.getElementById("pm-vote").innerHTML = pmHtml;

    document.getElementById("cabinet-posts").innerHTML =
      "<h3>組閣（開票後）</h3><p>当選した連立内衆議院議員と連立内参議院議員から閣僚を選べます。" +
      "ポストは野田第3次改造内閣がデフォルトで、内閣府特命担当大臣は自由に創設できます。</p>" +
      '<div id="cabinet-table"></div>';
    renderCabinetTable("cabinet-table", state.cabinet, postElectionPool(r), "cabinet");
  }

  bindSettings();
})();
