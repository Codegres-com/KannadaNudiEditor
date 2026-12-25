"""SEO landing pages for the English ⇄ Kannada dictionary.

    /english-to-kannada-dictionary/   "English to Kannada dictionary", "meaning in Kannada"
    /kannada-to-english-dictionary/   "Kannada to English dictionary", romanised search
    /kannada-thesaurus/               "Kannada synonyms", "ಸಮಾನಾರ್ಥಕ ಪದಗಳು"
    /kannada-biology-dictionary/      "biology terms in Kannada", Dr. S. N. Hegade's dictionary

Every page carries the working search box (js/dictionary.js) and example tables taken from
the dictionary data at build time. Each example is checked against the data; the build fails
if a word is missing or its meaning does not match, so the pages never show a wrong pair.
"""
from __future__ import annotations

import bisect
import json
import re
import sys
from functools import lru_cache
from pathlib import Path

from common import esc, related
from pages_dictionary import (ALAR, ALAR_COUNT, ALAR_ROUND, COUNT, CREDITS, ENTRIES, SEARCH_FORM, SOURCE,
                              az_nav, dictionary, is_term, q_link)

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "dictionary"))
from build_alar import norm_phone  # noqa: E402

ALAR_DIR = Path(__file__).resolve().parents[2] / "KannadaNudiWeb" / "wwwroot" / "dictionary" / "alar"
SCIENCE = {e[0].lower(): e for e in ENTRIES}
SCRIPTS = ["/js/nudiTypeBox.js", "/js/kannadaMorph.js", "/js/dictionary.js"]


# ---------------------------------------------------------------------------------- data access
@lru_cache(maxsize=None)
def _kn_shard(i: int) -> list:
    return json.loads((ALAR_DIR / "kn" / f"{i}.json").read_text(encoding="utf-8"))


def alar_row(kn: str):
    i = bisect.bisect_right(ALAR["kn"], kn) - 1
    for row in _kn_shard(max(i, 0)):
        if row[0] == kn:
            return row
    return None


@lru_cache(maxsize=None)
def _ph_shard(prefix: str) -> dict:
    p = ALAR_DIR / "ph" / f"{prefix}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def by_sound(roman: str) -> list[str]:
    key = norm_phone(roman)
    return _ph_shard(key[:2]).get(key, [])


def english_text(defn: str) -> str:
    return " ".join(w for w in re.sub(r"\([^)]*\)", " ", defn).split() if not re.search(r"[^\x00-\x7f]", w))


def meaning_of(row, english: str | None = None) -> str:
    """The Alar definition to show: the first one using 'english' if given, else the first."""
    defs = [d for _, d in row[2]]
    if english:
        for d in defs:
            if re.search(rf"\b{re.escape(english)}\b", english_text(d), re.I):
                return d
        sys.exit(f"Dictionary page example is wrong: Alar's {row[0]} does not mean '{english}'")
    return defs[0]


def checked_alar(kn: str, english: str | None = None):
    row = alar_row(kn)
    if not row:
        sys.exit(f"Dictionary page example is wrong: {kn} is not in Alar")
    return row, meaning_of(row, english)


def checked_science(word: str):
    e = SCIENCE.get(word.lower())
    if not e:
        sys.exit(f"Dictionary page example is wrong: {word} is not in the biology dictionary")
    return e


def short(d: str, n: int = 90) -> str:
    return d if len(d) <= n else d[:n].rsplit(" ", 1)[0] + " …"


# ---------------------------------------------------------------------------------- shared bits
def sources_note() -> str:
    return (f'<p class="dict-credit">Data: <a href="https://alar.ink" rel="noopener">Alar</a> by V. Krishna '
            f'({ALAR_COUNT:,} Kannada words, <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener license">ODbL</a>) '
            f'and the <cite>Kannada Biology Dictionary</cite> by {esc(SOURCE["author"])} ({COUNT:,} terms). '
            f'<a href="/dictionary/#credits">Credits</a>.</p>')


