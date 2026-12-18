import Foundation
import Capacitor
import StoreKit

/// Покупка SHUT Plus через App Store (StoreKit 2). Окно оплаты показывает сама система.
/// Наружу отдаётся подписанная Apple запись о покупке (JWS): её подпись проверяет наш сервер.
@objc(ShutStorePlugin)
public class ShutStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShutStorePlugin"
    public let jsName = "ShutStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "owned", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise)
    ]
    private var updates: Task<Void, Never>?

    /// Продления, покупки с одобрением родителей и возвраты приходят сюда, даже если окно покупки закрыто.
    override public func load() {
        updates = Task.detached { [weak self] in
            for await result in Transaction.updates {
                guard case .verified(let t) = result else { continue }
                self?.notifyListeners("changed", data: ["jws": result.jwsRepresentation], retainUntilConsumed: true)
                await t.finish()
            }
        }
    }
    deinit { updates?.cancel() }

    @objc func products(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        Task {
            do {
                let list = try await Product.products(for: ids)
                var items: [[String: Any]] = []
                for p in list {
                    var unit = "", trial = 0
                    if let s = p.subscription {
                        switch s.subscriptionPeriod.unit {
                        case .year: unit = "year"
                        case .month: unit = "month"
                        case .week: unit = "week"
                        case .day: unit = "day"
                        @unknown default: unit = ""
                        }
                        // Пробный период: показываем, только если этому Apple ID он ещё положен
                        if let o = s.introductoryOffer, o.paymentMode == .freeTrial, await s.isEligibleForIntroOffer {
                            let n = o.period.value * o.periodCount
                            switch o.period.unit {
                            case .day: trial = n
                            case .week: trial = n * 7
                            case .month: trial = n * 30
                            case .year: trial = n * 365
                            @unknown default: trial = 0
                            }
                        }
                    }
                    items.append(["id": p.id, "price": p.displayPrice, "unit": unit, "trial": trial])
                }
                call.resolve(["items": items])
            } catch { call.reject("store unavailable", "unavailable") }
        }
    }

    @objc func buy(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else { call.reject("bad arguments", "args"); return }
        Task { @MainActor in
            do {
                guard let product = try await Product.products(for: [id]).first else { call.reject("no product", "unavailable"); return }
                switch try await product.purchase() {
                case .success(let result):
                    guard case .verified(let t) = result else { call.reject("not verified", "failed"); return }
                    call.resolve(["state": "ok", "jws": result.jwsRepresentation])
                    await t.finish()
                case .pending: call.resolve(["state": "pending"])
                case .userCancelled: call.resolve(["state": "cancel"])
                @unknown default: call.resolve(["state": "cancel"])
                }
            } catch { call.reject("purchase failed", "failed") }
        }
    }

    @objc func owned(_ call: CAPPluginCall) {
        Task { call.resolve(["items": await Self.entitlements()]) }
    }

    /// «Восстановить покупки»: система может спросить пароль Apple ID.
    @objc func restore(_ call: CAPPluginCall) {
        Task {
            do { try await AppStore.sync() } catch { call.reject("cancelled", "cancel"); return }
            call.resolve(["items": await Self.entitlements()])
        }
    }

    private static func entitlements() async -> [String] {
        var out: [String] = []
        for await r in Transaction.currentEntitlements { if case .verified = r { out.append(r.jwsRepresentation) } }
        return out
    }
}
