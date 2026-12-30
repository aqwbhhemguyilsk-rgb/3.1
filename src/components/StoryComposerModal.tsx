import React, {useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {Camera, Clock, Crown, ImagePlus, Link2, Loader2, Lock, MapPin, Send, Shield, Video, X} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  publishProfileStory,
  type StoryMediaAreaInput,
  type StoryPrivacyMode,
} from '../services/storiesService';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';

interface StoryComposerModalProps {
  isOpen: boolean;
  isPremium?: boolean;
  onClose: () => void;
  onPublished: () => void;
  onNotify?: (msg: string) => void;
}

const MAX_CAPTION_LENGTH = 2048;

export const StoryComposerModal: React.FC<StoryComposerModalProps> = ({
  isOpen,
  isPremium = true,
  onClose,
  onPublished,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [pinned, setPinned] = useState(true);
  const [privacy, setPrivacy] = useState<StoryPrivacyMode>('everyone');
  const [noforwards, setNoforwards] = useState(false);
  const [periodSec, setPeriodSec] = useState<number>(86400);
  const [stickerUrl, setStickerUrl] = useState('');
  const [attachGeo, setAttachGeo] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const publishingRef = useRef(false);
  publishingRef.current = publishing;

  useEffect(() => {
    if (!isOpen) {
      setSelectedFile(null);
      setCaption('');
      setPinned(true);
      setPrivacy('everyone');
      setNoforwards(false);
      setPeriodSec(86400);
      setStickerUrl('');
      setAttachGeo(false);
      setPublishing(false);
      setProgress(0);
      setError(null);
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publishingRef.current) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const removeBack = pushBackHandler(() => {
      if (!publishingRef.current) {
        onClose();
      }
      return true;
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      removeBack();
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    };
  }, [selectedFile]);

  if (!isOpen || typeof document === 'undefined') return null;

  if (!isPremium) {
    return ReactDOM.createPortal(
      <div
        className="fixed inset-0 z-[10020] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-backdrop-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Публикация историй"
          onClick={(e) => e.stopPropagation()}
          className="glass-card animate-modal-in w-full max-w-[332px] overflow-hidden rounded-3xl border border-white/[0.14] bg-[#0b1322]/96 p-5 text-center shadow-[0_24px_80px_rgba(0,0,0,0.72)]"
        >
          <div className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#38BDF8]/30 bg-gradient-to-br from-[#38BDF8]/25 to-[#8B5CF6]/25 text-[#7DD3FC] shadow-[0_8px_28px_rgba(56,189,248,0.22)]">
            <Crown className="h-7 w-7" />
          </div>
          <h3 className="text-[16px] font-semibold text-[#F3F4F6]">
            Публикация историй
          </h3>
          <p className="mt-2 text-[13px] leading-relaxed text-[#CBD5E1]">
            Публикация историй пока доступна только с подпиской Telegram Premium.
          </p>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              onClose();
            }}
            className="glass-btn-accent tap-bounce mt-4 flex min-h-[42px] w-full items-center justify-center rounded-2xl px-4 text-[13.5px] font-semibold text-white cursor-pointer"
          >
            Понятно
          </button>
        </div>
      </div>,
      document.body
    );
  }

  const isVideo = Boolean(selectedFile && selectedFile.type.startsWith('video/'));

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setError('Можно выбрать только фото или видео');
      return;
    }
    hapticSelection();
    setError(null);
    setSelectedFile(file);
  };

  const handlePublish = async () => {
    if (!selectedFile || publishing) return;
    const client = telegramService.getRawClient();
    if (!client) {
      setError('Нет подключения к Telegram');
      return;
    }
    hapticImpactLight();
    setError(null);
    setPublishing(true);
    setProgress(2);
    try {
      const mediaAreas: StoryMediaAreaInput[] = [];
      if (stickerUrl.trim() && /^https?:\/\//i.test(stickerUrl.trim())) {
        mediaAreas.push({type: 'url', url: stickerUrl.trim()});
      }
      if (attachGeo && navigator.geolocation) {
        const coords = await new Promise<{lat: number; lng: number} | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({lat: pos.coords.latitude, lng: pos.coords.longitude}),
            () => resolve(null),
            {timeout: 5000}
          );
        });
        if (coords) {
          mediaAreas.push({type: 'geo', lat: coords.lat, lng: coords.lng});
        }
      }
      await publishProfileStory(client, {
        file: selectedFile,
        caption,
        pinned,
        privacy,
        noforwards,
        periodSeconds: periodSec,
        mediaAreas,
        onProgress: (pct) => setProgress(pct),
      });
      onNotify?.('История опубликована');
      onPublished();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось опубликовать историю';
      setError(msg);
      setPublishing(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10020] flex items-end justify-center bg-black/75 backdrop-blur-sm animate-backdrop-in sm:items-center sm:p-4"
      onClick={() => {
        if (!publishing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Новая история"
        onClick={(e) => e.stopPropagation()}
        className="glass-card animate-modal-in flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.14] bg-[#0b1322]/96 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-[380px] sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <h3 className="text-[15.5px] font-semibold text-[#F3F4F6]">Новая история</h3>
          <button
            type="button"
            disabled={publishing}
            onClick={onClose}
            aria-label="Закрыть"
            className="dark-glass-btn tap-bounce flex h-8 w-8 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 tg-scroll">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*,video/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          {previewUrl && selectedFile ? (
            <div className="relative mx-auto aspect-[9/14] max-h-[340px] w-full max-w-[235px] overflow-hidden rounded-2xl border border-white/[0.14] bg-black">
              {isVideo ? (
                <video
                  src={previewUrl}
                  controls
                  muted
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Предпросмотр истории"
                  className="h-full w-full object-cover"
                />
              )}
              {!publishing && (
                <div className="absolute right-2 top-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="tap-bounce rounded-full border border-white/20 bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm hover:bg-black/80 cursor-pointer"
                  >
                    Камера
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="tap-bounce rounded-full border border-white/20 bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm hover:bg-black/80 cursor-pointer"
                  >
                    Заменить
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="luna-profile-glass flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/20 px-4 py-6 text-center">
              <div className="flex items-center gap-2 text-[#7DD3FC]">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-400/15">
                  <Camera className="h-5 w-5" />
                </span>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-400/15">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-400/15">
                  <Video className="h-5 w-5" />
                </span>
              </div>
              <div>
                <p className="text-[13.5px] font-medium text-[#F3F4F6]">
                  Снимите или выберите медиа
                </p>
                <p className="mt-0.5 text-[11.5px] text-[#9CA3AF]">
                  Фото или видео до 60 секунд
                </p>
              </div>
              <div className="flex w-full items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    cameraInputRef.current?.click();
                  }}
                  className="glass-btn-accent tap-bounce flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-[12.5px] font-medium text-white cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>Камера</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    fileInputRef.current?.click();
                  }}
                  className="dark-glass-btn tap-bounce flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 py-2.5 text-[12.5px] font-medium text-[#E5E7EB] cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4" />
                  <span>Галерея</span>
                </button>
              </div>
            </div>
          )}

          {/* Caption */}
          <div className="mt-3.5">
            <label
              htmlFor="story-caption-input"
              className="mb-1.5 flex items-center justify-between text-[11.5px] font-medium text-[#9CA3AF]"
            >
              <span>Описание истории</span>
              {caption.length > 0 && (
                <span className="font-mono-num">
                  {caption.length}/{MAX_CAPTION_LENGTH}
                </span>
              )}
            </label>
            <textarea
              id="story-caption-input"
              value={caption}
              maxLength={MAX_CAPTION_LENGTH}
              disabled={publishing}
              rows={2}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Добавьте подпись…"
              className="w-full resize-none rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2.5 text-[13.5px] text-[#F3F4F6] placeholder-[#9CA3AF] outline-none transition focus:border-sky-400/50 disabled:opacity-60"
            />
          </div>

          {/* Pin in profile toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={pinned}
            disabled={publishing}
            onClick={() => {
              hapticSelection();
              setPinned((prev) => !prev);
            }}
            className="mt-3 flex w-full items-center justify-between rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-2.5 text-left transition hover:bg-white/[0.07] disabled:opacity-60 cursor-pointer"
          >
            <span className="text-[13px] font-medium text-[#E5E7EB]">
              Закрепить в профиле
            </span>
            <span
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                pinned ? 'bg-[#38BDF8]' : 'bg-white/20'
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  pinned ? 'translate-x-[18px]' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          {/* Privacy selector */}
          <div className="mt-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.04] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-white/75">
              <Shield className="h-3.5 w-3.5 text-[#7DD3FC]" />
              <span>Кто увидит историю</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                {id: 'everyone', label: 'Все'},
                {id: 'contacts', label: 'Контакты'},
                {id: 'closeFriends', label: 'Близкие друзья'},
                {id: 'nobody', label: 'Только я'},
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={publishing}
                  onClick={() => {
                    hapticSelection();
                    setPrivacy(opt.id);
                  }}
                  className={`rounded-xl py-1.5 text-[11.5px] font-medium transition cursor-pointer ${
                    privacy === opt.id
                      ? 'bg-[#38BDF8]/25 text-white ring-1 ring-[#38BDF8]/50'
                      : 'bg-white/[0.06] text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lifetime & NoForwards */}
          <div className="mt-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.04] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-white/75">
                <Clock className="h-3.5 w-3.5 text-[#7DD3FC]" />
                <span>Срок действия</span>
              </div>
              <div className="flex gap-1">
                {[
                  {sec: 21600, lbl: '6ч'},
                  {sec: 43200, lbl: '12ч'},
                  {sec: 86400, lbl: '24ч'},
                  {sec: 172800, lbl: '48ч'},
                ].map((opt) => (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => setPeriodSec(opt.sec)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      periodSec === opt.sec ? 'bg-[#38BDF8] text-white' : 'bg-white/10 text-white/65'
                    }`}
                  >
                    {opt.lbl}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setNoforwards((p) => !p)}
              className="flex w-full items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 text-[12px] text-white/80">
                <Lock className="h-3.5 w-3.5 text-[#7DD3FC]" />
                Запретить пересылку и сохранение
              </span>
              <span
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                  noforwards ? 'bg-[#38BDF8]' : 'bg-white/20'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    noforwards ? 'translate-x-[18px]' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Interactive Stickers (Link + Geo) */}
          <div className="mt-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.04] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-white/75">
              <Link2 className="h-3.5 w-3.5 text-[#7DD3FC]" />
              <span>Стикер-ссылка (необязательно)</span>
            </div>
            <input
              type="url"
              value={stickerUrl}
              disabled={publishing}
              onChange={(e) => setStickerUrl(e.target.value)}
              placeholder="https://example.com"
              className="h-9 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-white/35 outline-none focus:border-sky-400/60"
            />
            <button
              type="button"
              onClick={() => setAttachGeo((p) => !p)}
              className={`flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11.5px] font-medium transition cursor-pointer ${
                attachGeo
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                  : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.1]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>{attachGeo ? 'Геолокация прикрепится' : 'Добавить текущую геолокацию'}</span>
            </button>
          </div>

          {error && (
            <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/12 px-3 py-2 text-center text-[12px] text-rose-200">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-white/[0.08] px-4 py-3 safe-pb">
          {publishing && (
            <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
              <div
                className="h-full rounded-full bg-[#38BDF8] transition-[width] duration-150 ease-out"
                style={{width: `${Math.max(4, progress)}%`}}
              />
            </div>
          )}
          <button
            type="button"
            disabled={!selectedFile || publishing}
            onClick={() => void handlePublish()}
            className="glass-btn-accent tap-bounce flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {publishing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Публикация {progress}%…</span>
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                <span>Опубликовать</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
