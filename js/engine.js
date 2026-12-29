/* 2012衆議院議員選挙シミュレーター - 開票エンジン (v1)
 * ブラウザ (window.SimEngine) と Node (module.exports) の両方で使える。
 *
 * 得票モデル（史実校正済み）:
 *   候補者の予測得票率 = 選挙区の政党基礎票 × 候補者補正 × 実効支持率係数
 *   実効支持率係数 = 固定票割合 + 浮動票割合 × 支持率変化率
 *     （固定票・浮動票の分離。固定票は「絶対に動かない票」ではなく、
 *       組織動員・支持習慣・地域／候補者関係・強い帰属意識などにより、
 *       一般的な支持率変動に対して動きにくい票を指す。
 *       支持率変化率1.0では固定票割合によらず係数1.0となり、
 *       史実再現が維持される。政党は小選挙区・比例とも同じ政党別割合を
 *       適用するが、諸派は党派（政党コード）別、小選挙区の無所属は
 *       候補者別（初期値は新・前・元等の区分で分ける）に設定できる。
 *       比例の無所属は従来のグループ値を使う。
 *       固定票割合の初期値は仮定であり、利用者が変更できる）
 *   政党基礎票 = その選挙区の当該政党の史実候補の baseSupport ÷ その候補の補正係数
 *   → 史実どおりの配置・支持率無変更では予測 = 史実得票率となり、結果が完全再現される。
 *   政党がその選挙区に候補を立てていなかった場合は、比例ブロックの政党得票率
 *   (blocks2012.baseShares) を政党基礎票の推計値とする。
 *
 * 票の配分（候補者調整で不出馬にした候補者から、同じ選挙区の残りの
 *   候補者全員へイデオロギー別に自動配分する）:
 *   各残存候補への重みは従来の移転率式で求める。政党ごとの思想座標
 *   （4軸・各-5〜+5。公約に基づく暫定評価であり利用者が変更できる）の
 *   距離から、重み = 5 + 70 × exp(-(距離÷5)²)（%）、距離は4軸差のRMS。
 *   連立・推薦関係なら+15（上限85）、同政党内は90、
 *   無所属・諸派が関わる場合は一律30。
 *   自動配分は合計80%を上限とし、最低20%は棄権・白票扱いとする。
 *   重みの合計が80%を超える場合のみ比例縮小して合計80%にし、
 *   80%以下の場合はそのまま配分して残りを棄権・白票扱いとする
 *   （配分先同士の配分比率は重みの比率のまま）。
 *   撤退候補の予測得票 × 配分%が各候補に上乗せされる。
 *   配分先ごとにスライダーで手動調整でき（手動配分は合計100%まで可能）、
 *   手動配分は思想座標の変更で上書きされない。自動配分のままなら
 *   座標変更に追従し、配分先が後から不出馬になった場合は残存候補で
 *   再計算（再正規化）する。手動配分では再正規化せず、不出馬になった
 *   配分先の分は棄権扱いになる。複数候補の撤退はそれぞれ独立に
 *   配分して合算する（原資は移転前の予測得票）。
 *
 * 候補者補正係数 correction(candidate, profile):
 *   1.00 を基準に、現職(前)+0.08 / 元職(元)+0.04、当選回数×0.01 (上限10回)、
 *   地方経験タグ数×0.02 (上限3)、推薦支持あり+0.05、
 *   略歴に「大臣」「首相」を含む場合+0.06。
 *
 * 内閣布陣と選挙結果:
 *   解散前の内閣布陣（誰を閣僚にするか）は選挙結果に影響しない。
 *   布陣への評価は支持率スライダーで利用者が表現する。
 *   候補者個人の得票補正（現職・当選回数・閣僚経験など本人の経歴による
 *   correction）は史実再現の校正として残す。
 *
 * 特性タグ（traitTags）:
 *   議員ピッカー・プロフィール表示用に、略歴（career）と地方経験
 *   （localExperience）から閣僚経験・党役員経験・地方首長経験・官僚出身・
 *   民間出身・専門分野などを抽出する。略歴に根拠がないタグは付けない。
 *   衆院候補者の略歴は2012年総選挙時点、参院議員の略歴は2007年／2010年
 *   参院選時点のものである。タグは表示・絞り込み専用で、得票計算には使わない。
 *
 * 内閣構成サマリー（cabinetSummary）:
 *   内閣編成画面・組閣段に平均年齢・初入閣人数・閣僚経験者人数・参院議員人数
 *   などを事実として表示するための集計。兼任者は1人として数える。
 *   点数化はせず、選挙結果にも影響しない。
 *
 * 重複人物（参院から衆院へ転じた議員・同名の別人）:
 *   参議院議員のまま2012年衆院選に立候補した10人は
 *   SENATE_TO_HOUSE_TRANSFERS に対応表（参院ID↔候補者ID）を持つ。
 *   首班指名・決選投票・組閣のプールと参院集計（党派別票数・母数・
 *   過半数）からは、衆院に立候補している間、その参院側レコードを
 *   除く（同一人物を衆参で二重に数えない。落選した4人は組閣プール
 *   にも出ない）。候補者調整で不出馬に切り替えた場合（比例単独の
 *   藤井孝男は比例名簿を無効化した場合）は参院議員として戻す。
 *   内閣編成（解散前）・議員データ・候補者調整は従来どおり全員を
 *   表示する。人物キーは候補者ID・参院IDを優先し（転じた10人は
 *   参院IDも候補者IDのキーへ寄せて同一人物として扱う）、IDがない
 *   場合のみ氏名を使う。同名の別人（民主党参院の金子恵美と自民党
 *   候補の金子恵美など）はIDで区別し、表記違い（髙木義明／高木義明
 *   など）は候補者IDで照合する。設定は氏名を主表示として保存し、
 *   首班指名投票先・組閣配置には候補者ID・参院IDを併記する
 *   （version 13。IDのない旧設定は氏名が一意な場合だけ補完し、
 *   特定できない同名の別人へは帰属させない）。
 */
