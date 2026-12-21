package com.kannadanudi.keyboard.dictionary

import android.graphics.Color
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.method.LinkMovementMethod
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.chip.ChipGroup
import com.kannadanudi.keyboard.LanguageManager
import com.kannadanudi.keyboard.R

/** One item of the dictionary list. */
sealed class DictionaryRow {
    class Title(val text: String, val source: CharSequence? = null) : DictionaryRow()
    class Text(val text: CharSequence) : DictionaryRow()
    class Science(val entry: ScienceEntry, val highlight: String = "") : DictionaryRow()
    class Alar(val entry: AlarEntry, var expanded: Boolean = false) : DictionaryRow()
    /** A word with a short explanation on the same line. */
    class Line(val word: String, val explanation: String) : DictionaryRow()
    class Chips(val title: String, val chips: List<Chip>) : DictionaryRow()

    /** [onClick] is null for a word that has no entry to open. */
    class Chip(val label: String, val onClick: (() -> Unit)?)
}

class DictionaryAdapter(private val listener: Listener) : RecyclerView.Adapter<DictionaryAdapter.Holder>() {

    interface Listener {
        fun onWord(word: String)
        fun onSpeak(text: String, kannada: Boolean)
        fun onCopy(text: String)
        fun canSpeakKannada(): Boolean
        /** The science headword a "See …" reference points to, or null. */
        fun resolve(word: String): String?
    }

    private var rows: List<DictionaryRow> = emptyList()

    fun submit(newRows: List<DictionaryRow>) {
        rows = newRows
        notifyDataSetChanged()
    }

    override fun getItemCount() = rows.size

