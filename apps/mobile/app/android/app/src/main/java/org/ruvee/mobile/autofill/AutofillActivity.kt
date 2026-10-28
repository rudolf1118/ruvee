package org.ruvee.mobile.autofill

import android.os.Build
import androidx.annotation.RequiresApi
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.service.autofill.Dataset
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import org.ruvee.mobile.BuildConfig

/**
 * The screen the autofill service opens: the "RuveeAutofill" React root, in this app's process,
 * so it shares the vault (src/vault/controller.ts) with the main screen. In fill mode it ends by
 * returning one login's values as a Dataset; in save mode, by saving a new login.
 */
@RequiresApi(Build.VERSION_CODES.O)
class AutofillActivity : ReactActivity() {
  override fun getMainComponentName(): String = "RuveeAutofill"

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!BuildConfig.DEBUG)
      window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
  }

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
      override fun getLaunchOptions(): Bundle {
        val i = intent
        val pkg = i.getStringExtra(EXTRA_PACKAGE) ?: ""
        return Bundle().apply {
          putString("mode", i.getStringExtra(EXTRA_MODE) ?: MODE_FILL)
          putString("packageName", pkg)
          putString("appLabel", labelOf(this@AutofillActivity, pkg))
          putString("webDomain", i.getStringExtra(EXTRA_DOMAIN))
          // Never the values to save: React Native logs a root's launch options in debug builds.
          // The autofill screen asks for them through RuveeAutofill.pendingSave().
        }
      }
    }

  /** Fills the requesting app's fields with one login and closes. */
  fun completeFill(username: String?, password: String?) {
    @Suppress("DEPRECATION")
    val ids = intent.getParcelableArrayListExtra<AutofillId>(EXTRA_IDS) ?: arrayListOf()
    val roles = intent.getStringArrayExtra(EXTRA_ROLES) ?: emptyArray()
    val label = if (username.isNullOrEmpty()) "Ruvee" else username
    val dataset = Dataset.Builder(RuveeAutofillService.presentation(this, label))
    var any = false
    ids.forEachIndexed { index, id ->
      val value =
        when (roles.getOrNull(index)) {
          Target.ROLE_USERNAME -> username
          Target.ROLE_PASSWORD -> password
          else -> null
        }
      if (value != null) {
        @Suppress("DEPRECATION")
        dataset.setValue(id, AutofillValue.forText(value), RuveeAutofillService.presentation(this, label))
        any = true
      }
    }
    if (!any) return cancel()
    setResult(Activity.RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, dataset.build()))
    finish()
  }

  /** The username and password typed in the other app, for save mode only. */
  fun saveValues(): Pair<String, String>? {
    if (intent.getStringExtra(EXTRA_MODE) != MODE_SAVE) return null
    val password = intent.getStringExtra(EXTRA_PASSWORD) ?: return null
    return Pair(intent.getStringExtra(EXTRA_USERNAME) ?: "", password)
  }

  fun cancel() {
    setResult(Activity.RESULT_CANCELED)
    finish()
  }

  companion object {
    const val MODE_FILL = "fill"
    const val MODE_SAVE = "save"
    private const val EXTRA_MODE = "org.ruvee.autofill.MODE"
    private const val EXTRA_IDS = "org.ruvee.autofill.IDS"
    private const val EXTRA_ROLES = "org.ruvee.autofill.ROLES"
    private const val EXTRA_PACKAGE = "org.ruvee.autofill.PACKAGE"
    private const val EXTRA_DOMAIN = "org.ruvee.autofill.DOMAIN"
    private const val EXTRA_USERNAME = "org.ruvee.autofill.USERNAME"
    private const val EXTRA_PASSWORD = "org.ruvee.autofill.PASSWORD"

    fun fillIntent(
      context: Context,
      ids: ArrayList<AutofillId>,
      roles: Array<String>,
      packageName: String,
      webDomain: String?,
    ): Intent =
      Intent(context, AutofillActivity::class.java)
        .putExtra(EXTRA_MODE, MODE_FILL)
        .putParcelableArrayListExtra(EXTRA_IDS, ids)
        .putExtra(EXTRA_ROLES, roles)
        .putExtra(EXTRA_PACKAGE, packageName)
        .putExtra(EXTRA_DOMAIN, webDomain)

    fun saveIntent(
      context: Context,
      packageName: String,
      webDomain: String?,
      username: String,
      password: String,
    ): Intent =
      Intent(context, AutofillActivity::class.java)
        .putExtra(EXTRA_MODE, MODE_SAVE)
        .putExtra(EXTRA_PACKAGE, packageName)
        .putExtra(EXTRA_DOMAIN, webDomain)
        .putExtra(EXTRA_USERNAME, username)
        .putExtra(EXTRA_PASSWORD, password)

    fun labelOf(context: Context, packageName: String): String =
      try {
        // Needs package visibility on Android 11+; without it the package name stands in.
        val pm = context.packageManager
        @Suppress("DEPRECATION")
        pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString()
      } catch (_: Exception) {
        packageName
      }
  }
}
