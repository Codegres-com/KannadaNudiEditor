"""English to Kannada typing tool page and the /nudi/ hub page."""
from common import (baraha_table, example_table, keys_html, letter_chart, related, try_box,
                    STORE_APPLE, STORE_PLAY, STORE_SNAP, STORE_WINDOWS, esc)

TYPING_TOOL = """<section class="try-box typing-tool">
            <div class="try-head"><h2>Type in English, get Kannada</h2>
                <div class="try-controls">
                    <label class="opt">Typing style
                        <select data-nudi-layout>
                            <option value="baraha" selected>Phonetic (English spelling)</option>
                            <option value="nudi">Nudi keyboard</option>
                        </select></label>
                    <button type="button" class="mode" data-nudi-toggle aria-pressed="true" title="Switch Kannada / English (F9)">KAN</button>
                </div></div>
            <textarea data-nudi-type="baraha" lang="kn" rows="7" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="English to Kannada typing box" placeholder="Type here: namaskaara → ನಮಸ್ಕಾರ, kannaDa → ಕನ್ನಡ"></textarea>
            <div class="tool-actions">
                <button type="button" class="btn btn-small" data-nudi-copy>Copy Kannada</button>
                <button type="button" class="btn btn-small btn-outline" data-nudi-clear>Clear</button>
                <a class="btn btn-small btn-outline" href="/">Open in full editor</a>
            </div>
            <p class="try-note">Press <kbd>F9</kbd> to type an English word without converting it. Your text stays in your browser.</p>
        </section>"""

# Baraha letters for the chart: (english, kannada)
B_VOWELS = [("a", "ಅ"), ("aa / A", "ಆ"), ("i", "ಇ"), ("ii / I", "ಈ"), ("u", "ಉ"), ("uu / U", "ಊ"), ("Ru", "ಋ"),
            ("e", "ಎ"), ("ee / E", "ಏ"), ("ai", "ಐ"), ("o", "ಒ"), ("oo / O", "ಓ"), ("au / ou", "ಔ"), ("M", "ಂ"), ("H", "ಃ")]
B_CONS = [("k", "ಕ"), ("K", "ಖ"), ("g", "ಗ"), ("G", "ಘ"), ("ch / c", "ಚ"), ("Ch / C", "ಛ"), ("j", "ಜ"), ("J", "ಝ"),
          ("nj", "ಞ"), ("T", "ಟ"), ("Th", "ಠ"), ("D", "ಡ"), ("Dh", "ಢ"), ("N", "ಣ"), ("t", "ತ"), ("th", "ಥ"),
          ("d", "ದ"), ("dh", "ಧ"), ("n", "ನ"), ("p", "ಪ"), ("P / f", "ಫ"), ("b", "ಬ"), ("B", "ಭ"), ("m", "ಮ"),
          ("y", "ಯ"), ("r", "ರ"), ("l", "ಲ"), ("v / w", "ವ"), ("S", "ಶ"), ("sh", "ಷ"), ("s", "ಸ"), ("h", "ಹ"), ("L", "ಳ")]


def _chart(pairs):
    return '<div class="key-grid">' + "".join(
        f'<div class="key"><span class="glyph" lang="kn">{esc(k)}</span><kbd>{esc(e)}</kbd></div>' for e, k in pairs) + "</div>"


