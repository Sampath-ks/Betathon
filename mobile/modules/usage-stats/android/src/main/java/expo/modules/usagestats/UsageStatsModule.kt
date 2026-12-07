package expo.modules.usagestats

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads Android's own usage log (UsageStatsManager). The OS records screen on/off and
 * which app was in front, so nothing has to run in the background: we read the log
 * for any window (e.g. last night) whenever the app opens.
 */
class UsageStatsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun hasAccess(): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    } else {
      @Suppress("DEPRECATION")
      ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }

  private fun labelOf(pm: PackageManager, pkg: String, cache: MutableMap<String, String>): String =
    cache.getOrPut(pkg) {
      try {
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
      } catch (e: Exception) {
        pkg.substringAfterLast('.')
      }
    }

  override fun definition() = ModuleDefinition {
    Name("UsageStats")

    Function("hasPermission") { hasAccess() }

    Function("openSettings") {
      val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
        data = Uri.parse("package:${context.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        context.startActivity(intent)
      } catch (e: Exception) {
        // Some OEMs reject the package Uri; fall back to the plain list.
        context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    /**
     * Raw events between start and end (epoch ms): screen on/off and app foreground changes.
     * type: "on" | "off" | "app" (an app came to the front) | "away" (an app left the front).
     */
    AsyncFunction("getEvents") { start: Double, end: Double ->
      if (!hasAccess()) return@AsyncFunction emptyList<Map<String, Any>>()
      val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
      val pm = context.packageManager
      val labels = mutableMapOf<String, String>()
      val events = usm.queryEvents(start.toLong(), end.toLong())
      val out = ArrayList<Map<String, Any>>()
      val e = UsageEvents.Event()
      while (events.hasNextEvent()) {
        events.getNextEvent(e)
        val type = when (e.eventType) {
          UsageEvents.Event.SCREEN_INTERACTIVE -> "on"
          UsageEvents.Event.SCREEN_NON_INTERACTIVE -> "off"
          UsageEvents.Event.ACTIVITY_RESUMED -> "app"
          UsageEvents.Event.ACTIVITY_PAUSED, UsageEvents.Event.ACTIVITY_STOPPED -> "away"
          else -> null
        } ?: continue
        val pkg = e.packageName ?: ""
        out.add(
          mapOf(
            "t" to e.timeStamp.toDouble(),
            "type" to type,
            "pkg" to pkg,
            "label" to if (type == "app" || type == "away") labelOf(pm, pkg, labels) else "",
          ),
        )
      }
      out
    }
  }
}
