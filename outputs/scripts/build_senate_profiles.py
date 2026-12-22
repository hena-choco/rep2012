#!/usr/bin/env python3
"""抽出JSON（~/workspace/2012-election-game/work/senate2012-extracted/）を統合し data/senateProfiles2012.json を生成する。

出典: 朝日新聞2010参院選・2007参院選 候補者詳細ページ。
2010年比例区のうち詳細ページ本文が取得できなかった11人は、
朝日2010政党別候補者一覧＋代替出典（Wikipedia等）で補完した
extracted-2016-proportional-supplement.json を使う。
使い方: python3 scripts/build_senate_profiles.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORK = ROOT.parent / "2012-election-game" / "work" / "senate2012-extracted"
OUT = ROOT / "data" / "senateProfiles2012.json"

FILES = [
    ("extracted-2016-district.json", 2010, "朝日新聞2010参院選 候補者詳細"),
    ("extracted-2016-proportional.json", 2010, "朝日新聞2010参院選 候補者詳細"),
    ("extracted-2016-proportional-supplement.json", 2010,
     "朝日新聞2010参院選 政党別候補者一覧＋代替出典"),
    ("extracted-2013-district.json", 2007, "朝日新聞2007参院選 候補者詳細"),
    ("extracted-2013-proportional.json", 2007, "朝日新聞2007参院選 候補者詳細"),
]

# 地方経験タグ（衆院候補者プロフィールと同様に略歴からキーワード抽出）
LOCAL_KEYWORDS = [
    "市議", "町議", "村議", "区議", "県議", "府議", "都議", "道議",
    "市長", "町長", "村長", "区長", "知事", "副知事",
]


def local_tags(career):
    if not career:
        return []
    return [k for k in LOCAL_KEYWORDS if k in career]


def normalize_policy(policy):
    if not policy:
        return None
    out = []
    for item in policy:
        if isinstance(item, dict):
            out.append(item.get("answer"))
        else:
            out.append(item)
    return out


def main():
    members = json.loads((ROOT / "data" / "senateMembers2012.json").read_text())
    by_id = {m["id"]: m for m in members}
    profiles = {}
    for fname, election_year, default_source in FILES:
        data = json.loads((WORK / fname).read_text())
        for p in data.get("profiles", []):
            sid = p["senateId"]
            assert sid in by_id, f"unknown senateId {sid} in {fname}"
            assert sid not in profiles, f"duplicate {sid} in {fname}"
            career_full = p.get("careerFull") or ""
            parts = [s.strip() for s in career_full.split("▽")]
            career = parts[0] if parts else ""
            education = parts[1] if len(parts) > 1 and parts[1] else None
            birthplace = parts[2] if len(parts) > 2 and parts[2] else None
            wins = p.get("senateWins")
            profiles[sid] = {
                "senateId": sid,
                "name": by_id[sid]["name"],
                "reading": (p.get("reading") or "").replace(" ", "") or None,
                "ageAtElection": p.get("age"),
                "electionYear": election_year,
                "partyShortAtElection": p.get("partyShort"),
                "recommendation": p.get("recommendation"),
                "constituencyText": p.get("constituencyText"),
                "statusAtElection": p.get("status"),
                # 参院当選回数（当該選挙の当選を含む表示値。
                # 落選後に繰上当選した新顔は表示がなく null の場合がある）
                "senateWins": wins,
                "career": career or None,
                "education": education,
                "birthplace": birthplace,
                "localExperience": local_tags(career),
                "policy": normalize_policy(p.get("policy")),
                "source": p.get("source") or default_source,
                "sourceUrl": p.get("sourceUrl"),
                "note": p.get("note"),
            }
    missing = [m["id"] + " " + m["name"] for m in members if m["id"] not in profiles]
    ordered = {m["id"]: profiles[m["id"]] for m in members if m["id"] in profiles}
    OUT.write_text(json.dumps(ordered, ensure_ascii=False, indent=1) + "\n")
    n = len(ordered)
    print(f"wrote {OUT} ({n} profiles)")
    print("missing:", missing or "none")
    for key in ("career", "education", "senateWins", "reading", "recommendation", "policy"):
        print(key, sum(1 for p in ordered.values() if p.get(key) not in (None, "", [])))


if __name__ == "__main__":
    main()
