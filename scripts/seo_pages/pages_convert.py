"""Main converter pages: /nudi-to-unicode/ and /unicode-to-nudi/ (text + Word, Excel, PDF, txt)."""
from common import related
from pages_tools import A2U_SAMPLE, U2A_SAMPLE, TOOL_SCRIPTS, doc_tool, tool

FORMATS_A2U = """<div class="table-scroll"><table class="examples"><thead><tr><th>File</th><th>What you get</th></tr></thead><tbody>
                <tr><td>Word (.docx)</td><td>The same document in Unicode. Only text in Nudi fonts (Nudi 01 e, Nudi 01 k, Nudi Akshara…) is converted and switched to the Unicode font Nirmala UI; English text, headings, bold, tables, headers and footers are kept.</td></tr>
                <tr><td>Excel (.xlsx)</td><td>The same workbook in Unicode. Cells in Nudi fonts are converted and their font is changed to Nirmala UI; numbers, formulas and formatting are kept.</td></tr>
                <tr><td>PDF (.pdf)</td><td>The text is read from the PDF, converted and given to you as a new Word (.docx) or .txt file, or saved as a new PDF. Images and page layout are not kept. Scanned PDFs need the <a href="/scan/">Kannada scanner (OCR)</a>.</td></tr>
                <tr><td>Text (.txt)</td><td>A UTF-8 Unicode text file. ANSI (Windows-1252) Nudi text files are detected automatically.</td></tr>
            </tbody></table></div>"""

FORMATS_U2A = """<div class="table-scroll"><table class="examples"><thead><tr><th>File</th><th>What you get</th></tr></thead><tbody>
                <tr><td>Word (.docx)</td><td>The same document with every Kannada word turned into Nudi ASCII and set in the <em>Nudi 01 e</em> font. English text keeps its font; bold, sizes, tables and layout are kept.</td></tr>
                <tr><td>Excel (.xlsx)</td><td>The same workbook with Kannada cell text in Nudi ASCII, shown in <em>Nudi 01 e</em>. English text in the same cell keeps its font.</td></tr>
                <tr><td>PDF (.pdf)</td><td>The text is read from the PDF, converted, and given to you as a Word (.docx) file with the Nudi font, a .txt file, or a new PDF. Kannada text extraction from PDFs is not always exact – check the result.</td></tr>
                <tr><td>Text (.txt)</td><td>An ANSI (Windows-1252) text file, the format old Nudi software and DTP programs expect.</td></tr>
            </tbody></table></div>"""

