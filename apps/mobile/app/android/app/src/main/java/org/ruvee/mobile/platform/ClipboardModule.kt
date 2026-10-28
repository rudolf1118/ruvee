package org.ruvee.mobile.platform

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * `NativeModules.RuveeClipboard`: copies a value marked sensitive (Android 13+ hides it from the
 * clipboard preview and keyboard suggestions) and clears it after a delay, on the main thread, so
 * the clear still happens when the JavaScript side has locked or the app is in the background.
 *
 * A clear removes the clip only if it is still the one this module put there, as far as Android
 * lets the app see: a background app on Android 10+ cannot read the clipboard, and then the clip
 * is cleared without the check (the same best effort as the web app's 30-second clear).
 */
class ClipboardModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "RuveeClipboard"

  private val main = Handler(Looper.getMainLooper())
  private var pending: Runnable? = null
  private var ourTimestamp: Long = -1

  private fun manager() = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager

  @ReactMethod
  fun copy(text: String, sensitive: Boolean, clearAfterMs: Double) {
    main.post {
      val clip = ClipData.newPlainText(LABEL, text)
      if (sensitive) {
        clip.description.extras =
          PersistableBundle().apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
              putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
            else putBoolean("android.content.extra.IS_SENSITIVE", true)
          }
      }
      val clipboard = manager()
      clipboard.setPrimaryClip(clip)
      ourTimestamp = clipboard.primaryClipDescription?.timestamp ?: -1
      pending?.let { main.removeCallbacks(it) }
      val clear = Runnable { clearIfOurs() }
      pending = clear
      main.postDelayed(clear, clearAfterMs.toLong())
    }
  }

  /** Clears now (on lock), if the clip is still ours. */
  @ReactMethod
  fun clear() {
    main.post {
      pending?.let { main.removeCallbacks(it) }
      if (pending != null) clearIfOurs()
    }
  }

  private fun clearIfOurs() {
    pending = null
    val clipboard = manager()
    val description = clipboard.primaryClipDescription
    val ours =
      description == null ||
        (description.label == LABEL && (ourTimestamp < 0 || description.timestamp == ourTimestamp))
    if (ours) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip()
      else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
    }
  }

  companion object {
    private const val LABEL = "Ruvee"
  }
}
