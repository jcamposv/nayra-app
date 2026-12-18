import UIKit

// Alert.alert de React Native se presenta en una UIWindow propia sobre
// .alert. Los avisos de un solo botón tienen una continuación que conservar.
@MainActor
func dismissStudioConfirmation(in scene: UIWindowScene?) {
  guard let scene else { return }
  for window in scene.windows where window.windowLevel > .alert {
    guard let alert = window.rootViewController?.presentedViewController as? UIAlertController,
      alert.actions.count == 2, alert.actions.contains(where: { $0.style == .cancel }) else { continue }
    alert.dismiss(animated: false)
    window.isHidden = true
    window.windowScene = nil
  }
}
