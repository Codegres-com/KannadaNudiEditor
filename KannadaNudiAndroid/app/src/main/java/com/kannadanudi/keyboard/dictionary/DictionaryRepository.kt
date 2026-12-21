package com.kannadanudi.keyboard.dictionary

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.withContext
import java.io.FileNotFoundException

/** Everything the Dictionary screen shows for one search. */
class SearchResult(
    val query: String,
    val science: List<ScienceHit>,
    /** General dictionary entries for a Kannada query. */
    val general: List<AlarEntry>,
    /** General dictionary words for an English query. */
    val matches: List<AlarMatch>,
    /** Kannada words pronounced like an English-letter query ("mane" -> ಮನೆ). */
    val sounds: List<AlarEntry>,
    val englishThesaurus: EnglishThesaurus?,
    val kannadaThesaurus: KannadaThesaurus?,
    /** Kannada headword the two lists below belong to. */
    val alarWord: AlarEntry?,
    val alarGlosses: List<String>,
    val alarSynonyms: List<String>,
    val similar: List<String>
) {
    val isEmpty get() = science.isEmpty() && general.isEmpty() && matches.isEmpty() && sounds.isEmpty()
}

/**
 * Loads both dictionaries from assets/dictionary/ (copied from the web project by the
 * syncDictionaryAssets Gradle task). Works offline; all file access is on one background thread.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class DictionaryRepository private constructor(context: Context) {
    private val assets = context.applicationContext.assets
    private val worker = Dispatchers.IO.limitedParallelism(1)

    /** Null until [load] has finished. */
    @Volatile
    var science: ScienceDictionary? = null
        private set
    private var alar: AlarDictionary? = null

    suspend fun load(): ScienceDictionary = withContext(worker) { scienceNow() }

    suspend fun search(query: String): SearchResult = withContext(worker) {
        search(scienceNow(), alarNow(), query.trim())
    }

    /** Autocomplete words from both dictionaries. */
    suspend fun suggest(query: String): List<String> = withContext(worker) { suggest(scienceNow(), alarNow(), query) }

    private fun alarNow(): AlarDictionary =
        alar ?: AlarDictionary { path -> readAsset("alar/$path") }.also { alar = it }

    private fun scienceNow(): ScienceDictionary = science
        ?: ScienceDictionary.parse(readAsset("zoology.json") ?: throw FileNotFoundException("zoology.json"))
            .also { science = it }

    private fun readAsset(path: String): String? = try {
        assets.open("dictionary/$path").bufferedReader().use { it.readText() }
    } catch (e: FileNotFoundException) {
        null // no words start with these letters
    }

    companion object {
        @Volatile
        private var instance: DictionaryRepository? = null

        fun get(context: Context): DictionaryRepository = instance ?: synchronized(this) {
            instance ?: DictionaryRepository(context).also { instance = it }
        }

        /** Same as suggestAll() in KannadaNudiWeb/wwwroot/js/dictionary.js. */
        fun suggest(science: ScienceDictionary, alar: AlarDictionary, query: String, limit: Int = 8): List<String> {
            if (query.isBlank()) return emptyList()
            val terms = science.suggest(query, limit)
            if (DictionaryText.isKannada(query)) {
                val general = alar.suggestKannada(query, limit)
                return (general.take(limit - 2) + terms.take(2) + general + terms)
                    .distinctBy(DictionaryText::normKn).take(limit)
            }
            val n = DictionaryText.normEn(query)
            val general = alar.suggestEnglish(query, limit)
            val sounds = alar.suggestSounds(query)
            // terms holds near spellings when nothing starts with the query; show those only as a last resort.
            val starting = terms.filter { DictionaryText.normEn(it).startsWith(n) }
            if (starting.isEmpty() && general.isEmpty() && sounds.isEmpty()) return terms
            val exact = starting.filter { DictionaryText.normEn(it) == n }
            return (exact + general.take(3) + starting + general)
                .distinctBy(DictionaryText::normEn).take(limit - sounds.size) + sounds
        }

        fun search(science: ScienceDictionary, alar: AlarDictionary, query: String): SearchResult {
            val kannada = DictionaryText.isKannada(query)
            val hits = science.search(query)
            val general = if (kannada) alar.kannada(query) else emptyList()
            val matches = if (kannada) emptyList() else alar.english(query)
            val sounds = if (kannada) emptyList() else alar.romanised(query)
            // Thesaurus only for an exact word, never a partial match.
            val exact = hits.firstOrNull()?.takeIf { it.score >= 90 }?.entry
            val alarWord = if (kannada) general.firstOrNull()?.takeIf { it.score >= 90 }
                else sounds.firstOrNull()?.takeIf { it.score == 100 }
            return SearchResult(
                query, hits, general, matches, sounds,
                englishThesaurus = if (kannada) null else exact?.let(science::thesaurusFor)?.takeUnless { it.isEmpty },
                kannadaThesaurus = if (kannada) science.thesaurusForKannada(query) else null,
                alarWord = alarWord,
                alarGlosses = alarWord?.let { DictionaryText.glosses(it.definitions) } ?: emptyList(),
                alarSynonyms = alarWord?.let(alar::synonyms) ?: emptyList(),
                similar = if (hits.isEmpty() || (!kannada && hits[0].score in 30..99)) science.similar(query) else emptyList()
            )
        }
    }
}
