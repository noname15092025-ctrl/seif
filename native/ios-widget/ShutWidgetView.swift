// Вид виджета SHUT: чёрно-графитовый фон, белые значки — как в самом приложении.
// Здесь только рисование, без WidgetKit: этот же файл сборка превращает в картинки для проверки (scripts/widget-shot).
import SwiftUI

enum ShutSize { case small, medium, large }

let shutText = Color(red: 242/255, green: 242/255, blue: 244/255)
let shutDim = Color(red: 160/255, green: 165/255, blue: 174/255)
let shutPanel = Color.white.opacity(0.08)
let shutBg = LinearGradient(colors: [Color(red: 36/255, green: 37/255, blue: 41/255), Color(red: 11/255, green: 12/255, blue: 14/255)], startPoint: .topLeading, endPoint: .bottomTrailing)

/// Нажимаемая область. Для картинок (флаг SHOT) ссылка не нужна: рисовалка на Mac её не показывает.
struct ShutTap<Content: View>: View {
    let go: String, content: Content
    init(_ go: String, @ViewBuilder content: () -> Content) { self.go = go; self.content = content() }
    var body: some View {
        #if SHOT
        content
        #else
        Link(destination: URL(string: "shut://" + go)!) { content }
        #endif
    }
}

struct ShutWidgetView: View {
    let data: ShutWidgetData?
    let date: Date
    let size: ShutSize

    private var en: Bool { data.map { $0.lang == "en" } ?? !(Locale.preferredLanguages.first ?? "ru").hasPrefix("ru") }
    private func t(_ ru: String, _ e: String) -> String { en ? e : ru }
    private var items: [ShutWidgetItem] {
        let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
        let day = f.string(from: date)
        f.dateFormat = "HH:mm"; let now = f.string(from: date)
        // прошедшие сегодня события больше не нужны
        return (data?.items ?? []).filter { $0.d == day && ($0.t.isEmpty || $0.t >= now) }
    }
    private var dayName: String {
        let f = DateFormatter(); f.locale = Locale(identifier: en ? "en_GB" : "ru_RU"); f.dateFormat = size == .small ? "d MMM" : "EEEE, d MMMM"
        return f.string(from: date)
    }

    var body: some View {
        Group {
            switch size {
            case .small: list(2)
            case .medium: HStack(spacing: 14) { list(3); VStack(spacing: 8) { round("checkmark", "new-task"); round("square.and.pencil", "new-note"); round("key", "new-entry") } }
            case .large: VStack(spacing: 14) { list(6); HStack(spacing: 8) { wide("checkmark", t("Задача", "Task"), "new-task"); wide("square.and.pencil", t("Заметка", "Note"), "new-note"); wide("key", t("Запись", "Item"), "new-entry") } }
            }
        }
    }

    private func list(_ max: Int) -> some View {
        let all = items, shown = Array(all.prefix(size == .small || all.count <= max ? max : max - 1))
        return ShutTap("calendar") {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text(t("Сегодня", "Today")).font(.system(size: 17, weight: .semibold)).foregroundColor(shutText)
                    Spacer(minLength: 6)
                    Text(dayName).font(.system(size: 12)).foregroundColor(shutDim).lineLimit(1)
                }
                .padding(.bottom, 8)
                if data == nil || data?.on != true {
                    hint(t("Включите показ дел: SHUT → Профиль → Виджет", "Turn on your plans: SHUT → Profile → Widget"))
                } else if all.isEmpty {
                    hint(t("На сегодня дел нет", "Nothing for today"))
                } else {
                    ForEach(Array(shown.enumerated()), id: \.offset) { i, x in
                        if i > 0 { Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1) }
                        item(x).padding(.vertical, size == .small ? 4 : 6)
                    }
                    if all.count > shown.count { Text(t("ещё ", "+") + "\(all.count - shown.count)" + t("", " more")).font(.system(size: 12)).foregroundColor(shutDim).padding(.top, size == .small ? 1 : 4) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .contentShape(Rectangle())
        }
    }
    private func hint(_ s: String) -> some View { Text(s).font(.system(size: 13)).foregroundColor(shutDim).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true) }
    @ViewBuilder private func item(_ x: ShutWidgetItem) -> some View {
        if size == .small && !x.t.isEmpty { // в маленьком время под названием, иначе название почти не видно
            VStack(alignment: .leading, spacing: 1) {
                Text(x.n).font(.system(size: 14)).foregroundColor(shutText).lineLimit(1).privacySensitive()
                Text(x.t).font(.system(size: 12).monospacedDigit()).foregroundColor(shutDim)
            }
        } else { line(x) }
    }
    private func line(_ x: ShutWidgetItem) -> some View {
        HStack(spacing: 8) {
            if x.t.isEmpty { Image(systemName: x.k == "task" ? "circle" : "calendar").font(.system(size: 12, weight: .medium)).foregroundColor(shutDim) }
            Text(x.n).font(.system(size: 14)).foregroundColor(shutText).lineLimit(1).privacySensitive()
            Spacer(minLength: 4)
            if !x.t.isEmpty { Text(x.t).font(.system(size: 13).monospacedDigit()).foregroundColor(shutDim) }
            else if x.late == true && size != .small { Text(t("просрочено", "overdue")).font(.system(size: 12)).foregroundColor(shutDim) }
        }
    }
    private func round(_ icon: String, _ go: String) -> some View {
        ShutTap(go) {
            Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundColor(shutText)
                .frame(width: 36, height: 36).background(Circle().fill(shutPanel)).overlay(Circle().stroke(Color.white.opacity(0.1), lineWidth: 1))
        }
        .accessibilityLabel(go == "new-task" ? t("Новая задача", "New task") : go == "new-note" ? t("Новая заметка", "New note") : t("Новая запись", "New item"))
    }
    private func wide(_ icon: String, _ title: String, _ go: String) -> some View {
        ShutTap(go) {
            HStack(spacing: 6) { Image(systemName: icon).font(.system(size: 13, weight: .semibold)); Text(title).font(.system(size: 13, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8) }
                .foregroundColor(shutText).frame(maxWidth: .infinity).frame(height: 44)
                .background(Capsule().fill(shutPanel)).overlay(Capsule().stroke(Color.white.opacity(0.1), lineWidth: 1))
        }
    }
}
