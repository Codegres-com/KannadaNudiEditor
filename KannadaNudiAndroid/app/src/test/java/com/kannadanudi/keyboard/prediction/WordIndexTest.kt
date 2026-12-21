package com.kannadanudi.keyboard.prediction

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WordIndexTest {
    private fun index(text: String) = WordIndex(text.toByteArray(Charsets.UTF_8))

    @Test
    fun `most used words come first`() {
        val ix = index("ಮನ\t5\nಮನೆ\t60\nಮನೆಗೆ\t40\nಮನೆತನ\nಮನೆಯ\t50\nಮರ\t70\n")
        assertEquals(listOf("ಮನೆ", "ಮನೆಯ", "ಮನೆಗೆ", "ಮನೆತನ"), ix.search("ಮನೆ"))
        assertEquals(listOf("ಮನ", "ಮನೆ", "ಮನೆಯ"), ix.search("ಮನ", 3))
        assertEquals(listOf("ಮರ"), ix.search("ಮರ"))
    }

    @Test
    fun `edges and Windows line endings`() {
        val ix = index("ಅ\r\nಮನೆ\t60\r\nಹೂ\t3")
        assertEquals(listOf("ಅ"), ix.search("ಅ"))
        assertEquals(listOf("ಮನೆ"), ix.search("ಮ"))
        assertEquals(listOf("ಹೂ"), ix.search("ಹ"))
        assertEquals(emptyList<String>(), ix.search("ಕ"))
        assertEquals(emptyList<String>(), ix.search("ಹೂವು"))
        assertEquals(emptyList<String>(), ix.search(""))
        assertEquals(emptyList<String>(), index("").search("ಅ"))
    }

    @Test
    fun `shipped list is sorted and suggests everyday forms`() {
        val bytes = File("src/main/assets/kannada_wordList.txt").readBytes()
        val words = String(bytes, Charsets.UTF_8).lines().filter { it.isNotEmpty() }.map { it.substringBefore('\t') }
        assertTrue(words.size > 400_000)
        assertTrue(words.zipWithNext().all { (a, b) -> a < b })
        val ix = WordIndex(bytes)
        for ((typed, wanted) in listOf("ಮನೆ" to "ಮನೆಯಲ್ಲಿ", "ಪುಸ್ತಕ" to "ಪುಸ್ತಕದಲ್ಲಿ", "ಶಾಲೆ" to "ಶಾಲೆಯಲ್ಲಿ", "ರಾಜ್ಯ" to "ರಾಜ್ಯದಲ್ಲಿ")) {
            val got = ix.search(typed)
            assertEquals(typed, got.first())
            assertTrue("$typed -> $got", wanted in got)
        }
        // The first letter alone matches the most words; it must still be instant on a phone.
        ix.search("ಅ")
        val t = System.nanoTime()
        ix.search("ಅ")
        assertTrue((System.nanoTime() - t) / 1e6 < 100)
    }
}
