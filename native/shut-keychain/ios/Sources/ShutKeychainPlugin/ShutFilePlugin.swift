import Foundation
import Capacitor
import UIKit

/// Файлы и печать. WKWebView в приложении не умеет ни скачивать файлы, ни печатать, поэтому:
///  - save: системное окно «Поделиться» (там же «Сохранить в Файлы»);
///  - print: системное окно печати;
///  - шторка: когда приложение уходит с экрана, закрывает его, чтобы записи не попали в снимок для переключателя приложений.
/// Временный файл удаляется сразу после закрытия окна.
@objc(ShutFilePlugin)
public class ShutFilePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShutFilePlugin"
    public let jsName = "ShutFile"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    private var shade: UIView?

    override public func load() {
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(shadeOn), name: UIApplication.willResignActiveNotification, object: nil)
        nc.addObserver(self, selector: #selector(shadeOff), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func shadeOn() {
        guard shade == nil, let win = bridge?.viewController?.view.window else { return }
        let v = UIView(frame: win.bounds)
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        v.backgroundColor = UIColor(red: 11 / 255, green: 12 / 255, blue: 14 / 255, alpha: 1)
        let t = UILabel()
        t.text = "SHUT"
        t.font = .systemFont(ofSize: 28, weight: .semibold)
        t.textColor = UIColor(white: 1, alpha: 0.5)
        t.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(t)
        NSLayoutConstraint.activate([t.centerXAnchor.constraint(equalTo: v.centerXAnchor), t.centerYAnchor.constraint(equalTo: v.centerYAnchor)])
        win.addSubview(v)
        shade = v
    }

    @objc private func shadeOff() {
        shade?.removeFromSuperview()
        shade = nil
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let b64 = call.getString("data"), let data = Data(base64Encoded: b64) else { call.reject("bad arguments", "args"); return }
        let name = (call.getString("name") ?? "shut").replacingOccurrences(of: "/", with: "_")
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let url = dir.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: url, options: [.atomic, .completeFileProtection])
        } catch { try? FileManager.default.removeItem(at: dir); call.reject("write error", "io"); return }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else {
                try? FileManager.default.removeItem(at: dir); call.reject("busy", "busy"); return
            }
            let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            vc.completionWithItemsHandler = { _, completed, _, error in
                // окно может сообщить о закрытии несколько раз подряд: ждём, пока оно действительно закроется
                if !completed && error == nil && host.presentedViewController === vc && !vc.isBeingDismissed { return }
                try? FileManager.default.removeItem(at: dir)
                if error != nil { call.reject("share error", "io") } else { call.resolve(["saved": completed]) }
            }
            vc.popoverPresentationController?.sourceView = host.view
            vc.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY - 40, width: 1, height: 1)
            host.present(vc, animated: true)
        }
    }

    @objc func print(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? "SHUT"
        DispatchQueue.main.async {
            guard UIPrintInteractionController.isPrintingAvailable, let web = self.bridge?.webView else { call.reject("unavailable", "unavailable"); return }
            let info = UIPrintInfo(dictionary: nil)
            info.jobName = name
            info.outputType = .general
            let pc = UIPrintInteractionController.shared
            pc.printInfo = info
            pc.printFormatter = web.viewPrintFormatter()
            if !pc.present(animated: true, completionHandler: { _, _, _ in call.resolve() }) { call.reject("unavailable", "unavailable") }
        }
    }
}
