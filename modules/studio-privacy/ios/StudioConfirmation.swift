import ExpoModulesCore
import UIKit

// Sólo esta ventana, creada por el estudio, se oculta al bloquear. No
// inspeccionar ni cerrar los avisos de otros controladores de la escena.
@MainActor
final class StudioAlert {
  private let window: UIWindow
  private let promise: Promise
  private let confirmation: Bool
  var visible: Bool { !window.isHidden }

  init(scene: UIWindowScene, title: String, message: String, accept: String,
       cancel: String?, destructive: Bool, promise: Promise) {
    self.promise = promise
    confirmation = cancel != nil
    window = UIWindow(windowScene: scene)
    window.windowLevel = .alert + 1
    let host = UIViewController()
    window.rootViewController = host
    let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
    if let cancel {
      alert.addAction(UIAlertAction(title: cancel, style: .cancel) { [weak self] _ in self?.finish(false) })
    }
    alert.addAction(UIAlertAction(title: accept, style: destructive ? .destructive : .default) {
      [weak self] _ in self?.finish(true)
    })
    window.isHidden = false
    host.present(alert, animated: false)
  }

  func setVisible(_ visible: Bool) {
    guard window.windowScene != nil else { return }
    if !visible && confirmation { finish(false) }
    else { window.isHidden = !visible }
  }

  func finish(_ accepted: Bool) {
    guard window.windowScene != nil else { return }
    window.isHidden = true
    window.windowScene = nil
    promise.resolve(accepted)
  }
}
