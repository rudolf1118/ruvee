package org.ruvee.mobile

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import org.ruvee.mobile.autofill.AutofillModule
import org.ruvee.mobile.opaque.OpaqueModule
import org.ruvee.mobile.platform.BiometricModule
import org.ruvee.mobile.platform.ClipboardModule
import org.ruvee.mobile.platform.DocumentsModule

/** The app's own native modules. */
class RuveePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(
      OpaqueModule(reactContext),
      ClipboardModule(reactContext),
      DocumentsModule(reactContext),
      BiometricModule(reactContext),
      AutofillModule(reactContext),
    )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