RELATED = [("/dictionary/", "English ⇄ Kannada dictionary search"),
           ("/english-to-kannada-dictionary/", "English to Kannada dictionary"),
           ("/kannada-to-english-dictionary/", "Kannada to English dictionary"),
           ("/kannada-thesaurus/", "Kannada thesaurus – synonyms"),
           ("/kannada-biology-dictionary/", "Biology terms in Kannada"),
           ("/english-to-kannada-typing/", "English to Kannada typing")]


def rel(skip: str) -> str:
    return related([(u, t) for u, t in RELATED if u != f"/{skip}/"])


def table(head: list[str], rows: list[list[str]], caption: str | None = None) -> str:
    cap = f"<caption>{esc(caption)}</caption>" if caption else ""
    th = "".join(f"<th>{h}</th>" for h in head)
    body = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows)
    return (f'<div class="table-scroll"><table class="examples dict-table">{cap}<thead><tr>{th}</tr></thead>'
            f"<tbody>{body}</tbody></table></div>")


# ---------------------------------------------------------------------------------- 1. English → Kannada
COMMON_EN = [  # (English, Kannada) – each pair is checked against Alar
    ("house", "ಮನೆ"), ("water", "ನೀರು"), ("mother", "ತಾಯಿ"), ("father", "ಅಪ್ಪ"), ("book", "ಪುಸ್ತಕ"),
    ("school", "ಶಾಲೆ"), ("love", "ಪ್ರೀತಿ"), ("friend", "ಸ್ನೇಹಿತ"), ("tree", "ಮರ"), ("sun", "ಸೂರ್ಯ"),
    ("moon", "ಚಂದ್ರ"), ("flower", "ಹೂವು"), ("bird", "ಹಕ್ಕಿ"), ("dog", "ನಾಯಿ"), ("cow", "ಹಸು"),
    ("rain", "ಮಳೆ"), ("river", "ನದಿ"), ("village", "ಹಳ್ಳಿ"), ("king", "ರಾಜ"), ("sky", "ಆಕಾಶ"),
    ("fire", "ಬೆಂಕಿ"), ("eye", "ಕಣ್ಣು"), ("hand", "ಕೈ"), ("language", "ಭಾಷೆ"), ("work", "ಕೆಲಸ"),
    ("time", "ಸಮಯ"), ("word", "ಪದ"), ("beautiful", "ಸುಂದರ"), ("good", "ಒಳ್ಳೆ"), ("earth", "ಭೂಮಿ"),
]


def en_rows():
    rows = []
    for en, kn in COMMON_EN:
        row, d = checked_alar(kn, en)
        rows.append([q_link(en), f'<span class="dict-big">{q_link(kn)}</span>', esc(row[1]), esc(short(d))])
    return rows


