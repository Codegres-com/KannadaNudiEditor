# Kannada handwriting model

Trains the akshara classifier behind the **Handwritten (beta)** mode of the Kannada scanner (`/scan/`).

- Recognition code (segmentation, the CNN's forward pass, Unicode composition): `KannadaNudiWeb/wwwroot/js/kannadaHandwriting.js`
- Model shipped with the site: `KannadaNudiWeb/wwwroot/models/kannada-handwriting/` (`model.json` + `weights.bin`, int8, about 550 KB)

The site needs no ML library: the small CNN runs in plain JavaScript.

## How it works

A page is split into lines, then into akshara groups. Parts below the line (ottaksharas, the ೃ sign, the
aspiration stroke) are attached to the letter above them. Each group is thinned to its centre line, redrawn
with a fixed pen into a 48×48 image, and classified into one of 521 classes:

- vowels;
- every consonant with each vowel sign;
- ಃ, the arkavattu, a circle (ಂ / ೦ / 0, decided by context), digits and punctuation;
- the "below the line" classes.

Unicode is composed from the class labels. Word spaces come from the gaps between groups.

There is no labelled handwriting data for Kannada, so the training data is synthetic:

1. Each class is rendered in many Kannada fonts.
2. Each rendering is split into main and below-the-line parts by the same rule the reader uses.
3. The parts are thinned to a centre line.
4. During training, each centre line is redrawn as a handwriting-like stroke: random pen width, rotation, shear, stretch, elastic wobble and pen gaps.

Two fonts (Akaya Kanadaka and Tiro Kannada Italic) are held out to measure how well the model generalises.

## Files

| File | Purpose |
|---|---|
| `server.js` | Local server for the extraction page. Serves the fonts and `wwwroot`, and saves posted files to `--out`. |
| `train.html`, `train.js` | Run in a browser: load the fonts, extract each class's glyph centre lines, preview samples, and save `glyphs.json`. |
| `augment.js` | The handwriting-style distortions, shared by the preview page and the trainer. |
| `train-node.js` | The trainer. It runs on the CPU in Node.js, needs no dependencies and uses all cores. |

## Steps

1. **Fonts.** Put these fonts in a folder:
   - Noto Sans Kannada, Noto Serif Kannada, Noto Sans Kannada UI, Baloo Tamma 2, Anek Kannada, Hubballi, Tiro Kannada, Tiro Kannada Italic and Akaya Kanadaka. These are OFL fonts from Google Fonts. Use the variable `.ttf` files where there is one.
   - SmartNudi and NudiParijatha (the Nudi fonts).
   - Nirmala UI is used from Windows if it is installed.

   File names are listed in `FONTS` in `train.js`. A missing font is skipped.
2. **Extract glyphs.** Start the server, open http://localhost:5190/, click **1. Load fonts & extract glyphs**, then **2. Save glyphs.json** (about 25 MB):

   ```
   node scripts/handwriting-model/server.js --fonts <font folder> --out <work folder>
   ```

   Use **Preview training samples** to see what the network is trained on.
3. **Train.**

   ```
   node scripts/handwriting-model/train-node.js --data <work folder>/glyphs.json --epochs 16 --steps 400
   ```

   - About 5 minutes per epoch on 6 cores.
   - A checkpoint is written after every epoch; add `--resume` to continue an interrupted run.
   - The best model by held-out-font accuracy is written to the work folder as `model.json` and `weights.bin`.
   - `--bench` times one step.
4. **Ship.** Copy `model.json` and `weights.bin` to `KannadaNudiWeb/wwwroot/models/kannada-handwriting/`.

   If you change the class list or the network (`CLASSES` / `ARCH` in `kannadaHandwriting.js`), extract the glyphs again and retrain. The page refuses a model whose class list does not match.

## Results (December 2026 model)

- Single aksharas with handwriting-style distortion: about 94% correct on the training fonts and 79% on the held-out fonts.
- Spaced-out sentences rendered in fonts: error rate 0% on Tiro Italic (held out), Baloo and Hubballi, and about 7% on Nirmala UI, whose ೋ/ೂ break into several pieces.
- Akaya, a decorative held-out font: about 39%.

Real handwriting varies far more than fonts do. Samples of real handwritten pages are the best way to measure and improve accuracy, for example by adding them as training glyphs.
