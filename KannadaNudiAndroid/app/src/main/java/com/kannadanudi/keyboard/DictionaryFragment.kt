package com.kannadanudi.keyboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.text.InputType
import android.speech.tts.TextToSpeech
import android.util.Log
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.ArrayAdapter
import android.widget.AutoCompleteTextView
import android.widget.Filter
import android.widget.ImageButton
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.core.text.HtmlCompat
import androidx.core.widget.addTextChangedListener
import androidx.core.widget.doAfterTextChanged
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.kannadanudi.keyboard.LanguageManager.getString as tr
import com.kannadanudi.keyboard.dictionary.DictionaryAdapter
import com.kannadanudi.keyboard.dictionary.DictionaryRepository
import com.kannadanudi.keyboard.dictionary.DictionaryRow
import com.kannadanudi.keyboard.dictionary.DictionaryText
import com.kannadanudi.keyboard.dictionary.KannadaTyping
import com.kannadanudi.keyboard.dictionary.ScienceDictionary
import com.kannadanudi.keyboard.dictionary.ScienceEntry
import com.kannadanudi.keyboard.dictionary.SearchResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import java.util.Locale
import java.util.TimeZone

/**
 * English ⇄ Kannada dictionary and thesaurus, the app's version of https://nudiweb.com/dictionary/.
 *
 * The screen is a small stack of pages, each a string: [HOME], "?word" (a search) or "#a" (browse
 * the science terms under a letter). The Back button walks back through them.
 */
class DictionaryFragment : Fragment(), LanguageManager.OnLanguageChangeListener, DictionaryAdapter.Listener {

    private lateinit var etSearch: AutoCompleteTextView
    private lateinit var btnTyping: TextView
    private lateinit var btnClear: ImageButton
    private lateinit var btnSearch: ImageButton
    private lateinit var tvStatus: TextView
    private lateinit var list: RecyclerView

    private val adapter = DictionaryAdapter(this)
    private val pages = ArrayList<String>()
    private var renderJob: Job? = null
    private var rendered = false
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var kannadaVoice = false

    private val typing = KannadaTyping()
    private var kannadaTyping = false
    private var settingText = false // the app, not the user, is changing the search box

