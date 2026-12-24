import UIKit
import WebKit

@main final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Кнопку виджета могли нажать, когда плеер закрыт: тогда экрана нет, а музыка уже нужна
        Remote.run = { action in
            switch action {
            case "next": Engine.shared.step(1)
            case "previous": Engine.shared.step(-1)
            default: Engine.shared.toggle()
            }
        }
        _ = Engine.shared
        return true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: scene)
        window?.rootViewController = Screen()
        window?.makeKeyAndVisible()
    }
}

/// Экран: внутри та же страница плеера, а файлы, музыку и виджет даёт ей телефон.
final class Screen: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private var web: WKWebView!
    private let importer = Importer()
    private var dark = false
    override var preferredStatusBarStyle: UIStatusBarStyle { dark ? .lightContent : .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        let options = WKWebViewConfiguration()
        options.setURLSchemeHandler(Pages(), forURLScheme: "madina")
        options.allowsInlineMediaPlayback = true
        options.mediaTypesRequiringUserActionForPlayback = []
        options.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "madina")
        web = WKWebView(frame: view.bounds, configuration: options)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false; web.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        paint(Engine.shared.look.back, Engine.shared.look.dark)
        importer.host = self
        importer.onProgress = { [weak self] token, percent in self?.event("copy", ["token": token, "percent": percent]) }
        Engine.shared.onState = { [weak self] in self?.event("state", $0) }
        Engine.shared.onFail = { [weak self] in self?.event("failed", [:]) }
        web.load(URLRequest(url: Pages.home))
    }

    private func paint(_ back: String, _ dark: Bool) {
        let n = Int(back.dropFirst(), radix: 16) ?? 0xffd9d0
        view.backgroundColor = UIColor(red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1)
        self.dark = dark
        overrideUserInterfaceStyle = dark ? .dark : .light
        setNeedsStatusBarAppearanceUpdate()
    }

    private static func json(_ value: Any) -> String {
        String(decoding: (try? JSONSerialization.data(withJSONObject: value)) ?? Data("{}".utf8), as: UTF8.self)
    }
    private func event(_ name: String, _ data: [String: Any]) {
        web.evaluateJavaScript("window.madinaEvent&&window.madinaEvent('\(name)',\(Self.json(data)))")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        do {
            guard message.frameInfo.isMainFrame, let text = message.body as? String,
                  let m = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let name = m["name"] as? String else { throw Failure("Неверный запрос") }
            return (Self.json(["data": try await answer(name, m["args"] as? [String: Any] ?? [:]) ?? NSNull()]), nil)
        } catch { return (Self.json(["error": error.localizedDescription]), nil) }
    }

    private func answer(_ name: String, _ a: [String: Any]) async throws -> Any? {
        func text(_ key: String) throws -> String { guard let v = a[key] as? String else { throw Failure("Неверный запрос") }; return v }
        func number(_ key: String) -> Double { (a[key] as? NSNumber)?.doubleValue ?? 0 }
        func disk<T>(_ work: @escaping () throws -> T) async throws -> T { try await Task.detached(operation: work).value }
        func tracks(_ value: Any?) throws -> [Track] { try JSONDecoder().decode([Track].self, from: JSONSerialization.data(withJSONObject: value ?? [])) }
        let engine = Engine.shared
        switch name {
        case "read": let file = try text("name"); return try await disk { try Store.read(file) }
        case "write": let file = try text("name"), body = try text("text"); try await disk { try Store.write(file, body) }
        case "slice":
            let file = try Store.inside(Store.media, text("file")), start = UInt64(max(0, number("start"))), length = Int(min(number("length"), 9 * 1024 * 1024))
            return try await disk {
                let handle = try FileHandle(forReadingFrom: file); defer { try? handle.close() }
                try handle.seek(toOffset: start)
                return (try handle.read(upToCount: length) ?? Data()).base64EncodedString()
            }
        case "drop": try? FileManager.default.removeItem(at: Store.inside(Store.media, text("file")))
        case "ignore": Store.ignore(String(try text("token").dropFirst(5)))
        case "putCover":
            guard let data = Data(base64Encoded: try text("data")) else { throw Failure("Не удалось сохранить обложку") }
            let file = UUID().uuidString + ".jpg"
            try await disk { try data.write(to: Store.covers.appendingPathComponent(file)) }
            return file
        case "dropCover": try? FileManager.default.removeItem(at: Store.inside(Store.covers, text("file")))
        case "strays": return try await disk { Store.strays() }
        case "pick": return await importer.pick(gallery: a["from"] as? String == "gallery")
        case "take": return try await importer.take(text("token"))
        case "cancel": importer.cancel(try text("token"))
        case "state": return engine.state
        case "play": engine.play()
        case "pause": engine.pause()
        case "next": engine.step(1)
        case "previous": engine.step(-1)
        case "seek": engine.seek(number("position"))
        case "sleep": engine.sleep(number("until"))
        case "open": engine.open(try tracks([a["item"] ?? [:]])[0], play: a["play"] as? Bool ?? false, at: number("position"))
        case "queue": engine.setQueue(try tracks(a["items"]), loop: Int(number("loop")), shuffle: a["shuffle"] as? Bool ?? false)
        case "name": engine.setName(try text("name"))
        case "bars":
            let back = try text("color"), dark = a["dark"] as? Bool ?? false
            paint(back, dark); engine.setLook(back: back, dark: dark, accent: try text("accent"))
        default: throw Failure("Неизвестная команда")
        }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, url.scheme != "madina", url.scheme != "about" else { return .allow }
        await UIApplication.shared.open(url)
        return .cancel
    }
    /// Система иногда выгружает страницу из памяти, пока плеер свёрнут.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: Pages.home)) }
}
