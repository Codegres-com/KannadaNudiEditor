package com.kannadanudi.keyboard.dictionary

import com.kannadanudi.keyboard.KeyboardLayout
import com.kannadanudi.keyboard.TransliterationEngine

/**
 * Turns English letters typed with any system keyboard into Kannada, one key at a time, with the
 * Baraha layout ("mane" -> ಮನೆ), as the search box on nudiweb.com/dictionary/ does.
 */
class KannadaTyping {
    /** Replace the characters from [start] to [end] with [text]. */
    class Edit(val start: Int, val end: Int, val text: String)

    private val engine = TransliterationEngine().apply { setLayout(KeyboardLayout.Baraha) }
    private var cursor = -1 // where the last key ended; typing anywhere else starts a new letter

    fun reset() {
        engine.clearBuffer()
        cursor = -1
    }

    /**
     * [removed] at [start] was replaced by [inserted]. Returns the edit that makes it Kannada, or
     * null to leave the text alone (deleted, pasted or swiped text, and Kannada keyboards).
     */
    fun onChanged(start: Int, removed: String, inserted: String): Edit? {
        // Keyboards that compose a word send the whole word again with one more letter.
        val key = if (inserted.startsWith(removed)) inserted.drop(removed.length) else inserted
        if (key.length != 1) {
            reset()
            return null
        }
        val end = start + inserted.length
        if (end - 1 != cursor) engine.clearBuffer()
        val result = engine.getTransliteration(key)
        val from = maxOf(0, end - 1 - result.backspaceCount)
        cursor = from + result.text.length
        return if (result.text == key && result.backspaceCount == 0) null else Edit(from, end, result.text)
    }
}
