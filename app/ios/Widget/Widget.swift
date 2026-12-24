import AppIntents
import SwiftUI
import WidgetKit

@main struct MadinaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "player", provider: Provider()) { Face(entry: $0) }
            .configurationDisplayName("Madina")
            .description("Песня, пауза и переключение прямо с экрана «Домой»")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular])
            .contentMarginsDisabled()
    }
}

struct Entry: TimelineEntry { let date = Date(); let now: Now; let cover: UIImage? }

struct Provider: TimelineProvider {
    private func entry() -> Entry { Entry(now: .read(), cover: Now.cover.flatMap { try? Data(contentsOf: $0) }.flatMap(UIImage.init)) }
    func placeholder(in context: Context) -> Entry { Entry(now: Now(), cover: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(Timeline(entries: [entry()], policy: .never)) }
}

private extension Color {
    init(hex: String) {
        let n = Int(hex.dropFirst(), radix: 16) ?? 0
        self.init(red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }
}
private func bright(_ hex: String) -> Bool {
    let n = Int(hex.dropFirst(), radix: 16) ?? 0
    return 0.299 * Double(n >> 16 & 255) + 0.587 * Double(n >> 8 & 255) + 0.114 * Double(n & 255) > 150
}

struct Face: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family
    private var now: Now { entry.now }
    private var ink: Color { now.dark ? .white : Color(hex: "#2b1a22") }

    var body: some View {
        switch family {
        case .accessoryRectangular: lock.containerBackground(.clear, for: .widget)
        case .systemSmall: small.containerBackground(for: .widget) { smallBack }
        case .systemLarge: large.padding(18).containerBackground(Color(hex: now.back), for: .widget)
        default: medium.padding(14).containerBackground(Color(hex: now.back), for: .widget)
        }
    }

    @ViewBuilder private var picture: some View {
        if let image = entry.cover {
            if #available(iOS 18.0, *) { Image(uiImage: image).resizable().widgetAccentedRenderingMode(.fullColor) } else { Image(uiImage: image).resizable() }
        } else {
            ZStack { Color(hex: now.accent); Image(systemName: "heart.fill").font(.system(size: 34)).foregroundStyle(.white) }
        }
    }
    private var cover: some View {
        Color.clear.aspectRatio(1, contentMode: .fit).overlay { picture.scaledToFill() }
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous)).accessibilityHidden(true)
    }
    private func words(title: CGFloat, artist: CGFloat, center: Bool = false) -> some View {
        VStack(alignment: center ? .center : .leading, spacing: 2) {
            Text(now.name + " ❤️").font(.system(size: 12, weight: .medium)).foregroundStyle(ink.opacity(0.7))
            Text(now.title).font(.system(size: title, weight: .bold)).foregroundStyle(ink)
            Text(now.artist).font(.system(size: artist)).foregroundStyle(ink.opacity(0.7))
        }.lineLimit(1)
    }
    private func play(_ size: CGFloat) -> some View {
        Button(intent: ToggleIntent()) {
            Image(systemName: now.playing ? "pause.fill" : "play.fill").font(.system(size: size * 0.4, weight: .bold))
                .foregroundStyle(bright(now.accent) ? Color(hex: "#1b1218") : .white)
                .frame(width: size, height: size).background(Color(hex: now.accent), in: Circle())
        }.buttonStyle(.plain).accessibilityLabel(now.playing ? "Пауза" : "Играть")
    }
    private func step<I: AppIntent>(_ intent: I, _ icon: String, _ label: String) -> some View {
        Button(intent: intent) { Image(systemName: icon).font(.system(size: 20)).foregroundStyle(ink).frame(width: 44, height: 44).contentShape(Rectangle()) }
            .buttonStyle(.plain).accessibilityLabel(label)
    }
    private func controls(_ size: CGFloat, _ gap: CGFloat) -> some View {
        HStack(spacing: gap) {
            step(PreviousIntent(), "backward.end.fill", "Предыдущая")
            play(size)
            step(NextIntent(), "forward.end.fill", "Следующая")
        }
    }

    private var smallBack: some View {
        ZStack {
            Color(hex: now.back)
            picture.scaledToFill()
            LinearGradient(colors: [.black.opacity(0), .black.opacity(0.3), .black.opacity(0.8)], startPoint: .top, endPoint: .bottom)
        }
    }
    private var small: some View {
        HStack(alignment: .bottom, spacing: 6) {
            VStack(alignment: .leading, spacing: 1) {
                Text(now.title).font(.system(size: 15, weight: .bold)).lineLimit(2)
                Text(now.artist).font(.system(size: 12)).opacity(0.75).lineLimit(1)
            }.foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading)
            play(44)
        }.padding(14).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }
    private var medium: some View {
        HStack(spacing: 14) {
            cover
            VStack(alignment: .leading, spacing: 6) {
                words(title: 17, artist: 14)
                controls(46, 6).padding(.leading, -11)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    private var large: some View {
        VStack(spacing: 12) {
            cover.frame(maxHeight: .infinity)
            words(title: 19, artist: 15, center: true)
            controls(54, 18)
        }.frame(maxWidth: .infinity)
    }
    private var lock: some View {
        HStack {
            VStack(alignment: .leading) {
                Text(now.title).font(.headline).widgetAccentable()
                Text(now.artist).font(.caption).opacity(0.8)
            }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Button(intent: ToggleIntent()) { Image(systemName: now.playing ? "pause.fill" : "play.fill").font(.title2).frame(width: 36, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel(now.playing ? "Пауза" : "Играть")
        }
    }
}
