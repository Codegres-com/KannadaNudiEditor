"""Kannada document scanner (OCR) page: /scan/."""
from common import related

SCANNER = """<section class="scanner" aria-label="Kannada document scanner">
            <div class="scan-drop" data-drop>
                <p class="scan-drop-title">Drop photos, scans or PDFs of Kannada pages here</p>
                <p class="hint">or paste an image (<kbd>Ctrl</kbd>+<kbd>V</kbd>) – JPG, PNG, WebP</p>
                <div class="tool-actions scan-add">
                    <label class="btn btn-small file-btn">Choose images or PDF<input type="file" accept="image/*,application/pdf,.pdf" multiple data-file hidden /></label>
                    <button type="button" class="btn btn-small btn-outline" data-action="camera">Use camera</button>
                    <label class="btn btn-small btn-outline file-btn scan-phone-cam">Take photo<input type="file" accept="image/*" capture="environment" data-camera-input hidden /></label>
                </div>
                <ol class="scan-pages" data-pages aria-label="Pages to scan"></ol>
            </div>
            <div class="scan-cam" data-cam hidden>
                <video playsinline muted aria-label="Camera preview"></video>
                <div class="tool-actions">
                    <button type="button" class="btn btn-small" data-action="capture">Capture page</button>
                    <button type="button" class="btn btn-small btn-outline" data-action="close-camera">Close camera</button>
                </div>
                <p class="hint">Hold the page flat, fill the frame and avoid shadows and glare.</p>
            </div>
            <div class="tool-options">
                <label class="opt">Text
                    <select data-type>
                        <option value="printed">Printed</option>
                        <option value="handwritten">Handwritten (beta)</option>
                    </select></label>
                <label class="opt">Language
                    <select data-lang>
                        <option value="kan">Kannada</option>
                        <option value="kan+eng">Kannada + English</option>
                    </select></label>
                <label class="opt"><input type="checkbox" data-enhance checked /> Clean up photo (shadows, contrast)</label>
                <label class="opt"><input type="checkbox" data-join /> Join lines into paragraphs</label>
                <label class="opt"><input type="checkbox" data-columns /> Multi-column page (newspaper)</label>
            </div>
            <div class="tool-actions scan-run">
                <button type="button" class="btn" data-action="run" disabled>Scan text</button>
                <button type="button" class="btn btn-outline" data-action="cancel" hidden>Stop</button>
                <button type="button" class="btn btn-small btn-outline" data-action="clear-pages">Remove all pages</button>
            </div>
            <progress class="scan-progress" data-progress max="1" value="0" hidden></progress>
            <p class="tool-status" data-status role="status" aria-live="polite"></p>
            <div class="tool-pane">
                <label for="scan-out">Scanned Kannada text (you can edit it)</label>
                <textarea id="scan-out" data-out lang="kn" rows="12" spellcheck="false" placeholder="Recognised text appears here"></textarea>
                <div class="tool-actions">
                    <button type="button" class="btn btn-small" data-action="copy">Copy</button>
                    <button type="button" class="btn btn-small btn-outline" data-action="download">Download .txt</button>
                    <button type="button" class="btn btn-small btn-outline" data-action="clear-text">Clear</button>
                </div>
            </div>
            <noscript><p>The scanner needs JavaScript.</p></noscript>
        </section>"""

