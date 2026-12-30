import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  RefreshCw,
  X,
} from 'lucide-react';
import type {MiniAppLaunchParams} from '../types/telegram';
import {
  LUNA_WEBAPP_THEME_PARAMS,
  fetchBotMenuData,
  requestBotWebViewUrl,
  sendWebViewDataToBot,
} from '../services/botMiniAppService';
import {telegramService} from '../services/telegramClient';
import {tryOpenTelegramLinkGlobally} from '../services/telegramLinkRouter';
import {
  openExternalLink,
  pushBackHandler,
  triggerHaptic,
} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';
import {Avatar} from './Avatar';

interface MiniAppSheetProps {
  launch: MiniAppLaunchParams | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

interface MainButtonState {
  isVisible: boolean;
  text: string;
  color: string;
  textColor: string;
  isActive: boolean;
  isProgressVisible: boolean;
}

interface WebAppPopupButton {
  id?: string;
  type?: 'default' | 'ok' | 'close' | 'cancel' | 'destructive';
  text?: string;
}

interface WebAppPopupState {
  title?: string;
  message: string;
  buttons: WebAppPopupButton[];
}

const DEFAULT_MAIN_BUTTON: MainButtonState = {
  isVisible: false,
  text: 'Продолжить',
  color: LUNA_WEBAPP_THEME_PARAMS.button_color,
  textColor: LUNA_WEBAPP_THEME_PARAMS.button_text_color,
  isActive: true,
  isProgressVisible: false,
};

const SAFE_HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (SAFE_HEX_RE.test(trimmed)) return trimmed;
  if (trimmed === 'bg_color') return LUNA_WEBAPP_THEME_PARAMS.bg_color;
  if (trimmed === 'secondary_bg_color') return LUNA_WEBAPP_THEME_PARAMS.secondary_bg_color;
  return fallback;
}

function getSafeHostname(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return '';
  }
}

function getOrigin(rawUrl?: string | null): string {
  if (!rawUrl) return '*';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return '*';
  }
}

