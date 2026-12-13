package com.kannadanudi.keyboard.ads

import android.app.Activity
import android.os.Build
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.MobileAds
import com.kannadanudi.keyboard.R
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Shows an adaptive AdMob banner inside [container] at the top of the screen.
 * Call [onResume], [onPause] and [onDestroy] from the host activity.
 */
class BannerAdController(private val activity: Activity, private val container: FrameLayout) {

    private var adView: AdView? = null

    fun start() {
        // Keep the banner clear of the status bar when the app is drawn edge-to-edge (Android 15+).
        ViewCompat.setOnApplyWindowInsetsListener(container) { v, insets ->
            val top = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
            v.updatePadding(top = top)
            insets
        }

        if (sdkInitialized.compareAndSet(false, true)) {
            // Initialize on a background thread so app start isn't blocked.
            Thread { MobileAds.initialize(activity.applicationContext) {} }.start()
        }

        // Size the banner once the container has been laid out (its width is known then).
        container.post { loadBanner() }
    }

    private fun loadBanner() {
        if (activity.isFinishing || activity.isDestroyed) return

        val view = AdView(activity).apply {
            adUnitId = activity.getString(R.string.admob_banner_unit_id)
            setAdSize(adaptiveSize())
        }
        container.removeAllViews()
        container.addView(
            view,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        )
        adView = view
        view.loadAd(AdRequest.Builder().build())
    }

    private fun adaptiveSize(): AdSize {
        val density = activity.resources.displayMetrics.density
        var widthPx = container.width.toFloat()
        if (widthPx <= 0f) {
            widthPx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                activity.windowManager.currentWindowMetrics.bounds.width().toFloat()
            } else {
                activity.resources.displayMetrics.widthPixels.toFloat()
            }
        }
        val widthDp = (widthPx / density).toInt()
        return AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(activity, widthDp)
    }

    fun onResume() = adView?.resume()

    fun onPause() = adView?.pause()

    fun onDestroy() {
        adView?.destroy()
        adView = null
    }

    companion object {
        private val sdkInitialized = AtomicBoolean(false)
    }
}
