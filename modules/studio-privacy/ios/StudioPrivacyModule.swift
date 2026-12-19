import ExpoModulesCore
import UIKit

public class StudioPrivacyModule: Module {
  private weak var studio: StudioPrivacyView?

  public func definition() -> ModuleDefinition {
    Name("StudioPrivacy")
    AsyncFunction("dismissConfirmation") {
      MainActor.assumeIsolated {
        if let alert = self.studio?.alert, alert.confirmation { alert.finish(false) }
      }
    }.runOnQueue(.main)

    AsyncFunction("share") { (message: String, title: String?) in
      MainActor.assumeIsolated {
        self.studio?.share(message, title: title)
      }
    }.runOnQueue(.main)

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
      Prop("retryLabel") { (view: StudioPrivacyView, label: String) in view.retryLabel = label }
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
  var retryLabel = ""
  var alert: StudioAlert?
  private var shareWindow: UIWindow?
  private var deadline: DispatchWorkItem?
  private var acknowledged = false
  private var retryButton: UIButton?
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
      closeShare()
      alert?.finish(false)
      alert = nil
      removeCover()
      awaitingResume = false
    }
  }

  // Ventana propia, como la alerta. Incluso el popover queda fuera de la
  // ventana principal y podemos ocultarlo sin cerrar paneles de terceros.
  func share(_ message: String, title: String?) {
    guard let scene = window?.windowScene, scene.activationState == .foregroundActive,
      contentVisible, !awaitingResume, cover == nil, shareWindow == nil else { return }
    let panel = UIWindow(windowScene: scene)
    let host = UIViewController()
    panel.rootViewController = host
    panel.windowLevel = .alert
    shareWindow = panel
    panel.isHidden = false

    let item = title.map { StudioShareItem(message: message, title: $0) as Any } ?? message
    let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
    if let popover = sheet.popoverPresentationController {
      popover.sourceView = host.view
      popover.sourceRect = host.view.bounds
      popover.permittedArrowDirections = []
    }
    sheet.completionWithItemsHandler = { [weak self, weak panel] _, _, _, _ in
      guard let self, self.shareWindow === panel else { return }
      self.closeShare()
    }
    host.present(sheet, animated: true)
  }

  private func closeShare() {
    shareWindow?.isHidden = true
    shareWindow?.windowScene = nil
    shareWindow = nil
  }

  @objc private func willDeactivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene else { return }
    deadline?.cancel()
    deadline = nil
    retryButton?.isHidden = true
    acknowledged = false
    cycle += 1
    awaitingResume = true
    alert?.setVisible(false)
    guard let scene = window.windowScene, armed || cover != nil else { return }
    guard cover == nil else { return }
    // Cubrir también la transición del navegador sin robarle el foco.
    let shield = UIWindow(windowScene: scene)
    shield.windowLevel = .alert + 2
    let host = UIViewController()
    shield.rootViewController = host
    var config = UIButton.Configuration.filled()
    config.title = retryLabel
    config.buttonSize = .large
    let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
      guard let self, !self.awaitingResume, self.cover != nil else { return }
      // Otro ciclo exige una prop nueva aunque se perdiera sólo el acuse.
      self.cycle += 1
      self.requestResume()
    })
    button.isHidden = true
    button.translatesAutoresizingMaskIntoConstraints = false
    host.view.addSubview(button)
    NSLayoutConstraint.activate([
      button.centerXAnchor.constraint(equalTo: host.view.centerXAnchor),
      button.centerYAnchor.constraint(equalTo: host.view.centerYAnchor),
    ])
    retryButton = button
    shield.backgroundColor = .white
    shield.accessibilityViewIsModal = true
    shield.isHidden = false
    cover = shield
    // En iPad la transición de la escena puede fundir cada ventana por
    // separado. Ocultar también el panel detrás de la cubierta.
    updateVisibility()
  }

  @objc private func didEnterBackground(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene,
      awaitingResume else { return }
    if backgroundAt == nil { backgroundAt = ContinuousClock.now }
    if cover != nil { closeShare() }
  }

  @objc private func didActivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene,
      awaitingResume else { return }
    awaitingResume = false
    requestResume()
  }

  private func requestResume() {
    acknowledged = false
    retryButton?.isHidden = true
    if cover != nil {
      // El plazo también cubre un evento o un acuse perdido en el puente.
      let timeout = DispatchWorkItem { [weak self, cycle] in
        guard let self, self.cycle == cycle, !self.awaitingResume, self.cover != nil else { return }
        self.updateVisibility()
        self.finishResume(cycle)
        self.retryButton?.isHidden = false
      }
      deadline = timeout
      DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: timeout)
    } else {
      updateVisibility()
    }
    // Conservar el inicio de la ausencia hasta que el estudio esté seguro.
    let away = backgroundAt.map { $0.duration(to: ContinuousClock.now) } ?? .zero
    if cover == nil { backgroundAt = nil }
    let milliseconds = Double(away.components.seconds) * 1000
      + Double(away.components.attoseconds) / 1e15
    onResume(["cycle": cycle, "awayMs": milliseconds])
  }

  func updateVisibility() {
    // El Stack y los selectores están dentro de esta misma vista. Nunca
    // cerramos una cadena de presentaciones ajena al estudio.
    isHidden = !contentVisible || cover != nil
    if !contentVisible { closeShare() }
    shareWindow?.isHidden = isHidden
    alert?.setVisible(contentVisible && cover == nil && !awaitingResume)
  }

  func acknowledge(_ value: Int) {
    guard value == cycle, !awaitingResume, cover != nil else { return }
    acknowledged = true
    // Esperar a que Fabric aplique las propiedades del mismo ciclo.
    DispatchQueue.main.async { [weak self] in
      self?.finishResume(value)
    }
  }

  private func finishResume(_ value: Int) {
    guard cycle == value, acknowledged, !awaitingResume, let cover else { return }
    let authorized = contentVisible && window?.windowScene === cover.windowScene
    guard shareWindow?.isHidden != false, backgroundAt == nil || shareWindow == nil else { return }
    guard authorized || (!contentVisible && isHidden && alert?.visible != true) else { return }
    removeCover()
    updateVisibility()
  }

  private func removeCover() {
    deadline?.cancel()
    deadline = nil
    backgroundAt = nil
    retryButton = nil
    cover?.isHidden = true
    cover?.windowScene = nil
    cover = nil
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }
}

private final class StudioShareItem: NSObject, UIActivityItemSource {
  let message: String
  let title: String

  init(message: String, title: String) {
    self.message = message
    self.title = title
  }

  func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any {
    message
  }

  func activityViewController(_ activityViewController: UIActivityViewController,
                              itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
    message
  }

  func activityViewController(_ activityViewController: UIActivityViewController,
                              subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
    title
  }
}
