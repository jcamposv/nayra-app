package expo.modules.studioprivacy

import android.app.Activity
import android.app.Application
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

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
  private val onResume by EventDispatcher()
  private var owner: Activity? = null
  private var cycle = 0
  private var backgroundAt: Long? = null
  private val cover = View(context).apply {
    setBackgroundColor(Color.WHITE)
    isClickable = true
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    elevation = 10_000f
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    owner = appContext.currentActivity
    owner?.application?.registerActivityLifecycleCallbacks(this)
  }

  override fun onDetachedFromWindow() {
    owner?.application?.unregisterActivityLifecycleCallbacks(this)
    owner = null
    backgroundAt = null
    removeCover()
    super.onDetachedFromWindow()
  }

  override fun onActivityPrePaused(activity: Activity) = coverBeforePause(activity)
  override fun onActivityPaused(activity: Activity) = coverBeforePause(activity)

  private fun coverBeforePause(activity: Activity) {
    if (activity !== owner || (!armed && cover.parent == null) || backgroundAt != null) return
    val decor = activity.window.decorView as ViewGroup
    cycle += 1
    backgroundAt = SystemClock.elapsedRealtime()
    if (cover.parent == null) {
      decor.addView(cover, FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
      ))
    }
  }

  override fun onActivityResumed(activity: Activity) {
    if (activity !== owner) return
    val started = backgroundAt ?: return
    backgroundAt = null
    onResume(mapOf("cycle" to cycle, "awayMs" to (SystemClock.elapsedRealtime() - started).toDouble()))
  }

  fun acknowledge(acknowledged: Int) {
    // Remove after Fabric has applied the matching lock-screen transaction.
    postOnAnimation {
      if (cycle == acknowledged && backgroundAt == null) removeCover()
    }
  }

  private fun removeCover() {
    (cover.parent as? ViewGroup)?.removeView(cover)
  }

  override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
  override fun onActivityStarted(activity: Activity) = Unit
  override fun onActivityStopped(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit
}
