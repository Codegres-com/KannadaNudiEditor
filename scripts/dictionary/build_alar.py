#!/usr/bin/env python3
"""Convert the Alar Kannada–English corpus (alar.yml) into small JSON files for /dictionary/.

    git clone --depth 1 https://github.com/alar-dict/data.git /tmp/alar
    python3 scripts/dictionary/build_alar.py /tmp/alar/alar.yml

Alar (https://alar.ink, https://github.com/alar-dict/data) is V. Krishna's Kannada–English
dictionary, licensed under the Open Database License (ODbL). The files written here are a
derived database and are offered under the same licence (see dictionary/alar/LICENSE.txt).

Writes KannadaNudiWeb/wwwroot/dictionary/alar/:

* kn/<n>.json  – Kannada entries sorted by headword, ~3000 per file:
                 [[kannada, phone, [[type, definition], …]], …]
* en/<ab>.json  – reverse index (by first two letters): English word -> best Kannada entries whose definition uses it:
                 {"word": [[kannada, definition], …], …}
* index.json   – {"kn": [first headword of each kn file, …], "count": n, "source": {...}}
"""
from __future__ import annotations

import json
import re
import shutil
import sys
import math
from collections import Counter, defaultdict
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "KannadaNudiWeb" / "wwwroot" / "dictionary" / "alar"
CHUNK = 3000
PER_WORD = 12       # Kannada entries kept per English word in the reverse index
SNIPPET = 100

KN = re.compile("[\u0C80-\u0CFF]")
ZW = re.compile("[\u200b-\u200d]")
STOP = set("""a an the of to in on at by for with from as or and but nor not no is are was were be been being am
it its this that these those which who whom whose what when where how why than then so such very much more most
any some all each every other another one ones same also etc e g i ie eg used use using usu esp fig lit cf
person thing something someone sb sth into out up down over under about after before between through
having has have had do does did done can could may might shall should will would must""".split())

TYPES = {"noun": "n.", "verb": "v.", "adjective": "adj.", "adverb": "adv.", "interjection": "interj.",
         "pronoun": "pron.", "conjunction": "conj.", "preposition": "prep.", "independent clause": "clause"}


def norm_kn(s: str) -> str:
    return re.sub(r"\s+", " ", ZW.sub("", s)).strip()


