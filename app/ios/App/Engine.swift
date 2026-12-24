import AVFoundation
import ImageIO
import MediaPlayer
import UniformTypeIdentifiers
import WidgetKit

struct Track: Codable, Equatable {
    var id: String, title: String, artist: String, src: String, cover: String, duration: Double
}

/// Проигрыватель. Живёт отдельно от экрана: им управляют и плеер, и виджет, и экран блокировки.
@MainActor final class Engine {
    static let shared = Engine()
    private struct Saved: Codable {
        var queue: [Track] = [], loop = 0, shuffle = false, current: Track?, at = 0.0
        var name = "Madina", dark = false, back = "#ffd9d0", accent = "#ec476b"
    }
    private var saved: Saved
    private let player = AVPlayer()
    private var loaded = ""
    private(set) var playing = false
    private var sleepAt = 0.0
    private var nap: Timer?, saver: Timer?
    private var history: [String] = [], ahead: [String] = []
    private var watch: NSKeyValueObservation?, ready: NSKeyValueObservation?
    private var resume = false
    private var shown: Now?, shownCover = ""
    var onState: (([String: Any]) -> Void)?
    var onFail: (() -> Void)?
    var look: (back: String, dark: Bool) { (saved.back, saved.dark) }

    private init() {
        saved = (try? JSONDecoder().decode(Saved.self, from: Data(((try? Store.read("player")) ?? "").utf8))) ?? Saved()
        player.actionAtItemEnd = .pause
        player.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible
        watch = player.observe(\.timeControlStatus) { [weak self] _, _ in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.statusChanged() } }
        }
        let center = NotificationCenter.default
        center.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            let item = note.object as? AVPlayerItem
            MainActor.assumeIsolated { if item === self?.player.currentItem { self?.ended() } }
        }
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, options = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            MainActor.assumeIsolated { self?.interrupted(began: type == AVAudioSession.InterruptionType.began.rawValue,
                                                         mayResume: AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume)) }
        }
        commands()
        try? AVAudioSession.sharedInstance().setCategory(.playback)
    }

    /* ---------- команды ---------- */

    func setQueue(_ list: [Track], loop: Int, shuffle: Bool) {
        if saved.queue.map(\.id) != list.map(\.id) || saved.shuffle != shuffle { ahead = []; history = [] }
        saved.queue = list; saved.loop = loop; saved.shuffle = shuffle
        if let now = saved.current, let fresh = list.first(where: { $0.id == now.id }) { saved.current = fresh }
        changed()
    }

    func open(_ track: Track, play go: Bool, at: Double) {
        if let now = saved.current?.id, now != track.id { history.append(now); if history.count > 300 { history.removeFirst() } }
        saved.current = track; saved.at = at
        load()
        if go { play() } else { pause(); changed() }
    }

    private func load() {
        guard let track = saved.current else { return }
        let item = AVPlayerItem(url: Store.url(track.src))
        ready = item.observe(\.status) { [weak self] item, _ in
            let failed = item.status == .failed
            DispatchQueue.main.async { MainActor.assumeIsolated {
                guard let self, self.player.currentItem === item else { return }
                if failed { self.loaded = ""; self.pause(); self.onFail?() }
                self.changed()
            } }
        }
        loaded = track.id
        player.replaceCurrentItem(with: item)
        if saved.at > 0 { player.seek(to: CMTime(seconds: saved.at, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) }
    }

    func play() {
        guard let now = saved.current ?? saved.queue.first else { return }
        saved.current = now
        if loaded != now.id { load() }
        try? AVAudioSession.sharedInstance().setActive(true)
        playing = true; resume = false
        player.play(); changed()
    }
    func pause() { playing = false; resume = false; player.pause(); changed() }
    func toggle() { playing ? pause() : play() }

    func seek(_ to: Double) {
        saved.at = max(0, to)
        player.seek(to: CMTime(seconds: saved.at, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.changed() } }
        }
    }

    func step(_ dir: Int, auto: Bool = false) {
        let pool = saved.queue, now = saved.current?.id
        guard !pool.isEmpty else { return }
        var next: Track?
        if saved.shuffle, dir < 0 {
            while next == nil, let id = history.popLast() { next = pool.first { $0.id == id } }
            if next != nil, let now { ahead.insert(now, at: 0) }
        }
        if saved.shuffle, dir > 0, pool.count > 1 {
            if ahead.isEmpty { ahead = pool.map(\.id).filter { $0 != now }.shuffled() }
            let id = ahead.removeFirst()
            next = pool.first { $0.id == id }
        }
        if next == nil {
            let i = pool.firstIndex { $0.id == now }
            if auto, saved.loop == 0, i == pool.count - 1 { rewind(); return }
            next = pool[((i ?? (dir < 0 ? 0 : -1)) + dir + pool.count) % pool.count]
        }
        let past = history
        open(next!, play: true, at: 0)
        if dir < 0 { history = past }
    }

    private func rewind() { pause(); seek(0) }

    private func ended() {
        guard playing else { return }
        if sleepAt == -1 { sleep(0); rewind(); return }
        if saved.loop == 2 { seek(0); play(); return }
        step(1, auto: true)
    }

    /// 0 — выключить, -1 — до конца записи, иначе время остановки в миллисекундах.
    func sleep(_ until: Double) {
        sleepAt = until; nap?.invalidate(); nap = nil
        if until > 0 {
            nap = Timer.scheduledTimer(withTimeInterval: max(0, until / 1000 - Date().timeIntervalSince1970), repeats: false) { [weak self] _ in
                MainActor.assumeIsolated { self?.sleepAt = 0; self?.pause() }
            }
        }
        changed()
    }

    func setName(_ name: String) { saved.name = name; changed() }
    func setLook(back: String, dark: Bool, accent: String) { saved.back = back; saved.dark = dark; saved.accent = accent; changed() }

    /* ---------- система ---------- */

    private func statusChanged() {
        // Наушники выдернули или другое приложение забрало звук. Конец песни обрабатывает ended().
        if playing, player.timeControlStatus == .paused, let item = player.currentItem, item.status == .readyToPlay {
            let left = item.duration.seconds - player.currentTime().seconds
            if left.isNaN || left > 0.5 { let again = resume; playing = false; resume = again }
        }
        changed()
    }
    private func interrupted(began: Bool, mayResume: Bool) {
        if began { resume = playing || resume; playing = false; player.pause(); changed() }
        else if resume { resume = false; if mayResume { play() } }
    }

    private func commands() {
        let c = MPRemoteCommandCenter.shared()
        func add(_ command: MPRemoteCommand, _ run: @escaping @MainActor (MPRemoteCommandEvent) -> Void) {
            command.addTarget { event in MainActor.assumeIsolated { run(event) }; return .success }
        }
        add(c.playCommand) { _ in self.play() }
        add(c.pauseCommand) { _ in self.pause() }
        add(c.togglePlayPauseCommand) { _ in self.toggle() }
        add(c.nextTrackCommand) { _ in self.step(1) }
        add(c.previousTrackCommand) { _ in self.step(-1) }
        add(c.changePlaybackPositionCommand) { if let e = $0 as? MPChangePlaybackPositionCommandEvent { self.seek(e.positionTime) } }
    }

    /* ---------- состояние ---------- */

    private var position: Double {
        guard let id = saved.current?.id, id == loaded, player.currentItem?.status == .readyToPlay else { return saved.at }
        let t = player.currentTime().seconds
        return t.isFinite ? max(0, t) : saved.at
    }
    private var duration: Double {
        let d = player.currentItem?.duration.seconds ?? .nan
        return loaded == saved.current?.id && d.isFinite && d > 0 ? d : saved.current?.duration ?? 0
    }
    var state: [String: Any] {
        ["id": saved.current?.id ?? "", "playing": playing, "position": position, "duration": duration, "sleep": sleepAt]
    }

    private func changed() {
        onState?(state)
        save(); tellSystem(); tellWidget()
        saver?.invalidate(); saver = nil
        if playing { saver = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.save() } } }
    }
    private func save() {
        saved.at = position
        if let data = try? JSONEncoder().encode(saved) { try? Store.write("player", String(decoding: data, as: UTF8.self)) }
    }

    private func tellSystem() {
        guard let track = saved.current, playing || loaded == track.id else { return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title, MPMediaItemPropertyArtist: track.artist, MPMediaItemPropertyAlbumTitle: saved.name + " ❤️",
            MPMediaItemPropertyPlaybackDuration: duration, MPNowPlayingInfoPropertyElapsedPlaybackTime: position, MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0]
        if let art = picture(track.cover) {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: CGSize(width: art.width, height: art.height)) { @Sendable _ in UIImage(cgImage: art) }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = playing ? .playing : .paused
    }

    private var art: (String, CGImage)?
    private func picture(_ path: String) -> CGImage? {
        if let art, art.0 == path { return art.1 }
        guard let source = CGImageSourceCreateWithURL(Store.url(path) as CFURL, nil),
              let small = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 600] as CFDictionary) else { return nil }
        art = (path, small)
        return small
    }

    private func tellWidget() {
        guard let track = saved.current else { return }
        let now = Now(title: track.title, artist: track.artist, playing: playing, name: saved.name, dark: saved.dark, back: saved.back, accent: saved.accent)
        if now == shown, track.cover == shownCover { return }
        if track.cover != shownCover, let url = Now.cover, let art = picture(track.cover),
           let out = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) {
            CGImageDestinationAddImage(out, art, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
            CGImageDestinationFinalize(out)
        }
        shown = now; shownCover = track.cover
        now.write()
        WidgetCenter.shared.reloadAllTimelines()
    }
}