english_to_kannada = {
    "slug": "english-to-kannada-dictionary",
    "title": "English to Kannada Dictionary Online – Word Meanings in Kannada",
    "description": f"Free English to Kannada dictionary: find the Kannada meaning of any English word with pronunciation and synonyms. {ALAR_ROUND} Kannada words and {COUNT:,} science terms. Typing mistakes are fine.",
    "crumb": "English to Kannada Dictionary",
    "h1": "English to Kannada Dictionary",
    "tagline": "ಇಂಗ್ಲಿಷ್ ಪದಗಳ ಕನ್ನಡ ಅರ್ಥ",
    "lead": "Type an English word to see its meaning in Kannada – the Kannada words, how to say them, and synonyms. Search by meaning too: <em>study of birds</em> finds Ornithology.",
    "app": "English to Kannada Dictionary",
    "hero_cta": "",
    "scripts": SCRIPTS,
    "body": lambda: f"""
{SEARCH_FORM}
        <section>
            <h2>Common English words with their Kannada meaning</h2>
            <p>Click a word to see every meaning, Kannada synonyms and related words.</p>
            {table(["English", "Kannada", "Pronunciation", "Meaning (Alar)"], en_rows())}
        </section>
        <section>
            <h2>How to find the Kannada meaning of an English word</h2>
            <ol class="steps">
                <li>Type the English word in the search box above – for example {q_link("happiness")} or {q_link("heart")}.</li>
                <li>Pick a suggestion or press <kbd>Enter</kbd>. Spelling mistakes are corrected automatically ({q_link("hapiness")}, {q_link("musquito")}).</li>
                <li>Read the Kannada words in the general dictionary and, for science words, the Kannada terms and definitions in the science dictionary.</li>
                <li>Open the thesaurus panel for Kannada synonyms and click any Kannada word to see its own English meanings.</li>
            </ol>
        </section>
        <section>
            <h2>Two dictionaries in one search</h2>
            <ul class="features">
                <li><strong>General words</strong> – {ALAR_COUNT:,} Kannada words with {ALAR["definitions"]:,} English definitions from Alar, V. Krishna's Kannada–English dictionary.</li>
                <li><strong>Science and biology words</strong> – {COUNT:,} English terms with Kannada meanings, Kannada pronunciation and English definitions from the Kannada Biology Dictionary by {esc(SOURCE["author"])}. Browse them A–Z:</li>
            </ul>
            {az_nav()}
        </section>
        {sources_note()}
{rel("english-to-kannada-dictionary")}""",
    "faqs": [
        ("How do I find the Kannada meaning of an English word?", "Type the word in the search box on this page and press Enter. You get the Kannada words with their pronunciation, plus synonyms and related words."),
        ("Is this English to Kannada dictionary free?", "Yes – free, with no sign-up or app. Searches run in your browser."),
        ("What if I don't know the exact spelling?", "Type it as you think it is spelt. The dictionary suggests close spellings and matches words inside definitions too."),
        ("Can I use it for science and biology words?", f"Yes. It includes {COUNT:,} biology, zoology, anatomy and physiology terms with Kannada meanings from the Kannada Biology Dictionary by {esc(SOURCE['author'])}."),
        ("Where does the data come from?", "General words come from Alar by V. Krishna (Open Database License); science terms from Dr. S. N. Hegade's Kannada Biology Dictionary."),
    ],
    "cta_title": "Write in Kannada too",
}

# ---------------------------------------------------------------------------------- 2. Kannada → English
# (Kannada, English sense to show) – Alar lists senses oldest-first, so name the everyday one.
COMMON_KN = [("ನಮಸ್ಕಾರ", "greeting"), ("ಕನ್ನಡ", "language"), ("ಮನೆ", "house"), ("ನೀರು", "water"),
             ("ಅಮ್ಮ", "mother"), ("ಅಪ್ಪ", "father"), ("ಪ್ರೀತಿ", "love"), ("ಒಳ್ಳೆ", "good"), ("ಬೇಕು", "necessary"),
             ("ಊರು", "village"), ("ಹೂವು", "flower"), ("ಮಳೆ", "rain"), ("ಹಬ್ಬ", "festival"), ("ಊಟ", "meal"),
             ("ಹಾಡು", "song"), ("ಕನಸು", "dream"), ("ನಗು", "smile"), ("ಗುರು", "teacher"), ("ಭೂಮಿ", "earth"),
             ("ಸ್ನೇಹಿತ", "friend")]
ROMAN_EXAMPLES = [("namaskara", "ನಮಸ್ಕಾರ"), ("mane", "ಮನೆ"), ("neeru", "ನೀರು"), ("preethi", "ಪ್ರೀತಿ"),
                  ("hoovu", "ಹೂವು"), ("thande", "ತಂದೆ"), ("olleya", "ಒಳ್ಳೆಯ"), ("kannada", "ಕನ್ನಡ")]


def kn_rows():
    rows = []
    for kn, en in COMMON_KN:
        row, d = checked_alar(kn, en)
        rows.append([f'<span class="dict-big">{q_link(kn)}</span>', esc(row[1]), esc(short(d, 110))])
    return rows


