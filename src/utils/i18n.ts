import {useCallback, useEffect, useState} from 'react';

export type AppLanguage = 'uk' | 'ru' | 'en';

export interface LanguageOption {
  id: AppLanguage;
  nativeName: string;
  codeBadge: string;
  localeNames: Record<AppLanguage, string>;
}

export const LANGUAGE_STORAGE_KEY = 'client_app_language';
export const DEFAULT_APP_LANGUAGE: AppLanguage = 'ru';

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    id: 'uk',
    nativeName: 'Українська',
    codeBadge: 'UA',
    localeNames: {
      uk: 'Українська мова інтерфейсу',
      ru: 'Украинский язык интерфейса',
      en: 'Ukrainian interface language',
    },
  },
  {
    id: 'ru',
    nativeName: 'Русский',
    codeBadge: 'RU',
    localeNames: {
      uk: 'Російська мова інтерфейсу',
      ru: 'Русский язык интерфейса',
      en: 'Russian interface language',
    },
  },
  {
    id: 'en',
    nativeName: 'English',
    codeBadge: 'EN',
    localeNames: {
      uk: 'Англійська мова інтерфейсу',
      ru: 'Английский язык интерфейса',
      en: 'English interface language',
    },
  },
];

const RU_DICT = {
  // Common / Nav
  'nav.chats': 'Чаты',
  'nav.contacts': 'Контакты',
  'nav.profile': 'Профиль',
  'nav.playlist': 'Плейлист',
  'nav.settings': 'Настройки',
  'nav.aria': 'Навигация',
  'common.back': 'Назад',
  'common.backToChats': 'Назад к чатам',
  'common.backToSettings': 'Назад в настройки',
  'common.backToClientSettings': 'Назад в настройки клиента',
  'common.reset': 'Сбросить',
  'common.refresh': 'Обновить',

  // Main Settings
  'settings.title': 'Настройки',
  'settings.section.general': 'Основные',
  'settings.section.app': 'Приложение',
  'settings.section.security': 'Сеансы и безопасность',
  'settings.devices.title': 'Устройства',
  'settings.devices.subtitle': 'Активные сеансы аккаунта',
  'settings.storage.title': 'Данные и память',
  'settings.storage.subtitle': 'Использование памяти и очистка кэша',
  'settings.storage.used': 'Занято приложением',
  'settings.language.section': 'Язык приложения',
  'settings.language.title': 'Язык',
  'settings.language.subtitle': 'Выберите язык интерфейса',
  'settings.language.header': 'Язык',
  'settings.language.hint': 'Язык применяется мгновенно ко всем разделам клиента и сохраняется на этом устройстве.',
  'settings.language.changed': 'Язык изменён: Русский',
  'settings.client.subtitle': 'Темы, шрифты, корзина Anti-Delete и папки',
  'settings.section.privacy': 'Приватность и невидимка',
  'settings.ghost.hideOnline.title': 'Режим невидимки (Не показывать «В сети»)',
  'settings.ghost.hideOnline.subtitle': 'Блокирует онлайн, «печатает...» и сбрасывает статус после отправки',
  'settings.ghost.hideRead.title': 'Не читать сообщения',
  'settings.ghost.hideRead.subtitle': 'Чтение только по кнопке «Прочитать»',
  'settings.ghost.hideTyping.title': 'Скрыть "печатает..."',
  'settings.ghost.hideTyping.subtitle': 'Не отправлять статус набора текста',
  'settings.ghost.clearAntiDelete': 'Очистить Anti-Delete кэш',
  'settings.section.accounts': 'Аккаунты',
  'settings.logout': 'Выйти из аккаунта',
  'settings.version.client': 'Клиент',
  'settings.notifications.title': 'Уведомления и звуки',
  'settings.privacyHub.title': 'Конфиденциальность',
  'settings.general.title': 'Основные настройки',
  'settings.folders.title': 'Папки с чатами',
  'settings.stickers.title': 'Стикеры и эмодзи',
  'settings.speakers.title': 'Динамики и камера',
  'settings.shortcuts.title': 'Горячие клавиши',
  'settings.premium.title': 'Telegram Premium',
  'settings.business.title': 'Telegram Business',
  'settings.stars.title': 'Мои звёзды',
  'settings.gift.title': 'Отправить подарок',
  'settings.accounts.manage': 'Управление аккаунтами',

  // Client Settings & Font Settings
  'client.hero.subtitle': 'Внешний вид, шрифты, время и удобство интерфейса',
  'client.section.theme': 'Тема оформления',
  'client.theme.blackGlass': 'Тёмное стекло',
  'client.theme.blackOptimized': 'Чёрная (быстрая)',
  'client.theme.chocolate': 'Шоколадная',
  'client.theme.whiteGlass': 'Светлое стекло',
  'client.theme.whiteOptimized': 'Светлая (быстрая)',
  'client.theme.blackOptToggle': 'Быстрый режим (без размытия)',
  'client.theme.blackOptOn': 'Отключает размытие — приложение работает плавнее и быстрее',
  'client.theme.blackOn': 'Включена тёмная тема с эффектом стекла',
  'client.theme.whiteOptOn': 'Без размытия — стабильная и плавная работа',
  'client.theme.whiteOn': 'Включена светлая тема с эффектом стекла',
  'client.theme.previewBlur': 'Стекло',
  'client.theme.previewLite': 'Быстро',
  'client.theme.switchToLight': 'Включить светлую тему',
  'client.theme.switchToDark': 'Включить тёмную тему',
  'client.section.font': 'Шрифт и размер текста',
  'client.font.rowTitle': 'Шрифт и размер сообщений',
  'client.font.active': 'Выбран',
  'client.font.title': 'Шрифт и размер сообщений',
  'client.font.previewHeader': 'Как это выглядит',
  'client.font.previewName': 'Алина',
  'client.font.previewOnline': 'в сети',
  'client.font.previewIn': 'Привет! Как тебе новый шрифт в Luna?',
  'client.font.previewOut': 'Выглядит супер чётко и удобно!',
  'client.font.sizeHeader': 'Размер текста в чатах',
  'client.font.sizeDecrease': 'Сделать текст меньше',
  'client.font.sizeIncrease': 'Сделать текст больше',
  'client.font.choose': 'Выберите шрифт',
  'client.font.preset.default.title': 'Обычный',
  'client.font.preset.default.subtitle': 'Стандартный шрифт телефона',
  'client.font.preset.default.sample': 'Привет! Как дела? Luna 20:30',
  'client.font.preset.pixel.title': 'Пиксельный (Minecraft)',
  'client.font.preset.pixel.subtitle': 'Игровой шрифт с поддержкой кириллицы',
  'client.font.preset.pixel.sample': 'Привет! Как дела? Level Up 100%',
  'client.font.preset.handwritten.title': 'Рукописный',
  'client.font.preset.handwritten.subtitle': 'Мягкий шрифт, как от руки',
  'client.font.preset.handwritten.sample': 'Привет! Как дела? Увидимся вечером',
  'client.section.trash': 'Метка удалённых сообщений',
  'client.trash.deletedBadge': 'Удалено',
  'client.trash.choose': 'Цвет значка на удалённых сообщениях',
  'client.trash.sampleMsg': 'Привет! Встретимся сегодня?',
  'client.trash.color.white': 'Белый',
  'client.trash.color.red': 'Красный',
  'client.trash.color.amber': 'Янтарный',
  'client.trash.color.emerald': 'Зелёный',
  'client.trash.color.sky': 'Голубой',
  'client.trash.color.violet': 'Фиолетовый',
  'client.trash.color.pink': 'Розовый',
  'client.section.folders': 'Папки и архив',
  'client.folders.hideArchive.title': 'Скрывать архив в папках',
  'client.folders.hideArchive.subtitle': 'Архив будет виден только на вкладке «Все»',
  'client.section.time': 'Время в сообщениях',
  'client.time.example': 'Пример',
  'client.time.seconds.title': 'Показывать секунды',
  'client.time.seconds.subtitle': 'Например, 20:30:02 вместо 20:30',
  'client.section.composer': 'Поле ввода сообщения',
  'client.composer.bottomOffset.title': 'Поднять поле ввода',
  'client.composer.bottomOffset.subtitle': 'Удобно, если снизу мешают кнопки навигации телефона',

  // ChatList & Profile
  'chats.search': 'Поиск',
  'chats.searchArchive': 'Поиск в архиве',
  'chats.clearSearch': 'Очистить поиск',
  'chats.folderAll': 'Все',
  'chats.archive': 'Архив',
  'chats.archivedChats': 'Архив',
  'chats.loading': 'Загрузка чатов…',
  'chats.nothingFound': 'Ничего не найдено',
  'chats.archiveEmpty': 'Архив пуст',
  'chats.folderEmpty': 'В этой папке пока нет диалогов',
  'profile.title': 'Профиль',
  'profile.edit': 'Редактировать профиль',
} as const;

