package com.kannadanudi.keyboard.update

import android.content.Context
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.snackbar.Snackbar
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import com.kannadanudi.keyboard.LanguageManager

/**
 * Shows Google Play's "Update available" popup when the version live on Google Play is newer than
 * the installed one. The update downloads in the background while the app is used; a message then
 * offers to restart the app to install it.
 *
 * It only works for installs from Google Play; for any other install the check finds no update.
 * Create it while the activity is being created, and call [onResume] and [onDestroy] from there.
 */
class UpdatePrompt(private val activity: AppCompatActivity, private val messageAnchor: View) {

    private val manager = AppUpdateManagerFactory.create(activity.applicationContext)
    private val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private var restartMessage: Snackbar? = null

    // The popup's answer needs no handling: a refusal is simply asked again after a day.
    private val updateFlow = activity.registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) {}

    private val downloadListener = InstallStateUpdatedListener { state ->
        if (state.installStatus() == InstallStatus.DOWNLOADED) showRestartMessage()
    }

    init {
        manager.registerListener(downloadListener)
    }

    /** Checks Google Play and shows the popup when due; otherwise calls [onNothingToShow]. */
    fun check(onNothingToShow: () -> Unit) {
        manager.appUpdateInfo.addOnCompleteListener { task ->
            if (activity.isFinishing || activity.isDestroyed) return@addOnCompleteListener

            // Fails when offline or when the app wasn't installed from Google Play
            val info = if (task.isSuccessful) task.result else null
            when {
                info?.installStatus() == InstallStatus.DOWNLOADED -> showRestartMessage()
                info != null && isDue(info) && showPopup(info) -> Unit
                else -> onNothingToShow()
            }
        }
    }

    /** Offers the restart again if the download finished while the app was in the background. */
    fun onResume() {
        manager.appUpdateInfo.addOnSuccessListener { info ->
            if (info.installStatus() == InstallStatus.DOWNLOADED) showRestartMessage()
        }
    }

    fun onDestroy() {
        manager.unregisterListener(downloadListener)
        restartMessage = null
    }

    private fun isDue(info: AppUpdateInfo): Boolean {
        if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return false
        if (!info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) return false

        // At most once a day for the same version, so that "No thanks" is respected
        val sameVersion = prefs.getInt(KEY_LAST_VERSION, 0) == info.availableVersionCode()
        val elapsed = System.currentTimeMillis() - prefs.getLong(KEY_LAST_PROMPT, 0L)
        return !sameVersion || elapsed >= DAY_MS
    }

    private fun showPopup(info: AppUpdateInfo): Boolean {
        val shown = manager.startUpdateFlowForResult(
            info, updateFlow, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build()
        )
        if (shown) {
            prefs.edit()
                .putInt(KEY_LAST_VERSION, info.availableVersionCode())
                .putLong(KEY_LAST_PROMPT, System.currentTimeMillis())
                .apply()
        }
        return shown
    }

    private fun showRestartMessage() {
        if (activity.isFinishing || activity.isDestroyed || restartMessage?.isShownOrQueued == true) return

        restartMessage = Snackbar.make(
            messageAnchor,
            LanguageManager.getString("Update downloaded", "ಅಪ್\u200Cಡೇಟ್ ಡೌನ್\u200Cಲೋಡ್ ಆಗಿದೆ"),
            Snackbar.LENGTH_INDEFINITE
        )
            .setAnchorView(messageAnchor)
            .setAction(LanguageManager.getString("Restart", "ಮರುಪ್ರಾರಂಭಿಸಿ")) { manager.completeUpdate() }
            .also { it.show() }
    }

    private companion object {
        const val PREFS = "update_prompt"
        const val KEY_LAST_VERSION = "last_prompted_version"
        const val KEY_LAST_PROMPT = "last_prompt_at"
        const val DAY_MS = 24L * 60 * 60 * 1000
    }
}
