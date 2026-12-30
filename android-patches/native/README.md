# Нативная библиотека `libluna_tgcalls.so` (Android APK)

Эта папка содержит C++20 JNI-мост к официальному движку звонков Telegram (`tgcalls` + `libwebrtc`), который подключается к `LunaTgCallsEngine.java` через `JNI_OnLoad` + `RegisterNatives`.

## Что уже готово
- `luna_tgcalls_jni.cpp` — реализация всех 8 native-методов `LunaTgCallsEngine` и всех 5 обратных вызовов (`onSignalingData`, `onStateChanged`, `onSignalBars`, `onRemoteMediaState`, `onError`), парсер подключений `PhoneConnection` / `PhoneConnectionWebrtc`, безопасная работа с потоками (`JavaVM::AttachCurrentThread`) и защита от устаревших событий по поколению звонка.
- `CMakeLists.txt` — сборка `libluna_tgcalls.so` под Android NDK (`c++_static`, `WEBRTC_ANDROID`, `WEBRTC_POSIX`, `--whole-archive` линковка `tgcalls` и `libwebrtc.a`, автоопределение `InstanceImpl` / `InstanceV2Impl` / `InstanceV2ReferenceImpl`).

## Как включить в сборку APK (GitHub Actions)
По умолчанию сборка APK проходит успешно даже без `libwebrtc.a` (звонки безопасно сообщают, что нативная библиотека ещё не подключена). Чтобы включить реальные голосовые звонки с официальным Telegram, задайте **один из двух вариантов** в `Settings → Secrets and variables → Actions`:

### Вариант A — готовый бинарник `libluna_tgcalls.so` (быстрый, рекомендуемый)
- `TGCALLS_PREBUILT_SO_URL` — прямая ссылка на `.zip` / `.tar.gz`, содержащий `libluna_tgcalls.so` (например, `arm64-v8a/libluna_tgcalls.so`). Workflow распакует его в `android/app/src/main/jniLibs/`.

### Вариант B — сборка из исходников в CI
- `WEBRTC_ANDROID_PREBUILT_URL` — прямая ссылка на архив с prebuilt Android `libwebrtc` (`include/` и `libs/arm64-v8a/libwebrtc.a`, собранный с LLVM `libc++`).
- Необязательно: `TGCALLS_SOURCE_REPO` (по умолчанию `https://github.com/TelegramMessenger/tgcalls.git`) и `TGCALLS_SOURCE_REF` (по умолчанию `master`).
- Workflow склонирует `tgcalls`, скачает `libwebrtc`, скопирует `android-patches/native/*` в `android/app/src/main/cpp/` и подключит `externalNativeBuild { cmake { ... } }` в `android/app/build.gradle`.

## Честные ограничения текущего этапа
- `libwebrtc` нельзя собрать прямо внутри веб-песочницы AI Studio; проверка компиляции C++ / NDK выполняется в GitHub Actions или локально с Android NDK + prebuilt `libwebrtc.a`.
- Голосовые звонки и шифрование/верификация 4 эмодзи готовы по контракту; для видеозвонков и трансляции экрана через `tgcalls` потребуется дополнительно подключить Android `PlatformContext` / `SurfaceTextureHelper` / `SurfaceViewRenderer`.
- `arm64-v8a` обычно увеличивает размер APK примерно на 15–25 МБ (до 30–40 МБ вместе с `armeabi-v7a`).