def roman_rows():
    rows = []
    for roman, kn in ROMAN_EXAMPLES:
        if kn not in by_sound(roman):
            sys.exit(f"Dictionary page example is wrong: typing '{roman}' does not find {kn}")
        rows.append([q_link(roman), f'<span class="dict-big">{q_link(kn)}</span>'])
    return rows


kannada_to_english = {
    "slug": "kannada-to-english-dictionary",
    "title": "Kannada to English Dictionary Online – Kannada Word Meanings in English",
    "description": f"Free Kannada to English dictionary with {ALAR_ROUND} Kannada words. Type in Kannada or in English letters (mane, neeru, namaskara) to get English meanings, pronunciation and synonyms.",
    "crumb": "Kannada to English Dictionary",
    "h1": "Kannada to English Dictionary",
    "tagline": "ಕನ್ನಡ ಪದಗಳ ಇಂಗ್ಲಿಷ್ ಅರ್ಥ – ಕನ್ನಡ–ಇಂಗ್ಲಿಷ್ ನಿಘಂಟು",
    "lead": f"Look up any of {ALAR_COUNT:,} Kannada words and get their English meanings. No Kannada keyboard? Type the word the way it sounds in English letters – <code>mane</code> finds <span lang=\"kn\">ಮನೆ</span>.",
    "app": "Kannada to English Dictionary",
    "hero_cta": "",
    "scripts": SCRIPTS,
    "body": lambda: f"""
{SEARCH_FORM}
        <section>
            <h2>Search Kannada words in English letters</h2>
            <p>Type a Kannada word as you would write it in WhatsApp or SMS. Long vowels, <em>th/dh</em> and <em>sh</em> spellings and small mistakes are all understood.</p>
            {table(["You type", "Kannada word found"], roman_rows())}
            <p>You can also press <kbd>F9</kbd> in the search box to type real Kannada letters phonetically, or paste Kannada from anywhere.</p>
        </section>
        <section>
            <h2>Common Kannada words and their English meaning</h2>
            {table(["Kannada", "Pronunciation", "English meaning (Alar)"], kn_rows())}
        </section>
        <section>
            <h2>What you get for every Kannada word</h2>
            <ul class="features">
                <li>All English meanings, numbered, with the part of speech (noun, verb, adjective…).</li>
                <li>Pronunciation in English letters (for example <span lang="kn">ಹಕ್ಕಿ</span> – <em>hakki</em>).</li>
                <li>Kannada synonyms and the English words it translates, in the thesaurus panel.</li>
                <li>Science meanings from the Kannada Biology Dictionary when the word is used in biology.</li>
            </ul>
        </section>
        {sources_note()}
{rel("kannada-to-english-dictionary")}""",
    "faqs": [
        ("How do I find the English meaning of a Kannada word?", "Type or paste the Kannada word into the search box and press Enter. Every English meaning is listed with its part of speech."),
        ("Can I search without a Kannada keyboard?", "Yes. Type the word in English letters the way it sounds – mane, neeru, namaskara – and the dictionary finds the Kannada word. Or press F9 to type Kannada phonetically."),
        ("How many Kannada words does it have?", f"{ALAR_COUNT:,} Kannada words with {ALAR['definitions']:,} English definitions, from the Alar dictionary by V. Krishna."),
        ("Does it include old Kannada words?", "Yes. Alar covers everyday words as well as classical and literary Kannada, including old letters such as ೞ and ಱ."),
        ("Is it free?", "Yes, free with no sign-up."),
    ],
    "cta_title": "Write in Kannada too",
}

