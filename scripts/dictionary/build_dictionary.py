#!/usr/bin/env python3
"""Turn the English–Kannada Dictionary of Zoology (.docx) into the JSON used by /dictionary/.

    python3 scripts/dictionary/build_dictionary.py path/to/Dict-Kan_Revision_Unicode.docx

Each paragraph of the source looks like

    Abdomen (ಅಬ್ಡೊಮೆನ್)  Posterior region of the animals; …   ಹೊಟ್ಟೆ, ಉದರ, ಕಿಬ್ಬೊಟ್ಟೆ

that is: English headword, Kannada pronunciation in brackets, English definition, Kannada
meanings separated by commas. Paragraphs with only Kannada continue the previous entry.

Writes KannadaNudiWeb/wwwroot/dictionary/zoology.json:

    {"source": {...}, "entries": [[headword, [[pron, english, [kannada…], [examples…], [see…]?], …]], …]}

One row per headword; repeated headwords in the source become extra senses of one row.
"""
from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "KannadaNudiWeb" / "wwwroot" / "dictionary" / "zoology.json"

KN = "\u0C80-\u0CFF"
SUP = str.maketrans("0123456789+-−", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻")
SUB = str.maketrans("0123456789+-", "₀₁₂₃₄₅₆₇₈₉₊₋")

LETTER = re.compile(r"^\s*[A-Z]\s*(/\s*\d+)?\s*$")
LEGACY = re.compile(r"[À-ÿ¹²³]")  # pronunciation left in old Nudi ASCII encoding


def split_entry(line: str):
    """'Head (pron) rest' -> (head, pron, rest), or None.

    The headword may hold English brackets of its own ("Heart rate (HR)"), the pronunciation
    may hold nested ones, and a few lines have "((", "()" or a missing "(".
    """
    if not re.match(r"[A-Za-zÅÄÖÉÜ0-9]", line):
        return None
    m = re.search(rf"\(\s*\)|[{KN}]", line)
    if not m:
        return None
    if m.group(0).startswith("("):  # empty "()"
        return line[: m.start()], "", line[m.end():]
    head = line[: m.start()]
    # Pronunciation runs to the first ")" that is not followed by more Kannada.
    i = m.start()
    while True:
        j = line.find(")", i)
        if j < 0:
            return None
        after = line[j + 1:].lstrip(" )")
        if not after or not re.match(f"[{KN}]", after):
            return head.rstrip(" (").rstrip(), line[m.start(): j], line[j + 1:]
        i = j + 1


def paragraphs(docx: Path) -> list[str]:
    xml = zipfile.ZipFile(docx).read("word/document.xml").decode("utf-8")
    out = []
    for p in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S):
        parts = []
        for run in re.findall(r"<w:r[ >].*?</w:r>", p, re.S):
            text = "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", run))
            if "<w:tab/>" in run:
                text = "\t" + text
            if 'w:vertAlign w:val="superscript"' in run:
                text = text.translate(SUP)
            elif 'w:vertAlign w:val="subscript"' in run:
                text = text.translate(SUB)
            parts.append(text)
        t = "".join(parts)
        for a, b in (("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'")):
            t = t.replace(a, b)
        out.append(t.replace("\u00a0", " "))
    return out


def clean(s: str) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    return s.strip(" ,;–-").strip()


def split_meanings(s: str) -> list[str]:
    """Split on commas/semicolons that are not inside brackets."""
    items, depth, cur = [], 0, ""
    for i, ch in enumerate(s):
        if ch == "," and 0 < i < len(s) - 1 and s[i - 1].isdigit() and s[i + 1].isdigit():
            cur += ch  # "2,4,5-T"
            continue
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth = max(0, depth - 1)
        if ch in ",;،" and depth == 0:
            items.append(cur)
            cur = ""
        else:
            cur += ch
    items.append(cur)
    return [c for c in (clean(i) for i in items) if c]


