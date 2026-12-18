// Рисует виджет в картинки на Mac сборки: так его вид можно проверить без телефона.
import SwiftUI
import AppKit

let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd HH:mm"
let now = f.date(from: "2026-12-18 09:41")!, d = "2026-12-18"
let full = ShutWidgetData(lang: "ru", on: true, items: [
    ShutWidgetItem(k: "event", d: d, t: "08:00", n: "Уже прошло"), ShutWidgetItem(k: "event", d: d, t: "11:30", n: "Встреча с командой по поводу нового проекта"),
    ShutWidgetItem(k: "event", d: d, t: "18:00", n: "Стоматолог"), ShutWidgetItem(k: "task", d: d, t: "", n: "Оплатить интернет", late: true),
    ShutWidgetItem(k: "task", d: d, t: "", n: "Купить билеты"), ShutWidgetItem(k: "task", d: "2026-12-19", t: "", n: "Завтрашняя")])
let cases: [(String, ShutWidgetData?, ShutSize, CGSize)] = [
    ("small", full, .small, CGSize(width: 158, height: 158)), ("medium", full, .medium, CGSize(width: 338, height: 158)), ("large", full, .large, CGSize(width: 338, height: 354)),
    ("empty", ShutWidgetData(lang: "ru", on: true, items: []), .medium, CGSize(width: 338, height: 158)), ("off", nil, .small, CGSize(width: 158, height: 158)),
    ("en", ShutWidgetData(lang: "en", on: true, items: Array(full.items.prefix(2))), .large, CGSize(width: 338, height: 354))]
let out = CommandLine.arguments[1]
MainActor.assumeIsolated {
    for (name, data, size, s) in cases {
        let v = ShutWidgetView(data: data, date: now, size: size).padding(16).frame(width: s.width, height: s.height).background(shutBg).clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous)).environment(\.colorScheme, .dark)
        let r = ImageRenderer(content: v); r.scale = 3
        guard let img = r.cgImage, let png = NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:]) else { fatalError("нет картинки " + name) }
        try! png.write(to: URL(fileURLWithPath: out + "/widget-" + name + ".png"))
    }
}