export type TranslationKey = keyof typeof RU_DICT;

const UK_DICT: Record<TranslationKey, string> = {
  'nav.chats': 'Чати',
  'nav.contacts': 'Контакти',
  'nav.profile': 'Профіль',
  'nav.playlist': 'Плейлист',
  'nav.settings': 'Налаштування',
  'nav.aria': 'Навігація',
  'common.back': 'Назад',
  'common.backToChats': 'Назад до чатів',
  'common.backToSettings': 'Назад до налаштувань',
  'common.backToClientSettings': 'Назад до налаштувань клієнта',
  'common.reset': 'Скинути',
  'common.refresh': 'Оновити',

  'settings.title': 'Налаштування',
  'settings.section.general': 'Основні',
  'settings.section.app': 'Застосунок',
  'settings.section.security': 'Сеанси та безпека',
  'settings.devices.title': 'Пристрої',
  'settings.devices.subtitle': 'Активні сеанси акаунта',
  'settings.storage.title': 'Дані та пам’ять',
  'settings.storage.subtitle': 'Використання пам’яті та очищення кешу',
  'settings.storage.used': 'Зайнято додатком',
  'settings.language.section': 'Мова застосунку',
  'settings.language.title': 'Мова',
  'settings.language.subtitle': 'Оберіть мову інтерфейсу',
  'settings.language.header': 'Мова',
  'settings.language.hint': 'Мова застосовується миттєво до всіх розділів клієнта та зберігається на цьому пристрої.',
  'settings.language.changed': 'Мову змінено: Українська',
  'settings.client.subtitle': 'Теми, шрифти, кошик Anti-Delete і папки',
  'settings.section.privacy': 'Приватність і невидимка',
  'settings.ghost.hideOnline.title': 'Режим невидимки (Не показувати «У мережі»)',
  'settings.ghost.hideOnline.subtitle': 'Блокує онлайн, «друкує...» та скидає статус після надсилання',
  'settings.ghost.hideRead.title': 'Не читати повідомлення',
  'settings.ghost.hideRead.subtitle': 'Читання лише за кнопкою «Прочитати»',
  'settings.ghost.hideTyping.title': 'Приховати "друкує..."',
  'settings.ghost.hideTyping.subtitle': 'Не надсилати статус набору тексту',
  'settings.ghost.clearAntiDelete': 'Очистити Anti-Delete кеш',
  'settings.section.accounts': 'Акаунти',
  'settings.logout': 'Вийти з акаунта',
  'settings.version.client': 'Клієнт',
  'settings.notifications.title': 'Сповіщення і звуки',
  'settings.privacyHub.title': 'Конфіденційність',
  'settings.general.title': 'Основні налаштування',
  'settings.folders.title': 'Папки з чатами',
  'settings.stickers.title': 'Стікери та емодзі',
  'settings.speakers.title': 'Динаміки і камера',
  'settings.shortcuts.title': 'Гарячі клавіші',
  'settings.premium.title': 'Telegram Premium',
  'settings.business.title': 'Telegram Business',
  'settings.stars.title': 'Мої зірки',
  'settings.gift.title': 'Надіслати подарунок',
  'settings.accounts.manage': 'Керування акаунтами',

  'client.hero.subtitle': 'Ексклюзивні налаштування вигляду, шрифтів, Anti-Delete та папок',
  'client.section.theme': 'Тема клієнта',
  'client.theme.blackGlass': 'Чорне скло',
  'client.theme.blackOptimized': 'Чорна оптимізована',
  'client.theme.chocolate': 'Шоколадна',
  'client.theme.whiteGlass': 'Світле скло',
  'client.theme.whiteOptimized': 'Світле скло (Опт.)',
  'client.theme.blackOptToggle': 'Оптимізований режим',
  'client.theme.blackOptOn': 'Без скла та ефектів — максимальна плавність',
  'client.theme.blackOn': 'Активне чорне скло',
  'client.theme.whiteOptOn': 'Без блюру — стабільні 60/120 FPS',
  'client.theme.whiteOn': 'Активне світле матове скло з розмиттям',
  'client.theme.previewBlur': 'Блюр',
  'client.theme.previewLite': '60/120 FPS',
  'client.theme.switchToLight': 'Перемкнути на світлу тему',
  'client.theme.switchToDark': 'Перемкнути на темну тему',
  'client.section.font': 'Шрифт інтерфейсу',
  'client.font.rowTitle': 'Налаштування шрифтів',
  'client.font.active': 'Активний',
  'client.font.title': 'Налаштування шрифтів',
  'client.font.previewHeader': 'Попередній перегляд чату',
  'client.font.previewName': 'Аліна',
  'client.font.previewOnline': 'у мережі',
  'client.font.previewIn': 'Привіт! Як тобі новий шрифт у Luna?',
  'client.font.previewOut': 'Виглядає дуже чітко й затишно!',
  'client.font.sizeHeader': 'Розмір тексту в чатах',
  'client.font.sizeDecrease': 'Зменшити розмір шрифту',
  'client.font.sizeIncrease': 'Збільшити розмір шрифту',
  'client.font.choose': 'Оберіть шрифт',
  'client.font.preset.default.title': 'Стандартний',
  'client.font.preset.default.subtitle': 'Базовий системний шрифт клієнта',
  'client.font.preset.default.sample': 'Привіт! Як справи? Luna 20:30',
  'client.font.preset.pixel.title': 'Піксельний (Minecraft)',
  'client.font.preset.pixel.subtitle': 'Чіткий піксельний шрифт із кирилицею',
  'client.font.preset.pixel.sample': 'Привіт! Як справи? Level Up 100%',
  'client.font.preset.handwritten.title': 'Рукописний',
  'client.font.preset.handwritten.subtitle': 'Збільшений рукописний шрифт для зручного читання',
  'client.font.preset.handwritten.sample': 'Привіт! Як справи? Побачимося ввечері',
  'client.section.trash': 'Кошик видалених повідомлень',
  'client.trash.deletedBadge': 'Видалено',
  'client.trash.choose': 'Оберіть колір іконки кошика',
  'client.trash.sampleMsg': 'Привіт! Зустрінемося сьогодні?',
  'client.trash.color.white': 'Білий',
  'client.trash.color.red': 'Червоний',
  'client.trash.color.amber': 'Бурштиновий',
  'client.trash.color.emerald': 'Зелений',
  'client.trash.color.sky': 'Блакитний',
  'client.trash.color.violet': 'Фіолетовий',
  'client.trash.color.pink': 'Рожевий',
  'client.section.folders': 'Папки та архів',
  'client.folders.hideArchive.title': 'Приховувати «Архів» у папках',
  'client.folders.hideArchive.subtitle': 'Показувати кнопку архівних чатів лише у вкладці «Усі»',
  'client.section.time': 'Відображення часу',
  'client.time.example': 'Приклад часу',
  'client.time.seconds.title': 'Відображення в секундах',
  'client.time.seconds.subtitle': 'Додавати секунди до всього часу в застосунку',
  'client.section.composer': 'Панель введення',
  'client.composer.bottomOffset.title': 'Нижній відступ панелі введення',
  'client.composer.bottomOffset.subtitle': 'Піднімає поле введення над системними кнопками навігації Android',

  'chats.search': 'Пошук',
  'chats.searchArchive': 'Пошук в архіві',
  'chats.clearSearch': 'Очистити пошук',
  'chats.folderAll': 'Усі',
  'chats.archive': 'Архів',
  'chats.archivedChats': 'Архів',
  'chats.loading': 'Завантаження чатів…',
  'chats.nothingFound': 'Нічого не знайдено',
  'chats.archiveEmpty': 'Архів порожній',
  'chats.folderEmpty': 'У цій папці поки немає діалогів',
  'profile.title': 'Профіль',
  'profile.edit': 'Редагувати профіль',
};

