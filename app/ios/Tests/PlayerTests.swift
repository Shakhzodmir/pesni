import XCTest

/// Проверка на симуляторе: плеер, файлы из папки приложения, галерея и виджет на экране «Домой».
final class PlayerTests: XCTestCase {
    let app = XCUIApplication()
    let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    struct Now: Decodable { let title: String; let playing: Bool; let name: String }
    struct Saved: Decodable { struct Song: Decodable { let title: String }; let current: Song?; let at: Double }
    struct Row: Decodable { let title: String, artist: String, file: String, cover: String, kind: String, peaks: String; let duration: Double }

    /// Папки симулятора лежат рядом с папкой самой проверки.
    private func find(_ place: String, _ tail: String) -> Data? {
        let containers = URL(fileURLWithPath: NSHomeDirectory()).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let folder = containers.appendingPathComponent(place)
        for id in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] {
            if let data = try? Data(contentsOf: folder.appendingPathComponent(id).appendingPathComponent(tail)) { return data }
        }
        return nil
    }
    private var now: Now? { find("Shared/AppGroup", "now.json").flatMap { try? JSONDecoder().decode(Now.self, from: $0) } }
    private var saved: Saved? { find("Data/Application", "Library/Application Support/data/player.json").flatMap { try? JSONDecoder().decode(Saved.self, from: $0) } }
    private var rows: [Row] { find("Data/Application", "Library/Application Support/data/songs.json").flatMap { try? JSONDecoder().decode([Row].self, from: $0) } ?? [] }

    private func until(_ seconds: Double = 15, _ test: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat { if test() { return true }; RunLoop.current.run(until: Date().addingTimeInterval(0.3)) } while Date() < end
        return test()
    }
    private func check(_ name: String, _ value: Bool, _ note: @autoclosure () -> String = "") {
        print(Date().formatted(.dateTime.minute().second()), value ? "ПРОВЕРКА ok  \(name)" : "ПРОВЕРКА BAD \(name) \(note())")
        if !value { XCTFail(name) }
    }
    private func shot(_ name: String) {
        // Симулятор видит диск компьютера, поэтому снимки сразу ложатся туда
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/madina-shots/\(name).png"))
    }
    private func button(_ name: String) -> XCUIElement { app.webViews.buttons[name].firstMatch }
    private func onHome(_ name: String) -> XCUIElement { home.buttons[name].firstMatch }

    override func setUp() { continueAfterFailure = true }

    func test1Player() {
        app.launch()
        check("плеер открылся", button("Играть").waitForExistence(timeout: 30))
        // Записи, которые положили в папку приложения, добавляются сами
        check("файлы из папки добавлены", until(40) { rows.count == 3 }, "\(rows)")
        shot("home")
        check("теги прочитаны", rows.contains { $0.title == "Песня с обложкой" && $0.artist == "Проверка" && !$0.cover.isEmpty }, "\(rows)")
        check("видео узнано", rows.contains { $0.kind == "video" && abs($0.duration - 90) < 0.5 && !$0.cover.isEmpty }, "\(rows)")
        check("шкала построена", until(20) { rows.filter { $0.kind == "audio" }.allSatisfy { !$0.peaks.isEmpty } })
        button("Играть").tap()
        check("музыка играет", until { now?.playing == true }, "\(String(describing: now))")
        check("кнопка стала паузой", button("Пауза").waitForExistence(timeout: 5))
        check("время идёт", until(12) { (saved?.at ?? 0) > 3 }, "\(String(describing: saved))")
        check("следующая сама", until(20) { now?.title != "Песня с обложкой" && now?.playing == true }, "\(String(describing: now))")
        for _ in 0..<4 where now?.title != "Песня с обложкой" { button("Предыдущий трек").tap(); sleep(1) }
        XCUIDevice.shared.press(.home)
        check("свёрнут на первой песне", now?.title == "Песня с обложкой" && now?.playing == true, "\(String(describing: now))")
        check("следующая сама в фоне", until(25) { now?.title == "Вторая песня" && now?.playing == true }, "\(String(describing: now))")
        app.activate()
        check("экран догнал музыку", until { app.webViews.staticTexts[now?.title ?? ""].exists })
        for _ in 0..<4 where now?.title != "c-video" { button("Следующий трек").tap(); sleep(1) }
        sleep(4); shot("video"); sleep(2); shot("video-later")
        check("музыка не прервалась от картинки", now?.playing == true && (saved?.at ?? 0) > 3, "\(String(describing: saved))")
    }

    func test2Gallery() {
        app.launch()
        XCTAssert(button("Добавить аудио или видео").waitForExistence(timeout: 30))
        button("Добавить аудио или видео").tap()
        sleep(1); shot("import")
        button("Выбрать файлы").tap()
        sleep(4)
        // Панель внизу: «Обзор» → «На iPhone» → файл
        func tapAny(_ names: [String], _ seconds: Double = 8) -> Bool {
            let match = NSPredicate(format: "label IN %@ OR identifier IN %@", names, names)
            var found: XCUIElement?
            _ = until(seconds) {
                for query in [app.tabBars.buttons, app.buttons, app.cells, app.staticTexts] {
                    if let e = query.matching(match).allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { found = e; return true }
                }
                return false
            }
            found?.tap(); return found != nil
        }
        _ = tapAny(["Browse", "Обзор"]); sleep(2); shot("files")
        if !app.cells.containing(NSPredicate(format: "label CONTAINS 'd-extra'")).firstMatch.exists { _ = tapAny(["On My iPhone", "На iPhone", "DOC.sidebar.item.On My iPhone"]); sleep(2) }
        let extra = app.cells.matching(NSPredicate(format: "label CONTAINS 'd-extra' OR identifier CONTAINS 'd-extra'")).firstMatch
        check("файл виден в «Файлах»", extra.waitForExistence(timeout: 8), app.debugDescription)
        if extra.exists { extra.tap() }
        sleep(1); shot("files-picked")
        _ = tapAny(["Open", "Открыть"], 4)
        check("песня из «Файлов» добавлена", until(25) { rows.contains { $0.title == "Из Файлов" } }, "\(rows.map(\.title))")
        shot("files-done")
        // На случай, если окно осталось открытым
        let close = app.navigationBars.buttons.matching(NSPredicate(format: "label IN {'Cancel', 'Отменить'}")).firstMatch
        if close.exists { close.tap(); sleep(1) }
        if !button("Видео из галереи").exists { button("Добавить аудио или видео").tap() }
        sleep(1)
        button("Видео из галереи").tap()
        let photo = app.images.matching(NSPredicate(format: "label CONTAINS[c] 'Video' OR label CONTAINS[c] 'Видео'")).firstMatch
        let seen = photo.waitForExistence(timeout: 20)
        sleep(1); shot("gallery")
        if seen { photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.17, dy: 0.35)).tap() }
        for name in ["Add", "Добавить", "Done", "Готово"] where app.navigationBars.buttons[name].exists { app.navigationBars.buttons[name].tap(); break }
        let count = rows.count
        check("видео из галереи обработано", until(30) { rows.count > count || app.webViews.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Уже в плейлисте'")).firstMatch.exists }, app.debugDescription)
        shot("gallery-done")
    }

    func test3Widget() {
        app.launch()
        XCTAssert(button("Играть").waitForExistence(timeout: 30) || button("Пауза").exists)
        sleep(2)
        XCUIDevice.shared.press(.home); sleep(1)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5)
        let edit = home.buttons.matching(NSPredicate(format: "label IN {'Edit', 'Править', 'Изменить'}")).firstMatch
        if edit.waitForExistence(timeout: 5) { edit.tap() }
        let new = home.buttons.matching(NSPredicate(format: "label IN {'Add Widget', 'Добавить виджет'}")).firstMatch
        check("меню виджетов", new.waitForExistence(timeout: 5), home.debugDescription); if new.exists { new.tap() }
        let search = home.searchFields.firstMatch
        if search.waitForExistence(timeout: 10) { search.tap(); search.typeText("Madina") }
        sleep(2); shot("widget-search")
        let row = home.collectionViews.cells.containing(NSPredicate(format: "label CONTAINS 'Madina'")).firstMatch
        let text = home.staticTexts["Madina"].firstMatch
        if row.exists { row.tap() } else if text.exists { text.tap() }
        sleep(2); shot("widget-small")
        home.swipeLeft(); sleep(1)
        let put = home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget' OR label CONTAINS 'Добавить виджет'")).firstMatch
        check("виджет есть в списке", put.waitForExistence(timeout: 5), home.debugDescription); if put.exists { put.tap() }
        sleep(1)
        let done = home.buttons.matching(NSPredicate(format: "label IN {'Done', 'Готово'}")).firstMatch
        if done.waitForExistence(timeout: 4) { done.tap() } else { XCUIDevice.shared.press(.home) }
        sleep(2); shot("widget-home")

        // Плеер закрыт совсем: виджет должен запустить музыку сам
        app.terminate(); sleep(2)
        let toggle = onHome("Играть").waitForExistence(timeout: 8) ? onHome("Играть") : onHome("Пауза")
        check("виджет на экране «Домой»", toggle.exists, home.debugDescription)
        guard toggle.exists else { return }
        toggle.tap()
        check("играет при закрытом плеере", until(20) { now?.playing == true }, "\(String(describing: now))")
        check("плеер не открылся", app.state != .runningForeground)
        check("на виджете пауза", onHome("Пауза").waitForExistence(timeout: 10))
        let title = now?.title
        onHome("Следующая").tap()
        check("следующая с виджета", until { now?.title != title && now?.playing == true }, "\(String(describing: now))")
        sleep(2); shot("widget-playing")
        check("название на виджете", home.staticTexts[now?.title ?? "-"].exists)
        onHome("Пауза").tap()
        check("пауза с виджета", until { now?.playing == false })
        sleep(1); shot("widget-paused")
    }
}
