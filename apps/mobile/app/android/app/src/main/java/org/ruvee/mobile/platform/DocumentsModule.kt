package org.ruvee.mobile.platform

import android.app.Activity
import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * `NativeModules.RuveeDocuments`: the system file picker (Storage Access Framework). The user
 * chooses where an encrypted export is written, or which export file is read; the app gets access
 * to that one document only and needs no storage permission.
 */
class DocumentsModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  override fun getName() = "RuveeDocuments"

  private var waiting: Promise? = null
  private var pendingText: String? = null

  init {
    context.addActivityEventListener(this)
  }

  /** Resolves true once written, false if the user backed out. */
  @ReactMethod
  fun save(fileName: String, mimeType: String, text: String, promise: Promise) {
    val activity = context.currentActivity ?: return promise.reject("no_activity", "No activity")
    if (waiting != null) return promise.reject("busy", "A file dialog is already open")
    waiting = promise
    pendingText = text
    val intent =
      Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = mimeType
        putExtra(Intent.EXTRA_TITLE, fileName)
      }
    activity.startActivityForResult(intent, SAVE)
  }

  /** Resolves with the chosen document's text, or null if the user backed out. */
  @ReactMethod
  fun open(promise: Promise) {
    val activity = context.currentActivity ?: return promise.reject("no_activity", "No activity")
    if (waiting != null) return promise.reject("busy", "A file dialog is already open")
    waiting = promise
    val intent =
      Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
      }
    activity.startActivityForResult(intent, OPEN)
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != SAVE && requestCode != OPEN) return
    val promise = waiting ?: return
    waiting = null
    val text = pendingText
    pendingText = null
    val uri: Uri? = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) return promise.resolve(if (requestCode == SAVE) false else null)
    try {
      if (requestCode == SAVE) {
        context.contentResolver.openOutputStream(uri, "wt")?.use { it.write((text ?: "").toByteArray(Charsets.UTF_8)) }
          ?: throw IllegalStateException("cannot open the document")
        promise.resolve(true)
      } else {
        val bytes =
          context.contentResolver.openInputStream(uri)?.use { input ->
            val limit = MAX_READ + 1
            val buffer = ByteArray(limit)
            var read = 0
            while (read < limit) {
              val n = input.read(buffer, read, limit - read)
              if (n < 0) break
              read += n
            }
            if (read > MAX_READ) throw IllegalStateException("file too large")
            buffer.copyOf(read)
          } ?: throw IllegalStateException("cannot open the document")
        promise.resolve(String(bytes, Charsets.UTF_8))
      }
    } catch (e: Exception) {
      promise.reject("io", e.message ?: "I/O error")
    }
  }

  override fun onNewIntent(intent: Intent) = Unit

  companion object {
    private const val SAVE = 0x5256
    private const val OPEN = 0x5257
    /** An export of a full vault stays well under this. */
    private const val MAX_READ = 64 * 1024 * 1024
  }
}