def parse_rest(rest: str) -> tuple[str, list[str], list[str]]:
    m = re.search(f"[{KN}]", rest)
    if not m:
        return clean(rest), [], []
    english = clean(rest[: m.start()])
    kannada = rest[m.start():]
    meanings, examples = [], []
    # "ಉದಾ: …" (for example) starts a usage example that runs to the end.
    ex = re.search(r"ಉದಾ\s*[:.]", kannada)
    if ex:
        examples.append(clean(kannada[ex.end():]))
        kannada = kannada[: ex.start()]
    meanings = split_meanings(kannada)
    return english, meanings, [e for e in examples if e]


def finish(sense: list) -> list:
    """Move "X ನೋಡಿ" (see X) cross references out of the meanings into their own list."""
    pron, english, meanings, examples = sense
    see = [clean(re.sub(r"\s*ನೋಡಿ\s*$", "", m)) for m in meanings if re.search(r"ನೋಡಿ\s*$", m)]
    meanings = [m for m in meanings if not re.search(r"ನೋಡಿ\s*$", m)]
    if pron.count("(") > pron.count(")"):
        pron += ")"
    row = [pron, english, meanings, examples]
    if see:
        row.append(see)
    return row


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    paras = paragraphs(Path(sys.argv[1]))

    # Entries start after the first single-letter heading ("A").
    start = next(i for i, p in enumerate(paras) if p.strip() == "A")
    rows: dict[str, list] = {}
    order: list[str] = []
    last = None
    skipped = []
    for raw in paras[start:]:
        line = raw.strip()
        if not line or LETTER.match(line):
            continue
        # Legacy-encoded pronunciation: drop it, keep the rest of the entry.
        line = re.sub(r"\(([^()]*)\)", lambda g: "()" if LEGACY.search(g.group(1)) else g.group(0), line, count=1)
        parts = None if re.match(r"[a-z]", line) and last is not None else split_entry(line)
        if parts and re.search("[A-Za-z]", parts[0]):
            head = clean(parts[0])
            pron = clean(parts[1].replace("(", " ").replace(")", " ")) if "(" not in parts[1] else clean(parts[1])
            english, meanings, examples = parse_rest(parts[2])
            sense = [pron, english, meanings, examples]
            key = head.lower()
            if key not in rows:
                rows[key] = [head, []]
                order.append(key)
            rows[key][1].append(sense)
            last = sense
            continue
        if last is not None and re.search(f"[{KN}]", line):
            # Paragraph without a headword: the previous entry ran over a line break.
            eng, more, ex = parse_rest(line)
            if eng:
                last[1] = clean(last[1] + " " + eng)
            last[2].extend(more)
            last[3].extend(ex)
            continue
        if last is not None and not re.search(f"[{KN}]", line):
            # English-only paragraph: the definition ran over a line break.
            last[1] = clean(last[1] + " " + line)
            continue
        skipped.append(line)

    for key in order:
        rows[key][1] = [finish(x) for x in rows[key][1]]
    entries = sorted((rows[k] for k in order), key=lambda r: (r[0].lower(), r[0]))
    data = {
        "source": {
            "title": "Dictionary of Zoology (English–English, Kannada)",
            "title_kn": "ಪ್ರಾಣಿವಿಜ್ಞಾನದ ನಿಘಂಟು (ಇಂಗ್ಲಿಷ್-ಇಂಗ್ಲಿಷ್, ಕನ್ನಡ)",
            "author": "Dr. S. N. Hegade",
            "author_kn": "ಡಾ. ಎಸ್. ಎನ್. ಹೆಗಡೆ",
        },
        "entries": entries,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    senses = sum(len(r[1]) for r in entries)
    print(f"Wrote {OUT.relative_to(ROOT)}: {len(entries)} headwords, {senses} senses, "
          f"{OUT.stat().st_size // 1024} KB")
    if skipped:
        print(f"{len(skipped)} paragraph(s) not understood:", file=sys.stderr)
        for s in skipped:
            print("   ", s[:160], file=sys.stderr)


if __name__ == "__main__":
    main()
