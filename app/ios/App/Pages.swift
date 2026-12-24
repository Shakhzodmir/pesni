import UniformTypeIdentifiers
import WebKit

/// Отдаёт странице её файлы, записи и обложки. Записи — кусками, чтобы большое видео не занимало память.
final class Pages: NSObject, WKURLSchemeHandler {
    static let home = URL(string: "madina://app/index.html")!
    private let disk = DispatchQueue(label: "pages", attributes: .concurrent)
    private var active: Set<ObjectIdentifier> = []

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { active.remove(ObjectIdentifier(task)) }
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task), request = task.request, url = request.url!
        active.insert(id)
        /// После остановки обращаться к задаче нельзя: система закроет приложение.
        func tell(_ run: @escaping () -> Void) -> Bool {
            DispatchQueue.main.sync { if active.contains(id) { run(); return true }; return false }
        }
        disk.async { [self] in
            let path = url.path
            let file = path.hasPrefix("/media/") ? Store.media.appendingPathComponent(url.lastPathComponent)
                : path.hasPrefix("/covers/") ? Store.covers.appendingPathComponent(url.lastPathComponent)
                : Store.site.appendingPathComponent(path).standardizedFileURL
            guard let handle = try? FileHandle(forReadingFrom: file), let size = try? handle.seekToEnd(), size > 0 else {
                _ = tell { task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!); task.didFinish() }
                DispatchQueue.main.sync { _ = active.remove(id) }
                return
            }
            defer { try? handle.close() }
            var from: UInt64 = 0, to = size - 1, partial = false
            if let range = request.value(forHTTPHeaderField: "Range"), range.hasPrefix("bytes=") {
                let ends = range.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
                if let start = ends.first.flatMap({ UInt64($0) }), start < size {
                    from = start; partial = true
                    if ends.count > 1, let end = UInt64(ends[1]) { to = min(end, size - 1) }
                }
            }
            let type = path.hasPrefix("/covers/") ? "image/jpeg" : Self.kinds[file.pathExtension.lowercased()] ?? UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            var headers = ["Content-Type": type, "Content-Length": String(to - from + 1), "Accept-Ranges": "bytes"]
            if partial { headers["Content-Range"] = "bytes \(from)-\(to)/\(size)" }
            let answer = HTTPURLResponse(url: url, statusCode: partial ? 206 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!
            guard tell({ task.didReceive(answer) }) else { return }
            try? handle.seek(toOffset: from)
            var left = to - from + 1
            while left > 0 {
                guard let part = autoreleasepool(invoking: { try? handle.read(upToCount: Int(min(left, 1 << 19))) }), !part.isEmpty else { break }
                left -= UInt64(part.count)
                guard tell({ task.didReceive(part) }) else { return }
            }
            _ = tell { task.didFinish() }
            DispatchQueue.main.sync { _ = active.remove(id) }
        }
    }
    private static let kinds = ["html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "webp": "image/webp",
                                "woff": "font/woff", "m4a": "audio/mp4", "mov": "video/quicktime", "m4v": "video/mp4"]
}
