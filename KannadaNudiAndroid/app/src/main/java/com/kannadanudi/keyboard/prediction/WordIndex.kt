package com.kannadanudi.keyboard.prediction

/**
 * Prefix search over kannada_wordList.txt, best-known words first.
 *
 * The file has one word per line, sorted by code point, with a usage score after a tab when it
 * is known ("ಮನೆ<TAB>62"); scripts/wordlist/build_wordlist.py writes it. Searching the bytes
 * directly keeps memory at the size of the file: a tree of 400,000+ words would need many
 * times that. Keep in step with WordIndex.swift in the iOS keyboard.
 */
class WordIndex(private val data: ByteArray) {

    /** Words starting with [prefix]: the word itself, then the most used, then the shortest. */
    fun search(prefix: String, limit: Int = 10): List<String> {
        if (prefix.isEmpty() || limit <= 0) return emptyList()
        val key = prefix.toByteArray(Charsets.UTF_8)
        val best = ArrayList<Match>(limit + 1)
        var line = firstLineAtOrAfter(key)
        while (line < data.size && compare(line, key) == 0) {
            val end = wordEnd(line)
            var next = end
            var score = 0
            while (next < data.size && data[next] != LF) {
                val c = data[next++]
                if (c in ZERO..NINE) score = score * 10 + (c - ZERO)
            }
            add(best, Match(line, end, if (end - line == key.size) Int.MAX_VALUE else score), limit)
            line = next + 1
        }
        return best.map { String(data, it.start, it.end - it.start, Charsets.UTF_8) }
    }

    private class Match(val start: Int, val end: Int, val score: Int) {
        fun beats(o: Match) = score > o.score || (score == o.score && end - start < o.end - o.start)
    }

    // Keeps [best] sorted; words that tie stay in file (alphabetical) order.
    private fun add(best: ArrayList<Match>, m: Match, limit: Int) {
        if (best.size == limit && !m.beats(best.last())) return
        var i = best.size
        while (i > 0 && m.beats(best[i - 1])) i--
        best.add(i, m)
        if (best.size > limit) best.removeAt(limit)
    }

    private fun firstLineAtOrAfter(key: ByteArray): Int {
        var lo = 0
        var hi = data.size
        while (lo < hi) {
            var start = (lo + hi) ushr 1
            while (start > lo && data[start - 1] != LF) start--
            if (compare(start, key) < 0) {
                while (start < data.size && data[start] != LF) start++
                lo = minOf(start + 1, data.size)
            } else {
                hi = start
            }
        }
        return lo
    }

    /** Order of the word at [line] against [key]; 0 when the word starts with it. */
    private fun compare(line: Int, key: ByteArray): Int {
        for (i in key.indices) {
            if (line + i >= data.size || isEnd(data[line + i])) return -1
            val d = (data[line + i].toInt() and 0xFF) - (key[i].toInt() and 0xFF)
            if (d != 0) return d
        }
        return 0
    }

    private fun wordEnd(line: Int): Int {
        var i = line
        while (i < data.size && !isEnd(data[i])) i++
        return i
    }

    private fun isEnd(b: Byte) = b == TAB || b == LF || b == CR

    private companion object {
        const val TAB: Byte = 9
        const val LF: Byte = 10
        const val CR: Byte = 13
        const val ZERO: Byte = 48
        const val NINE: Byte = 57
    }
}