    override fun getItemViewType(position: Int) = when (rows[position]) {
        is DictionaryRow.Title -> R.layout.dictionary_title
        is DictionaryRow.Text, is DictionaryRow.Line -> R.layout.dictionary_line
        is DictionaryRow.Science, is DictionaryRow.Alar -> R.layout.dictionary_entry
        is DictionaryRow.Chips -> R.layout.dictionary_chips
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        Holder(LayoutInflater.from(parent.context).inflate(viewType, parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val view = holder.itemView
        when (val row = rows[position]) {
            is DictionaryRow.Title -> {
                view.findViewById<TextView>(R.id.tvTitle).text = row.text
                view.findViewById<TextView>(R.id.tvSource).apply {
                    text = row.source
                    movementMethod = LinkMovementMethod.getInstance()
                    visibility = if (row.source == null) View.GONE else View.VISIBLE
                }
            }
            is DictionaryRow.Text -> bindLine(view as TextView, row.text, null)
            is DictionaryRow.Line -> {
                val text = SpannableStringBuilder(row.word)
                text.setSpan(StyleSpan(Typeface.BOLD), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                text.setSpan(ForegroundColorSpan(LINK), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                bindLine(view as TextView, text.append("  ").append(row.explanation), row.word)
            }
            is DictionaryRow.Science -> bindScience(view, row)
            is DictionaryRow.Alar -> bindAlar(holder, row)
            is DictionaryRow.Chips -> {
                view.findViewById<TextView>(R.id.tvTitle).text = row.title
                val group = view.findViewById<ChipGroup>(R.id.chips)
                group.removeAllViews()
                row.chips.forEach { addChip(group, it.label, R.drawable.dict_chip, it.onClick) }
            }
        }
    }

    private fun bindLine(view: TextView, content: CharSequence, word: String?) {
        view.text = content
        if (word == null) {
            // Rows are recycled: a plain text row may have links of its own.
            view.setOnClickListener(null)
            view.isClickable = false
            view.movementMethod = LinkMovementMethod.getInstance()
        } else {
            view.movementMethod = null
            view.setOnClickListener { listener.onWord(word) }
        }
    }

    private fun bindHeader(view: View, word: String, kannada: Boolean, copyText: String) {
        view.findViewById<TextView>(R.id.tvWord).apply {
            text = word
            setOnClickListener { listener.onWord(word) }
        }
        view.findViewById<View>(R.id.btnSpeak).apply {
            contentDescription = LanguageManager.getString("Listen to $word", "$word ಆಲಿಸಿ")
            visibility = if (!kannada || listener.canSpeakKannada()) View.VISIBLE else View.GONE
            setOnClickListener { listener.onSpeak(word, kannada) }
        }
        view.findViewById<View>(R.id.btnCopy).apply {
            contentDescription = LanguageManager.getString("Copy $word", "$word ನಕಲಿಸಿ")
            setOnClickListener { listener.onCopy(copyText) }
        }
    }

    private fun bindScience(view: View, row: DictionaryRow.Science) {
        val e = row.entry
        bindHeader(view, e.word, false, e.word + "\n" + e.senses.joinToString("\n") { s ->
            listOf(s.pronunciation, s.definition, s.kannada.joinToString(", ")).filter { it.isNotEmpty() }.joinToString("\n")
        })
        val body = view.findViewById<LinearLayout>(R.id.body)
        body.removeAllViews()
        e.senses.forEachIndexed { i, s ->
            val number = if (e.senses.size > 1) "${i + 1}. " else ""
            if (s.pronunciation.isNotEmpty()) addText(body, "$number♪ ${s.pronunciation}", LINK)
            else if (number.isNotEmpty()) addText(body, number, LINK)
            if (s.definition.isNotEmpty()) addText(body, linkSee(s.definition), MUTED)
            val (terms, explanations) = s.kannada.partition(DictionaryText::isTerm)
            if (terms.isNotEmpty()) {
                val group = LayoutInflater.from(body.context)
                    .inflate(R.layout.dictionary_chip_group, body, false) as ChipGroup
                for (t in terms) {
                    val hit = DictionaryText.normKn(t) == row.highlight
                    addChip(group, t, if (hit) R.drawable.dict_chip_hit else R.drawable.dict_chip) { listener.onWord(t) }
                }
                body.addView(group)
            }
            for (x in explanations) addText(body, "• $x", INK)
            if (s.examples.isNotEmpty()) addText(body, "ಉದಾ: " + s.examples.joinToString("; "), MUTED)
            if (s.see.isNotEmpty()) addText(body, linkWords("ನೋಡಿ: ", s.see), MUTED)
        }
    }

    private fun bindAlar(holder: Holder, row: DictionaryRow.Alar) {
        val e = row.entry
        bindHeader(holder.itemView, e.word, true,
            e.word + "\n" + e.definitions.joinToString("\n") { "${it.type} ${it.text}".trim() })
        val body = holder.itemView.findViewById<LinearLayout>(R.id.body)
        body.removeAllViews()
        if (e.phone.isNotEmpty()) addText(body, "♪ ${e.phone}", LINK)
        val shown = if (row.expanded) e.definitions else e.definitions.take(MAX_DEFINITIONS)
        shown.forEachIndexed { i, d ->
            val text = SpannableStringBuilder("${i + 1}. ")
            if (d.type.isNotEmpty()) {
                val start = text.length
                text.append(d.type).append(' ')
                text.setSpan(StyleSpan(Typeface.ITALIC), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                text.setSpan(ForegroundColorSpan(MUTED), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            val start = text.length
            text.append(d.text)
            for (r in DictionaryText.kannadaRuns(d.text)) {
                text.setSpan(link(d.text.substring(r)), start + r.first, start + r.last + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            addText(body, text, INK)
        }
        val more = e.definitions.size - shown.size
        if (more > 0) {
            addText(body, LanguageManager.getString("Show $more more meanings", "ಇನ್ನೂ $more ಅರ್ಥಗಳನ್ನು ತೋರಿಸಿ"), LINK)
                .setOnClickListener {
                    row.expanded = true
                    val position = holder.adapterPosition
                    if (position != RecyclerView.NO_POSITION) notifyItemChanged(position)
                }
        }
    }

    private fun addText(body: LinearLayout, content: CharSequence, color: Int): TextView {
        val view = LayoutInflater.from(body.context).inflate(R.layout.dictionary_text, body, false) as TextView
        view.text = content
        view.setTextColor(color)
        if (content is Spanned) view.movementMethod = LinkMovementMethod.getInstance()
        body.addView(view)
        return view
    }

    private fun addChip(group: ChipGroup, label: String, background: Int, onClick: (() -> Unit)?) {
        val chip = LayoutInflater.from(group.context).inflate(R.layout.dictionary_chip, group, false) as TextView
        chip.text = label
        chip.setBackgroundResource(background)
        if (onClick != null) chip.setOnClickListener { onClick() } else chip.alpha = 0.7f
        group.addView(chip)
    }

    /** "… See Aves" -> a link when the dictionary has that headword. */
    private fun linkSee(definition: String): CharSequence {
        val target = SEE.find(definition)?.groups?.get(1) ?: return definition
        val word = listener.resolve(target.value) ?: return definition
        return SpannableStringBuilder(definition).apply {
            setSpan(link(word), target.range.first, target.range.last + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
    }

    private fun linkWords(prefix: String, words: List<String>): CharSequence {
        val text = SpannableStringBuilder(prefix)
        words.forEachIndexed { i, w ->
            if (i > 0) text.append(", ")
            val start = text.length
            text.append(w).setSpan(link(w), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        return text
    }

    private fun link(word: String) = object : ClickableSpan() {
        override fun onClick(widget: View) = listener.onWord(word)
        override fun updateDrawState(ds: TextPaint) {
            ds.color = LINK
            ds.isUnderlineText = true
        }
    }

    class Holder(view: View) : RecyclerView.ViewHolder(view)

    private companion object {
        const val MAX_DEFINITIONS = 12
        val INK = Color.parseColor("#2D3133")
        val MUTED = Color.parseColor("#5C5F61")
        val LINK = Color.parseColor("#735C00")
        val SEE = Regex("\\bSee\\s+([A-Za-z][\\w -]*?)\\s*\\.?$")
    }
}
