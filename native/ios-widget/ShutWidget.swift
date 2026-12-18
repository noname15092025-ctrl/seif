// Виджеты SHUT для главного экрана iPhone (WidgetKit): «Сегодня» (дела и быстрые кнопки) и «Заметки» (отмеченные человеком).
// Сейф виджет не читает: он видит только то, что приложение положило в общую память (ShutWidgetStore.swift).
// Цель в Xcode-проект добавляет scripts/ios-widget.rb, вид — в ShutWidgetView.swift и ShutNotesView.swift.
import WidgetKit
import SwiftUI

struct ShutEntry: TimelineEntry { let date: Date; let data: ShutWidgetData? }

struct ShutProvider: TimelineProvider {
    private var sample: ShutWidgetData {
        let ru = (Locale.preferredLanguages.first ?? "ru").hasPrefix("ru")
        let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
        let d = f.string(from: Date())
        return ShutWidgetData(lang: ru ? "ru" : "en", on: true, items: [ShutWidgetItem(k: "event", d: d, t: "23:30", n: ru ? "Встреча" : "Meeting"), ShutWidgetItem(k: "task", d: d, t: "", n: ru ? "Купить билеты" : "Buy tickets")])
    }
    func placeholder(in context: Context) -> ShutEntry { ShutEntry(date: Date(), data: sample) }
    func getSnapshot(in context: Context, completion: @escaping (ShutEntry) -> Void) { ShutWidgetStore.hello(); completion(ShutEntry(date: Date(), data: context.isPreview ? sample : ShutWidgetStore.read())) }
    /// Новый кадр — когда начинается очередное событие (оно уходит из списка) и в полночь.
    func getTimeline(in context: Context, completion: @escaping (Timeline<ShutEntry>) -> Void) { ShutWidgetStore.hello();
        let data = ShutWidgetStore.read(), now = Date(), cal = Calendar.current
        let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH:mm"
        var dates: Set<Date> = [now]
        for x in data?.items ?? [] where !x.t.isEmpty { if let s = f.date(from: x.d + " " + x.t), s > now { dates.insert(s.addingTimeInterval(60)) } }
        for i in 1...7 { if let d = cal.date(byAdding: .day, value: i, to: cal.startOfDay(for: now)) { dates.insert(d) } }
        completion(Timeline(entries: dates.sorted().map { ShutEntry(date: $0, data: data) }, policy: .atEnd))
    }
}

struct ShutWidgetRoot: View {
    @Environment(\.widgetFamily) private var family
    let entry: ShutEntry
    var body: some View {
        let v = ShutWidgetView(data: entry.data, date: entry.date, size: family == .systemSmall ? .small : family == .systemLarge ? .large : .medium)
            .widgetURL(URL(string: "shut://calendar"))
        // iOS 17 сама даёт отступы и требует containerBackground; на iOS 15–16 — обычный фон
        shutFrame(v)
    }
}
@ViewBuilder private func shutFrame<V: View>(_ v: V) -> some View {
    if #available(iOSApplicationExtension 17.0, *) { v.containerBackground(for: .widget) { shutBg } }
    else { v.padding(16).frame(maxWidth: .infinity, maxHeight: .infinity).background(shutBg) }
}

struct ShutNotesProvider: TimelineProvider {
    private var sample: ShutWidgetData {
        let ru = (Locale.preferredLanguages.first ?? "ru").hasPrefix("ru")
        return ShutWidgetData(lang: ru ? "ru" : "en", on: false, items: [], notes: [
            ShutWidgetNote(id: "a", n: ru ? "Покупки" : "Groceries", b: ru ? "○ Хлеб\n○ Молоко\n✓ Кофе" : "○ Bread\n○ Milk\n✓ Coffee"),
            ShutWidgetNote(id: "b", n: ru ? "Идеи" : "Ideas", b: ru ? "Съездить в горы на выходных" : "A weekend in the mountains")])
    }
    func placeholder(in context: Context) -> ShutEntry { ShutEntry(date: Date(), data: sample) }
    func getSnapshot(in context: Context, completion: @escaping (ShutEntry) -> Void) { ShutWidgetStore.hello(); completion(ShutEntry(date: Date(), data: context.isPreview ? sample : ShutWidgetStore.read())) }
    /// Заметки меняются только в приложении, а оно само просит обновить виджет.
    func getTimeline(in context: Context, completion: @escaping (Timeline<ShutEntry>) -> Void) { ShutWidgetStore.hello(); completion(Timeline(entries: [ShutEntry(date: Date(), data: ShutWidgetStore.read())], policy: .never)) }
}

struct ShutNotesRoot: View {
    @Environment(\.widgetFamily) private var family
    let entry: ShutEntry
    var body: some View {
        // маленький виджет — одна область нажатия: сразу открывает свою заметку
        let first = family == .systemSmall ? entry.data?.notes?.first.map(ShutNotesView.link) : nil
        shutFrame(ShutNotesView(data: entry.data, size: family == .systemSmall ? .small : family == .systemLarge ? .large : .medium).widgetURL(URL(string: "shut://" + (first ?? "notes"))))
    }
}

struct ShutNotesWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ShutNotes", provider: ShutNotesProvider()) { ShutNotesRoot(entry: $0) }
            .configurationDisplayName("Заметки")
            .description("Заметки, которые вы отметили в SHUT")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct ShutWidgets: WidgetBundle {
    var body: some Widget { ShutWidget(); ShutNotesWidget() }
}

struct ShutWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ShutWidget", provider: ShutProvider()) { ShutWidgetRoot(entry: $0) }
            .configurationDisplayName("Сегодня")
            .description("Дела на сегодня и быстрые кнопки")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
