package com.kannadanudi.keyboard.dictionary

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Runs the dictionary code on the real data in KannadaNudiWeb/wwwroot/dictionary. */
class DictionaryTest {

    @Test
    fun `English headword gives Kannada meanings`() {
        val r = search("heart")
        assertEquals(100, r.science.first().score)
        assertEquals("heart", r.science.first().entry.key)
        assertTrue("ಹೃದಯ" in r.science.first().entry.kannada)
        assertNotNull(r.englishThesaurus)
    }

    @Test
    fun `Kannada headword gives English meanings`() {
        val r = search("ಹಕ್ಕಿ")
        assertEquals("ಹಕ್ಕಿ", r.general.first().word)
        assertTrue("bird" in r.alarGlosses)
        assertTrue(r.kannadaThesaurus!!.english.isNotEmpty())
    }

    @Test
    fun `everyday English word is found in the general dictionary`() {
        assertEquals("ನೀರು", search("water").matches.first().word)
    }

    @Test
    fun `Kannada in English letters is found by pronunciation`() {
        assertEquals("ಮನೆ", search("mane").sounds.first().word)
        assertEquals("ನೀರು", search("neeru").sounds.first().word)
    }

    @Test
    fun `spelling mistakes find the closest word`() {
        assertTrue(science.search("abdomin").any { it.entry.key == "abdomen" })
        assertTrue("Abdomen" in science.similar("abdomin"))
    }

    @Test
    fun `odd queries are harmless`() {
        for (q in listOf("", " ", "?", "(", "a", "ಅ", "್", "zzzzzzzz", "'", "\\E", "123", "é", "😀", "the of")) search(q)
        assertTrue(search("😀").isEmpty)
        assertNull(science.find(""))
    }

    @Test
    fun `every entry is under exactly one browse letter`() {
        assertEquals(science.entries.size, (('a'..'z') + '0').sumOf { science.browse(it).size })
    }

    @Test
    fun `every general dictionary file boundary can be looked up`() {
        val first = org.json.JSONObject(File(DATA, "alar/index.json").readText()).getJSONArray("kn")
        for (i in 0 until first.length()) {
            val word = first.getString(i)
            assertEquals(word, alar.kannada(word).first().word)
        }
    }

    private fun search(q: String) = DictionaryRepository.search(science, alar, q.trim())

    private companion object {
        val DATA = File("../../KannadaNudiWeb/wwwroot/dictionary")
        val science by lazy { ScienceDictionary.parse(File(DATA, "zoology.json").readText()) }
        val alar by lazy { AlarDictionary { p -> File(DATA, "alar/$p").takeIf { it.exists() }?.readText() } }
    }
}
