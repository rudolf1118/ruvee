package org.ruvee.mobile.autofill

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.autofill.AutofillManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * `NativeModules.RuveeAutofill`: whether Ruvee is the device's autofill service, the system
 * dialog to make it so, and the way back from the autofill screen to the requesting app.
 */
class AutofillModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "RuveeAutofill"

  private fun manager(): AutofillManager? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.getSystemService(AutofillManager::class.java)
    else null

  @ReactMethod
  fun status(promise: Promise) {
    val m = manager()
    promise.resolve(
      Arguments.createMap().apply {
        putBoolean("supported", m?.isAutofillSupported == true)
        putBoolean("enabled", m?.hasEnabledAutofillServices() == true)
      },
    )
  }

  /** The system's "use Ruvee for autofill?" dialog. Resolves once it is open. */
  @ReactMethod
  fun openSettings(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return promise.resolve(false)
    val activity = context.currentActivity ?: return promise.resolve(false)
    try {
      activity.startActivity(
        Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE).setData(Uri.parse("package:${context.packageName}")),
      )
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun disable(promise: Promise) {
    val m = manager()
    if (m?.hasEnabledAutofillServices() == true) m.disableAutofillServices()
    promise.resolve(true)
  }

  /** In save mode: what the user typed in the other app. Kept out of the launch options. */
  @ReactMethod
  fun pendingSave(promise: Promise) {
    val values = (context.currentActivity as? AutofillActivity)?.saveValues() ?: return promise.resolve(null)
    promise.resolve(
      Arguments.createMap().apply {
        putString("username", values.first)
        putString("password", values.second)
      },
    )
  }

  /** Fills the waiting app with this login; only from the autofill screen. */
  @ReactMethod
  fun complete(username: String?, password: String?) {
    val activity = context.currentActivity as? AutofillActivity ?: return
    activity.runOnUiThread { activity.completeFill(username, password) }
  }

  /** Closes the autofill screen without filling or after saving. */
  @ReactMethod
  fun close() {
    val activity = context.currentActivity as? AutofillActivity ?: return
    activity.runOnUiThread { activity.cancel() }
  }
}
