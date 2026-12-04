// SPDX-License-Identifier: AGPL-3.0-or-later
package expo.modules.waidrinrestart

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WaidrinRestartModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WaidrinRestart")

    // Native libraries (the llama.cpp engine) cannot be unloaded, so switching engines
    // needs a fresh process: start RestartActivity in another process, then die.
    Function("restart") {
      val context = appContext.reactContext ?: throw IllegalStateException("no context")
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: throw IllegalStateException("no launch intent")
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
      val intent = Intent(context, RestartActivity::class.java)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      intent.putExtra(RestartActivity.EXTRA_MAIN_PID, android.os.Process.myPid())
      intent.putExtra(RestartActivity.EXTRA_LAUNCH, launch)
      val activity = appContext.currentActivity
      if (activity != null) activity.startActivity(intent) else context.startActivity(intent)
      activity?.finishAffinity()
      Runtime.getRuntime().exit(0)
    }
  }
}
