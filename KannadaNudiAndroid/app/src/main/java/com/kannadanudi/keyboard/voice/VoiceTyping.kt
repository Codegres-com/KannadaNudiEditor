package com.kannadanudi.keyboard.voice

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Realtime voice typing, shared by the keyboard and the app's own screens. Words are reported while they
 * are being spoken, and the microphone stays on from [start] until [stop]. Use on the main thread only.
 */
class VoiceTyping(private val context: Context, private val listener: Listener) {

    interface Listener {
        /** More was heard. [text] is the whole phrase so far; earlier words may have been corrected. */
        fun onPhrase(text: String)

        /** The phrase is complete. If [text] is blank, the words last given to [onPhrase] stand. */
        fun onPhraseEnd(text: String)

        /** The microphone is off, because of [problem] unless it is null. */
        fun onStopped(problem: Problem?)
    }

    enum class Problem(val english: String, val kannada: String) {
        PERMISSION(
            "Microphone permission is needed for voice typing",
            "ಧ್ವನಿ ಟೈಪಿಂಗ್‌ಗೆ ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಬೇಕು"
        ),
        MICROPHONE(
            "Another app is using the microphone",
            "ಬೇರೆ ಆ್ಯಪ್ ಮೈಕ್ರೊಫೋನ್ ಬಳಸುತ್ತಿದೆ"
        ),
        NETWORK(
            "Voice typing stopped. Check your internet connection.",
            "ಧ್ವನಿ ಟೈಪಿಂಗ್ ನಿಂತಿದೆ. ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ."
        ),
        LANGUAGE(
            "Speech recognition for this language is not available. Update the Google app and try again.",
            "ಈ ಭಾಷೆಯ ಧ್ವನಿ ಗ್ರಹಿಕೆ ಲಭ್ಯವಿಲ್ಲ. Google ಆ್ಯಪ್ ಅಪ್‌ಡೇಟ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ."
        ),
        NO_SERVICE(
            "Voice typing needs the Google app. Install or enable it and try again.",
            "ಧ್ವನಿ ಟೈಪಿಂಗ್‌ಗೆ Google ಆ್ಯಪ್ ಬೇಕು. ಅದನ್ನು ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ."
        ),
        UNAVAILABLE(
            "Voice typing stopped. Tap the microphone to try again.",
            "ಧ್ವನಿ ಟೈಪಿಂಗ್ ನಿಂತಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಮೈಕ್ರೊಫೋನ್ ಟ್ಯಾಪ್ ಮಾಡಿ."
        )
    }

    /** The user wants the microphone on. */
    var isListening = false
        private set

    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var service = 0 // position in services()
    private var language = KANNADA
    private var failures = 0 // sessions in a row that failed

    // The current recogniser session. It can outlast isListening by a moment, to deliver the last words.
    private var sessionOpen = false
    private var sessionStart = 0L
    private var heard = false
    private var segmented = false

    /** Turns the microphone on or, if it is on already, goes on in this [language]. */
    fun start(language: String = KANNADA) {
        if (isListening && language == this.language) return
        closeSession()
        if (language != this.language) {
            this.language = language
            service = 0
            release()
        }
        failures = 0
        isListening = true
        listen()
    }

    /** Turns the microphone off. Words already spoken may still arrive. */
    fun stop() {
        if (!isListening) return
        isListening = false
        main.removeCallbacksAndMessages(null)
        if (sessionOpen) recognizer?.stopListening()
        listener.onStopped(null)
    }

    /** Turns the microphone off at once. The words shown so far stand, and nothing arrives after this. */
    fun cancel() {
        closeSession()
        if (!isListening) return
        isListening = false
        listener.onStopped(null)
    }

    fun destroy() {
        cancel()
        release()
    }

    private fun listen() {
        val recognizer = recognizer ?: create() ?: return giveUp(Problem.NO_SERVICE)
        sessionOpen = true
        sessionStart = SystemClock.elapsedRealtime()
        heard = false
        segmented = false
        try {
            recognizer.startListening(request())
        } catch (e: Exception) {
            sessionOpen = false
            giveUp(Problem.UNAVAILABLE)
        }
    }

