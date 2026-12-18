import Foundation
import Capacitor
import WidgetKit

/// Передаёт виджетам ближайшие дела и отмеченные заметки (app/widget.js) и стирает его.
@objc(ShutWidgetPlugin)
public class ShutWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShutWidgetPlugin"
    public let jsName = "ShutWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    /// Есть ли виджет в этой установке (widget) и видит ли он то, что передаёт приложение (ok).
    /// why — короткий код для поддержки: общая папка, группы и Keychain в подписи приложения/виджета, отметка виджета. Личного в нём нет.
    @objc func state(_ call: CAPPluginCall) {
        let ext = Bundle.main.builtInPlugInsURL?.appendingPathComponent("ShutWidget.appex")
        let has = ext.map { FileManager.default.fileExists(atPath: $0.path) } ?? false
        let a = ShutWidgetStore.entitlements(Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"))
        let w = ShutWidgetStore.entitlements(ext?.appendingPathComponent("embedded.mobileprovision"))
        let n = { (e: [String: Any], k: String) -> String in e.isEmpty ? "-" : String((e[k] as? [String])?.count ?? 0) }
        let g = "com.apple.security.application-groups", k = "keychain-access-groups"
        let why = "f\(ShutWidgetStore.file != nil ? 1 : 0) g\(n(a, g))/\(n(w, g)) k\(n(a, k))/\(n(w, k)) h\(ShutWidgetStore.met ? 1 : 0)"
        call.resolve(["ok": has && ShutWidgetStore.shared, "widget": has, "why": why])
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let s = call.getString("json"), s.utf8.count < 65536 else { call.reject("bad arguments", "args"); return }
        let d = Data(s.utf8)
        guard (try? JSONDecoder().decode(ShutWidgetData.self, from: d)) != nil else { call.reject("bad data", "args"); return }
        do { try ShutWidgetStore.write(d) } catch { call.reject("no shared storage", "io"); return }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        do { try ShutWidgetStore.clear() } catch { call.reject("clear error", "io"); return }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
