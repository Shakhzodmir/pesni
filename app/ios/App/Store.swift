import Foundation

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

/// Записи лежат в папке «Madina» приложения «Файлы», обложки и описания — рядом, но не на виду.
enum Store {
    static let media = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    static let covers = own("covers"), data = own("data")
    static let site = Bundle.main.bundleURL.appendingPathComponent("www")

    private static func own(_ name: String) -> URL {
        let url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(name)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
    /// Имя приходит со страницы, поэтому наружу из папки оно вести не должно.
    static func inside(_ folder: URL, _ name: String) throws -> URL {
        guard !name.isEmpty, !name.contains("/"), !name.hasPrefix(".") else { throw Failure("Неверное имя файла") }
        return folder.appendingPathComponent(name)
    }
    static func read(_ name: String) throws -> String {
        let file = try inside(data, name + ".json")
        return FileManager.default.fileExists(atPath: file.path) ? try String(contentsOf: file, encoding: .utf8) : ""
    }
    static func write(_ name: String, _ text: String) throws {
        try Data(text.utf8).write(to: inside(data, name + ".json"), options: .atomic)
    }
    /// Адрес со страницы → файл.
    static func url(_ path: String) -> URL {
        let name = String(path.split(separator: "/").last ?? "").removingPercentEncoding ?? ""
        if path.hasPrefix("/media/") { return media.appendingPathComponent(name) }
        if path.hasPrefix("/covers/") { return covers.appendingPathComponent(name) }
        return site.appendingPathComponent(path.hasPrefix("./") ? String(path.dropFirst(2)) : path)
    }

    /// Файлы, которые положили в папку через «Файлы» или с компьютера: их ещё нет в плейлисте.
    static func strays() -> [[String: Any]] {
        struct Row: Decodable { let file: String }
        let rows = (try? JSONDecoder().decode([Row].self, from: Data((try? read("songs"))?.utf8 ?? "".utf8))) ?? []
        let known = Set((rows.map(\.file) + ignored).map(\.precomposedStringWithCanonicalMapping))
        let keys: Set<URLResourceKey> = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey, .contentTypeKey]
        let files = (try? FileManager.default.contentsOfDirectory(at: media, includingPropertiesForKeys: Array(keys), options: .skipsHiddenFiles)) ?? []
        return files.compactMap { url in
            guard let v = try? url.resourceValues(forKeys: keys), v.isRegularFile == true, let type = v.contentType,
                  type.conforms(to: .audiovisualContent), !known.contains(url.lastPathComponent.precomposedStringWithCanonicalMapping),
                  // Файл, который ещё копируется, подождёт следующего раза
                  Date().timeIntervalSince(v.contentModificationDate ?? .distantPast) > 1 else { return nil }
            return ["token": "here:" + url.lastPathComponent, "name": url.lastPathComponent, "size": v.fileSize ?? 0, "type": type.preferredMIMEType ?? ""]
        }.sorted { ($0["name"] as! String) < ($1["name"] as! String) }
    }
    private static var ignored: [String] { UserDefaults.standard.stringArray(forKey: "ignored") ?? [] }
    static func ignore(_ name: String) { UserDefaults.standard.set(ignored + [name], forKey: "ignored") }

    /// Свободное имя в папке записей: «Песня.mp3», «Песня 2.mp3»…
    static func free(_ name: String) -> URL {
        let clean = name.replacingOccurrences(of: "/", with: "-").trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        let base = (clean.isEmpty ? "Запись" : clean) as NSString
        let stem = String(base.deletingPathExtension.prefix(80)), end = base.pathExtension
        var n = 1
        while true {
            let url = media.appendingPathComponent(stem + (n > 1 ? " \(n)" : "") + (end.isEmpty ? "" : "." + end))
            if !FileManager.default.fileExists(atPath: url.path) { return url }
            n += 1
        }
    }
}
