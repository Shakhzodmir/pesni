import AVFoundation
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Выбор файлов и их перенос в папку приложения.
@MainActor final class Importer: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate {
    weak var host: UIViewController?
    var onProgress: ((String, Int) -> Void)?
    private var answer: CheckedContinuation<[[String: Any]], Never>?
    private var picked: [String: URL] = [:]
    private var gallery: [String: NSItemProvider] = [:]
    private var loading: [String: Progress] = [:]
    private var stopped: Set<String> = []

    func pick(gallery fromGallery: Bool) async -> [[String: Any]] {
        answer?.resume(returning: []); answer = nil
        let screen: UIViewController
        if fromGallery {
            var options = PHPickerConfiguration()
            options.filter = .videos; options.selectionLimit = 0; options.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: options); picker.delegate = self; screen = picker
        } else {
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.audio, .movie], asCopy: true)
            picker.allowsMultipleSelection = true; picker.delegate = self; screen = picker
        }
        return await withCheckedContinuation { answer = $0; host?.present(screen, animated: true) }
    }
    private func reply(_ files: [[String: Any]]) { answer?.resume(returning: files); answer = nil }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { reply([]) }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        reply(urls.map { url in
            let token = "file:" + UUID().uuidString; picked[token] = url
            let v = try? url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
            return ["token": token, "name": url.lastPathComponent, "size": v?.fileSize ?? 0, "type": v?.contentType?.preferredMIMEType ?? ""]
        })
    }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        reply(results.map { result in
            let token = "gallery:" + UUID().uuidString; gallery[token] = result.itemProvider
            return ["token": token, "name": result.itemProvider.suggestedName ?? "Видео", "size": 0, "type": "video/mp4"]
        })
    }

    func cancel(_ token: String) { stopped.insert(token); loading[token]?.cancel() }

    func take(_ token: String) async throws -> [String: Any] {
        stopped.remove(token)
        let own = token.hasPrefix("here:")
        let file: URL
        if own { file = try Store.inside(Store.media, String(token.dropFirst(5))) }
        else if let url = picked.removeValue(forKey: token) {
            file = Store.free(url.lastPathComponent)
            do { try FileManager.default.moveItem(at: url, to: file) } catch { throw Failure("Не удалось сохранить файл. Проверь, есть ли место на iPhone.") }
        } else if let provider = gallery.removeValue(forKey: token) { file = try await fetch(provider, token) }
        else { throw Failure("Выбери файл ещё раз") }
        do {
            if stopped.contains(token) { throw Failure("Загрузка отменена") }
            onProgress?(token, 100)
            var about = try await Self.about(file)
            about["file"] = file.lastPathComponent
            about["size"] = (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            return about
        } catch {
            if !own { try? FileManager.default.removeItem(at: file) }
            throw error
        }
    }

    private func fetch(_ provider: NSItemProvider, _ token: String) async throws -> URL {
        let name = provider.suggestedName ?? "Видео"
        defer { loading[token] = nil }
        var ticking: Timer?
        defer { ticking?.invalidate() }
        return try await withCheckedThrowingContinuation { (done: CheckedContinuation<URL, Error>) in
            let progress = provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                // Временный файл исчезнет, как только закончится этот блок
                guard let url else { done.resume(throwing: Failure("Не удалось взять видео из галереи")); return }
                let file = Store.free((name as NSString).pathExtension.isEmpty ? name + "." + url.pathExtension : name)
                do { try FileManager.default.copyItem(at: url, to: file); done.resume(returning: file) }
                catch { done.resume(throwing: Failure("Не удалось сохранить видео. Проверь, есть ли место на iPhone.")) }
            }
            loading[token] = progress
            ticking = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.onProgress?(token, Int(progress.fractionCompleted * 100)) }
            }
        }
    }

    private nonisolated static func about(_ file: URL) async throws -> [String: Any] {
        let asset = AVURLAsset(url: file)
        guard (try? await asset.load(.isPlayable)) == true else { throw Failure("iPhone не может открыть этот файл") }
        let length = (try? await asset.load(.duration))?.seconds ?? 0
        let video = !((try? await asset.loadTracks(withMediaType: .video)) ?? []).isEmpty
        var thumb = ""
        if video {
            let camera = AVAssetImageGenerator(asset: asset)
            camera.appliesPreferredTrackTransform = true; camera.maximumSize = CGSize(width: 720, height: 720)
            if let shot = try? await camera.image(at: CMTime(seconds: min((length.isFinite ? length : 0) / 4, 3), preferredTimescale: 600)).image {
                thumb = UIImage(cgImage: shot).jpegData(compressionQuality: 0.85)?.base64EncodedString() ?? ""
            }
        }
        return ["duration": length.isFinite ? length : 0, "video": video, "thumb": thumb]
    }
}