def english_part(defn: str) -> str:
    """Drop Kannada phrases, their romanisation and labels like (fig.) before indexing."""
    s = re.sub(r"\([a-z]+\.\)", " ", defn)
    words = []
    for w in s.split():
        if KN.search(w) or re.search(r"[^\x00-\x7f]", w):
            continue
        words.append(w)
    return " ".join(words)


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z][a-z'-]*[a-z]|[a-z]", text.lower()) if len(t) > 2 and t not in STOP]


def score(word: str, defn: str) -> int:
    """How well 'defn' works as a translation of 'word': short definitions that *are* the word win."""
    d = re.sub(r"[.;,:]+$", "", english_part(defn).lower()).strip()
    d = re.sub(r"^(to|a|an|the)\s+", "", d)
    first = re.split(r"\s*[;,]\s*", d)
    if d == word:
        return 100
    if word in first or any(re.sub(r"^(to|a|an|the)\s+", "", f) == word for f in first):
        return 92
    toks = d.split()
    if toks and toks[0] == word:
        return 60 - min(20, len(toks))
    if word in toks[:4]:
        return 35 - min(15, len(toks))
    return max(1, 15 - len(toks) // 4)


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print("Reading", sys.argv[1], "…")
    with open(sys.argv[1], encoding="utf-8") as f:
        data = yaml.load(f, Loader=yaml.CSafeLoader)

    entries = []
    for e in data:
        kn = norm_kn(str(e.get("entry") or ""))
        defs = [[TYPES.get(d.get("type") or "", d.get("type") or ""), re.sub(r"\s+", " ", str(d.get("entry") or "")).strip()]
                for d in e.get("defs") or []]
        defs = [d for d in defs if d[1]]
        if kn and defs:
            entries.append([kn, str(e.get("phone") or "").strip(), defs])
    # Same Kannada word under several ids -> one entry (Alar shows them as separate cards; we merge).
    merged: dict[str, list] = {}
    for kn, phone, defs in entries:
        if kn in merged:
            merged[kn][2].extend(defs)
        else:
            merged[kn] = [kn, phone, defs]
    rows = sorted(merged.values(), key=lambda r: r[0])

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "kn").mkdir(parents=True)
    (OUT / "en").mkdir(parents=True)

    starts = []
    for n in range(0, len(rows), CHUNK):
        part = rows[n:n + CHUNK]
        starts.append(part[0][0])
        (OUT / "kn" / f"{n // CHUNK}.json").write_text(json.dumps(part, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # How often each Kannada word is mentioned in other entries' definitions and examples:
    # a good sign of a common, everyday word (ಮನೆ 48×, the literary ಮಾಡ 6×).
    mentions: Counter = Counter()
    for _, _, defs in rows:
        for _, d in defs:
            mentions.update(re.findall("[\u0C80-\u0CFF]+", d))

    # Reverse index English word -> Kannada entries.
    best: dict[str, list] = defaultdict(list)
    for kn, phone, defs in rows:
        seen = set()
        for _, d in defs:
            for t in tokens(english_part(d)):
                if t in seen:
                    continue
                seen.add(t)
                # Prefer common words (often mentioned, many senses); old-Kannada spellings (ೞ, ಱ) rarely wanted.
                rank = (score(t, d) + min(40, 10 * math.log2(1 + mentions[kn])) + min(12, 2 * len(defs))
                        - (15 if re.search("[ೞಱ]", kn) else 0))
                best[t].append((rank, -len(defs), len(d), kn, phone, d))
    shards: dict[str, dict] = defaultdict(dict)
    for word, items in best.items():
        items.sort(key=lambda x: (-x[0], x[1], x[2], x[3]))
        keep = []
        used = set()
        for s, _, _, kn, phone, d in items:
            if kn in used:
                continue
            used.add(kn)
            keep.append([kn, d if len(d) <= SNIPPET else d[:SNIPPET].rsplit(" ", 1)[0] + " …"])
            # Words that only occur deep inside long definitions are weak translations: keep fewer.
            if len(keep) >= PER_WORD or (s < 40 and len(keep) >= 6):
                break
        shards[word[:2]][word] = keep
    for letter, words in shards.items():
        (OUT / "en" / f"{letter}.json").write_text(json.dumps(words, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    index = {
        "kn": starts,
        "count": len(rows),
        "definitions": sum(len(r[2]) for r in rows),
        "source": {"name": "Alar", "author": "V. Krishna", "url": "https://alar.ink",
                   "data": "https://github.com/alar-dict/data", "license": "ODbL-1.0"},
    }
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "LICENSE.txt").write_text(
        "The files in this folder are derived from the Alar Kannada-English dictionary corpus\n"
        "by V. Krishna (https://alar.ink, https://github.com/alar-dict/data).\n\n"
        "Alar data (c) V. Krishna, licensed under the Open Database License (ODbL) v1.0:\n"
        "https://opendatacommons.org/licenses/odbl/1-0/\n\n"
        "This derived database (re-formatted and indexed for nudiweb.com/dictionary/) is made\n"
        "available under the same Open Database License (ODbL) v1.0.\n"
        "Conversion script: scripts/dictionary/build_alar.py in the Kannada Nudi Editor repository.\n",
        encoding="utf-8")
    size = sum(p.stat().st_size for p in OUT.rglob("*.json"))
    print(f"Wrote {len(rows)} Kannada entries in {len(starts)} files, {len(best)} English words in "
          f"{len(shards)} files, {size // (1024 * 1024)} MB total")


if __name__ == "__main__":
    main()
