/* 2012衆議院議員選挙シミュレーター UI */
(function () {
  "use strict";
  var data = window.SIM_DATA;
  var engine = window.SimEngine;
  var GROUPS = engine.DISPLAY_GROUPS;
  var groupById = {};
  GROUPS.forEach(function (g) { groupById[g.id] = g; });

  var PARTY_CODES = [
    ["ldp", "自民党"], ["dpj", "民主党"], ["ishin", "日本維新の会"], ["komei", "公明党"],
    ["your", "みんなの党"], ["mirai", "日本未来の党"], ["sdp", "社民党"], ["jcp", "共産党"],
    ["daichi", "新党大地"], ["pnp", "国民新党"], ["other", "諸派"], ["ind", "無所属"]
  ];
  var MEMBER_PARTY_GROUP = {
    "自由民主党": "ldp", "民主党": "dpj", "日本維新の会": "ishin", "太陽の党": "ishin",
    "公明党": "komei", "みんなの党": "your",
    "日本未来の党": "mirai", "国民の生活が第一": "mirai",
    "減税日本": "mirai", "新党きづな": "mirai",
    "社会民主党": "sdp", "沖縄社会大衆党": "sdp", "日本共産党": "jcp",
    "新党大地・真民主": "daichi", "国民新党": "pnp",
    "新党日本": "shoha", "新党改革": "shoha", "改革の志士": "shoha",
    "たちあがれ日本": "shoha", "無所属": "ind"
  };

  function cloneLineup(lineup) {
    return (lineup || []).map(function (e) {
      var c = {};
      // 旧設定に残る能力値関連項目（ability）は読み捨てる
      Object.keys(e).forEach(function (k) { if (k !== "ability") c[k] = e[k]; });
      return c;
    });
  }
  function defaultFixedVoteShares() {
    var o = {};
    GROUPS.forEach(function (g) { o[g.id] = engine.FIXED_VOTE_DEFAULTS[g.id]; });
    return o;
  }
  function defaultShohaFixedVoteShares() {
    var o = {};
    engine.SHOHA_PARTIES.forEach(function (p) {
      o[p.id] = engine.SHOHA_FIXED_VOTE_DEFAULTS[p.id];
    });
    return o;
  }
  function defaultIdeologyCoords() {
    var o = {};
    Object.keys(engine.IDEOLOGY_COORDS_DEFAULT).forEach(function (g) {
      o[g] = engine.IDEOLOGY_COORDS_DEFAULT[g].slice();
    });
    return o;
  }
  var state = {
    support: {},        // groupId -> スライダー値（支持率%）
    supportRef: {},     // groupId -> 基準支持率
    fixedVoteShares: defaultFixedVoteShares(), // groupId -> 固定票割合%（仮定。
                                               // shohaはフォールバック、indは
                                               // 比例等のグループ値）
    shohaFixedVoteShares: defaultShohaFixedVoteShares(),
                                               // 諸派の党派コード -> 固定票割合%
    indFixedVoteShares: {}, // 小選挙区の無所属候補 candidateId -> 固定票割合%
                            // （上書きのみ。指定なしは新・前・元等の区分の初期値）
    ideologyCoords: defaultIdeologyCoords(),   // groupId -> 思想座標[4軸]（暫定評価）
    voteAllocations: {}, // 不出馬candidateId -> {配分先candidateId: %}
                         // （票の手動配分のみ。指定のない不出馬候補は
                         // 残存候補全員へ思想座標の近さで自動配分される。
                         // 空オブジェクトは全て棄権の手動配分）
    withdrawn: {},
    placement: {},      // candidateId -> districtId
    partyOverrides: {}, // candidateId -> partyCode
    extraCandidates: [],// 新規擁立
    prDisabled: {},     // candidateId -> true（比例名簿無効）
    prRanks: {},        // "blockId|partyCode" -> {candidateId: 順位}（同順位可）
    prOrder: {},        // "blockId|partyCode" -> [candidateId]（名簿内の並び順）
    swapSource: null,   // 入れ替え元 candidateId
    moveSource: null,   // 移動元 candidateId
    result: null,
    cabinetLineup: engine.sortCabinetPosts(cloneLineup(engine.HISTORICAL_CABINET)), // 解散前の内閣布陣（建制順）
    pmVotes: {},        // 首班指名: groupId -> 投票先候補者名（氏名保存）
    pmVoteIds: {},      // 首班指名: groupId -> {candidateId?, senateId?}（同名別人の区別用）
    pmRunoffVotes: {},  // 首班指名決選投票: groupId -> 投票先候補者名（氏名保存）
    pmRunoffVoteIds: {}, // 首班指名決選投票: groupId -> {candidateId?, senateId?}
    formationCabinet: null // 開票後の組閣 [{post, member, candidateId?, senateId?,
                           //   basis, basisLabel}]（氏名＋ID併記で保存）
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
  var SETTINGS_KEY = "rep2012-settings-v2";
  function collectSettings() {
    return {
      // version 3: 大臣ポストは1ポスト1行で、同一人物の複数行は兼任。
      // version 2以前の結合ポスト表記は読み込み時に分割して移行する。
      // version 4: 首班指名で連立相手は連立の首相候補をデフォルトで指名する。
      // version 5: 能力値と内閣布陣補正を廃止（布陣は選挙結果に影響しない）。
      //   旧設定の布陣・支持率等はそのまま読み込める。
      // version 6: 固定票割合・思想座標・票の譲渡先/移転率を追加。
      //   旧設定（version 5以前）にはこれらがないため、読み込み時は
      //   初期値（固定票・座標は仮定の初期値、譲渡なし）で補う。
      // version 7: 固定票割合の初期値を見直し、諸派は党派別
      //   （shohaFixedVoteShares）、小選挙区の無所属は候補者別
      //   （indFixedVoteShares、上書きのみ）に設定できるようにした。
      //   旧設定（version 6以前）の読み込みでは、旧初期値のままの
      //   政党は新初期値へ移行し、手動で変えた値は保持する。諸派・
      //   無所属のグループ値を手動で変えていた場合は、その値を
      //   党派別・候補者別の上書きとして引き継ぐ。
      // version 8: 思想座標にエネルギー軸を追加。旧設定
      //   （version 7以前）の座標は、エネルギー軸に初期値を補って
      //   読み込む（sanitizeIdeologyCoords）。
      // version 9: 組閣のデフォルト配置（解散前内閣の引き継ぎ＋専門
      //   タグによる自動提案、根拠 basis/basisLabel 付き）。旧設定
      //   （version 8以前）で組閣が未編集の初期状態（基本15ポスト・
      //   首相以外空欄）だった場合は新デフォルトへ移行し、手動で
      //   配置した組閣はそのまま保持する。
      // version 10: 票の移転を「譲る相手を1人選ぶ」方式から、残存候補
      //   全員へのイデオロギー別自動配分へ変更。手動配分のみ
      //   voteAllocations に保存する。旧設定（version 9以前）の
      //   voteTransfers（譲渡先・移転率）は、その相手への一本化配分
      //   （手動配分）として読み込み時に移行する。
      //   自動配分の合計上限80%（手動配分は合計100%まで）は保存形式に
      //   影響しないため、その時点ではversionを据え置いた。保存済みの
      //   手動配分・移行済み一本化配分は変更しない。
      // version 11: 思想座標から旧2番目軸を削除し4軸化
      //   （経済・安全保障・価値観・エネルギー）。旧設定の座標は
      //   2番目の要素を除いて読み込み、エネルギー軸追加前
      //   （version 7以前）の座標はエネルギー軸に初期値を補う
      //   （sanitizeIdeologyCoords）。手動配分は変更しない。
      // version 12: 首班指名の指名対象に参議院議員を追加し、デフォルト
      //   投票先を史実の首班指名候補へ更新（民主・海江田万里、未来・
      //   森裕子、社民・福島瑞穂、国民新・自見庄三郎。公明の党首は
      //   山口那津男だが連立デフォルトで安倍晋三を指名）。旧設定
      //   （version 11以前）で旧デフォルトのままだった投票先は破棄して
      //   新デフォルトを適用し、それ以外の投票先（参院議員含む）は保持。
      // version 13: 同名の別人（金子恵美2人: 衆・自民・新潟第4区／
      //   参・民主党・福島県選挙区）を区別するため、氏名保存は維持した
      //   まま pmVoteIds / pmRunoffVoteIds と組閣行の candidateId /
      //   senateId を併記する。旧設定（IDなし）は氏名が指名対象・
      //   組閣プール内で一意な場合にIDを補完し、同名の別人が複数いて
      //   特定できない投票先・配置は、別人へ誤って帰属させないよう
      //   デフォルト投票先・空欄へ戻す。
      version: 13, support: state.support,
      fixedVoteShares: state.fixedVoteShares,
      shohaFixedVoteShares: state.shohaFixedVoteShares,
      indFixedVoteShares: state.indFixedVoteShares,
      ideologyCoords: state.ideologyCoords,
      voteAllocations: state.voteAllocations,
      withdrawn: state.withdrawn, placement: state.placement,
      partyOverrides: state.partyOverrides, extraCandidates: state.extraCandidates,
      prDisabled: state.prDisabled, prRanks: state.prRanks, prOrder: state.prOrder,
      cabinetLineup: state.cabinetLineup,
      pmVotes: state.pmVotes, pmVoteIds: state.pmVoteIds,
      pmRunoffVotes: state.pmRunoffVotes, pmRunoffVoteIds: state.pmRunoffVoteIds,
      // 組閣配置は氏名を主表示として保存し、同名の別人を区別できるよう
      // 候補者ID・参院IDも併記する（旧設定にはIDがなく、読み込み時に
      // 氏名が組閣プール内で一意な場合だけ補完する）
      formationCabinet: Array.isArray(state.formationCabinet)
        ? state.formationCabinet.map(function (row) {
            var out = { post: row.post, member: row.member || "",
                        basis: row.basis || "", basisLabel: row.basisLabel || "" };
            if (row.member && row.candidateId)
              out.candidateId = row.candidateId;
            if (row.member && row.senateId) out.senateId = row.senateId;
            return out;
          })
        : state.formationCabinet
    };
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(collectSettings())); } catch (e) {}
  }
  // 設定値の検証・補完（旧設定・手編集JSONでも壊れないようにする）
  function sanitizeFixedVoteShares(c) {
    var o = defaultFixedVoteShares();
    if (c && typeof c === "object") GROUPS.forEach(function (g) {
      if (typeof c[g.id] === "number" && isFinite(c[g.id])) {
        o[g.id] = Math.min(100, Math.max(0, c[g.id]));
      }
    });
    return o;
  }
  function sanitizeShohaFixedVoteShares(c) {
    var o = defaultShohaFixedVoteShares();
    if (c && typeof c === "object") engine.SHOHA_PARTIES.forEach(function (p) {
      if (typeof c[p.id] === "number" && isFinite(c[p.id])) {
        o[p.id] = Math.min(100, Math.max(0, c[p.id]));
      }
    });
    return o;
  }
  function sanitizeIndFixedVoteShares(c) {
    var o = {};
    if (c && typeof c === "object") Object.keys(c).forEach(function (id) {
      if (typeof c[id] === "number" && isFinite(c[id])) {
        o[id] = Math.min(100, Math.max(0, c[id]));
      }
    });
    return o;
  }
  // version 6以前の固定票割合の初期値（移行判定用）。
  // 旧設定でこの値のままだった政党は「未変更」とみなして新初期値へ
  // 移行し、異なる値（手動変更）はそのまま保持する。
  var FIXED_VOTE_DEFAULTS_V6 = {
    ldp: 55, dpj: 45, ishin: 25, komei: 70, your: 30, mirai: 30,
    jcp: 70, sdp: 60, daichi: 65, pnp: 55, shoha: 50, ind: 70
  };
  // 思想座標の検証・補完と旧形式からの移行。現行形式は4軸
  // （経済・安全保障・価値観・エネルギー）。旧設定の5要素配列は
  // 2番目の要素を除き、エネルギー軸追加前（version 7以前）の
  // 4要素配列は2番目の要素を除いてエネルギー軸に初期値を補う。
  // 現行形式も4要素のため、判別には設定バージョンを使う。
  function sanitizeIdeologyCoords(c, settingsVersion) {
    return engine.migrateIdeologyCoords(
      c && typeof c === "object" ? c : {}, settingsVersion);
  }
  // 票の手動配分の検証・補完。旧設定の voteTransfers（譲る相手を
  // 1人選ぶ方式）しかない場合は、その相手への一本化配分として移行
  // する（移転率が自動計算だった場合は移行時点の自動計算値を使う。
  // 移行後は手動配分となり思想座標の変更では上書きされない）。
  // 呼び出し前に ideologyCoords・partyOverrides・extraCandidates を
  // 設定し rebuildCandHome() しておくこと。
  function sanitizeVoteAllocations(c, legacy) {
    if (c && typeof c === "object") {
      return engine.sanitizeVoteAllocations(c);
    }
    var o = {};
    if (legacy && typeof legacy === "object") {
      Object.keys(legacy).forEach(function (id) {
        var t = legacy[id];
        var autoRate = null;
        if (t && typeof t.rate !== "number" && candHome[id] &&
            t.to && candHome[t.to]) {
          autoRate = engine.autoTransferRate({
            fromParty: effParty(candHome[id].candidate),
            toParty: effParty(candHome[t.to].candidate),
            fromProfile: data.profiles[id],
            toProfile: data.profiles[t.to],
            coords: state.ideologyCoords
          }).rate;
        }
        var shares = engine.migrateLegacyVoteTransfer(t, autoRate);
        if (shares && !(t.to in shares && t.to === id)) o[id] = shares;
      });
    }
    return engine.sanitizeVoteAllocations(o);
  }
  function applySettings(c) {
    if (!c || typeof c !== "object") throw new Error("設定形式が不正です");
    if (c.support) GROUPS.forEach(function (g) {
      if (typeof c.support[g.id] === "number") state.support[g.id] = c.support[g.id];
    });
    // version 5以前の設定にはない項目は初期値で補う
    var settingsVersion = typeof c.version === "number" ? c.version : 0;
    state.fixedVoteShares = sanitizeFixedVoteShares(c.fixedVoteShares);
    if (settingsVersion <= 6 && c.fixedVoteShares &&
        typeof c.fixedVoteShares === "object") {
      // version 7で固定票割合の初期値を見直したため、旧初期値のまま
      // だった政党は新初期値へ移行する（手動で変えた値は保持）。
      GROUPS.forEach(function (g) {
        if (c.fixedVoteShares[g.id] === FIXED_VOTE_DEFAULTS_V6[g.id]) {
          state.fixedVoteShares[g.id] = engine.FIXED_VOTE_DEFAULTS[g.id];
        }
      });
    }
    // 諸派の党派別固定票割合（version 7で追加）。旧設定で諸派の
    // グループ値を手動で変えていた場合は、全党派へその値を引き継ぐ。
    if (c.shohaFixedVoteShares && typeof c.shohaFixedVoteShares === "object") {
      state.shohaFixedVoteShares =
        sanitizeShohaFixedVoteShares(c.shohaFixedVoteShares);
    } else {
      state.shohaFixedVoteShares = defaultShohaFixedVoteShares();
      if (settingsVersion <= 6 && c.fixedVoteShares &&
          typeof c.fixedVoteShares.shoha === "number" &&
          isFinite(c.fixedVoteShares.shoha) &&
          c.fixedVoteShares.shoha !== FIXED_VOTE_DEFAULTS_V6.shoha) {
        var shohaVal = Math.min(100, Math.max(0, c.fixedVoteShares.shoha));
        engine.SHOHA_PARTIES.forEach(function (p) {
          state.shohaFixedVoteShares[p.id] = shohaVal;
        });
      }
    }
    // 小選挙区の無所属候補の候補者別固定票割合（version 7で追加）。
    // 旧設定で無所属のグループ値を手動で変えていた場合は、その値を
    // 無所属候補全員の上書きとして引き継ぐ（従来の挙動を保持）。
    if (c.indFixedVoteShares && typeof c.indFixedVoteShares === "object") {
      state.indFixedVoteShares =
        sanitizeIndFixedVoteShares(c.indFixedVoteShares);
    } else {
      state.indFixedVoteShares = {};
      if (settingsVersion <= 6 && c.fixedVoteShares &&
          typeof c.fixedVoteShares.ind === "number" &&
          isFinite(c.fixedVoteShares.ind) &&
          c.fixedVoteShares.ind !== FIXED_VOTE_DEFAULTS_V6.ind) {
        var indVal = Math.min(100, Math.max(0, c.fixedVoteShares.ind));
        var partyOv = c.partyOverrides || {};
        data.constituencies.forEach(function (d) {
          d.candidates.forEach(function (cand) {
            if ((partyOv[cand.id] || cand.party) === "ind") {
              state.indFixedVoteShares[cand.id] = indVal;
            }
          });
        });
        (Array.isArray(c.extraCandidates) ? c.extraCandidates : [])
          .forEach(function (cand) {
            if (cand && cand.id && !cand.prOnly &&
                (partyOv[cand.id] || cand.party) === "ind") {
              state.indFixedVoteShares[cand.id] = indVal;
            }
          });
      }
    }
    // バージョン不明の設定は現行形式とみなす（5要素なら旧形式として
    // 変換される）。エネルギー軸追加前の形式は version 7以前と明記
    // された設定でのみ判別する。
    state.ideologyCoords = sanitizeIdeologyCoords(c.ideologyCoords,
      typeof c.version === "number" ? c.version : undefined);
    state.withdrawn = c.withdrawn || {};
    state.placement = c.placement || {};
    state.partyOverrides = c.partyOverrides || {};
    state.extraCandidates = Array.isArray(c.extraCandidates) ? c.extraCandidates : [];
    rebuildCandHome();
    // 旧設定（version 9以前）の voteTransfers は一本化配分へ移行する
    state.voteAllocations =
      sanitizeVoteAllocations(c.voteAllocations, c.voteTransfers);
    state.prDisabled = c.prDisabled || {};
    // 旧形式設定には prRanks がない。その場合 prOrder の位置を順位として
    // 扱うエンジンの移行ロジックで従来の挙動を再現する。
    state.prRanks = c.prRanks || {};
    state.prOrder = c.prOrder || {};
    // 旧形式設定（version 2以前）は結合ポスト表記のため、読み込み時に
    // 1ポスト1行の兼任形式へ分割する。version 3以降はそのまま保持する
    // （兼任状態もそのまま往復する）。
    var expandPosts = !(typeof c.version === "number" && c.version >= 3);
    function maybeExpand(lineup) {
      return expandPosts ? engine.expandCabinetPosts(lineup) : cloneLineup(lineup);
    }
    // 旧形式（preCabinet: [{post, member:"氏名（衆・政党）"}]）からの移行
    if (Array.isArray(c.cabinetLineup) && c.cabinetLineup.length) {
      state.cabinetLineup = maybeExpand(c.cabinetLineup);
    } else if (Array.isArray(c.preCabinet) && c.preCabinet.length) {
      state.cabinetLineup = engine.expandCabinetPosts(c.preCabinet).map(function (row) {
        var name = String(row.member || "").replace(/（.*$/, "");
        return memberEntry(row.post, name) || { post: row.post, name: name, group: "ind" };
      }).filter(function (e) { return e.name; });
      if (!state.cabinetLineup.length) state.cabinetLineup = cloneLineup(engine.HISTORICAL_CABINET);
    } else {
      state.cabinetLineup = cloneLineup(engine.HISTORICAL_CABINET);
    }
    state.cabinetLineup = engine.sortCabinetPosts(state.cabinetLineup);
    // 旧設定の氏名だけの布陣行は、氏名が一意な場合に限りIDを補完する
    // （同名の別人がいる氏名は補完せず、別人を取り違えない）。
    backfillCabinetLineupIds();
    state.pmVotes = c.pmVotes || {};
    state.pmVoteIds = c.pmVoteIds || {};
    state.pmRunoffVotes = c.pmRunoffVotes || {};
    state.pmRunoffVoteIds = c.pmRunoffVoteIds || {};
    // version 3以前は連立相手の投票先デフォルトが自党候補だったため、
    // 保存済みの連立相手の投票先を破棄して新デフォルト（連立の首相候補）を
    // 適用する。手動で選び直せばその選択が保存される。
    if (!(typeof c.version === "number" && c.version >= 4)) {
      Object.keys(engine.PM_COALITION_DEFAULTS || {}).forEach(function (gid) {
        delete state.pmVotes[gid];
        delete state.pmVoteIds[gid];
      });
    }
    // version 11以前は首班指名のデフォルト投票先が旧党首・当選議員のみ
    // だったため、旧デフォルトのまま保存された投票先を破棄して新
    // デフォルト（史実の首班指名候補）を適用する。旧デフォルトと
    // 異なる投票先は手動選択として保持する（決選投票分は対象外）。
    if (settingsVersion < 12) {
      var PM_OLD_DEFAULTS_V11 = {
        dpj: "野田佳彦", mirai: "小沢一郎", sdp: "照屋寛徳", pnp: "野間健"
      };
      Object.keys(PM_OLD_DEFAULTS_V11).forEach(function (gid) {
        if (state.pmVotes[gid] === PM_OLD_DEFAULTS_V11[gid]) {
          delete state.pmVotes[gid];
          delete state.pmVoteIds[gid];
        }
      });
    }
    var formation = c.formationCabinet || c.cabinet || null;
    state.formationCabinet = Array.isArray(formation)
      ? engine.sortCabinetPosts(
          engine.normalizeFormationCabinet(maybeExpand(formation)))
      : formation;
    // version 8以前の未編集の組閣（基本15ポストのみ・首相以外空欄）は
    // 旧デフォルトとみなし、null に戻して自動提案の新デフォルトを
    // 適用する。手動配置・追加ポストがある場合は保持する。
    if (settingsVersion < 9 && Array.isArray(state.formationCabinet) &&
        state.formationCabinet.length ===
          engine.FORMATION_DEFAULT_POSTS.length &&
        state.formationCabinet.every(function (row) {
          return engine.FORMATION_DEFAULT_POSTS.indexOf(row.post) >= 0 &&
            (row.post === "内閣総理大臣" || !row.member);
        })) {
      state.formationCabinet = null;
    }
    state.swapSource = null; state.moveSource = null; state.result = null;
    rebuildCandHome();
    renderSliders(); renderCandidates(); renderPrLists(); renderPreCabinet();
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
      applySettings({});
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
      var saved = localStorage.getItem(SETTINGS_KEY) ||
        localStorage.getItem("rep2012-settings-v1"); // 旧形式からの移行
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
    return '<span class="party-tag" style="background:' + g.color + ";color:" +
      (g.text || "#fff") + '">' + esc(g.name) + "</span>";
  }
  // 特性タグ（略歴から抽出。判定できない人には付けない）
  function traitTagsHtml(tagIds) {
    if (!tagIds || !tagIds.length) return '<span class="meta">—</span>';
    return tagIds.map(function (id) {
      return '<span class="trait-tag">' + esc(engine.TRAIT_TAG_LABEL[id] || id) + "</span>";
    }).join(" ");
  }
  // 2012年に当選した候補者（小選挙区当選＋比例復活）
  var wonIn2012 = {};
  data.constituencies.forEach(function (d) {
    d.candidates.forEach(function (c) {
      if (c.historicalResult === "smd" || c.historicalResult === "prRevival") {
        wonIn2012[c.id] = true;
      }
    });
  });
  // 解散前時点の当選回数。プロフィールの houseWins は2012年当選分を含む
  // 表示値のため、当選者は1を引く。不出馬等でプロフィールがない人は null。
  function houseWinsBeforeDissolution(candidateId) {
    var p = candidateId && data.profiles[candidateId];
    if (!p || typeof p.houseWins !== "number") return null;
    return p.houseWins - (wonIn2012[candidateId] ? 1 : 0);
  }
  // 2012年時点の年齢。参院は参院選時点の年齢から換算する（概算）。
  function senateAge2012(profile) {
    if (!profile || typeof profile.ageAtElection !== "number") return null;
    return profile.ageAtElection + (2012 - profile.electionYear);
  }
  // 政策スタンス（朝日・東大調査）: 質問と回答の対応が分かる形で出す。
  // 無回答は「無回答」、回答データ自体がない項目は「未収録」と明示し、
  // 推測で埋めない。
  function policyHtml(questions, policy, unrecordedNote) {
    if (!policy || !policy.length) {
      return "未収録" + (unrecordedNote ? "（" + esc(unrecordedNote) + "）" : "");
    }
    return questions.map(function (q, i) {
      var a = policy[i];
      var label = i >= policy.length ? "未収録"
        : (a === null || a === undefined || a === "" || a === "－" || a === "-")
          ? "無回答" : a;
      return esc(q) + ": " + esc(label);
    }).join("<br>");
  }

  // ---- タブ（7項目）----
  // 内閣編成 → 候補者調整 → 比例名簿 → 支持率・政策 → 開票 → 首班指名
  // → 議員データ。開票は画面内で速報／結果、首班指名は画面内で
  // 首班指名選挙→組閣の2段構成。旧画面名のディープリンク
  // （#results = 開票の結果表示、#formation = 首班指名画面の組閣段）も
  // 受け付ける。
  var countingView = "live"; // 開票画面の表示: "live"（速報）/ "results"（結果）
  var countingAutoTimer = null; // 開票終了後に結果表示へ進むタイマー
  var formationUnlocked = false; // 首班指名の結果から組閣段へ進んだか
  function setHash(name) {
    try { history.replaceState(null, "", "#" + name); }
    catch (e) { try { location.hash = name; } catch (e2) {} }
  }
  function showScreen(name, opts) {
    opts = opts || {};
    var hashName = name;
    if (name === "results") { name = "counting"; opts.countingView = "results"; }
    if (name === "formation") { name = "pm"; opts.formation = true; }
    var section = document.getElementById("screen-" + name);
    if (!section) return;
    document.querySelectorAll("#tabs button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.screen === name);
    });
    document.querySelectorAll(".screen").forEach(function (sc) {
      sc.classList.remove("active");
    });
    section.classList.add("active");
    if (name === "counting") {
      if (opts.countingView === "results") {
        setCountingView("results");
      } else {
        initCounting(); // 速報表示から開票を最初から（従来どおり）
      }
    }
    if (name === "cabinet-pre") renderPreCabinet();
    if (name === "pm") {
      renderPm();
      if (opts.formation) unlockFormation(false);
      else if (formationUnlocked) renderFormationScreen();
    }
    if (name === "prlists") renderPrLists();
    if (name === "members") renderMembers();
    // 思想座標の変更を票の自動配分の表示に反映する
    if (name === "candidates") renderCandidates();
    if (name === "support") renderSliders();
    if (opts.updateHash !== false) setHash(hashName);
  }
  function applyHashScreen() {
    var name = String(location.hash || "").replace(/^#/, "");
    if (name) showScreen(name, { updateHash: false });
  }
  document.querySelectorAll("#tabs button").forEach(function (btn) {
    btn.addEventListener("click", function () { showScreen(btn.dataset.screen); });
  });
  window.addEventListener("hashchange", applyHashScreen);

  // ---- 支持率・政策スライダー（支持率／固定票・浮動票／思想座標）----
  // 2017年版の支持率UI（3セクション分離型）に統一。政党・初期値は
  // 2012年版のものを使う。
  function updateTransferExample() {
    var el = document.getElementById("transfer-example");
    if (!el) return;
    var rate = engine.autoTransferRate({
      fromParty: "dpj", toParty: "mirai",
      coords: state.ideologyCoords, allied: false
    }).rate;
    el.textContent = "例：民主党→日本未来の党への配分の重みは約" +
      Math.round(rate) + "%（現在の座標）。連立・推薦は+15（上限85%）、" +
      "同政党内90%、無所属・諸派は30%です。";
  }
  function renderSliders() {
    var wrap = document.getElementById("sliders");
    wrap.innerHTML = "";
    GROUPS.forEach(function (g) {
      var row = document.createElement("div");
      row.className = "slider-row";
      var ref = state.supportRef[g.id];
      var max = Math.max(40, ref * 3);
      row.innerHTML =
        '<span class="name">' + partyTag(g.id) + "</span>" +
        '<input type="range" min="0" max="' + max.toFixed(1) +
        '" step="0.1" value="' + state.support[g.id] +
        '" aria-label="' + esc(g.name) + 'の支持率">' +
        '<span class="val"></span>';
      var input = row.querySelector("input");
      var val = row.querySelector(".val");
      function show() {
        var v = parseFloat(input.value);
        state.support[g.id] = v;
        var factor = ref > 0 ? v / ref : 1;
        val.textContent = v.toFixed(1) + "%（基準 " + ref.toFixed(1) +
          "% / 変化率 ×" + factor.toFixed(2) + "）";
      }
      input.addEventListener("input", show);
      show();
      wrap.appendChild(row);
    });
    // 固定票割合（仮定値）。得票 = 基礎票 ×（固定票割合 + 浮動票割合 × 支持率変化率）
    // 諸派は党派別スライダー、無所属は比例用グループ値（小選挙区候補は
    // 候補者調整画面で候補者ごとに設定する）。
    var fixedWrap = document.getElementById("fixed-vote-sliders");
    if (fixedWrap) {
      fixedWrap.innerHTML = "";
      function fixedSliderRow(nameHtml, value, onInput, factorFor, ariaLabel) {
        var row = document.createElement("div");
        row.className = "slider-row";
        row.innerHTML =
          '<span class="name">' + nameHtml + "</span>" +
          '<input type="range" min="0" max="100" step="1" value="' + value +
          '" aria-label="' + esc(ariaLabel) + '">' +
          '<span class="val"></span>';
        var input = row.querySelector("input");
        var val = row.querySelector(".val");
        function show() {
          var v = parseFloat(input.value);
          onInput(v);
          val.textContent = "固定票 " + v + "% / 浮動票 " + (100 - v) +
            "%（支持率2倍で得票×" + factorFor(2).toFixed(2) +
            "、半減で×" + factorFor(0.5).toFixed(2) + "）";
        }
        input.addEventListener("input", show);
        show();
        return row;
      }
      GROUPS.filter(function (g) { return g.id !== "shoha"; }).forEach(function (g) {
        fixedWrap.appendChild(fixedSliderRow(
          partyTag(g.id) + (g.id === "ind" ? '<span class="meta">比例用</span>' : ""),
          state.fixedVoteShares[g.id],
          function (v) { state.fixedVoteShares[g.id] = v; },
          function (rate) {
            return engine.voteFactor(g.id, rate, state.fixedVoteShares,
              state.shohaFixedVoteShares);
          },
          g.name + "の固定票割合"));
      });
      // 諸派（党派別）。2012年データに現れる党派だけを表示する。
      var presentShoha = {};
      data.constituencies.forEach(function (d) {
        d.candidates.forEach(function (c) {
          if (engine.PARTY_TO_GROUP[c.party] === "shoha") presentShoha[c.party] = true;
        });
      });
      Object.keys(data.proportionalLists).forEach(function (blockId) {
        Object.keys(data.proportionalLists[blockId]).forEach(function (party) {
          if (engine.PARTY_TO_GROUP[party] === "shoha") presentShoha[party] = true;
        });
      });
      var shohaHead = document.createElement("p");
      shohaHead.className = "meta";
      shohaHead.textContent = "諸派は党派ごとに設定します（小選挙区・比例とも党派別の値を使います）。";
      fixedWrap.appendChild(shohaHead);
      engine.SHOHA_PARTIES.filter(function (party) {
        return presentShoha[party.id];
      }).forEach(function (party) {
        fixedWrap.appendChild(fixedSliderRow(
          partyTag("shoha") + " " + esc(party.name),
          state.shohaFixedVoteShares[party.id],
          function (v) { state.shohaFixedVoteShares[party.id] = v; },
          function (rate) {
            return engine.voteFactor(party.id, rate, state.fixedVoteShares,
              state.shohaFixedVoteShares);
          },
          party.name + "の固定票割合"));
      });
    }
    // 思想座標4軸（公約に基づく暫定評価）。無所属・諸派は座標なし。
    var ideologyWrap = document.getElementById("ideology-sliders");
    if (ideologyWrap) {
      ideologyWrap.innerHTML = "";
      GROUPS.filter(function (g) {
        return engine.IDEOLOGY_COORDS_DEFAULT[g.id];
      }).forEach(function (g) {
        var box = document.createElement("div");
        box.className = "ideology-party";
        var html = '<div class="ideology-party-name">' + partyTag(g.id) + "</div>";
        engine.IDEOLOGY_AXES.forEach(function (axis, i) {
          html += '<div class="ideology-row">' +
            '<span class="ideology-axis">' + esc(axis.name) + "</span>" +
            '<span class="ideology-pole">' + esc(axis.negative) + " -5</span>" +
            '<input type="range" min="-5" max="5" step="0.5" value="' +
            state.ideologyCoords[g.id][i] + '" data-axis="' + i +
            '" aria-label="' + esc(g.name) + "の" + esc(axis.name) + '">' +
            '<span class="ideology-pole">+5 ' + esc(axis.positive) + "</span>" +
            '<span class="val"></span></div>';
        });
        box.innerHTML = html;
        box.querySelectorAll("input[type=range]").forEach(function (input) {
          var val = input.parentNode.querySelector(".val");
          function show() {
            var v = parseFloat(input.value);
            state.ideologyCoords[g.id][Number(input.dataset.axis)] = v;
            val.textContent = (v > 0 ? "+" : "") + v;
            updateTransferExample();
          }
          input.addEventListener("input", show);
          show();
        });
        ideologyWrap.appendChild(box);
      });
    }
    updateTransferExample();
  }
  renderSliders();
  document.getElementById("reset-support").addEventListener("click", function () {
    GROUPS.forEach(function (g) { state.support[g.id] = state.supportRef[g.id]; });
    state.fixedVoteShares = defaultFixedVoteShares();
    state.shohaFixedVoteShares = defaultShohaFixedVoteShares();
    state.indFixedVoteShares = {};
    state.ideologyCoords = defaultIdeologyCoords();
    renderSliders(); renderCandidates();
    saveSettings();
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
  function partyNameOf(party) {
    var g = groupById[engine.PARTY_TO_GROUP[party] || "shoha"];
    return g ? g.name : party;
  }
  // 配分の重みの根拠を短く表示する
  function transferReasonText(auto) {
    if (auto.kind === "noCoord") return "無所属・諸派のため重み30%";
    if (auto.kind === "sameParty") return "同政党内のため重み90%";
    return "思想座標の距離 " + auto.distance.toFixed(1) +
      (auto.allied ? "・連立／推薦関係で+15" : "");
  }
  function fmtPct(v, manual) {
    return (manual ? String(Math.round(v)) : v.toFixed(1)) + "%";
  }
  // 同じ選挙区の残存候補（配分先）。districtCands は配置後の候補者一覧。
  function allocationRecipients(c, districtCands) {
    return (districtCands || []).filter(function (o) {
      return o.id !== c.id && !o.prOnly && !state.withdrawn[o.id];
    });
  }
  function resolveAllocationFor(c, recipients) {
    var manual = Object.prototype.hasOwnProperty.call(
      state.voteAllocations, c.id);
    return engine.resolveVoteAllocation({
      fromParty: effParty(c),
      fromProfile: data.profiles[c.id],
      recipients: recipients.map(function (o) {
        return { id: o.id, party: effParty(o), profile: data.profiles[o.id] };
      }),
      coords: state.ideologyCoords,
      manualShares: manual ? state.voteAllocations[c.id] : null
    });
  }
  // 不出馬候補の票の配分内訳と、配分先ごとのスライダー。
  // 初期値は残存候補全員へのイデオロギー別自動配分（合計80%まで、
  // 最低20%は棄権・白票）。スライダーを動かすと手動配分になり
  // （合計100%まで配分でき、他候補を0にすれば一本化できる）、
  // 思想座標を変更しても上書きされない。「自動配分に戻す」で戻せる。
  // 手動配分の配分先が不出馬・他選挙区になった分は再正規化せず
  // 棄権扱いとして表示する。自動配分は残存候補で再計算される。
  function allocationRowHtml(c, districtCands, withdrawnShares) {
    var recipients = allocationRecipients(c, districtCands);
    var recipientById = {};
    recipients.forEach(function (o) { recipientById[o.id] = o; });
    var resolved = resolveAllocationFor(c, recipients);
    var manual = resolved.manual;
    var share = withdrawnShares && withdrawnShares[c.id];
    var html = '<div class="transfer-row allocation-row" data-allocation-for="' +
      c.id + '">' +
      '<div class="allocation-head">' +
      '<span class="transfer-label">票の配分（' +
      (manual ? "手動" : "自動") + "）</span>" +
      (typeof share === "number"
        ? '<span class="meta">予測得票率 ' + share.toFixed(1) + "%</span>" : "") +
      '<span class="meta allocation-total">合計 ' +
      fmtPct(resolved.totalShare, manual) + " / 棄権・白票 " +
      fmtPct(resolved.abstentionShare, manual) + "</span>" +
      (manual
        ? '<button data-allocation-auto="' + c.id + '">自動配分に戻す</button>'
        : '<span class="meta">思想座標の近さで残存候補全員へ配分（合計80%まで）</span>') +
      '<span class="meta allocation-warning"></span></div>';
    if (!recipients.length) {
      html += '<div class="allocation-line"><span class="meta">' +
        "残存候補がいないため全て棄権・白票扱いになります</span></div>";
    }
    // 重みの大きい順に表示（手動調整で並びが跳ねないよう重み基準）
    resolved.allocations.slice().sort(function (a, b) {
      return b.weight - a.weight;
    }).forEach(function (a) {
      var o = recipientById[a.toId];
      html += '<div class="allocation-line">' +
        '<span class="allocation-name">' + esc(o.name) + "（" +
        esc(partyNameOf(effParty(o))) + "）</span>" +
        '<label class="transfer-rate">' +
        '<input type="range" min="0" max="100" step="1" value="' +
        Math.round(a.share) + '" data-allocation-from="' + c.id +
        '" data-allocation-to="' + a.toId + '" aria-label="' +
        esc(c.name) + "から" + esc(o.name) + 'への配分"> ' +
        '<span class="transfer-rate-val allocation-val">' +
        fmtPct(a.share, manual) + "</span></label>" +
        '<span class="meta">重み ' + Math.round(a.weight) + "%（" +
        transferReasonText(a) + "）" +
        (typeof share === "number" && a.share > 0
          ? " → +" + (share * a.share / 100).toFixed(1) + "%ポイント"
          : "") + "</span></div>";
    });
    if (manual) {
      // 配分先が残存候補にいない手動配分は棄権扱い（再正規化しない）
      Object.keys(state.voteAllocations[c.id]).forEach(function (toId) {
        var v = state.voteAllocations[c.id][toId];
        if (recipientById[toId] || !(v > 0)) return;
        var home = candHome[toId];
        var why = !home ? "候補者がいない"
          : state.withdrawn[toId] ? "不出馬中"
          : currentDistrictOf(toId) !== currentDistrictOf(c.id)
            ? "同じ選挙区にいない" : "出馬していない";
        html += '<div class="allocation-line"><span class="meta">' +
          esc(home ? home.candidate.name : toId) + "への " +
          fmtPct(v, true) + " は" + why + "ため棄権扱い（再正規化しません）" +
          "</span></div>";
      });
    }
    html += '<div class="allocation-line"><span class="meta">' +
      (manual
        ? "手動配分は思想座標の変更で上書きされません。合計100%まで配分できます。"
        : resolved.normalized
          ? "自動配分は合計80%まで、残りは棄権・白票です（重み合計 " +
            Math.round(resolved.totalWeight) + "% を比例縮小）。"
          : "自動配分は合計80%まで、残りは棄権・白票です（重み合計が80%以下のためそのまま配分）。") +
      "</span></div></div>";
    return html;
  }
  // 手動配分を現在の自動配分（整数%に丸め）から作る。既に手動なら何もしない。
  function ensureManualAllocation(fromId) {
    if (Object.prototype.hasOwnProperty.call(state.voteAllocations, fromId)) {
      return state.voteAllocations[fromId];
    }
    var c = candHome[fromId].candidate;
    var districtId = currentDistrictOf(fromId);
    var districtCands = Object.keys(candHome).filter(function (id) {
      return currentDistrictOf(id) === districtId;
    }).map(function (id) { return candHome[id].candidate; });
    var resolved = resolveAllocationFor(
      c, allocationRecipients(c, districtCands));
    var shares = {}, total = 0;
    resolved.allocations.forEach(function (a) {
      shares[a.toId] = Math.round(a.share);
      total += shares[a.toId];
    });
    // 丸めで100%を超えたら大きい配分から削る
    while (total > 100) {
      var biggest = null;
      Object.keys(shares).forEach(function (id) {
        if (biggest === null || shares[id] > shares[biggest]) biggest = id;
      });
      if (biggest === null || shares[biggest] <= 0) break;
      shares[biggest]--; total--;
    }
    state.voteAllocations[fromId] = shares;
    return shares;
  }

  // 小選挙区の無所属候補の固定票割合の初期値（区分による仮定）。
  // 区分が不明な場合は無所属グループ値を使う。
  function indFixedDefaultFor(c) {
    var dflt = engine.indFixedVoteDefault(c.status);
    if (dflt !== null) return dflt;
    var p = data.profiles[c.id];
    dflt = p ? engine.indFixedVoteDefault(p.status) : null;
    return dflt !== null ? dflt : state.fixedVoteShares.ind;
  }
  var IND_STATUS_LABEL = { "現": "現職", "前": "前職", "元": "元職", "新": "新人" };
  // 無所属候補ごとの固定票割合の操作行（候補者調整画面）。
  function indFixedRowHtml(c) {
    var dflt = indFixedDefaultFor(c);
    var hasOverride = typeof state.indFixedVoteShares[c.id] === "number";
    var value = hasOverride ? state.indFixedVoteShares[c.id] : dflt;
    var label = IND_STATUS_LABEL[c.status] || c.status || "区分不明";
    return '<div class="transfer-row ind-fixed-row">' +
      '<span class="transfer-label">無所属候補の固定票割合</span>' +
      '<label class="transfer-rate">' +
      '<input type="range" min="0" max="100" step="1" value="' + value +
      '" data-ind-fixed="' + c.id + '" aria-label="' + esc(c.name) +
      'の固定票割合"> ' +
      '<span class="transfer-rate-val ind-fixed-val">' + value + "%</span></label>" +
      '<span class="meta">初期値 ' + dflt + "%（" + esc(label) + "・仮定）" +
      (hasOverride ? "・手動設定" : "") + "</span>" +
      (hasOverride
        ? '<button data-ind-fixed-reset="' + c.id + '">初期値に戻す</button>'
        : "") +
      "</div>";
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
    // 不出馬候補の予測得票率（配分の原資）の表示用
    var withdrawnShares = null;
    if (Object.keys(state.withdrawn).some(function (k) { return state.withdrawn[k]; })) {
      withdrawnShares = runSimulation().withdrawnShares;
    }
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
          (!withdrawn &&
            Object.prototype.hasOwnProperty.call(state.voteAllocations, c.id)
            ? "・票の手動配分設定あり（不出馬時に有効）" : "") +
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
        if (effParty(c) === "ind" && !c.prOnly) {
          html += indFixedRowHtml(c);
        }
        if (withdrawn && !c.prOnly) {
          html += allocationRowHtml(c, byDistrict[d.districtId], withdrawnShares);
        }
      });
      div.innerHTML = html;
      wrap.appendChild(div);
    });
    var nWithdrawn = Object.keys(state.withdrawn).filter(function (k) { return state.withdrawn[k]; }).length;
    var nMoved = Object.keys(state.placement).length;
    var nManualAllocations = Object.keys(state.voteAllocations).filter(
      function (k) { return state.withdrawn[k]; }).length;
    document.getElementById("adjust-note").textContent =
      "表示 " + shown + "選挙区 / 不出馬 " + nWithdrawn +
      "人（票は自動配分・手動配分 " + nManualAllocations + "件） / 移動済み " + nMoved +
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
    wrap.querySelectorAll("[data-ind-fixed]").forEach(function (input) {
      input.addEventListener("input", function () {
        var id = input.dataset.indFixed;
        state.indFixedVoteShares[id] = parseFloat(input.value);
        var val = input.parentNode.querySelector(".ind-fixed-val");
        if (val) val.textContent = Math.round(parseFloat(input.value)) + "%";
      });
      input.addEventListener("change", function () {
        renderCandidates(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-ind-fixed-reset]").forEach(function (b) {
      b.addEventListener("click", function () {
        delete state.indFixedVoteShares[b.dataset.indFixedReset];
        renderCandidates(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-allocation-to]").forEach(function (input) {
      input.addEventListener("input", function () {
        var fromId = input.dataset.allocationFrom;
        var toId = input.dataset.allocationTo;
        var shares = ensureManualAllocation(fromId);
        var others = Object.keys(shares).reduce(function (a, id) {
          return a + (id === toId ? 0 : shares[id]);
        }, 0);
        var wanted = parseFloat(input.value);
        var max = Math.max(0, 100 - others);
        var value = Math.min(wanted, max);
        if (value !== wanted) input.value = value;
        shares[toId] = value;
        var box = input.closest(".allocation-row");
        if (box) {
          // 初めて手動化した場合は他候補の表示も手動値（整数%）に揃える
          box.querySelectorAll("[data-allocation-to]").forEach(function (el) {
            var v = shares[el.dataset.allocationTo] || 0;
            el.value = v;
            var val = el.parentNode.querySelector(".allocation-val");
            if (val) val.textContent = Math.round(v) + "%";
          });
          var c = candHome[fromId].candidate;
          var districtId = currentDistrictOf(fromId);
          var recipients = Object.keys(candHome).filter(function (id) {
            return currentDistrictOf(id) === districtId;
          }).map(function (id) { return candHome[id].candidate; });
          var resolved = resolveAllocationFor(
            c, allocationRecipients(c, recipients));
          var totalEl = box.querySelector(".allocation-total");
          if (totalEl) {
            totalEl.textContent = "合計 " + Math.round(resolved.totalShare) +
              "% / 棄権・白票 " + Math.round(resolved.abstentionShare) + "%";
          }
          var warn = box.querySelector(".allocation-warning");
          if (warn) {
            warn.textContent = value !== wanted
              ? "合計が100%を超えるため制限しました" : "";
          }
        }
      });
      input.addEventListener("change", function () {
        renderCandidates(); saveSettings();
      });
    });
    wrap.querySelectorAll("[data-allocation-auto]").forEach(function (b) {
      b.addEventListener("click", function () {
        delete state.voteAllocations[b.dataset.allocationAuto];
        renderCandidates(); saveSettings();
      });
    });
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
        delete state.voteAllocations[id]; delete state.indFixedVoteShares[id];
        Object.keys(state.voteAllocations).forEach(function (fromId) {
          delete state.voteAllocations[fromId][id];
        });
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
    state.voteAllocations = {}; state.indFixedVoteShares = {};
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
    html += "<dt>特性タグ</dt><dd>" + traitTagsHtml(engine.traitTags(p)) + "</dd>";
    if (p.career) html += "<dt>略歴</dt><dd>" + esc(p.career) + "</dd>";
    html += "<dt>学歴</dt><dd>" + esc(p.education || "記載なし") + "</dd>";
    if (p.localExperience && p.localExperience.length)
      html += "<dt>地方経験</dt><dd>" + esc(p.localExperience.join("・")) + "</dd>";
    html += "<dt>推薦・支持</dt><dd>" + esc(p.recommendation || "記載なし") + "</dd>";
    html += "<dt>政策スタンス（朝日・東大谷口研究室調査、2012年）</dt><dd>" +
      policyHtml(POLICY_Q, p.policy, "この候補者の回答データがありません") + "</dd>";
    html += "</dl>";
    document.getElementById("profile-body").innerHTML = html;
    document.getElementById("profile-modal").classList.remove("hidden");
  }
  var SENATE_POLICY_Q = ["普天間移設", "小さな政府", "子ども手当廃止",
    "高速道路無料化", "郵政民営化", "消費税引き上げ"];
  function showSenateProfile(id) {
    var m = data.senateMembers.filter(function (x) { return x.id === id; })[0];
    var p = data.senateProfiles && data.senateProfiles[id];
    if (!m) return;
    var html = "<h3>" + esc(m.name) +
      (p && p.reading ? "（" + esc(p.reading) + "）" : "") + "（参議院議員）</h3><dl>";
    html += "<dt>政党 / 会派</dt><dd>" + esc(m.party || "") +
      (m.group ? " / " + esc(m.group) : "") + "</dd>";
    html += "<dt>選挙区・区分</dt><dd>" + esc(m.constituency || "") +
      "（" + m.termEndYear + "年改選）</dd>";
    if (p) {
      html += "<dt>特性タグ</dt><dd>" + traitTagsHtml(engine.traitTags(p)) + "</dd>";
      html += "<dt>新・現・元 / 参院当選回数</dt><dd>" +
        esc(p.statusAtElection || "—") + " / " +
        (typeof p.senateWins === "number"
          ? p.senateWins + "回（" + p.electionYear + "年当選分を含む表示）" : "—") + "</dd>";
      if (p.ageAtElection) html += "<dt>年齢</dt><dd>" + p.ageAtElection +
        "歳（" + p.electionYear + "年参院選時点）</dd>";
      if (p.career) html += "<dt>略歴</dt><dd>" + esc(p.career) +
        "（" + p.electionYear + "年参院選時点）</dd>";
      html += "<dt>学歴</dt><dd>" + esc(p.education || "記載なし") + "</dd>";
      if (p.birthplace) html += "<dt>出身地</dt><dd>" + esc(p.birthplace) + "</dd>";
      if (p.localExperience && p.localExperience.length)
        html += "<dt>地方経験</dt><dd>" + esc(p.localExperience.join("・")) + "</dd>";
      html += "<dt>推薦・支持</dt><dd>" + esc(p.recommendation || "記載なし") + "</dd>";
      html += "<dt>政策スタンス（朝日・東大調査、" + p.electionYear + "年）</dt><dd>" +
        policyHtml(SENATE_POLICY_Q, p.policy,
          p.electionYear === 2007
            ? "2007年参院選分は政策スタンスが未収録です"
            : "この議員の回答データがありません") + "</dd>";
      if (p.source) html += "<dt>出典</dt><dd>" + esc(p.source) + "</dd>";
      if (p.note) html += "<dt>注記</dt><dd>" + esc(p.note) + "</dd>";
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

  // ---- 開票（結果表示） ----
  function runSimulation() {
    state.result = engine.simulate(data, {
      supportFactors: supportFactors(),
      fixedVoteShares: state.fixedVoteShares,
      shohaFixedVoteShares: state.shohaFixedVoteShares,
      indFixedVoteShares: state.indFixedVoteShares,
      ideologyCoords: state.ideologyCoords,
      voteAllocations: state.voteAllocations,
      withdrawn: state.withdrawn,
      placement: state.placement,
      partyOverrides: state.partyOverrides,
      extraCandidates: state.extraCandidates,
      prDisabled: state.prDisabled,
      prRanks: state.prRanks,
      prOrder: state.prOrder
      // 内閣布陣は選挙結果に影響しないため渡さない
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
      var transferNote = (dr.allocations && dr.allocations.length)
        ? '<div class="meta">票の配分: ' + dr.allocations.map(function (a) {
            var parts = (dr.transfers || []).filter(function (t) {
              return t.fromId === a.fromId;
            }).map(function (t) {
              return esc(t.toName) + " " + Math.round(t.share) + "%（+" +
                t.amount.toFixed(1) + "%ポイント）";
            });
            return esc(a.fromName) + "（" + esc(partyNameOf(a.fromParty)) +
              (a.manual ? "・手動" : "・自動") + "）→" +
              (parts.length ? parts.join("、") : "配分先なし") +
              "／棄権・白票 " + Math.round(a.abstentionShare) + "%";
          }).join("；") + "</div>"
        : "";
      html += "<tr><td>" + esc(dr.district.districtName) + transferNote + "</td>" +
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

  // 直近のシミュレーションでの惜敗率（同順位内の表示順・表示値に使う）
  var prSeki = {};
  // 現在の名簿（史実名簿＋新規擁立）。各候補に実効順位 effRank を持たせ、
  // 順位昇順 → 同順位内は惜敗率降順 → 名簿内の並び順で並べる。
  // 実効順位はエンジンと同じ規則（prRanks 指定 > 史実順位、旧形式の
  // prOrder のみの場合は並び順の位置）。
  function currentPrList(blockId, party) {
    var raw = ((data.proportionalLists[blockId] || {})[party] || []).slice();
    state.extraCandidates.forEach(function (c) {
      if (!c.dual && !c.prOnly) return;
      var b = c.prBlock || (districtById[c.districtId] || {}).proportionalBlock;
      if (b !== blockId) return;
      if ((state.partyOverrides[c.id] || c.party) !== party) return;
      raw.push({ name: c.name, rank: c.prRank || 999, candidateId: c.id,
                 dual: !!c.dual, status: c.status || "新", isExtra: true });
    });
    var key = blockId + "|" + party;
    var order = state.prOrder[key];
    var hasRanks = Object.prototype.hasOwnProperty.call(state.prRanks, key);
    var overrides = hasRanks ? (state.prRanks[key] || {}) : null;
    var entries = raw.map(function (e, idx) {
      var copy = {};
      Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
      if (overrides && typeof overrides[e.candidateId] === "number") {
        copy.effRank = Math.max(1, Math.floor(overrides[e.candidateId]));
      } else if (!overrides && order) {
        var oi = order.indexOf(e.candidateId);
        copy.effRank = oi >= 0 ? oi + 1 : order.length + e.rank;
      } else {
        copy.effRank = e.rank;
      }
      copy._origIndex = idx;
      copy._orderIndex = order ? order.indexOf(e.candidateId) : -1;
      return copy;
    });
    entries.sort(function (a, b2) {
      if (a.effRank !== b2.effRank) return a.effRank - b2.effRank;
      var sa = a.dual && typeof prSeki[a.candidateId] === "number" ? prSeki[a.candidateId] : 0;
      var sb = b2.dual && typeof prSeki[b2.candidateId] === "number" ? prSeki[b2.candidateId] : 0;
      if (sa !== sb) return sb - sa;
      var oa = a._orderIndex >= 0 ? a._orderIndex : 1e9 + a._origIndex;
      var ob = b2._orderIndex >= 0 ? b2._orderIndex : 1e9 + b2._origIndex;
      if (oa !== ob) return oa - ob;
      return a._origIndex - b2._origIndex;
    });
    return entries;
  }
  function setPrOrder(blockId, party, entries) {
    state.prOrder[blockId + "|" + party] = entries.map(function (e) { return e.candidateId; });
  }
  // 編集対象名簿の順位指定を実体化する。旧形式（prOrder のみ）の名簿を
  // 初めて編集するときは、現在の実効順位を全員分 prRanks に書き出してから
  // 編集を適用し、従来の並びを壊さない。
  function ensurePrRanks(blockId, party) {
    var key = blockId + "|" + party;
    if (!Object.prototype.hasOwnProperty.call(state.prRanks, key)) {
      var ranks = {};
      currentPrList(blockId, party).forEach(function (e) { ranks[e.candidateId] = e.effRank; });
      state.prRanks[key] = ranks;
    }
    return state.prRanks[key];
  }

  function renderPrLists() {
    var wrap = document.getElementById("pr-list");
    if (!wrap) return;
    // 同順位内は惜敗率順に表示するため、現在の設定で一度シミュレーションする
    var sim = runSimulation();
    prSeki = {};
    Object.keys(sim.candResult).forEach(function (id) {
      prSeki[id] = sim.candResult[id].sekihairitsu;
    });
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
      var tieCounts = {};
      entries.forEach(function (e) { tieCounts[e.effRank] = (tieCounts[e.effRank] || 0) + 1; });
      var html = "<h4>" + partyTag(party) + " 名簿 " + entries.length + "人</h4>";
      visible.forEach(function (e) {
        var off = !!state.prDisabled[e.candidateId];
        if (off) disabled++;
        var home = candHome[e.candidateId];
        var tied = tieCounts[e.effRank] > 1;
        var seki = e.dual && typeof prSeki[e.candidateId] === "number"
          ? "・予測惜敗率" + prSeki[e.candidateId].toFixed(1) + "%" : "";
        html += '<div class="cand-row' + (off ? " withdrawn" : "") + (tied ? " pr-tie" : "") + '">' +
          '<label class="switch" title="比例名簿の有効／無効">' +
          '<input type="checkbox" data-pr-toggle="' + e.candidateId + '"' + (off ? "" : " checked") + ">" +
          '<span class="switch-label">' + (off ? "無効" : "有効") + "</span></label>" +
          '<span class="meta">順位</span>' +
          '<input type="number" min="1" value="' + e.effRank + '" style="width:4em" ' +
          'title="同じ順位を複数の候補者に設定できます。同順位の重複候補は惜敗率順に当選が決まります" ' +
          'data-pr-rank="' + e.candidateId + '" data-pr-block="' + blockId +
          '" data-pr-party="' + party + '">' +
          (tied ? '<span class="pr-tie-badge">' + e.effRank + "位（同順位 " +
            tieCounts[e.effRank] + "人）</span>" : "") +
          '<button class="cand-name" data-profile="' + e.candidateId + '">' + esc(e.name) + "</button>" +
          '<span class="meta">' + esc(e.status || "") +
          (e.dual ? "・比例重複" + (home ? "（" + esc(districtById[currentDistrictOf(e.candidateId)].districtName) + "）" : "") : "・比例単独") +
          seki +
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
    // ↑↓: 表示上となり合う候補者と入れ替える。順位が異なる相手とは
    // 順位を交換し（同順位グループへ入る／出る）、同じ順位の相手とは
    // 名簿内の並び順だけを入れ替える（比例単独同士のタイブレーク用）。
    function movePr(btn, delta) {
      var blockId2 = btn.dataset.prBlock, party2 = btn.dataset.prParty;
      var entries = currentPrList(blockId2, party2);
      var id = btn.dataset.prUp || btn.dataset.prDown;
      var idx = entries.findIndex(function (e) { return e.candidateId === id; });
      var to = idx + delta;
      if (idx < 0 || to < 0 || to >= entries.length) return;
      var ranks = ensurePrRanks(blockId2, party2);
      var a = entries[idx], b2 = entries[to];
      if (a.effRank !== b2.effRank) {
        ranks[a.candidateId] = b2.effRank;
        ranks[b2.candidateId] = a.effRank;
      }
      var tmp = entries[idx]; entries[idx] = entries[to]; entries[to] = tmp;
      setPrOrder(blockId2, party2, entries);
      renderPrLists(); saveSettings();
    }
    wrap.querySelectorAll("[data-pr-up]").forEach(function (b) {
      b.addEventListener("click", function () { movePr(b, -1); });
    });
    wrap.querySelectorAll("[data-pr-down]").forEach(function (b) {
      b.addEventListener("click", function () { movePr(b, 1); });
    });
    // 順位入力: その候補者の順位だけを変更する。他の候補者と同じ順位を
    // 設定すれば同順位になり、重複候補間では惜敗率順に当選が決まる。
    // 他の候補者の順位は動かさない。
    wrap.querySelectorAll("[data-pr-rank]").forEach(function (input) {
      input.addEventListener("change", function () {
        var blockId2 = input.dataset.prBlock, party2 = input.dataset.prParty;
        var id = input.dataset.prRank;
        var entries = currentPrList(blockId2, party2);
        if (!entries.some(function (e) { return e.candidateId === id; })) return;
        var ranks = ensurePrRanks(blockId2, party2);
        ranks[id] = Math.max(1, parseInt(input.value, 10) || 1);
        // 名簿内の並び順では、同じ順位グループの末尾に置く
        var rest = entries.filter(function (e) { return e.candidateId !== id; });
        var moved = entries.find(function (e) { return e.candidateId === id; });
        var insertAt = rest.length;
        for (var i = 0; i < rest.length; i++) {
          if (rest[i].effRank > ranks[id]) { insertAt = i; break; }
        }
        rest.splice(insertAt, 0, moved);
        setPrOrder(blockId2, party2, rest);
        renderPrLists(); saveSettings();
      });
    });
  }
  prBlockFilter.addEventListener("change", renderPrLists);
  prPartyFilter.addEventListener("change", renderPrLists);
  document.getElementById("pr-search").addEventListener("input", renderPrLists);
  document.getElementById("reset-pr").addEventListener("click", function () {
    state.prDisabled = {}; state.prRanks = {}; state.prOrder = {};
    renderPrLists(); saveSettings();
  });

  // ---- 議員データ参照（解散前衆院479人・参院242人） ----
  var memberHouse = document.getElementById("member-house");
  var memberGroupFilter = document.getElementById("member-group-filter");
  var memberPartyFilter = document.getElementById("member-party-filter");
  var memberTagFilter = document.getElementById("member-tag-filter");
  memberTagFilter.innerHTML = '<option value="">全特性タグ</option>' +
    engine.TRAIT_TAGS.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.label) + "</option>";
    }).join("");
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
    var tagFilter = memberTagFilter.value;
    members.forEach(function (m) {
      var profile = isSenate ? (data.senateProfiles && data.senateProfiles[m.id])
                             : data.profiles[m.candidateId2012];
      m._tags = engine.traitTags(profile);
      m._wins = isSenate
        ? (profile && typeof profile.senateWins === "number" ? profile.senateWins : null)
        : houseWinsBeforeDissolution(m.candidateId2012);
      m._age = isSenate ? senateAge2012(profile)
                        : (profile && typeof profile.age === "number" ? profile.age : null);
    });
    var rows = members.filter(function (m) {
      var g = isSenate ? m.group : m.caucus;
      if (gf && g !== gf) return false;
      if (pf && m.party !== pf) return false;
      if (tagFilter && m._tags.indexOf(tagFilter) < 0) return false;
      if (q && (m.name + " " + (m.constituency || "") + " " + (m.party || "")).indexOf(q) < 0) return false;
      return true;
    });
    var sortMode = document.getElementById("member-sort").value;
    function numOr(a, b, fallback) {
      var x = typeof a === "number" ? a : fallback;
      var y = typeof b === "number" ? b : fallback;
      return x - y;
    }
    rows.sort(function (a, b) {
      if (sortMode === "wins-desc") return numOr(b._wins, a._wins, -1);
      if (sortMode === "wins-asc") return numOr(a._wins, b._wins, 999);
      if (sortMode === "age-desc") return numOr(b._age, a._age, -1);
      if (sortMode === "age-asc") return numOr(a._age, b._age, 999);
      if (sortMode === "party") {
        return String(a.party || "").localeCompare(String(b.party || ""), "ja") ||
          String(a.name).localeCompare(String(b.name), "ja");
      }
      return String(a.name).localeCompare(String(b.name), "ja");
    });
    var html = "<table><tr><th>氏名</th><th>政党</th><th>会派</th><th>選挙区・区分</th>" +
      "<th class='num'>当選回数</th><th class='num'>年齢</th><th>特性タグ</th><th>" +
      (isSenate ? "改選年" : "2012年出馬") + "</th></tr>";
    rows.forEach(function (m) {
      var groupId = MEMBER_PARTY_GROUP[m.party];
      html += "<tr><td>" +
        (isSenate
          ? '<button class="cand-name" data-senate-profile="' + m.id + '">' + esc(m.name) + "</button>"
          : m.candidateId2012
            ? '<button class="cand-name" data-profile="' + m.candidateId2012 + '">' + esc(m.name) + "</button>"
            : "<strong>" + esc(m.name) + "</strong>") +
        "</td><td>" + (groupId ? partyTag(groupId) + " " : "") + esc(m.party || "") +
        "</td><td>" + esc((isSenate ? m.group : m.caucus) || "") +
        "</td><td>" + esc(m.constituency || m.proportionalBlock || "") +
        (m.note ? '<div class="meta">' + esc(m.note) + "</div>" : "") +
        "</td><td class='num'>" + (m._wins === null ? "—" : m._wins + "回") +
        "</td><td class='num'>" + (m._age === null ? "—" : m._age + "歳") +
        "</td><td>" + traitTagsHtml(m._tags) + "</td><td>" +
        (isSenate ? esc(m.termEndYear || "") : (m.ranIn2012 ? "出馬" : "不出馬")) +
        "</td></tr>";
    });
    html += "</table>";
    var wrap = document.getElementById("member-list");
    wrap.innerHTML = html;
    bindCandidateButtons(wrap);
    wrap.querySelectorAll("[data-senate-profile]").forEach(function (b) {
      b.addEventListener("click", function () { showSenateProfile(b.dataset.senateProfile); });
    });
    document.getElementById("member-note").textContent =
      (isSenate ? "参議院" : "衆議院（解散前）") + " 表示 " + rows.length + " / " + members.length + "人";
  }
  memberHouse.addEventListener("change", function () { refreshMemberFilters(); renderMembers(); });
  memberGroupFilter.addEventListener("change", renderMembers);
  memberPartyFilter.addEventListener("change", renderMembers);
  memberTagFilter.addEventListener("change", renderMembers);
  document.getElementById("member-search").addEventListener("input", renderMembers);
  document.getElementById("member-sort").addEventListener("change", renderMembers);
  refreshMemberFilters();

  // ---- 開票（速報表示・地図・テロップ演出）----
  var counting = window.SimCounting;
  // 選挙区マップ: 日本地図の形は模さず、都道府県ごとの行に選挙区セルを
  // 大きめに並べる（北海道から沖縄まで、選挙区番号順）。色分けの進行が見やすい。
  var cs = null; // 開票速報の状態

  function buildCountingMap() {
    var byPref = {}, prefOrder = [];
    data.constituencies.forEach(function (d) {
      if (!byPref[d.prefecture]) { byPref[d.prefecture] = []; prefOrder.push(d.prefecture); }
      byPref[d.prefecture].push(d);
    });
    var html = "";
    prefOrder.forEach(function (pref) {
      var districts = byPref[pref].slice().sort(function (a, b) { return a.number - b.number; });
      html += '<div class="pref-row"><div class="pref-head">' + esc(pref) +
        ' <span class="pref-count" id="pref-count-' + esc(pref) + '">0/' + districts.length +
        '確定</span></div><div class="pref-cells">';
      districts.forEach(function (d) {
        html += '<button type="button" class="district-cell uncalled" id="cell-' + d.districtId +
          '" data-pref="' + esc(pref) + '" title="' + esc(d.districtName) + '（未確定）">' +
          '<span class="cell-num">' + d.number + '</span>' +
          '<span class="cell-name"></span></button>';
      });
      html += "</div></div>";
    });
    document.getElementById("counting-map").innerHTML = html;
    document.getElementById("counting-legend").innerHTML = GROUPS.map(function (g) {
      return '<span><span class="swatch" style="background:' + g.color + '"></span>' + esc(g.name) + "</span>";
    }).join("") + '<span><span class="swatch uncalled-swatch"></span>未確定</span>';
  }

  // 比例11ブロック表示: ブロックごとに定数分のセル。当選者名入り。
  function buildCountingPr(result) {
    cs.prSummary = counting.prBlockSummary(result, engine);
    var html = "";
    cs.prSummary.forEach(function (bs) {
      html += '<div class="pref-row pr-block-row" id="pr-block-' + bs.block.id + '">' +
        '<div class="pref-head">' + esc(bs.block.name) + 'ブロック' +
        '<span class="pref-count">定数' + bs.seats + '・<span class="pr-state">未確定</span></span></div>' +
        '<div><div class="pref-cells">';
      bs.cells.forEach(function (cell, i) {
        html += '<button type="button" class="district-cell pr-cell uncalled" ' +
          'id="pr-cell-' + bs.block.id + "-" + i + '" title="' +
          esc(bs.block.name) + 'ブロック（未確定）">' +
          '<span class="cell-num">' + (i + 1) + '</span><span class="cell-name"></span></button>';
      });
      html += '</div><div class="pr-block-detail meta">配分確定後に政党別議席・得票率を表示します</div></div></div>';
    });
    document.getElementById("counting-pr").innerHTML = html;
  }

  function revealPrBlock(br, minute) {
    var bs = (cs.prSummary || []).filter(function (x) { return x.block.id === br.block.id; })[0];
    if (!bs) return;
    bs.cells.forEach(function (cell, i) {
      var el = document.getElementById("pr-cell-" + bs.block.id + "-" + i);
      if (!el) return;
      if (!cell) {
        el.className = "district-cell pr-cell vacant";
        el.title = bs.block.name + "ブロック 空席（候補者不足）";
        el.querySelector(".cell-name").textContent = "空席";
        return;
      }
      var g = groupById[cell.group];
      el.className = "district-cell pr-cell just-called";
      el.style.background = g.color;
      el.style.color = g.text || "#fff";
      el.title = bs.block.name + "ブロック " + cell.name + "（" + g.name +
        "）比例当選確実 " + counting.clockLabel(minute);
      el.querySelector(".cell-name").textContent = cell.name;
      el.onclick = function () { showProfile(cell.candidateId); };
      setTimeout(function () { el.classList.remove("just-called"); }, 2000);
    });
    var row = document.getElementById("pr-block-" + bs.block.id);
    if (row) {
      row.querySelector(".pr-state").textContent =
        "確定 " + counting.clockLabel(minute);
      row.querySelector(".pr-block-detail").innerHTML = bs.parties
        .filter(function (pr) { return pr.seats > 0 || pr.votesShare >= 1; })
        .map(function (pr) {
          return partyTag(pr.party) + " " + pr.winnerCount + "議席（得票率" +
            pr.votesShare.toFixed(1) + "%）";
        }).join("　");
    }
  }

  function updatePrefCounts() {
    var counts = {}, totals = {};
    document.querySelectorAll("#counting-map .district-cell").forEach(function (cell) {
      var pref = cell.dataset.pref;
      totals[pref] = (totals[pref] || 0) + 1;
      if (!cell.classList.contains("uncalled")) counts[pref] = (counts[pref] || 0) + 1;
    });
    Object.keys(totals).forEach(function (pref) {
      var el = document.getElementById("pref-count-" + pref);
      if (el) el.textContent = (counts[pref] || 0) + "/" + totals[pref] + "確定";
    });
  }

  // 開票画面内の速報／結果切り替え。結果表示へ切り替えると最終結果を
  // 再計算して表示する。速報表示へ戻っても開票の進行状態は保持される
  // （未開始なら初期化する）。
  function setCountingView(view) {
    countingView = view;
    var live = view !== "results";
    document.getElementById("counting-live").classList.toggle("hidden", !live);
    document.getElementById("counting-results").classList.toggle("hidden", live);
    [["counting-view-live", live], ["counting-view-results", !live]]
      .forEach(function (pair) {
        var btn = document.getElementById(pair[0]);
        btn.classList.toggle("active", pair[1]);
        btn.setAttribute("aria-selected", pair[1] ? "true" : "false");
      });
    if (!live) renderResults();
    else if (!cs) initCounting();
  }
  document.getElementById("counting-view-live").addEventListener("click", function () {
    if (countingAutoTimer) { clearTimeout(countingAutoTimer); countingAutoTimer = null; }
    setCountingView("live");
    setHash("counting");
  });
  document.getElementById("counting-view-results").addEventListener("click", function () {
    if (countingAutoTimer) { clearTimeout(countingAutoTimer); countingAutoTimer = null; }
    setCountingView("results");
    setHash("results");
  });

  function initCounting() {
    if (cs && cs.timer) clearInterval(cs.timer);
    if (countingAutoTimer) { clearTimeout(countingAutoTimer); countingAutoTimer = null; }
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
    buildCountingPr(result);
    document.getElementById("ticker-log").innerHTML = "";
    document.getElementById("counting-recent").innerHTML = "";
    document.getElementById("ticker-text").textContent = "開票開始を押してください";
    document.getElementById("counting-to-results").classList.add("hidden");
    document.getElementById("counting-start").disabled = false;
    document.getElementById("counting-pause").disabled = true;
    renderCountingBoard();
    updateCountingClock();
    setCountingView("live");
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
          cell.className = "district-cell just-called";
          cell.style.background = g.color;
          cell.style.color = g.text || "#fff";
          cell.title = dr.district.districtName + " " + dr.winner.name + "（" + g.name +
            "）当選確実 " + counting.clockLabel(ev.minute);
          cell.querySelector(".cell-name").textContent = dr.winner.name;
          cell.onclick = function () { showProfile(dr.winner.id); };
          (function (c) {
            setTimeout(function () { c.classList.remove("just-called"); }, 2000);
          })(cell);
        }
        recent.push(ev);
      }
      if (ev.type === "pr") revealPrBlock(ev.blockResult, ev.minute);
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
    updatePrefCounts();
    if (cs.eventIndex >= cs.timeline.events.length) finishCounting();
  }

  function finishCounting() {
    if (cs.finished) return;
    cs.finished = true;
    if (cs.timer) { clearInterval(cs.timer); cs.timer = null; }
    document.getElementById("counting-pause").disabled = true;
    document.getElementById("counting-start").disabled = true;
    document.getElementById("counting-to-results").classList.remove("hidden");
    renderResults(); // 結果表示を先に用意しておく
    // 開票終了後は結果表示へ自然につなげる（速報表示に留まりたい場合は
    // 「速報」ボタンで自動遷移を取り消せる。他画面へ移った場合も遷移しない）
    if (countingAutoTimer) clearTimeout(countingAutoTimer);
    countingAutoTimer = setTimeout(function () {
      countingAutoTimer = null;
      if (countingView === "live" &&
          document.getElementById("screen-counting").classList.contains("active")) {
        setCountingView("results");
        setHash("results");
      }
    }, 1500);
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
    if (countingAutoTimer) { clearTimeout(countingAutoTimer); countingAutoTimer = null; }
    setCountingView("results");
    setHash("results");
  });

  // ---- 内閣編成（解散前）・首班指名・組閣（開票後） ----
  // 閣僚候補プール: 解散前衆院479人・参院242人・民間人（森本敏）。
  // 内閣編成（解散前）は重複人物も含め全員を表示する。首班指名・
  // 組閣では、衆院に立候補している転じた議員の参院側レコードを
  // 除いたプールを使う（engine.filterSenateMembers）。
  var HIST_BY_NAME = {};
  engine.HISTORICAL_CABINET.forEach(function (e) { HIST_BY_NAME[e.name] = e; });
  // {name, house, partyName, caucus, constituency, group, tags, wins, age,
  //  cabinetExperience, ...} wins は解散前時点の当選回数、age は2012年時点。
  var memberPool = [];
  data.houseMembers.forEach(function (m) {
    var profile = data.profiles[m.candidateId2012];
    // プロフィールがない史実閣僚（滝実）は布陣エントリの略歴でタグ判定する
    if (!profile && HIST_BY_NAME[m.name] && HIST_BY_NAME[m.name].career) {
      profile = { career: HIST_BY_NAME[m.name].career };
    }
    memberPool.push({
      name: m.name, house: "衆", partyName: m.party, caucus: m.caucus || "",
      constituency: m.constituency || m.proportionalBlock || "",
      group: MEMBER_PARTY_GROUP[m.party] || "ind",
      candidateId: m.candidateId2012 || undefined,
      tags: engine.traitTags(profile),
      wins: houseWinsBeforeDissolution(m.candidateId2012),
      age: profile && typeof profile.age === "number" ? profile.age : null,
      cabinetExperience: engine.hasCabinetExperience(profile),
      label: m.name + "（衆・" + m.party + (m.constituency ? "・" + m.constituency : "") + "）"
    });
  });
  data.senateMembers.forEach(function (m) {
    var profile = data.senateProfiles && data.senateProfiles[m.id];
    memberPool.push({
      name: m.name, house: "参", partyName: m.party, caucus: m.group || "",
      constituency: m.constituency || "",
      group: MEMBER_PARTY_GROUP[m.party] || "ind",
      senateId: m.id, houseType: "senate",
      tags: engine.traitTags(profile),
      wins: profile && typeof profile.senateWins === "number" ? profile.senateWins : null,
      age: senateAge2012(profile),
      cabinetExperience: engine.hasCabinetExperience(profile),
      label: m.name + "（参・" + m.party + (m.constituency ? "・" + m.constituency : "") + "）"
    });
  });
  memberPool.push({ name: "森本敏", house: "民間", partyName: "無所属", caucus: "",
    constituency: "", group: "ind", houseWins: 0, status: "新",
    career: "防衛大臣（民間人）・防衛大学校教授",
    tags: engine.traitTags({ career: "防衛大臣（民間人）・防衛大学校教授" }),
    wins: null, age: null,
    cabinetExperience: engine.hasCabinetExperience(
      { career: "防衛大臣（民間人）・防衛大学校教授" }),
    label: "森本敏（民間人）" });
  // 人物キー（候補者ID・参院ID優先）で引く。同名の別人（金子恵美
  // など）や表記違い（髙木義明／高木義明など）はIDで区別・照合する。
  var poolByKey = {};
  memberPool.forEach(function (m) {
    var key = engine.personKey(m);
    if (key && !poolByKey[key]) poolByKey[key] = m;
  });
  // 氏名がプール内で一意な場合のみ氏名でも引ける表（旧形式設定の
  // 氏名だけのエントリ用）。同名が複数いる氏名は入れない。
  function uniqueNameIndex(entries) {
    var byName = {}, ambiguous = {};
    (entries || []).forEach(function (m) {
      if (!m || !m.name) return;
      if (byName[m.name] && engine.personKey(byName[m.name]) !== engine.personKey(m)) {
        ambiguous[m.name] = true;
      } else if (!byName[m.name]) {
        byName[m.name] = m;
      }
    });
    Object.keys(ambiguous).forEach(function (name) { delete byName[name]; });
    return byName;
  }
  var poolByName = uniqueNameIndex(memberPool);
  function poolEntryByPersonKey(pool, key) {
    if (!key) return null;
    return (pool || []).filter(function (m) {
      return engine.personKey(m) === key;
    })[0] || null;
  }
  function resolveUniquePoolByName(pool, name) {
    return engine.resolveUniquePersonByName(pool, name);
  }
  // 同名の別人がプールにいる場合だけ、表示に衆/参・政党・選挙区を添える。
  function personDisplayLabel(entry, pool) {
    if (!entry) return "";
    var name = entry.name || entry.member || "";
    var sameName = (pool || []).filter(function (m) {
      return m && m.name === name &&
        engine.personKey(m) !== engine.personKey(entry);
    });
    if (!sameName.length) return name;
    var detail = [entry.house, entry.partyName, entry.constituency]
      .filter(function (x) { return x; }).join("・");
    return detail ? name + "（" + detail + "）" : name;
  }
  // 投票先のID併記（氏名保存のまま同名別人を区別する）。
  function voteIdsFromEntry(entry) {
    var ids = {};
    if (entry && entry.candidateId) ids.candidateId = entry.candidateId;
    if (entry && entry.senateId) ids.senateId = entry.senateId;
    return ids;
  }
  // 保存済み投票先（氏名＋任意のID）をプール要素へ解決する。IDがあれば
  // IDで引き（氏名表記が違っていても本人）、IDがなければ氏名が一意な
  // 場合だけ引く。同名の別人が複数いて特定できない場合は null。
  function resolveVoteEntry(name, ids, pool) {
    if (!name && !ids) return null;
    if (ids && (ids.candidateId || ids.senateId)) {
      return poolEntryByPersonKey(pool, engine.personKey(ids));
    }
    return resolveUniquePoolByName(pool, name);
  }
  // エントリ（布陣行・投票先など）に対応するプール内人物を引く。
  // IDがあればID優先、なければ氏名が一意な場合のみ氏名で引く。
  function poolEntryFor(entry, entries) {
    if (!entry) return null;
    var list = entries || memberPool;
    if (engine.hasPersonId(entry)) {
      var key = engine.personKey(entry);
      var hit = poolEntryByPersonKey(list, key);
      if (hit) return hit;
      if (entries) return null;
      return poolByKey[key] || null;
    }
    return resolveUniquePoolByName(list, entry.name || entry.member);
  }
  // 旧設定の氏名だけの解散前内閣行へ、氏名が一意な場合に限りIDを補完
  // する（同名の別人がいる氏名は補完せず、別人を取り違えない）。
  function backfillCabinetLineupIds() {
    if (typeof memberPool === "undefined" || !memberPool.length) return;
    (state.cabinetLineup || []).forEach(function (row) {
      if (!row || !row.name || engine.hasPersonId(row)) return;
      var entry = resolveUniquePoolByName(memberPool, row.name);
      if (!entry) return;
      if (entry.candidateId) row.candidateId = entry.candidateId;
      if (entry.senateId) row.senateId = entry.senateId;
      if (entry.houseType && !row.house) row.house = entry.houseType;
    });
  }

  // 内閣構成サマリー表示。点数化はせず、事実のみを表示する。
  // infoByName: 人物キーまたは氏名 -> {age, house, cabinetExperience}
  function cabinetSummaryHtml(lineup, infoByName) {
    var sum = engine.cabinetSummary(lineup, infoByName);
    if (!sum.people) return "<h3>内閣の構成</h3><p>閣僚が選ばれていません。</p>";
    var parts = ["閣僚 " + sum.people + "人（" + sum.posts + "ポスト、兼任者は1人として計算）"];
    if (sum.averageAge !== null) {
      parts.push("平均年齢 " + sum.averageAge.toFixed(1) + "歳（年齢判明 " +
        sum.ageKnown + "人、2012年時点の概算）");
    }
    if (sum.experienceKnown) {
      parts.push("閣僚経験者 " + sum.cabinetExperienced + "人・初入閣 " +
        sum.firstTime + "人（略歴で判定可能 " + sum.experienceKnown + "人）");
    }
    parts.push("衆院議員 " + sum.house + "人・参院議員 " + sum.senate + "人" +
      (sum.otherHouse ? "・民間人等 " + sum.otherHouse + "人" : ""));
    return "<h3>内閣の構成</h3>" +
      '<div class="cabinet-summary">' + parts.join("／") + "</div>" +
      '<p class="meta">閣僚経験・初入閣は略歴の閣僚ポスト記載で判定します' +
      '（解散時点の史実内閣の閣僚は閣僚経験者として判定。性別データなし）。</p>';
  }
  // 構成サマリー用の人物情報表。人物キー（候補者ID・参院ID優先）で
  // 引き、同名の別人（金子恵美など）を区別する。氏名が一意な場合のみ
  // 氏名でも引けるようにする（氏名だけの旧形式行用）。
  // extraEntries は当選衆院議員など memberPool 外の人物一覧。
  // プール外の人物（滝実など）は布陣エントリの略歴から判定する。
  function summaryInfoFor(lineup, extraEntries) {
    var entries = memberPool.concat(extraEntries || []);
    var info = {};
    entries.forEach(function (m) {
      var key = engine.personKey(m);
      if (key) info[key] = m;
    });
    var byName = uniqueNameIndex(entries);
    Object.keys(byName).forEach(function (name) { info[name] = byName[name]; });
    (lineup || []).forEach(function (e) {
      var name = e && (e.name || e.member);
      if (!name) return;
      var key = engine.personKey(e);
      if (!info[key] && !info[name]) {
        info[key] = { age: null, house: null, cabinetExperience: null };
      }
      // プロフィールがなく判定できない人（滝実など）は布陣エントリの
      // 略歴（法務大臣など）で閣僚経験を判定する
      var cur = info[key] || info[name];
      if (cur && cur.cabinetExperience === null && e.career) {
        var merged = {};
        Object.keys(cur).forEach(function (k) { merged[k] = cur[k]; });
        merged.cabinetExperience =
          engine.hasCabinetExperience({ career: e.career });
        info[key] = merged;
      }
    });
    return info;
  }

  // プール内人物から内閣布陣エントリを作る。候補者ID・参院IDは
  // 選んだ人物のものだけを持たせ（同名の別人のIDを混ぜない）、
  // 史実閣僚は史実エントリの属性を引き継ぐ。
  function memberEntryFromPool(post, pool) {
    if (!pool) return null;
    var hist = HIST_BY_NAME[pool.name];
    // 史実エントリが同じ人物の場合のみ属性を引き継ぐ
    if (hist && engine.personKey(hist) !== engine.personKey(pool) &&
        (hist.candidateId || hist.senateId)) hist = null;
    var entry = { post: post, name: pool.name, group: pool.group };
    if (pool.candidateId) entry.candidateId = pool.candidateId;
    if (pool.senateId) entry.senateId = pool.senateId;
    var src = hist || pool;
    if (typeof src.houseWins === "number") entry.houseWins = src.houseWins;
    if (src.career) entry.career = src.career;
    if (src.house) entry.house = src.house;
    if (pool.houseType) entry.house = pool.houseType;
    if (typeof (src.termEndYear || pool.termEndYear) === "number")
      entry.termEndYear = src.termEndYear || pool.termEndYear;
    if (src.status || pool.status) entry.status = src.status || pool.status;
    return entry;
  }
  // 氏名から内閣布陣エントリを作る（旧形式設定の移行用。氏名が
  // プール内で一意な場合のみ解決する）。
  function memberEntry(post, name) {
    return memberEntryFromPool(post, poolByName[name]);
  }

  // ---- 兼任表示ヘルパー ----
  // 現在編集中の行（excludeIndex）を除いた、人物キー -> 他ポスト一覧。
  // ピッカーで「既に他ポストを兼任中」と分かるようにするために使う。
  // 同名の別人同士では兼任中バッジを共有しない。IDのない旧形式の行は、
  // 氏名がプール内で一意な場合だけその人物のキーへ寄せる。
  function otherPostsByPerson(rows, excludeIndex, pool) {
    var map = {};
    (rows || []).forEach(function (row, i) {
      if (i === excludeIndex || !row) return;
      var name = row.name || row.member;
      if (!name) return;
      var key = null;
      if (engine.hasPersonId(row)) {
        key = engine.personKey(row);
      } else {
        var entry = resolveUniquePoolByName(pool, name);
        key = entry ? engine.personKey(entry) : engine.personKey(row);
      }
      if (!key) return;
      (map[key] = map[key] || []).push(row.post);
    });
    return map;
  }

  // ---- 議員ピッカー（ポップアップ式選択）----
  // pool の各要素: {name, house:"衆"|"参"|"民間", partyName, caucus,
  //   constituency, group, tags, wins, age, candidateId?, senateId?}
  // 選択は人物キー（候補者ID・参院ID優先）で特定するため、同名の
  // 別人（金子恵美など）が並んでも選んだ行の人物がそのまま返る。
  // opts.assignments: {人物キー: [他ポスト,...]} があれば兼任中
  // バッジを表示する。既に他ポストに入っている人物も選択できる（兼任可能）。
  // 絞り込みの初期値は全政党・全会派で、該当者全員を表示する
  // （表示上限を付けると氏名順の後半の議員が検索なしでは選択できなく
  // なるため。プールは最大でも解散前衆院479＋参院242＋民間1＝722人、
  // 首班指名は衆院当選議員480＋参院（転じた議員の参院側を除く）
  // 232人＝712人で、全件描画しても問題ない規模）。
  var pickerState = null;
  function openPicker(opts) {
    pickerState = opts;
    document.getElementById("picker-title").textContent = opts.title || "議員を選択";
    var parties = [], caucuses = [];
    opts.pool.forEach(function (m) {
      if (m.partyName && parties.indexOf(m.partyName) < 0) parties.push(m.partyName);
      if (m.caucus && caucuses.indexOf(m.caucus) < 0) caucuses.push(m.caucus);
    });
    document.getElementById("picker-party").innerHTML =
      '<option value="">全政党</option>' + parties.sort().map(function (x) {
        return '<option value="' + esc(x) + '">' + esc(x) + "</option>";
      }).join("");
    document.getElementById("picker-caucus").innerHTML =
      '<option value="">全会派</option>' + caucuses.sort().map(function (x) {
        return '<option value="' + esc(x) + '">' + esc(x) + "</option>";
      }).join("");
    ["picker-search", "picker-constituency"]
      .forEach(function (id) { document.getElementById(id).value = ""; });
    document.getElementById("picker-house").value = "";
    document.getElementById("picker-party").value = "";
    document.getElementById("picker-caucus").value = "";
    document.getElementById("picker-tag").value = "";
    document.getElementById("picker-sort").value = "name";
    document.getElementById("picker-modal").classList.remove("hidden");
    renderPickerList();
  }
  function closePicker() {
    document.getElementById("picker-modal").classList.add("hidden");
    pickerState = null;
  }
  function renderPickerList() {
    if (!pickerState) return;
    var house = document.getElementById("picker-house").value;
    var q = document.getElementById("picker-search").value.trim();
    var party = document.getElementById("picker-party").value;
    var caucus = document.getElementById("picker-caucus").value;
    var cq = document.getElementById("picker-constituency").value.trim();
    var tagFilter = document.getElementById("picker-tag").value;
    var sortMode = document.getElementById("picker-sort").value;
    var rows = pickerState.pool.filter(function (m) {
      if (house && m.house !== house) return false;
      if (q && m.name.indexOf(q) < 0) return false;
      if (party && m.partyName !== party) return false;
      if (caucus && m.caucus !== caucus) return false;
      if (cq && (m.constituency || "").indexOf(cq) < 0) return false;
      if (tagFilter && (m.tags || []).indexOf(tagFilter) < 0) return false;
      return true;
    });
    function numOr(a, b, fallback) {
      var x = typeof a === "number" ? a : fallback;
      var y = typeof b === "number" ? b : fallback;
      return x - y;
    }
    rows.sort(function (a, b) {
      if (sortMode === "wins-desc") return numOr(b.wins, a.wins, -1);
      if (sortMode === "wins-asc") return numOr(a.wins, b.wins, 999);
      if (sortMode === "age-desc") return numOr(b.age, a.age, -1);
      if (sortMode === "age-asc") return numOr(a.age, b.age, 999);
      if (sortMode === "party") {
        return String(a.partyName).localeCompare(String(b.partyName), "ja") ||
          String(a.name).localeCompare(String(b.name), "ja");
      }
      return String(a.name).localeCompare(String(b.name), "ja");
    });
    var shown = rows; // 該当者全員を表示する（上限なし）
    var html = "<table><tr><th>衆/参</th><th>名前</th><th>政党</th>" +
      "<th>選挙区</th><th class='num'>当選回数</th><th class='num'>年齢</th>" +
      "<th>特性タグ</th><th></th></tr>";
    shown.forEach(function (m) {
      var assignments = pickerState.assignments || {};
      var others = assignments[engine.personKey(m)] || [];
      var concurrent = others.length
        ? ' <span class="concurrent-badge" title="兼任中: ' + esc(others.join("・")) +
          '">兼任中（他' + others.length + "ポスト）</span>" +
          '<br><span class="meta">' + esc(others.join("・")) + "</span>"
        : "";
      html += "<tr><td>" + esc(m.house) + "</td><td><strong>" + esc(m.name) + "</strong>" +
        concurrent + "</td>" +
        "<td>" + partyTag(m.group) + " " + esc(m.partyName || "") + "</td>" +
        "<td>" + esc(m.constituency || "") + "</td>" +
        "<td class='num'>" + (typeof m.wins === "number" ? m.wins + "回" : "—") + "</td>" +
        "<td class='num'>" + (typeof m.age === "number" ? m.age + "歳" : "—") + "</td>" +
        "<td>" + traitTagsHtml(m.tags) + "</td>" +
        '<td><button data-picker-select="' + esc(engine.personKey(m)) +
        '" data-picker-name="' + esc(m.name) + '">選択</button></td></tr>';
    });
    html += "</table>";
    if (!shown.length) html = "<p>条件に合う議員がいません。</p>";
    var wrap = document.getElementById("picker-list");
    wrap.innerHTML = html;
    document.getElementById("picker-note").textContent =
      "該当 " + rows.length + "人（全員表示）";
    wrap.querySelectorAll("[data-picker-select]").forEach(function (b) {
      b.addEventListener("click", function () {
        // 人物キーで特定する（同名の別人がいても選んだ行の人物を返す）
        var chosen = pickerState.pool.filter(function (m) {
          return engine.personKey(m) === b.dataset.pickerSelect;
        })[0];
        var cb = pickerState.onSelect;
        closePicker();
        if (cb) cb(chosen);
      });
    });
  }
  // 特性タグ絞り込みの選択肢（閣僚経験者・地方首長経験者など）
  document.getElementById("picker-tag").innerHTML =
    '<option value="">全特性タグ</option>' + engine.TRAIT_TAGS.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.label) + "</option>";
    }).join("");
  ["picker-house", "picker-party", "picker-caucus", "picker-tag", "picker-sort"]
    .forEach(function (id) {
      document.getElementById(id).addEventListener("change", renderPickerList);
    });
  ["picker-search", "picker-constituency"]
    .forEach(function (id) {
      document.getElementById(id).addEventListener("input", renderPickerList);
    });
  document.getElementById("picker-close").addEventListener("click", closePicker);
  document.getElementById("picker-cancel").addEventListener("click", closePicker);
  document.getElementById("picker-clear").addEventListener("click", function () {
    var cb = pickerState && pickerState.onSelect;
    closePicker();
    if (cb) cb(null);
  });
  document.getElementById("picker-modal").addEventListener("click", function (e) {
    if (e.target === this) closePicker();
  });

  function renderPreCabinet() {
    state.cabinetLineup = engine.sortCabinetPosts(state.cabinetLineup);
    var lineup = state.cabinetLineup;
    var isHistorical = JSON.stringify(lineup.map(function (e) { return e.post + "|" + e.name; })) ===
      JSON.stringify(engine.sortCabinetPosts(engine.HISTORICAL_CABINET).map(function (e) { return e.post + "|" + e.name; }));
    document.getElementById("cabinet-effect").innerHTML =
      (isHistorical
        ? "<p>現在の布陣は史実の野田第3次改造内閣です。</p>" : "") +
      cabinetSummaryHtml(lineup, summaryInfoFor(lineup));

    var html = '<div class="toolbar"><button id="reset-lineup">史実の野田第3次改造内閣に戻す</button></div>' +
      "<table><tr><th>ポスト</th><th>大臣</th><th>政党</th><th>特性タグ</th><th></th></tr>";
    lineup.forEach(function (row, i) {
      var pool = poolEntryFor(row);
      var tags = pool && pool.tags.length ? pool.tags
        : engine.traitTags({ career: row.career });
      html += "<tr><td>" + esc(row.post) + "</td><td>" +
        (row.name ? "<strong>" +
          esc(pool ? personDisplayLabel(pool, memberPool) : row.name) +
          "</strong> " : "（空席） ") +
        '<button data-pick-lineup="' + i + '">選択</button></td><td>' +
        (row.name ? partyTag(row.group) : "—") +
        "</td><td>" + (row.name ? traitTagsHtml(tags) : "—") +
        '</td><td><button data-remove-lineup-post="' + i + '">ポスト削除</button></td></tr>';
    });
    html += "</table>" +
      '<div class="toolbar"><input type="text" id="new-lineup-post" ' +
      'placeholder="内閣府特命担当大臣（○○担当）">' +
      '<button id="add-lineup-post">特命担当大臣を創設</button></div>';
    var wrap = document.getElementById("pre-cabinet");
    wrap.innerHTML = html;
    wrap.querySelectorAll("[data-pick-lineup]").forEach(function (b) {
      b.addEventListener("click", function () {
        var i = parseInt(b.dataset.pickLineup, 10);
        openPicker({
          title: state.cabinetLineup[i].post + " を選択",
          pool: memberPool,
          assignments: otherPostsByPerson(state.cabinetLineup, i, memberPool),
          onSelect: function (chosen) {
            if (!chosen) {
              state.cabinetLineup[i] = { post: state.cabinetLineup[i].post, name: "", group: "ind" };
            } else {
              state.cabinetLineup[i] =
                memberEntryFromPool(state.cabinetLineup[i].post, chosen);
            }
            state.result = null;
            renderPreCabinet(); saveSettings();
          }
        });
      });
    });
    wrap.querySelectorAll("[data-remove-lineup-post]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.cabinetLineup.splice(parseInt(b.dataset.removeLineupPost, 10), 1);
        state.result = null;
        renderPreCabinet(); saveSettings();
      });
    });
    document.getElementById("add-lineup-post").addEventListener("click", function () {
      var input = document.getElementById("new-lineup-post");
      var name = input.value.trim() || "内閣府特命担当大臣";
      if (name.indexOf("特命担当大臣") < 0) name = "内閣府特命担当大臣（" + name + "）";
      state.cabinetLineup.push({ post: name, name: "", group: "ind" });
      state.cabinetLineup = engine.sortCabinetPosts(state.cabinetLineup);
      renderPreCabinet(); saveSettings();
    });
    document.getElementById("reset-lineup").addEventListener("click", function () {
      state.cabinetLineup = engine.sortCabinetPosts(cloneLineup(engine.HISTORICAL_CABINET));
      state.result = null;
      renderPreCabinet(); saveSettings();
    });
  }

  // ---- 首班指名 ----
  // デフォルト投票先（史実の首班指名候補。2012年12月26日の指名選挙で
  // 各党が投票した人物）。公明党・社民党・国民新党の党首と日本未来の党の
  // 森裕子副代表は参議院議員のため、指名対象には参院議員も含める。
  // 民主党は野田佳彦代表が辞任を表明し、海江田万里が新代表・首班指名
  // 候補になった。日本未来の党代表・嘉田由紀子は国会議員でないため
  // 副代表の森裕子、国民新党代表は亀井静香でなく自見庄三郎（参院議員）。
  // 公明党は党首・山口那津男が自党候補だが、連立デフォルト
  // （engine.PM_COALITION_DEFAULTS）で安倍晋三を指名するのが初期値。
  // 新党大地代表・鈴木宗男は国会議員でないため党首を置かず、諸派・
  // 無所属とあわせて当選議員（いなければ参院議員）の当選回数最多を
  // デフォルトとする。
  var PM_LEADERS = {
    ldp: "安倍晋三", dpj: "海江田万里", ishin: "石原慎太郎",
    komei: "山口那津男", your: "渡辺喜美", mirai: "森裕子",
    jcp: "志位和夫", sdp: "福島瑞穂", pnp: "自見庄三郎"
  };
  function electedMembers(result) {
    // [{name, group, candidateId}] 小選挙区当選＋比例当選
    var list = [], seen = {};
    result.districtResults.forEach(function (dr) {
      if (!dr.winner || seen[dr.winner.id]) return;
      seen[dr.winner.id] = true;
      var wp = data.profiles[dr.winner.id];
      list.push({ name: dr.winner.name, house: "衆",
        partyName: groupById[engine.PARTY_TO_GROUP[dr.winner.party] || "shoha"].name,
        caucus: "", constituency: dr.district.districtName,
        group: engine.PARTY_TO_GROUP[dr.winner.party] || "shoha",
        tags: engine.traitTags(wp),
        wins: wp && typeof wp.houseWins === "number" ? wp.houseWins : null,
        age: wp && typeof wp.age === "number" ? wp.age : null,
        cabinetExperience: engine.hasCabinetExperience(wp),
        candidateId: dr.winner.id });
    });
    Object.keys(result.prWinners).forEach(function (id) {
      if (seen[id]) return;
      seen[id] = true;
      var w = result.prWinners[id];
      var pp = data.profiles[id];
      list.push({ name: w.entry.name, house: "衆",
        partyName: groupById[engine.PARTY_TO_GROUP[w.party] || "shoha"].name,
        caucus: "", constituency: (pp || {}).districtName || "比例単独",
        group: engine.PARTY_TO_GROUP[w.party] || "shoha",
        tags: engine.traitTags(pp),
        wins: pp && typeof pp.houseWins === "number" ? pp.houseWins : null,
        age: pp && typeof pp.age === "number" ? pp.age : null,
        cabinetExperience: engine.hasCabinetExperience(pp),
        candidateId: id });
    });
    return list;
  }
  // 参院集計（党派別票数）。衆院に立候補している転じた議員の参院側
  // レコードは除くため、無変更時は合計232票（242−10）になる。
  // 候補者調整で不出馬に切り替えると、その分は参院票に戻る。
  // 母数・過半数はこの集計から求める（engine.pmElection）。
  function senateTally() {
    var tally = {};
    GROUPS.forEach(function (g) { tally[g.id] = 0; });
    engine.filterSenateMembers(data.senateMembers,
      state.withdrawn, state.prDisabled).forEach(function (m) {
      var gid = MEMBER_PARTY_GROUP[m.party];
      if (gid) tally[gid]++;
    });
    return tally;
  }
  // 首班指名の指名対象: 衆院当選議員＋参議院議員（首相は国会議員から
  // 指名されるため、参院議員の党首も指名できる）。衆院に立候補して
  // いる転じた議員は参院側レコードを除き、同一人物を2行にしない
  // （当選した人は衆院当選議員として、落選した4人はどちらにも出ない。
  // 不出馬に切り替えると参院議員として戻る）。
  function nomineeMembers(result) {
    var list = electedMembers(result);
    engine.filterSenateMembers(
      memberPool.filter(function (m) { return m.house === "参"; }),
      state.withdrawn, state.prDisabled).forEach(function (m) {
      list.push(m);
    });
    // 同一人物が衆参両方に現れないよう寄せる（同名の別人は両方残る）
    return engine.dedupePersonPool(list);
  }
  // デフォルト投票先をプール要素で返す（氏名だけでなくIDも確定させる）。
  function defaultPmVoteEntries(nominees) {
    var votes = {};
    GROUPS.forEach(function (g) {
      var mine = nominees.filter(function (m) { return m.group === g.id; });
      if (!mine.length) return;
      var coalitionLeader = (engine.PM_COALITION_DEFAULTS || {})[g.id];
      if (coalitionLeader) {
        var coalitionEntry =
          resolveUniquePoolByName(nominees, coalitionLeader);
        if (coalitionEntry) {
          votes[g.id] = coalitionEntry;
          return;
        }
      }
      var leader = PM_LEADERS[g.id];
      var leaderEntry = leader
        ? resolveUniquePoolByName(mine, leader) : null;
      if (leaderEntry) {
        votes[g.id] = leaderEntry;
      } else {
        // 党首が国会議員でない・落選した場合は当選議員を優先し、
        // いなければ参院議員から当選回数最多（同数は氏名順・人物キー順）を選ぶ
        var houseMine = mine.filter(function (m) { return m.house === "衆"; });
        var pool = (houseMine.length ? houseMine : mine).slice();
        pool.sort(function (a, b) {
          var wa = (data.profiles[a.candidateId] || {}).houseWins || a.wins || 0;
          var wb = (data.profiles[b.candidateId] || {}).houseWins || b.wins || 0;
          return wb - wa ||
            String(a.name).localeCompare(String(b.name), "ja") ||
            String(engine.personKey(a))
              .localeCompare(String(engine.personKey(b)));
        });
        votes[g.id] = pool[0];
      }
    });
    return votes;
  }
  function setPmVote(votes, voteIds, gid, entry) {
    if (entry) {
      votes[gid] = entry.name;
      voteIds[gid] = voteIdsFromEntry(entry);
    } else {
      delete votes[gid];
      delete voteIds[gid];
    }
  }

  // 首班指名の得票グラフ: 候補者ごとに、投票政党の色で積み上げた横棒。
  // breakdown は engine.pmElection の breakdown1 / runoffBreakdown。
  // キーは人物キー（ID投票時）または氏名（旧形式）のため、表示名は
  // labelForKey で解決する（同名の別人には衆/参・政党・選挙区を添える）。
  function pmGraphHtml(title, breakdown, totalSeats, majority, labelForKey) {
    if (!breakdown) return "";
    var names = Object.keys(breakdown).sort(function (a, b) {
      return breakdown[b].total - breakdown[a].total;
    });
    var html = "<h4>" + esc(title) + "（過半数" + majority + "票）</h4>" +
      '<div class="pm-graph">';
    names.forEach(function (name) {
      var row = breakdown[name];
      var label = labelForKey ? labelForKey(name) : name;
      html += '<div class="pm-graph-row"><span class="pm-graph-name">' + esc(label) +
        '</span><span class="pm-graph-bar">';
      GROUPS.forEach(function (g) {
        var v = row.byParty[g.id];
        if (!v) return;
        var pct = v / totalSeats * 100;
        html += '<span class="pm-graph-seg" title="' + esc(g.name) + " " + v + '票" ' +
          'style="background:' + g.color + ";color:" + (g.text || "#fff") +
          ";width:" + pct + '%">' + (pct >= 4 ? v : "") + "</span>";
      });
      html += '<span class="pm-majority-line" style="left:' +
        (majority / totalSeats * 100) + '%" title="過半数' + majority + '票"></span>';
      html += '</span><span class="pm-graph-total">' + row.total + "票</span></div>";
    });
    html += "</div>";
    return html;
  }

  // 首班指名の計算コンテキスト。首班指名選挙（上段）と組閣（下段）で
  // 共有し、勝者・勝者を指名した政党が組閣段へ引き継がれる。
  // 投票先は氏名保存＋ID併記で保持し、集計へは人物キーで渡すため、
  // 同名の別人（金子恵美2人）への投票は合算されず、決選投票でも
  // 別人として扱われる。保存済み投票先が指名対象でなくなった場合や、
  // IDがなく氏名が同名の別人で特定できない場合は、デフォルト投票先
  // へ戻す（決選投票先は第1回と同じ扱いへ戻す）。転じた議員は
  // 参院側・衆院側のどちらでも同じ人物キーになるため、不出馬切替でも
  // 投票先は保たれる。
  function pmContext() {
    var r = runSimulation();
    var elected = electedMembers(r);
    var nominees = nomineeMembers(r);
    var defaults = defaultPmVoteEntries(nominees);
    GROUPS.forEach(function (g) {
      var entry = resolveVoteEntry(
        state.pmVotes[g.id], state.pmVoteIds[g.id], nominees);
      if (!entry) entry = defaults[g.id] || null;
      setPmVote(state.pmVotes, state.pmVoteIds, g.id, entry);
      // 決選投票先も同様に解決する（特定できない場合は第1回と同じ扱い）。
      var runoffEntry = resolveVoteEntry(
        state.pmRunoffVotes[g.id], state.pmRunoffVoteIds[g.id], nominees);
      setPmVote(state.pmRunoffVotes, state.pmRunoffVoteIds, g.id, runoffEntry);
    });
    var houseTally = {}, sTally = senateTally();
    GROUPS.forEach(function (g) { houseTally[g.id] = r.tally[g.id].total; });
    function voteKeys(votes, voteIds) {
      var keys = {};
      Object.keys(votes).forEach(function (gid) {
        var entry = resolveVoteEntry(votes[gid], voteIds[gid], nominees);
        if (entry) keys[gid] = engine.personKey(entry);
      });
      return keys;
    }
    var pm = engine.pmElection(houseTally, sTally,
      voteKeys(state.pmVotes, state.pmVoteIds),
      voteKeys(state.pmRunoffVotes, state.pmRunoffVoteIds));
    // 勝者は人物キーで返るため、表示・組閣用にプール要素へ解決する。
    pm.winnerEntry = pm.winner
      ? (poolEntryByPersonKey(nominees, pm.winner) ||
         resolveUniquePoolByName(nominees, pm.winner))
      : null;
    pm.winnerName = pm.winnerEntry ? pm.winnerEntry.name : (pm.winner || null);
    return { result: r, elected: elected, nominees: nominees,
             houseTally: houseTally, senateTally: sTally, pm: pm,
             winnerKey: pm.winnerEntry
               ? engine.personKey(pm.winnerEntry) : null,
             winnerEntry: pm.winnerEntry };
  }

  function renderPm() {
    var ctx = pmContext();
    var r = ctx.result, nominees = ctx.nominees;
    var houseTally = ctx.houseTally, sTally = ctx.senateTally, pm = ctx.pm;

    // 得票キー（人物キー／氏名）→ 表示名。同名の別人には衆/参・政党・
    // 選挙区を添える。
    function labelForKey(key) {
      if (key === "棄権") return key;
      var entry = poolEntryByPersonKey(nominees, key) ||
        resolveUniquePoolByName(nominees, key);
      return entry ? personDisplayLabel(entry, nominees) : key;
    }
    function voteLabel(votes, voteIds, gid) {
      var entry = resolveVoteEntry(votes[gid], voteIds[gid], nominees);
      return entry ? personDisplayLabel(entry, nominees) : (votes[gid] || "");
    }
    function totalsText(totals) {
      return Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; })
        .map(function (n) {
          return esc(labelForKey(n)) + " " + totals[n] + "票";
        }).join("／") || "—";
    }
    var html = "<h3>首班指名選挙</h3>" +
      "<p>初期値は各党の候補（公明党は安倍晋三）です。投票先は衆院当選議員・参議院議員から変更できます。" +
      "参院から衆院へ立候補した議員は参院側に数えません（参院 " +
      pm.senate.total + "票・過半数" + pm.senate.majority + "票）。</p>" +
      "<table><tr><th>政党</th><th class='num'>衆議院議席</th><th class='num'>参議院議席</th>" +
      "<th>投票先候補者</th>" +
      (pm.house.decisiveRound === 2 || pm.senate.decisiveRound === 2
        ? "<th>決選投票の投票先（空欄＝第1回と同じ／脱落候補なら棄権）</th>" : "") +
      "</tr>";
    GROUPS.filter(function (g) { return houseTally[g.id] > 0 || sTally[g.id] > 0; })
      .sort(function (a, b) { return houseTally[b.id] - houseTally[a.id]; })
      .forEach(function (g) {
        html += "<tr><td>" + partyTag(g.id) + "</td><td class='num'>" + houseTally[g.id] +
          "</td><td class='num'>" + sTally[g.id] + "</td><td>" +
          (state.pmVotes[g.id]
            ? "<strong>" + esc(voteLabel(state.pmVotes, state.pmVoteIds, g.id)) + "</strong> "
            : "（未選択） ") +
          '<button data-pick-pm-vote="' + g.id + '">選択</button></td>';
        if (pm.house.decisiveRound === 2 || pm.senate.decisiveRound === 2) {
          html += "<td>" +
            (state.pmRunoffVotes[g.id]
              ? "<strong>" +
                esc(voteLabel(state.pmRunoffVotes, state.pmRunoffVoteIds, g.id)) +
                "</strong> "
              : "（第1回と同じ） ") +
            '<button data-pick-pm-runoff="' + g.id + '">選択</button></td>';
        }
        html += "</tr>";
      });
    html += "</table>" +
      "<p>衆議院 第1回投票: " + totalsText(pm.house.round1) +
      (pm.house.runoff ? "<br>衆議院 決選投票（" +
        pm.house.finalists.map(function (n) { return esc(labelForKey(n)); }).join(" vs ") +
        "）: " + totalsText(pm.house.runoff) : "") +
      "<br>参議院 第1回投票: " + totalsText(pm.senate.round1) +
      (pm.senate.runoff ? "<br>参議院 決選投票（" +
        pm.senate.finalists.map(function (n) { return esc(labelForKey(n)); }).join(" vs ") +
        "）: " + totalsText(pm.senate.runoff) : "") +
      "</p><p>首班指名の勝者: <strong>" +
      esc(pm.winnerEntry ? personDisplayLabel(pm.winnerEntry, nominees)
                         : (pm.winner || "—")) + "</strong>" +
      (pm.house.winner !== pm.senate.winner
        ? "（両院で結果が異なるため、憲法の規定により衆議院の議決が優先します）" : "") +
      "<br>勝者を指名した政党（組閣の母体）: " +
      (pm.nominatingParties.length
        ? pm.nominatingParties.map(function (gid) { return partyTag(gid); }).join(" ")
        : "—") + "</p>";
    html += pmGraphHtml("衆議院 第1回投票", pm.house.breakdown1, 480, 241,
        labelForKey) +
      (pm.house.runoffBreakdown
        ? pmGraphHtml("衆議院 決選投票", pm.house.runoffBreakdown, 480, 241,
            labelForKey) : "") +
      pmGraphHtml("参議院 第1回投票", pm.senate.breakdown1,
        pm.senate.total, pm.senate.majority, labelForKey) +
      (pm.senate.runoffBreakdown
        ? pmGraphHtml("参議院 決選投票", pm.senate.runoffBreakdown,
            pm.senate.total, pm.senate.majority, labelForKey) : "") +
      '<p class="meta">棒の色は投票した政党の色、縦線は過半数ラインです。</p>' +
      '<div class="toolbar"><button id="go-formation">組閣へ進む</button></div>';
    var wrap = document.getElementById("pm-vote");
    wrap.innerHTML = html;
    document.getElementById("go-formation").addEventListener("click", function () {
      unlockFormation(true);
    });
    wrap.querySelectorAll("[data-pick-pm-vote]").forEach(function (b) {
      b.addEventListener("click", function () {
        var gid = b.dataset.pickPmVote;
        openPicker({
          title: groupById[gid].name + " の投票先候補者を選択",
          pool: nominees,
          onSelect: function (chosen) {
            setPmVote(state.pmVotes, state.pmVoteIds, gid, chosen);
            renderPm();
            if (formationUnlocked) renderFormationScreen();
            saveSettings();
          }
        });
      });
    });
    wrap.querySelectorAll("[data-pick-pm-runoff]").forEach(function (b) {
      b.addEventListener("click", function () {
        var gid = b.dataset.pickPmRunoff;
        openPicker({
          title: groupById[gid].name + " の決選投票先を選択",
          pool: nominees,
          onSelect: function (chosen) {
            setPmVote(state.pmRunoffVotes, state.pmRunoffVoteIds, gid, chosen);
            renderPm();
            if (formationUnlocked) renderFormationScreen();
            saveSettings();
          }
        });
      });
    });

  }

  // 首班指名の結果が出てから組閣段（下段）を開く。選択制約・初期
  // ポスト15の仕様は renderFormation 側で従来どおり適用される。
  function unlockFormation(scroll) {
    formationUnlocked = true;
    document.getElementById("formation-stage").classList.remove("hidden");
    renderFormationScreen();
    setHash("formation");
    if (scroll) {
      document.getElementById("formation-stage")
        .scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
  function renderFormationScreen() {
    renderFormation(pmContext());
  }

  // 組閣行の人物をプール要素へ解決する。IDがあればIDで引き、IDがなければ
  // 氏名が一意な場合だけ引く（同名の別人が複数いる旧設定の行は
  // 特定できないため null になり、制約外として空欄へ戻る）。
  // 曖昧判定は組閣プール（母体）だけでなく指名対象全体（universe）でも
  // 行う。母体内に同名が1人だけでも、指名対象全体に同名の別人がいれば
  // 旧設定の配置がどちらか特定できないため、別人へ帰属させない。
  function resolveFormationRowEntry(row, pool, universe) {
    if (!row || !row.member) return null;
    if (engine.hasPersonId(row)) {
      return poolEntryByPersonKey(pool, engine.personKey(row));
    }
    if (universe && !resolveUniquePoolByName(universe, row.member)) {
      return null;
    }
    return resolveUniquePoolByName(pool, row.member);
  }
  function assignFormationRowEntry(row, entry, basis, basisLabel) {
    row.member = entry ? entry.name : "";
    row.basis = entry ? basis : "";
    row.basisLabel = entry ? basisLabel : "";
    if (entry && entry.candidateId) row.candidateId = entry.candidateId;
    else delete row.candidateId;
    if (entry && entry.senateId) row.senateId = entry.senateId;
    else delete row.senateId;
  }

  function renderFormation(ctx) {
    var pm = ctx.pm, elected = ctx.elected;
    var eligible = {};
    pm.nominatingParties.forEach(function (gid) { eligible[gid] = true; });
    var pool = [];
    elected.forEach(function (m) {
      if (eligible[m.group]) pool.push(m);
    });
    // 参院側は、衆院に立候補している転じた議員のレコードを除く
    // （当選した人は衆院当選議員として入り、落選した4人は入らない。
    // 不出馬に切り替えると参院議員として戻る）。
    engine.filterSenateMembers(
      memberPool.filter(function (m) { return m.house === "参"; }),
      state.withdrawn, state.prDisabled).forEach(function (m) {
      if (eligible[m.group]) pool.push(m);
    });
    pool = engine.dedupePersonPool(pool);
    // 勝者が参院議員で組閣母体に含まれない場合も首相ポストに置けるよう加える。
    // 勝者の特定は氏名ではなくID基準（同名の別人がいても本人を置く）。
    var winnerEntry = ctx.winnerEntry || pm.winnerEntry || null;
    if (winnerEntry &&
        !poolEntryByPersonKey(pool, engine.personKey(winnerEntry))) {
      pool.push(winnerEntry);
    }

    if (!state.formationCabinet) {
      // 組閣の初期配置は自動提案（基本15ポストのみ。首相は勝者、
      // 解散前内閣の閣僚が組閣母体に残っていれば再任として引き継ぎ、
      // 空きポストは専門タグが合う閣僚経験者を優先して提案する）。
      // 一度作ったら手動変更を上書きしない（再適用はボタン操作のみ）。
      state.formationCabinet = engine.suggestFormationCabinet({
        winner: winnerEntry,
        preCabinet: state.cabinetLineup, pool: pool
      });
      saveSettings();
    }
    state.formationCabinet = engine.sortCabinetPosts(
      engine.normalizeFormationCabinet(state.formationCabinet));
    // 制約外の選択は外す（従来仕様）。照合はID優先で、IDのない旧設定の
    // 行は氏名がプール内で一意な場合に限りIDを補完して保持する。
    // 同名の別人が複数いて特定できない行は、別人へ誤って帰属させない
    // よう空欄へ戻す。首相ポストは勝者本人に合わせる。
    state.formationCabinet.forEach(function (row) {
      if (row.post === "内閣総理大臣" && winnerEntry) {
        assignFormationRowEntry(row, winnerEntry, "pm", "首班指名の勝者");
        return;
      }
      if (!row.member) return;
      var entry = resolveFormationRowEntry(row, pool, ctx.nominees);
      if (!entry) {
        assignFormationRowEntry(row, null, "", "");
      } else {
        // 氏名表記をプール側へ揃え、IDを補完する（根拠表示は保持）。
        var basis = row.basis, basisLabel = row.basisLabel;
        assignFormationRowEntry(row, entry, basis, basisLabel);
      }
    });
    var basisCounts = { reappointed: 0, suggested: 0, manual: 0, empty: 0 };
    state.formationCabinet.forEach(function (row) {
      if (row.post === "内閣総理大臣") return;
      if (!row.member) basisCounts.empty++;
      else if (basisCounts[row.basis] !== undefined) basisCounts[row.basis]++;
      else basisCounts.manual++;
    });

    var html = "<h3>組閣</h3><p>勝者「" +
      esc(winnerEntry ? personDisplayLabel(winnerEntry, ctx.nominees)
                      : (pm.winnerName || pm.winner || "—")) +
      "」を指名した政党（" +
      (pm.nominatingParties.map(function (gid) { return groupById[gid].name; }).join("・") || "—") +
      "）の衆参議員 " + pool.length + "人から閣僚を選びます。" +
      "初期配置は自動提案です（解散前内閣からの再任・専門タグ一致を優先）。</p>" +
      '<div class="toolbar"><button id="clear-formation">空欄に戻す</button>' +
      '<button id="reapply-formation">自動提案を再適用</button>' +
      '<span class="meta">再任 ' + basisCounts.reappointed +
      "・自動提案 " + basisCounts.suggested + "・手動 " + basisCounts.manual +
      "・空欄 " + basisCounts.empty + "（首相除く）。" +
      "追加ポストは手動で選びます。兼任も可能です。</span></div>";
    html += cabinetSummaryHtml(state.formationCabinet,
      summaryInfoFor(state.formationCabinet, elected));
    html += "<table><tr><th>ポスト</th><th>大臣</th><th>政党</th><th>特性タグ</th><th>根拠</th><th></th></tr>";
    state.formationCabinet.forEach(function (row, i) {
      var info = poolEntryFor(row, pool) ||
        poolEntryFor(row, elected.concat(memberPool));
      var basisLabel = row.member
        ? (row.basisLabel || (row.post === "内閣総理大臣"
            ? "首班指名の勝者" : "手動"))
        : "—";
      html += "<tr><td>" + esc(row.post) + "</td><td>" +
        (row.member
          ? "<strong>" +
            esc(info ? personDisplayLabel(info, ctx.nominees) : row.member) +
            "</strong> "
          : "（空席） ") +
        '<button data-pick-formation="' + i + '">選択</button></td><td>' +
        (info ? partyTag(info.group) : "—") + "</td><td>" +
        (row.member ? traitTagsHtml(info && info.tags) : "—") + "</td><td>" +
        '<span class="meta">' + esc(basisLabel) + "</span></td>" +
        '<td><button data-remove-formation-post="' + i + '">ポスト削除</button></td></tr>';
    });
    html += "</table>" +
      '<div class="toolbar"><input type="text" id="new-formation-post" ' +
      'placeholder="国家公安委員会委員長／内閣府特命担当大臣（○○担当）など">' +
      '<button id="add-formation-post">ポストを追加</button></div>';
    var wrap = document.getElementById("cabinet-posts");
    wrap.innerHTML = html;
    wrap.querySelectorAll("[data-pick-formation]").forEach(function (b) {
      b.addEventListener("click", function () {
        var i = parseInt(b.dataset.pickFormation, 10);
        openPicker({
          title: state.formationCabinet[i].post + " を選択",
          pool: pool,
          assignments: otherPostsByPerson(state.formationCabinet, i, pool),
          onSelect: function (chosen) {
            // 同名の別人を区別するため氏名とIDを併せて持つ（保存も併記）
            assignFormationRowEntry(state.formationCabinet[i], chosen,
              "manual", "手動");
            renderFormationScreen(); saveSettings();
          }
        });
      });
    });
    wrap.querySelectorAll("[data-remove-formation-post]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.formationCabinet.splice(parseInt(b.dataset.removeFormationPost, 10), 1);
        renderFormationScreen(); saveSettings();
      });
    });
    document.getElementById("clear-formation").addEventListener("click", function () {
      state.formationCabinet = engine.clearFormationCabinet(
        state.formationCabinet, winnerEntry);
      renderFormationScreen(); saveSettings();
    });
    document.getElementById("reapply-formation").addEventListener("click", function () {
      // 基本15ポストだけ自動提案し直す。追加ポストの配置は変えない
      var suggested = engine.suggestFormationCabinet({
        winner: winnerEntry,
        preCabinet: state.cabinetLineup, pool: pool
      });
      var byPost = {};
      suggested.forEach(function (row) { byPost[row.post] = row; });
      var seen = {};
      state.formationCabinet = state.formationCabinet.map(function (row) {
        if (byPost[row.post] && !seen[row.post]) {
          seen[row.post] = true;
          return byPost[row.post];
        }
        return row;
      });
      renderFormationScreen(); saveSettings();
    });
    document.getElementById("add-formation-post").addEventListener("click", function () {
      var input = document.getElementById("new-formation-post");
      var name = input.value.trim() || "内閣府特命担当大臣";
      if (name.indexOf("大臣") < 0 && name.indexOf("委員長") < 0) {
        name = "内閣府特命担当大臣（" + name + "）";
      }
      state.formationCabinet.push({ post: name, member: "", basis: "", basisLabel: "" });
      state.formationCabinet = engine.sortCabinetPosts(state.formationCabinet);
      renderFormationScreen(); saveSettings();
    });
  }

  renderPreCabinet();
  bindSettings();
  applyHashScreen(); // ディープリンク（旧画面名 #results / #formation 含む）
})();
