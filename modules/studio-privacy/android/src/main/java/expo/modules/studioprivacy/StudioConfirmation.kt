package expo.modules.studioprivacy

import android.app.Activity
import android.view.View
import androidx.fragment.app.FragmentActivity
import com.facebook.react.modules.dialog.AlertFragment

// Alert.alert usa una ventana propia. Sólo las confirmaciones de confirm.ts
// tienen botón negativo; los avisos de un botón conservan su continuación.
internal fun dismissStudioConfirmation(activity: Activity) {
  val manager = (activity as? FragmentActivity)?.supportFragmentManager ?: return
  manager.fragments.filterIsInstance<AlertFragment>().forEach { alert ->
    val cancel = alert.dialog?.findViewById<View>(android.R.id.button2)
    if (cancel?.visibility == View.VISIBLE) alert.dismissAllowingStateLoss()
  }
}