# ---------------------------------------------------------------------------------- 3. Thesaurus
THES_SCIENCE = ["Bird", "Heart", "Snake", "Blood", "Stomach", "Abdomen", "Eye", "Egg", "Bone", "Skin", "Brain", "Fish"]
# Hand-picked groups; the build checks that Alar translates every word as the English one.
THES_ALAR = {
    "water": "ನೀರು ಜಲ ಉದಕ", "sun": "ಸೂರ್ಯ ರವಿ ನೇಸರು ದಿನಪ ಭಾನು", "moon": "ಚಂದ್ರ ಶಶಿ ತಿಂಗಳು ಸುಧಾಕರ",
    "flower": "ಹೂವು ಹೂ ಪುಷ್ಪ ಸುಮ ಕುಸುಮ", "mother": "ತಾಯಿ ಅಮ್ಮ ಅವ್ವ ಮಾತೆ ಜನನಿ", "sky": "ಆಕಾಶ ಗಗನ ಬಾನು ನಭ",
    "fire": "ಬೆಂಕಿ ಅಗ್ನಿ ಕಿಚ್ಚು", "king": "ರಾಜ ಅರಸ ದೊರೆ ನೃಪ", "book": "ಪುಸ್ತಕ ಗ್ರಂಥ ಹೊತ್ತಗೆ",
    "friend": "ಸ್ನೇಹಿತ ಮಿತ್ರ ಸಖ", "eye": "ಕಣ್ಣು ನೇತ್ರ ನಯನ ಅಕ್ಷಿ", "enemy": "ಶತ್ರು ವೈರಿ ಹಗೆ",
}


def thes_science_rows():
    rows = []
    for w in THES_SCIENCE:
        e = checked_science(w)
        terms = list(dict.fromkeys(t for s in e[1] for t in s[2] if is_term(t)))
        if len(terms) < 2:
            sys.exit(f"Dictionary page example is wrong: {w} has fewer than two Kannada synonyms")
        rows.append([q_link(e[0]), '<span lang="kn">' + ", ".join(q_link(t) for t in terms[:6]) + "</span>"])
    return rows


def thes_alar_rows():
    rows = []
    for w, words in THES_ALAR.items():
        for k in words.split():
            checked_alar(k, w)
        rows.append([q_link(w), '<span lang="kn">' + ", ".join(q_link(k) for k in words.split()) + "</span>"])
    return rows


thesaurus = {
    "slug": "kannada-thesaurus",
    "title": "Kannada Thesaurus – Kannada Synonyms (ಸಮಾನಾರ್ಥಕ ಪದಗಳು) Online",
    "description": "Free Kannada thesaurus: find Kannada synonyms (ಸಮಾನಾರ್ಥಕ ಪದಗಳು), English equivalents and related words. Search in Kannada, English or English letters.",
    "crumb": "Kannada Thesaurus",
    "h1": "Kannada Thesaurus – Synonyms in Kannada",
    "tagline": "ಕನ್ನಡ ಪದಕೋಶ – ಸಮಾನಾರ್ಥಕ ಪದಗಳು",
    "lead": "Find other Kannada words with the same meaning, the English words they translate, and related terms. Search a Kannada word (<span lang=\"kn\">ಹಕ್ಕಿ</span>), its sound in English letters (<em>hakki</em>) or an English word (<em>bird</em>) – the thesaurus appears beside the results.",
    "app": "Kannada Thesaurus",
    "hero_cta": "",
    "scripts": SCRIPTS,
    "body": lambda: f"""
{SEARCH_FORM}
        <section>
            <h2>Kannada synonyms of common science words</h2>
            <p>From the Kannada Biology Dictionary by {esc(SOURCE["author"])}, where each English term is given several Kannada equivalents.</p>
            {table(["English", "Kannada synonyms (ಸಮಾನಾರ್ಥಕ ಪದಗಳು)"], thes_science_rows())}
        </section>
        <section>
            <h2>Kannada words for everyday English words</h2>
            <p>From Alar by V. Krishna: Kannada words that Alar translates as the English word – including classical and literary ones.</p>
            {table(["English", "Kannada words"], thes_alar_rows())}
        </section>
        <section>
            <h2>How the Kannada thesaurus works</h2>
            <ul class="features">
                <li><strong>Kannada synonyms</strong> – Kannada words given for the same English meaning in either dictionary.</li>
                <li><strong>English meanings</strong> – the short English definitions of a Kannada word (<span lang="kn">ಮನೆ</span>: house, family, lineage…).</li>
                <li><strong>Related words</strong> – other entries that share Kannada meanings, ranked by how many they share.</li>
            </ul>
        </section>
        {sources_note()}
{rel("kannada-thesaurus")}""",
    "faqs": [
        ("What is a Kannada thesaurus?", "A list of Kannada words with the same or similar meaning (ಸಮಾನಾರ್ಥಕ ಪದಗಳು), so you can pick the right word or avoid repeating one."),
        ("How do I find synonyms of a Kannada word?", "Search the word in Kannada or in English letters. The thesaurus panel beside the results lists Kannada synonyms and English meanings; click any word to explore further."),
        ("Can I find Kannada synonyms from an English word?", "Yes. Search the English word – the panel lists Kannada words that translate it, from both dictionaries."),
        ("Does it show antonyms (ವಿರುದ್ಧಾರ್ಥಕ ಪದಗಳು)?", "Not yet. It shows synonyms, English equivalents and related words."),
    ],
    "cta_title": "Write in Kannada too",
}

