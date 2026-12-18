package expo.modules.studioprivacy

import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout

/** Cubre una ventana de actividad o diálogo y aísla su árbol de TalkBack. */
internal class WindowCover(private val decor: ViewGroup) {
  private val previous = decor.importantForAccessibility
  private val cover = View(decor.context).apply {
    setBackgroundColor(Color.WHITE)
    isClickable = true
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    elevation = 10_000f
  }

  init {
    decor.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    decor.addView(cover, FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
    ))
  }

  fun remove() {
    decor.removeView(cover)
    decor.importantForAccessibility = previous
  }
}