    private val repository get() = DictionaryRepository.get(requireContext())

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            pages.removeAt(pages.lastIndex)
            showPage()
        }
    }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View? =
        inflater.inflate(R.layout.fragment_dictionary, container, false)

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        etSearch = view.findViewById(R.id.etDictionarySearch)
        btnTyping = view.findViewById(R.id.btnDictionaryTyping)
        btnClear = view.findViewById(R.id.btnDictionaryClear)
        btnSearch = view.findViewById(R.id.btnDictionarySearch)
        tvStatus = view.findViewById(R.id.tvDictionaryStatus)
        list = view.findViewById(R.id.rvDictionary)
        list.layoutManager = LinearLayoutManager(requireContext())
        list.adapter = adapter

        savedInstanceState?.getStringArrayList(STATE_PAGES)?.let { pages.clear(); pages.addAll(it) }

        etSearch.setAdapter(SuggestionAdapter(requireContext()))
        etSearch.setOnItemClickListener { parent, _, position, _ ->
            onWord(parent.getItemAtPosition(position) as String)
        }
        etSearch.setOnEditorActionListener { _, actionId, event ->
            val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_SEARCH || enter) onWord(etSearch.text.toString())
            actionId == EditorInfo.IME_ACTION_SEARCH || enter
        }
        etSearch.doAfterTextChanged {
            btnClear.visibility = if (it.isNullOrEmpty()) View.GONE else View.VISIBLE
        }
        setUpKannadaTyping()
        btnClear.setOnClickListener {
            setSearchText("")
            etSearch.requestFocus()
            inputMethodManager().showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT)
        }
        btnSearch.setOnClickListener { onWord(etSearch.text.toString()) }

        requireActivity().onBackPressedDispatcher.addCallback(viewLifecycleOwner, backCallback)
        LanguageManager.addListener(this)
        rendered = false
        applyLanguage()
        if (!isHidden) start()
    }

    /** The dictionary is read the first time the tab is opened, so it costs nothing at app start. */
    private fun start() {
        if (tts == null) {
            tts = TextToSpeech(requireContext().applicationContext) { status -> view?.post { onTtsReady(status) } }
        }
        if (!rendered) showPage() else updateBack()
    }

    override fun onHiddenChanged(hidden: Boolean) {
        super.onHiddenChanged(hidden)
        if (view == null) return
        if (hidden) {
            tts?.stop()
            hideKeyboard()
            updateBack()
        } else {
            start()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putStringArrayList(STATE_PAGES, ArrayList(pages))
    }

    override fun onDestroyView() {
        LanguageManager.removeListener(this)
        list.adapter = null
        tts?.shutdown()
        tts = null
        ttsReady = false
        super.onDestroyView()
    }

    override fun onLanguageChanged(language: String) {
        if (view == null) return
        applyLanguage()
        if (rendered) showPage(keepScroll = true)
    }

    private fun applyLanguage() {
        etSearch.hint = tr("Search English or Kannada", "ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಕನ್ನಡ ಪದ ಹುಡುಕಿ")
        btnSearch.contentDescription = tr("Search", "ಹುಡುಕಿ")
        btnClear.contentDescription = tr("Clear", "ಅಳಿಸಿ")
        showTypingMode()
    }

    // ------------------------------------------------------------------ Kannada / English typing

    private fun preferences() = requireContext().getSharedPreferences("dictionary", Context.MODE_PRIVATE)

    private fun setUpKannadaTyping() {
        kannadaTyping = preferences().getBoolean(PREF_KANNADA_TYPING, false)
        btnTyping.setOnClickListener {
            kannadaTyping = !kannadaTyping
            preferences().edit().putBoolean(PREF_KANNADA_TYPING, kannadaTyping).apply()
            showTypingMode()
            etSearch.requestFocus()
            inputMethodManager().restartInput(etSearch)
            inputMethodManager().showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT)
        }

        var removed = ""
        var edit: KannadaTyping.Edit? = null
        etSearch.addTextChangedListener(
            beforeTextChanged = { s, start, count, _ ->
                if (!settingText) removed = s?.substring(start, start + count) ?: ""
            },
            onTextChanged = { s, start, _, count ->
                if (!settingText) {
                    edit = if (kannadaTyping && s != null) typing.onChanged(start, removed, s.substring(start, start + count))
                        else null
                }
            },
            afterTextChanged = { s ->
                val e = edit
                edit = null
                if (e != null && s != null && !settingText) {
                    settingText = true
                    s.replace(e.start, e.end, e.text)
                    settingText = false
                }
            }
        )
    }

    private fun showTypingMode() {
        typing.reset()
        btnTyping.text = if (kannadaTyping) "ಕನ್ನಡ" else "ENG"
        btnTyping.isSelected = kannadaTyping
        btnTyping.contentDescription =
            if (kannadaTyping) tr("Typing Kannada. Switch to English", "ಕನ್ನಡ ಟೈಪಿಂಗ್. ಇಂಗ್ಲಿಷ್‌ಗೆ ಬದಲಿಸಿ")
            else tr("Typing English. Switch to Kannada", "ಇಂಗ್ಲಿಷ್ ಟೈಪಿಂಗ್. ಕನ್ನಡಕ್ಕೆ ಬದಲಿಸಿ")
        // "Visible password" makes keyboards send each letter as it is typed, without autocorrect,
        // which would otherwise undo the conversion. The raw setter keeps the font.
        val plain = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        etSearch.setRawInputType(if (kannadaTyping) plain or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD else plain)
    }

    /** Puts a finished word in the search box: no suggestions, no conversion to Kannada. */
    private fun setSearchText(text: String) {
        settingText = true
        etSearch.setText(text, false)
        settingText = false
        typing.reset()
    }

    // ------------------------------------------------------------------ pages

    private fun open(page: String) {
        if (page != (pages.lastOrNull() ?: HOME)) pages.add(page)
        showPage()
    }

    private fun updateBack() {
        backCallback.isEnabled = !isHidden && pages.isNotEmpty()
    }

    private fun showPage(keepScroll: Boolean = false) {
        rendered = true
        updateBack()
        val page = pages.lastOrNull() ?: HOME
        val query = if (page.startsWith("?")) page.drop(1) else ""
        if (!keepScroll) {
            setSearchText(query)
            etSearch.setSelection(etSearch.length())
        }
        etSearch.dismissDropDown()

        renderJob?.cancel()
        renderJob = viewLifecycleOwner.lifecycleScope.launch {
            setStatus(if (repository.science == null) tr("Loading dictionary…", "ನಿಘಂಟು ತೆರೆಯಲಾಗುತ್ತಿದೆ…")
                else if (query.isNotEmpty()) tr("Searching…", "ಹುಡುಕಲಾಗುತ್ತಿದೆ…") else "")
            val rows = try {
                val science = repository.load()
                when {
                    page.startsWith("?") -> searchRows(repository.search(query))
                    page.startsWith("#") -> letterRows(science, page[1])
                    else -> homeRows(science)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "Could not show dictionary page", e)
                rendered = false // try again when the tab is next opened
                adapter.submit(emptyList())
                setStatus(tr("Could not open the dictionary.", "ನಿಘಂಟು ತೆರೆಯಲಾಗಲಿಲ್ಲ."))
                return@launch
            }
            adapter.submit(rows)
            if (!keepScroll) list.scrollToPosition(0)
        }
    }

    private fun setStatus(text: CharSequence) {
        tvStatus.text = text
        tvStatus.visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun homeRows(science: ScienceDictionary): List<DictionaryRow> {
        setStatus("")
        val rows = ArrayList<DictionaryRow>()
        val now = System.currentTimeMillis()
        val today = Math.floorDiv(now + TimeZone.getDefault().getOffset(now), 86_400_000L)
        science.wordOfTheDay(today)?.let {
            rows += DictionaryRow.Title(tr("Word of the day", "ಇಂದಿನ ಪದ"))
            rows += DictionaryRow.Science(it)
        }
        rows += DictionaryRow.Chips(tr("Try a search", "ಹುಡುಕಿ ನೋಡಿ"),
            words(listOf("heart", "bird", "water", "ಹಕ್ಕಿ", "ಹೊಟ್ಟೆ", "mane")))
        rows += DictionaryRow.Chips(tr("Browse science terms A–Z", "ವಿಜ್ಞಾನ ಪದಗಳು A–Z"),
            LETTERS.map { c -> DictionaryRow.Chip(letterLabel(c)) { open("#$c") } })
        rows += DictionaryRow.Title(tr("Credits", "ಕೃತಜ್ಞತೆಗಳು"))
        rows += DictionaryRow.Text(html(CREDIT_ALAR))
        rows += DictionaryRow.Text(html(CREDIT_SCIENCE))
        return rows
    }

    private fun letterRows(science: ScienceDictionary, letter: Char): List<DictionaryRow> {
        val entries = science.browse(letter)
        setStatus("")
        return listOf(DictionaryRow.Title("${letterLabel(letter)} · ${count(entries.size)}", html(SOURCE_SCIENCE))) +
            entries.map(::line)
    }

    private fun searchRows(r: SearchResult): List<DictionaryRow> {
        val kannada = DictionaryText.isKannada(r.query)
        val science = ArrayList<DictionaryRow>()
        if (r.science.isNotEmpty()) {
            science += DictionaryRow.Title(
                tr("Science dictionary", "ವಿಜ್ಞಾನ ಪದಕೋಶ") + " · " + count(r.science.size), html(SOURCE_SCIENCE))
            val highlight = if (kannada) DictionaryText.normKn(r.query) else ""
            r.science.take(MAX_RESULTS).mapTo(science) { DictionaryRow.Science(it.entry, highlight) }
        }

        val general = ArrayList<DictionaryRow>()
        val generalCount = r.general.size + r.matches.size
        if (generalCount > 0) {
            general += DictionaryRow.Title(
                tr("General dictionary", "ಸಾಮಾನ್ಯ ನಿಘಂಟು") + " · " + count(generalCount), html(SOURCE_ALAR))
            r.general.take(12).mapTo(general) { DictionaryRow.Alar(it) }
            r.matches.mapTo(general) { DictionaryRow.Line(it.word, it.definition) }
        }

        // Kannada typed in English letters: "mane" -> ಮನೆ.
        val sounds = ArrayList<DictionaryRow>()
        val exactSounds = r.sounds.filter { it.score == 100 }
        if (r.sounds.isNotEmpty()) {
            sounds += DictionaryRow.Title(
                if (exactSounds.isNotEmpty()) tr("Kannada word “${r.query}”", "ಕನ್ನಡ ಪದ “${r.query}”")
                else tr("Kannada words that sound like “${r.query}”", "“${r.query}” ಉಚ್ಚಾರಣೆಯ ಕನ್ನಡ ಪದಗಳು"),
                html(SOURCE_ALAR))
            exactSounds.ifEmpty { r.sounds }.take(4).mapTo(sounds) { DictionaryRow.Alar(it) }
            val others = r.sounds.filter { it.score < 100 }
            if (exactSounds.isNotEmpty() && others.isNotEmpty()) {
                sounds += DictionaryRow.Chips(tr("Also sounds like", "ಇದೇ ರೀತಿಯ ಉಚ್ಚಾರಣೆ"), words(others.map { it.word }))
            }
        }

        // An exact headword leads; otherwise the general dictionary and exact pronunciations do.
        val best = r.science.firstOrNull()?.score ?: 0
        val generalFirst = if (kannada) (r.general.firstOrNull()?.score ?: 0) >= 90 else best < 100
        val groups = (if (generalFirst) listOf(general, science) else listOf(science, general)).toMutableList()
        groups.add(if (exactSounds.isNotEmpty() && best < 100) 0 else groups.size, sounds)
        val shown = groups.filter { it.isNotEmpty() }

        val rows = ArrayList<DictionaryRow>()
        val similar = r.similar.filter { it !in r.science.take(6).map { hit -> hit.entry.word } }
        if (r.isEmpty) {
            setStatus(tr("No entry found for “${r.query}”.", "“${r.query}” ಪದ ಸಿಗಲಿಲ್ಲ."))
            if (similar.isNotEmpty()) rows += DictionaryRow.Chips(tr("Did you mean?", "ಇದನ್ನು ಹುಡುಕುತ್ತಿದ್ದೀರಾ?"), words(similar))
            return rows
        }
        val weakGeneral = generalCount == 0 || (kannada && r.general[0].score < 90)
        setStatus(if (best in 1..29 && weakGeneral && exactSounds.isEmpty())
            tr("No exact match – showing the closest words and meanings.", "ನಿಖರ ಪದ ಸಿಗಲಿಲ್ಲ – ಹತ್ತಿರದ ಪದಗಳು ಇಲ್ಲಿವೆ.") else "")

        // The thesaurus goes near the top so it isn't lost under a long list of entries.
        val first = shown.first()
        val thesaurus = thesaurusRows(r, kannada)
        val split = if (thesaurus.isEmpty()) first.size else minOf(first.size, 1 + ENTRIES_ABOVE_THESAURUS)
        rows += first.take(split)
        rows += thesaurus
        if (split < first.size) {
            rows += DictionaryRow.Title(tr("More results", "ಇನ್ನಷ್ಟು ಫಲಿತಾಂಶಗಳು"))
            rows += first.drop(split)
        }
        shown.drop(1).forEach { rows += it }
        if (similar.isNotEmpty()) rows += DictionaryRow.Chips(tr("Similar words", "ಹೋಲುವ ಪದಗಳು"), words(similar.take(6)))
        return rows
    }

    private fun thesaurusRows(r: SearchResult, kannada: Boolean): List<DictionaryRow> {
        val rows = ArrayList<DictionaryRow>()
        val chips = { title: String, list: List<DictionaryRow.Chip> ->
            if (list.isNotEmpty()) rows += DictionaryRow.Chips(title, list)
        }
        val synonymsTitle = tr("Kannada synonyms", "ಸಮಾನಾರ್ಥಕ ಪದಗಳು")
        r.englishThesaurus?.let { t ->
            chips(synonymsTitle, words(t.kannada))
            chips(tr("English alternatives", "ಇಂಗ್ಲಿಷ್ ಪರ್ಯಾಯ ಪದಗಳು"), t.english.map { w ->
                val target = resolve(w)
                DictionaryRow.Chip(w, target?.let { { onWord(it) } })
            })
            chips(tr("Related words", "ಸಂಬಂಧಿತ ಪದಗಳು"), words(t.related.map { it.word }))
        }
        r.kannadaThesaurus?.let { t ->
            chips(tr("English words", "ಇಂಗ್ಲಿಷ್ ಪದಗಳು"), words(t.english.take(30).map { it.word }))
            chips(synonymsTitle, words(t.synonyms))
        }
        r.alarWord?.let { w ->
            val word = if (kannada) "" else " – ${w.word}"
            chips(tr("English meanings", "ಇಂಗ್ಲಿಷ್ ಅರ್ಥಗಳು") + word, words(r.alarGlosses))
            chips(tr("Kannada words sharing a meaning", "ಸಮಾನ ಅರ್ಥವಿರುವ ಕನ್ನಡ ಪದಗಳು") + word, words(r.alarSynonyms))
        }
        if (rows.isNotEmpty()) rows.add(0, DictionaryRow.Title(tr("Thesaurus", "ಪದಕೋಶ")))
        return rows
    }

    private fun line(e: ScienceEntry) = DictionaryRow.Line(e.word,
        e.senses.flatMap { it.kannada }.filter(DictionaryText::isTerm).take(3).joinToString(", "))

    private fun words(list: List<String>) = list.map { w -> DictionaryRow.Chip(w) { onWord(w) } }

    private fun letterLabel(c: Char) = if (c == '0') "0–9" else c.uppercase()

    private fun count(n: Int) = String.format(Locale.ENGLISH, "%,d", n)

    private fun html(s: String): CharSequence = HtmlCompat.fromHtml(s, HtmlCompat.FROM_HTML_MODE_COMPACT)

    // ------------------------------------------------------------------ list actions

    override fun onWord(word: String) {
        val query = word.trim()
        hideKeyboard()
        etSearch.clearFocus()
        if (query.isNotEmpty()) open("?$query")
    }

    override fun resolve(word: String): String? = repository.science?.find(word)?.word

    override fun canSpeakKannada() = kannadaVoice

    override fun onSpeak(text: String, kannada: Boolean) {
        val engine = tts
        if (engine == null || !ttsReady) {
            toast(tr("Text to speech is not available", "ಪಠ್ಯ ಓದುವ ಸೌಲಭ್ಯ ಲಭ್ಯವಿಲ್ಲ"))
            return
        }
        engine.language = if (kannada) KANNADA else Locale.UK
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dictionary")
    }

    private fun onTtsReady(status: Int) {
        val engine = tts ?: return
        ttsReady = status == TextToSpeech.SUCCESS
        kannadaVoice = ttsReady && engine.isLanguageAvailable(KANNADA) >= TextToSpeech.LANG_AVAILABLE
        if (kannadaVoice) adapter.notifyDataSetChanged() // Kannada "listen" buttons can now be shown
    }

    override fun onCopy(text: String) {
        val clipboard = requireContext().getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Kannada Nudi", text))
        toast(tr("Copied", "ನಕಲಿಸಲಾಗಿದೆ"))
    }

    private fun toast(text: String) = Toast.makeText(requireContext(), text, Toast.LENGTH_SHORT).show()

    private fun inputMethodManager() =
        requireContext().getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager

    private fun hideKeyboard() {
        inputMethodManager().hideSoftInputFromWindow(etSearch.windowToken, 0)
    }

    /** Autocomplete from both dictionaries; filtering runs on the widget's own thread. */
    private inner class SuggestionAdapter(context: Context) :
        ArrayAdapter<String>(context, R.layout.dictionary_suggestion) {

        private val repository = DictionaryRepository.get(context)

        private val filter = object : Filter() {
            override fun performFiltering(constraint: CharSequence?): FilterResults {
                val words = try {
                    runBlocking { repository.suggest(constraint?.toString() ?: "") }
                } catch (e: Exception) {
                    Log.e(TAG, "Could not read suggestions", e)
                    emptyList()
                }
                return FilterResults().apply { values = words; count = words.size }
            }

            override fun publishResults(constraint: CharSequence?, results: FilterResults?) {
                setNotifyOnChange(false)
                clear()
                (results?.values as? List<*>)?.forEach { add(it as String) }
                notifyDataSetChanged()
            }
        }

        override fun getFilter() = filter
    }

    private companion object {
        const val TAG = "DictionaryFragment"
        const val PREF_KANNADA_TYPING = "kannada_typing"
        const val STATE_PAGES = "dictionary_pages"
        const val HOME = ""
        const val MAX_RESULTS = 30
        const val ENTRIES_ABOVE_THESAURUS = 3
        val LETTERS = ('a'..'z').toList() + '0'
        val KANNADA = Locale("kn", "IN")

        const val SOURCE_SCIENCE = "Kannada Biology Dictionary, Dr. S. N. Hegade"
        const val SOURCE_ALAR = "<a href=\"https://alar.ink\">Alar</a>, V. Krishna " +
            "(<a href=\"https://opendatacommons.org/licenses/odbl/1-0/\">ODbL</a>)"
        const val CREDIT_ALAR = "<b>Alar</b> – 139,985 Kannada words with English meanings. " +
            "Data © V. Krishna, from <a href=\"https://github.com/alar-dict/data\">github.com/alar-dict/data</a>, " +
            "used under the <a href=\"https://opendatacommons.org/licenses/odbl/1-0/\">Open Database License (ODbL) v1.0</a>. " +
            "The re-formatted copy in this app is offered under the same licence. " +
            "<a href=\"https://alar.ink\">alar.ink</a>"
        const val CREDIT_SCIENCE = "<b>Kannada Biology Dictionary</b> – 7,319 English science terms with Kannada meanings, " +
            "from the Dictionary of Zoology (ಪ್ರಾಣಿವಿಜ್ಞಾನದ ನಿಘಂಟು) by Dr. S. N. Hegade (ಡಾ. ಎಸ್. ಎನ್. ಹೆಗಡೆ)."
    }
}
