/* 衆議院議員選挙シミュレーター2012 - 開票エンジン (v1)
 * ブラウザ (window.SimEngine) と Node (module.exports) の両方で使える。
 *
 * 得票モデル（史実校正済み）:
 *   候補者の予測得票率 = 選挙区の政党基礎票 × 候補者補正 × 支持率変化率
 *   政党基礎票 = その選挙区の当該政党の史実候補の baseSupport ÷ その候補の補正係数
 *   → 史実どおりの配置・支持率無変更では予測 = 史実得票率となり、結果が完全再現される。
 *   政党がその選挙区に候補を立てていなかった場合は、比例ブロックの政党得票率
 *   (blocks2012.baseShares) を政党基礎票の推計値とする。
 *
 * 候補者補正係数 correction(candidate, profile):
 *   1.00 を基準に、現職(前)+0.08 / 元職(元)+0.04、当選回数×0.01 (上限10回)、
 *   地方経験タグ数×0.02 (上限3)、推薦支持あり+0.05、
 *   略歴に「大臣」「首相」を含む場合+0.06。
 */
(function (global) {
  "use strict";

  var DISPLAY_GROUPS = [
    { id: "ldp", name: "自民党", color: "#c0392b" },
    { id: "dpj", name: "民主党", color: "#2471a3" },
    { id: "ishin", name: "維新の会", color: "#1e8449" },
    { id: "komei", name: "公明党", color: "#e67e22" },
    { id: "your", name: "みんなの党", color: "#8e44ad" },
    { id: "mirai", name: "日本未来の党", color: "#16a085" },
    { id: "sdp", name: "社民党", color: "#d6336c" },
    { id: "jcp", name: "共産党", color: "#922b21" },
    { id: "daichi", name: "新党大地", color: "#7d6608" },
    { id: "pnp", name: "国民新党", color: "#5d6d7e" },
    { id: "shoha", name: "諸派", color: "#a6acaf" },
    { id: "ind", name: "無所属", color: "#616a6b" }
  ];
  // 政党コード -> 表示区分
  var PARTY_TO_GROUP = {
    ldp: "ldp", dpj: "dpj", ishin: "ishin", komei: "komei", your: "your",
    mirai: "mirai", sdp: "sdp", jcp: "jcp", daichi: "daichi", pnp: "pnp",
    hrp: "shoha", kaikaku: "shoha", nippon: "shoha", other: "shoha", ind: "ind"
  };

  function correction(candidate, profile) {
    var c = 1.0;
    var status = (profile && profile.status) || candidate.status;
    if (status === "前") c += 0.08;
    else if (status === "元") c += 0.04;
    var wins = profile && typeof profile.houseWins === "number" ? profile.houseWins : 0;
    c += Math.min(wins, 10) * 0.01;
    var local = profile && profile.localExperience ? profile.localExperience.length : 0;
    c += Math.min(local, 3) * 0.02;
    if (profile && profile.recommendation) c += 0.05;
    if (profile && profile.career && /(大臣|首相)/.test(profile.career)) c += 0.06;
    return c;
  }

  /**
   * state: {
   *   supportFactors: {groupId: 変化率}  // 1.0 = 基準（史実）
   *   withdrawn: {candidateId: true}      // 小選挙区の不出馬（全政党分）
   *   placement: {candidateId: districtId} // 入れ替え・移動後の配置（省略時は史実の選挙区）
   *   partyOverrides: {candidateId: partyCode} // 所属政党の変更
   *   extraCandidates: [{id,name,party,status,districtId,dual,prBlock,prRank}]
   *                                        // 新規擁立（dual=trueで比例重複にも追加）
   *   prDisabled: {candidateId: true}     // 比例名簿の無効化（小選挙区出馬とは別）
   *   prOrder: {"blockId|partyCode": [candidateId,...]} // 比例名簿の並び順（順位変更）
   * }
   * data: {constituencies, proportionalLists, blocks, profiles}
   */
  function simulate(data, state) {
    state = state || {};
    var factors = state.supportFactors || {};
    var withdrawn = state.withdrawn || {};
    var placement = state.placement || {};
    var partyOverrides = state.partyOverrides || {};
    var extraCandidates = state.extraCandidates || [];
    var prDisabled = state.prDisabled || {};
    var prOrder = state.prOrder || {};
    var profiles = data.profiles || {};

    function factor(party) {
      var g = PARTY_TO_GROUP[party] || "shoha";
      return typeof factors[g] === "number" ? factors[g] : 1.0;
    }

    var blockById = {};
    data.blocks.forEach(function (b) { blockById[b.id] = b; });

    // 候補者の史実の選挙区と、選挙区×政党の基礎票
    var candById = {};
    var partyBase = {}; // districtId -> party -> 基礎票
    data.constituencies.forEach(function (d) {
      partyBase[d.districtId] = {};
      d.candidates.forEach(function (c) {
        candById[c.id] = { candidate: c, homeDistrict: d };
        var corr = correction(c, profiles[c.id]);
        var base = c.baseSupport / corr;
        // 同一政党が複数いる場合は最大の基礎票を採用
        if (!partyBase[d.districtId][c.party] || base > partyBase[d.districtId][c.party]) {
          partyBase[d.districtId][c.party] = base;
        }
      });
    });

    // 新規擁立候補を登録（史実候補と同じ扱い。基礎票は政党基礎票/ブロック得票率から推計）
    var districtById = {};
    data.constituencies.forEach(function (d) { districtById[d.districtId] = d; });
    extraCandidates.forEach(function (c) {
      var home = districtById[c.districtId];
      if (!home || candById[c.id]) return;
      candById[c.id] = {
        candidate: {
          id: c.id, name: c.name, party: c.party, partyName: c.partyName || c.party,
          status: c.status || "新", baseSupport: 0, dual: !!c.dual,
          proportionalBlock: home.proportionalBlock, isExtra: true, smd: !c.prOnly
        },
        homeDistrict: home
      };
    });
    function effCandidate(c) {
      var party = partyOverrides[c.id];
      if (!party || party === c.party) return c;
      var copy = {};
      Object.keys(c).forEach(function (k) { copy[k] = c[k]; });
      copy.party = party;
      copy.originalParty = c.party;
      return copy;
    }

    // 配置後の選挙区ごとに候補者を集める
    var districtCands = {};
    data.constituencies.forEach(function (d) { districtCands[d.districtId] = []; });
    Object.keys(candById).forEach(function (id) {
      if (withdrawn[id]) return;
      if (candById[id].candidate.smd === false) return; // 比例単独の新規擁立
      var entry = candById[id];
      var districtId = placement[id] || entry.homeDistrict.districtId;
      if (!districtCands[districtId]) districtCands[districtId] = [];
      districtCands[districtId].push(effCandidate(entry.candidate));
    });

    // 小選挙区の予測得票率と勝者
    var districtResults = [];
    var candResult = {}; // id -> {share, districtId, won, sekihairitsu}
    data.constituencies.forEach(function (d) {
      var rows = (districtCands[d.districtId] || []).map(function (c) {
        var base = partyBase[d.districtId][c.party];
        if (typeof base !== "number") {
          var blk = blockById[d.proportionalBlock];
          base = blk && blk.baseShares[c.party] ? blk.baseShares[c.party] : 1.0;
        }
        var share = base * correction(c, profiles[c.id]) * factor(c.party);
        return { candidate: c, share: share };
      });
      rows.sort(function (a, b) { return b.share - a.share; });
      var winnerShare = rows.length ? rows[0].share : 0;
      rows.forEach(function (r, i) {
        candResult[r.candidate.id] = {
          share: r.share,
          districtId: d.districtId,
          won: i === 0,
          sekihairitsu: winnerShare > 0 ? (r.share / winnerShare) * 100 : 0
        };
      });
      districtResults.push({
        district: d,
        rows: rows,
        winner: rows.length ? rows[0].candidate : null
      });
    });

    // 比例: ブロックごとにドント方式で政党議席を決め、名簿順（同順位は惜敗率順）で当選者を決める
    var blockResults = [];
    var prWinners = {}; // candidateId -> {block, party}
    data.blocks.forEach(function (b) {
      var lists = {};
      Object.keys(data.proportionalLists[b.id] || {}).forEach(function (party) {
        lists[party] = data.proportionalLists[b.id][party].slice();
      });
      extraCandidates.forEach(function (c) {
        if (!c.dual && !c.prOnly) return;
        var blockId = c.prBlock || (districtById[c.districtId] || {}).proportionalBlock;
        if (blockId !== b.id) return;
        var party = partyOverrides[c.id] || c.party;
        (lists[party] = lists[party] || []).push({
          name: c.name, rank: typeof c.prRank === "number" ? c.prRank : 999,
          candidateId: c.id, dual: !!c.dual, status: c.status || "新", isExtra: true
        });
      });
      var partyVotes = {};
      Object.keys(lists).forEach(function (party) {
        var share = b.baseShares[party] || 0;
        partyVotes[party] = share * factor(party);
      });
      // ドント方式
      var seats = {};
      Object.keys(partyVotes).forEach(function (p) { seats[p] = 0; });
      for (var s = 0; s < b.seats; s++) {
        var best = null, bestVal = -1;
        Object.keys(partyVotes).forEach(function (p) {
          var v = partyVotes[p] / (seats[p] + 1);
          if (v > bestVal) { bestVal = v; best = p; }
        });
        if (best === null || bestVal <= 0) break;
        seats[best]++;
      }
      // 名簿から当選者を確定
      var partyResults = {};
      Object.keys(lists).forEach(function (party) {
        var eligible = lists[party].filter(function (e) {
          if (prDisabled[e.candidateId]) return false;
          if (e.dual && withdrawn[e.candidateId]) return false;
          var cr = candResult[e.candidateId];
          if (e.dual) {
            if (!cr) return false;          // 撤退等で小選挙区に出ていない
            if (cr.won) return false;       // 小選挙区当選者は比例対象外
            if (cr.sekihairitsu < 10) return false; // 惜敗率10%未満は対象外
          }
          return true;
        });
        var order = prOrder[b.id + "|" + party];
        eligible.sort(function (a, b2) {
          if (order) {
            var ia = order.indexOf(a.candidateId), ib = order.indexOf(b2.candidateId);
            if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
          }
          if (a.rank !== b2.rank) return a.rank - b2.rank;
          var sa = candResult[a.candidateId] ? candResult[a.candidateId].sekihairitsu : 0;
          var sb = candResult[b2.candidateId] ? candResult[b2.candidateId].sekihairitsu : 0;
          return sb - sa;
        });
        var winners = eligible.slice(0, seats[party] || 0);
        winners.forEach(function (e) {
          prWinners[e.candidateId] = { block: b.id, party: party, entry: e };
        });
        partyResults[party] = {
          votesShare: partyVotes[party],
          seats: seats[party] || 0,
          winners: winners,
          eligible: eligible
        };
      });
      blockResults.push({ block: b, partyResults: partyResults });
    });

    // 議席集計（表示12区分）
    var tally = {};
    DISPLAY_GROUPS.forEach(function (g) { tally[g.id] = { smd: 0, pr: 0, total: 0 }; });
    districtResults.forEach(function (r) {
      if (r.winner) tally[PARTY_TO_GROUP[r.winner.party] || "shoha"].smd++;
    });
    Object.keys(prWinners).forEach(function (id) {
      tally[PARTY_TO_GROUP[prWinners[id].party] || "shoha"].pr++;
    });
    DISPLAY_GROUPS.forEach(function (g) { tally[g.id].total = tally[g.id].smd + tally[g.id].pr; });

    return {
      districtResults: districtResults,
      blockResults: blockResults,
      candResult: candResult,
      prWinners: prWinners,
      tally: tally
    };
  }

  var api = {
    DISPLAY_GROUPS: DISPLAY_GROUPS,
    PARTY_TO_GROUP: PARTY_TO_GROUP,
    correction: correction,
    simulate: simulate
  };
  global.SimEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
