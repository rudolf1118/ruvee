package org.ruvee.mobile.platform

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec

/**
 * `NativeModules.RuveeBiometric`: unlock with a fingerprint or face (BIOMETRIC_STRONG only).
 *
 * The master password is encrypted with an AES-256-GCM key in the Android Keystore that
 * - can be used only right after a strong biometric check, once per operation, through the
 *   prompt's CryptoObject (no time window, and no device PIN in place of the biometric);
 * - is destroyed by Android when a fingerprint or face is added or all are removed, so someone
 *   who learns the device PIN and enrols their own finger cannot open Ruvee with it;
 * - works only while the device is unlocked, and lives in StrongBox when the device has one.
 *
 * The decrypted password goes straight to the vault engine's normal unlock: the biometric opens
 * the key that protects the password, it never stands in for the vault's own encryption. The
 * ciphertext is in the app's private preferences, which are excluded from backup and transfer.
 */
class BiometricModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "RuveeBiometric"

  private val prefs by lazy { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }

  private fun keyStore() = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  private fun existingKey(): SecretKey? = keyStore().getKey(ALIAS, null) as SecretKey?

  private fun createKey(strongBox: Boolean): SecretKey {
    val builder =
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setRandomizedEncryptionRequired(true)
        .setUserAuthenticationRequired(true)
        .setInvalidatedByBiometricEnrollment(true)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
      builder.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      builder.setUnlockedDeviceRequired(true)
      if (strongBox) builder.setIsStrongBoxBacked(true)
    }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(builder.build())
    return generator.generateKey()
  }

  private fun newKey(): SecretKey {
    deleteKey()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
      try {
        return createKey(strongBox = true)
      } catch (_: StrongBoxUnavailableException) {
        // No StrongBox on this device: the TEE (or software on an emulator) instead.
      }
    return createKey(strongBox = false)
  }

  private fun deleteKey() {
    try {
      keyStore().deleteEntry(ALIAS)
    } catch (_: Exception) {
      // nothing to delete
    }
  }

  private fun forget() {
    deleteKey()
    prefs.edit().clear().apply()
  }

  /** "strongbox", "tee", "software" or "unknown": where the key actually lives. */
  private fun securityLevel(key: SecretKey): String =
    try {
      val info =
        SecretKeyFactory.getInstance(key.algorithm, KEYSTORE).getKeySpec(key, KeyInfo::class.java)
          as KeyInfo
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
        when (info.securityLevel) {
          KeyProperties.SECURITY_LEVEL_STRONGBOX -> "strongbox"
          KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "tee"
          KeyProperties.SECURITY_LEVEL_SOFTWARE -> "software"
          else -> "unknown"
        }
      else if (@Suppress("DEPRECATION") info.isInsideSecureHardware) "tee" else "software"
    } catch (_: Exception) {
      "unknown"
    }

  @ReactMethod
  fun status(promise: Promise) {
    val can = BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG)
    val key =
      try {
        existingKey()
      } catch (_: Exception) {
        null
      }
    val enabled = key != null && prefs.contains(CIPHERTEXT) && prefs.contains(USERNAME)
    promise.resolve(
      Arguments.createMap().apply {
        putString(
          "availability",
          when (can) {
            BiometricManager.BIOMETRIC_SUCCESS -> "available"
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"
            else -> "unavailable"
          },
        )
        putBoolean("enabled", enabled)
        putString("username", if (enabled) prefs.getString(USERNAME, null) else null)
        putString("securityLevel", if (key != null) securityLevel(key) else null)
      },
    )
  }

  /** Protects `password` for `username` behind a fresh key; needs one biometric check. */
  @ReactMethod
  fun enable(username: String, password: String, title: String, subtitle: String, cancel: String, promise: Promise) {
    val cipher: Cipher
    try {
      val key = newKey()
      cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, key)
    } catch (e: Exception) {
      forget()
      return promise.reject("unavailable", e.message ?: "Keystore error")
    }
    prompt(cipher, title, subtitle, cancel, promise) { authorized ->
      val bytes = password.toByteArray(Charsets.UTF_8)
      try {
        val sealed = authorized.doFinal(bytes)
        prefs
          .edit()
          .putString(IV, Base64.encodeToString(authorized.iv, Base64.NO_WRAP))
          .putString(CIPHERTEXT, Base64.encodeToString(sealed, Base64.NO_WRAP))
          .putString(USERNAME, username)
          .commit()
        promise.resolve(true)
      } finally {
        bytes.fill(0)
      }
    }
  }

  /** The protected password, after one biometric check; rejects "invalidated" if it is gone. */
  @ReactMethod
  fun unlock(title: String, subtitle: String, cancel: String, promise: Promise) {
    val cipher: Cipher
    try {
      val key = existingKey()
      val iv = prefs.getString(IV, null)
      if (key == null || iv == null || !prefs.contains(CIPHERTEXT)) {
        forget()
        return promise.reject("invalidated", "Biometric unlock is not set up")
      }
      cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
    } catch (_: KeyPermanentlyInvalidatedException) {
      // Biometrics changed on this device: the key is gone for good, and so is the stored copy.
      forget()
      return promise.reject("invalidated", "Biometrics changed on this device")
    } catch (e: Exception) {
      return promise.reject("unavailable", e.message ?: "Keystore error")
    }
    prompt(cipher, title, subtitle, cancel, promise) { authorized ->
      val opened = authorized.doFinal(Base64.decode(prefs.getString(CIPHERTEXT, ""), Base64.NO_WRAP))
      try {
        promise.resolve(String(opened, Charsets.UTF_8))
      } finally {
        opened.fill(0)
      }
    }
  }

  @ReactMethod
  fun disable(promise: Promise) {
    forget()
    promise.resolve(true)
  }

  private fun prompt(
    cipher: Cipher,
    title: String,
    subtitle: String,
    cancel: String,
    promise: Promise,
    onSuccess: (Cipher) -> Unit,
  ) {
    val activity = context.currentActivity as? FragmentActivity
      ?: return promise.reject("no_activity", "No activity")
    activity.runOnUiThread {
      val callback =
        object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            val authorized = result.cryptoObject?.cipher
              ?: return promise.reject("failed", "No cipher")
            try {
              onSuccess(authorized)
            } catch (_: KeyPermanentlyInvalidatedException) {
              forget()
              promise.reject("invalidated", "Biometrics changed on this device")
            } catch (e: Exception) {
              promise.reject("failed", e.message ?: "Keystore error")
            }
          }

          override fun onAuthenticationError(code: Int, message: CharSequence) {
            val reason =
              when (code) {
                BiometricPrompt.ERROR_USER_CANCELED,
                BiometricPrompt.ERROR_NEGATIVE_BUTTON,
                BiometricPrompt.ERROR_CANCELED -> "cancelled"
                BiometricPrompt.ERROR_LOCKOUT,
                BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> "lockout"
                else -> "failed"
              }
            promise.reject(reason, message.toString())
          }
        }
      val info =
        BiometricPrompt.PromptInfo.Builder()
          .setTitle(title)
          .setSubtitle(subtitle)
          .setNegativeButtonText(cancel)
          .setAllowedAuthenticators(BIOMETRIC_STRONG)
          .setConfirmationRequired(false)
          .build()
      BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
        .authenticate(info, BiometricPrompt.CryptoObject(cipher))
    }
  }

  companion object {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val ALIAS = "ruvee.biometric.v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val PREFS = "ruvee.biometric"
    private const val IV = "iv"
    private const val CIPHERTEXT = "ciphertext"
    private const val USERNAME = "username"
  }
}
