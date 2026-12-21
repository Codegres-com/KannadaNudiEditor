package com.kannadanudi.keyboard.dictionary

import java.text.Normalizer
import kotlin.math.abs
import kotlin.math.min

/**
 * Text helpers shared by both dictionaries.
 * Ported from KannadaNudiWeb/wwwroot/js/dictionary.js – keep the two in step.
 */
object DictionaryText {
    private val KANNADA = Regex("[\u0C80-\u0CFF]")
    private val ZERO_WIDTH = Regex("[\u200b-\u200d\u00a0]")
    private val SPACES = Regex("\\s+")
    private val COMBINING = Regex("[\u0300-\u036f]")
    private val NOT_ALNUM = Regex("[^a-z0-9]+")
    private val NOT_LETTER = Regex("[^a-z]")
    private val ASPIRATED = Regex("([bcdgjkpst])h")
    private val BRACKETED = Regex("\\([^)]*\\)")
    private val NOT_ASCII = Regex("[^\\x00-\\x7f]")
    private val LEADING_ARTICLE = Regex("^(to|a|an|the)\\s+", RegexOption.IGNORE_CASE)
    private val TRAILING_DOTS = Regex("[.…\\s]+$")
    private val GLOSS = Regex("^[a-z][a-z' -]*$")
    private val KANNADA_RUN = Regex("[\u0C80-\u0CFF][\u0C80-\u0CFF\u200c\u200d]*")

    fun isKannada(s: String) = KANNADA.containsMatchIn(s)

    fun normKn(s: String) = s.replace(ZERO_WIDTH, "").replace(SPACES, " ").trim()

    fun normEn(s: String) = Normalizer.normalize(s, Normalizer.Form.NFKD).replace(COMBINING, "")
        .lowercase(java.util.Locale.ROOT).replace(NOT_ALNUM, " ").trim()

    /** A meaning short enough to be a synonym rather than an explanation. */
    fun isTerm(s: String) =
        s.length <= 28 && s.split(SPACES).size <= 3 && '(' !in s && ')' !in s

    /** Browse section of a headword: 'a'..'z', or '0' for digits and symbols. */
    fun letterOf(key: String): Char = key.firstOrNull()?.takeIf { it in 'a'..'z' } ?: '0'

    /** Fold a romanised Kannada word to plain letters: 'nīru', 'neeru' -> 'niru'. */
    fun normPhone(input: String): String {
        var s = input.lowercase(java.util.Locale.ROOT).replace('ŋ', 'n').replace('ł', 'l')
        s = Normalizer.normalize(s, Normalizer.Form.NFD).replace(COMBINING, "")
            .replace(NOT_LETTER, "").replace('w', 'v')
        s = s.replace("aa", "a").replace("ee", "i").replace("ii", "i").replace("oo", "u").replace("uu", "u")
        return s.replace(ASPIRATED, "$1")
    }

    /** Edit distance between [a] and [b], or max + 1 as soon as it is known to exceed [max]. */
    fun levenshtein(a: String, b: String, max: Int): Int {
        if (abs(a.length - b.length) > max) return max + 1
        var prev = IntArray(b.length + 1) { it }
        var cur = IntArray(b.length + 1)
        for (i in 1..a.length) {
            cur[0] = i
            var best = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                cur[j] = min(min(prev[j] + 1, cur[j - 1] + 1), prev[j - 1] + cost)
                if (cur[j] < best) best = cur[j]
            }
            if (best > max) return max + 1
            val t = prev; prev = cur; cur = t
        }
        return prev[b.length]
    }

    /** English words an Alar entry translates: its short definitions ("a bird.", "to run; to flee"). */
    fun glosses(definitions: List<Definition>): List<String> {
        val out = LinkedHashSet<String>()
        for (def in definitions) {
            val clean = def.text.replace(BRACKETED, " ").split(SPACES)
                .filter { !NOT_ASCII.containsMatchIn(it) }.joinToString(" ")
            for (raw in clean.split(';', ',', ':')) {
                val part = raw.trim().trimEnd('.').replace(LEADING_ARTICLE, "").trim().lowercase(java.util.Locale.ROOT)
                if (GLOSS.matches(part) && part.split(' ').size <= 3) out.add(part)
            }
        }
        return out.take(10)
    }

    /** Does a definition translate the word ("the liquid …; water") rather than just mention it? */
    fun translates(definition: String, word: String) =
        definition.lowercase(java.util.Locale.ROOT).split(';', ',')
            .any { it.trim().replace(TRAILING_DOTS, "").replace(LEADING_ARTICLE, "") == word }

    /** Ranges of Kannada words inside a definition ("= ಮನೆ - 2."). */
    fun kannadaRuns(s: String): List<IntRange> = KANNADA_RUN.findAll(s).map { it.range }.toList()
}