(function (global) {
  "use strict";

  // 政党カラーは指定色に統一（背景が政党カラーの要素の文字色は全政党 #fff）
  var DISPLAY_GROUPS = [
    { id: "ldp", name: "自民党", color: "#357945", text: "#fff" },
    { id: "dpj", name: "民主党", color: "#BC3533", text: "#fff" },
    { id: "ishin", name: "日本維新の会", color: "#8BC34A", text: "#fff" },
    { id: "komei", name: "公明党", color: "#F06292", text: "#fff" },
    { id: "your", name: "みんなの党", color: "#4598DA", text: "#fff" },
    { id: "mirai", name: "日本未来の党", color: "#49A25A", text: "#fff" },
    { id: "jcp", name: "共産党", color: "#7957DA", text: "#fff" },
    { id: "sdp", name: "社民党", color: "#4FC3F7", text: "#fff" },
    { id: "daichi", name: "新党大地", color: "#2E7D32", text: "#fff" },
    { id: "pnp", name: "国民新党", color: "#FFA500", text: "#fff" },
    { id: "shoha", name: "諸派", color: "#757575", text: "#fff" },
    { id: "ind", name: "無所属", color: "#BDBDBD", text: "#fff" }
  ];
  // 政党コード -> 表示区分
  var PARTY_TO_GROUP = {
    ldp: "ldp", dpj: "dpj", ishin: "ishin", komei: "komei", your: "your",
    mirai: "mirai", sdp: "sdp", jcp: "jcp", daichi: "daichi", pnp: "pnp",
    hrp: "shoha", kaikaku: "shoha", nippon: "shoha", other: "shoha", ind: "ind"
  };

  // 首班指名のデフォルト投票先（連立相手は連立の首相候補を指名する）。
  // 2012年は自民党・公明党の連立で、公明党も安倍晋三を指名した。
  var PM_COALITION_DEFAULTS = { komei: "安倍晋三" };

  // ---- 重複人物: 参院から衆院へ転じた10人 ----
  // 参議院議員のまま2012年衆院選に立候補したため、解散前の参院
  // レコード（senateId）と衆院候補者レコード（candidateId）の両方に
  // 同一人物が現れる。当選6人（藤井孝男は比例単独当選）・落選4人。
  // 首班指名・決選投票・組閣のプールと参院集計では、衆院に立候補
  // している間は参院側レコードを除き、同一人物を二重に数えない。
  var SENATE_TO_HOUSE_TRANSFERS = [
    { name: "藤井孝男", senateId: "senate-108",
      candidateId: "pr-tokai-ishin-1", prOnly: true },
    { name: "義家弘介", senateId: "senate-125", candidateId: "kanagawa-16-1" },
    { name: "岸信夫", senateId: "senate-144", candidateId: "yamaguchi-2-1" },
    { name: "上野宏史", senateId: "senate-213", candidateId: "gunma-1-2" },
    { name: "小熊慎司", senateId: "senate-215", candidateId: "fukushima-4-2" },
    { name: "桜内文城", senateId: "senate-218", candidateId: "ehime-4-2" },
    { name: "中村哲治", senateId: "senate-197", candidateId: "nara-2-4" },
    { name: "友近聡朗", senateId: "senate-199", candidateId: "ehime-2-3" },
    { name: "外山斎", senateId: "senate-200", candidateId: "miyazaki-1-4" },
    { name: "姫井由美子", senateId: "senate-201", candidateId: "chiba-8-4" }
  ];
  var TRANSFER_BY_SENATE_ID = {};
  var TRANSFER_BY_CANDIDATE_ID = {};
  SENATE_TO_HOUSE_TRANSFERS.forEach(function (t) {
    TRANSFER_BY_SENATE_ID[t.senateId] = t;
    TRANSFER_BY_CANDIDATE_ID[t.candidateId] = t;
  });
  // 人物キー。候補者ID・参院IDを優先し、IDがない場合のみ氏名を使う。
  // 転じた10人は参院IDも候補者IDのキーへ寄せるため、参院側レコードと
  // 衆院側レコードが同一人物として照合できる（再任・兼任の一意化）。
  // 同名の別人（金子恵美2人: 衆・自民 niigata-4-1／参・民主
  // senate-028）はIDが異なるため区別される。表記違い（髙木義明／
  // 高木義明など）も候補者IDで照合できる。設定は氏名を主表示として
  // 保存し、候補者ID・参院IDを併記する（version 13）。
  // entry: {candidateId?, senateId?, name?|member?}、人物キー文字列
  // （"candidate:..." / "senate:..." / "name:..."）または氏名文字列。
  // 組閣行の memberCandidateId / memberSenateId 表記も同じIDとして
  // 扱う。空席は null。
  function personKey(entry) {
    if (!entry) return null;
    if (typeof entry === "string") {
      if (entry.indexOf("candidate:") === 0) return entry;
      if (entry.indexOf("senate:") === 0) {
        var linked = TRANSFER_BY_SENATE_ID[entry.slice("senate:".length)];
        return linked ? "candidate:" + linked.candidateId : entry;
      }
      if (entry.indexOf("name:") === 0) return entry;
      return "name:" + entry;
    }
    var candidateId = entry.candidateId || entry.memberCandidateId;
    if (candidateId) return "candidate:" + candidateId;
    var senateId = entry.senateId || entry.memberSenateId;
    if (senateId) {
      var t = TRANSFER_BY_SENATE_ID[senateId];
      return t ? "candidate:" + t.candidateId : "senate:" + senateId;
    }
    if (entry.personKey && !(entry.name || entry.member)) {
      return personKey(entry.personKey);
    }
    var name = entry.name || entry.member;
    return name ? "name:" + name : null;
  }
  function hasPersonId(entry) {
    return !!(entry && typeof entry === "object" &&
      (entry.candidateId || entry.memberCandidateId ||
       entry.senateId || entry.memberSenateId));
  }
  // 氏名だけで人物を引くのは、その氏名がプール内で一意な場合に限る。
  // 同名の別人が複数いる場合は別人を取り違えないよう null を返す。
  // 同一人物の衆参両レコード（転じた議員。同じ人物キー）だけなら
  // 1人として引き、衆院側（当選後の姿）を優先する。
  function resolveUniquePersonByName(pool, name) {
    if (!name) return null;
    var matches = (pool || []).filter(function (m) {
      return m && (m.name || m.member) === name;
    });
    if (!matches.length) return null;
    var keys = {};
    matches.forEach(function (m) { keys[personKey(m)] = true; });
    if (Object.keys(keys).length !== 1) return null;
    var house = matches.filter(function (m) { return m.house === "衆"; });
    return house.length ? house[0] : matches[0];
  }
  // プールの重複人物を1人に寄せる。転じた議員が衆院当選者と参院議員の
  // 両方に現れる場合は衆院側（当選後の姿）を残し、同名の別人はIDが
  // 違うため両方残る。並び順は最初に現れた位置を保つ。
  function dedupePersonPool(pool) {
    var indexByKey = {}, out = [];
    (pool || []).forEach(function (m) {
      if (!m) return;
      var key = personKey(m);
      if (!key) return;
      if (!(key in indexByKey)) {
        indexByKey[key] = out.length;
        out.push(m);
      } else if (out[indexByKey[key]].house === "参" && m.house === "衆") {
        out[indexByKey[key]] = m;
      }
    });
    return out;
  }
  // 転じた議員が衆院に立候補しているか。小選挙区候補（比例重複含む）は
  // 候補者調整の不出馬（withdrawn）で立候補を取りやめる。比例単独の
  // 藤井孝男は比例名簿の無効化（prDisabled）で取りやめる（小選挙区
  // 候補の比例名簿無効化だけでは小選挙区への出馬は続くため除かない）。
  function transferCandidacyActive(transfer, withdrawn, prDisabled) {
    if (!transfer) return false;
    if (transfer.prOnly) return !(prDisabled && prDisabled[transfer.candidateId]);
    return !(withdrawn && withdrawn[transfer.candidateId]);
  }
  // 参院側レコードを除くべき参院IDの集合 {senateId: true}。
  // 衆院に立候補している転じた議員だけが対象で、不出馬に切り替えると
  // 集合から外れて参院議員として戻る（プール・集計とも）。
  function excludedSenateIds(withdrawn, prDisabled) {
    var o = {};
    SENATE_TO_HOUSE_TRANSFERS.forEach(function (t) {
      if (transferCandidacyActive(t, withdrawn, prDisabled)) o[t.senateId] = true;
    });
    return o;
  }
  // 参院議員リストから、衆院に立候補している転じた議員の参院側
  // レコードを除く。members の各要素は {id（参院ID）, ...} または
  // {senateId, ...}（議員プールの参院エントリ）のどちらでもよい。
  function filterSenateMembers(members, withdrawn, prDisabled) {
    var excluded = excludedSenateIds(withdrawn, prDisabled);
    return (members || []).filter(function (m) {
      var id = m && (m.senateId || m.id);
      return !id || !excluded[id];
    });
  }

  // ---- 固定票・浮動票（仮定。利用者が変更できる）----
  // 固定票は「絶対に動かない票」ではなく、組織動員・支持習慣・
  // 地域／候補者関係・強い帰属意識などにより、一般的な支持率変動に
  // 対して動きにくい票を指す。初期値は実測値ではなく仮定である。
  // 表示区分ごとの固定票割合（%）の初期値。shoha は党派別初期値が
  // ない政党コードへのフォールバック（デフォルト50%）、ind は比例の
  // 無所属などに使うグループ値（小選挙区の無所属候補は候補者別）。
  var FIXED_VOTE_DEFAULTS = {
    ldp: 50, dpj: 40, ishin: 25, komei: 75, your: 25, mirai: 20,
    jcp: 70, sdp: 60, daichi: 65, pnp: 55, shoha: 50, ind: 70
  };
  // 諸派に集約される政党コードごとの固定票割合（%）の初期値。
  // 組織基盤のある幸福実現党は高め（60%）、新党日本は35%、
  // 新党改革・その他の諸派はデフォルトの50%とする仮定。
  // 支持率・政策画面で党派別に変更できる（state.shohaFixedVoteShares）。
  var SHOHA_PARTIES = [
    { id: "hrp", name: "幸福実現党" },
    { id: "kaikaku", name: "新党改革" },
    { id: "nippon", name: "新党日本" },
    { id: "other", name: "その他の諸派" }
  ];
  var SHOHA_FIXED_VOTE_DEFAULTS = {
    hrp: 60, kaikaku: 50, nippon: 35, other: 50
  };
  // 小選挙区の無所属候補の固定票割合（%）の初期値。候補者の区分で
  // 分ける仮定: 現職70%・前職60%・元職55%・新人40%。
  // 2012年候補者データの区分は新・前・元のみで「現」は現れないため、
  // 解散時点の現職に当たる「前」の候補には前職60%が適用される。
  // 候補者調整画面で候補者ごとに変更できる（state.indFixedVoteShares）。
  var IND_FIXED_VOTE_DEFAULTS_BY_STATUS = {
    "現": 70, "前": 60, "元": 55, "新": 40
  };
  function clampNum(v, lo, hi, fallback) {
    return typeof v === "number" && isFinite(v)
      ? Math.min(hi, Math.max(lo, v)) : fallback;
  }
  // groupId の固定票割合（%）。overrides（state.fixedVoteShares）があれば優先。
  function fixedVoteShare(groupId, overrides) {
    var dflt = typeof FIXED_VOTE_DEFAULTS[groupId] === "number"
      ? FIXED_VOTE_DEFAULTS[groupId] : 50;
    return clampNum(overrides && overrides[groupId], 0, 100, dflt);
  }
  // 政党コード単位の固定票割合（%）。諸派の政党コード（hrp等）は
  // 党派別初期値・上書き（state.shohaFixedVoteShares）を優先し、
  // 党派別初期値のない諸派コードは諸派グループ値（デフォルト50%）を使う。
  // それ以外は表示区分の値を使う。party が "shoha" 自体の場合は
  // 諸派グループ値を返す。
  function partyFixedVoteShare(party, fixedOverrides, shohaOverrides) {
    if (Object.prototype.hasOwnProperty.call(SHOHA_FIXED_VOTE_DEFAULTS, party)) {
      return clampNum(shohaOverrides && shohaOverrides[party], 0, 100,
        SHOHA_FIXED_VOTE_DEFAULTS[party]);
    }
    var g = PARTY_TO_GROUP[party] || party || "shoha";
    return fixedVoteShare(g, fixedOverrides);
  }
  // 無所属候補の区分による固定票割合の初期値（%）。区分が表にない
  // 場合は null（呼び出し側でグループ値にフォールバックする）。
  function indFixedVoteDefault(status) {
    return Object.prototype.hasOwnProperty.call(
      IND_FIXED_VOTE_DEFAULTS_BY_STATUS, status)
      ? IND_FIXED_VOTE_DEFAULTS_BY_STATUS[status] : null;
  }
  // 候補者単位の固定票割合（%）。
  // candidate: {id, party（実効政党コード）, status}
  // 小選挙区の無所属候補は、候補者別の上書き
  // （state.indFixedVoteShares[candidateId]）があればそれを、
  // なければ区分による初期値を使う。区分が不明な場合は無所属
  // グループ値にフォールバックする。無所属以外は政党単位の値。
  function candidateFixedVoteShare(candidate, fixedOverrides,
                                   shohaOverrides, indOverrides) {
    if (!candidate) return fixedVoteShare("shoha", fixedOverrides);
    if (candidate.party === "ind") {
      var override = indOverrides && indOverrides[candidate.id];
      if (typeof override === "number" && isFinite(override)) {
        return clampNum(override, 0, 100, fixedVoteShare("ind", fixedOverrides));
      }
      var dflt = indFixedVoteDefault(candidate.status);
      return dflt !== null ? dflt : fixedVoteShare("ind", fixedOverrides);
    }
    return partyFixedVoteShare(candidate.party, fixedOverrides, shohaOverrides);
  }
  // 実効支持率係数 = 固定票割合 + 浮動票割合 × 支持率変化率。
  // party は政党コード（hrp等）でも表示区分IDでもよい。
  // 諸派の政党コードは党派別割合を使う（shohaOverrides）。
  // 支持率変化率1.0では固定票割合によらず1.0（史実再現を維持）。
  function voteFactor(party, supportFactor, fixedOverrides, shohaOverrides) {
    var fixed = partyFixedVoteShare(party, fixedOverrides, shohaOverrides) / 100;
    var sf = typeof supportFactor === "number" && isFinite(supportFactor)
      ? supportFactor : 1.0;
    return fixed + (1 - fixed) * sf;
  }
  // 候補者単位の実効支持率係数。小選挙区の無所属候補は候補者別の
  // 固定票割合を使う。それ以外は voteFactor と同じ。
  function candidateVoteFactor(candidate, supportFactor, fixedOverrides,
                               shohaOverrides, indOverrides) {
    var fixed = candidateFixedVoteShare(candidate, fixedOverrides,
      shohaOverrides, indOverrides) / 100;
    var sf = typeof supportFactor === "number" && isFinite(supportFactor)
      ? supportFactor : 1.0;
    return fixed + (1 - fixed) * sf;
  }

  // ---- 思想座標と票の配分の重み ----
  // 4軸（各-5〜+5）。座標初期値は各党の公約に基づく暫定評価であり、
  // 実測値ではない。支持率・政策画面のスライダーで政党ごとに変更できる。
  // 無所属・諸派は座標なし（配分の重みは一律30%）。
  var IDEOLOGY_AXES = [
    { id: "economy", name: "経済", negative: "市場重視", positive: "再分配" },
    { id: "constitution", name: "安全保障", negative: "護憲", positive: "改憲" },
    { id: "society", name: "価値観", negative: "保守", positive: "リベラル" },
    { id: "energy", name: "エネルギー", negative: "原発推進", positive: "脱原発" }
  ];
  // [経済, 安全保障, 価値観, エネルギー]
  // エネルギー軸（-5=原発推進／+5=脱原発）は2012年当時の各党の
  // 原発政策に基づく暫定評価: 自民-3・民主0・維新+2・公明+2・
  // みんな+1・未来+5・共産+4・社民+5・新党大地0・国民新-2。
  var IDEOLOGY_COORDS_DEFAULT = {
    ldp: [-1, 5, -3, -3], dpj: [2, -1, 1, 0],
    ishin: [-2, 4, -3, 2], komei: [2, -1, 1, 2],
    your: [-4, 2, 0, 1], mirai: [4, -4, 3, 5],
    jcp: [5, -5, 4, 4], sdp: [4, -5, 5, 5],
    daichi: [2, -1, 0, 0], pnp: [2, 2, -3, -2]
  };
  // 2012年当時の連立・選挙協力・推薦関係（配分の重み+15の対象）。
  // 自民-公明（選挙協力・相互推薦）、民主-国民新（連立）、
  // 維新-みんな（選挙協力・相互推薦）、未来-大地（連携・相互推薦）。
  // 候補者プロフィールの推薦・支持欄に相手政党名がある場合も対象にする。
  var TRANSFER_ALLIED_PAIRS = [
    ["ldp", "komei"], ["dpj", "pnp"], ["ishin", "your"], ["mirai", "daichi"]
  ];
  // プロフィールの推薦・支持欄の略称 -> 表示区分ID
  var RECOMMENDATION_GROUPS = {
    "自民": "ldp", "民主": "dpj", "維新": "ishin", "公明": "komei",
    "みんな": "your", "みん": "your", "未来": "mirai", "共産": "jcp",
    "社民": "sdp", "大地": "daichi", "国民": "pnp", "改革": "shoha"
  };
  // 旧形式の座標配列を現行の4軸配列へ変換する。
  // - 5要素（version 8〜10）: 2番目の要素を除く
  //   （[経済, 旧2番目軸, 安全保障, 価値観, エネルギー]
  //     → [経済, 安全保障, 価値観, エネルギー]）。
  // - version 7以前の4要素（エネルギー軸追加前）: 2番目の要素を除き、
  //   エネルギー軸に初期値を補う
  //   （[経済, 旧2番目軸, 安全保障, 価値観]
  //     → [経済, 安全保障, 価値観, エネルギー初期値]）。
  //   現行形式も4要素のため、この判別には設定バージョンが必要。
  // - それ以外（現行形式・バージョン不明の4要素以下）はそのまま使う。
  // 不足・不正な要素は初期値で補い、範囲は-5〜+5に収める。
  // 座標のない区分（無所属・諸派）は null。
  function normalizeIdeologyCoords(groupId, coords, settingsVersion) {
    var dflt = IDEOLOGY_COORDS_DEFAULT[groupId];
    if (!dflt) return null;
    var o = Array.isArray(coords) ? coords : [];
    var src;
    if (o.length >= 5) {
      src = [o[0], o[2], o[3], o[4]];
    } else if (typeof settingsVersion === "number" && settingsVersion <= 7) {
      src = [o[0], o[2], o[3], undefined];
    } else {
      src = o;
    }
    return dflt.map(function (v, i) {
      return clampNum(src[i], -5, 5, v);
    });
  }
  // 設定全体の思想座標（{groupId: 座標配列}）を現行形式へ移行する。
  // settingsVersion は保存された設定のバージョン（不明なら省略可。
  // その場合、5要素は旧形式として変換し、4要素は現行形式とみなす）。
  function migrateIdeologyCoords(coordsByGroup, settingsVersion) {
    var o = {};
    Object.keys(IDEOLOGY_COORDS_DEFAULT).forEach(function (g) {
      o[g] = normalizeIdeologyCoords(g,
        coordsByGroup && coordsByGroup[g], settingsVersion);
    });
    return o;
  }
  // 座標（4要素）。旧形式の5要素配列が渡された場合は2番目の要素を
  // 除いて読む。エネルギー軸追加前の旧4要素配列は現行形式と区別
  // できないため、設定読み込み時に migrateIdeologyCoords で
  // バージョンを見て変換する。座標のない区分（無所属・諸派）は null。
  function ideologyCoords(groupId, overrides) {
    return normalizeIdeologyCoords(groupId, overrides && overrides[groupId]);
  }
  function recommendationGroups(profile) {
    if (!profile || !profile.recommendation) return [];
    return String(profile.recommendation).split("/").map(function (s) {
      return RECOMMENDATION_GROUPS[s.trim()];
    }).filter(Boolean);
  }
  // 連立・推薦関係か。allied を明示した場合はそれを優先する。
  function isAlliedTransfer(fromGroup, toGroup, fromProfile, toProfile) {
    var pair = TRANSFER_ALLIED_PAIRS.some(function (p) {
      return (p[0] === fromGroup && p[1] === toGroup) ||
             (p[0] === toGroup && p[1] === fromGroup);
    });
    if (pair) return true;
    return recommendationGroups(fromProfile).indexOf(toGroup) >= 0 ||
           recommendationGroups(toProfile).indexOf(fromGroup) >= 0;
  }
  /**
   * 配分の重みの自動計算（%。従来の移転率式）。
   * opts: {fromParty, toParty（政党コードまたは表示区分ID）,
   *        fromProfile, toProfile（推薦関係の判定用・省略可）,
   *        coords（state.ideologyCoords・省略時は初期値）,
   *        allied（連立・推薦関係を明示する場合）}
   * 戻り値: {rate, distance（座標距離・対象外はnull）, allied, kind}
   *   kind: "noCoord"（無所属・諸派で一律30）/ "sameParty"（同政党内90）/
   *         "allied"（距離計算+15・上限85）/ "distance"（距離計算のみ）
   */
  function autoTransferRate(opts) {
    opts = opts || {};
    var fromGroup = PARTY_TO_GROUP[opts.fromParty] || opts.fromParty;
    var toGroup = PARTY_TO_GROUP[opts.toParty] || opts.toParty;
    var fromCoords = ideologyCoords(fromGroup, opts.coords);
    var toCoords = ideologyCoords(toGroup, opts.coords);
    if (!fromCoords || !toCoords) {
      return { rate: 30, distance: null, allied: false, kind: "noCoord" };
    }
    if (fromGroup === toGroup) {
      return { rate: 90, distance: 0, allied: false, kind: "sameParty" };
    }
    var sum = 0;
    for (var i = 0; i < IDEOLOGY_AXES.length; i++) {
      var diff = fromCoords[i] - toCoords[i];
      sum += diff * diff;
    }
    var distance = Math.sqrt(sum / IDEOLOGY_AXES.length); // 4軸差のRMS
    var rate = 5 + 70 * Math.exp(-Math.pow(distance / 5, 2));
    var allied = typeof opts.allied === "boolean" ? opts.allied
      : isAlliedTransfer(fromGroup, toGroup, opts.fromProfile, opts.toProfile);
    if (allied) rate = Math.min(85, rate + 15);
    return { rate: rate, distance: distance, allied: allied,
             kind: allied ? "allied" : "distance" };
  }

  // 自動配分の合計上限（%）。最低20%は棄権・白票扱いになる。
  // 手動配分には適用せず、合計100%まで配分できる。
  var AUTO_VOTE_ALLOCATION_CAP = 80;
  /**
   * 不出馬候補の票の自動配分（イデオロギー別）。
   * opts: {fromParty, fromProfile,
   *        recipients: [{id, party, profile}]（同じ選挙区の残存候補）,
   *        coords（state.ideologyCoords・省略時は初期値）}
   * 各残存候補への重みは autoTransferRate（従来の移転率式）。
   * 重み合計が80%を超える場合のみ比例縮小して合計80%にし
   * （normalized=true・棄権20%）、80%以下ならそのまま配分して
   * 残りを棄権・白票（abstentionShare）とする。
   * 比例縮小しても配分先同士の配分比率は重みの比率のまま変わらない。
   * 戻り値: {manual:false, normalized, totalWeight, totalShare,
   *          abstentionShare, lostShare:0,
   *          allocations:[{toId, toParty, weight, share, distance,
   *                        allied, kind}]}
   */
  function autoVoteAllocation(opts) {
    opts = opts || {};
    var allocations = (opts.recipients || []).map(function (r) {
      var auto = autoTransferRate({
        fromParty: opts.fromParty, toParty: r.party,
        fromProfile: opts.fromProfile, toProfile: r.profile,
        coords: opts.coords
      });
      return {
        toId: r.id, toParty: r.party, weight: auto.rate, share: auto.rate,
        distance: auto.distance, allied: auto.allied, kind: auto.kind
      };
    });
    var totalWeight = allocations.reduce(function (a, x) {
      return a + x.weight;
    }, 0);
    var normalized = totalWeight > AUTO_VOTE_ALLOCATION_CAP;
    var scale = normalized ? AUTO_VOTE_ALLOCATION_CAP / totalWeight : 1;
    allocations.forEach(function (x) { x.share = x.weight * scale; });
    var totalShare = allocations.reduce(function (a, x) {
      return a + x.share;
    }, 0);
    return {
      manual: false, normalized: normalized, totalWeight: totalWeight,
      totalShare: totalShare, abstentionShare: Math.max(0, 100 - totalShare),
      lostShare: 0, allocations: allocations
    };
  }
  /**
   * 配分の解決。opts.manualShares が null・省略なら自動配分、
   * オブジェクト（{配分先candidateId: %}）なら手動配分。
   * 手動配分にない残存候補への配分は0%（一本化は他候補を0にする）。
   * 手動配分の配分先が残存候補にいない場合（後から不出馬・他選挙区へ
   * 移動など）は再正規化せず、その分（lostShare）は棄権扱いになる。
   * 手動配分には自動配分の上限80%は適用せず、合計100%まで配分できる
   * （一本化も可能）。合計が100%を超える設定は画面側で制限するが、
   * エンジンでも防御的に比例縮小して合計100%以内に収める。
   * 手動配分は思想座標を変更しても上書きされない（重み・根拠表示
   * のみ現在の座標で計算する）。
   */
  function resolveVoteAllocation(opts) {
    opts = opts || {};
    var auto = autoVoteAllocation(opts);
    if (!opts.manualShares || typeof opts.manualShares !== "object") {
      return auto;
    }
    var recipientIds = {};
    auto.allocations.forEach(function (x) { recipientIds[x.toId] = true; });
    var lostRaw = 0;
    Object.keys(opts.manualShares).forEach(function (id) {
      if (!recipientIds[id]) {
        lostRaw += clampNum(opts.manualShares[id], 0, 100, 0);
      }
    });
    var rawTotal = lostRaw;
    auto.allocations.forEach(function (x) {
      x.share = clampNum(opts.manualShares[x.toId], 0, 100, 0);
      rawTotal += x.share;
    });
    var normalized = rawTotal > 100;
    var scale = normalized ? 100 / rawTotal : 1;
    auto.allocations.forEach(function (x) { x.share *= scale; });
    var totalShare = auto.allocations.reduce(function (a, x) {
      return a + x.share;
    }, 0);
    return {
      manual: true, normalized: normalized, totalWeight: rawTotal,
      totalShare: totalShare, abstentionShare: Math.max(0, 100 - totalShare),
      lostShare: lostRaw * scale, allocations: auto.allocations
    };
  }
  // 旧設定の「票を譲る相手」指定（{to, rate|null}）を、その相手への
  // 一本化配分（手動配分 {配分先candidateId: %}）へ移行する。
  // rate が数値ならその値、null・省略なら移行時点の自動計算値
  // （autoRate、省略時は30）を使う。移行後は手動配分として扱われ、
  // 思想座標の変更では上書きされない（自動配分に戻すこともできる）。
  function migrateLegacyVoteTransfer(transfer, autoRate) {
    if (!transfer || typeof transfer.to !== "string" || !transfer.to) {
      return null;
    }
    var rate = typeof transfer.rate === "number" && isFinite(transfer.rate)
      ? transfer.rate
      : (typeof autoRate === "number" && isFinite(autoRate) ? autoRate : 30);
    var shares = {};
    shares[transfer.to] = clampNum(rate, 0, 100, 30);
    return shares;
  }
  // 手動配分設定（{fromId: {toId: %}}）の検証・補完。
  // 空オブジェクト（全て棄権の手動配分）は保持する。合計が100%を
  // 超える場合は比例縮小して100%に収める。自分自身への配分は除く。
  function sanitizeVoteAllocations(c) {
    var o = {};
    if (c && typeof c === "object") Object.keys(c).forEach(function (id) {
      var shares = c[id];
      if (!shares || typeof shares !== "object" || Array.isArray(shares)) {
        return;
      }
      var clean = {}, total = 0;
      Object.keys(shares).forEach(function (toId) {
        if (toId === id) return;
        if (typeof shares[toId] === "number" && isFinite(shares[toId])) {
          clean[toId] = clampNum(shares[toId], 0, 100, 0);
          total += clean[toId];
        }
      });
      if (total > 100) {
        Object.keys(clean).forEach(function (toId) {
          clean[toId] = clean[toId] * 100 / total;
        });
      }
      o[id] = clean;
    });
    return o;
  }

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

  // 野田第3次改造内閣（2012年10月1日発足）の解散時点（2012年11月16日）の布陣。
  // 法務大臣は田中慶秋が10月23日に辞任し、滝実が10月24日に就任したため滝実とする。
  // 森本敏（防衛大臣）は民間人。参議院議員の閣僚は senateId で
  // 参院プロフィール（data/senateProfiles2012.json）を参照する。
  // 兼務ポストは1ポスト1行に分割し、同一人物が複数行に現れる形（兼任）で表す。
  // 全28ポスト・19人。兼任者は岡田克也（2）・樽床伸二（2）・小平忠正（2）・
  // 中塚一宏（4）・前原誠司（3）・下地幹郎（2）。
  var HISTORICAL_CABINET = [
    { post: "内閣総理大臣", name: "野田佳彦", group: "dpj", candidateId: "chiba-4-1" },
    { post: "副総理", name: "岡田克也", group: "dpj", candidateId: "mie-3-1" },
    { post: "内閣府特命担当大臣（行政刷新）", name: "岡田克也", group: "dpj", candidateId: "mie-3-1" },
    { post: "総務大臣", name: "樽床伸二", group: "dpj", candidateId: "osaka-12-3" },
    { post: "内閣府特命担当大臣（沖縄及び北方対策）", name: "樽床伸二", group: "dpj", candidateId: "osaka-12-3" },
    { post: "法務大臣", name: "滝実", group: "dpj", status: "元", houseWins: 6, career: "法務大臣〈元〉衆院議員" },
    { post: "外務大臣", name: "玄葉光一郎", group: "dpj", candidateId: "fukushima-3-1" },
    { post: "財務大臣", name: "城島光力", group: "dpj", candidateId: "kanagawa-10-2" },
    { post: "文部科学大臣", name: "田中真紀子", group: "dpj", candidateId: "niigata-5-2" },
    { post: "厚生労働大臣", name: "三井辨雄", group: "dpj", candidateId: "hokkaido-2-2" },
    { post: "農林水産大臣", name: "郡司彰", group: "dpj", house: "senate", senateId: "senate-074" },
    { post: "経済産業大臣", name: "枝野幸男", group: "dpj", candidateId: "saitama-5-1" },
    { post: "国土交通大臣", name: "羽田雄一郎", group: "dpj", house: "senate", senateId: "senate-024" },
    { post: "環境大臣", name: "長浜博行", group: "dpj", house: "senate", senateId: "senate-030" },
    { post: "防衛大臣", name: "森本敏", group: "ind", status: "新", houseWins: 0, career: "防衛大臣（民間人）・防衛大学校教授" },
    { post: "内閣官房長官", name: "藤村修", group: "dpj", candidateId: "osaka-7-3" },
    { post: "復興大臣", name: "平野達男", group: "dpj", house: "senate", senateId: "senate-013" },
    { post: "国家公安委員会委員長", name: "小平忠正", group: "dpj", candidateId: "hokkaido-10-2" },
    { post: "内閣府特命担当大臣（消費者）", name: "小平忠正", group: "dpj", candidateId: "hokkaido-10-2" },
    { post: "内閣府特命担当大臣（金融）", name: "中塚一宏", group: "dpj", candidateId: "kanagawa-12-3" },
    { post: "内閣府特命担当大臣（新しい公共）", name: "中塚一宏", group: "dpj", candidateId: "kanagawa-12-3" },
    { post: "内閣府特命担当大臣（少子化対策）", name: "中塚一宏", group: "dpj", candidateId: "kanagawa-12-3" },
    { post: "内閣府特命担当大臣（男女共同参画）", name: "中塚一宏", group: "dpj", candidateId: "kanagawa-12-3" },
    { post: "内閣府特命担当大臣（経済財政政策）", name: "前原誠司", group: "dpj", candidateId: "kyoto-2-1" },
    { post: "内閣府特命担当大臣（科学技術政策）", name: "前原誠司", group: "dpj", candidateId: "kyoto-2-1" },
    { post: "国家戦略担当大臣", name: "前原誠司", group: "dpj", candidateId: "kyoto-2-1" },
    { post: "内閣府特命担当大臣（防災）", name: "下地幹郎", group: "pnp", candidateId: "okinawa-1-2" },
    { post: "郵政民営化担当大臣", name: "下地幹郎", group: "pnp", candidateId: "okinawa-1-2" }
  ];

  // 閣僚エントリの人物キー（personKey と同じ）。候補者ID・参院IDを
  // 優先し、同名の別人（金子恵美など）を区別する。転じた10人は
  // 参院ID・候補者IDのどちらでも同じキーになる。空席は null。
  function ministerKey(entry) {
    return personKey(entry);
  }

  // 兼任者を1人として数えるための一意化（最初に現れたエントリを残す）。
  function uniqueMinisters(lineup) {
    var seen = {}, out = [];
    (lineup || []).forEach(function (e) {
      var key = ministerKey(e);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(e);
    });
    return out;
  }

  var HISTORICAL_MINISTER_COUNT = uniqueMinisters(HISTORICAL_CABINET).length; // 19人

  // 結合表記のポスト名を個別ポストへ分割する（旧形式設定の移行用）。
  // 例: 「副総理・内閣府特命担当大臣（行政刷新）」
  //       → ["副総理", "内閣府特命担当大臣（行政刷新）"]
  //     「内閣府特命担当大臣（金融・新しい公共・少子化対策・男女共同参画）」
  //       → 特命担当大臣4ポスト
  //     「総務大臣・内閣府特命担当大臣（沖縄及び北方対策）国家公安委員会委員長・…」
  //       のように区切りが欠けた結合表記にも対応する。
  function splitCabinetPost(post) {
    if (!post) return [post];
    var s = String(post).trim().replace(/）(?=[^\s・）])/g, "）・");
    var parts = [], depth = 0, cur = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === "（") depth++;
      else if (ch === "）") depth = Math.max(0, depth - 1);
      if (ch === "・" && depth === 0) { parts.push(cur); cur = ""; }
      else cur += ch;
    }
    if (cur) parts.push(cur);
    var out = [];
    parts.forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = part.match(/^内閣府特命担当大臣（(.+)）$/);
      if (m && m[1].indexOf("・") >= 0) {
        m[1].split("・").forEach(function (inner) {
          inner = inner.trim();
          if (inner) out.push("内閣府特命担当大臣（" + inner + "）");
        });
      } else {
        out.push(part);
      }
    });
    return out.length ? out : [post];
  }

  // 結合ポストを含む布陣（旧形式設定）を、兼任の形（1ポスト1行）へ展開する。
  // {post, name, ...} 形式と {post, member} 形式の両方に対応し、担当者は保持する。
  function expandCabinetPosts(lineup) {
    var out = [];
    (lineup || []).forEach(function (e) {
      if (!e) return;
      splitCabinetPost(e.post).forEach(function (post) {
        var copy = {};
        Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
        copy.post = post;
        out.push(copy);
      });
    });
    return out;
  }


  // ---- 建制順（公式の閣僚名簿の順序）----
  // 内閣総理大臣 → 副総理 → 各省大臣（建制順）→ 内閣官房長官 → 復興大臣
  // → 国家公安委員会委員長 → 内閣府特命担当大臣 → その他の担当大臣。
  // 兼任ポストはそれぞれの建制順の位置に分散して表示する。
  var MINISTRY_ORDER = ["総務大臣", "法務大臣", "外務大臣", "財務大臣",
    "文部科学大臣", "厚生労働大臣", "農林水産大臣", "経済産業大臣",
    "国土交通大臣", "環境大臣", "防衛大臣"];
  function cabinetPostRank(post) {
    var p = String(post || "");
    if (p === "内閣総理大臣") return 0;
    if (p === "副総理") return 1;
    var mi = MINISTRY_ORDER.indexOf(p);
    if (mi >= 0) return 10 + mi;
    if (p === "内閣官房長官") return 30;
    if (p === "復興大臣") return 31;
    if (p === "国家公安委員会委員長") return 32;
    if (p.indexOf("内閣府特命担当大臣") === 0) return 40;
    return 50; // その他の担当大臣・ユーザーが追加したポスト
  }
  // 同順位内では史実内閣での並びを優先し、未知のポストは入力順を保つ（安定ソート）。
  function sortCabinetPosts(lineup) {
    var known = {};
    HISTORICAL_CABINET.forEach(function (e, i) {
      if (!(e.post in known)) known[e.post] = i;
    });
    return (lineup || []).map(function (e, i) { return { e: e, i: i }; })
      .sort(function (a, b) {
        var ra = cabinetPostRank(a.e && a.e.post), rb = cabinetPostRank(b.e && b.e.post);
        if (ra !== rb) return ra - rb;
        var ka = a.e && a.e.post in known ? known[a.e.post] : 10000 + a.i;
        var kb = b.e && b.e.post in known ? known[b.e.post] : 10000 + b.i;
        return ka - kb;
      }).map(function (x) { return x.e; });
  }
  // 組閣（開票後）の初期ポスト: 基本ポストのみ。
  // 国家公安委員会委員長・内閣府特命担当大臣・その他の○○担当大臣は含めず、
  // 必要に応じてユーザーがポスト追加で入れる。
  var FORMATION_DEFAULT_POSTS = ["内閣総理大臣", "副総理"].concat(MINISTRY_ORDER,
    ["内閣官房長官", "復興大臣"]);
  function formationDefaultCabinet() {
    return FORMATION_DEFAULT_POSTS.map(function (post) {
      return { post: post, member: "" };
    });
  }

  // ---- 特性タグ（略歴から抽出。表示・絞り込み専用）----
  // タグは略歴に根拠がある場合のみ付ける。判定できない人には付けない。
  var TRAIT_TAGS = [
    { id: "pm", label: "首相経験" },
    { id: "minister", label: "閣僚経験" },
    { id: "viceMinister", label: "副大臣・政務官経験" },
    { id: "partyOfficer", label: "党役員経験" },
    { id: "localChief", label: "地方首長経験" },
    { id: "localAssembly", label: "地方議員経験" },
    { id: "bureaucrat", label: "官僚出身" },
    { id: "localOfficial", label: "地方公務員出身" },
    { id: "private", label: "民間出身" },
    { id: "secretary", label: "秘書出身" },
    { id: "lawyer", label: "弁護士" },
    { id: "doctor", label: "医師・歯科医師" },
    { id: "scholar", label: "学者・大学教員" },
    { id: "media", label: "メディア出身" },
    { id: "union", label: "労働組合出身" },
    { id: "selfDefense", label: "自衛官出身" },
    { id: "specFinance", label: "専門：財務・金融" },
    { id: "specForeign", label: "専門：外交" },
    { id: "specDefense", label: "専門：防衛" },
    { id: "specHealth", label: "専門：厚生労働" },
    { id: "specAgriculture", label: "専門：農林水産" },
    { id: "specTransport", label: "専門：国土交通" },
    { id: "specEducation", label: "専門：文教・科学技術" },
    { id: "specEconomy", label: "専門：経済産業" },
    { id: "specInternal", label: "専門：総務・自治" },
    { id: "specJustice", label: "専門：法務" },
    { id: "specEnvironment", label: "専門：環境" },
    { id: "specCabinet", label: "専門：内閣・行政改革" }
  ];
  var TRAIT_TAG_LABEL = {};
  TRAIT_TAGS.forEach(function (t) { TRAIT_TAG_LABEL[t.id] = t.label; });

  // 略歴を役職トークンに分割する（例: "首相〈元〉財務相・党幹事長代理"）
  function careerTokens(career) {
    return String(career || "").split(/[・〈〉]/)
      .map(function (t) { return t.trim(); }).filter(Boolean);
  }

  // 閣僚ポスト（首相・副総理・大臣・○○相・官房長官・閣僚級の庁長官・
  // 国家公安委員長）のトークンか。副大臣・大臣政務官・秘書官・補佐官・
  // 「次の内閣」ポストは閣僚ではない。
  var CABINET_CHIEF_RE = /(官房長官|防衛庁長官|科学技術庁長官|科技庁長官|経済企画庁長官|経企庁長官|総務庁長官|国土庁長官|環境庁長官|北海道開発庁長官|沖縄開発庁長官|行政管理庁長官|国家公安委員長)$/;
  function isCabinetToken(t) {
    if (/次の内閣/.test(t)) return false;
    if (/(副大臣|大臣政務官|政務次官|秘書官|補佐官|大臣官房|副長官)/.test(t)) return false;
    if (t === "首相" || t === "副総理" || /内閣総理大臣$/.test(t)) return true;
    if (/大臣/.test(t)) return true;
    if (CABINET_CHIEF_RE.test(t)) return true;
    if (/相$/.test(t) && t.length >= 2) return true; // 外相・財務相・厚労相など
    return false;
  }
  function isPmToken(t) {
    return t === "首相" || /内閣総理大臣$/.test(t);
  }

  // 専門分野の判定元になるトークン（大臣・副大臣・政務官・国会の委員長・
  // 省庁の官僚ポスト）。党の総務会長など分野と無関係な役職は除く。
  function isSpecialtySourceToken(t) {
    if (/次の内閣/.test(t)) return false;
    if (/(秘書官|補佐官|総務会長|総務副会長)/.test(t)) return false;
    return /(大臣|副大臣|政務官|政務次官|委員長|省|庁|長官)/.test(t) || /相$/.test(t);
  }
  var SPECIALTY_RULES = [
    ["specFinance", /(財務|大蔵|金融|国税|蔵相|銀行局)/],
    ["specForeign", /(外務|外相|外交)/],
    ["specDefense", /(防衛|安全保障)/],
    ["specHealth", /(厚労|厚生|労働|労相|厚相)/],
    ["specAgriculture", /(農水|農林|林野|水産)/],
    ["specTransport", /(国交|国土交通|建設|運輸)/],
    ["specEducation", /(文科|文部|文教|科技|科学技術|文相)/],
    ["specEconomy", /(経産|経済産業|通産|資源エネルギー)/],
    ["specInternal", /(総務|自治|郵政)/],
    ["specJustice", /(法務|法相|司法)/],
    ["specEnvironment", /環境/],
    ["specCabinet", /(内閣府|官房長官|国家戦略|行政刷新|行革|公務員制度改革|規制改革)/]
  ];

  var PREFECTURE_RE = /(県|府|都|道|市|区|地区|支部|総支部)/;
  function isPartyOfficerToken(t) {
    // 県連・府連など地方組織の役職は除く（党県代表・大阪府副幹事長など）
    if (PREFECTURE_RE.test(t)) return false;
    if (/(幹事長|政調会長|政調副会長|総務会長|国対委員長|国対副委員長|国会対策委員長|国会対策副委員長|選対委員長|選挙対策委員長|書記長|書記局長|副総裁|党首|代表幹事|党委員長|党副委員長|党総裁)/.test(t)) return true;
    if (/(党代表|代表代行|副代表)/.test(t)) return true;
    if (/^(民主党|生活|自由党|新進党|新生党|国民新党|みんなの党|日本維新の会|公明党|社会民主党|日本共産党)代表$/.test(t)) return true;
    if (/党(政策|広報|組織|女性|企業団体|国民運動|財務|選挙対策|国会対策).*(委員長|副委員長)/.test(t)) return true;
    return false;
  }

  function isBureaucratToken(t) {
    if (/(官房長官|官房副長官|防衛庁長官|科学技術庁長官|科技庁長官|経済企画庁長官|経企庁長官|総務庁長官|環境庁長官|林野庁長官)$/.test(t) &&
        !/職員/.test(t)) {
      // 閣僚級の庁長官は政治任用であり官僚出身の根拠にしない。
      // 林野庁長官のような官僚ポストは下の省庁パターンで拾う。
      if (!/林野庁長官/.test(t)) return false;
    }
    if (/(省|庁)職員/.test(t)) return true;
    if (/事務次官|技監/.test(t)) return true;
    if (/(省|庁|内閣官房|内閣府|警察庁|国税庁|金融庁|消防庁).*(職員|局長|課長|室長|審議官|参事官|企画官|主計官|研究所長|専門官|長官)/.test(t)) return true;
    if (/国税局職員/.test(t)) return true;
    return false;
  }

  // 解散時点の史実内閣の閣僚氏名。参院議員の略歴は直近の参院選時点の
  // 記載で入閣前のものがあるため、略歴に閣僚ポストがなくても閣僚経験者
  // として扱う（2009・2026年版と同じ扱い）。
  var HISTORICAL_MINISTER_NAMES = {};
  HISTORICAL_CABINET.forEach(function (e) {
    if (e.name) HISTORICAL_MINISTER_NAMES[e.name] = true;
  });

  // profile: {name, career, localExperience}（候補者・参院プロフィール共通）
  // 戻り値: タグIDの配列（TRAIT_TAGS の順）。史実内閣の閣僚は略歴に
  // 閣僚ポストがなくても閣僚経験タグが付く。
  function traitTags(profile) {
    if (!profile) return [];
    var tokens = careerTokens(profile.career);
    var local = profile.localExperience || [];
    var found = {};
    if (HISTORICAL_MINISTER_NAMES[profile.name]) found.minister = true;
    function any(re, excludeRe) {
      return tokens.some(function (t) {
        return re.test(t) && !(excludeRe && excludeRe.test(t));
      });
    }
    if (tokens.some(isPmToken)) found.pm = true;
    if (tokens.some(isCabinetToken)) found.minister = true;
    if (any(/(副大臣|大臣政務官|政務次官)/, /秘書官/)) found.viceMinister = true;
    if (tokens.some(isPartyOfficerToken)) found.partyOfficer = true;
    // 地方経験タグ（localExperience）は「副知事」から「知事」を拾う等の
    // 部分一致を含むため、首長・地方議員は略歴トークンで判定する。
    // 略歴がない場合のみ地方経験タグを補助に使う。
    if (any(/(知事|市長|町長|村長|区長)/, /(副知事|副市長|秘書)/) ||
        (!tokens.length && local.some(function (x) {
          return /^(知事|市長|町長|村長|区長)$/.test(x); }))) found.localChief = true;
    if (any(/(市議|町議|村議|区議|県議|府議|都議|道議)/, /秘書/) ||
        (!tokens.length && local.some(function (x) {
          return /^(市議|町議|村議|区議|県議|府議|都議|道議)$/.test(x); }))) found.localAssembly = true;
    if (tokens.some(isBureaucratToken)) found.bureaucrat = true;
    if (any(/(県職員|市職員|町職員|村職員|東京都職員|市非常勤職員)$/) ||
        any(/^(県|市|町|村|都|府|道)職員$/) ||
        any(/(県|市|町|村).*(課長|部長|局長)$/, /(省|庁|議員|党|支部|銀行|支店)/)) found.localOfficial = true;
    if (any(/(社員|会社員|会社役員|会社長|会社顧問|会社専務|会社常務|取締役|銀行員|商社|経営者|会社経営)/,
            /(日本銀行員|アジア開発銀行)/) ||
        any(/社長$/, /(党|議員)/)) found.private = true;
    if (any(/秘書/, /(秘書官|秘書専門官)/)) found.secretary = true;
    if (any(/弁護士/)) found.lawyer = true;
    if (any(/(医師|歯科医)/, /(獣医師|派遣)/)) found.doctor = true;
    if (any(/(教授|准教授|助教授|大学講師)/)) found.scholar = true;
    if (any(/(記者|アナウンサー|キャスター)/)) found.media = true;
    if (any(/(労組|労連|総連|自治労|日教組|労働組合)/) ||
        any(/連合.*(顧問|会長|副会長|役員|委員|書記)/,
            /(ＰＴＡ|商工|幼稚園|農業協同組合|生協|民族)/)) found.union = true;
    if (any(/自衛官/)) found.selfDefense = true;
    var specTokens = tokens.filter(isSpecialtySourceToken);
    SPECIALTY_RULES.forEach(function (rule) {
      if (specTokens.some(function (t) { return rule[1].test(t); })) found[rule[0]] = true;
    });
    return TRAIT_TAGS.filter(function (t) { return found[t.id]; })
      .map(function (t) { return t.id; });
  }
  function traitTagLabels(profile) {
    return traitTags(profile).map(function (id) { return TRAIT_TAG_LABEL[id]; });
  }

  // 閣僚経験の有無。略歴がなければ null（判定できない）。
  // ただし史実内閣の閣僚は、参院略歴が入閣前の記載でも経験ありとする。
  function hasCabinetExperience(profile) {
    if (profile && HISTORICAL_MINISTER_NAMES[profile.name]) return true;
    if (!profile || !profile.career) return null;
    return careerTokens(profile.career).some(isCabinetToken);
  }

  // 内閣構成サマリー。lineup は {post, name} または {post, member} の配列
  // （candidateId / senateId があれば人物の識別に優先する）。
  // infoByName: 人物キー（personKey）または氏名 ->
  //   {age（2012年時点・不明はnull）, house（"衆"|"参"|"民間"|null）,
  //   cabinetExperience（true|false|null）}
  // 人物キーで引けなければ氏名で引く（旧来の氏名キー表との互換）。
  // 兼任者はID基準で1人として数える（同名の別人は2人、転じた議員の
  // 参院ID・候補者IDの両表記は1人）。空席は数えない。
  function cabinetSummary(lineup, infoByName) {
    var people = uniqueMinisters(lineup).filter(function (e) {
      return e && (e.name || e.member);
    });
    var ageSum = 0, ageKnown = 0, experienced = 0, experienceKnown = 0;
    var house = 0, senate = 0, otherHouse = 0;
    people.forEach(function (e) {
      var info = (infoByName &&
        (infoByName[personKey(e)] || infoByName[e.name || e.member])) || {};
      if (typeof info.age === "number" && isFinite(info.age)) {
        ageSum += info.age; ageKnown++;
      }
      if (info.cabinetExperience === true || info.cabinetExperience === false) {
        experienceKnown++;
        if (info.cabinetExperience) experienced++;
      }
      if (info.house === "衆") house++;
      else if (info.house === "参") senate++;
      else otherHouse++;
    });
    return {
      posts: (lineup || []).filter(function (e) { return e && (e.name || e.member); }).length,
      people: people.length,
      ageKnown: ageKnown,
      averageAge: ageKnown ? ageSum / ageKnown : null,
      cabinetExperienced: experienced,
      firstTime: experienceKnown - experienced,
      experienceKnown: experienceKnown,
      house: house,
      senate: senate,
      otherHouse: otherHouse
    };
  }

  // ---- 組閣のデフォルト配置（自動提案）----
  // 首相は首班指名の勝者。解散前内閣の閣僚が組閣母体のプール
  // （当選衆院議員＋参院議員）に残っていれば同じポストへ再任として
  // 引き継ぎ（兼任もそのまま）、空いた基本ポストは専門分野タグが
  // ポストに合う閣僚経験者を優先して提案する。同一人物の重複配置は
  // 避ける（兼任は再任の引き継ぎ分のみ）。追加ポストには提案しない。
  // 各行に basis（pm / reappointed / suggested / manual / ""）と
  // basisLabel（根拠表示）を持たせる。提案は初期配置・再適用時のみで、
  // 手動変更を後から上書きしないのは呼び出し側（app.js）の責務。
  var FORMATION_POST_SPECIALTY = {
    "総務大臣": "specInternal", "法務大臣": "specJustice",
    "外務大臣": "specForeign", "財務大臣": "specFinance",
    "文部科学大臣": "specEducation", "厚生労働大臣": "specHealth",
    "農林水産大臣": "specAgriculture", "経済産業大臣": "specEconomy",
    "国土交通大臣": "specTransport", "環境大臣": "specEnvironment",
    "防衛大臣": "specDefense", "内閣官房長官": "specCabinet",
    "復興大臣": "specCabinet"
  };
  function formationCandidateTier(post, cand) {
    var tags = (cand && cand.tags) || [];
    function has(id) { return tags.indexOf(id) >= 0; }
    var spec = FORMATION_POST_SPECIALTY[post];
    var hasSpec = !!(spec && has(spec));
    var minister = has("minister") || has("pm");
    if (post === "副総理") {
      if (has("pm")) return 60;
      if (minister) return 50;
      if (has("viceMinister")) return 30;
      if (has("partyOfficer")) return 20;
      return 0;
    }
    if (hasSpec && minister) return 60;
    if (hasSpec && has("viceMinister")) return 50;
    if (hasSpec) return 40;
    if (minister) return 30;
    if (has("viceMinister")) return 20;
    if (has("partyOfficer") || has("localChief")) return 10;
    return 0;
  }
  function formationSuggestionLabel(post, cand) {
    var tags = (cand && cand.tags) || [];
    function has(id) { return tags.indexOf(id) >= 0; }
    var spec = FORMATION_POST_SPECIALTY[post];
    var parts = [];
    if (spec && has(spec)) parts.push(TRAIT_TAG_LABEL[spec] || spec);
    if (has("pm")) parts.push("首相経験");
    else if (has("minister")) parts.push("閣僚経験");
    else if (has("viceMinister")) parts.push("副大臣・政務官経験");
    else if (has("partyOfficer")) parts.push("党役員経験");
    else if (has("localChief")) parts.push("地方首長経験");
    if (spec && !has(spec) && parts.length) parts.push("専門タグ一致なし");
    return "自動提案：" + (parts.join("・") || "候補者プールから提案");
  }
  // options: {posts（省略時は基本15）,
  //   winner（勝者。ID付きプール要素・人物キー・氏名のいずれか。
  //     同名の別人がプールに複数いる場合は氏名だけでは特定できず
  //     首相ポストは空欄になるため、呼び出し側はID付き要素を渡す）,
  //   winnerKey（勝者の人物キー・省略可。winner が氏名の場合の特定用）,
  //   preCabinet: [{post, name, candidateId?, senateId?}],
  //   pool: [{name, candidateId?, senateId?, tags, wins}]}
  // pool は組閣母体の制約を満たす候補のみ（勝者は母体外でも pool に
  // 含めて渡す）。人物の照合は候補者ID・参院ID優先（personKey）で
  // 行い、同名の別人（金子恵美2人）を区別し、表記違い（髙木義明／
  // 高木義明など）や転じた議員の参院ID↔候補者IDも同一人物として
  // 照合する。IDのない旧形式のエントリは、氏名がプール内で一意な
  // 場合だけ照合し、同名の別人が複数いて特定できない場合は別人へ
  // 引き継がない。
  // 戻り値の各行には配置した人物の candidateId / senateId も持たせる
  // （氏名と併せて設定へ保存し、再読み込み後も同名の別人を取り違え
  // ないようにする）。
  function suggestFormationCabinet(options) {
    var opts = options || {};
    var posts = (opts.posts && opts.posts.length
      ? opts.posts : FORMATION_DEFAULT_POSTS).slice();
    // 転じた議員の二重掲載（衆院当選者＋参院議員）を1人に寄せ、
    // 同名の別人は両方残す。
    var poolList = dedupePersonPool((opts.pool || []).filter(function (m) {
      return m && m.name;
    }));
    var poolByKey = {};
    poolList.forEach(function (m) { poolByKey[personKey(m)] = m; });
    // エントリ（解散前閣僚など）に対応するプール内人物を引く。
    // IDがあればIDで引き（同名の別人がプールに残っていても別人へ
    // 照合しない）、IDがなければ氏名が一意な場合だけ引く。
    function poolEntryFor(entry) {
      if (!entry) return null;
      if (hasPersonId(entry)) {
        return poolByKey[personKey(entry)] || null;
      }
      return resolveUniquePersonByName(poolList,
        entry.name || entry.member);
    }
    // 勝者の特定。ID付き要素・人物キーならID基準で本人を引き、
    // 氏名だけなら一意な場合に限る。
    function winnerPoolEntry() {
      if (opts.winnerKey && poolByKey[opts.winnerKey]) {
        return poolByKey[opts.winnerKey];
      }
      if (!opts.winner) return null;
      var key = personKey(opts.winner);
      if (key && key.indexOf("name:") !== 0) {
        return poolByKey[key] || null;
      }
      return resolveUniquePersonByName(poolList,
        typeof opts.winner === "string"
          ? opts.winner : (opts.winner.name || opts.winner.member));
    }
    function place(row, cand, basis, basisLabel) {
      row.member = cand.name;
      if (cand.candidateId) row.candidateId = cand.candidateId;
      else delete row.candidateId;
      if (cand.senateId) row.senateId = cand.senateId;
      else delete row.senateId;
      row.basis = basis;
      row.basisLabel = basisLabel;
    }
    var rows = posts.map(function (post) {
      return { post: post, member: "", basis: "", basisLabel: "" };
    });
    var used = {}; // 自動提案で重複配置しない人物キー（首相・再任・提案済み）
    rows.forEach(function (row) {
      if (row.post !== "内閣総理大臣") return;
      var winnerEntry = winnerPoolEntry();
      if (winnerEntry) {
        place(row, winnerEntry, "pm", "首班指名の勝者");
        used[personKey(winnerEntry)] = true;
      }
    });
    // 再任: 解散前内閣の同じポストの閣僚がプールに残っていれば引き継ぐ。
    // 落選・組閣母体外の人はプールにいないため置かれない。同名の
    // 別人はIDが異なるため引き継がれない。
    rows.forEach(function (row) {
      if (row.member || row.post === "内閣総理大臣") return;
      var pre = (opts.preCabinet || []).filter(function (e) {
        return e && e.post === row.post && poolEntryFor(e);
      })[0];
      if (pre) {
        var cand = poolEntryFor(pre);
        place(row, cand, "reappointed", "再任（解散前内閣）");
        used[personKey(cand)] = true;
      }
    });
    // 空きポストへの提案。専門タグ一致の候補が少ないポストから先に
    // 埋め、唯一の適任者を他ポストに取られないようにする。
    var basic = {};
    FORMATION_DEFAULT_POSTS.forEach(function (p) { basic[p] = true; });
    var remaining = rows.filter(function (row) {
      return !row.member && row.post !== "内閣総理大臣" && basic[row.post];
    });
    function bestFor(post) {
      var best = null, bestTier = 0, tierCount = 0;
      Object.keys(poolByKey).forEach(function (key) {
        if (used[key]) return;
        var cand = poolByKey[key];
        var tier = formationCandidateTier(post, cand);
        if (!tier) return;
        if (tier > bestTier) { bestTier = tier; tierCount = 1; best = cand; }
        else if (tier === bestTier) {
          tierCount++;
          var bw = typeof best.wins === "number" ? best.wins : -1;
          var cw = typeof cand.wins === "number" ? cand.wins : -1;
          var byName = String(cand.name)
            .localeCompare(String(best.name), "ja");
          if (cw > bw || (cw === bw && (byName < 0 || (byName === 0 &&
              String(personKey(cand))
                .localeCompare(String(personKey(best))) < 0)))) {
            best = cand;
          }
        }
      });
      return { cand: best, tier: bestTier, tierCount: tierCount };
    }
    while (remaining.length) {
      var chosen = null, chosenInfo = null;
      remaining.forEach(function (row) {
        var info = bestFor(row.post);
        if (!info.cand) return;
        if (!chosen || info.tier > chosenInfo.tier ||
            (info.tier === chosenInfo.tier &&
             info.tierCount < chosenInfo.tierCount)) {
          chosen = row; chosenInfo = info;
        }
      });
      if (!chosen) break; // 根拠のある候補がいないポストは空欄のまま
      place(chosen, chosenInfo.cand, "suggested",
        formationSuggestionLabel(chosen.post, chosenInfo.cand));
      used[personKey(chosenInfo.cand)] = true;
      remaining = remaining.filter(function (row) { return row !== chosen; });
    }
    return rows;
  }
  // 「空欄に戻す」: 首相ポスト以外を空欄化する（ポスト自体は残す）。
  // winner はID付きプール要素・人物キー・氏名のいずれでもよい
  // （ID付き要素なら同名の別人のうち勝者本人を首相ポストへ残し、
  // IDも併記する）。winner 省略時は既存の首相行をそのまま残す。
  function clearFormationCabinet(rows, winner) {
    var winnerEntry = null;
    if (winner && typeof winner === "object") {
      winnerEntry = winner;
    } else if (winner) {
      var winnerKey = personKey(winner);
      if (winnerKey && winnerKey.indexOf("name:") !== 0) {
        winnerEntry = (rows || []).filter(function (row) {
          return row && row.member && personKey(row) === winnerKey;
        })[0] || null;
      } else {
        var sameName = (rows || []).filter(function (row) {
          return row && row.member === winner;
        });
        var distinct = {};
        sameName.forEach(function (row) {
          distinct[personKey(row)] = true;
        });
        // 氏名だけでは同名の別人を特定できないため、その場合はIDを付けない
        winnerEntry = Object.keys(distinct).length === 1
          ? sameName[0] : { name: winner };
      }
    }
    return (rows || []).map(function (row) {
      if (row && row.post === "内閣総理大臣") {
        if (!winnerEntry) return row;
        var pmRow = { post: row.post,
                      member: winnerEntry.name || winnerEntry.member || "",
                      basis: "pm", basisLabel: "首班指名の勝者" };
        var candidateId = winnerEntry.candidateId ||
          winnerEntry.memberCandidateId;
        var senateId = winnerEntry.senateId || winnerEntry.memberSenateId;
        if (candidateId) pmRow.candidateId = candidateId;
        if (senateId) pmRow.senateId = senateId;
        return pmRow;
      }
      var copy = {};
      Object.keys(row || {}).forEach(function (k) { copy[k] = row[k]; });
      copy.member = ""; copy.basis = ""; copy.basisLabel = "";
      delete copy.candidateId; delete copy.senateId;
      delete copy.memberCandidateId; delete copy.memberSenateId;
      return copy;
    });
  }
  // 旧設定の組閣行（basis / basisLabel なし）も壊れず読めるよう正規化
  // する。由来不明の配置は手動扱いにせず、根拠表示なし（basis:""）の
  // まま残す。同名別人の区別用ID（candidateId / senateId。
  // memberCandidateId / memberSenateId 表記も受ける）は氏名と併せて
  // 保持し、空席行では落とす。旧設定（IDなし）の行は氏名だけのまま
  // 残し、解決は呼び出し側で氏名がプール内で一意な場合に限る。
  var FORMATION_BASES = ["pm", "reappointed", "suggested", "manual", ""];
  function normalizeFormationCabinet(rows) {
    if (!Array.isArray(rows)) return rows;
    return rows.filter(function (row) { return row && row.post; })
      .map(function (row) {
        var basis = FORMATION_BASES.indexOf(row.basis) >= 0 ? row.basis : "";
        var member = typeof row.member === "string" ? row.member
          : (typeof row.name === "string" ? row.name : "");
        var normalized = {
          post: row.post,
          member: member,
          basis: member ? basis : "",
          basisLabel: member && typeof row.basisLabel === "string"
            ? row.basisLabel : ""
        };
        var candidateId = row.candidateId || row.memberCandidateId;
        var senateId = row.senateId || row.memberSenateId;
        if (member && typeof candidateId === "string" && candidateId)
          normalized.candidateId = candidateId;
        if (member && typeof senateId === "string" && senateId)
          normalized.senateId = senateId;
        return normalized;
      });
  }

  // 首班指名の投票先の正規化。投票先は氏名文字列（旧形式）のほか、
  // 人物キー文字列（"candidate:..." / "senate:..."）やID付き要素でも
  // 渡せる。ID付きの投票は同名の別人（金子恵美2人）と合算せず別人
  // として数え、転じた議員は参院IDも候補者ID側へ正規化される。
  // 氏名だけの投票は従来どおり氏名そのものをキーとする
  // （旧設定・旧テストとの互換）。
  function pmVoteKey(vote) {
    if (!vote) return null;
    if (typeof vote === "object") {
      var key = personKey(vote);
      return key && key.indexOf("name:") === 0
        ? key.slice("name:".length) : key;
    }
    var s = String(vote);
    if (s.indexOf("candidate:") === 0 || s.indexOf("senate:") === 0) {
      return personKey(s);
    }
    if (s.indexOf("name:") === 0) return s.slice("name:".length);
    return s;
  }

  /**
   * 首班指名選挙の計算。
   * houseTally / senateTally: {groupId: 議席数}
   * votes: {groupId: 投票先}（第1回投票。投票先は氏名・人物キー・ID付き要素）
   * runoffVotes: {groupId: 投票先}（決選投票。省略時は第1回と同じで、
   *   脱落候補へ投票した政党は棄権として扱う）
   * 過半数は衆議院241（定数480）・参議院は集計の母数（senateTally の
   * 合計）の過半数。参院集計からは衆院に立候補している転じた議員の
   * 参院側レコードが除かれているため、無変更時は母数232人・過半数
   * 117票になる（不出馬に切り替えた分だけ母数・過半数が戻る）。
   * 過半数に届かなければ上位2名の決選投票で相対多数により決める。
   * 両院で結果が異なれば憲法の規定により衆議院の議決が優先する。
   * 戻り値: {house: {round1, runoff, winner, decisiveRound, total, majority},
   *          senate: 同様, winner, nominatingParties}
   *   得票のキーは投票先の正規化キー（氏名投票なら氏名、ID投票なら人物キー）。
   * nominatingParties は、衆議院の決定的な投票で勝者を指名した政党（組閣の母体）。
   */
  function pmElection(houseTally, senateTally, votes, runoffVotes) {
    function voteOf(voteMap, g) {
      return pmVoteKey(voteMap && voteMap[g]);
    }
    function count(tally, voteMap, allowed) {
      var totals = {};
      Object.keys(tally || {}).forEach(function (g) {
        var cand = voteOf(voteMap, g);
        if (!cand || !(tally[g] > 0)) return;
        if (allowed && allowed.indexOf(cand) < 0) return; // 脱落候補への投票は棄権
        totals[cand] = (totals[cand] || 0) + tally[g];
      });
      return totals;
    }
    // 候補者ごとの得票を投票政党別に分解する（グラフ表示用）。
    // 戻り値: {candidate: {total, byParty:{groupId:票数}}, abstain:{total,byParty}}
    function breakdown(tally, voteMap, allowed) {
      var out = {};
      Object.keys(tally || {}).forEach(function (g) {
        if (!(tally[g] > 0)) return;
        var cand = voteOf(voteMap, g);
        var key = cand && (!allowed || allowed.indexOf(cand) >= 0) ? cand : "棄権";
        if (!out[key]) out[key] = { total: 0, byParty: {} };
        out[key].total += tally[g];
        out[key].byParty[g] = (out[key].byParty[g] || 0) + tally[g];
      });
      return out;
    }
    function topTwo(totals) {
      return Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; }).slice(0, 2);
    }
    function tallyTotal(tally) {
      return Object.keys(tally || {}).reduce(function (a, g) {
        return a + (tally[g] > 0 ? tally[g] : 0);
      }, 0);
    }
    function runHouse(tally, majority) {
      var total = tallyTotal(tally);
      var round1 = count(tally, votes, null);
      var breakdown1 = breakdown(tally, votes, null);
      var ranked = topTwo(round1);
      if (ranked.length && round1[ranked[0]] >= majority) {
        return { round1: round1, runoff: null, breakdown1: breakdown1,
                 runoffBreakdown: null, winner: ranked[0], decisiveRound: 1,
                 total: total, majority: majority };
      }
      if (ranked.length < 2) {
        return { round1: round1, runoff: null, breakdown1: breakdown1,
                 runoffBreakdown: null, winner: ranked[0] || null, decisiveRound: 1,
                 total: total, majority: majority };
      }
      var runoffMap = {};
      Object.keys(tally || {}).forEach(function (g) {
        runoffMap[g] = (runoffVotes && runoffVotes[g]) || (votes && votes[g]);
      });
      var runoff = count(tally, runoffMap, ranked);
      var winner = (runoff[ranked[0]] || 0) >= (runoff[ranked[1]] || 0) ? ranked[0] : ranked[1];
      return { round1: round1, runoff: runoff, breakdown1: breakdown1,
               runoffBreakdown: breakdown(tally, runoffMap, ranked),
               winner: winner, decisiveRound: 2, finalists: ranked,
               total: total, majority: majority };
    }
    var house = runHouse(houseTally, 241);
    // 参院の過半数は集計母数（転じた議員の参院側を除いた実数）から求める
    var senate = runHouse(senateTally,
      Math.floor(tallyTotal(senateTally) / 2) + 1);
    var winner = house.winner; // 衆議院の優越
    var decisiveVotes = {};
    Object.keys(houseTally || {}).forEach(function (g) {
      decisiveVotes[g] = pmVoteKey(house.decisiveRound === 2
        ? ((runoffVotes && runoffVotes[g]) || (votes && votes[g]))
        : (votes && votes[g]));
    });
    var nominatingParties = Object.keys(houseTally || {}).filter(function (g) {
      return houseTally[g] > 0 && decisiveVotes && decisiveVotes[g] === winner;
    });
    return { house: house, senate: senate, winner: winner, nominatingParties: nominatingParties };
  }

  /**
   * state: {
   *   supportFactors: {groupId: 変化率}  // 1.0 = 基準（史実）
   *   fixedVoteShares: {groupId: 固定票割合%} // 省略時は初期値（仮定）。
   *                                        // shoha は党派別初期値のない
   *                                        // 諸派コードへのフォールバック、
   *                                        // ind は比例の無所属等の
   *                                        // グループ値
   *   shohaFixedVoteShares: {partyCode: 固定票割合%}
   *                                        // 諸派の党派別固定票割合。
   *                                        // 省略時は党派別初期値（仮定）
   *   indFixedVoteShares: {candidateId: 固定票割合%}
   *                                        // 小選挙区の無所属候補の
   *                                        // 候補者別上書き。指定のない
   *                                        // 候補は区分（現70/前60/元55/
   *                                        // 新40）の初期値を使う
   *   ideologyCoords: {groupId: [4軸座標]}   // 省略時は初期値（暫定評価）
   *   voteAllocations: {candidateId: {配分先candidateId: %}}
   *                                        // 不出馬候補の票の手動配分（上書き
   *                                        // のみ）。指定のない不出馬候補は
   *                                        // 残存候補全員へ思想座標の近さで
   *                                        // 自動配分される。空オブジェクトは
   *                                        // 全て棄権の手動配分。手動配分は
   *                                        // 思想座標の変更で上書きされず、
   *                                        // 配分先が不出馬になった分は
   *                                        // 再正規化せず棄権扱いになる
   *   voteTransfers: {candidateId: {to: candidateId, rate: %|null}}
   *                                        // 旧形式（譲る相手を1人選ぶ方式）。
   *                                        // その相手への一本化配分として
   *                                        // 移行して扱う（voteAllocations が
   *                                        // ある候補ではそちらを優先）
   *   withdrawn: {candidateId: true}      // 小選挙区の不出馬（全政党分）
   *   placement: {candidateId: districtId} // 入れ替え・移動後の配置（省略時は史実の選挙区）
   *   partyOverrides: {candidateId: partyCode} // 所属政党の変更
   *   extraCandidates: [{id,name,party,status,districtId,dual,prBlock,prRank}]
   *                                        // 新規擁立（dual=trueで比例重複にも追加）
   *   prDisabled: {candidateId: true}     // 比例名簿の無効化（小選挙区出馬とは別）
   *   prRanks: {"blockId|partyCode": {candidateId: 順位}}
   *                                        // 比例名簿順位の上書き。同順位可。
   *                                        // キーが存在する名簿では、指定のない
   *                                        // 候補者は史実順位（新規擁立は prRank）を使う
   *   prOrder: {"blockId|partyCode": [candidateId,...]}
   *                                        // 名簿内の並び順。同順位・同惜敗率時の
   *                                        // 決定的なタイブレークに使う。
   *                                        // prRanks がない旧形式設定では、並び順の
   *                                        // 位置（1始まり）を順位として扱い、
   *                                        // 従来の挙動をそのまま再現する
   *   cabinetLineup: 解散前の内閣布陣。選挙結果には影響しないため
   *                                        // simulate では使わない（旧設定互換のため
   *                                        // 渡されても無視する）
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
    var prRanks = state.prRanks || {};
    var voteAllocations = state.voteAllocations || {};
    var legacyVoteTransfers = state.voteTransfers || {}; // 旧形式（移行用）
    var profiles = data.profiles || {};

    // 得票に掛かるのは実効支持率係数（固定票＋浮動票×支持率変化率）のみ。
    // 内閣布陣は選挙結果に影響しない。
    // 比例は政党単位（諸派は党派別、無所属はグループ値）、
    // 小選挙区は候補者単位（無所属は候補者別）で固定票割合を決める。
    function factor(party) {
      var g = PARTY_TO_GROUP[party] || "shoha";
      return voteFactor(party, factors[g], state.fixedVoteShares,
        state.shohaFixedVoteShares);
    }
    function factorForCandidate(c) {
      var g = PARTY_TO_GROUP[c.party] || "shoha";
      var cand = c;
      if (c.party === "ind" && indFixedVoteDefault(c.status) === null &&
          profiles[c.id] && profiles[c.id].status) {
        // 候補者データに区分がない場合はプロフィールの区分で補う
        cand = { id: c.id, party: c.party, status: profiles[c.id].status };
      }
      return candidateVoteFactor(cand, factors[g], state.fixedVoteShares,
        state.shohaFixedVoteShares, state.indFixedVoteShares);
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

    // 候補者がその選挙区に出馬した場合の予測得票率（移転前の基礎値）。
    // 撤退候補の予測得票（移転の原資）も同じ式で求める。
    function predictedShare(c, d) {
      var base = partyBase[d.districtId][c.party];
      if (typeof base !== "number") {
        var blk = blockById[d.proportionalBlock];
        base = blk && blk.baseShares[c.party] ? blk.baseShares[c.party] : 1.0;
      }
      return base * correction(c, profiles[c.id]) * factorForCandidate(c);
    }
    // 不出馬候補の予測得票率（出馬していた場合の値）。票の配分の原資と、
    // 候補者調整画面での表示に使う。比例単独の新規擁立は対象外。
    var withdrawnShares = {}; // candidateId -> 予測得票率
    Object.keys(candById).forEach(function (id) {
      if (!withdrawn[id]) return;
      var entry = candById[id];
      if (entry.candidate.smd === false) return;
      var districtId = placement[id] || entry.homeDistrict.districtId;
      var d = districtById[districtId];
      if (!d) return;
      withdrawnShares[id] = predictedShare(effCandidate(entry.candidate), d);
    });

    // 小選挙区の予測得票率と勝者
    var districtResults = [];
    var allocationResults = {}; // 不出馬candidateId -> 配分内訳（合計・棄権分含む）
    var candResult = {}; // id -> {share, districtId, won, sekihairitsu, transferredIn}
    data.constituencies.forEach(function (d) {
      var rows = (districtCands[d.districtId] || []).map(function (c) {
        return { candidate: c, share: predictedShare(c, d), transferredIn: 0 };
      });
      // 票の配分: 不出馬候補の予測得票を、同じ選挙区の残存候補全員へ
      // 思想座標の近さに応じて配分する（自動配分は合計80%まで、
      // 最低20%は棄権・白票）。手動配分
      // （voteAllocations）がある候補はその配分を使い、配分先が
      // 不出馬になった分は再正規化せず棄権扱いになる。自動配分は
      // 残存候補で毎回計算するため、配分先が後から不出馬になれば
      // 残りの候補で再正規化される。複数候補の撤退はそれぞれ独立に
      // 配分し、同じ相手への上乗せは合算する。旧形式の譲渡指定は
      // その相手への一本化配分として移行する。
      var transfers = [];
      var allocationSummaries = [];
      Object.keys(withdrawnShares).forEach(function (fromId) {
        var fromEntry = candById[fromId];
        var fromDistrictId = placement[fromId] ||
          (fromEntry && fromEntry.homeDistrict.districtId);
        if (fromDistrictId !== d.districtId) return;
        var fromCand = effCandidate(fromEntry.candidate);
        var manualShares = null;
        if (Object.prototype.hasOwnProperty.call(voteAllocations, fromId)) {
          manualShares = voteAllocations[fromId];
        } else if (legacyVoteTransfers[fromId]) {
          var legacy = legacyVoteTransfers[fromId];
          var legacyAutoRate = null;
          var legacyEntry = legacy.to && candById[legacy.to];
          if (legacyEntry && typeof legacy.rate !== "number") {
            legacyAutoRate = autoTransferRate({
              fromParty: fromCand.party,
              toParty: effCandidate(legacyEntry.candidate).party,
              fromProfile: profiles[fromId],
              toProfile: profiles[legacy.to],
              coords: state.ideologyCoords
            }).rate;
          }
          manualShares = migrateLegacyVoteTransfer(legacy, legacyAutoRate);
        }
        var resolved = resolveVoteAllocation({
          fromParty: fromCand.party,
          fromProfile: profiles[fromId],
          recipients: rows.map(function (r) {
            return {
              id: r.candidate.id, party: r.candidate.party,
              profile: profiles[r.candidate.id]
            };
          }),
          coords: state.ideologyCoords,
          manualShares: manualShares
        });
        allocationSummaries.push({
          fromId: fromId, fromName: fromCand.name, fromParty: fromCand.party,
          manual: resolved.manual, normalized: resolved.normalized,
          totalWeight: resolved.totalWeight,
          totalShare: resolved.totalShare,
          abstentionShare: resolved.abstentionShare,
          lostShare: resolved.lostShare,
          fromShare: withdrawnShares[fromId],
          allocations: resolved.allocations
        });
        allocationResults[fromId] = allocationSummaries[allocationSummaries.length - 1];
        resolved.allocations.forEach(function (a) {
          if (!(a.share > 0)) return;
          var targetRow = null;
          rows.forEach(function (r) {
            if (r.candidate.id === a.toId) targetRow = r;
          });
          if (!targetRow) return;
          var amount = withdrawnShares[fromId] * a.share / 100;
          targetRow.share += amount;
          targetRow.transferredIn += amount;
          transfers.push({
            fromId: fromId, toId: a.toId,
            fromName: fromCand.name, toName: targetRow.candidate.name,
            fromParty: fromCand.party, toParty: targetRow.candidate.party,
            share: a.share, rate: a.share, // rate は旧記録との互換用
            weight: a.weight, autoRate: a.weight,
            manual: resolved.manual,
            distance: a.distance, allied: a.allied, kind: a.kind,
            fromShare: withdrawnShares[fromId], amount: amount
          });
        });
      });
      rows.sort(function (a, b) { return b.share - a.share; });
      var winnerShare = rows.length ? rows[0].share : 0;
      rows.forEach(function (r, i) {
        candResult[r.candidate.id] = {
          share: r.share,
          districtId: d.districtId,
          won: i === 0,
          sekihairitsu: winnerShare > 0 ? (r.share / winnerShare) * 100 : 0,
          transferredIn: r.transferredIn
        };
      });
      districtResults.push({
        district: d,
        rows: rows,
        winner: rows.length ? rows[0].candidate : null,
        transfers: transfers,
        allocations: allocationSummaries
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
      // 当選可能な名簿候補（小選挙区当選者・惜敗率10%未満の重複候補・
      // 無効化された候補を除く）を先に確定する。その人数が政党ごとの
      // 獲得議席の上限になる。
      var eligibleByParty = {};
      Object.keys(lists).forEach(function (party) {
        var key = b.id + "|" + party;
        var order = prOrder[key];
        var hasRanks = Object.prototype.hasOwnProperty.call(prRanks, key);
        var rankOverrides = hasRanks ? (prRanks[key] || {}) : null;
        // 実効順位: prRanks の指定があればそれ、なければ史実順位。
        // prRanks がなく prOrder だけがある旧形式設定では、並び順の位置を
        // 順位として扱い従来の挙動を再現する（未掲載者はその後ろ）。
        function effRank(e) {
          if (rankOverrides) {
            var r = rankOverrides[e.candidateId];
            if (typeof r === "number" && isFinite(r)) return Math.max(1, Math.floor(r));
            return e.rank;
          }
          if (order) {
            var i = order.indexOf(e.candidateId);
            return i >= 0 ? i + 1 : order.length + e.rank;
          }
          return e.rank;
        }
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
        }).map(function (e) {
          // 元データを書き換えないよう複製し、実効順位と惜敗率を持たせる。
          // 惜敗率は小選挙区得票率÷当選者得票率（得票数比と同値）。
          // 比例単独候補には惜敗率がないため 0 とする。
          var copy = {};
          Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
          copy.effRank = effRank(e);
          copy.sekihairitsu = e.dual && candResult[e.candidateId]
            ? candResult[e.candidateId].sekihairitsu : 0;
          copy._origIndex = lists[party].indexOf(e);
          copy._orderIndex = order ? order.indexOf(e.candidateId) : -1;
          return copy;
        });
        // 当選順: 名簿順位の昇順 → 同順位内は惜敗率の高い順
        // （実際の制度どおり）→ 同惜敗率は名簿内の並び順（prOrder、
        // なければ史実名簿の並び順）。比例単独候補は惜敗率0として扱うため、
        // 同順位の重複候補（惜敗率10%以上）より後になり、比例単独同士では
        // 名簿内の並び順で決まる。
        eligible.sort(function (a, b2) {
          if (a.effRank !== b2.effRank) return a.effRank - b2.effRank;
          if (a.sekihairitsu !== b2.sekihairitsu) return b2.sekihairitsu - a.sekihairitsu;
          var oa = a._orderIndex >= 0 ? a._orderIndex : 1e9 + a._origIndex;
          var ob = b2._orderIndex >= 0 ? b2._orderIndex : 1e9 + b2._origIndex;
          if (oa !== ob) return oa - ob;
          return a._origIndex - b2._origIndex;
        });
        eligibleByParty[party] = eligible;
      });
      // ドント方式（名簿候補者数を上限とする）。上限に達した政党は
      // 以後の配分から除外され、あふれた議席は他党へ再配分される。
      // 全党合計の当選可能候補者数が定数に満たない場合のみ欠員が出る。
      var seats = {};
      Object.keys(partyVotes).forEach(function (p) { seats[p] = 0; });
      for (var s = 0; s < b.seats; s++) {
        var best = null, bestVal = -1;
        Object.keys(partyVotes).forEach(function (p) {
          if (seats[p] >= eligibleByParty[p].length) return; // 名簿上限に達した政党は除外
          var v = partyVotes[p] / (seats[p] + 1);
          if (v > bestVal) { bestVal = v; best = p; }
        });
        if (best === null || bestVal <= 0) break;
        seats[best]++;
      }
      // 名簿から当選者を確定（配分議席数は上限以内なので当選者数と一致する）
      var partyResults = {};
      Object.keys(lists).forEach(function (party) {
        var eligible = eligibleByParty[party];
        var winners = eligible.slice(0, seats[party] || 0);
        winners.forEach(function (e) {
          prWinners[e.candidateId] = { block: b.id, party: party, entry: e };
        });
        partyResults[party] = {
          votesShare: partyVotes[party],
          seats: seats[party] || 0,
          winners: winners,
          eligible: eligible,
          cap: eligible.length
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
      tally: tally,
      withdrawnShares: withdrawnShares,
      allocationResults: allocationResults
    };
  }

  var api = {
    DISPLAY_GROUPS: DISPLAY_GROUPS,
    PARTY_TO_GROUP: PARTY_TO_GROUP,
    HISTORICAL_CABINET: HISTORICAL_CABINET,
    HISTORICAL_MINISTER_COUNT: HISTORICAL_MINISTER_COUNT,
    SENATE_TO_HOUSE_TRANSFERS: SENATE_TO_HOUSE_TRANSFERS,
    personKey: personKey,
    hasPersonId: hasPersonId,
    resolveUniquePersonByName: resolveUniquePersonByName,
    dedupePersonPool: dedupePersonPool,
    transferCandidacyActive: transferCandidacyActive,
    excludedSenateIds: excludedSenateIds,
    filterSenateMembers: filterSenateMembers,
    ministerKey: ministerKey,
    uniqueMinisters: uniqueMinisters,
    splitCabinetPost: splitCabinetPost,
    expandCabinetPosts: expandCabinetPosts,
    cabinetPostRank: cabinetPostRank,
    sortCabinetPosts: sortCabinetPosts,
    FORMATION_DEFAULT_POSTS: FORMATION_DEFAULT_POSTS,
    formationDefaultCabinet: formationDefaultCabinet,
    FORMATION_POST_SPECIALTY: FORMATION_POST_SPECIALTY,
    suggestFormationCabinet: suggestFormationCabinet,
    clearFormationCabinet: clearFormationCabinet,
    normalizeFormationCabinet: normalizeFormationCabinet,
    correction: correction,
    TRAIT_TAGS: TRAIT_TAGS,
    TRAIT_TAG_LABEL: TRAIT_TAG_LABEL,
    traitTags: traitTags,
    traitTagLabels: traitTagLabels,
    hasCabinetExperience: hasCabinetExperience,
    cabinetSummary: cabinetSummary,
    pmVoteKey: pmVoteKey,
    pmElection: pmElection,
    PM_COALITION_DEFAULTS: PM_COALITION_DEFAULTS,
    FIXED_VOTE_DEFAULTS: FIXED_VOTE_DEFAULTS,
    SHOHA_PARTIES: SHOHA_PARTIES,
    SHOHA_FIXED_VOTE_DEFAULTS: SHOHA_FIXED_VOTE_DEFAULTS,
    IND_FIXED_VOTE_DEFAULTS_BY_STATUS: IND_FIXED_VOTE_DEFAULTS_BY_STATUS,
    fixedVoteShare: fixedVoteShare,
    partyFixedVoteShare: partyFixedVoteShare,
    indFixedVoteDefault: indFixedVoteDefault,
    candidateFixedVoteShare: candidateFixedVoteShare,
    voteFactor: voteFactor,
    candidateVoteFactor: candidateVoteFactor,
    IDEOLOGY_AXES: IDEOLOGY_AXES,
    IDEOLOGY_COORDS_DEFAULT: IDEOLOGY_COORDS_DEFAULT,
    TRANSFER_ALLIED_PAIRS: TRANSFER_ALLIED_PAIRS,
    ideologyCoords: ideologyCoords,
    normalizeIdeologyCoords: normalizeIdeologyCoords,
    migrateIdeologyCoords: migrateIdeologyCoords,
    isAlliedTransfer: isAlliedTransfer,
    autoTransferRate: autoTransferRate,
    AUTO_VOTE_ALLOCATION_CAP: AUTO_VOTE_ALLOCATION_CAP,
    autoVoteAllocation: autoVoteAllocation,
    resolveVoteAllocation: resolveVoteAllocation,
    migrateLegacyVoteTransfer: migrateLegacyVoteTransfer,
    sanitizeVoteAllocations: sanitizeVoteAllocations,
    simulate: simulate
  };
  global.SimEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
