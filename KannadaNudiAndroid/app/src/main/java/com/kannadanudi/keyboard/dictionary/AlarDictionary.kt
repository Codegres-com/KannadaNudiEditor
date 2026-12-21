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

    private val knFiles = lru<Int, List<AlarEntry>>(4)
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
        val STOP = ("a an the of to in on at by for with from as or and but not no is are was were be " +
                "it its this that").split(' ').toSet()

        fun <K, V> lru(size: Int): MutableMap<K, V> = object : LinkedHashMap<K, V>(16, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = this.size > size
        }
    }
}