# ---------------------------------------------------------------------------------- 4. Biology
BIO_TOPICS = [
    ("Human body", ["Heart", "Lung", "Liver", "Kidney", "Brain", "Blood", "Bone", "Skin", "Stomach", "Intestine", "Muscle", "Nerve"]),
    ("Cells and genetics", ["Cell", "Nucleus", "Chromosome", "Gene", "Mitosis", "Meiosis", "Zygote", "Mutation", "Heredity", "Enzyme"]),
    ("Animal kingdom", ["Mammal", "Reptile", "Amphibian", "Insect", "Bird", "Fish", "Vertebrate", "Invertebrate", "Parasite", "Herbivore", "Carnivore"]),
    ("Life processes", ["Respiration", "Digestion", "Excretion", "Reproduction", "Fertilization", "Metabolism", "Photosynthesis", "Evolution"]),
]


def bio_rows(words):
    rows = []
    for w in words:
        e = SCIENCE.get(w.lower())
        if not e:
            continue  # topic lists are a wish list; show only terms the dictionary has
        s = e[1][0]
        terms = [t for t in s[2] if is_term(t)][:3] or s[2][:1]
        rows.append([q_link(e[0]), '<span lang="kn">' + ", ".join(q_link(t) if is_term(t) else esc(t) for t in terms) + "</span>",
                     f'<span lang="kn">{esc(s[0])}</span>'])
    if len(rows) < 4:
        sys.exit(f"Biology page: too few terms found for {words}")
    return rows


def bio_sections():
    return "\n".join(f"""        <section>
            <h2>{esc(topic)} – biology terms in Kannada</h2>
            {table(["English", "Kannada", "Pronunciation"], bio_rows(words))}
        </section>""" for topic, words in BIO_TOPICS)


