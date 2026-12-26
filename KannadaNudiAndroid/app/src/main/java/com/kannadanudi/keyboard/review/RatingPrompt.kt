package com.kannadanudi.keyboard.review

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.google.android.play.core.review.ReviewManagerFactory

/**
 * Shows the Google Play in-app rating popup after the user has used the app a few times.
 *
 * Google Play enforces its own quota, so the popup may not appear every time it is
 * requested; this class only decides when it is worth asking.
 */
object RatingPrompt {

    private const val PREFS = "rating_prompt"
    private const val KEY_LAUNCHES = "launch_count"
    private const val KEY_FIRST_LAUNCH = "first_launch_at"
    private const val KEY_LAST_PROMPT = "last_prompt_at"

    private const val MIN_LAUNCHES = 3
    private const val MIN_DAYS_INSTALLED = 2L
    private const val DAYS_BETWEEN_PROMPTS = 30L
    private const val DAY_MS = 24L * 60 * 60 * 1000
    private const val PROMPT_DELAY_MS = 4000L

    /** Call once per app launch (e.g. from MainActivity.onCreate when savedInstanceState is null). */
    fun onAppLaunched(activity: Activity) {
        val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()

        val launches = prefs.getInt(KEY_LAUNCHES, 0) + 1
        val firstLaunch = prefs.getLong(KEY_FIRST_LAUNCH, 0L).takeIf { it > 0 } ?: now
        prefs.edit()
            .putInt(KEY_LAUNCHES, launches)
            .putLong(KEY_FIRST_LAUNCH, firstLaunch)
            .apply()

        val lastPrompt = prefs.getLong(KEY_LAST_PROMPT, 0L)
        val eligible = launches >= MIN_LAUNCHES &&
            now - firstLaunch >= MIN_DAYS_INSTALLED * DAY_MS &&
            now - lastPrompt >= DAYS_BETWEEN_PROMPTS * DAY_MS
        if (!eligible) return

        // Give the user a moment with the app before the popup appears.
        activity.window.decorView.postDelayed({ requestReview(activity) }, PROMPT_DELAY_MS)
    }

    /**
     * Opens the app's Google Play page, where the user can rate it at any time. For a "Rate" button:
     * the in-app popup must not be used there, as it silently does nothing once its quota is used up.
     */
    fun openStorePage(context: Context) {
        val id = context.packageName
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$id")))
        } catch (e: ActivityNotFoundException) {
            try {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$id"))
                )
            } catch (e: ActivityNotFoundException) {
                // Neither Google Play nor a browser on this device
            }
        }
    }

    private fun requestReview(activity: Activity) {
        if (activity.isFinishing || activity.isDestroyed) return

        val manager = ReviewManagerFactory.create(activity)
        manager.requestReviewFlow().addOnCompleteListener { request ->
            if (!request.isSuccessful) return@addOnCompleteListener
            if (activity.isFinishing || activity.isDestroyed) return@addOnCompleteListener

            activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putLong(KEY_LAST_PROMPT, System.currentTimeMillis())
                .apply()
            manager.launchReviewFlow(activity, request.result)
        }
    }
}