    private fun request() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // One session for many phrases: restarting after each phrase misses the words spoken meanwhile.
            // Services without this feature ignore it. Google's reads the length as an Int, not a Long.
            putExtra(
                RecognizerIntent.EXTRA_SEGMENTED_SESSION,
                RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS
            )
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, SESSION_SILENCE_MS)
        }
    }

    private fun create(): SpeechRecognizer? {
        val services = services()
        if (service !in services.indices) return null
        val component = services[service]
        val created = if (component == null) SpeechRecognizer.createSpeechRecognizer(context)
        else SpeechRecognizer.createSpeechRecognizer(context, component)
        created.setRecognitionListener(Session(created))
        recognizer = created
        return created
    }

    /** The phone's default recogniser (null), then Google's, for phones whose default has no Kannada. */
    private fun services(): List<ComponentName?> {
        val installed = context.packageManager
            .queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
            .map { ComponentName(it.serviceInfo.packageName, it.serviceInfo.name) }
        if (installed.isEmpty()) return emptyList()
        return listOf(null) + installed.filter { it.packageName in GOOGLE_SERVICES }
    }

    private fun release() {
        recognizer?.destroy()
        recognizer = null
    }

    private fun closeSession() {
        main.removeCallbacksAndMessages(null)
        if (!sessionOpen) return
        sessionOpen = false
        recognizer?.cancel()
        listener.onPhraseEnd("")
    }

    private fun giveUp(problem: Problem) {
        release()
        val another = problem == Problem.LANGUAGE || problem == Problem.UNAVAILABLE
        if (another && service + 1 < services().size) {
            service++
            failures = 0
            listen()
            return
        }
        service = 0
        isListening = false
        listener.onStopped(problem)
    }

    private inner class Session(private val owner: SpeechRecognizer) : RecognitionListener {

        private val isCurrent get() = sessionOpen && recognizer === owner

        override fun onPartialResults(partialResults: Bundle?) {
            val text = partialResults.text()
            if (!isCurrent || text.isBlank()) return
            heard = true
            listener.onPhrase(text)
        }

        override fun onSegmentResults(segmentResults: Bundle) {
            if (!isCurrent) return
            val text = segmentResults.text()
            segmented = true
            if (text.isNotBlank()) heard = true
            listener.onPhraseEnd(text)
        }

        override fun onResults(results: Bundle?) {
            if (!isCurrent) return
            val text = results.text()
            if (text.isNotBlank()) heard = true
            // Segments have already delivered their text, which must not be typed twice
            end(if (segmented) "" else text, SpeechRecognizer.ERROR_NO_MATCH)
        }

        override fun onEndOfSegmentedSession() {
            if (isCurrent) end("", SpeechRecognizer.ERROR_NO_MATCH)
        }

        override fun onError(error: Int) {
            if (isCurrent) end("", error)
        }

        private fun end(text: String, error: Int) {
            sessionOpen = false
            listener.onPhraseEnd(text)
            if (!isListening) return

            val silence = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
            val quick = SystemClock.elapsedRealtime() - sessionStart < QUICK_END_MS
            failures = when {
                silence && (heard || !quick) -> 0
                heard -> 1
                else -> failures + 1
            }
            when (val next = Recovery.after(error, failures)) {
                is Recovery.GiveUp -> giveUp(next.problem)
                is Recovery.Retry ->
                    if (next.delayMs == 0L) {
                        listen()
                    } else {
                        release() // a recogniser that failed may stay busy or disconnected
                        main.postDelayed({ listen() }, next.delayMs)
                    }
            }
        }

        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun Bundle?.text() =
        this?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

    companion object {
        const val KANNADA = "kn-IN"

        private const val SESSION_SILENCE_MS = 5000
        private const val QUICK_END_MS = 1000L
        private val GOOGLE_SERVICES = setOf("com.google.android.googlequicksearchbox", "com.google.android.tts")
    }
}

/** What to do when a recogniser session ends while the microphone should stay on. */
internal sealed class Recovery {

    data class Retry(val delayMs: Long) : Recovery()
    data class GiveUp(val problem: VoiceTyping.Problem) : Recovery()

    companion object {
        /** [failures] is the number of sessions in a row that failed. A pause in speaking is not a failure. */
        fun after(error: Int, failures: Int): Recovery {
            val (problem, attempts) = when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> VoiceTyping.Problem.PERMISSION to 1
                SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,
                SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> VoiceTyping.Problem.LANGUAGE to 1
                SpeechRecognizer.ERROR_NETWORK,
                SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> VoiceTyping.Problem.NETWORK to 3
                SpeechRecognizer.ERROR_AUDIO -> VoiceTyping.Problem.MICROPHONE to 3
                else -> VoiceTyping.Problem.UNAVAILABLE to 5
            }
            return when {
                failures >= attempts -> GiveUp(problem)
                failures == 0 -> Retry(0)
                else -> Retry(250L shl (failures - 1))
            }
        }
    }
}
