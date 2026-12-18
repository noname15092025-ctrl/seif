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
let nt = [
    ShutWidgetNote(id: "a/+", n: "Покупки на выходные", b: "○ Хлеб и молоко\n○ Сыр\n✓ Кофе в зёрнах\n○ Яблоки, груши и ещё что-нибудь к чаю\n○ Корм коту\n○ Батарейки"),
    ShutWidgetNote(id: "b", n: "Идеи", b: "Съездить в горы на выходных, взять палатку и термос. Спросить у Саши про дорогу."),
    ShutWidgetNote(id: "c", n: "Ремонт", b: "Размеры окна 140 на 120\nКраска матовая"), ShutWidgetNote(id: "d", n: "Без названия", b: ""), ShutWidgetNote(id: "e", n: "Пятая", b: "")]
func nd(_ n: Int, _ l: String = "ru") -> ShutWidgetData { ShutWidgetData(lang: l, on: false, items: [], notes: Array(nt.prefix(n))) }
let S = CGSize(width: 158, height: 158), M = CGSize(width: 338, height: 158), L = CGSize(width: 338, height: 354)
let noteCases: [(String, ShutWidgetData?, ShutSize, CGSize)] = [
    ("small", nd(1), .small, S), ("medium1", nd(1), .medium, M), ("medium", nd(3), .medium, M), ("large1", nd(1), .large, L), ("large2", nd(2), .large, L), ("large3", nd(3), .large, L), ("large", nd(5), .large, L), ("empty", nil, .small, S), ("en", nd(0, "en"), .medium, M)]
let out = CommandLine.arguments[1]
MainActor.assumeIsolated {
    let all = cases.map { ($0.0, AnyView(ShutWidgetView(data: $0.1, date: now, size: $0.2)), $0.3) } + noteCases.map { ("notes-" + $0.0, AnyView(ShutNotesView(data: $0.1, size: $0.2)), $0.3) }
    for (name, view, s) in all {
        let v = view.padding(16).frame(width: s.width, height: s.height).background(shutBg).clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous)).environment(\.colorScheme, .dark)
        let r = ImageRenderer(content: v); r.scale = 3
        guard let img = r.cgImage, let png = NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:]) else { fatalError("нет картинки " + name) }
        try! png.write(to: URL(fileURLWithPath: out + "/widget-" + name + ".png"))
    }
}