nudi_to_unicode = {
    "slug": "nudi-to-unicode",
    "title": "Nudi to Unicode Converter Online – Text, Word, Excel & PDF Files",
    "description": "Free Nudi to Unicode converter online. Convert old Nudi (ASCII) Kannada text, Word (.docx), Excel (.xlsx), PDF and .txt files to Unicode Kannada – formatting kept, nothing uploaded.",
    "crumb": "Nudi to Unicode Converter",
    "h1": "Nudi to Unicode Converter Online",
    "tagline": "ನುಡಿ (ASCII) ಪಠ್ಯ ಮತ್ತು ಕಡತಗಳನ್ನು ಯೂನಿಕೋಡ್‌ಗೆ ಪರಿವರ್ತಿಸಿ",
    "lead": "Paste Nudi text or drop a Word, Excel, PDF or text file. Old Nudi Kannada – the kind that turns into <code>PÀ£ÀßqÀ</code> on other computers – becomes standard Unicode <span lang=\"kn\">ಕನ್ನಡ</span> that works in Word, email, WhatsApp, websites and search.",
    "app": "Nudi to Unicode Converter",
    "hero_cta": "",
    "scripts": TOOL_SCRIPTS,
    "howto": ("Convert a Nudi document to Unicode", [
        "Open the Nudi to Unicode converter at nudiweb.com/nudi-to-unicode/.",
        "Drop your .docx, .xlsx, .pdf or .txt file on Convert a file, or click Choose files.",
        "Wait a moment while the file is converted in your browser.",
        "Click Download to save the Unicode version of the file.",
    ]),
    "body": f"""
{tool("a2u", A2U_SAMPLE)}
{doc_tool("a2u")}
        <section>
            <h2>How to convert Nudi to Unicode</h2>
            <h3>Text</h3>
            <ol class="steps">
                <li>Copy the Kannada text from your old document (<kbd>Ctrl</kbd>+<kbd>C</kbd>) and paste it in the left box.</li>
                <li>The Unicode Kannada appears on the right as you type. Click <strong>Copy</strong> or <strong>Download .txt</strong>.</li>
                <li>If the text mixes English and Kannada, tick <strong>Keep English words unchanged</strong>.</li>
            </ol>
            <h3>Word, Excel, PDF and text files</h3>
            <ol class="steps">
                <li>Drop one or more files on <strong>Convert a file</strong>, or click <strong>Choose files</strong>.</li>
                <li>Each file is converted in a few seconds. Click <strong>Download</strong> to save the Unicode version – the original file is not changed.</li>
            </ol>
        </section>

        <section>
            <h2>What happens to each file type</h2>
            {FORMATS_A2U}
        </section>

        <section>
            <h2>Why convert Nudi to Unicode?</h2>
            <p>Nudi 4.0 and other old Kannada software stored each letter as a Latin character (À, Á, ª, £ …) and needed a Nudi font to draw it as Kannada. On a computer or phone without that font the text shows as gibberish, it cannot be searched or spell-checked, and it breaks when pasted into email or a website. Unicode gives every Kannada letter its own standard code, so it displays correctly everywhere.</p>
            <div class="table-scroll"><table class="examples"><thead><tr><th>Nudi (ASCII)</th><th>Unicode</th></tr></thead><tbody>
                <tr><td><code>PÀ£ÀßqÀ</code></td><td lang="kn">ಕನ್ನಡ</td></tr>
                <tr><td><code>PÀ£ÁðlPÀ ¸ÀPÁðgÀ</code></td><td lang="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ</td></tr>
                <tr><td><code>£ÀªÀÄ¸ÁÌgÀ</code></td><td lang="kn">ನಮಸ್ಕಾರ</td></tr>
            </tbody></table></div>
        </section>

        <section>
            <h2>Private and free</h2>
            <p>Everything runs in your browser. Text and files are never uploaded to a server, so the converter is safe for office, legal and government documents. There are no limits and no sign-up. To edit the converted text, open the .docx in Word or in the <a href="/">Kannada Nudi Editor</a>.</p>
        </section>
{related([("/unicode-to-nudi/", "Reverse: Unicode to Nudi converter"), ("/nudi-ascii-to-unicode/", "What is Nudi ASCII?"), ("/nudi/", "Nudi software, fonts and versions explained"), ("/nudi-kannada-typing-in-ms-word/", "Nudi Kannada typing in MS Word")])}""",
    "faqs": [
        ("How do I convert Nudi to Unicode online?", "Paste Nudi text into the left box on this page, or drop a .docx, .xlsx, .pdf or .txt file on “Convert a file”. The Unicode version appears instantly and can be copied or downloaded."),
        ("Can I convert a Nudi Word document to Unicode without losing formatting?", "Yes. Word files are converted in place: only text in Nudi fonts changes, and headings, bold, tables, headers and footers stay as they were."),
        ("Can I convert a Nudi Excel sheet to Unicode?", "Yes. Drop the .xlsx file on “Convert a file”. Cells in Nudi fonts are converted and switched to a Unicode font; numbers and formulas are not touched. Save old .xls files as .xlsx in Excel first."),
        ("Can I convert a Nudi PDF to Unicode?", "Yes, if the PDF contains text (not a scan). The text is extracted, converted and saved as a new Word or text file, or a new PDF. For scanned pages use the <a href=\"/scan/\">Kannada scanner</a>."),
        ("Which Nudi fonts are supported?", "Nudi 01 e, Nudi 01 k, Nudi 02 e, Nudi 05 e, Nudi 10 e, Nudi Akshara and other Nudi ASCII fonts. Baraha ANSI text uses a closely related encoding and usually converts too."),
        ("Are my files uploaded?", "No. Conversion runs entirely in your browser; files never leave your computer."),
    ],
}