scan = {
    "slug": "scan",
    "title": "Kannada Document Scanner – Kannada OCR, Image & PDF to Text Online",
    "description": "Scan Kannada documents, PDFs, books, printed pages and handwritten notes to editable Unicode text. Free Kannada OCR that runs in your browser – photos, scans and PDFs never leave your device.",
    "crumb": "Kannada Document Scanner (OCR)",
    "h1": "Kannada Document Scanner (OCR)",
    "tagline": "ಕನ್ನಡ ದಾಖಲೆಗಳನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ಪಠ್ಯವಾಗಿ ಪಡೆಯಿರಿ",
    "lead": "Turn a photo, scan or PDF of a printed Kannada page – a book, newspaper, circular or old letter – into editable <strong>Unicode Kannada text</strong>. Neatly handwritten Kannada can be read too (beta). The OCR models run inside your browser, so your documents are never uploaded.",
    "app": "Kannada Document Scanner",
    "hero_cta": "",
    "scripts": ["/lib/tesseract/tesseract.min.js", "/js/ocrScanner.js"],
    "howto": ("How to convert a Kannada image to text", [
        "Click Choose images or PDF, Use camera or Take photo, or drop or paste images or PDF files of the Kannada pages.",
        "Rotate any page that is sideways and put the pages in order.",
        "Click Scan text. The Kannada OCR model reads each page in your browser.",
        "Check the text, fix any mistakes, then Copy it or Download .txt.",
    ]),
    "body": f"""
{SCANNER}
        <section>
            <h2>How to convert a Kannada image to text</h2>
            <ol class="steps">
                <li>Click <strong>Choose images or PDF</strong>, <strong>Use camera</strong> or <strong>Take photo</strong> – or drop or paste images or PDF files of your Kannada pages. Every page of a PDF is added.</li>
                <li>Rotate any sideways page (⟲ ⟳) and put the pages in order.</li>
                <li>Click <strong>Scan text</strong>. The first scan downloads the Kannada OCR model (about 2 MB); after that it is cached.</li>
                <li>Check the text, correct any mistakes, then <strong>Copy</strong> it or <strong>Download .txt</strong>. Paste it into the <a href="/">Kannada Nudi Editor</a> to format it and save as Word.</li>
            </ol>
        </section>

        <section>
            <h2>Tips for the best results</h2>
            <ul class="features">
                <li>Printed text gives the best results. For handwriting, choose <strong>Text: Handwritten (beta)</strong> – see the tips below.</li>
                <li>For PDFs, remove pages you don't need (✕) before scanning – each page takes a second or two.</li>
                <li>Photograph the page flat and straight, filling the frame, in even daylight without shadows or glare.</li>
                <li>Higher resolution helps: a 300 dpi scan or a sharp phone photo works far better than a blurry screenshot.</li>
                <li>Pick <strong>Kannada + English</strong> when the page mixes both scripts.</li>
                <li>Turn off <strong>Clean up photo</strong> for clean digital scans or screenshots if the result looks worse.</li>
                <li>Tick <strong>Join lines into paragraphs</strong> to remove the line breaks of the printed column.</li>
                <li>Tick <strong>Multi-column page</strong> only for newspapers and other pages with side-by-side columns; for ordinary pages it is more accurate off.</li>
            </ul>
        </section>

        <section>
            <h2>Reading handwritten Kannada (beta)</h2>
            <p>Choose <strong>Text: Handwritten (beta)</strong> before scanning. The handwriting reader finds the lines and words on the page, recognises each akshara – including ottaksharas written below the line, ಂ and ಃ – and joins them into Unicode words and sentences. It works best with:</p>
            <ul class="features">
                <li>Dark pen on plain white paper (no ruled lines), photographed straight and in good light.</li>
                <li>Neat, separate aksharas – leave a small gap between letters and a clear gap between words.</li>
                <li>Ottaksharas written under their letter, not touching the next line.</li>
                <li>Short notes and forms rather than joined, fast handwriting, which is still hard to read.</li>
            </ul>
            <p>Handwriting differs a lot between people, so always check the result and correct it.</p>
        </section>

        <section>
            <h2>Private by design</h2>
            <p>The scanner uses the open-source <a href="https://github.com/tesseract-ocr/tesseract" rel="noopener">Tesseract</a> OCR engine and its Kannada model, compiled to WebAssembly and running entirely on your device. Handwriting is read by a small neural network that also runs in the page. PDFs are opened with <a href="https://mozilla.github.io/pdf.js/" rel="noopener">PDF.js</a>, also in the browser. Images and PDFs are never uploaded, so it is safe for office, legal and government papers.</p>
        </section>
{related([("/", "Edit and format the text in the Kannada Nudi Editor"), ("/nudi-ascii-to-unicode/", "Convert old Nudi (ASCII) text to Unicode"), ("/kannada-speech-to-text/", "Kannada speech to text")])}""",
    "faqs": [
        ("How do I convert a Kannada image to text?", "Add the image or PDF on this page (choose, drop, paste or use your camera) and click Scan text. The recognised Unicode Kannada appears below, ready to copy or download."),
        ("Is the Kannada OCR free?", "Yes. It is free with no sign-up and no page limit."),
        ("Are my documents uploaded?", "No. The OCR model runs in your browser; images never leave your device."),
        ("Can it read handwritten Kannada?", "Yes, in beta. Choose Text: Handwritten (beta). It reads neat handwriting with separate letters and clear word gaps best; joined or very fast handwriting is still hard, so check the result."),
        ("Can I scan a Kannada PDF?", "Yes. Choose or drop the PDF and every page is added; remove the ones you don't need, then click Scan text. Scanned PDFs and PDFs whose Kannada text copies as gibberish both work, because each page is read as an image. Password-protected PDFs must be saved without a password first."),
        ("Why are some letters wrong?", "Blur, shadows, skew, small print and decorative fonts reduce accuracy. Retake the photo straight and sharp, or try with Clean up photo turned on or off. Always proofread the result."),
        ("Does it work on my phone?", "Yes. Use Take photo to capture pages with the phone camera, then scan."),
    ],
}

PAGES = [scan]
