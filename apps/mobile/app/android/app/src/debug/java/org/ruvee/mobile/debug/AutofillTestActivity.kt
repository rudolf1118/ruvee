package org.ruvee.mobile.debug

import android.app.Activity
import android.os.Bundle
import org.ruvee.mobile.R

/**
 * Debug builds only: a plain login form in another activity, as a target for Ruvee's autofill
 * service in tests (apps/mobile/e2e). Release builds do not contain it.
 */
class AutofillTestActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.autofill_test)
  }
}
