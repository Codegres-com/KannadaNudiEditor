package com.kannadanudi.keyboard.dictionary

import com.kannadanudi.keyboard.dictionary.DictionaryText.isKannada
import com.kannadanudi.keyboard.dictionary.DictionaryText.isTerm
import com.kannadanudi.keyboard.dictionary.DictionaryText.levenshtein
import com.kannadanudi.keyboard.dictionary.DictionaryText.normEn
import com.kannadanudi.keyboard.dictionary.DictionaryText.normKn
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The Kannada Biology Dictionary by Dr. S. N. Hegade (English headwords, Kannada meanings), held
 * in memory. Search and thesaurus are ported from KannadaNudiWeb/wwwroot/js/dictionary.js.
 * Immutable once built, so it can be used from any thread.
 */
class ScienceDictionary(val entries: List<ScienceEntry>) {

    private val byKey = LinkedHashMap<String, ScienceEntry>()
    /** Kannada meaning or pronunciation -> ids of the entries that have it. */
    private val byKannada = LinkedHashMap<String, LinkedHashSet<Int>>()
    private val kannadaTerms: List<String>
    /** Word of a headword, meaning or definition -> entry id -> weight of the field it is in. */
    private val tokens = HashMap<String, HashMap<Int, Int>>()
    /** Vocabulary bucketed by length, so fuzzy lookups only compare plausible words. */
    private val tokensByLength = HashMap<Int, MutableList<String>>()

    init {
        for (e in entries) {
            if (e.key !in byKey) byKey[e.key] = e
            for (a in e.aliasKeys) if (a !in byKey) byKey[a] = e
            for (k in e.kannada + e.pronunciations) {
                if (k.isNotEmpty()) byKannada.getOrPut(k) { LinkedHashSet() }.add(e.id)
            }
            putTokens(e.key, e.id, 3)
            for (a in e.aliasKeys) putTokens(a, e.id, 2)
            putTokens(e.text, e.id, 1)
            for (k in e.kannada + e.pronunciations) putTokens(k, e.id, 2)
        }
        kannadaTerms = byKannada.keys.filter(::isTerm)
        for (t in tokens.keys) tokensByLength.getOrPut(t.length) { ArrayList() }.add(t)
    }

    private fun putTokens(text: String, id: Int, weight: Int) {
        for (t in text.split(' ')) {
            if (t.length < 2) continue
            val m = tokens.getOrPut(t) { HashMap() }
            if (weight > (m[id] ?: 0)) m[id] = weight
        }
    }

    /** The entry whose headword or alias is [word], if any. */
    fun find(word: String): ScienceEntry? {
        val key = normEn(word)
        return byKey[key] ?: byKey[key.removeSuffix("s")]
    }

    fun browse(letter: Char): List<ScienceEntry> =
        entries.filter { DictionaryText.letterOf(it.key) == letter }.sortedBy { it.key }

    fun wordOfTheDay(epochDay: Long): ScienceEntry? {
        val pool = entries.filter {
            val s = it.senses.first()
            s.kannada.isNotEmpty() && s.definition.isNotEmpty() && it.word.length > 4
        }
        if (pool.isEmpty()) return null
        return pool[(((epochDay * 2654435761L) and 0xFFFFFFFFL) % pool.size).toInt()]
    }

    // ------------------------------------------------------------------ search

    fun search(query: String): List<ScienceHit> {
        val best = LinkedHashMap<Int, Int>()
        val bump = { id: Int, score: Int -> if (score > (best[id] ?: 0)) best[id] = score }
        if (isKannada(query)) searchKannada(query, bump) else searchEnglish(query, bump)
        searchFuzzy(query, bump)
        return best.map { (id, score) -> ScienceHit(score, entries[id]) }
            .sortedWith(compareBy({ -it.score }, { it.entry.word.length }, { it.entry.word.lowercase() }))
    }

