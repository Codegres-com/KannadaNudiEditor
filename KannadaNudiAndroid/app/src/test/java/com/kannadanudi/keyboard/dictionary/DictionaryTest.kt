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
    fun `common Kannada words are found`() {
        for (w in COMMON) assertEquals(w, search(w).general.first().word)
    }

    @Test
    fun `suggestions include the general dictionary`() {
        assertTrue("ಮನೆ" in suggest("ಮನ"))
        assertTrue("ಪುಸ್ತಕ" in suggest("ಪುಸ್ತ"))
        assertTrue("ನೀರು" in suggest("ನೀರ್"))
        assertTrue("water" in suggest("wat"))
        assertTrue("ಮನೆ" in suggest("mane"))
        assertTrue("ನೀರು" in suggest("neer"))
        assertTrue("Heart" in suggest("Heart") || "heart" in suggest("Heart"))
        for (w in COMMON) assertEquals(w, suggest(w).first())
        for (q in listOf("", " ", "?", "್", "a", "ಅ", "😀", "water li", "zzzz")) assertTrue(suggest(q).size <= 8)
    }

    @Test
    fun `English letters are typed as Kannada`() {
        assertEquals("ಮನೆ", type("mane"))
        assertEquals("ನೀರು", type("nIru"))
        assertEquals("ಕನ್ನಡ", type("kannaDa"))
        assertEquals("ಹಕ್ಕಿ", type("hakki"))
        assertEquals("ಪುಸ್ತಕ", type("pustaka"))
        assertEquals("ಮನೆ ಮರ", type("mane mara"))
        assertEquals("ಮನೆ", type("ಮನೆ"))
    }

    @Test
    fun `pasted and deleted text is not converted`() {
        val typing = KannadaTyping()
        assertNull(typing.onChanged(0, "", "heart"))
        assertNull(typing.onChanged(4, "t", ""))
    }

    /** Types [keys] one by one, as a keyboard does. */
    private fun type(keys: String): String {
        val typing = KannadaTyping()
        val text = StringBuilder()
        for (k in keys) {
            text.append(k)
            typing.onChanged(text.length - 1, "", k.toString())?.let { text.replace(it.start, it.end, it.text) }
        }
        return text.toString()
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

    private fun suggest(q: String) = DictionaryRepository.suggest(science, alar, q)

    private fun search(q: String) = DictionaryRepository.search(science, alar, q.trim())

    private companion object {
        val COMMON = ("ಮನೆ ನೀರು ಊಟ ಮರ ಹೂವು ಹಣ್ಣು ತಾಯಿ ತಂದೆ ಅಮ್ಮ ಅಪ್ಪ ಅಣ್ಣ ಅಕ್ಕ ಮಗು ಹುಡುಗ ಹುಡುಗಿ ಶಾಲೆ ಪುಸ್ತಕ ದಿನ " +
            "ರಾತ್ರಿ ಸೂರ್ಯ ಚಂದ್ರ ಆಕಾಶ ಭೂಮಿ ಮಳೆ ಗಾಳಿ ಬೆಂಕಿ ನಾಯಿ ಬೆಕ್ಕು ಆನೆ ಹಕ್ಕಿ ಹಾಲು ಅನ್ನ ಕನ್ನಡ ಪ್ರೀತಿ ಸ್ನೇಹ ಸತ್ಯ " +
            "ಕೆಲಸ ಹಣ ದೇವರು ಕಣ್ಣು ಕೈ ತಲೆ ಹೊಟ್ಟೆ ಹೃದಯ ಒಂದು ನಾನು ದೊಡ್ಡ ಕೆಂಪು ಮಾಡು ಹೋಗು ನೋಡು ಓದು ಊರು ನಗರ ಹಳ್ಳಿ " +
            "ನದಿ ಸಮುದ್ರ ಚಿನ್ನ ಉಪ್ಪು ಸ್ವಾತಂತ್ರ್ಯ ವಿಜ್ಞಾನ ಸರ್ಕಾರ ಆರೋಗ್ಯ ಆಸ್ಪತ್ರೆ ಬೆಳಕು ಸಂತೋಷ").split(' ')
        val DATA = File("../../KannadaNudiWeb/wwwroot/dictionary")
        val science by lazy { ScienceDictionary.parse(File(DATA, "zoology.json").readText()) }
        val alar by lazy { AlarDictionary { p -> File(DATA, "alar/$p").takeIf { it.exists() }?.readText() } }
    }
}