unicode_to_nudi = {
    "slug": "unicode-to-nudi",
    "title": "Unicode to Nudi Converter Online – Text, Word, Excel & PDF Files",
    "description": "Free Unicode to Nudi converter online. Turn Unicode Kannada text, Word, Excel, PDF and .txt files into Nudi ASCII for Nudi 01 e fonts, PageMaker, CorelDRAW and old DTP software.",
    "crumb": "Unicode to Nudi Converter",
    "h1": "Unicode to Nudi Converter Online",
    "tagline": "ಯೂನಿಕೋಡ್ ಕನ್ನಡ ಪಠ್ಯ ಮತ್ತು ಕಡತಗಳನ್ನು ನುಡಿ (ASCII) ರೂಪಕ್ಕೆ ಪರಿವರ್ತಿಸಿ",
    "lead": "Need Kannada in the old Nudi format for a printing press, PageMaker, CorelDRAW or an office template? Paste Unicode Kannada or drop a Word, Excel, PDF or text file, and get Nudi ASCII text set in the <em>Nudi 01 e</em> font.",
    "app": "Unicode to Nudi Converter",
    "hero_cta": "",
    "scripts": TOOL_SCRIPTS,
    "howto": ("Convert a Unicode Kannada document to Nudi", [
        "Open the Unicode to Nudi converter at nudiweb.com/unicode-to-nudi/.",
        "Drop your .docx, .xlsx, .pdf or .txt file on Convert a file, or click Choose files.",
        "Wait a moment while the file is converted in your browser.",
        "Click Download. Make sure the Nudi 01 e font is installed on the computer that opens the file.",
    ]),
    "body": f"""
{tool("u2a", U2A_SAMPLE)}
{doc_tool("u2a")}
        <section>
            <h2>How to convert Unicode to Nudi</h2>
            <h3>Text</h3>
            <ol class="steps">
                <li>Paste or type Unicode Kannada in the left box – from Nudi 6, Word, a website, WhatsApp or this site's <a href="/">editor</a>.</li>
                <li>Click <strong>Copy</strong> under the right box and paste into your program.</li>
                <li>Select the pasted text and set its font to <strong>Nudi 01 e</strong> (or another Nudi ASCII font). It now shows as Kannada.</li>
            </ol>
            <h3>Word, Excel, PDF and text files</h3>
            <ol class="steps">
                <li>Drop the files on <strong>Convert a file</strong>, or click <strong>Choose files</strong>.</li>
                <li>Click <strong>Download</strong>. In Word and Excel files the Kannada is already set in Nudi 01 e – no need to change fonts.</li>
            </ol>
            <p>The converted text looks like <code>PÀ£ÀßqÀ</code> on a computer without a Nudi font – that is how the Nudi format stores Kannada.</p>
        </section>

        <section>
            <h2>What happens to each file type</h2>
            {FORMATS_U2A}
        </section>

        <section>
            <h2>When do you need Nudi instead of Unicode?</h2>
            <ul class="features">
                <li>DTP and design programs that do not shape Unicode Kannada correctly, such as PageMaker and older CorelDRAW and Photoshop versions.</li>
                <li>Printing presses and offices whose templates and workflows still use Nudi fonts.</li>
                <li>Adding text to old Nudi 4.0 documents so the whole document uses one format.</li>
            </ul>
            <p>For everything else – email, websites, phones, new Word files – keep Unicode. You can always convert back with the <a href="/nudi-to-unicode/">Nudi to Unicode converter</a>.</p>
        </section>
{related([("/nudi-to-unicode/", "Reverse: Nudi to Unicode converter"), ("/nudi-6-to-nudi-4-converter/", "Nudi 6.0 to Nudi 4.0 explained"), ("/nudi/", "Nudi software, fonts and versions explained"), ("/nudi-kannada-typing-in-ms-word/", "Nudi Kannada typing in MS Word")])}""",
    "faqs": [
        ("How do I convert Unicode Kannada to Nudi?", "Paste the text into the left box and copy the result on the right, or drop a Word, Excel, PDF or text file on “Convert a file” and download the Nudi version."),
        ("Which font should I use for the converted text?", "Nudi 01 e, or any other Nudi ASCII font (Nudi 01 k, Nudi 02 e, Nudi 05 e…). Converted Word and Excel files already use Nudi 01 e."),
        ("Can I convert a Unicode Word document to Nudi and keep the formatting?", "Yes. Each Kannada word is converted and set in Nudi 01 e; English text keeps its own font, and bold, sizes, tables and layout are kept."),
        ("Why does the converted text look like English letters?", "Nudi stores Kannada as Latin characters and needs a Nudi font to show them as Kannada. Install and apply a Nudi font such as Nudi 01 e."),
        ("Can I convert a Unicode PDF to Nudi?", "Yes, for PDFs that contain text. The text is extracted into a new Word or text file in Nudi format. Kannada text inside PDFs is sometimes stored imperfectly, so check the result."),
        ("Are my files uploaded?", "No. The conversion runs in your browser."),
    ],
}

PAGES = [nudi_to_unicode, unicode_to_nudi]
