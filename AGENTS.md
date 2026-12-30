# AGENTS.md — Обязательные правила для любой нейросети в репозитории Luna-Gram

Этот файл **обязателен к прочтению перед любыми правками**. Любое нарушение правил ниже ломает сборку Android APK в GitHub Actions (`.github/workflows/build-apk.yml`).

## 1. Главная причина падений APK-сборки (СТРОГО!)
В `.github/workflows/build-apk.yml` (шаг `TypeScript check`) выполняется строгая проверка:
```bash
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
```
**Обычный `tsc --noEmit` без этих флагов НЕ ловит ошибки TS6133 (неиспользуемые импорты и переменные)!**

В `tsconfig.json` теперь жёстко включены `"noUnusedLocals": true` и `"noUnusedParameters": true`.

### Обязательная проверка перед завершением ЛЮБОЙ задачи:
1. Никогда не оставлять неиспользуемые импорты (иконки `lucide-react`, типы, функции), переменные или параметры (неиспользуемые параметры именовать с `_`, например `_event`).
2. Обязательно прогонять:
   - `./node_modules/.bin/tsc --noEmit --noUnusedLocals --noUnusedParameters` (или `npm run lint` — оба теперь проверяют unused locals/params)
   - `npm run build`
3. **Запрещено** писать пользователю «всё собралось без ошибок», если не прошла строгая проверка с `--noUnusedLocals --noUnusedParameters`.

## 2. Критические требования GitHub Actions (`build-apk.yml`)
- Не добавлять `server.url` в `capacitor.config.json` — APK обязан работать автономно из бандла `dist/`.
- Не удалять и не ломать файлы в `android-patches/` (`MainActivity.java`, `ScreenCaptureService.java`, `LunaTgCallsEngine.java`, `LunaCallForegroundService.java`, `LunaTgCallsPlugin.java`, `LunaMediaService.java`, `native/*`).
- Переменные `VITE_TG_API_ID` и `VITE_TG_API_HASH` обязательны для сборки APK (берутся из GitHub Secrets). Не хардкодить секреты в коде.
- Не добавлять новые npm-пакеты без крайней необходимости и убедиться, что `npm install --legacy-peer-deps` проходит чисто.

## 3. Архитектурные инварианты (не ломать!)
1. **Только реальные Telegram MTProto API (`teleproto`)**: никаких моков, фейковых чисел или заглушек. Если Telegram не вернул данные (например, статистика недоступна или нет доступа) — показывать честное сообщение об ошибке/пустом состоянии на русском.
2. **Статистика каналов и супергрупп (`src/components/ChannelStatsView.tsx`, `src/services/groupAdminService.ts`)**:
   - Все вызовы `stats.GetBroadcastStats`, `stats.GetMegagroupStats`, `stats.LoadAsyncGraph`, `payments.GetStarsRevenueStats` должны идти через `invokeOnStatsDc`, который автоматически обрабатывает `STATS_MIGRATE_<dc>` через `client.invokeWithSender(..., await client.getSender(dcId))`.
   - Графики со статусом `StatsGraphAsync` дозагружаются через `fetchAsyncStatsGraph`.
3. **Навигация «Назад» (Android Back / Escape)**:
   - В `App.tsx`, `ProfileModal.tsx`, `GroupAdminModal.tsx`, `StarsScreen.tsx` используется стек `pushBackHandler` (LIFO).
   - Дочерние модалки обязаны вызывать `e.stopPropagation()` на Escape/backdrop и возвращать `true` из своего обработчика, чтобы кнопка «Назад» не выкидывала сразу в список чатов.
4. **Личный канал в профиле (`personalChannel`)**:
   - Не сбрасывать `personalChannel` при перезагрузке профиля; сохранять через `setPersonalChannelOverride` и немедленную запись кэша.
5. **Дизайн Liquid Glass (тёмная тема Telegram iOS)**:
   - Кнопки и доки: полупрозрачный фон `bg-white/[0.10]`, `border border-white/[0.22]`, `backdrop-blur-2xl backdrop-saturate-[190%]`, внутренний блик `shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.36),...]`.
   - Карточки: `rounded-[22px] border border-white/[0.11] bg-white/[0.06] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]`.
   - Кнопка «Трансляция» в профиле канала показывается только если эфир активен (`hasActiveCall`) либо пользователь админ с правом `manageCall`.
6. **Язык интерфейса и ответов**: русский.

## 4. Чеклист перед сдачей работы
- [ ] Удалены все неиспользуемые импорты, переменные и параметры.
- [ ] `./node_modules/.bin/tsc --noEmit --noUnusedLocals --noUnusedParameters` завершился с кодом `0`.
- [ ] `npm run build` завершился успешно.
- [ ] Не затронуты несвязанные работающие экраны и `android-patches/`.
- [ ] Нет моковых данных, хардкода ключей или `server.url` в `capacitor.config.json`.
