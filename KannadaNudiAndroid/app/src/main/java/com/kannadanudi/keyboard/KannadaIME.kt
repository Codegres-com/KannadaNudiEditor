package com.kannadanudi.keyboard

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.inputmethodservice.InputMethodService
import android.inputmethodservice.Keyboard
import android.inputmethodservice.KeyboardView
import android.net.Uri
import android.provider.Settings
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnAttach
import androidx.core.view.updatePadding
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.kannadanudi.keyboard.prediction.DictionaryLoader
import com.kannadanudi.keyboard.ui.CandidatesAdapter
import com.kannadanudi.keyboard.voice.ComposingPhrase
import com.kannadanudi.keyboard.voice.VoiceTyping
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.ArrayList

class KannadaIME : InputMethodService(), KeyboardView.OnKeyboardActionListener {

    private lateinit var keyboardView: KeyboardView
    private lateinit var qwertyKeyboard: Keyboard
    private lateinit var nudiKeyboard: Keyboard
    private lateinit var nudiShiftedKeyboard: Keyboard
    private lateinit var numberpadKeyboard: Keyboard
    private var isCaps = false
    private val transliterationEngine = TransliterationEngine()
    private lateinit var voice: VoiceTyping
    private val spokenText = ComposingPhrase(
        connection = { currentInputConnection },
        canCompose = { currentInputEditorInfo?.inputType != InputType.TYPE_NULL }
    )

    private lateinit var dictionaryLoader: DictionaryLoader
    private lateinit var candidatesAdapter: CandidatesAdapter
    private lateinit var candidatesView: RecyclerView

    private val mainScope = MainScope()

    override fun onCreate() {
        super.onCreate()
        dictionaryLoader = DictionaryLoader(this)
        dictionaryLoader.loadDictionary()
        LanguageManager.init(this)
        voice = VoiceTyping(this, object : VoiceTyping.Listener {
            override fun onPhrase(text: String) {
                transliterationEngine.clearBuffer()
                spokenText.show(text)
            }

            override fun onPhraseEnd(text: String) {
                transliterationEngine.clearBuffer()
                spokenText.finish(text)
            }

            override fun onStopped(problem: VoiceTyping.Problem?) {
                if (problem != null) {
                    val message = LanguageManager.getString(problem.english, problem.kannada)
                    Toast.makeText(this@KannadaIME, message, Toast.LENGTH_LONG).show()
                }
            }
        })
    }

    override fun onCreateInputView(): View {
        val rootView = layoutInflater.inflate(R.layout.keyboard_view, null)
        keyboardView = rootView.findViewById(R.id.keyboard)
        candidatesView = rootView.findViewById(R.id.rv_candidates)

        // On Android 15+ the keyboard window is edge-to-edge too: keep the last row of keys above
        // the navigation bar. On older versions the system does this and the inset here is 0.
        ViewCompat.setOnApplyWindowInsetsListener(rootView) { v, insets ->
            v.updatePadding(bottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom)
            insets
        }
        rootView.doOnAttach { ViewCompat.requestApplyInsets(it) }
        // Dark navigation buttons, as the keyboard background is light
        window.window?.let {
            WindowCompat.getInsetsController(it, rootView).isAppearanceLightNavigationBars = true
        }


        qwertyKeyboard = Keyboard(this, R.xml.qwerty)
        nudiKeyboard = Keyboard(this, R.xml.nudi_layout)
        nudiShiftedKeyboard = Keyboard(this, R.xml.nudi_layout_shifted)
        numberpadKeyboard = Keyboard(this, R.xml.numberpad_layout)

        val switchButton = rootView.findViewById<TextView>(R.id.tv_switch_keyboard)
        switchButton.setOnClickListener {
            val imeManager = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
            imeManager.showInputMethodPicker()
        }

        // Setup Candidates View
        candidatesAdapter = CandidatesAdapter { word ->
            pickCandidate(word)
        }
        candidatesView.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        candidatesView.adapter = candidatesAdapter

        // Default to Nudi
        keyboardView.keyboard = nudiKeyboard
        keyboardView.setOnKeyboardActionListener(this)

        return rootView
    }

    override fun onStartInput(attribute: EditorInfo?, restarting: Boolean) {
        super.onStartInput(attribute, restarting)
        spokenText.keepShown()
        transliterationEngine.clearBuffer()
        // Default to Nudi (Direct)
        transliterationEngine.setLayout(KeyboardLayout.Nudi)
    }

