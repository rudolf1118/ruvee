package org.ruvee.mobile.autofill

import android.os.Build
import androidx.annotation.RequiresApi
import android.app.assist.AssistStructure
import android.text.InputType
import android.view.View
import android.view.autofill.AutofillId

/** A field the service can fill, and what it holds. */
data class Field(val id: AutofillId, val role: String, val value: String?)

/** What a fill or save request is about: its fields, and who asks. */
data class Target(
  val fields: List<Field>,
  val packageName: String,
  /** As the requesting app reported it; trusted only for known browsers (see Browsers). */
  val webDomain: String?,
) {
  val username: Field? get() = fields.firstOrNull { it.role == ROLE_USERNAME }
  val password: Field? get() = fields.firstOrNull { it.role == ROLE_PASSWORD }

  companion object {
    const val ROLE_USERNAME = "username"
    const val ROLE_PASSWORD = "password"
  }
}

/**
 * Finds the username and password fields in a screen's structure: autofill hints first, then the
 * input type, then the HTML attributes a browser reports, then the field's id and hint text. A
 * plain text field just before a password field is taken as its username.
 */
@RequiresApi(Build.VERSION_CODES.O)
object StructureParser {
  private val USER_WORDS = listOf("user", "email", "e-mail", "login", "account", "phone", "identifier")
  private val PASSWORD_WORDS = listOf("password", "passwd", "pass", "pwd", "pin")

  fun parse(structure: AssistStructure): Target {
    val nodes = mutableListOf<AssistStructure.ViewNode>()
    var domain: String? = null
    for (i in 0 until structure.windowNodeCount) collect(structure.getWindowNodeAt(i).rootViewNode, nodes)
    for (node in nodes) {
      val d = node.webDomain
      if (!d.isNullOrBlank()) {
        domain = d.lowercase()
        break
      }
    }
    val fields = mutableListOf<Field>()
    var lastText: AssistStructure.ViewNode? = null
    for (node in nodes) {
      val id = node.autofillId ?: continue
      if (node.autofillType != View.AUTOFILL_TYPE_TEXT) continue
      if (node.importantForAutofill == View.IMPORTANT_FOR_AUTOFILL_NO ||
        node.importantForAutofill == View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS) continue
      val value = node.autofillValue?.takeIf { it.isText }?.textValue?.toString()
      when (roleOf(node)) {
        Target.ROLE_PASSWORD -> {
          if (fields.none { it.role == Target.ROLE_USERNAME } && lastText != null) {
            val prev = lastText
            fields.add(
              Field(prev.autofillId!!, Target.ROLE_USERNAME, prev.autofillValue?.takeIf { it.isText }?.textValue?.toString()),
            )
          }
          if (fields.none { it.role == Target.ROLE_PASSWORD }) fields.add(Field(id, Target.ROLE_PASSWORD, value))
        }
        Target.ROLE_USERNAME ->
          if (fields.none { it.role == Target.ROLE_USERNAME }) fields.add(Field(id, Target.ROLE_USERNAME, value))
        else -> lastText = node
      }
    }
    return Target(fields, structure.activityComponent.packageName, domain)
  }

  private fun collect(node: AssistStructure.ViewNode, into: MutableList<AssistStructure.ViewNode>) {
    into.add(node)
    for (i in 0 until node.childCount) collect(node.getChildAt(i), into)
  }

  private fun roleOf(node: AssistStructure.ViewNode): String? {
    node.autofillHints?.forEach { hint ->
      val h = hint.lowercase()
      if (h.contains("password")) return Target.ROLE_PASSWORD
      if (h == View.AUTOFILL_HINT_USERNAME.lowercase() || h == View.AUTOFILL_HINT_EMAIL_ADDRESS.lowercase() ||
        h.contains("username") || h.contains("email")) return Target.ROLE_USERNAME
    }
    val variation = node.inputType and InputType.TYPE_MASK_VARIATION
    val cls = node.inputType and InputType.TYPE_MASK_CLASS
    if (cls == InputType.TYPE_CLASS_TEXT &&
      (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
        variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD ||
        variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD)) return Target.ROLE_PASSWORD
    if (cls == InputType.TYPE_CLASS_NUMBER && variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD)
      return Target.ROLE_PASSWORD
    if (cls == InputType.TYPE_CLASS_TEXT &&
      (variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS ||
        variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS)) return Target.ROLE_USERNAME
    val html = node.htmlInfo
    if (html != null && html.tag.equals("input", ignoreCase = true)) {
      val attrs = html.attributes?.associate { it.first.lowercase() to (it.second ?: "").lowercase() } ?: emptyMap()
      when (attrs["type"]) {
        "password" -> return Target.ROLE_PASSWORD
        "email" -> return Target.ROLE_USERNAME
        "hidden", "submit", "button", "checkbox", "radio", "search" -> return "other"
      }
      val auto = attrs["autocomplete"] ?: ""
      if (auto.contains("password")) return Target.ROLE_PASSWORD
      if (auto.contains("username") || auto.contains("email")) return Target.ROLE_USERNAME
      val named = listOfNotNull(attrs["name"], attrs["id"]).joinToString(" ")
      if (PASSWORD_WORDS.any { named.contains(it) }) return Target.ROLE_PASSWORD
      if (USER_WORDS.any { named.contains(it) }) return Target.ROLE_USERNAME
    }
    val text = listOfNotNull(node.idEntry, node.hint?.toString(), node.contentDescription?.toString())
      .joinToString(" ")
      .lowercase()
    if (PASSWORD_WORDS.any { text.contains(it) } && cls == InputType.TYPE_CLASS_TEXT) return Target.ROLE_PASSWORD
    if (USER_WORDS.any { text.contains(it) }) return Target.ROLE_USERNAME
    return null
  }
}

/**
 * Browsers whose reported web domain Ruvee trusts. Any app can put a web domain in its own
 * structure, so for every other app the domain is ignored and logins match by package name only:
 * a lookalike app cannot be offered your bank's password just by claiming the bank's domain.
 */
object Browsers {
  private val PACKAGES = setOf(
    "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary",
    "org.chromium.chrome", "org.mozilla.firefox", "org.mozilla.firefox_beta", "org.mozilla.fenix",
    "org.mozilla.focus", "com.brave.browser", "com.microsoft.emmx", "com.opera.browser",
    "com.opera.mini.native", "com.sec.android.app.sbrowser", "com.duckduckgo.mobile.android",
    "com.vivaldi.browser", "com.kiwibrowser.browser", "com.ecosia.android",
  )

  fun isBrowser(packageName: String) = packageName in PACKAGES
}
