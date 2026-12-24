# Madina ❤️

Плеер для любимых песен и видео: https://shakhzodmir.github.io/pesni/

Сервера нет. Песни, обложки и папки хранятся в браузере устройства (IndexedDB), в интернет не отправляются.
Между устройствами они не переносятся.

## Изменить и опубликовать

Нужен Node.js 22.13 или новее.

```sh
npm install
npm run dev     # посмотреть у себя
npm run build   # проверить типы и собрать в dist
```

Ссылки для виджетов: `#play`, `#list`, `#likes`, `#folders`, `#add`, `#timer`, `#themes` после адреса открывают нужное место.

После `git push` в ветку `main` сайт обновляется сам (`.github/workflows/deploy.yml`).
Установленный плеер показывает новую версию со второго открытия.

## Приложения

Внутри та же страница, но файлы хранит и музыку играет сам телефон, поэтому работают фон, экран блокировки и виджет.
Готовые файлы лежат в [Releases](https://github.com/Shakhzodmir/pesni/releases).

| Папка | Что в ней |
| --- | --- |
| `src/native.ts`, `src/*.app.ts` | связь страницы с телефоном; на сайте не работает |
| `app/android` | Android 8 и новее: проигрыватель (`Engine.kt`), виджет (`Widget.kt`), экран (`MainActivity.kt`) |
| `app/ios` | iPhone с iOS 17 и новее: проигрыватель (`App/Engine.swift`), виджет (`Widget/Widget.swift`), экран (`App/Screen.swift`) |
| `app/test` | проверка на эмуляторе Android |

Собирает и проверяет их GitHub после `git push` в ветку `apps`. У себя: `npm run app`, затем Android Studio (`app/android`)
или на Mac `xcodegen` в `app/ios` и Xcode. APK подписан ключом из секретов репозитория: без него новая версия не встанет поверх старой.

## Где что лежит

| Файл | Что делает |
| --- | --- |
| `src/Player.tsx` | состояние плеера, очередь, экраны |
| `src/storage.ts` | хранение на устройстве, перенос песен из первой версии |
| `src/importer.ts`, `src/tags.js` | добавление файлов, название и обложка из тегов |
| `src/measure.ts`, `src/Wave.tsx` | шкала громкости |
| `src/Brand.tsx` | надпись в шапке, которую каждый меняет под себя |
| `src/sw.js`, `vite.config.ts` | работа без интернета |
| `src/palette.ts`, `src/*.css` | темы и оформление |

Авторы фотографий: `public/photos/credits.txt`. Лицензии шрифтов: `public/fonts`.
