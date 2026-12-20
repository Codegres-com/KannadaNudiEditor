/*
 * Document converter widget: <section class="doc-tool" data-direction="a2u|u2a">.
 * Uses js/nudiConverter.js and js/nudiDocConverter.js. Files never leave the browser.
 */
(function () {
    'use strict';

    const ACCEPT = /\.(docx|xlsx|pdf|txt|csv|doc|xls)$/i;

    function init(tool) {
        const dir = tool.dataset.direction === 'u2a' ? 'u2a' : 'a2u';
        const drop = tool.querySelector('[data-drop]');
        const input = tool.querySelector('[data-doc-file]');
        const list = tool.querySelector('[data-results]');
        const mixed = tool.querySelector('[data-doc-mixed]');
        let converterPromise = null;

        const getConverter = () => (converterPromise = converterPromise || NudiConverter.load('/Resources/'));

        function addItem(file, anchor) {
            const li = document.createElement('li');
            li.className = 'doc-item';
            li.innerHTML = '<div class="doc-name"></div><div class="doc-status" role="status"></div><div class="doc-actions"></div>';
            li.querySelector('.doc-name').textContent = file.name;
            list.insertBefore(li, anchor || null); // newest batch on top, in file order
            return {
                status: msg => { li.querySelector('.doc-status').textContent = msg; },
                fail: msg => { li.classList.add('doc-error'); li.querySelector('.doc-status').textContent = msg; },
                actions: li.querySelector('.doc-actions'),
                li
            };
        }

        function summary(res) {
            const what = dir === 'a2u' ? 'Nudi text converted to Unicode' : 'Kannada converted to Nudi (font: Nudi 01 e)';
            if (res.kind === 'pdf') {
                const extra = res.mode === 'nofont'
                    ? ' No Nudi font was found in the PDF, so English words were kept by guessing – check the result.'
                    : '';
                return `Done – ${what}. PDF text was extracted into a new document; layout and images are not kept.${extra}`;
            }
            if (!res.count) {
                return dir === 'a2u'
                    ? 'No Nudi text found – the file may already be Unicode. You can download it anyway.'
                    : 'No Unicode Kannada found in this file. You can download it anyway.';
            }
            const kept = res.kind === 'docx' || res.kind === 'xlsx' ? ' Formatting is kept.' : '';
            const guess = res.mode === 'mixed' ? ' No Nudi font was used in the file, so Nudi words were detected by their letters.' : '';
            return `Done – ${what}.${kept}${guess}`;
        }

        async function handle(file, anchor) {
            const ui = addItem(file, anchor);
            if (!ACCEPT.test(file.name) && !file.type.startsWith('text/')) {
                ui.fail('Unsupported file type. Use .docx, .xlsx, .pdf or .txt.');
                return;
            }
            ui.status('Converting…');
            try {
                const conv = await getConverter();
                const res = await NudiDocs.convertFile(file, dir, conv, { mixed: !!(mixed && mixed.checked), onProgress: ui.status });
                if (res.empty) {
                    ui.fail('No text could be read from this PDF – it is probably a scan or photo.');
                    const a = document.createElement('a');
                    a.href = '/scan/';
                    a.className = 'btn btn-small btn-outline';
                    a.textContent = 'Read it with the Kannada scanner (OCR)';
                    ui.actions.appendChild(a);
                    return;
                }
                ui.status(summary(res));
                for (const out of res.outputs) {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(out.blob);
                    a.download = out.name;
                    a.className = out === res.outputs[0] ? 'btn btn-small' : 'btn btn-small btn-outline';
                    a.textContent = out.label;
                    ui.actions.appendChild(a);
                }
                if (res.kind === 'pdf' && res.text) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'btn btn-small btn-outline';
                    b.textContent = 'Save as PDF';
                    b.addEventListener('click', () => {
                        try { NudiDocs.printText(res.text, dir, file.name); } catch (e) { ui.status(e.message); }
                    });
                    ui.actions.appendChild(b);
                }
            } catch (err) {
                ui.fail(err && err.message ? err.message : 'Conversion failed.');
            }
        }

        function handleFiles(files) {
            const anchor = list.firstChild;
            Array.from(files || []).forEach(f => handle(f, anchor));
        }

        input.addEventListener('change', () => { handleFiles(input.files); input.value = ''; });
        ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.add('is-over');
        }));
        ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.remove('is-over');
        }));
        drop.addEventListener('drop', e => handleFiles(e.dataTransfer && e.dataTransfer.files));

        if (!('DecompressionStream' in self)) {
            const p = document.createElement('p');
            p.className = 'doc-error';
            p.textContent = 'Your browser is too old for document conversion. Please update Chrome, Edge, Firefox or Safari.';
            drop.appendChild(p);
        }
    }

    function start() { document.querySelectorAll('.doc-tool[data-direction]').forEach(init); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