    private fun searchEnglish(query: String, bump: (Int, Int) -> Unit) {
        val n = normEn(query)
        if (n.isEmpty()) return
        val inText = Regex(n.split(' ').joinToString("\\b.*\\b", "\\b", "\\b") { Regex.escape(it) })
        for (e in entries) {
            val score = when {
                e.key == n -> 100
                n in e.aliasKeys -> 90
                e.key.startsWith(n) -> 70 - min(20, e.key.length - n.length)
                " ${e.key}".contains(" $n") -> 50
                n.length > 2 && e.key.contains(n) -> 35
                n.length > 2 && inText.containsMatchIn(e.text) -> 20
                else -> 0
            }
            if (score > 0) bump(e.id, score)
        }
    }

    private fun searchKannada(query: String, bump: (Int, Int) -> Unit) {
        val n = normKn(query)
        if (n.isEmpty()) return
        // Kannada compounds are written both joined and spaced (ಬಿಳಿರಕ್ತಕಣ / ಬಿಳಿ ರಕ್ತ ಕಣ).
        val joined = n.replace(" ", "")
        for ((term, ids) in byKannada) {
            val termJoined = term.replace(" ", "")
            val score = when {
                term == n -> 100
                termJoined == joined -> 90
                term.startsWith(n) || termJoined.startsWith(joined) -> 60 - min(20, term.length - n.length)
                n.length > 1 && (term.contains(n) || termJoined.contains(joined)) -> 30
                else -> 0
            }
            if (score > 0) for (id in ids) bump(id, score)
        }
    }

    /** Vocabulary words close to [w], with how close they are (1 = the same word). */
    private fun fuzzyTokens(w: String): List<Pair<String, Double>> {
        val length = w.length
        val max = if (length >= 7) 2 else if (length >= 4) 1 else 0
        val kannada = isKannada(w)
        val out = ArrayList<Pair<String, Double>>()
        for (len in (length - max)..(length + max + 6)) {
            for (t in tokensByLength[len] ?: continue) {
                if (t == w) out.add(t to 1.0)
                else if (length >= 3 && t.startsWith(w)) out.add(t to 0.7)
                // Kannada: a word inside a compound (ರಕ್ತ in ಬಿಳಿರಕ್ತಕಣಗಳ).
                else if (length >= 3 && kannada && t.contains(w)) out.add(t to 0.55)
                else if (max > 0 && abs(len - length) <= max) {
                    val d = levenshtein(w, t, max)
                    if (d <= max) out.add(t to if (d == 1) 0.55 else 0.35)
                }
            }
        }
        return out
    }

    /** Fuzzy search over headwords, definitions and meanings; keeps entries matching the most words. */
    private fun searchFuzzy(query: String, bump: (Int, Int) -> Unit) {
        val words = (if (isKannada(query)) normKn(query) else normEn(query)).split(' ').filter { it.length >= 2 }
        if (words.isEmpty()) return
        val score = HashMap<Int, Double>()
        val matched = HashMap<Int, Int>()
        for (w in words) {
            val perEntry = HashMap<Int, Double>()
            for ((token, closeness) in fuzzyTokens(w)) {
                for ((id, weight) in tokens.getValue(token)) {
                    val s = weight * closeness
                    if (s > (perEntry[id] ?: 0.0)) perEntry[id] = s
                }
            }
            for ((id, s) in perEntry) {
                score[id] = (score[id] ?: 0.0) + s
                matched[id] = (matched[id] ?: 0) + 1
            }
        }
        val most = matched.values.maxOrNull() ?: return
        for ((id, m) in matched) {
            // Lands below exact headword matches on the 0–100 scale (at most 45).
            if (m == most) bump(id, (15 * score.getValue(id) / words.size * most / words.size).roundToInt())
        }
    }

    /** Words spelled like [query], for "Did you mean?". */
    fun similar(query: String, limit: Int = 10): List<String> {
        val kannada = isKannada(query)
        val n = if (kannada) normKn(query) else normEn(query)
        if (n.length < 3) return emptyList()
        val max = if (n.length >= 5) 2 else 1
        val pool: Collection<String> = if (kannada) kannadaTerms else byKey.keys
        return pool.asSequence().filter { it != n }
            .map { t -> min(levenshtein(n, t, max), levenshtein(n, t.take(n.length), max) + 1) to t }
            .filter { it.first <= max }
            .sortedWith(compareBy({ it.first }, { it.second.length }))
            .map { (_, t) -> if (kannada) t else byKey.getValue(t).word }
            .distinct().take(limit).toList()
    }

