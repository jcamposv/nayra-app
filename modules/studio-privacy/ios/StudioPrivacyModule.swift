import ExpoModulesCore
import UIKit

public class StudioPrivacyModule: Module {
  private weak var studio: StudioPrivacyView?

  public func definition() -> ModuleDefinition {
    Name("StudioPrivacy")
    AsyncFunction("alert") { (title: String, message: String, accept: String, cancel: String?,
                              destructive: Bool, promise: Promise) in
      MainActor.assumeIsolated {
        guard let view = self.studio, let scene = view.window?.windowScene else {
          promise.resolve(false)
          return
        }
        view.alert?.finish(false)
        view.alert = StudioAlert(scene: scene, title: title, message: message, accept: accept,
                                 cancel: cancel, destructive: destructive, promise: promise)
        view.updateVisibility()
      }
    }.runOnQueue(.main)

    View(StudioPrivacyView.self) {
      OnViewDidUpdateProps { (view: StudioPrivacyView) in
        self.studio = view
        view.updateVisibility()
      }
      Prop("contentVisible") { (view: StudioPrivacyView, value: Bool) in view.contentVisible = value }
      Events("onResume")
      Prop("armed") { (view: StudioPrivacyView, value: Bool) in view.armed = value }
      Prop("acknowledgedCycle") { (view: StudioPrivacyView, cycle: Int) in view.acknowledge(cycle) }
    }
  }
}

final class StudioPrivacyView: ExpoView {
  let onResume = EventDispatcher()
  var armed = false
  var contentVisible = false
  var alert: StudioAlert?
  private var deadline: DispatchWorkItem?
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
    if window == nil || (cover != nil && window?.windowScene !== cover?.windowScene) {
      // La vista contiene el navegador completo. Cuando se separa de la
      // escena sólo puede quedar su ventana de alerta, que retiramos primero.
      alert?.finish(false)
      alert = nil
      removeCover()
      awaitingResume = false
      backgroundAt = nil
    }
  }

  @objc private func willDeactivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene else { return }
    deadline?.cancel()
    deadline = nil
    cycle += 1
    awaitingResume = true
    alert?.setVisible(false)
    guard let scene = window.windowScene, armed || cover != nil else { return }
    guard cover == nil else { return }
    // Cubrir también la transición del navegador sin robarle el foco.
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
    if cover == nil { updateVisibility() }
    let away = backgroundAt.map { $0.duration(to: ContinuousClock.now) } ?? .zero
    backgroundAt = nil
    let milliseconds = Double(away.components.seconds) * 1000
      + Double(away.components.attoseconds) / 1e15
    onResume(["cycle": cycle, "awayMs": milliseconds])
  }

  func updateVisibility() {
    // El Stack y los selectores están dentro de esta misma vista. Nunca
    // cerramos una cadena de presentaciones ajena al estudio.
    isHidden = !contentVisible
    alert?.setVisible(contentVisible && cover == nil && !awaitingResume)
  }

  func acknowledge(_ acknowledged: Int) {
    guard acknowledged == cycle, !awaitingResume, cover != nil, deadline == nil else { return }
    // Esperar a que Fabric aplique las propiedades del mismo ciclo. Si una
    // transición se atasca, restablecer el árbol protegido antes de ceder.
    let retry = DispatchWorkItem { [weak self] in
      self?.finishResume(acknowledged, restore: true)
    }
    deadline = retry
    DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: retry)
    DispatchQueue.main.async { [weak self] in
      self?.finishResume(acknowledged, restore: false)
    }
  }

  private func finishResume(_ acknowledged: Int, restore: Bool) {
    guard cycle == acknowledged, !awaitingResume, let cover else { return }
    if restore { updateVisibility() }
    // Las dos superficies son nuestras. El navegador vuelve autorizado o
    // comprobamos que ni él ni la alerta puedan verse, incluso sin raíz.
    let authorized = contentVisible && window?.windowScene === cover.windowScene
    guard authorized || (isHidden && alert?.visible != true) else { return }
    removeCover()
    updateVisibility()
  }

  private func removeCover() {
    deadline?.cancel()
    deadline = nil
    cover?.isHidden = true
    cover?.windowScene = nil
    cover = nil
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }
}
