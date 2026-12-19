package expo.modules.studioprivacy

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.ViewGroup
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Collections
import java.util.WeakHashMap

class StudioPrivacyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StudioPrivacy")
    View(StudioPrivacyView::class) {
      Events("onResume")
      Prop("armed") { view: StudioPrivacyView, armed: Boolean -> view.armed = armed }
      Prop("acknowledgedCycle") { view: StudioPrivacyView, cycle: Int -> view.acknowledge(cycle) }
    }
  }
}

class StudioPrivacyView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), Application.ActivityLifecycleCallbacks {
  var armed = false
    set(value) {
      field = value
      if (!dialog) host?.let { allowLauncherSnapshot(it, !value) }
    }

  // El lanzador puede reutilizar una instantánea anterior al primer frame
  // de la cubierta. No cambia los permisos de captura en primer plano.
  private fun allowLauncherSnapshot(activity: Activity, allowed: Boolean) {
    if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(allowed)
  }

  private val onResume by EventDispatcher()
  private var host: Activity? = null
  private var dialog = false
  private var cycle = 0
  private var backgroundAt: Long? = null
  private var cover: WindowCover? = null

  // Los marcadores del Modal comparten el reloj y la confirmación de la
  // actividad. Sólo la vista principal publica eventos a React.
  private companion object {
    val attached = Collections.newSetFromMap(WeakHashMap<StudioPrivacyView, Boolean>())
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val activity = appContext.currentActivity ?: return
    host = activity
    dialog = rootView !== activity.window.decorView
    attached.add(this)
    if (dialog) {
      if (attached.any { it.host === activity && !it.dialog && it.cover != null }) {
        installCover()
      }
      return
    }
    allowLauncherSnapshot(activity, !armed)
    activity.application.registerActivityLifecycleCallbacks(this)
  }

  override fun onDetachedFromWindow() {
    if (!dialog) host?.let {
      it.application.unregisterActivityLifecycleCallbacks(this)
      allowLauncherSnapshot(it, true)
    }
    removeCovers()
    attached.remove(this)
    host = null
    backgroundAt = null
    super.onDetachedFromWindow()
  }

  private fun installCover() {
    if (cover == null) cover = WindowCover(rootView as ViewGroup)
  }

  override fun onActivityPrePaused(activity: Activity) = coverBeforePause(activity)
  override fun onActivityPaused(activity: Activity) = coverBeforePause(activity)

  private fun coverBeforePause(activity: Activity) {
    if (activity !== host || backgroundAt != null) return
    cycle += 1
    backgroundAt = SystemClock.elapsedRealtime()
    if (armed) {
      dismissStudioConfirmation(activity)
      attached.forEach { if (it.host === activity) it.installCover() }
    }
  }

  override fun onActivityResumed(activity: Activity) {
    if (activity !== host) return
    val started = backgroundAt ?: return
    backgroundAt = null
    onResume(mapOf("cycle" to cycle, "awayMs" to (SystemClock.elapsedRealtime() - started).toDouble()))
  }

  fun acknowledge(acknowledged: Int) {
    // Remove after Fabric has applied the matching lock-screen transaction.
    postOnAnimation {
      if (!dialog && cycle == acknowledged && backgroundAt == null) removeCovers()
    }
  }

  private fun removeCovers() {
    attached.forEach { view ->
      if (view === this || (!dialog && view.host === host)) {
        view.cover?.remove()
        view.cover = null
      }
    }
  }

  override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
  override fun onActivityStarted(activity: Activity) = Unit
  override fun onActivityStopped(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit
}
