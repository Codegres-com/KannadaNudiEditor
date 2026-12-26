package com.kannadanudi.keyboard.voice

import android.text.Spanned
import android.text.style.UnderlineSpan
import android.view.inputmethod.InputConnection
import android.widget.EditText

/** Writes spoken words into a text box of this app, underlined until the phrase is complete. */
internal class EditTextPhrase(private val box: EditText) {

    private val phrase = LivePhrase()
    private val underline = UnderlineSpan() // also marks where the phrase is when text around it changes
    private var shown = ""
    private var next: Char? = null // the character after the phrase

    fun show(heard: String) = write(heard, complete = false)

    fun finish(heard: String) {
        write(heard, complete = true)
        box.text.removeSpan(underline)
        shown = ""
        phrase.clear()
    }

    private fun write(heard: String, complete: Boolean) {
        val text = box.text
        var start = text.getSpanStart(underline)
        var end = text.getSpanEnd(underline)
        if (shown.isNotEmpty() &&
            (start < 0 || text.substring(start, end) != shown || text.getOrNull(end) != next)
        ) { // edited by the user while speaking: carry on at the cursor
            phrase.keepShown()
            text.removeSpan(underline)
            shown = ""
        }

        val words = phrase.hear(heard)
        if (words.isEmpty()) return
        if (shown.isEmpty()) {
            start = box.selectionEnd.let { if (it < 0) text.length else it }
            end = start
        }
        val written = LivePhrase.spaced(words, text.getOrNull(start - 1), text.getOrNull(end), complete)
        if (written == shown) return

        val cursorFollows = box.selectionStart == end && box.selectionEnd == end
        text.replace(start, end, written)
        end = start + written.length
        text.setSpan(underline, start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (cursorFollows) box.setSelection(end)
        shown = written
        next = text.getOrNull(end)
    }
}

/**
 * Writes spoken words into the app that the keyboard is typing in, as composing text until the phrase is
 * complete. If [canCompose] is false the field cannot show text that still changes, and gets whole phrases.
 */
internal class ComposingPhrase(
    private val connection: () -> InputConnection?,
    private val canCompose: () -> Boolean
) {
    private val phrase = LivePhrase()
    private var composing = false
    private var regionReported = false
    private var before: Char? = null
    private var after: Char? = null

    fun show(heard: String) = write(heard, complete = false)

    fun finish(heard: String) {
        write(heard, complete = true)
        phrase.clear()
    }

    private fun write(heard: String, complete: Boolean) {
        val words = phrase.hear(heard)
        val input = connection() ?: return
        if (words.isEmpty() || !complete && !canCompose()) return
        if (!composing) {
            before = input.getTextBeforeCursor(1, 0)?.lastOrNull()
            after = input.getTextAfterCursor(1, 0)?.firstOrNull()
            regionReported = false
        }
        val written = LivePhrase.spaced(words, before, after, complete)
        if (complete) input.commitText(written, 1) else input.setComposingText(written, 1)
        composing = !complete
    }

    /** Call before typing anything else: the next key press would otherwise replace the spoken words. */
    fun keepShown() {
        if (!composing) return
        composing = false
        phrase.keepShown()
        connection()?.finishComposingText()
    }

    /** Call with every selection update, to notice that the user moved the cursor or the app changed the text. */
    fun onSelection(start: Int, end: Int, regionEnd: Int) {
        if (!composing) return
        // Until the phrase's own first update arrives, this is about the text before it. Some apps never
        // report the composing region.
        if (regionEnd < 0 && !regionReported) return
        regionReported = true
        if (start != regionEnd || end != regionEnd) keepShown()
    }
}