const EN_DICT: Record<TranslationKey, string> = {
  'nav.chats': 'Chats',
  'nav.contacts': 'Contacts',
  'nav.profile': 'Profile',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Settings',
  'nav.aria': 'Navigation',
  'common.back': 'Back',
  'common.backToChats': 'Back to chats',
  'common.backToSettings': 'Back to settings',
  'common.backToClientSettings': 'Back to client settings',
  'common.reset': 'Reset',
  'common.refresh': 'Refresh',

  'settings.title': 'Settings',
  'settings.section.general': 'General',
  'settings.section.app': 'App',
  'settings.section.security': 'Sessions & Security',
  'settings.devices.title': 'Devices',
  'settings.devices.subtitle': 'Active account sessions',
  'settings.storage.title': 'Data & Storage',
  'settings.storage.subtitle': 'Storage usage and cache cleanup',
  'settings.storage.used': 'Used by app',
  'settings.language.section': 'App Language',
  'settings.language.title': 'Language',
  'settings.language.subtitle': 'Choose interface language',
  'settings.language.header': 'Language',
  'settings.language.hint': 'Language updates immediately across the client and is saved on this device.',
  'settings.language.changed': 'Language changed: English',
  'settings.client.subtitle': 'Themes, fonts, Anti-Delete bin and folders',
  'settings.section.privacy': 'Privacy & Ghost Mode',
  'settings.ghost.hideOnline.title': 'Ghost Mode (Hide online status)',
  'settings.ghost.hideOnline.subtitle': 'Blocks online & typing status and resets offline after sending',
  'settings.ghost.hideRead.title': "Don't read messages",
  'settings.ghost.hideRead.subtitle': 'Mark as read only via the "Read" button',
  'settings.ghost.hideTyping.title': 'Hide "typing..."',
  'settings.ghost.hideTyping.subtitle': 'Do not send typing status',
  'settings.ghost.clearAntiDelete': 'Clear Anti-Delete cache',
  'settings.section.accounts': 'Accounts',
  'settings.logout': 'Log out',
  'settings.version.client': 'Client',
  'settings.notifications.title': 'Notifications and Sounds',
  'settings.privacyHub.title': 'Privacy and Security',
  'settings.general.title': 'General Settings',
  'settings.folders.title': 'Chat Folders',
  'settings.stickers.title': 'Stickers and Emoji',
  'settings.speakers.title': 'Speakers and Camera',
  'settings.shortcuts.title': 'Keyboard Shortcuts',
  'settings.premium.title': 'Telegram Premium',
  'settings.business.title': 'Telegram Business',
  'settings.stars.title': 'My Stars',
  'settings.gift.title': 'Send a Gift',
  'settings.accounts.manage': 'Manage Accounts',

  'client.hero.subtitle': 'Exclusive appearance, fonts, Anti-Delete and folder settings',
  'client.section.theme': 'Client Theme',
  'client.theme.blackGlass': 'Black Glass',
  'client.theme.blackOptimized': 'Black Optimized',
  'client.theme.chocolate': 'Chocolate',
  'client.theme.whiteGlass': 'Glass White',
  'client.theme.whiteOptimized': 'Glass White Lite',
  'client.theme.blackOptToggle': 'Optimized mode',
  'client.theme.blackOptOn': 'No glass or blur — maximum smoothness',
  'client.theme.blackOn': 'Black Glass active',
  'client.theme.whiteOptOn': 'Zero blur — steady 60/120 FPS',
  'client.theme.whiteOn': 'Frosted light glass blur active',
  'client.theme.previewBlur': 'Blur',
  'client.theme.previewLite': '60/120 FPS',
  'client.theme.switchToLight': 'Switch to light theme',
  'client.theme.switchToDark': 'Switch to dark theme',
  'client.section.font': 'Interface Font',
  'client.font.rowTitle': 'Font Settings',
  'client.font.active': 'Active',
  'client.font.title': 'Font Settings',
  'client.font.previewHeader': 'Chat Preview',
  'client.font.previewName': 'Alina',
  'client.font.previewOnline': 'online',
  'client.font.previewIn': 'Hey! How do you like the new font in Luna?',
  'client.font.previewOut': 'Looks super crisp and cozy!',
  'client.font.sizeHeader': 'Chat Text Size',
  'client.font.sizeDecrease': 'Decrease font size',
  'client.font.sizeIncrease': 'Increase font size',
  'client.font.choose': 'Choose Font',
  'client.font.preset.default.title': 'Default',
  'client.font.preset.default.subtitle': 'Original system client font',
  'client.font.preset.default.sample': 'Hello! How are you? Luna 20:30',
  'client.font.preset.pixel.title': 'Pixel (Minecraft)',
  'client.font.preset.pixel.subtitle': 'Crisp pixel font with Cyrillic support',
  'client.font.preset.pixel.sample': 'Hello! How are you? Level Up 100%',
  'client.font.preset.handwritten.title': 'Handwritten',
  'client.font.preset.handwritten.subtitle': 'Enlarged cursive font for comfortable reading',
  'client.font.preset.handwritten.sample': 'Hello! How are you? See you tonight',
  'client.section.trash': 'Deleted Message Bin',
  'client.trash.deletedBadge': 'Deleted',
  'client.trash.choose': 'Choose trash icon color',
  'client.trash.sampleMsg': 'Hey! Meeting up today?',
  'client.trash.color.white': 'White',
  'client.trash.color.red': 'Red',
  'client.trash.color.amber': 'Amber',
  'client.trash.color.emerald': 'Green',
  'client.trash.color.sky': 'Sky Blue',
  'client.trash.color.violet': 'Violet',
  'client.trash.color.pink': 'Pink',
  'client.section.folders': 'Folders & Archive',
  'client.folders.hideArchive.title': 'Hide "Archive" in folders',
  'client.folders.hideArchive.subtitle': 'Show archived chats button only in the "All" tab',
  'client.section.time': 'Time Display',
  'client.time.example': 'Time example',
  'client.time.seconds.title': 'Show seconds',
  'client.time.seconds.subtitle': 'Append seconds to all timestamps in the app',
  'client.section.composer': 'Input Bar',
  'client.composer.bottomOffset.title': 'Input bar bottom offset',
  'client.composer.bottomOffset.subtitle': 'Raises the message input bar above Android system navigation buttons',

  'chats.search': 'Search',
  'chats.searchArchive': 'Search archive',
  'chats.clearSearch': 'Clear search',
  'chats.folderAll': 'All',
  'chats.archive': 'Archive',
  'chats.archivedChats': 'Archive',
  'chats.loading': 'Loading chats…',
  'chats.nothingFound': 'Nothing found',
  'chats.archiveEmpty': 'Archive is empty',
  'chats.folderEmpty': 'No chats in this folder yet',
  'profile.title': 'Profile',
  'profile.edit': 'Edit profile',
};