    /** Autocomplete for the search box. */
    fun suggest(query: String, limit: Int = 8): List<String> {
        if (query.isBlank()) return emptyList()
        if (isKannada(query)) {
            val n = normKn(query)
            return kannadaTerms.filter { it.startsWith(n) }.sortedBy { it.length }.take(limit)
        }
        val n = normEn(query)
        if (n.isEmpty()) return emptyList()
        return entries.asSequence().filter { it.key.startsWith(n) }.map { it.word }.distinct().take(limit).toList()
            .ifEmpty { similar(query, limit) }
    }

    // ------------------------------------------------------------------ thesaurus

    /** Kannada synonyms, English alternatives and entries that share a Kannada meaning with [e]. */
    fun thesaurusFor(e: ScienceEntry): EnglishThesaurus {
        val terms = e.senses.flatMap { it.kannada }.filter(::isTerm).distinct()
        val english = LinkedHashSet(e.aliases)
        for (s in e.senses) {
            val parts = s.definition.split(',', ';').map { it.trim() }.filter { it.isNotEmpty() }
            if (parts.size > 1 && parts.all { it.split(' ').size <= 3 }) {
                parts.forEach { english.add(it.replace(LEADING_OR, "")) }
            }
        }
        english.remove(e.word)

        val shared = HashMap<Int, Double>()
        val add = { id: Int, w: Double -> if (id != e.id) shared[id] = (shared[id] ?: 0.0) + w }
        val own = terms.map(::normKn).toSet()
        for (t in own) byKannada[t]?.forEach { add(it, 1.0) }
        // Inflected / compound forms count half: ಪಕ್ಷಿ → ಪಕ್ಷಿಗಳು, ಪಕ್ಷಿಧಾಮ.
        for ((k, ids) in byKannada) {
            if (k !in own && own.any { it.length >= 3 && k.startsWith(it) }) ids.forEach { add(it, 0.5) }
        }
        val related = shared.entries
            .sortedWith(compareBy({ -it.value }, { entries[it.key].word.length }, { it.key }))
            .take(12).map { entries[it.key] }
        return EnglishThesaurus(terms, english.toList(), related)
    }

    /** English words that [query] translates, and Kannada words given alongside it. */
    fun thesaurusForKannada(query: String): KannadaThesaurus? {
        val n = normKn(query)
        val english = (byKannada[n] ?: return null).map { entries[it] }
        val counts = LinkedHashMap<String, Int>()
        for (e in english) for (s in e.senses) for (t in s.kannada) {
            if (normKn(t) != n && isTerm(t)) counts[t] = (counts[t] ?: 0) + 1
        }
        val synonyms = counts.entries.sortedWith(compareBy({ -it.value }, { it.key.length })).take(24).map { it.key }
        return KannadaThesaurus(english, synonyms)
    }

    companion object {
        private val LEADING_OR = Regex("^or\\s+", RegexOption.IGNORE_CASE)

        /** Reads zoology.json: {entries: [[headword, [[pron, english, [kannada…], [examples…], [see…]?], …]], …]}. */
        fun parse(json: String): ScienceDictionary {
            val rows = JSONObject(json).getJSONArray("entries")
            return ScienceDictionary(List(rows.length()) { i ->
                val row = rows.getJSONArray(i)
                val senses = row.getJSONArray(1)
                ScienceEntry(i, row.getString(0), List(senses.length()) { j ->
                    val s = senses.getJSONArray(j)
                    Sense(s.getString(0), s.getString(1), strings(s.optJSONArray(2)),
                        strings(s.optJSONArray(3)), strings(s.optJSONArray(4)))
                })
            })
        }

        private fun strings(a: JSONArray?): List<String> =
            if (a == null) emptyList() else List(a.length()) { a.getString(it) }
    }
}
