/*
 * Kannada document scanner for /scan/: <section class="scanner">.
 * Photos / scans / camera frames -> Unicode Kannada text with Tesseract OCR (LSTM, kan + eng models).
 * Library: /lib/tesseract/ (tesseract.js 7 + core 7), models: /models/tesseract/*.traineddata.gz.
 * Handwriting mode: /js/kannadaHandwriting.js (akshara classifier + line/word segmentation),
 * model: /models/kannada-handwriting/ — both loaded only when that mode is first used.
 * Everything runs in the browser; images are never uploaded.
 */
(function () {
    'use strict';

    const LIB = '/lib/tesseract/';
    const MODELS = '/models/tesseract';
    const MAX_SIDE = 3500;   // longest side sent to OCR (px)
    const MIN_WIDTH = 1400;  // narrower pages are upscaled to roughly this width
    const HW_SCRIPT = '/js/kannadaHandwriting.js';
    const HW_MODEL = '/models/kannada-handwriting/';
    const HW_MAX_SIDE = 2600;  // handwriting: strokes are thick, a smaller image is enough and faster

    // Kannada combining marks (vowel signs, anusvara, visarga, halant, nukta…).
    const KN_MARKS = 'ಁ-ಃ಼ಾ-ೄೆ-ೈೊ-್ೕೖೢೣ';
    const SPACE_BEFORE_MARK = new RegExp(`[ \\t]+([${KN_MARKS}])`, 'g');

    function init(tool) {
        const $ = sel => tool.querySelector(sel);
        const drop = $('[data-drop]');
        const fileInput = $('[data-file]');
        const cameraInput = $('[data-camera-input]');
        const pagesEl = $('[data-pages]');
        const langSel = $('[data-lang]');
        const typeSel = $('[data-type]');
        const enhance = $('[data-enhance]');
        const joinLines = $('[data-join]');
        const columns = $('[data-columns]');
        const runBtn = $('[data-action="run"]');
        const cancelBtn = $('[data-action="cancel"]');
        const progress = $('[data-progress]');
        const output = $('[data-out]');
        const status = $('[data-status]');
        const camBox = $('[data-cam]');
        const video = $('[data-cam] video');

        /**
         * Image pages carry their file in `blob`; PDF pages carry the open pdf.js document and page number
         * and are rendered at OCR resolution only when scanned. `url` is the thumbnail.
         * @type {{id:number, blob?:Blob, pdf?:any, pageNo?:number, url:string, name:string, rotation:number}[]}
         */
        let pages = [];
        let adding = Promise.resolve();
        let nextId = 1;
        let worker = null;
        let workerLangs = '';
        let busy = false;
        let cancelled = false;
        let stream = null;
        let progressBase = 0, progressSpan = 1;
        let hwModel = null;
        let abort = null;
        const handwritten = () => typeSel && typeSel.value === 'handwritten';

        function say(msg) { status.textContent = msg; }

        function setProgress(v) {
            if (v == null) { progress.hidden = true; return; }
            progress.hidden = false;
            progress.value = Math.max(0, Math.min(1, v));
        }

        function setBusy(b) {
            busy = b;
            runBtn.disabled = b || !pages.length;
            cancelBtn.hidden = !b;
            tool.classList.toggle('is-busy', b);
        }

        // ---------------------------------------------------------------- pages
        const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');

        /** Adds files in the order given; queued so that drops/pastes made while a PDF loads stay in order. */
        function addFiles(files) {
            files = [...files];
            adding = adding.then(() => addFilesNow(files)).catch(err => say('Could not add the file: ' + err.message));
            return adding;
        }

        async function addFilesNow(files) {
            let added = 0;
            const skipped = [];
            for (const f of files) {
                if (!f) continue;
                if (isPdf(f)) {
                    const n = await addPdf(f);
                    if (n > 0) added += n;
                    else if (n < 0) return; // error already shown
                    else skipped.push(f.name);
                    continue;
                }
                if (!/^image\//.test(f.type) || /heic|heif/i.test(f.type)) { skipped.push(f.name || 'file'); continue; }
                pages.push({ id: nextId++, blob: f, url: URL.createObjectURL(f), name: f.name || 'image', rotation: 0 });
                added++;
                renderPages();
            }
            renderPages();
            if (skipped.length) say(`Skipped ${skipped.join(', ')} – use PDF or JPG, PNG, WebP, BMP, GIF images (HEIC is not supported; export it as JPG).`);
            else if (added) say(`${pages.length} page(s) ready. Click “Scan text” to read them.`);
        }

        // ------------------------------------------------------------------ PDF
        const PDFJS = '/lib/pdfjs/';
        let pdfjsLib = null;
        async function loadPdfjs() {
            if (!pdfjsLib) {
                pdfjsLib = await import(PDFJS + 'pdf.min.mjs');
                pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
            }
            return pdfjsLib;
        }

        async function addPdf(file) {
            say(`Opening ${file.name}…`);
            let pdf;
            try {
                const lib = await loadPdfjs();
                pdf = await lib.getDocument({
                    data: new Uint8Array(await file.arrayBuffer()),
                    cMapUrl: PDFJS + 'cmaps/', cMapPacked: true,
                    standardFontDataUrl: PDFJS + 'standard_fonts/',
                    wasmUrl: PDFJS + 'wasm/', iccUrl: PDFJS + 'iccs/',
                }).promise;
            } catch (err) {
                say(err && err.name === 'PasswordException'
                    ? `${file.name} is password-protected. Open it, print it to a new PDF without a password, and add that.`
                    : `Could not open ${file.name}: ${err && err.message ? err.message : err}`);
                return -1; // reported already
            }
            const base = file.name.replace(/\.pdf$/i, '');
            for (let n = 1; n <= pdf.numPages; n++) {
                say(`Opening ${file.name} – page ${n} of ${pdf.numPages}…`);
                const canvas = await renderPdfPage(pdf, n, 360);
                const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.8));
                pages.push({ id: nextId++, pdf, pageNo: n, url: URL.createObjectURL(blob), name: `${base} p.${n}`, rotation: 0 });
                if (n % 4 === 0 || n === pdf.numPages) renderPages();
            }
            return pdf.numPages;
        }

        /** Renders a PDF page to a white canvas; `width` in px (thumbnail) or `dpi` for OCR. */
        async function renderPdfPage(pdf, n, width, dpi) {
            const page = await pdf.getPage(n);
            const base = page.getViewport({ scale: 1 });
            let scale = width ? width / base.width : dpi / 72;
            scale = Math.min(scale, MAX_SIDE / Math.max(base.width, base.height));
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            page.cleanup();
            return canvas;
        }

        function closePdf(pdf) {
            try {
                const task = pdf.loadingTask || pdf;
                Promise.resolve(task.destroy && task.destroy()).catch(() => { });
            } catch { /* already closed */ }
        }

        function releasePage(p) {
            URL.revokeObjectURL(p.url);
            if (p.pdf && !pages.some(q => q !== p && q.pdf === p.pdf)) closePdf(p.pdf);
        }

        function renderPages() {
            pagesEl.innerHTML = '';
            pages.forEach((p, i) => {
                const li = document.createElement('li');
                li.className = 'scan-page';
                li.innerHTML =
                    `<div class="scan-thumb"><img alt="Page ${i + 1}" style="transform:rotate(${p.rotation}deg)" /></div>` +
                    `<div class="scan-page-bar"><span title="${p.name.replace(/[&"<>]/g, c => '&#' + c.charCodeAt(0) + ';')}">Page ${i + 1}${p.pdf ? ' · PDF' : ''}</span>` +
                    `<button type="button" data-rot="-90" data-id="${p.id}" title="Rotate left" aria-label="Rotate page ${i + 1} left">⟲</button>` +
                    `<button type="button" data-rot="90" data-id="${p.id}" title="Rotate right" aria-label="Rotate page ${i + 1} right">⟳</button>` +
                    (i > 0 ? `<button type="button" data-up="${p.id}" title="Move earlier" aria-label="Move page ${i + 1} earlier">↑</button>` : '') +
                    `<button type="button" data-del="${p.id}" title="Remove" aria-label="Remove page ${i + 1}">✕</button></div>`;
                li.querySelector('img').src = p.url;
                pagesEl.appendChild(li);
            });
            drop.classList.toggle('has-pages', pages.length > 0);
            runBtn.disabled = busy || !pages.length;
        }

        pagesEl.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b || busy) return;
            const id = +(b.dataset.id || b.dataset.del || b.dataset.up);
            const idx = pages.findIndex(p => p.id === id);
            if (idx < 0) return;
            if (b.dataset.rot) pages[idx].rotation = (pages[idx].rotation + +b.dataset.rot + 360) % 360;
            else if (b.dataset.del) { releasePage(pages[idx]); pages.splice(idx, 1); }
            else if (b.dataset.up && idx > 0) [pages[idx - 1], pages[idx]] = [pages[idx], pages[idx - 1]];
            renderPages();
        });

        fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
        cameraInput.addEventListener('change', () => { addFiles(cameraInput.files); cameraInput.value = ''; });

        ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.add('drag');
        }));
        ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.remove('drag');
        }));
        drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));

        document.addEventListener('paste', e => {
            if (e.target === output) return;
            const imgs = [...(e.clipboardData?.items || [])]
                .filter(it => it.kind === 'file' && it.type.startsWith('image/'))
                .map(it => it.getAsFile());
            if (imgs.length) { e.preventDefault(); addFiles(imgs); }
        });

        // --------------------------------------------------------------- camera
        async function openCamera() {
            if (!navigator.mediaDevices?.getUserMedia) { cameraInput.click(); return; }
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
                    audio: false
                });
            } catch (err) {
                say('Could not open the camera (' + (err.name || err.message) + '). You can still choose a photo instead.');
                return;
            }
            video.srcObject = stream;
            camBox.hidden = false;
            await video.play().catch(() => { });
            camBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }

        function closeCamera() {
            if (stream) stream.getTracks().forEach(t => t.stop());
            stream = null;
            video.srcObject = null;
            camBox.hidden = true;
        }

        function capture() {
            if (!video.videoWidth) return;
            const c = document.createElement('canvas');
            c.width = video.videoWidth;
            c.height = video.videoHeight;
            c.getContext('2d').drawImage(video, 0, 0);
            c.toBlob(b => {
                if (!b) return;
                addFiles([new File([b], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })]);
                say(`Captured page ${pages.length}. Capture more pages, or close the camera and click “Scan text”.`);
            }, 'image/jpeg', 0.95);
        }

        // ------------------------------------------------------- preprocessing
        async function loadBitmap(blob) {
            if (window.createImageBitmap) {
                try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
            }
            const url = URL.createObjectURL(blob);
            try {
                const img = new Image();
                img.src = url;
                await img.decode();
                return img;
            } finally { URL.revokeObjectURL(url); }
        }

        /** Rotate, rescale and (optionally) clean up a page; returns a canvas for Tesseract. */
        async function prepare(page, maxSide) {
            maxSide = maxSide || MAX_SIDE;
            // PDF pages: render at 300 dpi (capped by MAX_SIDE), the resolution Tesseract is tuned for.
            const bmp = page.pdf ? await renderPdfPage(page.pdf, page.pageNo, 0, 300) : await loadBitmap(page.blob);
            const w0 = bmp.width, h0 = bmp.height;
            const swap = page.rotation % 180 !== 0;
            const outW = swap ? h0 : w0;
            let scale = Math.min(1, maxSide / Math.max(w0, h0));
            if (outW < MIN_WIDTH) scale = Math.min(MIN_WIDTH / outW, 2.5, maxSide / Math.max(w0, h0));
            const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
            const c = document.createElement('canvas');
            c.width = swap ? h : w;
            c.height = swap ? w : h;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.imageSmoothingQuality = 'high';
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.translate(c.width / 2, c.height / 2);
            ctx.rotate(page.rotation * Math.PI / 180);
            ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (bmp.close) bmp.close();
            if (enhance.checked) clean(ctx, c.width, c.height);
            return c;
        }

        /**
         * Greyscale + flattening of uneven lighting (phone photos with shadows) + contrast stretch.
         * Keeps grey levels: Tesseract's LSTM reads anti-aliased strokes better than hard black/white.
         */
        function clean(ctx, w, h) {
            const img = ctx.getImageData(0, 0, w, h);
            const d = img.data;
            const n = w * h;
            const g = new Float32Array(n);
            for (let i = 0, j = 0; j < n; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

            // Paper colour per grid cell: the brightest (sampled) row mean inside the cell.
            const cell = Math.max(16, Math.round(Math.min(w, h) / 40));
            const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
            const bg = new Float32Array(gw * gh);
            for (let gy = 0; gy < gh; gy++) {
                for (let gx = 0; gx < gw; gx++) {
                    let max = 0;
                    const y1 = Math.min(h, (gy + 1) * cell), x1 = Math.min(w, (gx + 1) * cell);
                    for (let y = gy * cell; y < y1; y += 2) {
                        let s = 0, k = 0;
                        for (let x = gx * cell; x < x1; x += 2) { s += g[y * w + x]; k++; }
                        if (k && s / k > max) max = s / k;
                    }
                    bg[gy * gw + gx] = max;
                }
            }
            // Smooth the grid (3x3) so cell edges don't show.
            const bg2 = new Float32Array(gw * gh);
            for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
                let s = 0, k = 0;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                    const yy = gy + dy, xx = gx + dx;
                    if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) { s += bg[yy * gw + xx]; k++; }
                }
                bg2[gy * gw + gx] = s / k;
            }

            // Divide by the (bilinear) background, then stretch levels.
            const hist = new Uint32Array(256);
            for (let y = 0; y < h; y++) {
                const fy = Math.min(gh - 1, Math.max(0, y / cell - 0.5));
                const y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
                for (let x = 0; x < w; x++) {
                    const fx = Math.min(gw - 1, Math.max(0, x / cell - 0.5));
                    const x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
                    const b = (bg2[y0 * gw + x0] * (1 - tx) + bg2[y0 * gw + x1] * tx) * (1 - ty) +
                              (bg2[y1 * gw + x0] * (1 - tx) + bg2[y1 * gw + x1] * tx) * ty;
                    const v = Math.min(255, (g[y * w + x] / Math.max(b, 1)) * 255);
                    g[y * w + x] = v;
                    hist[v | 0]++;
                }
            }
            let lo = 0, hi = 255, acc = 0;
            for (; lo < 254; lo++) { acc += hist[lo]; if (acc > n * 0.005) break; }
            acc = 0;
            for (; hi > lo + 1; hi--) { acc += hist[hi]; if (acc > n * 0.02) break; }
            // Sparse pages (a few lines on white) have <0.5% ink, which would put the black point at
            // paper level and amplify JPEG noise ~50x. Never stretch more than 255/150.
            lo = Math.max(0, Math.min(lo, hi - 150));
            const k = 255 / Math.max(1, hi - lo);
            for (let i = 0, j = 0; j < n; i += 4, j++) {
                const v = Math.max(0, Math.min(255, (g[j] - lo) * k));
                d[i] = d[i + 1] = d[i + 2] = v;
                d[i + 3] = 255;
            }
            ctx.putImageData(img, 0, 0);
        }

        // ------------------------------------------------------------------ OCR
        async function getWorker(langs) {
            if (worker && workerLangs === langs) return worker;
            if (worker) { await worker.terminate().catch(() => { }); worker = null; }
            say('Loading the Kannada OCR model (a few MB, only the first time)…');
            const w = await Tesseract.createWorker(langs.split('+'), Tesseract.OEM.LSTM_ONLY, {
                workerPath: LIB + 'worker.min.js',
                corePath: LIB,
                langPath: MODELS,
                gzip: true,
                workerBlobURL: false,
                logger: m => {
                    if (typeof m.progress !== 'number') return;
                    if (m.status === 'recognizing text') setProgress(progressBase + m.progress * progressSpan);
                    else if (/loading|initializ/.test(m.status)) setProgress(m.progress * 0.05);
                }
            });
            await w.setParameters({
                preserve_interword_spaces: '1',
                user_defined_dpi: '300'
            });
            worker = w;
            workerLangs = langs;
            return w;
        }

        /**
         * Rebuild the page text from Tesseract's layout, dropping "lines" that are really the
         * ottaksharas / vowel signs hanging below a Kannada line: Tesseract sometimes segments them
         * as a separate, short, low-confidence line (e.g. "ಸ ಬಿ ಆ" under "ಮತ್ತು ವಿಜ್ಞಾನ").
         */
        function pageText(data) {
            const blocks = data.blocks || [];
            const lines = blocks.flatMap(b => (b.paragraphs || []).flatMap(p => p.lines || []));
            if (!lines.length) return data.text || '';
            const heights = lines.map(l => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b);
            const median = heights[heights.length >> 1] || 1;
            const isJunk = l => {
                const h = l.bbox.y1 - l.bbox.y0;
                const letters = l.text.replace(/\s/g, '').length;
                return (l.confidence < 60 && h < median * 0.65) ||
                       (h < median * 0.45 && (letters <= 4 || l.confidence < 75));
            };
            return blocks.map(b => (b.paragraphs || [])
                .map(p => (p.lines || []).filter(l => !isJunk(l)).map(l => l.text.replace(/\s+$/, '')).join('\n'))
                .filter(Boolean).join('\n\n'))
                .filter(Boolean).join('\n\n');
        }

        function tidy(text) {
            let t = text.normalize('NFC')
                .replace(/\r/g, '')
                .replace(SPACE_BEFORE_MARK, '$1')                       // "ಕ ಾ" -> "ಕಾ"
                .replace(/್[ \t]+(?=[ಕ-ಹ])/g, '್')  // halant split from its ottakshara
                // Kannada digit zero "೦" read in place of the look-alike anusvara "ಂ" after a letter.
                .replace(/([ಅ-ಹಾ-ೌೞೠೡ])೦/g, '$1ಂ')
                .replace(/[ \t]+$/gm, '')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
            if (joinLines.checked) {
                t = t.split(/\n{2,}/)
                    .map(p => p.replace(/-\n(?=[a-z])/g, '').replace(/\s*\n\s*/g, ' '))
                    .join('\n\n');
            }
            return t;
        }

        // ---------------------------------------------------------- handwriting
        function loadScript(src) {
            return new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = src;
                s.onload = resolve;
                s.onerror = () => reject(new Error('Could not load ' + src));
                document.head.appendChild(s);
            });
        }

        async function getHandwritingModel() {
            if (hwModel) return hwModel;
            if (!window.KHW) await loadScript(HW_SCRIPT);
            hwModel = await window.KHW.loadModel(HW_MODEL);
            return hwModel;
        }

        async function runHandwriting() {
            cancelled = false;
            abort = new AbortController();
            setBusy(true);
            setProgress(0);
            const started = performance.now();
            const parts = [];
            try {
                say('Loading the handwriting reader…');
                const model = await getHandwritingModel();
                for (let i = 0; i < pages.length; i++) {
                    if (cancelled) break;
                    say(`Reading handwritten page ${i + 1} of ${pages.length}…`);
                    const base = i / pages.length, span = 1 / pages.length;
                    const canvas = await prepare(pages[i], HW_MAX_SIDE);
                    if (cancelled) break;
                    const res = await window.KHW.recognize(canvas, {
                        model, signal: abort.signal,
                        onProgress: f => { if (!cancelled) setProgress(base + span * f); },
                    });
                    const text = tidy(res.text);
                    parts.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${text}` : text);
                    output.value = parts.join('\n\n');
                }
                if (!cancelled) {
                    const secs = ((performance.now() - started) / 1000).toFixed(1);
                    const chars = output.value.replace(/\s/g, '').length;
                    say(chars
                        ? `Done – ${chars.toLocaleString()} characters from ${pages.length} page(s) in ${secs}s. Handwriting recognition is experimental: check the text and correct mistakes.`
                        : 'No handwriting found. Use dark ink on plain paper, a straight photo with good light, and separate letters.');
                }
            } catch (err) {
                if (!cancelled) {
                    console.error(err);
                    say('Handwriting recognition failed: ' + (err && err.message ? err.message : err));
                }
            } finally {
                abort = null;
                if (!cancelled) { setBusy(false); setProgress(null); }
            }
        }

        async function run() {
            if (busy || !pages.length) return;
            if (handwritten()) return runHandwriting();
            if (typeof Tesseract === 'undefined') { say('The OCR library did not load. Check your connection and reload the page.'); return; }
            cancelled = false;
            setBusy(true);
            setProgress(0);
            const started = performance.now();
            const parts = [];
            try {
                const w = await getWorker(langSel.value);
                // Single block (PSM 6) keeps ottaksharas with their line; Tesseract's automatic layout
                // (PSM 3) often splits the conjunct row off as a separate line ("ಕಡ್ಡಾಯ" -> "ಕಡಾಯ" + junk).
                // Automatic layout is only needed for multi-column pages such as newspapers.
                await w.setParameters({
                    tessedit_pageseg_mode: columns.checked ? Tesseract.PSM.AUTO : Tesseract.PSM.SINGLE_BLOCK
                });
                for (let i = 0; i < pages.length; i++) {
                    if (cancelled) break;
                    say(`Reading page ${i + 1} of ${pages.length}…`);
                    progressBase = 0.05 + 0.95 * i / pages.length;
                    progressSpan = 0.95 / pages.length;
                    const canvas = await prepare(pages[i]);
                    if (cancelled) break;
                    const { data } = await w.recognize(canvas, {}, { text: true, blocks: true });
                    const text = tidy(pageText(data));
                    parts.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${text}` : text);
                    output.value = parts.join('\n\n');
                }
                if (!cancelled) {
                    const secs = ((performance.now() - started) / 1000).toFixed(1);
                    const chars = output.value.replace(/\s/g, '').length;
                    say(chars
                        ? `Done – ${chars.toLocaleString()} characters from ${pages.length} page(s) in ${secs}s. Check the text and correct any mistakes.`
                        : 'No text found. Try a sharper, straighter photo with good light, or rotate the page.');
                }
            } catch (err) {
                if (!cancelled) {
                    console.error(err);
                    say('OCR failed: ' + (err && err.message ? err.message : err));
                    if (worker) { worker.terminate().catch(() => { }); worker = null; }
                }
            } finally {
                if (!cancelled) { setBusy(false); setProgress(null); }
            }
        }

        async function cancel() {
            if (!busy) return;
            cancelled = true;
            if (abort) abort.abort();
            if (worker) { const w = worker; worker = null; w.terminate().catch(() => { }); }
            setBusy(false);
            setProgress(null);
            say('Scan stopped. Text read so far is kept below.');
        }

        // -------------------------------------------------------------- actions
        tool.addEventListener('click', async e => {
            const btn = e.target.closest('button[data-action]');
            if (!btn) return;
            switch (btn.dataset.action) {
                case 'camera': openCamera(); break;
                case 'capture': capture(); break;
                case 'close-camera': closeCamera(); break;
                case 'run': closeCamera(); run(); break;
                case 'cancel': cancel(); break;
                case 'clear-pages':
                    if (busy) break;
                    pages.forEach(p => URL.revokeObjectURL(p.url));
                    new Set(pages.map(p => p.pdf).filter(Boolean)).forEach(closePdf);
                    pages = [];
                    renderPages();
                    say('');
                    break;
                case 'copy':
                    if (!output.value) { say('Nothing to copy yet.'); break; }
                    try { await navigator.clipboard.writeText(output.value); }
                    catch { output.select(); document.execCommand('copy'); }
                    say('Copied to clipboard.');
                    break;
                case 'download': {
                    if (!output.value) { say('Nothing to download yet.'); break; }
                    const blob = new Blob(['﻿' + output.value], { type: 'text/plain;charset=utf-8' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'kannada-scan.txt';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                    break;
                }
                case 'clear-text': output.value = ''; say(''); break;
            }
        });

        // Language and layout options only apply to printed text.
        function syncType() {
            const hw = handwritten();
            [langSel, columns].forEach(el => { el.disabled = hw; const lab = el.closest('label'); if (lab) lab.classList.toggle('is-disabled', hw); });
        }
        if (typeSel) { typeSel.addEventListener('change', syncType); syncType(); }

        window.addEventListener('pagehide', closeCamera);
        renderPages();
        say('Add a photo or scan of a Kannada page to begin.');
    }

    function start() { document.querySelectorAll('.scanner').forEach(init); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