english_to_kannada = {
    "slug": "english-to-kannada-typing",
    "title": "English to Kannada Typing Online – Free Phonetic Kannada Typing",
    "description": "Free English to Kannada typing online: type Kannada words in English letters (namaskaara → ನಮಸ್ಕಾರ) and get Unicode Kannada instantly. Copy it to WhatsApp, Facebook, Word or email.",
    "crumb": "English to Kannada Typing",
    "h1": "English to Kannada Typing",
    "tagline": "ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ – ಕನ್ನಡದಲ್ಲಿ ಪಡೆಯಿರಿ",
    "lead": "Type Kannada the way it sounds, in English letters, and it turns into Kannada script as you type: <code>kannaDa</code> becomes <span lang=\"kn\">ಕನ್ನಡ</span>. No Kannada keyboard or software needed – copy the result anywhere.",
    "app": "English to Kannada Typing",
    "hero_cta": "",
    "scripts": ["/js/nudiTypeBox.js"],
    "howto": ("Type Kannada using English letters", [
        "Click in the typing box on this page.",
        "Spell each Kannada word in English letters, for example namaskaara.",
        "The word appears in Kannada script as you type: ನಮಸ್ಕಾರ.",
        "Click Copy Kannada and paste it into WhatsApp, Facebook, Word or email.",
    ]),
    "body": f"""
{TYPING_TOOL}
        <section>
            <h2>Examples</h2>
            {baraha_table([("namaskaara", "ನಮಸ್ಕಾರ", "Hello"), ("kannaDa", "ಕನ್ನಡ", "Kannada"), ("karnaaTaka", "ಕರ್ನಾಟಕ", "Karnataka"),
                           ("bengaLUru", "ಬೆಂಗಳೂರು", "Bengaluru"), ("nanna hesaru", "ನನ್ನ ಹೆಸರು", "My name"),
                           ("dhanyavaada", "ಧನ್ಯವಾದ", "Thank you"), ("hEgiddIri", "ಹೇಗಿದ್ದೀರಿ", "How are you?"),
                           ("SuBaaSaya", "ಶುಭಾಶಯ", "Greetings"), ("vidyaarthi", "ವಿದ್ಯಾರ್ಥಿ", "Student"),
                           ("aMgaDi", "ಅಂಗಡಿ", "Shop"), ("ksha", "ಕ್ಷ", "ksha")])}
        </section>

        <section>
            <h2>How English to Kannada typing works</h2>
            <ul class="features">
                <li><strong>Consonant + vowel:</strong> <code>ka</code> → <span lang="kn">ಕ</span>, <code>kaa</code> → <span lang="kn">ಕಾ</span>, <code>ki</code> → <span lang="kn">ಕಿ</span>, <code>kee</code> → <span lang="kn">ಕೇ</span>.</li>
                <li><strong>Double the vowel for the long sound:</strong> <code>aa</code>, <code>ii</code>, <code>uu</code>, <code>ee</code>, <code>oo</code> – or use the capital letter: <code>A</code>, <code>I</code>, <code>U</code>, <code>E</code>, <code>O</code>.</li>
                <li><strong>Consonants join automatically:</strong> a consonant without a vowel becomes an ottakshara with the next one: <code>amma</code> → <span lang="kn">ಅಮ್ಮ</span>.</li>
                <li><strong>Capitals for hard sounds:</strong> <code>t</code> <span lang="kn">ತ</span> / <code>T</code> <span lang="kn">ಟ</span>, <code>d</code> <span lang="kn">ದ</span> / <code>D</code> <span lang="kn">ಡ</span>, <code>n</code> <span lang="kn">ನ</span> / <code>N</code> <span lang="kn">ಣ</span>, <code>l</code> <span lang="kn">ಲ</span> / <code>L</code> <span lang="kn">ಳ</span>.</li>
                <li><strong><code>S</code> and <code>sh</code>:</strong> capital <code>S</code> gives <span lang="kn">ಶ</span>, <code>sh</code> gives <span lang="kn">ಷ</span> and <code>s</code> gives <span lang="kn">ಸ</span>.</li>
                <li><code>M</code> adds the anusvara <span lang="kn">ಂ</span>: <code>aMgaDi</code> → <span lang="kn">ಅಂಗಡಿ</span>.</li>
            </ul>
        </section>

        <section>
            <h2>English to Kannada letters chart</h2>
            <figure class="chart"><figcaption>English letters → Kannada letter</figcaption>
                <h3>Vowels (<span lang="kn">ಸ್ವರಗಳು</span>)</h3>{_chart(B_VOWELS)}
                <h3>Consonants (<span lang="kn">ವ್ಯಂಜನಗಳು</span>)</h3>{_chart(B_CONS)}
            </figure>
        </section>

        <section>
            <h2>Typing, not translation</h2>
            <p>This tool changes the <em>script</em>, not the language: you spell Kannada words in English letters and get the same words in Kannada letters. Typing “thank you” spells out those English sounds in Kannada letters – it does not give <span lang="kn">ಧನ್ಯವಾದ</span>. Type <code>dhanyavaada</code> instead.</p>
        </section>

        <section>
            <h2>Want to type faster? Try the Nudi keyboard</h2>
            <p>Phonetic typing is easiest to start with. For long documents, the <a href="/how-to-type-in-nudi-kannada/">Nudi keyboard</a> – one key per letter, the Karnataka government standard – is faster once learned. Switch <strong>Typing style</strong> above to <em>Nudi keyboard</em> to try it, with the <a href="/kannada-nudi-typing-keyboard-chart/">Nudi key chart</a> beside you.</p>
        </section>

        <section>
            <h2>Type Kannada in every app</h2>
            <ul class="features">
                <li><strong>Android:</strong> <a href="{STORE_PLAY}">Kannada Nudi Keyboard</a> – phonetic and Nudi typing in WhatsApp, Instagram, Gmail and all apps.</li>
                <li><strong>iPhone, iPad and Mac:</strong> <a href="{STORE_APPLE}">Kannada Nudi Editor</a>.</li>
                <li><strong>Windows:</strong> the <a href="{STORE_WINDOWS}">Microsoft Store app</a> – press <kbd>F9</kbd> to type Kannada in Word, Excel, Chrome and any program.</li>
                <li><strong>Linux:</strong> <a href="{STORE_SNAP}">Snap Store</a> – <kbd>F9</kbd> works in every app.</li>
            </ul>
        </section>
{related([("/baraha-kannada-typing/", "Baraha phonetic typing guide"), ("/type-kannada-using-english-keyboard/", "Type Kannada using an English keyboard"), ("/how-to-type-in-nudi-kannada/", "How to type in Nudi Kannada"), ("/kannada-speech-to-text/", "Kannada speech to text")])}""",
    "faqs": [
        ("How do I type Kannada using English letters?", "Spell the Kannada word as it sounds in English letters in the box on this page – for example <code>namaskaara</code> – and it appears as ನಮಸ್ಕಾರ. Click Copy Kannada to use it anywhere."),
        ("Is English to Kannada typing free?", "Yes. It is free, needs no sign-up or download, and works on computers and phones."),
        ("Does this translate English to Kannada?", "No. It converts English letters to Kannada letters (transliteration). Type the Kannada word itself in English spelling, like <code>dhanyavaada</code> for ಧನ್ಯವಾದ."),
        ("How do I type ಳ, ಣ or ಟ?", "Use capital letters: <code>L</code> for ಳ, <code>N</code> for ಣ, <code>T</code> for ಟ and <code>D</code> for ಡ."),
        ("Can I use the Kannada text in WhatsApp or Word?", "Yes. The output is standard Unicode Kannada, so it pastes correctly into WhatsApp, Facebook, Word, Gmail and websites."),
        ("How do I type an English word without converting it?", "Press <kbd>F9</kbd> (or the KAN button) to switch to English, type the word, then press <kbd>F9</kbd> again."),
    ],
}