function parseIncomingWebAppMessage(
  rawData: unknown
): {eventType: string; eventData?: Record<string, unknown>} | null {
  let obj: unknown = rawData;
  if (typeof rawData === 'string') {
    const trimmed = rawData.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as {eventType?: unknown; eventData?: unknown};
  if (typeof rec.eventType !== 'string' || !rec.eventType) return null;
  const eventData =
    rec.eventData && typeof rec.eventData === 'object'
      ? (rec.eventData as Record<string, unknown>)
      : typeof rec.eventData === 'string'
        ? (() => {
            try {
              const parsed = JSON.parse(rec.eventData);
              return parsed && typeof parsed === 'object'
                ? (parsed as Record<string, unknown>)
                : undefined;
            } catch {
              return undefined;
            }
          })()
        : undefined;
  return {eventType: rec.eventType, eventData};
}

function vibrateSafe(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

export const MiniAppSheet: React.FC<MiniAppSheetProps> = ({
  launch,
  onClose,
  onNotify,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [requesting, setRequesting] = useState(false);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [botTitle, setBotTitle] = useState('');
  const [botUsername, setBotUsername] = useState<string | undefined>(undefined);
  const [isVerified, setIsVerified] = useState(false);

  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [headerBg, setHeaderBg] = useState(LUNA_WEBAPP_THEME_PARAMS.bg_color);
  const [contentBg, setContentBg] = useState(LUNA_WEBAPP_THEME_PARAMS.bg_color);
  const [backButtonVisible, setBackButtonVisible] = useState(false);
  const [mainButton, setMainButton] = useState<MainButtonState>(DEFAULT_MAIN_BUTTON);
  const [popup, setPopup] = useState<WebAppPopupState | null>(null);

  const activeLaunchRef = useRef<MiniAppLaunchParams | null>(launch);
  activeLaunchRef.current = launch;

  const targetOrigin = useMemo(() => getOrigin(signedUrl), [signedUrl]);
  const hostLabel = useMemo(
    () => getSafeHostname(signedUrl || launch?.url),
    [signedUrl, launch?.url]
  );

  const postToWebApp = useCallback(
    (eventType: string, eventData?: Record<string, unknown>) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage(
          JSON.stringify({eventType, eventData: eventData ?? {}}),
          targetOrigin
        );
      } catch {
        try {
          win.postMessage(JSON.stringify({eventType, eventData: eventData ?? {}}), '*');
        } catch {
          // ignore
        }
      }
    },
    [targetOrigin]
  );

  const sendViewportChanged = useCallback(
    (isExpanded: boolean) => {
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      const height = isExpanded ? vh : Math.round(vh * 0.88);
      postToWebApp('viewport_changed', {
        height,
        is_state_stable: true,
        is_expanded: isExpanded,
      });
    },
    [postToWebApp]
  );

  const loadSignedUrl = useCallback(async (params: MiniAppLaunchParams) => {
    const client = telegramService.getRawClient();
    if (!client) {
      setErrorMsg('Нет подключения к Telegram. Попробуйте позже.');
      setRequesting(false);
      return;
    }

    setRequesting(true);
    setFrameLoaded(false);
    setErrorMsg(null);
    setSignedUrl(null);
    setBackButtonVisible(false);
    setMainButton(DEFAULT_MAIN_BUTTON);
    setPopup(null);

    try {
      const [webViewRes, menuMeta] = await Promise.all([
        requestBotWebViewUrl(client, params),
        fetchBotMenuData(client, params.botId).catch(() => null),
      ]);

      if (activeLaunchRef.current !== params) return;

      if (menuMeta) {
        if (!params.botTitle && menuMeta.botTitle) setBotTitle(menuMeta.botTitle);
        if (!params.botUsername && menuMeta.botUsername) setBotUsername(menuMeta.botUsername);
        if (typeof menuMeta.isVerified === 'boolean') setIsVerified(menuMeta.isVerified);
      }

      setSignedUrl(webViewRes.url);
      setIframeKey((k) => k + 1);
    } catch (err: unknown) {
      if (activeLaunchRef.current !== params) return;
      const e = err as {errorMessage?: string; message?: string};
      const raw = String(e?.errorMessage || e?.message || '');
      if (raw.includes('BOT_INVALID') || raw.includes('BOT_APP_INVALID')) {
        setErrorMsg('Мини-приложение недоступно или ссылка устарела.');
      } else if (raw.includes('URL_INVALID')) {
        setErrorMsg('Некорректный адрес мини-приложения.');
      } else {
        setErrorMsg(raw || 'Не удалось получить подписанную ссылку мини-приложения.');
      }
    } finally {
      if (activeLaunchRef.current === params) {
        setRequesting(false);
      }
    }
  }, []);

  // Reset & launch when launch params change
  useEffect(() => {
    if (!launch) {
      setSignedUrl(null);
      setMenuOpen(false);
      setPopup(null);
      return;
    }

    setBotTitle(launch.botTitle || 'Mini App');
    setBotUsername(launch.botUsername);
    setIsVerified(Boolean(launch.isVerified));
    setExpanded(Boolean(launch.fullscreen));
    setHeaderBg(LUNA_WEBAPP_THEME_PARAMS.bg_color);
    setContentBg(LUNA_WEBAPP_THEME_PARAMS.bg_color);
    setMenuOpen(false);

    void loadSignedUrl(launch);
  }, [launch, loadSignedUrl]);

  // Lock body scroll while open
  useEffect(() => {
    if (!launch) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [launch]);

  // Hardware / Escape back handler
  useEffect(() => {
    if (!launch) return;
    return pushBackHandler(() => {
      if (popup) {
        const cancelBtn =
          popup.buttons.find((b) => b.type === 'cancel' || b.type === 'close') ??
          popup.buttons[0];
        postToWebApp('popup_closed', {button_id: cancelBtn?.id ?? null});
        setPopup(null);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (backButtonVisible) {
        triggerHaptic('light');
        postToWebApp('back_button_pressed');
        return true;
      }
      onClose();
      return true;
    });
  }, [launch, popup, menuOpen, backButtonVisible, onClose, postToWebApp]);

  // Close dropdown menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  // Telegram WebApp SDK postMessage bridge
  useEffect(() => {
    if (!launch) return;

    const handleMessage = (event: MessageEvent) => {
      // Only trust messages originating from the active Mini App iframe
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }

      const parsed = parseIncomingWebAppMessage(event.data);
      if (!parsed) return;
      const {eventType, eventData} = parsed;

      switch (eventType) {
        case 'web_app_ready': {
          setFrameLoaded(true);
          break;
        }

        case 'web_app_expand': {
          setExpanded(true);
          sendViewportChanged(true);
          break;
        }

        case 'web_app_close': {
          triggerHaptic('light');
          onClose();
          break;
        }

        case 'web_app_setup_main_button': {
          if (!eventData) break;
          setMainButton((prev) => ({
            isVisible:
              typeof eventData.is_visible === 'boolean'
                ? eventData.is_visible
                : prev.isVisible,
            text:
              typeof eventData.text === 'string' && eventData.text.trim()
                ? eventData.text.trim()
                : prev.text,
            color: sanitizeHexColor(eventData.color, prev.color),
            textColor: sanitizeHexColor(eventData.text_color, prev.textColor),
            isActive:
              typeof eventData.is_active === 'boolean'
                ? eventData.is_active
                : prev.isActive,
            isProgressVisible:
              typeof eventData.is_progress_visible === 'boolean'
                ? eventData.is_progress_visible
                : prev.isProgressVisible,
          }));
          break;
        }

        case 'web_app_setup_back_button': {
          const visible = Boolean(eventData?.is_visible);
          setBackButtonVisible(visible);
          break;
        }

        case 'web_app_trigger_haptic_feedback': {
          const type = String(eventData?.type || 'impact');
          if (type === 'selection_change') {
            vibrateSafe(10);
            triggerHaptic('selection');
          } else if (type === 'notification') {
            const notifType = String(eventData?.notification_type || 'success');
            if (notifType === 'error') {
              vibrateSafe([20, 40, 20]);
              triggerHaptic('medium');
            } else if (notifType === 'warning') {
              vibrateSafe([15, 30, 15]);
              triggerHaptic('medium');
            } else {
              vibrateSafe(18);
              triggerHaptic('light');
            }
          } else {
            const style = String(eventData?.impact_style || 'light');
            const ms =
              style === 'heavy' || style === 'rigid'
                ? 28
                : style === 'medium'
                  ? 18
                  : 12;
            vibrateSafe(ms);
            triggerHaptic(style === 'heavy' || style === 'medium' ? 'medium' : 'light');
          }
          break;
        }

        case 'web_app_open_tg_link': {
          const pathFull = String(eventData?.path_full || '').trim();
          if (pathFull) {
            const fullUrl = pathFull.startsWith('http') || pathFull.startsWith('tg:')
              ? pathFull
              : `https://t.me${pathFull.startsWith('/') ? '' : '/'}${pathFull}`;
            onClose();
            if (!tryOpenTelegramLinkGlobally(fullUrl)) {
              openExternalLink(fullUrl);
            }
          }
          break;
        }

        case 'web_app_open_link': {
          const url = String(eventData?.url || '').trim();
          if (url && /^https?:\/\//i.test(url)) {
            openExternalLink(url);
          }
          break;
        }

        case 'web_app_data_send': {
          const dataStr = typeof eventData?.data === 'string' ? eventData.data : '';
          if (!dataStr) break;
          const client = telegramService.getRawClient();
          const currentLaunch = activeLaunchRef.current;
          if (!client || !currentLaunch) {
            onNotify?.('Нет подключения к Telegram');
            break;
          }
          void (async () => {
            try {
              await sendWebViewDataToBot(
                client,
                currentLaunch.botId,
                currentLaunch.buttonText || botTitle || 'Web App',
                dataStr
              );
              onNotify?.('Данные отправлены боту');
              onClose();
            } catch {
              onNotify?.('Не удалось отправить данные боту');
            }
          })();
          break;
        }

        case 'web_app_request_theme': {
          postToWebApp('theme_changed', {
            theme_params: LUNA_WEBAPP_THEME_PARAMS,
          });
          break;
        }

        case 'web_app_request_viewport': {
          sendViewportChanged(expanded);
          break;
        }

        case 'web_app_set_header_color': {
          const color = sanitizeHexColor(
            eventData?.color ?? eventData?.color_key,
            LUNA_WEBAPP_THEME_PARAMS.bg_color
          );
          setHeaderBg(color);
          break;
        }

        case 'web_app_set_background_color': {
          const color = sanitizeHexColor(
            eventData?.color,
            LUNA_WEBAPP_THEME_PARAMS.bg_color
          );
          setContentBg(color);
          break;
        }

        case 'web_app_open_popup': {
          const msg = String(eventData?.message || '').trim();
          if (!msg) break;
          const rawButtons = Array.isArray(eventData?.buttons)
            ? (eventData.buttons as WebAppPopupButton[])
            : [];
          setPopup({
            title: typeof eventData?.title === 'string' ? eventData.title : undefined,
            message: msg,
            buttons:
              rawButtons.length > 0
                ? rawButtons.slice(0, 3)
                : [{id: 'ok', type: 'ok', text: 'OK'}],
          });
          break;
        }

        case 'web_app_open_invoice': {
          onNotify?.('Оплата счетов внутри Mini App пока недоступна');
          postToWebApp('invoice_closed', {
            slug: eventData?.slug || '',
            status: 'cancelled',
          });
          break;
        }

        default:
          break;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [launch, expanded, botTitle, onClose, onNotify, postToWebApp, sendViewportChanged]);

  // Smooth 60fps drag handle for expanding / dismissing bottom sheet
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: Boolean(launch),
    onFlickUp: () => {
      if (!expanded) {
        setExpanded(true);
        sendViewportChanged(true);
      }
    },
  });

  const handleReload = () => {
    setMenuOpen(false);
    triggerHaptic('light');
    if (signedUrl) {
      setFrameLoaded(false);
      setIframeKey((k) => k + 1);
    } else if (launch) {
      void loadSignedUrl(launch);
    }
  };

  const handleOpenInBrowser = () => {
    setMenuOpen(false);
    const url = signedUrl || launch?.url;
    if (url && /^https?:\/\//i.test(url)) {
      openExternalLink(url);
    } else {
      onNotify?.('Нет внешней ссылки для открытия');
    }
  };

  const handleToggleExpand = () => {
    setMenuOpen(false);
    triggerHaptic('light');
    setExpanded((prev) => {
      const next = !prev;
      sendViewportChanged(next);
      return next;
    });
  };

  if (!launch) return null;

  return ReactDOM.createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[9999] flex flex-col justify-end bg-black/65 backdrop-blur-sm animate-backdrop-in"
      onClick={() => onClose()}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={botTitle}
        style={{
          backgroundColor: contentBg,
          transition: 'height 260ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 260ms ease',
        }}
        className={`relative flex w-full flex-col overflow-hidden border-t border-white/[0.14] shadow-[0_-18px_50px_rgba(0,0,0,0.65)] ${
          expanded
            ? 'h-[100dvh] rounded-none border-t-0'
            : 'h-[88dvh] sm:h-[86vh] sm:max-w-[520px] sm:mx-auto rounded-t-[26px] sm:border sm:mb-4 sm:rounded-[26px]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle & Header */}
        <header
          style={{backgroundColor: headerBg}}
          className="shrink-0 border-b border-white/[0.1] select-none transition-colors duration-200"
        >
          {/* Swipe bar */}
          <div
            {...dragHandleProps}
            role="button"
            tabIndex={-1}
            aria-label="Потяните вниз, чтобы закрыть"
            className="group flex h-6 w-full items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing"
          >
            <span className="h-[4px] w-10 rounded-full bg-white/30 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/60" />
          </div>

          <div className="flex h-12 items-center justify-between gap-2 px-3 pb-1.5">
            {/* Left button: Back (if requested by Mini App) or Close */}
            {backButtonVisible ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  postToWebApp('back_button_pressed');
                }}
                aria-label="Назад"
                className="flex h-9 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-[#7DD3FC] hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Назад</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onClose();
                }}
                aria-label="Закрыть"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#E5E7EB] hover:bg-white/[0.08] active:bg-white/[0.14] cursor-pointer"
              >
                <X className="h-[19px] w-[19px]" />
              </button>
            )}

            {/* Center bot avatar + title + verified badge */}
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2 px-1">
              <Avatar
                id={launch.botId}
                title={botTitle}
                size="xs"
              />
              <div className="min-w-0 text-left">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="truncate text-[14px] font-semibold leading-tight text-white">
                    {botTitle}
                  </span>
                  {isVerified && (
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                  )}
                </div>
                {(botUsername || hostLabel) && (
                  <div className="truncate text-[10.5px] leading-tight text-[#8E98A8]">
                    {botUsername ? `@${botUsername}` : hostLabel}
                  </div>
                )}
              </div>
            </div>

            {/* Right controls: Expand + Overflow menu */}
            <div className="relative flex shrink-0 items-center gap-0.5" ref={menuRef}>
              <button
                type="button"
                onClick={handleToggleExpand}
                title={expanded ? 'Свернуть' : 'Развернуть на весь экран'}
                aria-label={expanded ? 'Свернуть' : 'Развернуть на весь экран'}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/[0.08] active:bg-white/[0.14] cursor-pointer"
              >
                {expanded ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMenuOpen((v) => !v);
                }}
                aria-label="Меню мини-приложения"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/[0.08] active:bg-white/[0.14] cursor-pointer"
              >
                <MoreVertical className="h-[18px] w-[18px]" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  data-flow-menu="true"
                  className="glass-card animate-modal-in absolute right-0 top-11 z-30 min-w-[208px] overflow-hidden rounded-2xl border border-white/[0.14] bg-[#141a26]/95 p-1.5 shadow-2xl backdrop-blur-xl"
                >
                  <button
                    type="button"
                    onClick={handleReload}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#F3F4F6] hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4 text-[#9CA3AF]" />
                    <span>Обновить страницу</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleExpand}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#F3F4F6] hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
                  >
                    {expanded ? (
                      <Minimize2 className="h-4 w-4 text-[#9CA3AF]" />
                    ) : (
                      <Maximize2 className="h-4 w-4 text-[#9CA3AF]" />
                    )}
                    <span>{expanded ? 'Свернуть окно' : 'На весь экран'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-[#7DD3FC] hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Открыть в браузере</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Body */}
        <div className="relative flex-1 overflow-hidden" style={{backgroundColor: contentBg}}>
          {signedUrl && (
            <iframe
              key={`${iframeKey}-${signedUrl}`}
              ref={iframeRef}
              src={signedUrl}
              title={botTitle}
              onLoad={() => {
                setFrameLoaded(true);
                postToWebApp('theme_changed', {
                  theme_params: LUNA_WEBAPP_THEME_PARAMS,
                });
                sendViewportChanged(expanded);
              }}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              allow="camera; microphone; geolocation; clipboard-read; clipboard-write"
              className={`h-full w-full border-0 transition-opacity duration-300 ${
                frameLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Loading overlay */}
          {(requesting || (signedUrl && !frameLoaded)) && !errorMsg && (
            <div
              style={{backgroundColor: contentBg}}
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center"
            >
              <Loader2 className="h-8 w-8 animate-spin text-[#3B82F6]" />
              <div className="space-y-1">
                <p className="text-[14px] font-medium text-white">
                  {requesting ? 'Авторизация в Telegram…' : 'Загрузка мини-приложения…'}
                </p>
                {hostLabel && (
                  <p className="text-[11.5px] text-[#8E98A8]">{hostLabel}</p>
                )}
              </div>
            </div>
          )}

          {/* Error state */}
          {errorMsg && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-500/15 text-amber-300">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="max-w-xs space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">
                  Не удалось открыть Mini App
                </h4>
                <p className="text-[12.5px] leading-relaxed text-[#9CA3AF]">
                  {errorMsg}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleReload}
                  className="glass-btn-accent tap-bounce flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold text-white cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Повторить</span>
                </button>
                {launch.url && /^https?:\/\//i.test(launch.url) && (
                  <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="dark-glass-btn tap-bounce flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-medium text-[#E5E7EB] cursor-pointer"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>В браузере</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Safe in-app popup dialog for web_app_open_popup */}
          {popup && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 p-5 backdrop-blur-sm animate-backdrop-in">
              <div className="glass-card animate-modal-in w-full max-w-xs rounded-3xl p-5 space-y-4">
                {popup.title && (
                  <h4 className="text-[15px] font-semibold text-white">{popup.title}</h4>
                )}
                <p className="text-[13px] leading-relaxed text-[#D1D5DB]">
                  {popup.message}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  {popup.buttons.map((b, idx) => {
                    const label =
                      b.text ||
                      (b.type === 'cancel'
                        ? 'Отмена'
                        : b.type === 'close'
                          ? 'Закрыть'
                          : 'OK');
                    const isDanger = b.type === 'destructive';
                    return (
                      <button
                        key={b.id || idx}
                        type="button"
                        onClick={() => {
                          postToWebApp('popup_closed', {button_id: b.id ?? null});
                          setPopup(null);
                        }}
                        className={`tap-bounce h-9 rounded-xl px-3.5 text-[13px] font-medium cursor-pointer ${
                          isDanger
                            ? 'border border-red-500/35 bg-red-500/20 text-red-300'
                            : b.type === 'cancel' || b.type === 'close'
                              ? 'dark-glass-btn text-[#D1D5DB]'
                              : 'bg-[#3B82F6] text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Telegram WebApp MainButton Footer */}
        {mainButton.isVisible && (
          <div
            style={{backgroundColor: headerBg}}
            className="shrink-0 border-t border-white/[0.08] px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
          >
            <button
              type="button"
              disabled={!mainButton.isActive || mainButton.isProgressVisible}
              onClick={() => {
                triggerHaptic('light');
                postToWebApp('main_button_pressed');
              }}
              style={{
                backgroundColor: mainButton.color,
                color: mainButton.textColor,
              }}
              className="tap-bounce flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold shadow-lg transition-opacity disabled:opacity-60 cursor-pointer"
            >
              {mainButton.isProgressVisible && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span className="truncate">{mainButton.text}</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