    override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)

        keyboardView.visibility = View.VISIBLE
        keyboardView.keyboard = nudiKeyboard
        keyboardView.invalidateAllKeys()
        updateCandidates()
    }

    override fun onFinishInputView(finishingInput: Boolean) {
        // The keyboard is closing or moving to another field: do not keep recording
        spokenText.keepShown()
        voice.cancel()
        super.onFinishInputView(finishingInput)
    }

    override fun onUpdateSelection(
        oldSelStart: Int, oldSelEnd: Int, newSelStart: Int, newSelEnd: Int, candidatesStart: Int, candidatesEnd: Int
    ) {
        super.onUpdateSelection(oldSelStart, oldSelEnd, newSelStart, newSelEnd, candidatesStart, candidatesEnd)
        spokenText.onSelection(newSelStart, newSelEnd, candidatesEnd)
    }

    override fun onKey(primaryCode: Int, keyCodes: IntArray?) {
        val inputConnection = currentInputConnection ?: return
        if (primaryCode !in KEYS_THAT_DO_NOT_TYPE) spokenText.keepShown()

        when (primaryCode) {
            Keyboard.KEYCODE_DELETE -> {
                handleBackspace(inputConnection)
            }
            Keyboard.KEYCODE_SHIFT -> {
                isCaps = !isCaps
                if (keyboardView.keyboard == qwertyKeyboard || keyboardView.keyboard == numberpadKeyboard) {
                    keyboardView.isShifted = isCaps
                } else {
                    keyboardView.keyboard = if (isCaps) nudiShiftedKeyboard else nudiKeyboard
                }
                keyboardView.invalidateAllKeys()
            }
            Keyboard.KEYCODE_DONE -> {
                inputConnection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER))
                inputConnection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER))
            }
            10 -> { // Custom Enter Key (Numberpad)
                inputConnection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER))
                inputConnection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER))
            }
            -102 -> { // MIC Code
                checkAudioPermissionAndListen()
            }
            -200 -> { // Switch to Nudi
                isCaps = false
                transliterationEngine.setLayout(KeyboardLayout.Nudi)
                keyboardView.keyboard = nudiKeyboard
                keyboardView.invalidateAllKeys()
            }
            -201 -> { // Switch to Qwerty (English)
                isCaps = false
                keyboardView.isShifted = false
                transliterationEngine.setLayout(KeyboardLayout.English)
                keyboardView.keyboard = qwertyKeyboard
                keyboardView.invalidateAllKeys()
            }
            -2 -> { // Switch to Numberpad
                keyboardView.keyboard = numberpadKeyboard
                keyboardView.invalidateAllKeys()
            }
            else -> {
                var code = primaryCode.toChar()
                if (Character.isLetter(code) && isCaps) {
                    code = Character.toUpperCase(code)
                }

                // Process through Transliteration Engine
                val keyString = code.toString()

                // Get context for Matra handling
                val textBefore = inputConnection.getTextBeforeCursor(1, 0)
                val lastChar = if (!textBefore.isNullOrEmpty()) textBefore[0] else null

                val result = transliterationEngine.getTransliteration(keyString, lastChar)

                if (result.backspaceCount > 0) {
                    inputConnection.deleteSurroundingText(result.backspaceCount, 0)
                }

                inputConnection.commitText(result.text, 1)
            }
        }
        updateCandidates()
    }

    private fun handleBackspace(inputConnection: InputConnection) {
        // Clear buffer on backspace to prevent state desynchronization
        // This treats backspace as "commit current and delete previous char"
        transliterationEngine.clearBuffer()
        inputConnection.deleteSurroundingText(1, 0)
    }

    private fun updateCandidates() {
        mainScope.launch {
            val inputConnection = currentInputConnection ?: return@launch
            val textBeforeCursor = inputConnection.getTextBeforeCursor(50, 0)?.toString() ?: ""

            // Simple tokenization: take last word
            val lastWord = textBeforeCursor.split(Regex("\\s|\\p{Punct}")).lastOrNull() ?: ""

            if (lastWord.isNotEmpty()) {
                val suggestions = dictionaryLoader.getSuggestions(lastWord)
                if (suggestions.isNotEmpty()) {
                    candidatesAdapter.submitList(suggestions)
                    candidatesView.visibility = View.VISIBLE
                } else {
                    candidatesView.visibility = View.GONE
                }
            } else {
                candidatesView.visibility = View.GONE
            }
        }
    }

    private fun pickCandidate(word: String) {
        val inputConnection = currentInputConnection ?: return
        spokenText.keepShown()
        val textBeforeCursor = inputConnection.getTextBeforeCursor(50, 0)?.toString() ?: ""
        val lastWord = textBeforeCursor.split(Regex("\\s|\\p{Punct}")).lastOrNull() ?: ""

        if (lastWord.isNotEmpty()) {
            inputConnection.deleteSurroundingText(lastWord.length, 0)
            inputConnection.commitText("$word ", 1)
        }
        transliterationEngine.clearBuffer()
        candidatesView.visibility = View.GONE
    }

    private fun checkAudioPermissionAndListen() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startVoiceRecognition()
        } else {
            Toast.makeText(this, "Microphone permission required for Voice Typing", Toast.LENGTH_LONG).show()
            // Direct user to Settings to grant permission
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        }
    }

    private fun startVoiceRecognition() {
        if (voice.isListening) {
            voice.stop()
            Toast.makeText(this, "Stopped Listening", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(this, "Listening Continuously...", Toast.LENGTH_SHORT).show()
            voice.start()
        }
    }

    override fun onPress(primaryCode: Int) {}
    override fun onRelease(primaryCode: Int) {}
    override fun onText(text: CharSequence?) {}
    override fun swipeLeft() {}
    override fun swipeRight() {}
    override fun swipeDown() {}
    override fun swipeUp() {}

    override fun onDestroy() {
        super.onDestroy()
        mainScope.cancel()
        voice.destroy()
    }

    private companion object {
        // Shift, microphone, Nudi, English and number layouts
        val KEYS_THAT_DO_NOT_TYPE = setOf(Keyboard.KEYCODE_SHIFT, -102, -200, -201, -2)
    }
}
