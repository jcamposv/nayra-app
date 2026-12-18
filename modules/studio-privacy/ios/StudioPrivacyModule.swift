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
  private let cover = UIView()
  private var cycle = 0
  private var backgroundAt: ContinuousClock.Instant?
  private var awaitingResume = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    cover.backgroundColor = .white
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.accessibilityViewIsModal = true
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(willDeactivate), name: UIScene.willDeactivateNotification, object: nil)
    center.addObserver(self, selector: #selector(didEnterBackground), name: UIScene.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(didActivate), name: UIScene.didActivateNotification, object: nil)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      cover.removeFromSuperview()
      awaitingResume = false
      backgroundAt = nil
    }
  }

  @objc private func willDeactivate(_ notification: Notification) {
    guard let window, notification.object as? UIScene === window.windowScene else { return }
    cycle += 1
    awaitingResume = true
    guard armed || cover.superview != nil else { return }
    dismissStudioConfirmation(in: window.windowScene)
    cover.frame = window.bounds
    window.addSubview(cover)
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
    // Let the Fabric transaction install the lock screen before removing the cover.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.cycle == acknowledged, !self.awaitingResume else { return }
      self.cover.removeFromSuperview()
    }
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }
}
