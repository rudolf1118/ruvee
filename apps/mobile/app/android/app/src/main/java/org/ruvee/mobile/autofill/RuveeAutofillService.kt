package org.ruvee.mobile.autofill

import androidx.annotation.RequiresApi
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import android.widget.RemoteViews
import org.ruvee.mobile.BuildConfig
import org.ruvee.mobile.R

/**
 * Ruvee's Android autofill service. It never holds a key or a password: every fill request is
 * answered with one entry, "Unlock Ruvee to fill", whose authentication opens AutofillActivity;
 * there the user unlocks the vault and picks a login, and only that login's username and password
 * go back to the requesting app. Saving works the same way: the values the user typed are handed
 * to AutofillActivity, which saves them into the vault after an unlock.
 *
 * Nothing about the request is logged. Ruvee's own screens are never filled.
 */
@RequiresApi(Build.VERSION_CODES.O)
class RuveeAutofillService : AutofillService() {
  override fun onFillRequest(request: FillRequest, signal: CancellationSignal, callback: FillCallback) {
    val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess(null)
    val target = StructureParser.parse(structure)
    if (isOwnScreen(structure.activityComponent.className, target) || target.fields.isEmpty())
      return callback.onSuccess(null)

    val ids = ArrayList(target.fields.map { it.id })
    val roles = target.fields.map { it.role }.toTypedArray()
    val auth = AutofillActivity.fillIntent(this, ids, roles, target.packageName, trustedDomain(target))
    val sender =
      PendingIntent.getActivity(this, nextRequestCode(), auth, pendingFlags()).intentSender

    val label = getString(R.string.autofill_unlock)
    val dataset = Dataset.Builder(presentation(this, label))
    @Suppress("DEPRECATION")
    for (field in target.fields) dataset.setValue(field.id, null, presentation(this, label))
    dataset.setAuthentication(sender)

    val response = FillResponse.Builder().addDataset(dataset.build())
    target.password?.let { password ->
      val type =
        if (target.username != null) SaveInfo.SAVE_DATA_TYPE_PASSWORD or SaveInfo.SAVE_DATA_TYPE_USERNAME
        else SaveInfo.SAVE_DATA_TYPE_PASSWORD
      val save = SaveInfo.Builder(type, arrayOf(password.id))
      target.username?.let { save.setOptionalIds(arrayOf(it.id)) }
      response.setSaveInfo(save.build())
    }
    callback.onSuccess(response.build())
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess()
    val target = StructureParser.parse(structure)
    val password = target.password?.value
    if (isOwnScreen(structure.activityComponent.className, target) || password.isNullOrEmpty())
      return callback.onSuccess()
    val intent =
      AutofillActivity.saveIntent(
        this,
        target.packageName,
        trustedDomain(target),
        target.username?.value ?: "",
        password,
      )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
      callback.onSuccess(PendingIntent.getActivity(this, nextRequestCode(), intent, pendingFlags()).intentSender)
    else {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      startActivity(intent)
      callback.onSuccess()
    }
  }

  /** Ruvee's own screens are never filled; debug builds make an exception for the test form. */
  private fun isOwnScreen(className: String, target: Target): Boolean =
    target.packageName == packageName &&
      !(BuildConfig.DEBUG && className.endsWith(".debug.AutofillTestActivity"))

  private fun trustedDomain(target: Target): String? =
    if (Browsers.isBrowser(target.packageName)) target.webDomain else null

  companion object {
    private var requestCode = 0

    @Synchronized
    private fun nextRequestCode(): Int {
      requestCode = (requestCode + 1) and 0xffff
      return requestCode
    }

    /** The framework adds the client's state to the intent, so it must stay mutable. */
    private fun pendingFlags(): Int =
      PendingIntent.FLAG_CANCEL_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0

    fun presentation(context: Context, text: String): RemoteViews =
      RemoteViews(context.packageName, R.layout.autofill_item).apply {
        setTextViewText(R.id.autofill_text, text)
      }
  }
}
