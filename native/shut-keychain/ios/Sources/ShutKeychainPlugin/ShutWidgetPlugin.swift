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

    /// Есть ли виджет в этой сборке и доступна ли общая с ним память.
    @objc func state(_ call: CAPPluginCall) {
        let ext = Bundle.main.builtInPlugInsURL?.appendingPathComponent("ShutWidget.appex")
        let has = ext.map { FileManager.default.fileExists(atPath: $0.path) } ?? false
        call.resolve(["ok": has && ShutWidgetStore.file != nil, "widget": has])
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
