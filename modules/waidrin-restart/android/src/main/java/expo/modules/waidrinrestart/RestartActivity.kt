// SPDX-License-Identifier: AGPL-3.0-or-later
package expo.modules.waidrinrestart

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper

/** Lives in ":waidrin_restart"; waits for the old process to die, relaunches the app, exits. */
class RestartActivity : Activity() {
  companion object {
    const val EXTRA_MAIN_PID = "waidrin_main_pid"
    const val EXTRA_LAUNCH = "waidrin_launch"
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val pid = intent.getIntExtra(EXTRA_MAIN_PID, -1)
    if (pid > 0) android.os.Process.killProcess(pid)
    @Suppress("DEPRECATION")
    val launch: Intent? = intent.getParcelableExtra(EXTRA_LAUNCH)
    Handler(Looper.getMainLooper()).postDelayed({
      if (launch != null) startActivity(launch)
      finish()
      Runtime.getRuntime().exit(0)
    }, 400)
  }
}
