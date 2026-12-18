import Foundation
import Security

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

/// Основной путь — файл в общей папке (App Group). Бесплатная подпись её часто не даёт, поэтому есть запасной:
/// запись в Keychain, который у приложения и виджета одной подписи может оказаться общим.
public enum ShutWidgetStore {
    static let defaultGroup = "group.app.shut.wallet"

    /// Разрешения из профиля подписи (embedded.mobileprovision).
    static func entitlements(_ url: URL?) -> [String: Any] {
        guard let url = url, let raw = try? Data(contentsOf: url),
              let a = raw.range(of: Data("<?xml".utf8)), let b = raw.range(of: Data("</plist>".utf8), in: a.lowerBound..<raw.endIndex),
              let p = try? PropertyListSerialization.propertyList(from: raw.subdata(in: a.lowerBound..<b.upperBound), format: nil) as? [String: Any]
        else { return [:] }
        return p["Entitlements"] as? [String: Any] ?? [:]
    }

    /// Sideloadly и AltStore при подписи меняют имя общей группы, поэтому смотрим, какая разрешена на самом деле.
    static var groups: [String] {
        let g = entitlements(Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"))["com.apple.security.application-groups"] as? [String] ?? []
        return g.filter { $0.contains("app.shut") } + g.filter { !$0.contains("app.shut") } + [defaultGroup]
    }

    static var file: URL? {
        for g in groups {
            if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) { return dir.appendingPathComponent("widget.json") }
        }
        return nil
    }

    // ---------- запасной путь: Keychain ----------
    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.shut.widget", kSecAttrAccount as String: name]
    }
    private static func kcSet(_ name: String, _ d: Data) -> Bool {
        SecItemDelete(query(name) as CFDictionary)
        var q = query(name)
        q[kSecValueData as String] = d
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly // не уходит в копии и на другие устройства
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
    private static func kcGet(_ name: String) -> Data? {
        var q = query(name)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var r: CFTypeRef?
        return SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess ? r as? Data : nil
    }
    /// Виджет оставляет отметку. Если приложение её видит — Keychain у них общий.
    public static func hello() { if file == nil && kcGet("hello") == nil { _ = kcSet("hello", Data("1".utf8)) } }
    static var met: Bool { kcGet("hello") != nil }
    static var shared: Bool { file != nil || met }

    public static func read() -> ShutWidgetData? {
        let d: Data?
        if let f = file { d = try? Data(contentsOf: f) } else { d = kcGet("data") }
        return d.flatMap { try? JSONDecoder().decode(ShutWidgetData.self, from: $0) }
    }

    /// Запись открывается только после первой разблокировки телефона и не уходит в резервную копию.
    public static func write(_ json: Data) throws {
        guard var f = file else {
            guard met, kcSet("data", json) else { throw CocoaError(.fileNoSuchFile) }
            return
        }
        SecItemDelete(query("data") as CFDictionary)
        try json.write(to: f, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var v = URLResourceValues(); v.isExcludedFromBackup = true
        try? f.setResourceValues(v)
    }

    public static func clear() throws {
        SecItemDelete(query("data") as CFDictionary)
        guard let f = file, FileManager.default.fileExists(atPath: f.path) else { return }
        try FileManager.default.removeItem(at: f)
    }
}
