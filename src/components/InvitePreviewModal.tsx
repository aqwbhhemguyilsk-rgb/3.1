import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {Api} from 'teleproto';
import {Loader2, Users, X} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {enqueueWsDownload} from '../services/wsDownloadQueue';
import {triggerHaptic} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';
import {
  getTelegramAvatarGradientClass,
  getTelegramAvatarInitials,
} from '../utils/avatarFallback';

interface InvitePreviewModalProps {
  inviteHash: string | null;
  inviteInfo: Api.ChatInvite | Api.ChatInvitePeek | null;
  onClose: () => void;
  onJoined: (chat: Api.TypeChat) => void;
  onNotify: (msg: string) => void;
}

export const InvitePreviewModal: React.FC<InvitePreviewModalProps> = ({
  inviteHash,
  inviteInfo,
  onClose,
  onJoined,
  onNotify,
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const isOpen = Boolean(inviteHash && inviteInfo);
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    disabled: joining,
    resetKey: isOpen,
  });
  const isPeek = inviteInfo instanceof Api.ChatInvitePeek;
  const isChannel = isPeek
    ? inviteInfo.chat instanceof Api.Channel && Boolean(inviteInfo.chat.broadcast)
    : Boolean(inviteInfo?.channel && inviteInfo.broadcast);

  const title = isPeek
    ? inviteInfo.chat instanceof Api.Channel || inviteInfo.chat instanceof Api.Chat
      ? inviteInfo.chat.title || 'Чат'
      : 'Чат'
    : inviteInfo?.title || 'Чат';

  const participantsCount = isPeek
    ? inviteInfo.chat instanceof Api.Channel || inviteInfo.chat instanceof Api.Chat
      ? inviteInfo.chat.participantsCount
      : undefined
    : inviteInfo?.participantsCount;

  const about = !isPeek && inviteInfo?.about ? inviteInfo.about.trim() : undefined;
  const peerSeedId = isPeek ? String(inviteInfo.chat.id ?? '') : inviteHash ?? '';

  useEffect(() => {
    if (!isOpen || !inviteInfo) {
      setPhotoUrl(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    const loadPhoto = async () => {
      const client = telegramService.getRawClient();
      if (!client) return;
      try {
        if (!isPeek && inviteInfo.photo instanceof Api.Photo) {
          const downloaded = await enqueueWsDownload(
            () =>
              client.downloadMedia(
                new Api.MessageMediaPhoto({photo: inviteInfo.photo}),
                {thumb: 0}
              ),
            'normal',
            12_000
          );
          if (!cancelled && downloaded && downloaded.length > 0) {
            const bytes =
              downloaded instanceof Uint8Array
                ? downloaded
                : new Uint8Array(downloaded as unknown as ArrayBuffer);
            objectUrl = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'image/jpeg'}));
            setPhotoUrl(objectUrl);
          }
        }
      } catch {
        // fallback to initials
      }
    };

    void loadPhoto();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [isOpen, inviteInfo, isPeek]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !joining) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, joining, onClose]);

  if (!isOpen || !inviteHash || !inviteInfo) return null;

  const handleJoin = async () => {
    if (joining) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify('Нет подключения к Telegram');
      return;
    }

    setJoining(true);
    triggerHaptic('medium');

    try {
      const updates = await client.invoke(
        new Api.messages.ImportChatInvite({hash: inviteHash})
      );
      const chats = (updates as {chats?: Api.TypeChat[]})?.chats ?? [];
      const joinedChat = chats[0];
      if (joinedChat) {
        onClose();
        onJoined(joinedChat);
        onNotify(isChannel ? 'Вы подписались на канал' : 'Вы вступили в чат');
      } else {
        onClose();
        onNotify(isChannel ? 'Вы подписались на канал' : 'Вы вступили в чат');
      }
    } catch (err: unknown) {
      const e = err as {errorMessage?: string; message?: string};
      const raw = String(e?.errorMessage || e?.message || '');
      if (raw.includes('USER_ALREADY_PARTICIPANT')) {
        if (isPeek) {
          onClose();
          onJoined(inviteInfo.chat);
        } else {
          onClose();
          onNotify('Вы уже состоите в этом чате');
        }
      } else if (raw.includes('INVITE_REQUEST_SENT')) {
        onClose();
        onNotify('Заявка на вступление отправлена');
      } else if (raw.includes('INVITE_HASH_EXPIRED') || raw.includes('INVITE_HASH_INVALID')) {
        onNotify('Срок действия пригласительной ссылки истёк');
      } else {
        onNotify('Не удалось вступить в чат по ссылке');
      }
    } finally {
      setJoining(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={() => {
        if (!joining) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        className="glass-card relative w-full max-w-sm overflow-hidden rounded-3xl border border-white/20 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.65)] animate-modal-in safe-pb"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group -mx-5 -mt-5 mb-2 flex justify-center pt-3 pb-2.5 touch-none select-none cursor-grab active:cursor-grabbing sm:hidden"
        >
          <div className="h-[4px] w-10 rounded-full bg-white/30 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/60" />
        </div>

        <button
          type="button"
          onClick={onClose}
          disabled={joining}
          aria-label="Закрыть"
          className="dark-glass-btn tap-bounce absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-50 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center pt-1 text-center">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={title}
              className="h-20 w-20 rounded-full border border-white/20 object-cover shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
            />
          ) : (
            <div
              className={`luna-avatar-shape flex h-20 w-20 select-none items-center justify-center rounded-full border border-white/[0.15] ${getTelegramAvatarGradientClass(peerSeedId, title)} text-2xl font-semibold tracking-tight text-white shadow-[0_10px_28px_rgba(0,0,0,0.45)] [text-shadow:0_1px_2px_rgba(0,0,0,0.16)]`}
            >
              {getTelegramAvatarInitials(title, 'TG')}
            </div>
          )}

          <h4 className="mt-3 text-[18px] font-semibold text-[#F3F4F6] break-words">
            {title}
          </h4>

          <div className="mt-1 flex items-center gap-1.5 text-xs text-[#9CA3AF]">
            <span>{isChannel ? 'Частный канал' : 'Частная группа'}</span>
            {typeof participantsCount === 'number' && participantsCount > 0 && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-mono-num">
                  <Users className="h-3.5 w-3.5" />
                  {participantsCount.toLocaleString('ru-RU')}{' '}
                  {isChannel ? 'подп.' : 'уч.'}
                </span>
              </>
            )}
          </div>

          {about && (
            <p className="mt-3 max-h-28 w-full overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-left text-[12.5px] leading-relaxed text-[#D1D5DB] whitespace-pre-wrap break-words tg-scroll">
              {about}
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={joining}
            className="glass-subcard flex h-11 flex-1 items-center justify-center rounded-2xl px-3 text-[13.5px] font-medium text-[#E5E7EB] hover:bg-white/[0.12] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={() => void handleJoin()}
            disabled={joining}
            className="flex h-11 flex-[1.5] items-center justify-center gap-2 rounded-2xl border border-sky-300/45 bg-sky-500/85 px-4 text-[13.5px] font-semibold text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(14,165,233,0.35),inset_0_1px_1px_rgba(255,255,255,0.45)] transition-all hover:bg-sky-400 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
          >
            {joining ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Вход…</span>
              </>
            ) : (
              <span>{isChannel ? 'Подписаться' : 'Вступить в чат'}</span>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
