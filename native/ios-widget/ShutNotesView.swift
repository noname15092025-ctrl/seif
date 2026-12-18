// Вид виджета «Заметки»: отмеченные человеком заметки — название и первые строки. Нажатие открывает заметку в SHUT после входа.
// Здесь только рисование, без WidgetKit (см. ShutWidgetView.swift).
import SwiftUI

struct ShutNotesView: View {
    let data: ShutWidgetData?
    let size: ShutSize

    private var en: Bool { data.map { $0.lang == "en" } ?? !(Locale.preferredLanguages.first ?? "ru").hasPrefix("ru") }
    private func t(_ ru: String, _ e: String) -> String { en ? e : ru }
    private var notes: [ShutWidgetNote] { data?.notes ?? [] }

    /// Номер заметки может содержать / и +, поэтому в ссылке он кодируется.
    static func link(_ x: ShutWidgetNote) -> String { "note/" + (x.id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "") }

    var body: some View {
        Group {
            if notes.isEmpty { empty }
            else {
                switch size {
                case .small: text(notes[0], 6)
                case .medium: medium
                case .large: large
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 8) {
            title
            Text(t("Откройте заметку в SHUT, нажмите «⋯» и «Показать в виджете»", "Open a note in SHUT, tap “⋯”, then “Show in widget”"))
                .font(.system(size: 13)).foregroundColor(shutDim).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
    }
    private var title: some View { Text(t("Заметки", "Notes")).font(.system(size: 17, weight: .semibold)).foregroundColor(shutText) }

    private func text(_ x: ShutWidgetNote, _ lines: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(x.n).font(.system(size: 15, weight: .semibold)).foregroundColor(shutText).lineLimit(1)
            if !x.b.isEmpty { Text(x.b).font(.system(size: 13)).foregroundColor(shutDim).lineLimit(lines).multilineTextAlignment(.leading) }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .contentShape(Rectangle())
        .privacySensitive()
    }
    private func card(_ x: ShutWidgetNote, _ lines: Int) -> some View {
        ShutTap(ShutNotesView.link(x)) {
            text(x, lines).padding(12)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(shutPanel))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.white.opacity(0.1), lineWidth: 1))
        }
    }
    /// Одна заметка — во всю ширину, две и больше — две карточки рядом.
    @ViewBuilder private var medium: some View {
        if notes.count == 1 { ShutTap(ShutNotesView.link(notes[0])) { text(notes[0], 6) } }
        else { HStack(spacing: 10) { card(notes[0], 4); card(notes[1], 4) } }
    }
    private var large: some View {
        let shown = Array(notes.prefix(4)), more = notes.count - shown.count, lines = shown.count == 1 ? 12 : shown.count == 2 ? 5 : 4
        return VStack(spacing: 10) {
            HStack(spacing: 10) {
                title
                if more > 0 { Text(t("ещё ", "+") + "\(more)" + t("", " more")).font(.system(size: 12)).foregroundColor(shutDim) }
                Spacer(minLength: 6)
                ShutTap("new-note") {
                    Image(systemName: "square.and.pencil").font(.system(size: 15, weight: .semibold)).foregroundColor(shutText)
                        .frame(width: 36, height: 36).background(Circle().fill(shutPanel)).overlay(Circle().stroke(Color.white.opacity(0.1), lineWidth: 1))
                }
                .accessibilityLabel(t("Новая заметка", "New note"))
            }
            if shown.count <= 2 { ForEach(shown, id: \.id) { card($0, lines) } }
            else {
                HStack(spacing: 10) { card(shown[0], lines); card(shown[1], lines) }
                HStack(spacing: 10) { card(shown[2], lines); if shown.count > 3 { card(shown[3], lines) } }
            }
        }
    }
}
