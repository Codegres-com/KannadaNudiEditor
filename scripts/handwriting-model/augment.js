/*
 * Training-sample synthesis shared by train.html (preview) and train-node.js (training workers):
 * a glyph's centre line (skeleton points from a font) is redrawn as a handwriting-like stroke with
 * random pen width, rotation, shear, stretch, elastic wobble and pen gaps.
 */
(function (root) {
    'use strict';

    /** Small seeded PRNG (LCG) so runs and evaluation sets are repeatable. */
    function makeRng(seed) {
        let s = seed >>> 0;
        const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        rand.uni = (a, b) => a + (b - a) * rand();
        return rand;
    }

    /** Draws a distorted copy of glyph g ({pts, edges, cx, cy, size}) into out[offset..] (SIZE x SIZE). */
    function sampleInto(K, g, out, offset, strong, rand) {
        const uni = rand.uni;
        const k = strong ? 1 : 0.4;
        const rot = uni(-0.17, 0.17) * k, shear = uni(-0.35, 0.3) * k;
        const sx = 1 + uni(-0.22, 0.22) * k, sy = 1 + uni(-0.15, 0.15) * k;
        const ca = Math.cos(rot), sa = Math.sin(rot);
        const S = g.size, A = uni(0, 0.06) * S * k;
        const f1 = uni(0.4, 1.6), f2 = uni(0.4, 1.6), p1 = uni(0, 6.28), p2 = uni(0, 6.28);
        // Pen gaps: drop the skeleton inside a small disc (broken strokes after binarisation).
        const gap = rand() < 0.3 * k ? { x: g.cx + uni(-0.4, 0.4) * S, y: g.cy + uni(-0.4, 0.4) * S, r2: Math.pow(uni(0.03, 0.07) * S, 2) } : null;
        let pts = g.pts, edges = g.edges;
        if (gap) {
            const keep = [];
            for (let i = 0; i < pts.length; i += 2) {
                const dx = pts[i] - gap.x, dy = pts[i + 1] - gap.y;
                if (dx * dx + dy * dy > gap.r2) keep.push(pts[i], pts[i + 1]);
            }
            if (keep.length > 4) { pts = new Float32Array(keep); edges = null; }
        }
        const xform = (x, y, o) => {
            let u = x - g.cx, v = y - g.cy;
            u += A * Math.sin(6.283 * f1 * v / S + p1);
            v += A * Math.sin(6.283 * f2 * u / S + p2);
            u = u + shear * v;
            o[0] = (ca * u - sa * v) * sx;
            o[1] = (sa * u + ca * v) * sy;
        };
        K.rasterize(pts, out, offset, uni(1.15, 2.3), xform, edges);
    }

    /** glyphs.json (written by train.html) -> GLYPHS[classIndex] = [{pts, edges, cx, cy, size, hold, font}]. */
    function decodeGlyphs(K, json) {
        if (json.classes.length !== K.CLASSES.length || json.classes.some((s, i) => s !== K.CLASSES[i].s))
            throw new Error('glyphs.json was made for a different class list: extract the glyphs again.');
        return json.glyphs.map(list => list.map(g => {
            const pts = new Float32Array(g.p);
            return { pts, edges: K.skeletonEdges(pts), cx: g.cx, cy: g.cy, size: g.size, hold: !!g.hold, font: g.font };
        }));
    }

    root.KHW_AUG = { makeRng, sampleInto, decodeGlyphs };
})(typeof self !== 'undefined' ? self : globalThis);
