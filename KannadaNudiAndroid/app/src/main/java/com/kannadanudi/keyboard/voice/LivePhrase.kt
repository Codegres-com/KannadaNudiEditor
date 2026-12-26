package com.kannadanudi.keyboard.voice

/**
 * The phrase being spoken. The recogniser sends the whole phrase again each time it hears more, often
 * correcting earlier words, so the text on screen is rewritten until the phrase is complete.
 */
internal class LivePhrase {

    private var words = emptyList<String>()
    private var kept = 0

    /**
     * Takes in the phrase as heard so far and returns the words to show, without the kept ones. If [heard]
     * is blank (the recogniser stopped with an error, or has nothing better), the last words still stand.
     */
    fun hear(heard: String): String {
        val now = heard.split(SPACES).filter { it.isNotEmpty() }
        if (now.isNotEmpty()) words = now
        return words.drop(kept).joinToString(" ")
    }

    /**
     * The user typed or moved the cursor while speaking: the words shown so far stay as they are, and only
     * the words that follow them are still to be shown.
     */
    fun keepShown() {
        kept = words.size
    }

    fun clear() {
        words = emptyList()
        kept = 0
    }

    companion object {
        private val SPACES = Regex("\\s+")
        private const val CLOSING = ".,?!;:।)]}"
        private const val OPENING = "([{\"'“‘"

        /** [words] with the spaces needed between the characters [before] and [after] them. */
        fun spaced(words: String, before: Char?, after: Char?, complete: Boolean): String {
            val start = before != null && !before.isWhitespace() && before !in OPENING && words.first() !in CLOSING
            // At the end of the text, the space for the next word is only added once the phrase is complete
            val end = if (after == null) complete else !after.isWhitespace() && after !in CLOSING
            return (if (start) " " else "") + words + (if (end) " " else "")
        }
    }
}
