import ExpoModulesCore
import UIKit

public class StudioPrivacyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("StudioPrivacy")
    View(StudioPrivacyView.self) {
      Events("onResume")
      Prop("armed") { (view: StudioPrivacyView, value: Bool) in view.armed = value }
      Prop("acknowledgedCycle") { (view: StudioPrivacyView, cycle: Int) in view.acknowledge(cycle) }
    }
  }
}

final class StudioPrivacyView: ExpoView {
  let onResume = EventDispatcher()
  var armed = false
  private var cover: UIWindow?
  private var cycle = 0
  private var backgroundAt: ContinuousClock.Instant?
  private var awaitingResume = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(willDeactivate), name: UIScene.willDeactivateNotification, object: nil)
    center.addObserver(self, selector: #selector(didEnterBackground), name: UIScene.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(didActivate), name: UIScene.didActivateNotification, object: nil)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      removeCover()
      awaitingResume = false
      backgroundAt = nil
    }
  }

  @objc private func willDeactivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene else { return }
    cycle += 1
    awaitingResume = true
    guard let scene = window.windowScene, armed || cover != nil else { return }
    dismissStudioConfirmation(in: scene)
    guard cover == nil else { return }
    // Una subvista de la ventana del navegador puede quedar bajo una hoja
    // de UIKit. Esta ventana cubre toda la escena sin robar el foco.
    let shield = UIWindow(windowScene: scene)
    shield.windowLevel = .alert + 2
    shield.rootViewController = UIViewController()
    shield.backgroundColor = .white
    shield.accessibilityViewIsModal = true
    shield.isHidden = false
    cover = shield
  }

  @objc private func didEnterBackground(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene,
      awaitingResume else { return }
    if backgroundAt == nil { backgroundAt = ContinuousClock.now }
  }

  @objc private func didActivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene,
      awaitingResume else { return }
    awaitingResume = false
    let away = backgroundAt.map { $0.duration(to: ContinuousClock.now) } ?? .zero
    backgroundAt = nil
    let milliseconds = Double(away.components.seconds) * 1000
      + Double(away.components.attoseconds) / 1e15
    onResume(["cycle": cycle, "awayMs": milliseconds])
  }

  func acknowledge(_ acknowledged: Int) {
    // Fabric aplica armed y el bloqueo en la misma transacción.
    DispatchQueue.main.async { [weak self] in
      self?.finishResume(acknowledged)
    }
  }

  private func finishResume(_ acknowledged: Int) {
    guard cycle == acknowledged, !awaitingResume, cover != nil else { return }
    guard !armed, let root = window?.rootViewController else {
      removeCover()
      return
    }

    // Al bloquear, el Stack ya está oculto, pero UIKit puede seguir
    // animando la hoja (incluso un gesto de cierre que luego se cancela).
    let sheet = root.presentedViewController
    if let transition = sheet?.transitionCoordinator ?? root.transitionCoordinator,
      transition.animate(alongsideTransition: nil, completion: { [weak self] _ in
        self?.acknowledge(acknowledged)
      }) { return }
    guard sheet != nil else {
      removeCover()
      return
    }
    root.dismiss(animated: false) { [weak self] in
      self?.acknowledge(acknowledged)
    }
  }

  private func removeCover() {
    cover?.isHidden = true
    cover?.windowScene = nil
    cover = nil
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }
}
