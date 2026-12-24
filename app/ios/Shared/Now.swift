import AppIntents
import Foundation

/// Что показывает виджет. Плеер пишет это в общую с виджетом папку.
struct Now: Codable, Equatable {
    var title = "Любимые песни"
    var artist = "Открой плеер"
    var playing = false
    var name = "Madina"
    var dark = false
    var back = "#ffd9d0"
    var accent = "#ec476b"

    private static let folder: URL? = {
        // Программы для установки без App Store меняют имя общей папки и пишут новое сюда
        let own = (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String]) ?? []
        for id in own + ["group.io.github.shakhzodmir.madina"] {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) { return url }
        }
        return nil
    }()
    static var cover: URL? { folder?.appendingPathComponent("cover.jpg") }
    private static var file: URL? { folder?.appendingPathComponent("now.json") }

    static func read() -> Now {
        guard let file, let data = try? Data(contentsOf: file) else { return Now() }
        return (try? JSONDecoder().decode(Now.self, from: data)) ?? Now()
    }
    func write() {
        guard let file = Now.file, let data = try? JSONEncoder().encode(self) else { return }
        try? data.write(to: file, options: .atomic)
    }
}

/// Кнопки виджета выполняет само приложение, даже когда оно закрыто: iPhone запускает его в фоне.
enum Remote { @MainActor static var run: ((String) async -> Void)? }

struct ToggleIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Играть или пауза"
    func perform() async throws -> some IntentResult { await Remote.run?("toggle"); return .result() }
}
struct NextIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Следующая песня"
    func perform() async throws -> some IntentResult { await Remote.run?("next"); return .result() }
}
struct PreviousIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Предыдущая песня"
    func perform() async throws -> some IntentResult { await Remote.run?("previous"); return .result() }
}
