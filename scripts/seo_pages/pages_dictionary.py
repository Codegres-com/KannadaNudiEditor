"""English ⇄ Kannada dictionary and thesaurus: /dictionary/ and the A–Z pages /dictionary/<letter>/.

The search page loads /dictionary/zoology.json (made by scripts/dictionary/build_dictionary.py)
and searches it in the browser with js/dictionary.js. The A–Z pages list every entry as plain
HTML so the words can be found by search engines and read without JavaScript.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from common import esc, related

DATA = Path(__file__).resolve().parents[2] / "KannadaNudiWeb" / "wwwroot" / "dictionary" / "zoology.json"
_data = json.loads(DATA.read_text(encoding="utf-8"))
SOURCE = _data["source"]
ENTRIES = _data["entries"]
COUNT = len(ENTRIES)
ALAR = json.loads((DATA.parent / "alar" / "index.json").read_text(encoding="utf-8"))
ALAR_COUNT = ALAR["count"]
ALAR_ROUND = f"{ALAR_COUNT // 1000:,},000+"  # 139,000+
KN = re.compile("[\u0C80-\u0CFF]")


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", w.lower()).strip()


def slug_of(w: str) -> str:
    return norm(w).replace(" ", "-") or "entry"


def letter_of(w: str) -> str:
    c = norm(w)[:1]
    return c if c.isalpha() else "0-9"


LETTERS: dict[str, list] = {}
for e in ENTRIES:
    LETTERS.setdefault(letter_of(e[0]), []).append(e)
ORDER = sorted(LETTERS, key=lambda l: (l == "0-9", l))


def is_term(s: str) -> bool:
    return len(s.split()) <= 3 and len(s) <= 28 and "(" not in s


def q_link(word: str, label: str | None = None) -> str:
    """A control that searches for the word: a button of the #dq form (see common.render).

    Not an <a href="/dictionary/?q=…">: search engines crawl every such link, and each one is a
    copy of /dictionary/ (same HTML, same canonical), so thousands of words became thousands of
    "Alternative page with proper canonical tag" URLs in Search Console.
    """
    lang = ' lang="kn"' if KN.search(word) else ""
    return f'<button class="q" form="dq" name="q" value="{esc(word)}"{lang}>{esc(label or word)}</button>'


def az_nav(current: str | None = None) -> str:
    items = []
    for l in ORDER:
        label = l.upper() if l != "0-9" else "0–9"
        cur = ' aria-current="page"' if l == current else ""
        items.append(f'<li><a href="/dictionary/{l}/"{cur}>{label}</a></li>')
    return f'<nav class="az" aria-label="Browse by letter"><ul>{"".join(items)}</ul></nav>'


SEARCH_FORM = """<section class="dict" id="dict">
            <form class="dict-search" id="dict-form" action="/dictionary/" method="get" role="search" data-nudi-box>
                <div class="dict-box">
                    <label class="sr-only" for="dict-q">Search an English or Kannada word</label>
                    <input id="dict-q" name="q" type="search" data-nudi-type="baraha" data-nudi-on="false" lang="kn" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
                        placeholder="Search English or Kannada – e.g. heart, ಹಕ್ಕಿ" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="dict-suggest" />
                    <button type="submit" class="btn">Search</button>
                    <ul id="dict-suggest" class="dict-suggest" role="listbox" aria-label="Suggestions" hidden></ul>
                </div>
                <div class="dict-opts">
                    <button type="button" class="mode" data-nudi-toggle aria-pressed="false" title="Type Kannada from the English keyboard (F9)">ENG</button>
                    <label>Kannada typing:
                        <select data-nudi-layout>
                            <option value="baraha" selected>Phonetic (hakki → ಹಕ್ಕಿ)</option>
                            <option value="nudi">Nudi keyboard</option>
                        </select></label>
                    <span class="hint">Press <kbd>F9</kbd> or the ENG button to type Kannada. Press <kbd>/</kbd> to jump to the search box.</span>
                </div>
            </form>
            <p id="dict-status" class="dict-status" role="status" aria-live="polite"></p>
            <div class="dict-layout">
                <div id="dict-results" class="dict-results"></div>
                <aside id="dict-thes" class="dict-thes" aria-label="Thesaurus" hidden></aside>
            </div>
        </section>"""


def entry_html(e, ids: set | None = None) -> str:
    w, senses = e
    anchor = slug_of(w)
    if ids is not None:
        base, n = anchor, 2
        while anchor in ids:
            anchor, n = f"{base}-{n}", n + 1
        ids.add(anchor)
    out = [f'<article class="dict-entry" id="{anchor}"><header><h3>{q_link(w)}</h3></header>']
    for n, s in enumerate(senses):
        pron, d, k, x = s[0], s[1], s[2], s[3]
        see = s[4] if len(s) > 4 else []
        out.append('<div class="dict-sense">')
        if len(senses) > 1:
            out.append(f'<span class="dict-num">{n + 1}.</span>')
        if pron:
            out.append(f'<p class="dict-pron" lang="kn"><span aria-hidden="true">♪ </span>{esc(pron)}</p>')
        if d:
            out.append(f'<p class="dict-def">{esc(d)}</p>')
        if k:
            lis = "".join(f'<li class="term">{q_link(m)}</li>' if is_term(m) else f'<li class="gloss">{esc(m)}</li>'
                          for m in k)
            out.append(f'<ul class="dict-kn" lang="kn">{lis}</ul>')
        if x:
            out.append(f'<p class="dict-ex" lang="kn"><span>ಉದಾ: </span>{esc("; ".join(x))}</p>')
        if see:
            out.append('<p class="dict-see" lang="kn">ನೋಡಿ: ' + ", ".join(q_link(v) for v in see) + "</p>")
        out.append("</div>")
    out.append("</article>")
    return "".join(out)


def credit() -> str:
    return (f'<p class="dict-credit">Biology terms: <cite>Kannada Biology Dictionary</cite> – '
            f'<cite>{esc(SOURCE["title"])}</cite> (<span lang="kn">{esc(SOURCE["title_kn"])}</span>) by '
            f'{esc(SOURCE["author"])} (<span lang="kn">{esc(SOURCE["author_kn"])}</span>). '
            f'General Kannada words in the <a href="/dictionary/">dictionary search</a>: '
            f'<a href="https://alar.ink" rel="noopener">Alar</a> by V. Krishna (ODbL). '
            f'<a href="/dictionary/#credits">Full credits</a>.</p>')


CREDITS = f"""<section id="credits" class="dict-credits">
                <h2>Credits <span lang="kn">(ಕೃತಜ್ಞತೆಗಳು)</span></h2>
                <div class="dict-credit-grid">
                    <article>
                        <h3>Kannada Biology Dictionary</h3>
                        <p class="kn-tagline" lang="kn">{esc(SOURCE["title_kn"])}</p>
                        <p>The English–Kannada biology and zoology terms – Kannada pronunciation, English definitions and Kannada meanings – are from the <cite>{esc(SOURCE["title"])}</cite> compiled by <strong>{esc(SOURCE["author"])}</strong> (<span lang="kn">{esc(SOURCE["author_kn"])}</span>), honorary editor of the University of Mysore's Kannada encyclopaedia of zoology (<span lang="kn">ಕನ್ನಡ ವಿಷಯ ವಿಶ್ವಕೋಶ – ಪ್ರಾಣಿವಿಜ್ಞಾನ</span>) and author of a Kannada dictionary of biology (<span lang="kn">ಜೀವವಿಜ್ಞಾನದ ನಿಘಂಟು</span>). {COUNT:,} terms.</p>
                    </article>
                    <article>
                        <h3>Alar – Kannada–English dictionary</h3>
                        <p class="kn-tagline" lang="kn">ಅಲರ್ – ಶ್ರೀ ವಿ. ಕೃಷ್ಣ ಅವರ ಕನ್ನಡ–ಇಂಗ್ಲಿಷ್ ನಿಘಂಟು</p>
                        <p>The general dictionary – {ALAR_COUNT:,} Kannada words with {ALAR["definitions"]:,} English definitions – is from <a href="https://alar.ink" rel="noopener">Alar</a>, the dictionary created by <strong>V. Krishna</strong>, maintained by the <a href="https://indicarchive.org" rel="noopener">Indic Digital Archive Foundation</a> and supported by <a href="https://zerodha.tech/blog/alar-the-making-of-an-open-source-dictionary/" rel="noopener">Zerodha</a>. Alar data © V. Krishna, from <a href="https://github.com/alar-dict/data" rel="noopener">github.com/alar-dict/data</a>, used under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener license">Open Database License (ODbL) v1.0</a>.</p>
                        <p class="hint">The re-formatted and indexed copy used on this page is offered under the same licence: <a href="/dictionary/alar/LICENSE.txt">licence notice</a> · <a href="/dictionary/alar/index.json">data files</a>.</p>
                    </article>
                </div>
            </section>"""


dictionary = {
    "slug": "dictionary",
    "title": "English to Kannada Dictionary & Thesaurus – Meanings, Synonyms",
    "description": f"Free English–Kannada dictionary and thesaurus with {ALAR_ROUND} words. Search in English or Kannada for meanings, pronunciation and synonyms (ಸಮಾನಾರ್ಥಕ ಪದಗಳು).",
    "crumb": "English Kannada Dictionary",
    "h1": "English ⇄ Kannada Dictionary & Thesaurus",
    "tagline": "ಇಂಗ್ಲಿಷ್ – ಕನ್ನಡ ನಿಘಂಟು ಮತ್ತು ಪದಕೋಶ",
    "lead": f"Search {ALAR_ROUND} Kannada words with English meanings (Alar, by V. Krishna) and {COUNT:,} English biology terms with Kannada meanings (Kannada Biology Dictionary, by Dr. S. N. Hegade). Type in English or Kannada – spelling mistakes are fine. Free, with no sign-up.",
    "app": "English Kannada Dictionary and Thesaurus",
    "hero_cta": "",
    "scripts": ["/js/nudiTypeBox.js", "/js/kannadaMorph.js", "/js/dictionary.js"],
    "ld": [{"@type": "DefinedTermSet", "name": "Kannada Biology Dictionary – " + SOURCE["title"],
            "alternateName": SOURCE["title_kn"], "inLanguage": ["en", "kn"],
            "author": {"@type": "Person", "name": SOURCE["author"]}, "url": "https://nudiweb.com/dictionary/"},
           {"@type": "Dataset", "name": "Alar Kannada–English dictionary", "url": "https://alar.ink",
            "creator": {"@type": "Person", "name": "V. Krishna"},
            "license": "https://opendatacommons.org/licenses/odbl/1-0/", "inLanguage": ["kn", "en"]}],
    "body": f"""
{SEARCH_FORM}
        <div id="dict-home">
            <section id="dict-wotd" class="dict-wotd" hidden></section>
            <section>
                <h2>Browse the dictionary A–Z</h2>
                {az_nav()}
                <p class="hint">A–Z lists of the {COUNT:,} biology terms. Search above for any of the {ALAR_COUNT:,} general Kannada words.</p>
            </section>
            __POPULAR_WORDS__
            <section>
                <h2>How to use the dictionary</h2>
                <ul class="features">
                    <li><strong>English → Kannada:</strong> type an English word such as {q_link("heart")}, {q_link("bird")} or {q_link("abdomen")}. Each entry shows the Kannada pronunciation (<span lang="kn">♪ ಹಾರ್ಟ್</span>), an English definition and the Kannada meanings.</li>
                    <li><strong>Kannada → English:</strong> paste or type a Kannada word such as {q_link("ಹಕ್ಕಿ")} or {q_link("ಹೊಟ್ಟೆ")} to see every English word it translates.</li>
                    <li><strong>Type Kannada without a Kannada keyboard:</strong> press <kbd>F9</kbd> (or the ENG button) and type <code>hakki</code> to get <span lang="kn">ಹಕ್ಕಿ</span> – phonetic or <a href="/kannada-nudi-typing-keyboard-chart/">Nudi keyboard</a> layout.</li>
                    <li><strong>Thesaurus:</strong> next to the results you get Kannada synonyms (<span lang="kn">ಸಮಾನಾರ್ಥಕ ಪದಗಳು</span>), English alternatives and related words that share a Kannada meaning. Click any word to look it up.</li>
                    <li><strong>Spelling mistakes:</strong> if a word is not found, similar words are suggested.</li>
                </ul>
            </section>
            <section>
                <h2>About this dictionary</h2>
                <p>Every search covers two dictionaries. The <strong>general dictionary</strong> is Alar: {ALAR_COUNT:,} Kannada words, from everyday to classical, with English meanings. The <strong>science dictionary</strong> is the Kannada Biology Dictionary by Dr. S. N. Hegade: {COUNT:,} English terms of zoology, biology, anatomy and physiology with Kannada meanings, for students, teachers, translators and anyone writing science in Kannada.</p>
            </section>
            {CREDITS}
        </div>
{related([("/english-to-kannada-dictionary/", "English to Kannada dictionary: common words"), ("/kannada-to-english-dictionary/", "Kannada to English dictionary"), ("/kannada-thesaurus/", "Kannada thesaurus (synonyms)"), ("/kannada-biology-dictionary/", "Biology terms in Kannada"),
           ("/english-to-kannada-typing/", "English to Kannada typing"), ("/kannada-typing/", "Kannada typing online"), ("/kannada-speech-to-text/", "Kannada speech to text"), ("/scan/", "Kannada scanner (OCR)")])}""",
    "faqs": [
        ("How do I find the Kannada meaning of an English word?", "Type the English word in the search box and press Enter. The entry shows the Kannada meanings, the Kannada pronunciation of the English word and an English definition."),
        ("Can I search with a Kannada word?", "Yes. Paste or type a Kannada word and the dictionary lists every English word it is a meaning of, plus Kannada synonyms. You can type Kannada with the English keyboard: press F9 and type phonetically, for example hakki for ಹಕ್ಕಿ."),
        ("What does the thesaurus show?", "Kannada synonyms (ಸಮಾನಾರ್ಥಕ ಪದಗಳು) – other Kannada words given for the same English word – English alternatives, and related English words that share Kannada meanings."),
        ("Which subjects does the dictionary cover?", f"General Kannada vocabulary from Alar ({ALAR_COUNT:,} words, by V. Krishna) and biology, zoology, anatomy and physiology terms from the Kannada Biology Dictionary by {esc(SOURCE['author'])}."),
        ("Where does the dictionary data come from?", "The general dictionary is <a href=\"https://alar.ink\">Alar</a> by V. Krishna (data under the Open Database License). The science terms are from the Kannada Biology Dictionary (Dictionary of Zoology) by Dr. S. N. Hegade. See the credits section on this page."),
        ("Is the dictionary free?", "Yes. There is no sign-up, and searches run in your browser – nothing you type is sent to a server."),
    ],
    "cta_title": "Write in Kannada too",
}


def letter_page(l: str) -> dict:
    rows = LETTERS[l]
    ids: set = set()
    label = l.upper() if l != "0-9" else "0–9"
    first = ", ".join(e[0] for e in rows[:6])
    return {
        "slug": f"dictionary/{l}",
        "title": f"English Kannada Dictionary – Words Starting with {label} ({len(rows)} words)",
        "description": f"Kannada meanings of {len(rows)} English words starting with {label}: {first} … with Kannada pronunciation, definitions and synonyms.",
        "crumb": f"Dictionary: {label}",
        "h1": f"English – Kannada Dictionary: {label}",
        "tagline": f"ಇಂಗ್ಲಿಷ್ – ಕನ್ನಡ ನಿಘಂಟು: {label}",
        "lead": f"{len(rows)} English words starting with {label}, with their Kannada meanings. Use the <a href=\"/dictionary/\">dictionary search</a> to look up any word in English or Kannada and see its thesaurus.",
        "hero_cta": "",
        "body": f"""
        <form class="dict-search dict-search-static" action="/dictionary/" method="get" role="search">
            <div class="dict-box"><label class="sr-only" for="dict-q">Search an English or Kannada word</label>
            <input id="dict-q" name="q" type="search" placeholder="Search English or Kannada" /><button type="submit" class="btn">Search</button></div>
        </form>
        {az_nav(l)}
        <section class="dict-list">
            {"".join(entry_html(e, ids) for e in rows)}
        </section>
        {az_nav(l)}
        {credit()}""",
        "cta_title": "Write in Kannada too",
    }


PAGES = [dictionary]
LETTER_PAGES = [letter_page(l) for l in ORDER]
