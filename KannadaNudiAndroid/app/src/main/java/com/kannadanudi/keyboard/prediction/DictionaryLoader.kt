package com.kannadanudi.keyboard.prediction

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class DictionaryLoader(private val context: Context) {
    @Volatile
    private var index: WordIndex? = null
    private val scope = CoroutineScope(Dispatchers.IO + Job())

    fun loadDictionary() {
        scope.launch {
            try {
                index = WordIndex(context.assets.open("kannada_wordList.txt").use { it.readBytes() })
            } catch (e: Exception) {
                Log.e("DictionaryLoader", "Word list could not be loaded", e)
            }
        }
    }

    fun getSuggestions(prefix: String): List<String> = index?.search(prefix) ?: emptyList()

    fun cancel() {
        // scope.cancel() // Job cancellation if needed
    }
}
