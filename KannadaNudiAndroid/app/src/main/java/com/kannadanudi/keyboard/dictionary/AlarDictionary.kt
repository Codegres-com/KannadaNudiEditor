package com.kannadanudi.keyboard.dictionary

import com.kannadanudi.keyboard.dictionary.DictionaryText.levenshtein
import com.kannadanudi.keyboard.dictionary.DictionaryText.normEn
import com.kannadanudi.keyboard.dictionary.DictionaryText.normKn
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.min

/**
 * Alar, V. Krishna's Kannada–English dictionary (https://alar.ink, ODbL): about 140,000 words in
 * small files made by scripts/dictionary/build_alar.py, of which only the ones needed are read.
 * Ported from makeAlar() in KannadaNudiWeb/wwwroot/js/dictionary.js.
 *
 * Reads files, so call it from a background thread. Not thread-safe: use one thread at a time.
 *
 * @param read returns the text of a file such as "kn/3.json", or null when there is none.
 */
class AlarDictionary(private val read: (String) -> String?) {

    /** First headword of each kn/<n>.json file. */
    private val starts: List<String> = JSONObject(read("index.json") ?: "{\"kn\":[]}").getJSONArray("kn")
        .let { a -> List(a.length()) { a.getString(it) } }

    private val knFiles = lru<Int, List<AlarEntry>>(8)
    private val shards = lru<String, JSONObject>(12)

    /** Kannada word -> entries: exact, spacing variants, prefix, then near spellings. */
    fun kannada(query: String): List<AlarEntry> {
        val n = normKn(query)
        if (n.isEmpty()) return emptyList()
        val joined = n.replace(" ", "")
        val max = if (n.length >= 5) 2 else 1
        return rowsAround(n).mapNotNull { e ->
            val w = e.word
            val score = when {
                w == n -> 100
                w.replace(" ", "") == joined -> 90
                w.startsWith(n) -> 60 - min(20, w.length - n.length)
                n.length >= 3 && abs(w.length - n.length) <= max && levenshtein(n, w, max) <= max -> 25
                else -> 0
            }
            if (score > 0) AlarEntry(w, e.phone, e.definitions, score) else null
        }.sortedWith(compareBy({ -it.score }, { it.word.length })).take(20)
    }

    /** English word(s) -> Kannada words whose definition uses them; typos use the closest words. */
    fun english(query: String, limit: Int = 24): List<AlarMatch> {
        val words = normEn(query).split(' ').filter { it.length > 2 && it !in STOP }.take(4)
        val best = LinkedHashMap<String, AlarMatch>()
        words.forEachIndexed { wordIndex, w ->
            val shard = shard("en/${w.take(2)}.json")
            val lists = ArrayList<Pair<String, Double>>()
            if (shard.has(w)) lists.add(w to 1.0)
            // No entry, or only a few (the source has typos too): add the nearest spellings.
            if (lists.isEmpty() || shard.getJSONArray(w).length() < 4) {
                lists += nearest(shard, w, if (w.length >= 7) 2 else 1, 3)
                    .map { (k, d) -> k to if (d == PREFIX) 0.7 else if (d == 1.0) 0.55 else 0.35 }
            }
            for ((key, weight) in lists) {
                val items = shard.getJSONArray(key)
                for (i in 0 until items.length()) {
                    val item = items.getJSONArray(i)
                    val score = (60 - i * 3) * weight
                    val found = best[item.getString(0)]
                    if (found != null) found.score += score
                    (found ?: AlarMatch(item.getString(0), item.getString(1), key, score)
                        .also { best[it.word] = it }).hits.add(wordIndex)
                }
            }
        }
        return best.values.sortedWith(compareBy({ -it.hits.size }, { -it.score })).take(limit)
    }

    /** Other Kannada words that share an English gloss with [entry]. */
    fun synonyms(entry: AlarEntry): List<String> {
        val scores = LinkedHashMap<String, Double>()
        for (gloss in DictionaryText.glosses(entry.definitions).filter { ' ' !in it }.take(2)) {
            for (m in english(gloss, 12)) {
                if (m.word != entry.word && DictionaryText.translates(m.definition, gloss)) {
                    scores[m.word] = (scores[m.word] ?: 0.0) + m.score
                }
            }
        }
        return scores.entries.sortedByDescending { it.value }.take(12).map { it.key }
    }

    /** Romanised Kannada ("mane", "neeru") -> entries that sound like it, exact ones (100) first. */
    fun romanised(query: String, limit: Int = 6): List<AlarEntry> {
        val n = DictionaryText.normPhone(query)
        if (n.length !in 2..30) return emptyList()
        val shard = shard("ph/${n.take(2)}.json")
        val found = LinkedHashMap<String, Int>()
        val add = { words: JSONArray, count: Int, score: Int ->
            for (i in 0 until min(count, words.length())) {
                val w = words.getString(i)
                if (w !in found) found[w] = score
            }
        }
        shard.optJSONArray(n)?.let { add(it, it.length(), 100) }
        if (found.size < limit) {
            val max = if (n.length >= 7) 2 else if (n.length >= 4) 1 else 0
            for ((k, d) in nearest(shard, n, max, limit)) {
                add(shard.getJSONArray(k), 2, if (d == PREFIX) 55 else if (d == 1.0) 45 else 30)
            }
        }
        return found.entries.take(limit).mapNotNull { (word, score) ->
            rowsAround(word).find { it.word == word }?.let { AlarEntry(it.word, it.phone, it.definitions, score) }
        }
    }

