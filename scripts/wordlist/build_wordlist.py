#!/usr/bin/env python3
"""Build the ranked word list used by the Android and iOS keyboards and the web spell checker.

    python3 scripts/wordlist/build_wordlist.py           # download sources, rewrite all copies
    python3 scripts/wordlist/build_wordlist.py --check   # report only

Needs Node.js. Downloads go to scripts/wordlist/.cache (not committed). Words already in the
list are kept, so running it again gives the same list. Sources and licences: CREDITS.md.

Output: one word per line, sorted by code point, with a usage score after a tab when it is
known: "ಮನೆ<TAB>62". The score is logarithmic (0-99). The apps look words up by binary
search, so the order matters. The web copy (spell/kn.txt) adds n (noun-like) and v (verb) for
Alar headwords, "ಮನೆ<TAB>62n", which the suffix rules need, and
"wrong<TAB>xright" for the words in misspelt.txt, which it marks.

Which new words are accepted:
* Alar: single-word headwords in modern spelling (no ಱ or ೞ; a final virama only if in use)
* Wikipedia: Alar headwords and words the suffix rules trace to one, or words used 10+ times
* Unilex: words the suffix rules can trace, or that Wikipedia also uses
* Wikidata, OpenStreetMap: names of three or more letters
"""
from __future__ import annotations

import bz2
import json
import math
import re
import subprocess
import sys
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from clean_wordlist import clean, words_in

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = HERE / ".cache"
OUTPUTS = [
    ROOT / "KannadaNudiAndroid/app/src/main/assets/kannada_wordList.txt",
    ROOT / "KannadaNudi-iOS/KannadaKeyboard/Resources/kannada_wordList.txt",
]
WEB = ROOT / "KannadaNudiWeb/wwwroot/spell/kn.txt"
ALAR = ROOT / "KannadaNudiWeb/wwwroot/dictionary/alar/kn"
CORPUS = "https://pub-726b01260c98468a9387cc0dfcb7386b.r2.dev/"
HARFBUZZ = "https://www.freedesktop.org/software/harfbuzz/testing/texts/wikipedia/bz2/"
URLS = {
    "wikipedia.zip": CORPUS + "wikipedia-kannada-corpus.txt.zip",
    "wikidata.zip": CORPUS + "wikidata-kannada-corpus.txt.zip",
    "osm.zip": CORPUS + "osm-kannada-corpus.txt.zip",
    "kn.txt.bz2": HARFBUZZ + "kn.txt.bz2",   # Wikipedia words, most used first …
    "kn.frq.bz2": HARFBUZZ + "kn.frq.bz2",   # … and how often each is used
    "unilex.txt": "https://raw.githubusercontent.com/unicode-org/unilex/main/data/frequency/kn.txt",
}


def fetch(name: str) -> None:
    path = CACHE / name
    if not path.exists():
        req = urllib.request.Request(URLS[name], headers={"User-Agent": "wordlist-builder"})
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read()
        path.write_bytes(data)


def zipped(name: str) -> set[str]:
    with zipfile.ZipFile(CACHE / name) as z:
        return clean(z.read(z.namelist()[0]).decode("utf-8").splitlines())[0]


def explained(words: set[str]) -> set[str]:
    out = subprocess.run(["node", str(HERE / "explain.js")], input="\n".join(sorted(words)).encode("utf-8"),
                         stdout=subprocess.PIPE, check=True).stdout
    return set(out.decode("utf-8").split("\n")) - {""}


def letters(w: str) -> int:
    return len(re.findall("[\u0c85-\u0cb9\u0cde]", w))


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor() as pool:
        list(pool.map(fetch, URLS))

    old = [re.sub(r"\t\d+$", "", x) for x in OUTPUTS[0].read_text(encoding="utf-8").splitlines()]
    base, stats = clean(old)

    # How often words are used: Wikipedia counts, plus Unilex scaled to the same corpus size.
    # Words seen once are mostly typing errors, so they get no count.
    used: dict[str, float] = {}
    counts = [int(x.split()[0]) for x in bz2.open(CACHE / "kn.frq.bz2", "rt")]
    total = sum(counts)
    with bz2.open(CACHE / "kn.txt.bz2", "rt", encoding="utf-8") as f:
        for word, n in zip(f, counts):
            if n < 2:
                break  # sorted by count
            for w in words_in(word):
                used[w] = used.get(w, 0) + n
    wiki_used = dict(used)
    unilex = set()
    for line in (CACHE / "unilex.txt").read_text(encoding="utf-8").splitlines():
        m = re.match(r"([^#\t]+)\t(\d+)$", line)
        for w in words_in(m[1]) if m else []:
            unilex.add(w)
            used[w] = used.get(w, 0) + int(m[2]) / 1e9 * total / 4

    kinds: dict[str, str] = {}  # Alar headword -> "n", "v" or "nv"
    for f in ALAR.glob("*.json"):
        for head, _, defs in json.loads(f.read_text(encoding="utf-8")):
            for w in words_in(head) if " " not in head else []:
                types = {t for t, _ in defs}
                kind = ("n" if types & {"n.", "adj.", "adv.", "pron."} else "") + ("v" if "v." in types else "")
                kinds[w] = "".join(sorted(set(kinds.get(w, "") + kind)))
    heads = set(kinds)
    alar = {w for w in heads if not re.search("[ಱೞ]", w) and (w[-1] != "\u0ccd" or used.get(w, 0) >= 5)}
    wikipedia = zipped("wikipedia.zip") | set(wiki_used)
    known = explained((wikipedia | unilex) - base - heads)
    names = {k: {w for w in zipped(k + ".zip") if letters(w) >= 3} for k in ("wikidata", "osm")}
    added = {
        "Alar": alar,
        "Wikipedia": {w for w in wikipedia if w in alar or w in known or (wiki_used.get(w, 0) >= 10 and letters(w) >= 2)},
        "Unilex": {w for w in unilex if w in known or w in wiki_used},
        "Wikidata": names["wikidata"],
        "OpenStreetMap": names["osm"],
    }

    fixes = dict(line.split("\t") for line in (HERE / "misspelt.txt").read_text(encoding="utf-8").splitlines()
                 if line and not line.startswith("#"))
    wrong = set(fixes)
    if wrong & heads:
        sys.exit(f"misspelt.txt lists dictionary headwords: {sorted(wrong & heads)}")

    words = set(base) - wrong
    print(f"current list: {len(old)} lines -> {len(base)} words")
    for k, n in stats.most_common():
        print(f"  {n:7} {k}")
    for name, new in added.items():
        new = new - wrong
        print(f"{name}: +{len(new - words)}")
        words |= new
    score = {w: min(99, round(5.5 * math.log2(1 + used[w]))) if w in used else 0 for w in words}
    print(f"left out as misspelt: {len(wrong)}")
    print(f"total: {len(words)} words, {sum(s > 0 for s in score.values())} with a usage score")
    if "--check" not in sys.argv:
        text = "".join(f"{w}\t{score[w]}\n" if score[w] else w + "\n" for w in sorted(words))
        for path in OUTPUTS:
            path.write_bytes(text.encode("utf-8"))
            print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1e6:.1f} MB)")
        WEB.parent.mkdir(exist_ok=True)
        lines = ((w, "x" + fixes[w] if w in wrong else f"{score[w] or ''}{kinds.get(w, '')}") for w in sorted(words | wrong))
        WEB.write_bytes("".join(f"{w}\t{x}\n" if x else w + "\n" for w, x in lines).encode("utf-8"))
        print(f"wrote {WEB.relative_to(ROOT)} ({WEB.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