# ---------------------------------------------------------------------------
nudi_hub = {
    "slug": "nudi",
    "title": "Nudi Kannada – Nudi Software, Keyboard, Fonts & Converter Guide",
    "description": "Everything about Nudi, Karnataka's standard Kannada typing software: the Nudi keyboard, Nudi 4.0 to 6.1, Nudi fonts, Nudi vs Unicode, and free tools to type and convert Nudi online.",
    "crumb": "Nudi",
    "h1": "Nudi – Kannada Typing Software, Keyboard and Fonts",
    "tagline": "ನುಡಿ – ಕನ್ನಡ ತಂತ್ರಾಂಶ, ಕೀಲಿಮಣೆ ಮತ್ತು ಅಕ್ಷರಶೈಲಿಗಳು",
    "lead": "<strong>Nudi</strong> (<span lang=\"kn\">ನುಡಿ</span>, “language”) is the Kannada typing software and keyboard layout developed by Kannada Ganaka Parishat (KAGAPA) with the Government of Karnataka. It is the standard for Kannada in Karnataka government offices. This page explains the Nudi keyboard, versions and fonts, and links to free tools to type and convert Nudi online.",
    "scripts": ["/js/nudiTypeBox.js"],
    "body": f"""
        <section>
            <h2>Start here</h2>
            <div class="platforms">
                <div class="platform"><h3>Type in Nudi online</h3><p>Use the Nudi keyboard in your browser – no install.</p><a class="btn btn-small" href="/">Open the editor</a></div>
                <div class="platform"><h3>Nudi to Unicode</h3><p>Convert old Nudi text, Word, Excel and PDF files to Unicode.</p><a class="btn btn-small" href="/nudi-to-unicode/">Convert</a></div>
                <div class="platform"><h3>Unicode to Nudi</h3><p>Get Nudi ASCII text and files for Nudi fonts and DTP.</p><a class="btn btn-small" href="/unicode-to-nudi/">Convert</a></div>
                <div class="platform"><h3>Nudi keyboard chart</h3><p>Every letter and its key – printable PDF.</p><a class="btn btn-small" href="/kannada-nudi-typing-keyboard-chart/">View chart</a></div>
            </div>
        </section>

        <section>
            <h2>The Nudi keyboard</h2>
            <p>The Nudi layout (also called the KGP layout) puts one Kannada letter on each key of an ordinary English keyboard. Consonant keys type the full letter, vowel keys after a consonant add the vowel sign, and <kbd>f</kbd> joins consonants into ottaksharas. For example {keys_html('knfnw')} types <span lang="kn">ಕನ್ನಡ</span>.</p>
            {example_table([("knfnw", "ಕನ್ನಡ", "Kannada"), ("nuwi", "ನುಡಿ", "Nudi"), ("krfnAqk", "ಕರ್ನಾಟಕ", "Karnataka")])}
            <p><a href="/how-to-type-in-nudi-kannada/">How to type in Nudi →</a> · <a href="/learn-nudi-kannada-typing/">Lessons →</a></p>
        </section>
{try_box()}
        <section>
            <h2>Nudi versions</h2>
            <div class="table-scroll"><table class="examples"><thead><tr><th>Version</th><th>Text format</th><th>Notes</th></tr></thead><tbody>
                <tr><td>Nudi 4.0 and older</td><td>ASCII (font-based)</td><td>Needs Nudi fonts such as Nudi 01 e to display; text breaks on other devices.</td></tr>
                <tr><td>Nudi 5.0</td><td>ASCII and Unicode</td><td>Can type in either mode – choose Unicode for documents you share.</td></tr>
                <tr><td>Nudi 6.0 / 6.1</td><td>Unicode</td><td>Standard Unicode Kannada that works everywhere.</td></tr>
            </tbody></table></div>
            <p>All versions use the same Nudi keyboard layout, so typists can move between them without relearning. Old files can be moved between formats with the <a href="/nudi-to-unicode/">Nudi to Unicode</a> and <a href="/unicode-to-nudi/">Unicode to Nudi</a> converters.</p>
        </section>

        <section>
            <h2>Nudi fonts: ASCII vs Unicode</h2>
            <p><strong>Nudi ASCII fonts</strong> – Nudi 01 e, Nudi 01 k, Nudi 02 e, Nudi 05 e, Nudi Akshara and others – draw Kannada shapes in place of Latin characters. Text typed with them is stored as characters like <code>PÀ£ÀßqÀ</code> and is readable only where the same font is installed.</p>
            <p><strong>Unicode Kannada fonts</strong> – NudiParijatha, Nirmala UI, Tunga, Noto Sans Kannada and others – display standard Unicode Kannada, which every modern computer and phone understands. Use Unicode for anything you send, publish or archive.</p>
        </section>

        <section>
            <h2>Nudi on your computer and phone</h2>
            <p>KAGAPA distributes its own Nudi software on <a href="https://kagapa.com/" rel="noopener">kagapa.com</a>. Kannada Nudi Editor – developed by Codegres with guidance from KAGAPA – offers the same Nudi keyboard as a free app:</p>
            <ul class="features">
                <li><a href="/">Web editor</a> – any browser, saves Word files.</li>
                <li><a href="{STORE_WINDOWS}">Windows</a> and <a href="{STORE_SNAP}">Linux</a> – <kbd>F9</kbd> Global Mode types Kannada in every program.</li>
                <li><a href="{STORE_APPLE}">Mac, iPhone and iPad</a>, and <a href="{STORE_PLAY}">Android keyboard</a>.</li>
            </ul>
        </section>

        <section>
            <h2>Nudi keyboard chart</h2>
            {letter_chart()}
        </section>
{related([("/kannada-nudi-typing-letters-in-english/", "Nudi letters and kagunita in English"), ("/nudi-kannada-typing-in-ms-word/", "Nudi typing in MS Word"), ("/kannada-nudi-app-for-pc/", "Kannada Nudi app for PC"), ("/english-to-kannada-typing/", "English to Kannada phonetic typing")])}""",
    "faqs": [
        ("What is Nudi?", "Nudi is the Kannada typing software and keyboard layout from Kannada Ganaka Parishat (KAGAPA), adopted as the standard for Kannada computing in Karnataka government offices."),
        ("Is Nudi free?", "Yes. KAGAPA's Nudi software is free, and so is Kannada Nudi Editor on the web, Windows, Mac, Linux, Android and iPhone."),
        ("What is the difference between Nudi and Unicode?", "Old Nudi (4.0) stores Kannada as Latin characters drawn by a special font (ASCII). Unicode stores real Kannada characters that work everywhere. Nudi 6.x types in Unicode."),
        ("How do I convert old Nudi files?", "Use the <a href=\"/nudi-to-unicode/\">Nudi to Unicode converter</a> for text, Word, Excel and PDF files, or the <a href=\"/unicode-to-nudi/\">Unicode to Nudi converter</a> for the reverse."),
        ("Can I type Nudi without installing anything?", "Yes. The <a href=\"/\">online editor</a> has the Nudi keyboard built in and runs in any browser."),
    ],
}

PAGES = [english_to_kannada, nudi_hub]
