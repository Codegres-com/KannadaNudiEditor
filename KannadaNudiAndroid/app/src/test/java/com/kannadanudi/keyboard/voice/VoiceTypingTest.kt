package com.kannadanudi.keyboard.voice

import android.speech.SpeechRecognizer
import com.kannadanudi.keyboard.voice.VoiceTyping.Problem
import org.junit.Assert.assertEquals
import org.junit.Test

class VoiceTypingTest {

    @Test
    fun `words appear and are corrected while speaking`() {
        val phrase = LivePhrase()
        assertEquals("ನಾನು", phrase.hear("ನಾನು"))
        assertEquals("ನಾನು ಶಾಲೆ", phrase.hear("ನಾನು ಶಾಲೆ"))
        assertEquals("ನಾನು ಶಾಲೆಗೆ ಹೋಗುತ್ತೇನೆ", phrase.hear("ನಾನು  ಶಾಲೆಗೆ ಹೋಗುತ್ತೇನೆ "))
    }

    @Test
    fun `words already heard survive an error or an empty result`() {
        val phrase = LivePhrase()
        phrase.hear("ನಾನು ಶಾಲೆಗೆ")
        assertEquals("ನಾನು ಶಾಲೆಗೆ", phrase.hear(""))
        phrase.clear()
        assertEquals("", phrase.hear(" "))
    }

    @Test
    fun `typing while speaking keeps the shown words and adds only later ones`() {
        val phrase = LivePhrase()
        phrase.hear("ನಾನು ಶಾಲೆಗೆ")
        phrase.keepShown()
        assertEquals("", phrase.hear("ನಾನು ಶಾಲೆಗೆ"))
        assertEquals("ಹೋಗುತ್ತೇನೆ", phrase.hear("ನಾನು ಶಾಲೆಗೆ ಹೋಗುತ್ತೇನೆ"))
        phrase.clear()
        assertEquals("ಮತ್ತೆ", phrase.hear("ಮತ್ತೆ"))
    }

    @Test
    fun `spaces fit the text around the phrase`() {
        fun live(before: Char?, after: Char?) = LivePhrase.spaced("ಮನೆ", before, after, complete = false)
        fun complete(before: Char?, after: Char?) = LivePhrase.spaced("ಮನೆ", before, after, complete = true)

        assertEquals("ಮನೆ", live(null, null))
        assertEquals("ಮನೆ ", complete(null, null))
        assertEquals("ಮನೆ ", complete(' ', null))
        assertEquals(" ಮನೆ ", complete('ಕ', 'ಕ'))
        assertEquals(" ಮನೆ", complete('.', '.'))
        assertEquals("ಮನೆ", complete('(', ')'))
        assertEquals("ಮನೆ", complete('\n', ' '))
        assertEquals("? ", LivePhrase.spaced("?", 'ಕ', null, complete = true))
    }

    @Test
    fun `a pause in speaking starts listening again at once`() {
        assertEquals(Recovery.Retry(0), Recovery.after(SpeechRecognizer.ERROR_NO_MATCH, 0))
        assertEquals(Recovery.Retry(0), Recovery.after(SpeechRecognizer.ERROR_SPEECH_TIMEOUT, 0))
    }

    @Test
    fun `failures are retried more and more slowly, then reported`() {
        val busy = (1..5).map { Recovery.after(SpeechRecognizer.ERROR_RECOGNIZER_BUSY, it) }
        assertEquals(
            listOf(250L, 500L, 1000L, 2000L).map { Recovery.Retry(it) } + Recovery.GiveUp(Problem.UNAVAILABLE),
            busy
        )
        assertEquals(Recovery.Retry(500), Recovery.after(SpeechRecognizer.ERROR_NETWORK, 2))
        assertEquals(Recovery.GiveUp(Problem.NETWORK), Recovery.after(SpeechRecognizer.ERROR_NETWORK, 3))
        // A recogniser that keeps ending at once must not be restarted forever
        assertEquals(Recovery.GiveUp(Problem.UNAVAILABLE), Recovery.after(SpeechRecognizer.ERROR_NO_MATCH, 5))
    }

    @Test
    fun `problems that a retry cannot fix are reported at once`() {
        fun first(error: Int) = Recovery.after(error, 1)
        assertEquals(Recovery.GiveUp(Problem.PERMISSION), first(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS))
        assertEquals(Recovery.GiveUp(Problem.LANGUAGE), first(SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED))
        assertEquals(Recovery.GiveUp(Problem.LANGUAGE), first(SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE))
    }
}
