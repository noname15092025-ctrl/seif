import Foundation

/// Общая память приложения и виджета. Файл входит и в приложение, и в виджет.
/// Лежит здесь только то, что человек сам разрешил показывать: ближайшие дела (названия и время) и начало отмеченных заметок.
public struct ShutWidgetItem: Codable {
    public let k: String      // event | task
    public let d: String      // день, yyyy-MM-dd
    public let t: String      // время, HH:mm; пусто — без времени
    public let n: String      // название
    public let late: Bool?    // просроченная задача
    public init(k: String, d: String, t: String, n: String, late: Bool? = nil) { self.k = k; self.d = d; self.t = t; self.n = n; self.late = late }
}

public struct ShutWidgetNote: Codable {
    public let id: String
    public let n: String      // название
    public let b: String      // первые строки без разметки
    public init(id: String, n: String, b: String) { self.id = id; self.n = n; self.b = b }
}

public struct ShutWidgetData: Codable {
    public let lang: String
    public let on: Bool
    public let items: [ShutWidgetItem]
    public let notes: [ShutWidgetNote]?
    public init(lang: String, on: Bool, items: [ShutWidgetItem], notes: [ShutWidgetNote]? = nil) { self.lang = lang; self.on = on; self.items = items; self.notes = notes }
}

public enum ShutWidgetStore {
    static let defaultGroup = "group.app.shut.wallet"

    /// Sideloadly и AltStore при подписи меняют имя общей группы, поэтому смотрим, какая разрешена на самом деле.
    static var groups: [String] {
        var out: [String] = []
        if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let raw = try? Data(contentsOf: url),
           let a = raw.range(of: Data("<?xml".utf8)), let b = raw.range(of: Data("</plist>".utf8), in: a.lowerBound..<raw.endIndex),
           let p = try? PropertyListSerialization.propertyList(from: raw.subdata(in: a.lowerBound..<b.upperBound), format: nil) as? [String: Any],
           let e = p["Entitlements"] as? [String: Any], let g = e["com.apple.security.application-groups"] as? [String] {
            out = g.filter { $0.contains("app.shut") } + g.filter { !$0.contains("app.shut") }
        }
        return out + [defaultGroup]
    }

    static var file: URL? {
        for g in groups {
            if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) { return dir.appendingPathComponent("widget.json") }
        }
        return nil
    }

    public static func read() -> ShutWidgetData? {
        guard let f = file, let d = try? Data(contentsOf: f) else { return nil }
        return try? JSONDecoder().decode(ShutWidgetData.self, from: d)
    }

    /// Файл открывается только после первой разблокировки телефона и не уходит в резервную копию.
    public static func write(_ json: Data) throws {
        guard var f = file else { throw CocoaError(.fileNoSuchFile) }
        try json.write(to: f, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var v = URLResourceValues(); v.isExcludedFromBackup = true
        try? f.setResourceValues(v)
    }

    public static func clear() throws {
        guard let f = file, FileManager.default.fileExists(atPath: f.path) else { return }
        try FileManager.default.removeItem(at: f)
    }
}