const DICTS: Record<AppLanguage, Record<TranslationKey, string>> = {
  ru: RU_DICT,
  uk: UK_DICT,
  en: EN_DICT,
};

const listeners = new Set<(lang: AppLanguage) => void>();

export function loadAppLanguage(): AppLanguage {
  if (typeof window === 'undefined') return DEFAULT_APP_LANGUAGE;
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (raw === 'uk' || raw === 'ru' || raw === 'en') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_APP_LANGUAGE;
}

export function applyAppLanguage(lang: AppLanguage): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

export function saveAppLanguage(lang: AppLanguage): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }
  applyAppLanguage(lang);
  listeners.forEach((cb) => cb(lang));
}

export function getLanguageOption(lang: AppLanguage): LanguageOption {
  return LANGUAGE_OPTIONS.find((opt) => opt.id === lang) ?? LANGUAGE_OPTIONS[1];
}

export function translate(lang: AppLanguage, key: TranslationKey): string {
  return DICTS[lang]?.[key] ?? RU_DICT[key] ?? key;
}

export function useLanguage() {
  const [lang, setLangState] = useState<AppLanguage>(() => loadAppLanguage());

  useEffect(() => {
    const handleChange = (next: AppLanguage) => setLangState(next);
    listeners.add(handleChange);
    return () => {
      listeners.delete(handleChange);
    };
  }, []);

  const setLanguage = useCallback((next: AppLanguage) => {
    saveAppLanguage(next);
  }, []);

  const t = useCallback(
    (key: TranslationKey) => translate(lang, key),
    [lang],
  );

  return {lang, setLanguage, t};
}
