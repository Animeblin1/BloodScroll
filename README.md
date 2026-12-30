<div align="center">

# BloodScroll

**Telegram News — как отдельное приложение**

Каналы, «Для вас», «Добавленные». Без чатов, без лишнего.

Android · Windows · ядро на [Blood](https://github.com/anomalyco/blood)

</div>

---

<table>
<tr>
<td align="center"><b>Windows — лента</b></td>
<td align="center"><b>Windows — фото</b></td>
</tr>
<tr>
<td><img src="docs/screenshots/windows-feed.png" width="480"></td>
<td><img src="docs/screenshots/windows-photo.png" width="480"></td>
</tr>
<tr>
<td align="center"><b>Android — лента</b></td>
<td align="center"><b>Android — видео</b></td>
</tr>
<tr>
<td><img src="docs/screenshots/android-feed.png" width="240"></td>
<td><img src="docs/screenshots/android-video.png" width="240"></td>
</tr>
</table>

## Что умеет

- **Ленты** — «Для вас» (рекомендации Telegram) и «Добавленные» (подписки)
- **Вход** — телефон, QR-код, 2FA, код на email
- **Темы** — импорт `.attheme`, `.tdesktop-theme`, `.tdesktop-palette`, ссылки `t.me/addtheme/…`, цвета тем чатов
- **Просмотрщик** — фото, GIF, видео, альбомы, масштаб до 800%, поворот, скорость 0.5–2×
- **Действия** — реакции, комментарии, пересылка с сообщением, «Избранное», копирование ссылки
- **Поиск** — по рекомендациям и загруженным постам
- **Интерфейс** — без системных рамок, edge-to-edge на Android, нативное окно на Windows

## Скачать

| Платформа | Файл | Требования |
|---|---|---|
| Windows x64 | [BloodScroll-windows-x64.zip](../../releases/latest) | WebView2 Runtime |
| Android ARM64 | [BloodScroll-android-arm64-debug.apk](../../releases/latest) | Android 8.0+ |

При первом запуске нужны `API ID` и `API Hash` с [my.telegram.org/apps](https://my.telegram.org/apps).

## Как это устроено

```
core/          Логика на Blood → WebAssembly
web/           Интерфейс (HTML/CSS/JS, без фреймворков)
windows/       Оболочка WinForms + WebView2 + TDLib
android/       Оболочка WebView + TDLib ARM64
build-core.sh  Сборка Blood → web/core.js
```

- **Blood** компилирует логику ленты и просмотрщика в один WASM-модуль
- **TDLib** подключается напрямую через JSON-мост — без сторонних серверов
- Один интерфейс работает на обеих платформах

## Сборка

```bash
# Ядро Blood → WASM + тесты
bash build-core.sh

# Windows (нужен .NET 10 SDK)
cd windows && dotnet build -c Release

# Android (нужен Android SDK + NDK 28.2)
cd android && gradle assembleDebug
```

CI собирает всё автоматически в [Actions](../../actions).

## Технические детали

- TDLib 1.8.73 (пиннинг по коммиту)
- Blood 0.0.27 (wasm32, без импортов)
- WebView2 Runtime / Android WebView
- Все данные — локально, только прямое соединение с Telegram

## Лицензия

MIT

