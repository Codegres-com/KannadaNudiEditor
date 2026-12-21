package com.kannadanudi.keyboard.dictionary

/** One sense of an English science term. */
class Sense(
    val pronunciation: String,
    val definition: String,
    val kannada: List<String>,
    val examples: List<String>,
    val see: List<String>
)

/** An English headword of the science dictionary, with its normalised search fields. */
class ScienceEntry(val id: Int, val word: String, val senses: List<Sense>) {
    val key = DictionaryText.normEn(word)
    val aliases: List<String> = senses.mapNotNull { s ->
        ALIAS.find(s.definition)?.groupValues?.get(1)?.trim()
    }
    val aliasKeys = aliases.map(DictionaryText::normEn)
    val text = DictionaryText.normEn(senses.joinToString(" ") { it.definition })
    val kannada = senses.flatMap { it.kannada }.map(DictionaryText::normKn)
    val pronunciations = senses.map { DictionaryText.normKn(it.pronunciation) }.filter { it.isNotEmpty() }

    private companion object {
        /** "Or Zoomastigina, the class of …", "Also called Scottish terrier, …" */
        val ALIAS = Regex("^(?:or|also called|also known as)\\s+([^,;.]+)", RegexOption.IGNORE_CASE)
    }
}

class ScienceHit(val score: Int, val entry: ScienceEntry)

/** One numbered meaning in Alar: a part of speech ("n.") and an English definition. */
class Definition(val type: String, val text: String)

/** A Kannada headword of the general dictionary (Alar). */
class AlarEntry(val word: String, val phone: String, val definitions: List<Definition>, val score: Int = 0)

/** A Kannada word whose Alar definition uses the English word that was searched. */
class AlarMatch(val word: String, val definition: String, val matchedWord: String, var score: Double) {
    val hits = HashSet<Int>()
}

class EnglishThesaurus(
    val kannada: List<String>,
    val english: List<String>,
    val related: List<ScienceEntry>
) {
    val isEmpty get() = kannada.isEmpty() && english.isEmpty() && related.isEmpty()
}

class KannadaThesaurus(val english: List<ScienceEntry>, val synonyms: List<String>)