biology = {
    "slug": "kannada-biology-dictionary",
    "title": "Kannada Biology Dictionary – Biology & Zoology Terms in Kannada",
    "description": f"{COUNT:,} biology, zoology, anatomy and physiology terms in Kannada with English definitions and pronunciation, from the Kannada Biology Dictionary by Dr. S. N. Hegade. Free online.",
    "crumb": "Kannada Biology Dictionary",
    "h1": "Kannada Biology Dictionary",
    "tagline": "ಜೀವವಿಜ್ಞಾನ / ಪ್ರಾಣಿವಿಜ್ಞಾನದ ಪದಗಳು ಕನ್ನಡದಲ್ಲಿ – ಡಾ. ಎಸ್. ಎನ್. ಹೆಗಡೆ",
    "lead": f"{COUNT:,} English science terms with their Kannada names, Kannada pronunciation and English definitions – for students, teachers and anyone writing biology in Kannada. From the <cite>Kannada Biology Dictionary</cite> (<span lang=\"kn\">{esc(SOURCE['title_kn'])}</span>) by {esc(SOURCE['author'])}.",
    "app": "Kannada Biology Dictionary",
    "hero_cta": "",
    "scripts": SCRIPTS,
    "ld": [{"@type": "DefinedTermSet", "name": "Kannada Biology Dictionary", "alternateName": SOURCE["title_kn"],
            "inLanguage": ["en", "kn"], "author": {"@type": "Person", "name": SOURCE["author"]},
            "url": "https://nudiweb.com/kannada-biology-dictionary/"}],
    "body": lambda: f"""
{SEARCH_FORM}
{bio_sections()}
        <section>
            <h2>Browse all {COUNT:,} biology terms A–Z</h2>
            {az_nav()}
        </section>
        {CREDITS}
{rel("kannada-biology-dictionary")}""",
    "faqs": [
        ("What is the Kannada word for a biology term?", "Search the English term in the box on this page. You get the Kannada names, how the English term is pronounced in Kannada script, and an English definition."),
        ("Who compiled the Kannada Biology Dictionary?", f"{esc(SOURCE['author'])} ({esc(SOURCE['author_kn'])}), honorary editor of the University of Mysore's Kannada encyclopaedia of zoology. It has {COUNT:,} terms."),
        ("Which subjects are covered?", "Zoology, general biology, anatomy, physiology, cell biology, genetics, ecology and related medical terms."),
        ("Is it useful for PU, degree and competitive exams?", "It lists Kannada technical terms next to the English ones, which helps when studying or writing biology in Kannada. Textbooks may prefer a different term, so check your syllabus."),
    ],
    "cta_title": "Write in Kannada too",
}

# ---------------------------------------------------------------------------------- /dictionary/
# Words shown on the main dictionary page itself (others than COMMON_EN, so that it does not
# repeat /english-to-kannada-dictionary/). Each pair is checked against Alar.
POPULAR = [
    ("happiness", "ಸಂತೋಷ"), ("knowledge", "ತಿಳಿವಳಿಕೆ"), ("truth", "ಸತ್ಯ"), ("peace", "ಶಾಂತಿ"), ("courage", "ಧೈರ್ಯ"),
    ("health", "ಆರೋಗ್ಯ"), ("food", "ಆಹಾರ"), ("milk", "ಹಾಲು"), ("gold", "ಚಿನ್ನ"), ("rice", "ಅಕ್ಕಿ"),
    ("forest", "ಕಾಡು"), ("song", "ಹಾಡು"), ("sea", "ಸಮುದ್ರ"), ("wind", "ಗಾಳಿ"), ("star", "ನಕ್ಷತ್ರ"),
    ("heart", "ಹೃದಯ"), ("dream", "ಕನಸು"), ("teacher", "ಗುರು"), ("money", "ಹಣ"), ("door", "ಬಾಗಿಲು"),
]


def popular_section() -> str:
    rows = []
    for en, kn in POPULAR:
        row, d = checked_alar(kn, en)
        rows.append([q_link(en), f'<span class="dict-big">{q_link(kn)}</span>', esc(row[1]), esc(short(d))])
    return f"""<section>
                <h2>Popular words with their Kannada meanings</h2>
                {table(["English", "Kannada meaning", "Pronunciation", "Definition"], rows)}
                <p>More lists: <a href="/english-to-kannada-dictionary/">common English words in Kannada</a>, <a href="/kannada-to-english-dictionary/">Kannada words in English</a>, <a href="/kannada-thesaurus/">Kannada synonyms</a> and <a href="/kannada-biology-dictionary/">biology terms in Kannada</a>.</p>
            </section>"""


dictionary["body"] = dictionary["body"].replace("__POPULAR_WORDS__", popular_section())

PAGES = [english_to_kannada, kannada_to_english, thesaurus, biology]
for _p in PAGES:  # bodies are built lazily so a failed check names the page
    _p["body"] = _p["body"]()