    /**
     * Autocomplete: headwords that start with a Kannada query. A final virama ("ನೀರ್" on the way
     * to ನೀರು) is ignored.
     */
    fun suggestKannada(query: String, limit: Int = 8): List<String> {
        val n = normKn(query)
        val stem = n.trimEnd(VIRAMA)
        if (stem.isEmpty()) return emptyList()
        return rowsAround(stem).filter { it.word.startsWith(stem) }
            .map { it.word to if (it.word == n || it.word == stem) -100.0 else rarity(it) }
            .commonest(limit)
    }

    /** Autocomplete: English words used in definitions, the most used first. */
    fun suggestEnglish(query: String, limit: Int = 8): List<String> {
        val n = normEn(query)
        if (n.length < 2 || ' ' in n) return emptyList()
        val shard = shard("en/${n.take(2)}.json")
        return shard.keys().asSequence().filter { it.startsWith(n) && '-' !in it }
            .map { it to shard.getJSONArray(it).length() }
            .sortedWith(compareBy({ it.first != n }, { -it.second }, { it.first.length }, { it.first }))
            .take(limit).map { it.first }.toList()
    }

    /** Autocomplete: Kannada words whose pronunciation starts with the query ("man" -> ಮನೆ). */
    fun suggestSounds(query: String, limit: Int = 4): List<String> {
        val n = DictionaryText.normPhone(query)
        if (n.length !in 3..30) return emptyList()
        val shard = shard("ph/${n.take(2)}.json")
        val words = { key: String, max: Int ->
            shard.optJSONArray(key)?.let { a -> List(min(max, a.length())) { a.getString(it) } } ?: emptyList()
        }
        val exact = words(n, Int.MAX_VALUE).toSet()
        val near = shard.keys().asSequence().filter { it != n && it.startsWith(n) }
            .sortedWith(compareBy({ it.length }, { it })).take(12).toList()
        return (exact + near.flatMap { words(it, 2) })
            .flatMap { w -> rowsAround(w).filter { it.word == w } }
            .map { it.word to rarity(it) - (if (it.word in exact) 1 else 0) }
            .commonest(limit)
    }

    /**
     * Lower for everyday words: short ones with many meanings. Old Kannada forms (with ಱ or ೞ, or
     * ending in a virama) rank below their modern spellings.
     */
    private fun rarity(e: AlarEntry): Double =
        e.word.length - min(8, e.definitions.size) / 2.0 + (if (OLD_KANNADA.containsMatchIn(e.word)) 3 else 0)

    private fun List<Pair<String, Double>>.commonest(limit: Int): List<String> =
        sortedWith(compareBy({ it.second }, { it.first.length })).map { it.first }.distinct().take(limit)

    /** Keys of [shard] that start with [w] (distance [PREFIX]) or are within [max] edits of it. */
    private fun nearest(shard: JSONObject, w: String, max: Int, limit: Int): List<Pair<String, Double>> =
        shard.keys().asSequence().filter { it != w }
            .map { k -> k to if (k.startsWith(w)) PREFIX else levenshtein(w, k, max).toDouble() }
            .filter { it.second == PREFIX || it.second <= max }
            .sortedWith(compareBy({ it.second }, { it.first.length }, { it.first }))
            .take(limit).toList()

    /** Entries of the file that would hold [word], and of the next one if words starting with it run on. */
    private fun rowsAround(word: String): List<AlarEntry> {
        if (starts.isEmpty()) return emptyList()
        val found = starts.binarySearch(word)
        val file = if (found >= 0) found else maxOf(0, -found - 2)
        val rows = knFile(file)
        return if (starts.getOrNull(file + 1)?.startsWith(word) == true) rows + knFile(file + 1) else rows
    }

    private fun knFile(n: Int): List<AlarEntry> = knFiles.getOrPut(n) {
        val rows = JSONArray(read("kn/$n.json") ?: "[]")
        List(rows.length()) { i ->
            val row = rows.getJSONArray(i)
            val defs = row.getJSONArray(2)
            AlarEntry(row.getString(0), row.getString(1), List(defs.length()) { j ->
                defs.getJSONArray(j).let { Definition(it.getString(0), it.getString(1)) }
            })
        }
    }

    private fun shard(path: String): JSONObject = shards.getOrPut(path) { JSONObject(read(path) ?: "{}") }

    private companion object {
        const val PREFIX = 0.5
        const val VIRAMA = '\u0CCD'
        val OLD_KANNADA = Regex("[ಱೞ]|\u0CCD$")
        val STOP = ("a an the of to in on at by for with from as or and but not no is are was were be " +
                "it its this that").split(' ').toSet()

        fun <K, V> lru(capacity: Int): MutableMap<K, V> = object : LinkedHashMap<K, V>(16, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > capacity
        }
    }
}
