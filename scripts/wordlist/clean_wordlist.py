"""Cleaning rules for Kannada word lists, used by build_wordlist.py.

clean() is safe to repeat: a clean word comes out unchanged. What it does to each line:

* splits lines holding several words (tabs, spaces, stray punctuation or control characters);
  drops tokens that contain Latin letters or digits
* repairs ವಿಾ, an old-font conversion error for ಮೀ (ಸವಿಾಪ -> ಸಮೀಪ), the digit ೦
  typed for the anusvara ಂ (ಬೆ೦ಗಳೂರು), and repeated vowel signs
* removes invisible joiners that have no effect, and writes an explicit virama one way (ZWNJ)
* drops what cannot be a word: bare numbers, single consonants, words that start with a
  vowel sign, anusvara or virama, and impossible sign sequences
"""
from __future__ import annotations

import re
import unicodedata
from collections import Counter

ZWNJ, ZWJ, VIRAMA = "\u200c", "\u200d", "\u0ccd"
LETTER = "\u0c85-\u0cb9\u0cde"          # independent vowels and consonants
CONS = "\u0c95-\u0cb9\u0cde"
SIGN = "\u0cbe-\u0ccc\u0cd5\u0cd6"       # dependent vowel signs
NOT_KANNADA = re.compile(f"[^\u0c80-\u0cff{ZWNJ}{ZWJ}]+")
BAD = re.compile(
    f"^[^{LETTER}]"                      # starts with a sign, anusvara, virama or digit
    f"|[{SIGN}{VIRAMA}][{SIGN}{VIRAMA}]"  # two signs in a row, or a sign on a virama
    f"|[\u0c85-\u0c94\u0c82\u0c83][{SIGN}{VIRAMA}]"  # a sign on an independent vowel or anusvara
    f"|^[{CONS}]$"                       # a bare consonant
    "|[\u0ce6-\u0cef]"                   # digits
)


def joiners(w: str) -> str:
    """Keep a joiner only where it changes the shape."""
    # virama + ZWJ was typed to stop a conjunct; ZWNJ is the standard way to write that
    w = re.sub(f"{VIRAMA}[{ZWNJ}{ZWJ}]+(?=[{CONS}])", VIRAMA + "\ue000", w)
    # ರ + ZWJ + virama (ರ‍್ಯಾಲಿ) keeps a full ರ
    w = re.sub(f"ರ{ZWJ}{VIRAMA}(?=[{CONS}])", "ರ\ue001" + VIRAMA, w)
    w = w.replace(ZWNJ, "").replace(ZWJ, "")
    return w.replace("\ue000", ZWNJ).replace("\ue001", ZWJ)


def words_in(line: str, stats: Counter | None = None) -> list[str]:
    """The clean words in one line of a word list (usually one, sometimes none)."""
    stats = Counter() if stats is None else stats
    raw = unicodedata.normalize("NFC", line.strip())
    if not raw:
        return []
    parts = [raw]
    if NOT_KANNADA.search(raw):
        if re.search("[A-Za-z0-9]", raw):
            stats["dropped: Latin letters or digits"] += 1
            return []
        parts = [p for p in NOT_KANNADA.split(raw) if p]
        stats["split or trimmed: punctuation, tabs, spaces"] += 1
    out = []
    for part in parts:
        w = part.replace("ವಿಾ", "ಮೀ")
        if w != part:
            stats["repaired: ವಿಾ -> ಮೀ"] += 1
        zero = re.sub(f"(?<=[{LETTER}{SIGN}])\u0ce6(?=[{CONS}])", "\u0c82", w)
        if zero != w:
            stats["repaired: digit ೦ -> anusvara ಂ"] += 1
            w = zero
        fixed = re.sub(f"([{SIGN}{VIRAMA}])\\1+", r"\1", w)
        if fixed != w:
            stats["repaired: repeated sign"] += 1
        w = joiners(fixed)
        if w != fixed:
            stats["normalised: joiners"] += 1
        if not w or BAD.search(w):
            stats["dropped: not a word"] += 1
        else:
            out.append(w)
    return out


def clean(lines) -> tuple[set[str], Counter]:
    out: set[str] = set()
    stats: Counter = Counter()
    for line in lines:
        for w in words_in(line, stats):
            if w in out:
                stats["dropped: duplicate"] += 1
            out.add(w)
    return out, stats
