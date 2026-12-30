
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Api} from 'teleproto';
import {canForwardMessage} from '../utils/chatPermissions';
import {computeWordDiff} from '../utils/textDiff';
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  Forward,
  Gift,
  Image as ImageIcon,
  Info,
  Languages,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  MoreVertical,
  Music,
  Package,
  Palette,
  Pause,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Pin,
  Play,
  Reply,
  Shield,
  Sparkles,
  Star,
  Timer,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  isTelegramInternalUrl,
  tryOpenTelegramLinkGlobally,
} from '../services/telegramLinkRouter';
import {openMiniAppGlobally} from '../services/botMiniAppService';
import {getDefaultDoubleTapReaction} from '../utils/defaultReactionSettings';
import {wrapRichText} from './RichTextRenderer';
import {AnimatedCustomEmoji} from './AnimatedCustomEmoji';
import {DiceMessage} from './DiceMessage';
import {RichMessageCard} from './RichMessageCard';
import {ApkInstallModal} from './ApkInstallModal';
import {isApkDocument} from '../services/apkInstallService';
import {StoryReplyCard} from './StoryReplyCard';
import {
  MessageEffectBurst,
  shouldAutoPlayMessageEffect,
} from './MessageEffectBurst';
import {
  resolveMessageEffectEmoticon,
  subscribeMessageEffects,
} from '../services/messageExtrasService';
import {countJumboEmojis} from '../services/customEmojiService';
import type {
  ChatMessage,
  CustomEmojiEntityRef,
  InlineButton,
  NativeButtonStyle,
} from '../types/telegram';
import {
  audioPlayer,
  buildMusicPlaylistItem,
  formatAudioTime,
  isMusicMessage,
  type AudioPlayerSnapshot,
} from '../services/audioPlayer';
import {
  convertStarGiftToStars,
  formatPhoneCallMessage,
  pressCallbackButton,
  resampleWaveform,
  telegramService,
} from '../services/telegramClient';
import {getCachedMessageMediaDataUrl} from '../services/storage';
import {
  downloadWallpaperImageUrl,
  getCachedWallpaperImageUrl,
  loadChatCloudWallpaper,
} from '../services/cloudAppearanceService';
import {hapticSelection, openExternalLink, triggerHaptic} from '../utils/native';
import {useLongPress} from '../utils/useLongPress';
import {formatCompactCount, formatTimeWithPref, useShowTimeSeconds} from '../utils/timeFormat';
import {
  fetchGroupReadParticipants,
  fetchPrivateReadDate,
  resolveInputPeerForChat,
  type ReadParticipantInfo,
} from '../services/readReceipts';
import {Avatar} from './Avatar';
import {MediaViewer} from './MediaViewer';
import {RoundVideoMessage} from './RoundVideoMessage';
import {ChatVideoPlayer} from './ChatVideoPlayer';
import {ChatGifPlayer} from './ChatGifPlayer';
import {
  extractStrippedPhotoThumb,
  extractStrippedThumbFromPhoto,
  getMessageVideoInfo,
} from '../services/videoMediaCache';
import {
  PAID_REACTION_KEY,
  applyOptimisticPaidReaction,
  applyOptimisticReaction,
  fetchReactionUsers,
  isSameReactionEmoji,
  type ParsedReaction,
  type ReactionUserEntry,
} from '../services/reactionsService';
import {formatCommentsButtonLabel} from '../services/commentsService';
import {MessageReactionPills, ReactionViewersModal} from './MessageReactionsBar';
import {PaidStarReactionModal} from './PaidStarReactionModal';
import {MessageContextMenu} from './MessageContextMenu';
import {MetadataInspectorModal} from './MetadataInspectorModal';
import {renderTextWithTgEmoji} from './TgEmoji';
import {
  TranscribeArrowButton,
  useVoiceTranscription,
  VoiceTranscriptCard,
} from './VoiceTranscriptPanel';
import {
  getLanguageOption,
  getMessageTranslation,
  subscribeMessageTranslation,
  toggleMessageTranslationVisibility,
  translateSingleMessage,
  type TranslationEntry,
} from '../services/translationService';
import {ReactionFlyEffect, type ReactionFlyPayload} from './ReactionFlyEffect';
import {extractStickerSetInputFromMessage} from '../services/stickerPackService';
import {AnimatedStickerView} from './AnimatedStickerView';
import {
  getStickerDocFromMessage,
  isAnimatedStickerDocument,
} from '../services/stickerAnimationService';
import {
  isGifDocument,
  isGifSaved,
  saveGifToCollection,
  subscribeSavedGifsChanged,
} from '../services/gifService';
import {
  addTrackToProfile,
  buildProfileTrackFromMessage,
  isTrackInProfile,
  removeTrackFromProfile,
  subscribeProfileMusic,
} from '../services/profileMusicService';
import {MusicEqualizer} from './MusicEqualizer';
import {StarGiftMedia} from './StarGiftMedia';
import {resolveBotUsernameById} from '../services/inlineBotService';

const replyPreviewCache = new Map<string, ChatMessage>();

interface MessageBubbleProps {
  message: ChatMessage;
  chatKind?: 'private' | 'group' | 'channel' | 'saved' | 'bot';
  showSenderName?: boolean;
  peerTitle?: string;
  replyToMessage?: ChatMessage;
  canDeleteEveryone?: boolean;
  isPinned?: boolean;
  canPin?: boolean;
  onReply?: (msg: ChatMessage) => void;
  onCopyLink?: (msg: ChatMessage) => void;
  onForward?: (msg: ChatMessage) => void;
  onSaveToFavorites?: (msg: ChatMessage) => void;
  onTogglePin?: (msg: ChatMessage, shouldPin: boolean) => void;
  onEdit?: (msg: ChatMessage) => void;
  onSelect?: (msg: ChatMessage) => void;
  onDelete?: (msg: ChatMessage) => void;
  onCallBack?: () => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onOpenContactChat?: (userId: string, name?: string) => void;
  onHashtagClick?: (hashtag: string) => void;
  onBotCommandClick?: (command: string) => void;
  onLinkLongPress?: (url: string, label?: string) => void;
  onOpenAvatar?: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: {left: number; top: number; width: number; height: number};
  }) => void;
  onOpenStickerPack?: (stickerset: Api.TypeInputStickerSet, msg: ChatMessage) => void;
  onOpenCustomEmoji?: (documentId: string) => void;
  onJumpToMessage?: (msgId: number) => void;
  onOpenStoryReply?: (peerId: string, storyId: number, fallbackName?: string) => void | Promise<void>;
  onPlayMusic?: (msg: ChatMessage) => void | Promise<void>;
  onOpenSenderProfile?: (senderId: string, senderName: string) => void;
  onOpenComments?: (msg: ChatMessage) => void;
  onViaBotClick?: (botUsername: string) => void;
  onSwitchInline?: (botUsername: string, query: string) => void;
  onOpenPhotoViewer?: (msg: ChatMessage, photoUrl: string) => void;
  albumPhotos?: ChatMessage[];
  onDownloadAlbum?: (photos: ChatMessage[]) => void;
  onCancelUpload?: (msg: ChatMessage) => void;
  glassBubble?: boolean;
  customOutBubbleClass?: string;
  customInBubbleClass?: string;
  onNotify?: (msg: string) => void;
}

export function renderClickableText(
  text: string,
  onUsernameClick?: (username: string) => void,
  onPhoneClick?: (phone: string) => void,
  rawMessage?: unknown,
  onHashtagClick?: (hashtag: string) => void,
  customEmojiEntities?: CustomEmojiEntityRef[],
  onOpenCustomEmoji?: (documentId: string) => void,
  onLinkLongPress?: (url: string, label?: string) => void,
  onBotCommandClick?: (command: string) => void
): React.ReactNode {
  return wrapRichText(text, {
    rawMessage,
    customEmojiEntities,
    onOpenCustomEmoji,
    onOpenUsername: onUsernameClick,
    onOpenPhone: onPhoneClick,
    onHashtagClick,
    onBotCommandClick,
    onLinkLongPress,
  });
}

function formatTime(unixSec: number, showSeconds?: boolean): string {
  return formatTimeWithPref(unixSec, showSeconds, 'ru-RU');
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function getReplySnippet(msg?: ChatMessage): string {
  if (!msg) return 'Сообщение';
  if (msg.serviceAction?.actionClass === 'MessageActionPinMessage') {
    const actorFromText = msg.serviceAction.text
      .replace(/\s+закрепил\(а\)\s+сообщение$/i, '')
      .trim();
    const actor = actorFromText || msg.senderName || 'Участник';
    return `${actor} Закреп...`;
  }
  if (msg.text) return msg.text;
  if (msg.media?.type === 'sticker') return 'Стикер';
  if (msg.media?.type === 'photo') return 'Фото';
  if (msg.media?.type === 'video') return msg.media.isRound ? 'Кружочек' : 'Видео';
  if (msg.media?.type === 'voice') return 'Голосовое сообщение';
  if (msg.media?.type === 'audio') {
    const performer = msg.media.performer?.trim();
    const title = msg.media.title?.trim();
    if (performer && title) return `${performer} — ${title}`;
    return title || 'Аудиозапись';
  }
  return msg.media?.fileName || 'Вложение';
}

const VOICE_BARS_COUNT = 32;

function buildFallbackWaveform(seed: number, count = VOICE_BARS_COUNT): number[] {
  const bars: number[] = [];
  let state = Math.abs(seed * 9301 + 49297) || 12345;
  for (let i = 0; i < count; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    const envelope = Math.sin((i / (count - 1)) * Math.PI);
    const val = Math.round(5 + ((state % 100) / 100) * 20 * (0.45 + 0.55 * envelope));
    bars.push(Math.max(4, Math.min(31, val)));
  }
  return bars;
}

export function getButtonStyleClass(style: NativeButtonStyle): string {
  switch (style) {
    case 'success':
      return 'tg-kb-btn tg-kb-btn-success';
    case 'danger':
      return 'tg-kb-btn tg-kb-btn-danger';
    case 'primary':
      return 'tg-kb-btn tg-kb-btn-primary';
    default:
      return 'tg-kb-btn tg-kb-btn-default';
  }
}

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^(https?:\/\/|tg:\/\/)/i.test(trimmed)) return trimmed;
  return null;
}

function openExternalUrlSafely(url: string): void {
  const safe = getSafeExternalUrl(url);
  if (!safe) return;
  if (isTelegramInternalUrl(safe) && tryOpenTelegramLinkGlobally(safe)) {
    return;
  }
  openExternalLink(safe);
}

const WallpaperServiceCard: React.FC<{
  message: ChatMessage;
  text: string;
  wallpaperId?: string;
  cssBackground?: string;
}> = ({message, text, wallpaperId, cssBackground}) => {
  const [imgUrl, setImgUrl] = useState<string | null>(() => {
    if (wallpaperId) {
      const cached =
        getCachedWallpaperImageUrl(wallpaperId) ??
        getCachedWallpaperImageUrl(`${wallpaperId}:t`);
      if (cached) return cached;
    }
    const chatWp = loadChatCloudWallpaper(message.chatId);
    if (chatWp?.imageUrl) return chatWp.imageUrl;
    return null;
  });

  useEffect(() => {
    if (imgUrl) return;
    let cancelled = false;
    const rawMsg = message.rawMessage as
      | {action?: {wallpaper?: Api.TypeWallPaper}}
      | undefined;
    const rawWp = rawMsg?.action?.wallpaper;
    const client = telegramService.getRawClient();
    if (rawWp && client) {
      void downloadWallpaperImageUrl(client, rawWp, true).then((url) => {
        if (!cancelled && url) setImgUrl(url);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [imgUrl, message.rawMessage]);

  const fallbackBg =
    cssBackground ||
    loadChatCloudWallpaper(message.chatId)?.cssBackground ||
    'linear-gradient(135deg, #3b82f6 0%, #6366f1 55%, #1e293b 100%)';

  return (
    <div className="my-2.5 flex justify-center px-3 animate-message-in">
      <div className="flex w-[228px] max-w-[82vw] flex-col items-center gap-3 rounded-[22px] border border-white/[0.12] bg-[rgba(22,25,31,0.72)] px-4 py-4 text-center shadow-[0_8px_24px_rgba(0,0,0,0.32)] backdrop-blur-md">
        <div
          className="flex h-[112px] w-[112px] shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-white/20 shadow-[0_6px_18px_rgba(0,0,0,0.35)]"
          style={imgUrl ? undefined : {background: fallbackBg}}
        >
          {imgUrl ? (
            <img
              src={imgUrl}
              alt="Обои чата"
              className="h-full w-full object-cover"
            />
          ) : (
            <Palette className="h-10 w-10 text-white/80 drop-shadow" />
          )}
        </div>
        <p className="text-[13.5px] font-medium leading-[1.32] text-white/95">
          {text}
        </p>
      </div>
    </div>
  );
};

const serviceChatPhotoCache = new Map<string, string>();

const ChatPhotoServiceCard: React.FC<{
  message: ChatMessage;
  text: string;
  actorId?: string;
  onOpenSenderProfile?: (senderId: string, senderName: string) => void;
  onOpenAvatar?: MessageBubbleProps['onOpenAvatar'];
}> = ({message, text, actorId, onOpenSenderProfile, onOpenAvatar}) => {
  const rawPhoto = (
    message.rawMessage as {action?: {photo?: Api.TypePhoto}} | undefined
  )?.action?.photo;
  const photoKey =
    rawPhoto instanceof Api.Photo && rawPhoto.id
      ? `chatphoto:${rawPhoto.id.toString()}`
      : `chatphoto:${message.chatId}:${message.id}`;

  const [photoUrl, setPhotoUrl] = useState<string | null>(() => {
    const cached = serviceChatPhotoCache.get(photoKey);
    if (cached) return cached;
    return extractStrippedThumbFromPhoto(rawPhoto);
  });

  useEffect(() => {
    const cached = serviceChatPhotoCache.get(photoKey);
    if (cached) {
      setPhotoUrl(cached);
      return;
    }
    if (!(rawPhoto instanceof Api.Photo)) return;
    let cancelled = false;
    const stripped = extractStrippedThumbFromPhoto(rawPhoto);
    if (stripped) setPhotoUrl(stripped);

    const client = telegramService.getRawClient();
    if (!client) return;

    void client
      .downloadMedia(new Api.MessageMediaPhoto({photo: rawPhoto}), {})
      .then((res) => {
        if (cancelled || !res) return;
        const bytes =
          typeof res === 'string'
            ? null
            : res instanceof Uint8Array
              ? res
              : null;
        if (!bytes || bytes.length === 0) return;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blobUrl = URL.createObjectURL(new Blob([copy], {type: 'image/jpeg'}));
        serviceChatPhotoCache.set(photoKey, blobUrl);
        setPhotoUrl(blobUrl);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [photoKey, rawPhoto]);

  const canOpenActor = Boolean(
    actorId && !actorId.startsWith('-') && onOpenSenderProfile
  );
  const actorLabel =
    text.replace(/\s+обновил\(а\)\s+фото\s+(группы|канала|чата)$/i, '').trim() ||
    message.senderName ||
    'Участник';

  return (
    <div className="my-2.5 flex justify-center px-3 animate-message-in">
      <div className="flex w-[228px] max-w-[82vw] flex-col items-center gap-3 rounded-[22px] border border-white/[0.12] bg-[rgba(22,25,31,0.72)] px-4 py-4 text-center shadow-[0_8px_24px_rgba(0,0,0,0.32)] backdrop-blur-md">
        {canOpenActor ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              hapticSelection();
              onOpenSenderProfile?.(actorId!, actorLabel);
            }}
            className="text-[13.5px] font-medium leading-[1.32] text-white/95 transition-opacity hover:opacity-85 active:opacity-70 cursor-pointer"
          >
            {text}
          </button>
        ) : (
          <p className="text-[13.5px] font-medium leading-[1.32] text-white/95">
            {text}
          </p>
        )}

        <button
          type="button"
          disabled={!photoUrl || !onOpenAvatar}
          onClick={(e) => {
            if (!photoUrl || !onOpenAvatar) return;
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            onOpenAvatar({
              entityId: message.chatId,
              title: text,
              imageUrl: photoUrl,
              originRect: {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
              },
            });
          }}
          className={`flex h-[112px] w-[112px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-white/20 shadow-[0_6px_18px_rgba(0,0,0,0.35)] transition-transform ${
            photoUrl && onOpenAvatar ? 'cursor-pointer active:scale-95' : 'cursor-default'
          }`}
        >
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={text}
              className="h-full w-full object-cover"
            />
          ) : (
            <Avatar id={message.chatId} title={text} fill showStatus={false} />
          )}
        </button>
      </div>
    </div>
  );
};

export const MessageBubble: React.FC<MessageBubbleProps> = React.memo(({
  message,
  chatKind,
  showSenderName,
  peerTitle,
  replyToMessage,
  canDeleteEveryone = false,
  isPinned = false,
  canPin = false,
  onReply,
  onCopyLink,
  onForward,
  onSaveToFavorites,
  onTogglePin,
  onEdit,
  onSelect,
  onDelete,
  onCallBack,
  onOpenUsername,
  onOpenPhone,
  onOpenContactChat,
  onHashtagClick,
  onBotCommandClick,
  onLinkLongPress,
  onOpenAvatar,
  onOpenStickerPack,
  onOpenCustomEmoji,
  onJumpToMessage,
  onOpenStoryReply,
  onPlayMusic,
  onOpenSenderProfile,
  onOpenComments,
  onViaBotClick,
  onSwitchInline,
  onOpenPhotoViewer,
  albumPhotos,
  onDownloadAlbum,
  onCancelUpload,
  glassBubble = false,
  customOutBubbleClass = '',
  customInBubbleClass = '',
  onNotify,
}) => {
  const [resolvedViaBotUsername, setResolvedViaBotUsername] = useState<string | null>(
    () => message.viaBotUsername || null
  );
  const [effectEmoticon, setEffectEmoticon] = useState<string | null>(() =>
    message.effectId ? (resolveMessageEffectEmoticon(message.effectId) ?? '✨') : null
  );
  const [effectBurstKey, setEffectBurstKey] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const effectBurstDoneRef = useRef(() => setEffectBurstKey(0));

  useEffect(() => {
    if (!message.effectId) {
      setEffectEmoticon(null);
      return;
    }
    const sync = () => {
      setEffectEmoticon(resolveMessageEffectEmoticon(message.effectId) ?? '✨');
    };
    sync();
    return subscribeMessageEffects(sync);
  }, [message.effectId]);

  useEffect(() => {
    if (!message.effectId || message.id <= 0 || message.isDeleted) return;
    const key = `${message.chatId}:${message.id}:${message.effectId}`;
    if (!shouldAutoPlayMessageEffect(key, message.date)) return;
    const raf = window.requestAnimationFrame(() => {
      setEffectBurstKey(Date.now());
    });
    return () => window.cancelAnimationFrame(raf);
  }, [message.chatId, message.id, message.effectId, message.date, message.isDeleted]);

  const handleReplayMessageEffect = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    hapticSelection();
    setEffectBurstKey(Date.now());
  }, []);

  const renderMessageEffectBadge = (compact = false) => {
    if (!message.effectId || !effectEmoticon || message.isDeleted) return null;
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={handleReplayMessageEffect}
        title="Эффект сообщения — нажмите, чтобы повторить"
        aria-label={`Повторить эффект ${effectEmoticon}`}
        className={`tap-bounce inline-flex items-center justify-center rounded-full border border-[#A78BFA]/35 bg-[#A78BFA]/15 transition-colors hover:bg-[#A78BFA]/28 cursor-pointer ${
          compact ? 'h-4 px-1 text-[10px] leading-none' : 'h-4.5 px-1.5 text-[11px] leading-none'
        }`}
      >
        <span>{effectEmoticon}</span>
      </button>
    );
  };

  useEffect(() => {
    if (message.viaBotUsername) {
      setResolvedViaBotUsername(message.viaBotUsername);
      return;
    }
    if (!message.viaBotId) {
      setResolvedViaBotUsername(null);
      return;
    }
    let cancelled = false;
    void resolveBotUsernameById(message.viaBotId).then((username) => {
      if (!cancelled && username) {
        setResolvedViaBotUsername(username);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [message.viaBotId, message.viaBotUsername]);

  const renderViaBotHeader = (extraClass = 'mb-0.5') => {
    if (!resolvedViaBotUsername) return null;
    const handleClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (onViaBotClick) {
        onViaBotClick(resolvedViaBotUsername);
      } else {
        onOpenUsername?.(resolvedViaBotUsername);
      }
    };
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={handleClick}
        className={`${extraClass} block max-w-full truncate text-left text-[11px] font-medium text-[#7DD3FC]/95 hover:underline cursor-pointer`}
      >
        через @{resolvedViaBotUsername}
      </button>
    );
  };
  const [downloading, setDownloading] = useState(false);
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const showSeconds = useShowTimeSeconds();
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [giftDetailOpen, setGiftDetailOpen] = useState(false);
  const [confirmSellGift, setConfirmSellGift] = useState(false);
  const [convertingGift, setConvertingGift] = useState(false);
  const [giftConvertedLocal, setGiftConvertedLocal] = useState(false);
  const [resolvedConvertStars, setResolvedConvertStars] = useState<number | null>(null);
  const [resolvedGiftIsUnique, setResolvedGiftIsUnique] = useState(false);
  const [loadingGiftMeta, setLoadingGiftMeta] = useState(false);

  const closeGiftDetail = useCallback(() => {
    setGiftDetailOpen(false);
    setConfirmSellGift(false);
  }, []);

  useEffect(() => {
    if (!giftDetailOpen) return;
    const svc = message.serviceAction;
    if (!svc) return;
    const isStarGiftAction =
      svc.actionClass === 'MessageActionStarGift' || Boolean(svc.giftInfo);
    if (!isStarGiftAction) return;
    const info = svc.giftInfo;
    if (
      message.out ||
      info?.isUnique ||
      resolvedGiftIsUnique ||
      info?.converted ||
      giftConvertedLocal ||
      message.id <= 0 ||
      (chatKind !== 'private' && chatKind !== 'bot')
    ) {
      return;
    }
    if (typeof info?.convertStars === 'number' && info.convertStars > 0) {
      return;
    }
    if (resolvedConvertStars !== null) return;

    const client = telegramService.getRawClient();
    if (!client) return;

    let cancelled = false;
    setLoadingGiftMeta(true);
    void (async () => {
      try {
        const peer = await resolveInputPeerForChat(message.chatId);
        if (cancelled || !peer) return;
        const fetched = await client.getMessages(peer, {ids: [message.id]});
        const rawMsg: unknown = fetched?.[0];
        if (cancelled || !(rawMsg instanceof Api.MessageService)) return;
        if (rawMsg.action instanceof Api.MessageActionStarGiftUnique) {
          setResolvedGiftIsUnique(true);
          return;
        }
        if (rawMsg.action instanceof Api.MessageActionStarGift) {
          if (rawMsg.action.converted) {
            setGiftConvertedLocal(true);
          }
          const rawGift = rawMsg.action.gift as
            | {convertStars?: {toString?: () => string}}
            | undefined;
          const cs =
            Number(
              rawMsg.action.convertStars?.toString?.() ??
                rawGift?.convertStars?.toString?.() ??
                0
            ) || 0;
          setResolvedConvertStars(cs);
        }
      } catch {
        // Keep existing cached metadata on transient fetch errors
      } finally {
        if (!cancelled) setLoadingGiftMeta(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    giftDetailOpen,
    message.serviceAction,
    message.out,
    message.id,
    message.chatId,
    chatKind,
    giftConvertedLocal,
    resolvedConvertStars,
    resolvedGiftIsUnique,
  ]);

  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioSnap, setAudioSnap] = useState<AudioPlayerSnapshot>(() =>
    audioPlayer.getSnapshot()
  );

  const [stickerMedia, setStickerMedia] = useState<{url: string; mimeType: string} | null>(
    null
  );
  const [stickerFailed, setStickerFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [readReceiptLoading, setReadReceiptLoading] = useState(false);
  const [privateReadDate, setPrivateReadDate] = useState<Date | null | undefined>(
    undefined
  );
  const [groupReaders, setGroupReaders] = useState<ReadParticipantInfo[] | null>(
    null
  );
  const [readersExpanded, setReadersExpanded] = useState(false);
  const [menuPlacement, setMenuPlacement] = useState<{
    style: React.CSSProperties;
    openUp: boolean;
  } | null>(null);
  const [loadingBtnKey, setLoadingBtnKey] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const bubbleAnchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef<number>(0);

  const openContextMenu = useCallback(() => {
    try {
      window.getSelection?.()?.removeAllRanges?.();
    } catch {
      // ignore
    }
    openedAtRef.current = Date.now();
    setMenuOpen(true);
  }, []);

  const closeContextMenu = useCallback((force = false) => {
    if (!force && Date.now() - openedAtRef.current < 420) {
      return;
    }
    setMenuOpen(false);
  }, []);

  const [replySwipeX, setReplySwipeX] = useState(0);
  const [isSwipingReply, setIsSwipingReply] = useState(false);
  const replyStartXRef = useRef<number | null>(null);
  const replyStartYRef = useRef<number | null>(null);
  const replyPointerIdRef = useRef<number | null>(null);
  const replyLockedRef = useRef<boolean | null>(null);
  const replyHapticDoneRef = useRef(false);
  const replySwipeXRef = useRef(0);
  replySwipeXRef.current = replySwipeX;

  const [reactions, setReactions] = useState<ParsedReaction[]>(
    () => message.parsedReactions ?? []
  );
  const [pulseState, setPulseState] = useState<{emoticon: string | null; key: number}>({
    emoticon: null,
    key: 0,
  });
  const [flyEffect, setFlyEffect] = useState<ReactionFlyPayload | null>(null);
  const flySeqRef = useRef(0);
  const reactionBarRef = useRef<HTMLDivElement | null>(null);
  const prevReactionsRef = useRef<ParsedReaction[]>(message.parsedReactions ?? []);
  const reactionsRef = useRef<ParsedReaction[]>(reactions);
  reactionsRef.current = reactions;
  const [reactionViewerTarget, setReactionViewerTarget] = useState<ParsedReaction | null>(null);
  const [paidModalTarget, setPaidModalTarget] = useState<ParsedReaction | null>(null);
  const paidSendingRef = useRef(false);
  const [reactionViewers, setReactionViewers] = useState<ReactionUserEntry[]>([]);
  const [loadingReactionViewers, setLoadingReactionViewers] = useState(false);
  const [fetchedReplyMsg, setFetchedReplyMsg] = useState<ChatMessage | null>(null);
  const lastTapRef = useRef<number>(0);
  const lastDoubleTapAtRef = useRef<number>(0);
  const stickerTapTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const suppressSingleTapUntilRef = useRef<number>(0);
  const hasActionsRef = useRef<boolean>(false);

  const clearSingleTapTimer = useCallback(() => {
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (stickerTapTimerRef.current !== null) {
        window.clearTimeout(stickerTapTimerRef.current);
      }
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const incoming = message.parsedReactions ?? [];
    const prev = prevReactionsRef.current;
    // Проигрываем анимацию и пульсацию при получении новой реакции (UpdateMessageReactions)
    for (const r of incoming) {
      const old = prev.find((p) => isSameReactionEmoji(p.emoticon, r.emoticon));
      if (!old || r.count > old.count) {
        setPulseState((s) => ({emoticon: r.emoticon, key: s.key + 1}));
        break;
      }
    }
    prevReactionsRef.current = incoming;
    setReactions(incoming);
  }, [message.parsedReactions]);

  // Lazily fetch original reply message if it's not in the currently loaded chat history
  useEffect(() => {
    if (!message.replyToMsgId || replyToMessage) {
      setFetchedReplyMsg(null);
      return;
    }
    const cacheKey = `${message.chatId}:${message.replyToMsgId}`;
    if (replyPreviewCache.has(cacheKey)) {
      setFetchedReplyMsg(replyPreviewCache.get(cacheKey) ?? null);
      return;
    }
    let cancelled = false;
    void telegramService
      .getMessagesByIds(message.chatId, [message.replyToMsgId])
      .then((list) => {
        const found = list[0] ?? null;
        if (found) {
          replyPreviewCache.set(cacheKey, found);
        }
        if (!cancelled) setFetchedReplyMsg(found);
      })
      .catch(() => {
        if (!cancelled) setFetchedReplyMsg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [message.chatId, message.replyToMsgId, replyToMessage]);

  const resolvedReplyMessage = replyToMessage ?? fetchedReplyMsg ?? undefined;

  const handleFlyComplete = useCallback((id: number) => {
    setFlyEffect((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const launchReactionFly = useCallback(
    (
      emoticon: string,
      sourceRect?: DOMRect,
      startPoint?: {x: number; y: number}
    ) => {
      const anchor = reactionBarRef.current ?? bubbleAnchorRef.current;
      if (!anchor) return;
      const targetRect = anchor.getBoundingClientRect();
      const endX = reactionBarRef.current
        ? targetRect.left + Math.min(36, Math.max(16, targetRect.width * 0.25))
        : message.out
          ? targetRect.right - 34
          : targetRect.left + 34;
      const endY = reactionBarRef.current
        ? targetRect.top + targetRect.height / 2
        : targetRect.bottom - 6;

      const startX = startPoint
        ? startPoint.x
        : sourceRect
          ? sourceRect.left + sourceRect.width / 2
          : targetRect.left + targetRect.width / 2;
      const startY = startPoint
        ? startPoint.y
        : sourceRect
          ? sourceRect.top + sourceRect.height / 2
          : Math.max(80, targetRect.top - 28);

      flySeqRef.current += 1;
      setFlyEffect({
        id: flySeqRef.current,
        emoticon,
        startRect: {x: startX, y: startY},
        endRect: {x: endX, y: endY},
      });
    },
    [message.out]
  );

  const handleSendPaidStars = useCallback(
    async (
      count: number,
      anonymous?: boolean,
      options?: {sourceRect?: DOMRect}
    ): Promise<{ok: boolean; error?: string}> => {
      if (message.isDeleted || message.id <= 0) {
        return {ok: false, error: 'Пост недоступен'};
      }
      const prevReactions = reactionsRef.current;
      const myUserId = telegramService.getMyId() ?? undefined;
      const nextList = applyOptimisticPaidReaction(prevReactions, count, myUserId);
      reactionsRef.current = nextList;
      prevReactionsRef.current = nextList;
      setReactions(nextList);
      setPulseState((s) => ({emoticon: PAID_REACTION_KEY, key: s.key + 1}));
      if (options?.sourceRect) {
        launchReactionFly('⭐', options.sourceRect);
      }

      const res = await telegramService.sendPaidReaction(
        message.chatId,
        message.id,
        count,
        anonymous
      );
      if (!res.ok) {
        reactionsRef.current = prevReactions;
        prevReactionsRef.current = prevReactions;
        setReactions(prevReactions);
        onNotify?.(res.error || 'Не удалось отправить звёзды');
        return res;
      }
      onNotify?.(count === 1 ? 'Отправлена 1 звезда' : `Отправлено звёзд: ${count}`);
      return {ok: true};
    },
    [message.isDeleted, message.id, message.chatId, launchReactionFly, onNotify]
  );

  const handleToggleReaction = useCallback(
    async (
      emoticon: string,
      options?: {
        sourceRect?: DOMRect;
        startPoint?: {x: number; y: number};
        animateFly?: boolean;
      }
    ) => {
      if (message.isDeleted || message.id <= 0) return;
      if (emoticon === PAID_REACTION_KEY) {
        if (paidSendingRef.current) return;
        paidSendingRef.current = true;
        hapticSelection();
        try {
          await handleSendPaidStars(1, undefined, {sourceRect: options?.sourceRect});
        } finally {
          window.setTimeout(() => {
            paidSendingRef.current = false;
          }, 260);
        }
        return;
      }
      hapticSelection();
      const prevReactions = reactionsRef.current;
      const myUserId = telegramService.getMyId() ?? undefined;
      const {nextList, wasChosen} = applyOptimisticReaction(
        prevReactions,
        emoticon,
        myUserId
      );
      reactionsRef.current = nextList;
      prevReactionsRef.current = nextList;
      setReactions(nextList);

      if (!wasChosen) {
        setPulseState((s) => ({emoticon, key: s.key + 1}));
        if (options?.animateFly) {
          launchReactionFly(emoticon, options.sourceRect, options.startPoint);
        }
      }

      const res = await telegramService.toggleMessageReactionDetailed(
        message.chatId,
        message.id,
        emoticon,
        wasChosen
      );
      if (!res.ok) {
        reactionsRef.current = prevReactions;
        prevReactionsRef.current = prevReactions;
        setReactions(prevReactions);
        if (res.error) {
          onNotify?.(res.error);
        }
      }
    },
    [message.isDeleted, message.id, message.chatId, launchReactionFly, handleSendPaidStars, onNotify]
  );

  const fireDoubleTapReaction = useCallback(
    (clientX: number, clientY: number) => {
      const now = Date.now();
      if (now - lastDoubleTapAtRef.current < 380) return;
      lastDoubleTapAtRef.current = now;
      lastTapRef.current = 0;
      clearSingleTapTimer();
      suppressSingleTapUntilRef.current = now + 380;
      if (stickerTapTimerRef.current !== null) {
        window.clearTimeout(stickerTapTimerRef.current);
        stickerTapTimerRef.current = null;
      }
      const quickEmoji = getDefaultDoubleTapReaction();
      void handleToggleReaction(quickEmoji, {
        animateFly: true,
        startPoint:
          clientX > 0 || clientY > 0 ? {x: clientX, y: clientY} : undefined,
      });
    },
    [handleToggleReaction, clearSingleTapTimer]
  );

  const handleOpenReactionViewers = useCallback(
    (emoticon: string, reaction: ParsedReaction) => {
      if (message.id <= 0) return;
      if (emoticon === PAID_REACTION_KEY || reaction.isPaid) {
        setPaidModalTarget(reaction);
        return;
      }
      // Если обычную реакцию поставил только один пользователь — список не открываем
      if (reaction.count <= 1) return;
      const client = telegramService.getRawClient();
      if (!client) return;
      setReactionViewerTarget(reaction);
      setReactionViewers([]);
      setLoadingReactionViewers(true);
      void (async () => {
        try {
          const peer = await resolveInputPeerForChat(message.chatId);
          if (!peer) {
            setReactionViewers([]);
            return;
          }
          const list = await fetchReactionUsers(client, peer, message.id, emoticon);
          setReactionViewers(list);
        } catch {
          setReactionViewers([]);
        } finally {
          setLoadingReactionViewers(false);
        }
      })();
    },
    [message.chatId, message.id]
  );

  const handleMessageTap = useCallback(
    (e: React.MouseEvent) => {
      if (menuOpen || message.isDeleted || message.id <= 0) return;
      const now = Date.now();
      if (now < suppressSingleTapUntilRef.current) return;
      if (Math.abs(replySwipeXRef.current) > 8) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.(
          'button, a, input, textarea, [data-no-double-tap], [data-link-long-press="true"]'
        )
      ) {
        return;
      }
      e.stopPropagation();
      if (now - lastTapRef.current < 260) {
        fireDoubleTapReaction(e.clientX, e.clientY);
        return;
      }
      lastTapRef.current = now;
      clearSingleTapTimer();
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        if (
          Date.now() >= suppressSingleTapUntilRef.current &&
          Math.abs(replySwipeXRef.current) <= 8 &&
          hasActionsRef.current
        ) {
          openContextMenu();
        }
      }, 240);
    },
    [
      menuOpen,
      message.isDeleted,
      message.id,
      fireDoubleTapReaction,
      clearSingleTapTimer,
      openContextMenu,
    ]
  );

  const handleMessageDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (menuOpen || message.isDeleted || message.id <= 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.(
          'button, a, input, textarea, [data-no-double-tap], [data-link-long-press="true"]'
        )
      ) {
        return;
      }
      e.stopPropagation();
      clearSingleTapTimer();
      fireDoubleTapReaction(e.clientX, e.clientY);
    },
    [menuOpen, message.isDeleted, message.id, clearSingleTapTimer, fireDoubleTapReaction]
  );

  const renderReplyQuote = (extraClass = '') => {
    if (message.replyToStory) {
      return (
        <StoryReplyCard
          storyReply={message.replyToStory}
          peerTitle={peerTitle}
          onOpenStory={onOpenStoryReply}
          className={extraClass}
        />
      );
    }
    if (!message.replyToMsgId) return null;
    const senderLabel =
      chatKind === 'saved'
        ? resolvedReplyMessage?.forwardedFrom ||
          (message.replyToSenderName && message.replyToSenderName !== 'Избранное'
            ? message.replyToSenderName
            : 'Вы')
        : (resolvedReplyMessage?.out ? 'Вы' : undefined) ||
          resolvedReplyMessage?.senderName ||
          message.replyToSenderName ||
          (resolvedReplyMessage ? peerTitle : undefined) ||
          'Ответ на сообщение';
    const snippetLabel =
      message.replyToQuoteText ||
      (resolvedReplyMessage ? getReplySnippet(resolvedReplyMessage) : 'Сообщение');
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (message.replyToMsgId) {
            hapticSelection();
            onJumpToMessage?.(message.replyToMsgId);
          }
        }}
        className={`luna-reply-quote group/rq relative mb-1 flex w-full max-w-full flex-col overflow-hidden rounded-[10px] py-1 pl-3 pr-2.5 text-left text-[11px] leading-[1.35] transition-all duration-150 active:scale-[0.985] cursor-pointer ${extraClass}`}
      >
        <span
          aria-hidden="true"
          className="luna-reply-quote-bar absolute bottom-1 left-1 top-1 w-[3px] rounded-full transition-transform duration-150 group-hover/rq:scale-y-105"
        />
        <span className="truncate font-semibold tracking-[0.005em] text-sky-300">{senderLabel}</span>
        <span className="truncate text-[#CBD5E1]">
          {resolvedReplyMessage?.customEmojiEntities?.length
            ? wrapRichText(snippetLabel, {
                customEmojiEntities: resolvedReplyMessage.customEmojiEntities,
                emojiSize: 15,
                animateCustomEmoji: false,
                disableInteractive: true,
              })
            : renderTextWithTgEmoji(snippetLabel, 'reply-snip-', 14)}
        </span>
      </button>
    );
  };

  const isOut = chatKind === 'saved' ? true : message.out;
  const isBotMessage = Boolean(message.senderIsBot || (!isOut && chatKind === 'bot'));
  const isEditedMessage = Boolean(
    message.editDate || (message.editHistory && message.editHistory.length > 0)
  );
  const isCurrentTrack = audioSnap.track?.key === `${message.chatId}:${message.id}`;
  const isTrackPlaying = isCurrentTrack && audioSnap.playing;
  const mediaType = message.media?.type;
  const isSticker = mediaType === 'sticker';
  const hasCopy = Boolean(message.text?.trim());
  const canForward = Boolean(onForward && canForwardMessage(message));
  const canEdit = Boolean(onEdit && message.out && !message.isDeleted && !isSticker);
  const canDelete = Boolean(onDelete && !message.isDeleted && (isOut || canDeleteEveryone));
  const isMusic = isMusicMessage(message);
  const canAddMusicToProfile = isMusic && !message.isDeleted && message.id > 0;
  const musicTrackId = canAddMusicToProfile
    ? message.media?.docId || `msg_${message.chatId}_${message.id}`
    : '';
  const myUserIdForMusic = canAddMusicToProfile ? telegramService.getMyId() || '' : '';
  const [musicInProfile, setMusicInProfile] = useState<boolean>(() =>
    myUserIdForMusic && musicTrackId ? isTrackInProfile(myUserIdForMusic, musicTrackId) : false
  );

  useEffect(() => {
    if (!canAddMusicToProfile || !myUserIdForMusic || !musicTrackId) return;
    setMusicInProfile(isTrackInProfile(myUserIdForMusic, musicTrackId));
    return subscribeProfileMusic(myUserIdForMusic, () => {
      setMusicInProfile(isTrackInProfile(myUserIdForMusic, musicTrackId));
    });
  }, [canAddMusicToProfile, myUserIdForMusic, musicTrackId]);

  const gifDocument = useMemo<Api.Document | null>(() => {
    if (message.isDeleted || message.id <= 0) return null;
    const raw = message.rawMessage;
    if (
      raw instanceof Api.Message &&
      raw.media instanceof Api.MessageMediaDocument &&
      raw.media.document instanceof Api.Document &&
      isGifDocument(raw.media.document)
    ) {
      return raw.media.document;
    }
    return null;
  }, [message.isDeleted, message.id, message.rawMessage]);
  const gifDocId = gifDocument ? gifDocument.id.toString() : '';
  const canToggleGif = Boolean(gifDocument);
  const [gifInSaved, setGifInSaved] = useState<boolean>(() =>
    gifDocId ? isGifSaved(gifDocId) : false
  );

  useEffect(() => {
    if (!gifDocId) return;
    setGifInSaved(isGifSaved(gifDocId));
    return subscribeSavedGifsChanged(() => {
      setGifInSaved(isGifSaved(gifDocId));
    });
  }, [gifDocId]);

  const canDownloadMedia = Boolean(
    message.hasDownloadableMedia &&
      !message.isDeleted &&
      message.rawMessage &&
      !isSticker
  );
  const canTogglePin = Boolean(
    canPin && onTogglePin && !message.isDeleted && message.id > 0
  );
  const canInspectMedia = Boolean(
    message.id > 0 &&
      !message.isDeleted &&
      message.media &&
      (message.media.type === 'photo' ||
        message.media.type === 'video' ||
        message.media.type === 'voice' ||
        message.media.isRound) &&
      !message.media.isVideoSticker &&
      !message.media.isAnimatedTgs
  );
  const canCopyLinkItem = Boolean(onCopyLink && message.id > 0);
  const canTranslateItem = Boolean(
    message.id > 0 && message.text && message.text.trim().length > 0 && !message.callAction
  );
  const canSelectItem = Boolean(onSelect && message.id > 0);

  const actionCount =
    (onReply ? 1 : 0) +
    (hasCopy ? 1 : 0) +
    (canCopyLinkItem ? 1 : 0) +
    (canTranslateItem ? 1 : 0) +
    (canForward ? 1 : 0) +
    (onSaveToFavorites ? 1 : 0) +
    (canDownloadMedia ? 1 : 0) +
    (canInspectMedia ? 1 : 0) +
    (canTogglePin ? 1 : 0) +
    (canAddMusicToProfile ? 1 : 0) +
    (canToggleGif ? 1 : 0) +
    (canEdit ? 1 : 0) +
    (canSelectItem ? 1 : 0) +
    (canDelete ? 1 : 0);

  const canShowReadReceipt =
    isOut &&
    !message.isDeleted &&
    message.id > 0 &&
    (chatKind === 'private' || chatKind === 'group');

  const computeMenuPlacement = useCallback(() => {
    const anchor = bubbleAnchorRef.current?.getBoundingClientRect();
    if (!anchor) return null;

    const vv = window.visualViewport;
    const vvLeft = vv?.offsetLeft ?? 0;
    const vvTop = vv?.offsetTop ?? 0;
    const vw = vv?.width ?? window.innerWidth;
    const vh = vv?.height ?? window.innerHeight;
    const edgePad = 10;
    const sideGap = 8;
    const verticalGap = 8;
    const composerReserve = 76;

    // Define safe vertical window strictly below chat header/pinned bar and strictly above composer
    const headerEl = document.querySelector<HTMLElement>('.luna-chat-header-shell');
    const composerEl = document.querySelector<HTMLElement>('.luna-chat-composer');
    const scrollEl = bubbleAnchorRef.current?.closest('.tg-scroll') as HTMLElement | null;
    const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
    const composerTop = composerEl ? composerEl.getBoundingClientRect().top : 0;
    const scrollRect = scrollEl?.getBoundingClientRect();

    let safeTop = Math.max(
      vvTop + edgePad,
      headerBottom > vvTop && headerBottom < vvTop + vh * 0.4
        ? headerBottom + verticalGap
        : vvTop + 60
    );
    let safeBottom = Math.min(
      vvTop + vh - edgePad,
      composerTop > safeTop + 120 && composerTop <= vvTop + vh
        ? composerTop - verticalGap
        : vvTop + vh - composerReserve
    );
    if (scrollRect && scrollRect.height > 160) {
      safeTop = Math.max(safeTop, Math.min(scrollRect.top + verticalGap, safeBottom - 120));
      safeBottom = Math.min(safeBottom, Math.max(scrollRect.bottom - verticalGap, safeTop + 120));
    }
    const safeHeight = Math.max(120, safeBottom - safeTop);

    const preferredMenuW = canShowReadReceipt ? 248 : 228;
    const minSideMenuW = 176;
    const maxViewportW = Math.max(176, vw - edgePad * 2);
    const reactionBarH = !message.isDeleted && message.id > 0 ? 52 : 0;
    const receiptExtraH = canShowReadReceipt ? (readersExpanded ? 176 : 44) : 0;
    const rowH = vw < 768 ? 40 : 36;
    const estimatedH = Math.max(1, actionCount) * rowH + 16 + receiptExtraH + reactionBarH;
    const measuredH = popoverRef.current?.offsetHeight || estimatedH;

    const spaceRight = Math.max(0, vvLeft + vw - anchor.right - edgePad - sideGap);
    const spaceLeft = Math.max(0, anchor.left - vvLeft - edgePad - sideGap);
    const spaceAbove = Math.max(0, anchor.top - safeTop - verticalGap);
    const spaceBelow = Math.max(0, safeBottom - anchor.bottom - verticalGap);
    const maxAllowedH = safeHeight;

    // 1) Preferred Telegram-style SIDE placement — strictly beside the message/photo without overlapping
    const trySide = (side: 'left' | 'right'): {left: number; width: number} | null => {
      const avail = side === 'right' ? spaceRight : spaceLeft;
      if (avail < minSideMenuW) return null;
      const width = Math.min(preferredMenuW, avail, maxViewportW);
      const left =
        side === 'right'
          ? anchor.right + sideGap
          : anchor.left - sideGap - width;
      return {left, width};
    };

    const sidePlacement = isOut
      ? trySide('left') ?? trySide('right')
      : trySide('right') ?? trySide('left');

    if (sidePlacement) {
      const isRightSide = sidePlacement.left > anchor.right - 1;
      const clampedH = Math.min(measuredH, maxAllowedH);
      const anchorCenterY = anchor.top + anchor.height / 2;
      const preferUp = anchorCenterY > safeTop + safeHeight * 0.55;
      let top = preferUp ? anchor.bottom - clampedH : anchor.top;
      top = Math.max(safeTop, Math.min(top, safeBottom - clampedH));

      return {
        openUp: preferUp,
        style: {
          position: 'fixed',
          left: sidePlacement.left,
          top,
          width: sidePlacement.width,
          maxHeight: maxAllowedH,
          overflowY: 'auto',
          zIndex: 80,
          transformOrigin: `${preferUp ? 'bottom' : 'top'} ${isRightSide ? 'left' : 'right'}`,
        } satisfies React.CSSProperties,
      };
    }

    // 2) Fallback for full-width photos/messages: neatly ABOVE or BELOW inside [safeTop, safeBottom]
    const fallbackW = Math.min(Math.max(preferredMenuW, 224), maxViewportW);
    let left = isOut ? anchor.right - fallbackW : anchor.left;
    left = Math.max(vvLeft + edgePad, Math.min(left, vvLeft + vw - fallbackW - edgePad));
    const clampedH = Math.min(measuredH, safeHeight);

    if (spaceBelow >= clampedH) {
      const top = Math.max(safeTop, Math.min(anchor.bottom + verticalGap, safeBottom - clampedH));
      return {
        openUp: false,
        style: {
          position: 'fixed',
          left,
          top,
          width: fallbackW,
          maxHeight: safeHeight,
          overflowY: 'auto',
          zIndex: 80,
          transformOrigin: isOut ? 'top right' : 'top left',
        } satisfies React.CSSProperties,
      };
    }

    if (spaceAbove >= clampedH) {
      const top = Math.max(safeTop, anchor.top - verticalGap - clampedH);
      return {
        openUp: true,
        style: {
          position: 'fixed',
          left,
          top,
          width: fallbackW,
          maxHeight: safeHeight,
          overflowY: 'auto',
          zIndex: 80,
          transformOrigin: isOut ? 'bottom right' : 'bottom left',
        } satisfies React.CSSProperties,
      };
    }

    // 3) Tall photo/message filling most of the screen: anchor neatly against the lower portion
    // of the bubble while staying 100% strictly inside [safeTop, safeBottom] (never covering composer/header)
    const idealTop =
      spaceAbove >= spaceBelow
        ? anchor.top + Math.max(0, anchor.height * 0.25) - clampedH * 0.35
        : anchor.bottom - clampedH * 0.45;
    const clampedTop = Math.max(safeTop, Math.min(idealTop, safeBottom - clampedH));

    return {
      openUp: clampedTop + clampedH / 2 < anchor.top + anchor.height / 2,
      style: {
        position: 'fixed',
        left,
        top: clampedTop,
        width: fallbackW,
        maxHeight: safeHeight,
        overflowY: 'auto',
        zIndex: 80,
        transformOrigin: isOut ? 'center right' : 'center left',
      } satisfies React.CSSProperties,
    };
  }, [actionCount, canShowReadReceipt, isOut, message.id, message.isDeleted, readersExpanded]);

  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuPlacement(null);
      setReadersExpanded(false);
      return;
    }
    const next = computeMenuPlacement();
    if (next) setMenuPlacement(next);
    const raf = window.requestAnimationFrame(() => {
      const refined = computeMenuPlacement();
      if (refined) setMenuPlacement(refined);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    menuOpen,
    computeMenuPlacement,
    readersExpanded,
    readReceiptLoading,
    privateReadDate,
    groupReaders,
  ]);

  // On-demand MTProto read receipts lookup strictly when the context menu opens
  useEffect(() => {
    if (!menuOpen || !canShowReadReceipt || !message.isRead) {
      if (!menuOpen) {
        setReadReceiptLoading(false);
      }
      return;
    }
    const client = telegramService.getRawClient();
    if (!client) return;

    let cancelled = false;
    setReadReceiptLoading(true);

    void (async () => {
      const peer = await resolveInputPeerForChat(message.chatId);
      if (cancelled || !peer) {
        if (!cancelled) setReadReceiptLoading(false);
        return;
      }
      if (chatKind === 'private') {
        const readDate = await fetchPrivateReadDate(client, peer, message.id);
        if (!cancelled) {
          setPrivateReadDate(readDate);
          setReadReceiptLoading(false);
        }
      } else if (chatKind === 'group') {
        const list = await fetchGroupReadParticipants(client, peer, message.id);
        if (!cancelled) {
          setGroupReaders(list);
          setReadReceiptLoading(false);
        }
      } else if (!cancelled) {
        setReadReceiptLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [menuOpen, canShowReadReceipt, chatKind, message.chatId, message.id, message.isRead]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeContextMenu(true);
    };
    const onResize = () => {
      const next = computeMenuPlacement();
      if (next) setMenuPlacement(next);
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, [menuOpen, closeContextMenu, computeMenuPlacement]);

  const isGif = Boolean(gifDocument);
  const isPhoto = mediaType === 'photo' && !isGif;
  const isAudio = mediaType === 'audio' || mediaType === 'voice';
  const isVoice = mediaType === 'voice';
  const videoInfo = useMemo(() => {
    if (isGif) return null;
    if (message.rawMessage instanceof Api.Message) {
      const parsed = getMessageVideoInfo(message.rawMessage);
      if (parsed) return parsed;
    }
    if (mediaType === 'video') {
      return {
        isVideo: true,
        isRoundVideo: Boolean(message.media?.isRound),
        duration: message.media?.duration ?? 0,
        width: message.media?.width || 640,
        height: message.media?.height || 360,
        mimeType: message.media?.mimeType || 'video/mp4',
        size: message.media?.size ?? 0,
      };
    }
    return null;
  }, [isGif, mediaType, message.media, message.rawMessage]);
  const isVideo = Boolean(videoInfo);
  const isRoundVideo = Boolean(videoInfo?.isRoundVideo);
  const isApk = isApkDocument(message.media);
  const trackKey = `${message.chatId}:${message.id}`;

  const voiceTranscription = useVoiceTranscription(
    message.chatId,
    isVoice ? message.id : -1
  );

  const [translation, setTranslation] = useState<TranslationEntry | undefined>(() =>
    message.id > 0 && message.text ? getMessageTranslation(message.chatId, message.id) : undefined
  );

  useEffect(() => {
    if (message.id <= 0 || !message.text) {
      setTranslation(undefined);
      return;
    }
    setTranslation(getMessageTranslation(message.chatId, message.id));
    return subscribeMessageTranslation(message.chatId, message.id, (next) => {
      setTranslation(next);
    });
  }, [message.chatId, message.id, message.text]);

  const canTranslateMsg = Boolean(
    message.id > 0 && message.text && message.text.trim().length > 0 && !message.callAction
  );

  const handleCtxTranslate = useCallback(() => {
    if (!canTranslateMsg || !message.text) return;
    if (translation && translation.visible && translation.text && !translation.error) {
      toggleMessageTranslationVisibility(message.chatId, message.id);
      return;
    }
    void translateSingleMessage(message.chatId, message.id, message.text);
  }, [canTranslateMsg, message.chatId, message.id, message.text, translation]);

  const stickerDoc = useMemo(
    () => (isSticker ? getStickerDocFromMessage(message.rawMessage) : null),
    [isSticker, message.rawMessage]
  );
  const isAnimatedSticker = Boolean(
    isSticker && stickerDoc && isAnimatedStickerDocument(stickerDoc)
  );

  // Automatically load sticker media (preferring cached DataURL for Anti-Delete).
  // For TGS/WEBM animated stickers, AnimatedStickerView handles full cached playback
  // directly so we skip redundant WebP thumb / duplicate video downloads.
  useEffect(() => {
    if (!isSticker) return;
    const cachedUrl =
      message.cachedMediaUrl || getCachedMessageMediaDataUrl(message.chatId, message.id);
    if (cachedUrl) {
      setStickerMedia({
        url: cachedUrl,
        mimeType: message.cachedMediaMimeType || message.media?.mimeType || 'image/webp',
      });
      setStickerFailed(false);
    } else {
      setStickerMedia(null);
      setStickerFailed(false);
    }
    if (isAnimatedSticker) return;
    let cancelled = false;
    telegramService.downloadStickerMessageUrl(message).then((res) => {
      if (cancelled) return;
      if (res) {
        setStickerMedia(res);
        setStickerFailed(false);
      } else if (!cachedUrl && message.rawMessage) {
        setStickerFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isSticker,
    isAnimatedSticker,
    message.chatId,
    message.id,
    message.cachedMediaUrl,
    Boolean(message.rawMessage),
  ]);

  // Compute instant zero-network stripped JPEG thumbnail for Telegram photos
  const photoStrippedThumb = useMemo(() => {
    if (!isPhoto || !message.rawMessage) return null;
    if (!(message.rawMessage instanceof Api.Message)) return null;
    return extractStrippedPhotoThumb(message.rawMessage);
  }, [isPhoto, message.rawMessage]);

  // Automatically load photo media inline (preferring synchronous memory/data caches, then IndexedDB)
  useEffect(() => {
    if (!isPhoto) return;
    const cachedUrl =
      message.cachedMediaUrl ||
      telegramService.getCachedMessageMediaUrl(message) ||
      getCachedMessageMediaDataUrl(message.chatId, message.id) ||
      message.localPreviewUrl;
    if (cachedUrl) {
      setPhotoUrl(cachedUrl);
      setPhotoFailed(false);
    } else {
      setPhotoUrl(null);
      setPhotoFailed(false);
    }
    if (cachedUrl && cachedUrl === telegramService.getCachedMessageMediaUrl(message)) {
      return;
    }
    let cancelled = false;
    telegramService.getMessageMediaUrl(message).then((res) => {
      if (cancelled) return;
      if (res) {
        setPhotoUrl(res.url);
        setPhotoFailed(false);
      } else if (!cachedUrl && message.rawMessage) {
        setPhotoFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isPhoto,
    message.chatId,
    message.id,
    message.cachedMediaUrl,
    message.localPreviewUrl,
    Boolean(message.rawMessage),
  ]);

  // Subscribe to global audio player only for audio/voice messages
  useEffect(() => {
    if (!isAudio) return;
    const myKey = `${message.chatId}:${message.id}`;
    setAudioSnap(audioPlayer.getSnapshot());
    return audioPlayer.subscribe((next) => {
      setAudioSnap((prev) => {
        const involvesMe =
          prev.track?.key === myKey ||
          next.track?.key === myKey ||
          prev.loadingKey === myKey ||
          next.loadingKey === myKey;
        return involvesMe ? next : prev;
      });
    });
  }, [isAudio, message.chatId, message.id]);

  // Lazy-load Telegram album cover for music messages (with cache lookup)
  const [audioCoverUrl, setAudioCoverUrl] = useState<string | null>(() => {
    if (!isAudio || isVoice) return null;
    const docId = message.media?.docId;
    return docId ? telegramService.getCachedAudioCoverUrl(docId) ?? null : null;
  });
  const [audioCoverFailed, setAudioCoverFailed] = useState(false);

  useEffect(() => {
    setAudioCoverFailed(false);
    if (!isAudio || isVoice || !message.rawMessage) {
      setAudioCoverUrl(null);
      return;
    }
    const docId = message.media?.docId;
    if (docId) {
      const cached = telegramService.getCachedAudioCoverUrl(docId);
      if (cached) {
        setAudioCoverUrl(cached);
        return;
      }
      if (cached === null) {
        setAudioCoverUrl(null);
        return;
      }
    }
    let cancelled = false;
    void telegramService
      .getAudioCoverUrl(message, {priority: 'normal'})
      .then((url) => {
        if (!cancelled && url) {
          setAudioCoverUrl(url);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAudio, isVoice, message.chatId, message.id, message.media?.docId, message.rawMessage]);

  const voiceWaveform = useMemo(() => {
    if (!isVoice) return [];
    const raw = message.media?.waveform;
    if (raw && raw.length > 0) {
      return resampleWaveform(raw, VOICE_BARS_COUNT);
    }
    return buildFallbackWaveform(message.id, VOICE_BARS_COUNT);
  }, [isVoice, message.media?.waveform, message.id]);

  const handleDownload = async () => {
    if (!message.hasDownloadableMedia || downloading) return;
    setDownloading(true);
    try {
      const res = await telegramService.triggerDownload(message);
      onNotify?.(res.message);
    } finally {
      setDownloading(false);
    }
  };

  const handlePlayAudio = async () => {
    if (loadingAudio || !message.rawMessage) return;

    if (audioSnap.track?.key === trackKey) {
      audioPlayer.togglePlayPause();
      return;
    }

    if (!isVoice && isMusicMessage(message)) {
      if (onPlayMusic) {
        await onPlayMusic(message);
        return;
      }
      await audioPlayer.playMusicItem(buildMusicPlaylistItem(message), {
        sourceType: 'chat',
        chatId: message.chatId,
      });
      return;
    }

    setLoadingAudio(true);
    try {
      const url = await telegramService.createOwnedMediaUrl(message);
      if (url) {
        await audioPlayer.playTrack({
          key: trackKey,
          title: 'Голосовое сообщение',
          performer: message.senderName || '',
          url,
          duration: message.media?.duration || 0,
          isVoice: true,
          waveform: message.media?.waveform,
          ownsUrl: false,
        });
      } else {
        onNotify?.('Не удалось загрузить голосовое сообщение');
      }
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleWaveformSeek = async (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (isCurrentTrack) {
      audioPlayer.seekToFraction(fraction);
    } else {
      audioPlayer.setPendingSeekFraction(fraction);
      await handlePlayAudio();
    }
  };

  const hasActions =
    !message.isDeleted &&
    Boolean(
      message.id > 0 ||
        onReply ||
        hasCopy ||
        onForward ||
        onSaveToFavorites ||
        canDownloadMedia ||
        canTogglePin ||
        canAddMusicToProfile ||
        canToggleGif ||
        canEdit ||
        canDelete
    );
  hasActionsRef.current = hasActions;

  const handleCopyText = async () => {
    const txt = message.text?.trim();
    if (!txt) return;
    hapticSelection();
    try {
      await navigator.clipboard.writeText(txt);
      onNotify?.('Текст скопирован');
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        ta.remove();
        onNotify?.('Текст скопирован');
      } catch {
        onNotify?.('Не удалось скопировать текст');
      }
    }
  };

  const handleInlineButtonClick = async (btn: InlineButton, btnKey: string) => {
    if (loadingBtnKey) return;

    if (btn.type === 'callback') {
      if (!btn.data) return;
      const client = telegramService.getRawClient();
      if (!client) {
        onNotify?.('Нет подключения к Telegram');
        return;
      }
      setLoadingBtnKey(btnKey);
      try {
        const res = await pressCallbackButton(client, message.chatId, message.id, btn.data);
        if (!res) {
          onNotify?.('Не удалось обработать нажатие кнопки');
          return;
        }
        if (res.message) {
          onNotify?.(res.message);
        }
        if (res.url) {
          openExternalUrlSafely(res.url);
        }
      } finally {
        setLoadingBtnKey((curr) => (curr === btnKey ? null : curr));
      }
      return;
    }

    if (btn.type === 'webApp') {
      const botId = chatKind === 'bot' ? message.chatId : message.senderId || message.chatId;
      const launched = openMiniAppGlobally({
        botId,
        peerId: message.chatId,
        url: btn.url,
        buttonText: btn.text,
        mode: btn.simpleWebView ? 'simple' : 'webview',
      });
      if (!launched && btn.url) {
        openExternalUrlSafely(btn.url);
      }
      return;
    }

    if (btn.type === 'url') {
      if (btn.url) {
        openExternalUrlSafely(btn.url);
      }
      return;
    }

    if (btn.type === 'switchInline') {
      const q = btn.query?.trim() || '';
      const targetBot = resolvedViaBotUsername || (message.senderIsBot ? message.senderName : '');
      if (onSwitchInline && resolvedViaBotUsername) {
        onSwitchInline(resolvedViaBotUsername, q);
      } else if (onViaBotClick && resolvedViaBotUsername) {
        onViaBotClick(resolvedViaBotUsername);
      } else {
        onNotify?.(
          q
            ? `Inline-запрос${targetBot ? ` (${targetBot})` : ''}: ${q}`
            : 'Откройте поиск для inline-запроса'
        );
      }
      return;
    }

    if (btn.type === 'unsupported') {
      onNotify?.('Этот тип кнопки пока не поддерживается');
    }
  };

  const renderInlineKeyboard = () => {
    const markup = message.replyMarkup;
    if (!markup || markup.type !== 'inline' || markup.rows.length === 0) {
      return null;
    }
    return (
      <div className="mt-1 flex w-full flex-col gap-[4px]">
        {markup.rows.map((row, rIdx) => (
          <div key={`row-${rIdx}`} className="flex w-full items-center gap-[4px]">
            {row.map((btn, bIdx) => {
              const btnKey = `${rIdx}-${bIdx}`;
              const isBusy = loadingBtnKey === btnKey;
              const styleCls = getButtonStyleClass(btn.style);
              const showArrow = btn.type === 'url' || btn.type === 'webApp';
              const safeUrl = btn.type === 'url' ? getSafeExternalUrl(btn.url) : null;

              if (safeUrl) {
                return (
                  <a
                    key={btnKey}
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={btn.text}
                    className={styleCls}
                  >
                    <span className="truncate">{btn.text}</span>
                    <ArrowUpRight className="pointer-events-none absolute right-[4px] top-[4px] h-[11px] w-[11px] opacity-75" />
                  </a>
                );
              }

              return (
                <button
                  key={btnKey}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleInlineButtonClick(btn, btnKey)}
                  title={btn.text}
                  className={styleCls}
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  ) : (
                    <>
                      <span className="truncate">{btn.text}</span>
                      {showArrow && (
                        <ArrowUpRight className="pointer-events-none absolute right-[4px] top-[4px] h-[11px] w-[11px] opacity-75" />
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  const handleContextMenuTrigger = useCallback(
    (e: React.MouseEvent) => {
      if (!hasActions) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-link-long-press="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
      // Ignore synthetic Android contextmenu fired while holding or right after opening
      if (menuOpen) {
        return;
      }
      openContextMenu();
    },
    [hasActions, menuOpen, openContextMenu]
  );

  const longPress = useLongPress(
    () => {
      clearSingleTapTimer();
      suppressSingleTapUntilRef.current = Date.now() + 600;
      if (onSelect && !menuOpen) {
        onSelect(message);
        return;
      }
      if (hasActions && !menuOpen) {
        openContextMenu();
      }
    },
    {delayMs: 340, moveThresholdPx: 18, haptic: true}
  );

  const handleBubblePointerDown = (e: React.PointerEvent) => {
    if (menuOpen) return;
    const targetEl = e.target as HTMLElement | null;
    const isOnLink = Boolean(targetEl?.closest?.('[data-link-long-press="true"]'));
    if (hasActions && !isOnLink) longPress.handlers.onPointerDown(e);
    if (
      !onReply ||
      message.isDeleted ||
      e.pointerType === 'mouse' ||
      (typeof window !== 'undefined' && e.clientX >= window.innerWidth - 40)
    ) {
      return;
    }
    replyPointerIdRef.current = e.pointerId;
    replyStartXRef.current = e.clientX;
    replyStartYRef.current = e.clientY;
    replyLockedRef.current = null;
    replyHapticDoneRef.current = false;
  };

  const handleBubblePointerMove = (e: React.PointerEvent) => {
    if (hasActions) longPress.handlers.onPointerMove(e);
    if (
      replyPointerIdRef.current !== e.pointerId ||
      replyStartXRef.current === null ||
      replyStartYRef.current === null
    ) {
      return;
    }
    const dx = e.clientX - replyStartXRef.current;
    const dy = e.clientY - replyStartYRef.current;

    if (replyLockedRef.current === null) {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        clearSingleTapTimer();
        suppressSingleTapUntilRef.current = Date.now() + 400;
        replyLockedRef.current = true;
        setIsSwipingReply(true);
      } else {
        replyLockedRef.current = false;
        return;
      }
    }
    if (!replyLockedRef.current) return;

    const clamped = Math.max(-76, Math.min(0, dx));
    setReplySwipeX(clamped);
    if (clamped <= -55 && !replyHapticDoneRef.current) {
      replyHapticDoneRef.current = true;
      triggerHaptic('medium');
    } else if (clamped > -55 && replyHapticDoneRef.current) {
      replyHapticDoneRef.current = false;
    }
  };

  const handleBubblePointerUp = (e: React.PointerEvent) => {
    if (hasActions) longPress.handlers.onPointerUp(e);
    const shouldReply =
      replyPointerIdRef.current === e.pointerId &&
      replyLockedRef.current === true &&
      replySwipeXRef.current <= -55;
    replyPointerIdRef.current = null;
    replyStartXRef.current = null;
    replyStartYRef.current = null;
    replyLockedRef.current = null;
    replyHapticDoneRef.current = false;
    setIsSwipingReply(false);
    setReplySwipeX(0);
    if (shouldReply && onReply) {
      onReply(message);
    }
  };

  const handleBubblePointerCancel = () => {
    if (hasActions) longPress.handlers.onPointerCancel();
    replyPointerIdRef.current = null;
    replyStartXRef.current = null;
    replyStartYRef.current = null;
    replyLockedRef.current = null;
    replyHapticDoneRef.current = false;
    setIsSwipingReply(false);
    setReplySwipeX(0);
  };

  const renderActionMenu = () => {
    if (!hasActions) return null;
    return (
      <div ref={menuRef} className="desktop-only-action-dots relative hidden shrink-0 self-center md:block">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (menuOpen) {
              closeContextMenu(true);
            } else {
              openContextMenu();
            }
          }}
          title="Действия с сообщением"
          aria-label="Действия с сообщением"
          className={`flex h-7 w-7 items-center justify-center rounded-xl text-[#9CA3AF] transition-opacity md:hover:bg-white/[0.08] md:hover:text-[#F3F4F6] cursor-pointer ${
            menuOpen ? 'opacity-100 bg-white/[0.08] text-[#F3F4F6]' : 'opacity-0 md:group-hover:opacity-100'
          }`}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const selectedReactionEmoticons = useMemo(
    () => reactions.filter((r) => r.chosen).map((r) => r.emoticon),
    [reactions]
  );

  const handleToggleReadersExpanded = useCallback(() => {
    setReadersExpanded((v) => !v);
  }, []);

  const handleCtxSelectReaction = useCallback(
    (emoticon: string, sourceRect?: DOMRect) => {
      closeContextMenu(true);
      void handleToggleReaction(emoticon, {sourceRect, animateFly: true});
    },
    [closeContextMenu, handleToggleReaction]
  );

  const handleCtxReply = useCallback(() => {
    onReply?.(message);
  }, [onReply, message]);

  const handleCtxForward = useCallback(() => {
    onForward?.(message);
  }, [onForward, message]);

  const handleCtxSaveToFavorites = useCallback(() => {
    onSaveToFavorites?.(message);
  }, [onSaveToFavorites, message]);

  const handleCtxDownload = useCallback(() => {
    void handleDownload();
  }, [handleDownload]);

  const handleCtxDownloadAll = useCallback(() => {
    if (!albumPhotos || albumPhotos.length <= 1 || !onDownloadAlbum) return;
    onDownloadAlbum(albumPhotos);
  }, [albumPhotos, onDownloadAlbum]);

  const handleCtxTogglePin = useCallback(() => {
    onTogglePin?.(message, !isPinned);
  }, [onTogglePin, message, isPinned]);

  const handleCtxToggleProfileMusic = useCallback(async () => {
    const myId = telegramService.getMyId();
    if (!myId) {
      onNotify?.('Нет подключения к аккаунту');
      return;
    }
    const client = telegramService.getRawClient();
    const item = buildProfileTrackFromMessage(message);
    try {
      if (isTrackInProfile(myId, item.id)) {
        await removeTrackFromProfile(client, myId, item);
        onNotify?.('Трек убран из профиля');
      } else {
        await addTrackToProfile(client, myId, item);
        onNotify?.('Трек добавлен в профиль');
      }
    } catch (err: unknown) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Ошибка синхронизации с Telegram'
      );
    }
  }, [message, onNotify]);

  const handleCtxToggleGif = useCallback(async () => {
    if (!gifDocument) return;
    const client = telegramService.getRawClient();
    if (!client) {
      onNotify?.('Нет подключения к аккаунту');
      return;
    }
    const unsave = isGifSaved(gifDocument.id.toString());
    try {
      await saveGifToCollection(client, gifDocument, unsave);
      onNotify?.(unsave ? 'GIF удалена из сохранённых' : 'GIF сохранена');
    } catch {
      onNotify?.('Не удалось обновить список GIF');
    }
  }, [gifDocument, onNotify]);

  const handleCtxEdit = useCallback(() => {
    onEdit?.(message);
  }, [onEdit, message]);

  const handleCtxSelect = useCallback(() => {
    onSelect?.(message);
  }, [onSelect, message]);

  const handleCtxDelete = useCallback(() => {
    onDelete?.(message);
  }, [onDelete, message]);

  const renderContextPopover = () => {
    if ((!menuOpen || !menuPlacement) && !inspectorOpen) return null;
    return (
      <>
        {menuOpen && menuPlacement && (
          <MessageContextMenu
            open={menuOpen}
            openedAtRef={openedAtRef}
            popoverRef={popoverRef}
            style={menuPlacement.style}
            canShowReactions={!message.isDeleted && message.id > 0}
            chatId={message.chatId}
            selectedEmoticons={selectedReactionEmoticons}
            onSelectReaction={handleCtxSelectReaction}
            canShowReadReceipt={canShowReadReceipt}
            isRead={Boolean(message.isRead)}
            chatKind={chatKind}
            readReceiptLoading={readReceiptLoading}
            privateReadDate={privateReadDate}
            groupReaders={groupReaders}
            readersExpanded={readersExpanded}
            showSeconds={showSeconds}
            onToggleReadersExpanded={handleToggleReadersExpanded}
            canReply={Boolean(onReply)}
            canCopy={hasCopy}
            canCopyLink={Boolean(onCopyLink && message.id > 0)}
            canForward={canForward}
            canSaveToFavorites={Boolean(onSaveToFavorites)}
            canDownloadMedia={canDownloadMedia}
            downloading={downloading}
            canTogglePin={canTogglePin}
            isPinned={isPinned}
            canAddMusicToProfile={canAddMusicToProfile}
            musicInProfile={musicInProfile}
            canToggleGif={canToggleGif}
            isGifInSaved={gifInSaved}
            canTranslate={canTranslateMsg}
            isTranslated={Boolean(translation?.visible && translation?.text && !translation?.error)}
            translating={Boolean(translation?.loading)}
            canEdit={canEdit}
            canSelect={Boolean(onSelect) && message.id > 0}
            canInspect={canInspectMedia}
            canDelete={canDelete}
            onClose={closeContextMenu}
            onReply={handleCtxReply}
            onCopy={handleCopyText}
            onCopyLink={onCopyLink ? () => onCopyLink(message) : undefined}
            onForward={handleCtxForward}
            onSaveToFavorites={handleCtxSaveToFavorites}
            onDownload={handleCtxDownload}
            albumCount={albumPhotos && albumPhotos.length > 1 ? albumPhotos.length : undefined}
            onDownloadAll={
              albumPhotos && albumPhotos.length > 1 && onDownloadAlbum
                ? handleCtxDownloadAll
                : undefined
            }
            onTogglePin={handleCtxTogglePin}
            onToggleProfileMusic={() => {
              void handleCtxToggleProfileMusic();
            }}
            onToggleGif={() => {
              void handleCtxToggleGif();
            }}
            onTranslate={handleCtxTranslate}
            onEdit={handleCtxEdit}
            onSelect={handleCtxSelect}
            onInspect={() => setInspectorOpen(true)}
            onDelete={handleCtxDelete}
          />
        )}
        {inspectorOpen && (
          <MetadataInspectorModal
            open={inspectorOpen}
            message={message}
            onClose={() => setInspectorOpen(false)}
            onNotify={onNotify}
          />
        )}
      </>
    );
  };

  // Floating Dark Liquid Glass phone call history card:
  // - Luna call: small drawn crescent moon badge
  // - Telegram call: NO moon, drawn Telegram paper-plane icon synced with Telegram history
  if (message.callAction) {
    const isLunaCall = Boolean(message.callAction.isLuna);
    const info = formatPhoneCallMessage(
      {
        date: message.date,
        out: message.out,
        action: {
          duration: message.callAction.duration,
          video: message.callAction.video,
          reason: {className: message.callAction.reasonClassName},
        },
      },
      showSeconds
    );
    const isDeclined =
      message.callAction.reasonClassName === 'PhoneCallDiscardReasonBusy';

    const iconEl = isDeclined ? (
      <PhoneOff className="h-[18px] w-[18px] shrink-0 text-[#ef4444]" />
    ) : info.isMissed ? (
      <PhoneMissed className="h-[18px] w-[18px] shrink-0 text-[#ef4444]" />
    ) : message.out ? (
      <PhoneOutgoing className="h-[18px] w-[18px] shrink-0 text-[rgba(255,255,255,0.88)]" />
    ) : (
      <PhoneIncoming className="h-[18px] w-[18px] shrink-0 text-[rgba(255,255,255,0.88)]" />
    );

    const sourceBadgeEl = isLunaCall ? (
      <span
        aria-label="Вызов через Luna"
        className="flex h-[17px] w-[17px] items-center justify-center rounded-full border border-[rgba(253,230,138,0.45)] bg-[#14121d] shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-[10px] w-[10px]"
          fill="none"
        >
          <path
            d="M20.354 15.354A9 9 0 0 1 8.646 3.646 9.003 9.003 0 0 0 12 21a9.003 9.003 0 0 0 8.354-5.646Z"
            fill="#FDE68A"
          />
        </svg>
      </span>
    ) : (
      <span
        aria-label="Звонок Telegram"
        className="flex h-[17px] w-[17px] items-center justify-center rounded-full border border-[rgba(56,189,248,0.45)] bg-[#0b1f33] shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-[10px] w-[10px] -translate-x-[0.5px]"
          fill="none"
        >
          <path
            d="M21.4 3.6L2.9 10.7c-.8.3-.8 1.5.1 1.7l4.6 1.5 1.8 5.6c.2.7 1.1.9 1.6.3l2.6-2.8 4.8 3.5c.6.4 1.5.1 1.6-.6l3-15.1c.2-.9-.7-1.6-1.6-1.2Zm-3.8 4.2-8.2 7.4-.3 3.2-1.2-3.8 9.7-6.8Z"
            fill="#38BDF8"
          />
        </svg>
      </span>
    );

    const cardTooltip = onCallBack
      ? isLunaCall
        ? 'Вызов через Luna — нажмите, чтобы перезвонить'
        : 'Звонок Telegram — нажмите, чтобы перезвонить'
      : info.title;

    return (
      <div className="my-1 flex justify-center animate-message-in">
        <button
          type="button"
          onClick={onCallBack}
          disabled={!onCallBack}
          title={cardTooltip}
          className={`flex min-w-[224px] max-w-[308px] items-center gap-3 rounded-[18px] border px-4 py-2.5 text-left shadow-[0_10px_28px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.22)] transition-[transform,background-color,border-color] duration-150 enabled:cursor-pointer enabled:hover:-translate-y-0.5 enabled:active:translate-y-0 enabled:active:scale-[0.98] ${
            isLunaCall
              ? 'border-[rgba(253,230,138,0.22)] bg-[rgba(12,11,18,0.82)] enabled:hover:border-[rgba(253,230,138,0.34)] enabled:hover:bg-[rgba(18,16,26,0.88)]'
              : 'border-[rgba(255,255,255,0.15)] bg-[rgba(8,10,14,0.8)] enabled:hover:border-[rgba(56,189,248,0.28)] enabled:hover:bg-[rgba(12,18,26,0.86)]'
          }`}
        >
          <span className="relative shrink-0">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-full border ${
                info.isMissed
                  ? 'border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)]'
                  : 'border-[rgba(255,255,255,0.14)] bg-[rgba(255,255,255,0.06)]'
              }`}
            >
              {iconEl}
            </span>
            <span className="absolute -bottom-0.5 -right-0.5">
              {sourceBadgeEl}
            </span>
          </span>

          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium leading-tight text-[#ffffff]">
              {info.title}
            </div>
            <div className="mt-0.5 truncate font-mono-num text-[11px] text-[rgba(255,255,255,0.65)]">
              {info.subtitle}
            </div>
          </div>
        </button>
      </div>
    );
  }

  // Centered glass pill for Telegram service events (pin, join, title change, gifts, topics, etc.)
  if (message.serviceAction) {
    const iconType = message.serviceAction.icon;
    const renderServiceIcon = () => {
      const cls = 'h-3.5 w-3.5 shrink-0 text-white/70';
      switch (iconType) {
        case 'pin':
          return <Pin className={`${cls} rotate-45`} />;
        case 'users':
          return <Users className={cls} />;
        case 'user-plus':
          return <UserPlus className={cls} />;
        case 'user-minus':
          return <UserMinus className={cls} />;
        case 'edit':
          return <Pencil className={cls} />;
        case 'photo':
          return <ImageIcon className={cls} />;
        case 'gift':
          return <Gift className={cls} />;
        case 'star':
          return <Star className="h-3.5 w-3.5 shrink-0 text-amber-300/90" />;
        case 'call':
          return <Phone className={cls} />;
        case 'shield':
          return <Shield className={cls} />;
        case 'trophy':
          return <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-300/90" />;
        case 'timer':
          return <Timer className={cls} />;
        case 'theme':
          return <Palette className={cls} />;
        case 'topic':
          return <MessageSquarePlus className={cls} />;
        default:
          return <Info className={cls} />;
      }
    };

    const giftInfo = message.serviceAction.giftInfo;
    const isClickableGift = Boolean(
      giftInfo ||
        message.serviceAction.actionClass === 'MessageActionStarGift' ||
        message.serviceAction.actionClass === 'MessageActionStarGiftUnique'
    );

    if (isClickableGift) {
      const displayGift = giftInfo ?? {
        title: 'Подарок Telegram',
        emoji: '🎁',
        stars: 0,
        fromName: isOut ? 'Вы' : message.senderName || peerTitle || 'Отправитель',
        toName: isOut ? peerTitle || 'Получатель' : 'Вы',
      };
      const giftDateLabel = (() => {
        try {
          return new Date(message.date * 1000).toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
        } catch {
          return '';
        }
      })();
      const modalBg =
        displayGift.isUnique && displayGift.backdropCenterColor && displayGift.backdropEdgeColor
          ? `radial-gradient(circle at 50% 35%, ${displayGift.backdropCenterColor} 0%, ${displayGift.backdropEdgeColor} 100%)`
          : undefined;

      return (
        <div className="my-2 flex justify-center px-3 animate-message-in">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setGiftDetailOpen(true);
            }}
            className="luna-service-gift-pill inline-flex max-w-[90%] items-center gap-2 rounded-2xl border border-amber-300/30 bg-[rgba(18,16,28,0.86)] px-3.5 py-2 text-left text-[12px] font-medium leading-snug text-white/95 shadow-[0_6px_22px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.14)] hover:border-amber-300/55 hover:bg-[rgba(26,22,40,0.92)] active:scale-[0.98] transition-all cursor-pointer"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
              {displayGift.stickerDocKey ? (
                <StarGiftMedia
                  docKey={displayGift.stickerDocKey}
                  isVideoSticker={displayGift.isVideoSticker}
                  isTgsSticker={displayGift.isTgsSticker}
                  alt={displayGift.title}
                  className="h-6 w-6 object-contain"
                />
              ) : (
                <Gift className="h-4 w-4 text-amber-300" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-white">
                {displayGift.isUnique && displayGift.num
                  ? `${displayGift.title} #${displayGift.num}`
                  : displayGift.title}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-white/65">
                {displayGift.stars > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-amber-300 font-medium">
                    <Sparkles className="h-3 w-3" />
                    {displayGift.stars} ★
                  </span>
                )}
                <span className="truncate">
                  {displayGift.description ? `«${displayGift.description}»` : 'Нажмите для деталей'}
                </span>
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
          </button>

          {giftDetailOpen &&
            createPortal(
              <div
                className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-backdrop-in"
                onClick={closeGiftDetail}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Детали подарка Telegram"
                  className="luna-gift-detail-modal glass-card relative w-full max-w-[330px] overflow-hidden rounded-3xl p-5 text-center shadow-[0_24px_64px_rgba(0,0,0,0.6)] animate-modal-in"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={closeGiftDetail}
                    aria-label="Закрыть"
                    className="absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>

                  <div
                    className="mx-auto flex h-28 w-28 items-center justify-center overflow-hidden rounded-3xl border border-white/15 bg-white/[0.06] shadow-[0_12px_32px_rgba(0,0,0,0.3)]"
                    style={modalBg ? {background: modalBg} : undefined}
                  >
                    {displayGift.stickerDocKey ? (
                      <StarGiftMedia
                        docKey={displayGift.stickerDocKey}
                        isVideoSticker={displayGift.isVideoSticker}
                        isTgsSticker={displayGift.isTgsSticker}
                        animateTgs
                        alt={displayGift.title}
                        className="h-24 w-24 object-contain"
                      />
                    ) : (
                      <Gift className="h-12 w-12 text-amber-300" />
                    )}
                  </div>

                  <h3 className="mt-3.5 text-[16px] font-semibold text-[#F3F4F6]">
                    {displayGift.isUnique && displayGift.num
                      ? `${displayGift.title} #${displayGift.num}`
                      : displayGift.title}
                  </h3>

                  {displayGift.description && (
                    <p className="mt-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-2 text-[12.5px] leading-relaxed text-white/85 break-words">
                      {displayGift.description}
                    </p>
                  )}

                  <div className="mt-4 space-y-1.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-white/55">
                        <Sparkles className="h-3 w-3 text-amber-300" />
                        Стоимость
                      </span>
                      <span className="font-mono-num font-semibold text-amber-300">
                        {displayGift.stars > 0
                          ? `${displayGift.stars} ★`
                          : displayGift.isUnique
                            ? 'Коллекционный'
                            : 'Подарок'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                      <span className="shrink-0 text-white/55">От кого</span>
                      <span className="truncate font-medium text-[#F3F4F6]">
                        {displayGift.nameHidden && !message.out
                          ? 'Скрытый отправитель'
                          : displayGift.fromName || 'Не указано'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                      <span className="shrink-0 text-white/55">Кому</span>
                      <span className="truncate font-medium text-[#F3F4F6]">
                        {displayGift.toName || 'Не указано'}
                      </span>
                    </div>

                    {displayGift.modelName && (
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                        <span className="text-white/55">Модель</span>
                        <span className="truncate text-[#F3F4F6]">{displayGift.modelName}</span>
                      </div>
                    )}

                    {displayGift.backdropName && (
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                        <span className="text-white/55">Фон</span>
                        <span className="truncate text-[#F3F4F6]">{displayGift.backdropName}</span>
                      </div>
                    )}

                    {giftDateLabel && (
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                        <span className="text-white/55">Дата</span>
                        <span className="text-[#F3F4F6]">{giftDateLabel}</span>
                      </div>
                    )}
                  </div>

                  {(() => {
                    const isUniqueGift = Boolean(displayGift.isUnique || resolvedGiftIsUnique);
                    const isConverted = Boolean(displayGift.converted || giftConvertedLocal);
                    const effectiveConvertStars =
                      typeof displayGift.convertStars === 'number' && displayGift.convertStars > 0
                        ? displayGift.convertStars
                        : resolvedConvertStars ?? 0;
                    const canSellGift =
                      !message.out &&
                      !isUniqueGift &&
                      !isConverted &&
                      (chatKind === 'private' || chatKind === 'bot') &&
                      message.id > 0 &&
                      effectiveConvertStars > 0;

                    const handleConfirmSellGift = async () => {
                      if (convertingGift) return;
                      const client = telegramService.getRawClient();
                      if (!client) {
                        onNotify?.('Нет подключения к Telegram');
                        return;
                      }
                      triggerHaptic('medium');
                      setConvertingGift(true);
                      try {
                        await convertStarGiftToStars(client, {
                          msgId: message.id,
                          chatPeerId: message.chatId,
                        });
                        setGiftConvertedLocal(true);
                        setConfirmSellGift(false);
                        onNotify?.(`Подарок обменян на ${effectiveConvertStars} ⭐`);
                      } catch (err) {
                        const rawErr = String(
                          (err as {errorMessage?: string; message?: string})?.errorMessage ||
                            (err as {message?: string})?.message ||
                            ''
                        );
                        if (rawErr.includes('STARGIFT_CONVERT_TOO_OLD')) {
                          onNotify?.('Срок обмена этого подарка на звёзды истёк');
                        } else if (rawErr.includes('STARGIFT_ALREADY_CONVERTED')) {
                          setGiftConvertedLocal(true);
                          setConfirmSellGift(false);
                          onNotify?.('Этот подарок уже обменян на звёзды');
                        } else {
                          onNotify?.(
                            err instanceof Error && err.message
                              ? err.message
                              : 'Не удалось обменять подарок на звёзды'
                          );
                        }
                      } finally {
                        setConvertingGift(false);
                      }
                    };

                    if (isConverted) {
                      return (
                        <div className="mt-3 flex h-9 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-[12px] font-medium text-white/55">
                          Подарок обменян на звёзды
                        </div>
                      );
                    }

                    if (loadingGiftMeta && !canSellGift) {
                      return (
                        <div className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-[12px] text-white/50">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
                          <span>Проверка обмена…</span>
                        </div>
                      );
                    }

                    if (!canSellGift) return null;

                    if (confirmSellGift) {
                      return (
                        <div className="mt-3 rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3 text-left">
                          <p className="text-center text-[12.5px] font-medium leading-snug text-amber-100">
                            Обменять подарок на {effectiveConvertStars} ⭐?
                          </p>
                          <p className="mt-1 text-center text-[11px] leading-snug text-amber-100/75">
                            Подарок будет удалён без возможности восстановления.
                          </p>
                          <div className="mt-2.5 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={convertingGift}
                              onClick={() => setConfirmSellGift(false)}
                              className="flex h-9 flex-1 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-[12.5px] font-medium text-white/85 hover:bg-white/[0.14] cursor-pointer disabled:opacity-50"
                            >
                              Отмена
                            </button>
                            <button
                              type="button"
                              disabled={convertingGift}
                              onClick={() => {
                                void handleConfirmSellGift();
                              }}
                              className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300/45 bg-amber-400/25 text-[12.5px] font-semibold text-amber-100 hover:bg-amber-400/35 cursor-pointer disabled:opacity-50"
                            >
                              {convertingGift ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <span>Продать</span>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setConfirmSellGift(true);
                        }}
                        className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl border border-amber-300/35 bg-amber-400/18 text-[13px] font-semibold text-amber-200 hover:bg-amber-400/26 active:scale-[0.98] cursor-pointer"
                      >
                        <Star className="h-4 w-4 text-amber-300" />
                        <span>Продать за {effectiveConvertStars} ⭐</span>
                      </button>
                    );
                  })()}

                  <button
                    type="button"
                    onClick={closeGiftDetail}
                    className="mt-2.5 flex h-10 w-full items-center justify-center rounded-2xl border border-white/20 bg-white/[0.12] text-[13px] font-medium text-white hover:bg-white/[0.18] active:scale-[0.98] cursor-pointer"
                  >
                    Закрыть
                  </button>
                </div>
              </div>,
              document.body
            )}
        </div>
      );
    }

    if (message.serviceAction.actionClass === 'MessageActionSetChatWallPaper') {
      return (
        <WallpaperServiceCard
          message={message}
          text={message.serviceAction.text}
          wallpaperId={message.serviceAction.wallpaperInfo?.wallpaperId}
          cssBackground={message.serviceAction.wallpaperInfo?.cssBackground}
        />
      );
    }

    if (message.serviceAction.actionClass === 'MessageActionChatEditPhoto') {
      return (
        <ChatPhotoServiceCard
          message={message}
          text={message.serviceAction.text}
          actorId={message.serviceAction.actorId || message.senderId}
          onOpenSenderProfile={onOpenSenderProfile}
          onOpenAvatar={onOpenAvatar}
        />
      );
    }

    const actionClass = message.serviceAction.actionClass;
    const isJoinOrUserAction =
      actionClass === 'MessageActionChatJoinedByLink' ||
      actionClass === 'MessageActionChatJoinedByRequest' ||
      actionClass === 'MessageActionContactSignUp' ||
      actionClass === 'MessageActionChatAddUser' ||
      actionClass === 'MessageActionChatDeleteUser';
    const rawTargetId = isJoinOrUserAction
      ? message.serviceAction.targetUserId ||
        message.serviceAction.actorId ||
        message.senderId
      : message.serviceAction.actorId || message.senderId;
    const clickableUserId =
      rawTargetId && !rawTargetId.startsWith('-') ? rawTargetId : undefined;
    const canOpenServiceUser = Boolean(clickableUserId && onOpenSenderProfile);
    const serviceActorLabel =
      message.senderName ||
      message.serviceAction.text
        .replace(
          /\s+(присоединился\(лась\)\s+по\s+ссылке|вступил\(а\)\s+по\s+заявке|присоединился\(лась\)\s+к\s+Telegram|покинул\(а\)\s+чат|закрепил\(а\)\s+сообщение|изменил\(а\)\s+.+|добавил\(а\)\s+.+|исключил\(а\)\s+.+)$/i,
          ''
        )
        .trim() ||
      'Участник';

    if (canOpenServiceUser) {
      return (
        <div className="my-1.5 flex justify-center px-3 animate-message-in">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              hapticSelection();
              onOpenSenderProfile?.(clickableUserId!, serviceActorLabel);
            }}
            className="inline-flex max-w-[88%] items-center gap-1.5 rounded-full border border-white/[0.1] bg-[rgba(12,12,16,0.78)] px-3 py-1 text-center text-[11.5px] font-medium leading-snug text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-all hover:bg-white/[0.14] hover:text-white active:scale-[0.98] cursor-pointer"
          >
            {renderServiceIcon()}
            <span className="break-words">{message.serviceAction.text}</span>
          </button>
        </div>
      );
    }

    return (
      <div className="my-1.5 flex justify-center px-3 animate-message-in">
        <div className="inline-flex max-w-[88%] items-center gap-1.5 rounded-full border border-white/[0.1] bg-[rgba(12,12,16,0.78)] px-3 py-1 text-center text-[11.5px] font-medium leading-snug text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {renderServiceIcon()}
          <span className="break-words">{message.serviceAction.text}</span>
        </div>
      </div>
    );
  }

  // Transparent 160x160 sticker render without purple/gray bubble frame
  if (isSticker) {
    const isVideoSticker = stickerMedia?.mimeType === 'video/webm';
    const showMsgAvatar = Boolean(showSenderName && !isOut && message.senderId);
    return (
      <div
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={handleBubblePointerUp}
        onPointerCancel={handleBubblePointerCancel}
        onClickCapture={(e) => {
          if (longPress.consumeLongPress()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={handleContextMenuTrigger}
        onClick={handleMessageTap}
        style={{touchAction: 'pan-y'}}
        className={`group touch-no-callout flex items-end gap-2 ${isOut ? 'justify-end' : 'justify-start'} animate-message-in`}
      >
        {showMsgAvatar && (
          onOpenSenderProfile ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
              }}
              aria-label={`Профиль ${message.senderName || 'Участник'}`}
              className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95"
            >
              <Avatar
                id={message.senderId!}
                title={message.senderName || 'Участник'}
                size="sm"
                priority="normal"
              />
            </button>
          ) : (
            <Avatar
              id={message.senderId!}
              title={message.senderName || 'Участник'}
              size="sm"
              priority="normal"
              onPreview={onOpenAvatar}
            />
          )
        )}
        <div className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
          {showSenderName && !isOut && message.senderName && (
            onOpenSenderProfile && message.senderId ? (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
                }}
                className="mb-1 text-left text-xs font-medium text-[#7DD3FC] hover:underline cursor-pointer"
              >
                {message.senderName}
              </button>
            ) : (
              <div className="mb-1 text-xs font-medium text-[#7DD3FC]">{message.senderName}</div>
            )
          )}
          {renderViaBotHeader('mb-1')}
          {renderReplyQuote('max-w-[200px]')}
          <div
            ref={bubbleAnchorRef}
            role={onOpenStickerPack ? 'button' : undefined}
            tabIndex={onOpenStickerPack ? 0 : undefined}
            aria-label={onOpenStickerPack ? 'Открыть набор стикеров' : undefined}
            onDoubleClick={handleMessageDoubleClick}
            onClick={(e) => {
              if (message.isDeleted || message.id <= 0) return;
              const now = Date.now();
              if (now - lastTapRef.current < 280) {
                e.stopPropagation();
                fireDoubleTapReaction(e.clientX, e.clientY);
                return;
              }
              lastTapRef.current = now;
              if (onOpenStickerPack) {
                e.stopPropagation();
                if (stickerTapTimerRef.current !== null) {
                  window.clearTimeout(stickerTapTimerRef.current);
                }
                stickerTapTimerRef.current = window.setTimeout(() => {
                  stickerTapTimerRef.current = null;
                  const stickerset = extractStickerSetInputFromMessage(message.rawMessage);
                  if (!stickerset) {
                    onNotify?.('Этот стикер не привязан к набору');
                    return;
                  }
                  hapticSelection();
                  onOpenStickerPack(stickerset, message);
                }, 260);
              }
            }}
            onKeyDown={
              onOpenStickerPack
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      const stickerset = extractStickerSetInputFromMessage(message.rawMessage);
                      if (!stickerset) {
                        onNotify?.('Этот стикер не привязан к набору');
                        return;
                      }
                      hapticSelection();
                      onOpenStickerPack(stickerset, message);
                    }
                  }
                : undefined
            }
            className={`relative flex h-[160px] w-[160px] items-center justify-center ${
              onOpenStickerPack ? 'cursor-pointer transition-transform active:scale-[0.96]' : ''
            } ${message.isDeleted ? 'rounded-xl border border-red-500/45 p-1' : ''}`}
          >
          {isAnimatedSticker && stickerDoc ? (
            <AnimatedStickerView
              document={stickerDoc}
              fallbackUrl={stickerMedia?.url ?? null}
              size={170}
              client={telegramService.getRawClient()}
              priority="high"
              alt="Стикер"
              className="h-full w-full"
            />
          ) : stickerMedia ? (
            isVideoSticker ? (
              <video
                src={stickerMedia.url}
                autoPlay
                loop
                muted
                playsInline
                className="h-full w-full object-contain"
              />
            ) : (
              <img
                src={stickerMedia.url}
                alt="Стикер"
                className="h-full w-full object-contain"
              />
            )
          ) : stickerFailed ? (
            <div className="glass-subcard flex h-full w-full items-center justify-center rounded-2xl text-xs text-[#9CA3AF] backdrop-blur-xl">
              Стикер
            </div>
          ) : (
            <div className="h-28 w-28 animate-pulse rounded-2xl bg-white/[0.06]" />
          )}

          <div
            onClick={
              canShowReadReceipt
                ? (e) => {
                    e.stopPropagation();
                    hapticSelection();
                    if (menuOpen) {
                      closeContextMenu(true);
                    } else {
                      openContextMenu();
                    }
                  }
                : undefined
            }
            role={canShowReadReceipt ? 'button' : undefined}
            aria-label={canShowReadReceipt ? 'Статус прочтения' : undefined}
            className={`absolute bottom-1 right-1 inline-flex flex-col items-end rounded-lg border border-white/[0.14] bg-black/72 px-1.5 py-0.5 leading-tight ${
              canShowReadReceipt ? 'cursor-pointer hover:bg-black/82' : ''
            }`}
          >
            <div className="inline-flex items-center gap-1">
              <span className="font-mono-num text-[10px] text-[#E5E7EB]">
                {formatTime(message.date, showSeconds)}
              </span>
              {isOut && (
                <span className="inline-flex items-center">
                  {message.isRead ? (
                    <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" />
                  ) : (
                    <Check className="h-3 w-3 text-white/70" />
                  )}
                </span>
              )}
            </div>
            {typeof message.views === 'number' && message.views > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-mono-num text-[10px] text-[#E5E7EB]/90"
                title={`${message.views.toLocaleString('ru-RU')} просмотров`}
              >
                <Eye className="h-2.5 w-2.5 shrink-0 opacity-80" />
                <span>{formatCompactCount(message.views)}</span>
              </span>
            )}
          </div>
        </div>
          {/* Reaction pills strictly outside sticker frame so they always stay visible */}
          {reactions.length > 0 && (
            <div className={`relative z-20 flex ${isOut ? 'justify-end' : 'justify-start'}`}>
              <MessageReactionPills
                reactions={reactions}
                isOutgoing={isOut}
                variant="floating"
                chatKind={chatKind}
                pulseEmoticon={pulseState.emoticon}
                pulseKey={pulseState.key}
                containerRef={reactionBarRef}
                onToggleReaction={(emoticon, sourceRect) => {
                  void handleToggleReaction(emoticon, {sourceRect});
                }}
                onLongPressReaction={(emoticon, reaction) => {
                  handleOpenReactionViewers(emoticon, reaction);
                }}
              />
            </div>
          )}
          {message.isDeleted && (
            <button
              type="button"
              onClick={() => {
                const when = message.deletedAt
                  ? formatTime(message.deletedAt, showSeconds)
                  : null;
                onNotify?.(
                  when ? `Сообщение удалено в ${when}` : 'Сообщение было удалено'
                );
              }}
              title={
                message.deletedAt
                  ? `Сообщение удалено в ${formatTime(message.deletedAt, showSeconds)}`
                  : 'Сообщение удалено'
              }
              aria-label="Удалённое сообщение"
              className="deleted-trash-badge"
            >
              <Trash2 />
              <span>Удалено</span>
            </button>
          )}
          {hasActions && (
            <div className="desktop-only-action-dots mt-0.5 hidden items-center gap-1 md:flex">{renderActionMenu()}</div>
          )}
        </div>
        {renderContextPopover()}
        <ReactionFlyEffect effect={flyEffect} onComplete={handleFlyComplete} />
      </div>
    );
  }

  // Frameless jumbo 1–3 custom/Unicode emoji message (no bubble, just like official Telegram)
  const jumboCount =
    !message.media &&
    !message.richMedia &&
    !message.serviceAction &&
    !message.forwardedFrom &&
    !message.replyToMsgId &&
    !message.replyToStory &&
    !message.isDeleted &&
    !message.callAction &&
    !message.replyMarkup &&
    message.text
      ? countJumboEmojis(message.text, message.customEmojiEntities)
      : 0;

  if (jumboCount > 0) {
    const emojiPx = jumboCount === 1 ? 68 : jumboCount === 2 ? 52 : 44;
    const showMsgAvatar = Boolean(showSenderName && !isOut && message.senderId);
    const hasCustom = Boolean(
      message.customEmojiEntities && message.customEmojiEntities.length > 0
    );

    return (
      <div
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={handleBubblePointerUp}
        onPointerCancel={handleBubblePointerCancel}
        onClickCapture={(e) => {
          if (longPress.consumeLongPress()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={handleContextMenuTrigger}
        onClick={handleMessageTap}
        style={{touchAction: 'pan-y'}}
        className={`group touch-no-callout flex items-end gap-2 ${
          isOut ? 'justify-end' : 'justify-start'
        } animate-message-in`}
      >
        {showMsgAvatar && (
          onOpenSenderProfile ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
              }}
              aria-label={`Профиль ${message.senderName || 'Участник'}`}
              className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95"
            >
              <Avatar
                id={message.senderId!}
                title={message.senderName || 'Участник'}
                size="sm"
                priority="normal"
              />
            </button>
          ) : (
            <Avatar
              id={message.senderId!}
              title={message.senderName || 'Участник'}
              size="sm"
              priority="normal"
              onPreview={onOpenAvatar}
            />
          )
        )}
        <div className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
          {showSenderName && !isOut && message.senderName && (
            <div className="mb-1 text-xs font-medium text-[#7DD3FC]">
              {message.senderName}
            </div>
          )}
          {renderViaBotHeader('mb-1')}
          <div
            ref={bubbleAnchorRef}
            onDoubleClick={handleMessageDoubleClick}
            onClick={handleMessageTap}
            className={`flex flex-wrap items-center gap-1.5 px-1 py-0.5 ${
              effectBurstKey > 0 ? 'luna-effect-bubble-pop' : ''
            }`}
          >
            {hasCustom ? (
              message.customEmojiEntities!.map((ce, idx) => (
                <AnimatedCustomEmoji
                  key={`${ce.documentId}-${idx}`}
                  documentId={ce.documentId}
                  fallback={message.text.slice(ce.offset, ce.offset + ce.length)}
                  size={emojiPx}
                  animate
                  priority="high"
                  onClick={onOpenCustomEmoji}
                />
              ))
            ) : (
              <span
                style={{fontSize: emojiPx, lineHeight: 1.1}}
                className="inline-flex items-center gap-1 select-none"
              >
                {renderTextWithTgEmoji(message.text.trim(), 'jumbo-msg-', emojiPx)}
              </span>
            )}
          </div>
          <div className="mt-0.5 inline-flex flex-col items-end rounded-lg border border-white/[0.12] bg-black/72 px-1.5 py-0.5 leading-tight">
            <div className="inline-flex items-center gap-1">
              {renderMessageEffectBadge(true)}
              <span className="font-mono-num text-[10px] text-[#E5E7EB]">
                {formatTime(message.date, showSeconds)}
              </span>
              {isOut && (
                <span className="inline-flex items-center">
                  {message.isRead ? (
                    <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" />
                  ) : (
                    <Check className="h-3 w-3 text-white/70" />
                  )}
                </span>
              )}
            </div>
            {typeof message.views === 'number' && message.views > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-mono-num text-[10px] text-[#E5E7EB]/90"
                title={`${message.views.toLocaleString('ru-RU')} просмотров`}
              >
                <Eye className="h-2.5 w-2.5 shrink-0 opacity-80" />
                <span>{formatCompactCount(message.views)}</span>
              </span>
            )}
          </div>
          {reactions.length > 0 && (
            <div className={`relative z-20 mt-1 flex ${isOut ? 'justify-end' : 'justify-start'}`}>
              <MessageReactionPills
                reactions={reactions}
                isOutgoing={isOut}
                variant="floating"
                chatKind={chatKind}
                pulseEmoticon={pulseState.emoticon}
                pulseKey={pulseState.key}
                containerRef={reactionBarRef}
                onToggleReaction={(emoticon, sourceRect) => {
                  void handleToggleReaction(emoticon, {sourceRect});
                }}
                onLongPressReaction={(emoticon, reaction) => {
                  handleOpenReactionViewers(emoticon, reaction);
                }}
              />
            </div>
          )}
          {hasActions && (
            <div className="desktop-only-action-dots mt-0.5 hidden items-center gap-1 md:flex">
              {renderActionMenu()}
            </div>
          )}
        </div>
        {renderContextPopover()}
        <ReactionFlyEffect effect={flyEffect} onComplete={handleFlyComplete} />
        {effectBurstKey > 0 && effectEmoticon && (
          <MessageEffectBurst
            triggerKey={effectBurstKey}
            emoticon={effectEmoticon}
            anchorEl={bubbleAnchorRef.current}
            onComplete={effectBurstDoneRef.current}
          />
        )}
      </div>
    );
  }

  // Frameless animated Telegram dice/game emoji (🎲 🎯 🏀 ⚽ 🎳 🎰) without bubble background
  if (
    message.richMedia?.kind === 'dice' &&
    !message.media &&
    !message.serviceAction &&
    !message.isDeleted &&
    !message.callAction &&
    !message.text
  ) {
    const showMsgAvatar = Boolean(showSenderName && !isOut && message.senderId);
    const diceMedia = message.richMedia;
    return (
      <div
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={handleBubblePointerUp}
        onPointerCancel={handleBubblePointerCancel}
        onClickCapture={(e) => {
          if (longPress.consumeLongPress()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={handleContextMenuTrigger}
        onClick={handleMessageTap}
        style={{touchAction: 'pan-y'}}
        className={`group touch-no-callout flex items-end gap-2 ${
          isOut ? 'justify-end' : 'justify-start'
        } animate-message-in`}
      >
        {showMsgAvatar && (
          onOpenSenderProfile ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
              }}
              aria-label={`Профиль ${message.senderName || 'Участник'}`}
              className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95"
            >
              <Avatar
                id={message.senderId!}
                title={message.senderName || 'Участник'}
                size="sm"
                priority="normal"
              />
            </button>
          ) : (
            <Avatar
              id={message.senderId!}
              title={message.senderName || 'Участник'}
              size="sm"
              priority="normal"
              onPreview={onOpenAvatar}
            />
          )
        )}
        <div className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
          {showSenderName && !isOut && message.senderName && (
            <div className="mb-1 text-xs font-medium text-[#7DD3FC]">
              {message.senderName}
            </div>
          )}
          {renderViaBotHeader('mb-1')}
          <div
            ref={bubbleAnchorRef}
            onDoubleClick={handleMessageDoubleClick}
            className="relative flex items-center justify-center"
          >
            <DiceMessage
              chatId={message.chatId}
              messageId={message.id}
              emoticon={diceMedia.emoticon || '🎲'}
              value={diceMedia.value}
              date={message.date}
              size={150}
              onNotify={onNotify}
            />
          </div>
          <div className="mt-0.5 inline-flex flex-col items-end rounded-lg border border-white/[0.12] bg-black/72 px-1.5 py-0.5 leading-tight">
            <div className="inline-flex items-center gap-1">
              <span className="font-mono-num text-[10px] text-[#E5E7EB]">
                {formatTime(message.date, showSeconds)}
              </span>
              {isOut && (
                <span className="inline-flex items-center">
                  {message.id < 0 ? (
                    <Clock className="h-3 w-3 text-white/60" />
                  ) : message.isRead ? (
                    <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" />
                  ) : (
                    <Check className="h-3 w-3 text-white/70" />
                  )}
                </span>
              )}
            </div>
            {typeof message.views === 'number' && message.views > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-mono-num text-[10px] text-[#E5E7EB]/90"
                title={`${message.views.toLocaleString('ru-RU')} просмотров`}
              >
                <Eye className="h-2.5 w-2.5 shrink-0 opacity-80" />
                <span>{formatCompactCount(message.views)}</span>
              </span>
            )}
          </div>
          {reactions.length > 0 && (
            <div className={`relative z-20 mt-1 flex ${isOut ? 'justify-end' : 'justify-start'}`}>
              <MessageReactionPills
                reactions={reactions}
                isOutgoing={isOut}
                variant="floating"
                chatKind={chatKind}
                pulseEmoticon={pulseState.emoticon}
                pulseKey={pulseState.key}
                containerRef={reactionBarRef}
                onToggleReaction={(emoticon, sourceRect) => {
                  void handleToggleReaction(emoticon, {sourceRect});
                }}
                onLongPressReaction={(emoticon, reaction) => {
                  handleOpenReactionViewers(emoticon, reaction);
                }}
              />
            </div>
          )}
          {hasActions && (
            <div className="desktop-only-action-dots mt-0.5 hidden items-center gap-1 md:flex">
              {renderActionMenu()}
            </div>
          )}
        </div>
        {renderContextPopover()}
        <ReactionFlyEffect effect={flyEffect} onComplete={handleFlyComplete} />
      </div>
    );
  }

  // Frameless circular video note (кружочек) rendered directly on chat background like official Telegram
  if (isRoundVideo && videoInfo) {
    const showMsgAvatar = Boolean(showSenderName && !isOut && message.senderId);
    return (
      <div
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={handleBubblePointerUp}
        onPointerCancel={handleBubblePointerCancel}
        onClickCapture={(e) => {
          if (longPress.consumeLongPress()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={handleContextMenuTrigger}
        onClick={handleMessageTap}
        style={{touchAction: 'pan-y'}}
        className={`group touch-no-callout flex items-end gap-2 ${
          isOut ? 'justify-end' : 'justify-start'
        } animate-message-in`}
      >
        {showMsgAvatar && (
          onOpenSenderProfile ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
              }}
              aria-label={`Профиль ${message.senderName || 'Участник'}`}
              className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95"
            >
              <Avatar
                id={message.senderId!}
                title={message.senderName || 'Участник'}
                size="sm"
                priority="normal"
              />
            </button>
          ) : (
            <Avatar
              id={message.senderId!}
              title={message.senderName || 'Участник'}
              size="sm"
              priority="normal"
              onPreview={onOpenAvatar}
            />
          )
        )}
        {isOut && renderActionMenu()}
        <div className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
          {showSenderName && !isOut && message.senderName && (
            <div className="mb-1 text-xs font-medium text-[#7DD3FC]">
              {message.senderName}
            </div>
          )}
          {renderViaBotHeader('mb-1')}
          {renderReplyQuote('max-w-[224px]')}
          <div ref={bubbleAnchorRef} className="relative">
            <div onDoubleClick={handleMessageDoubleClick} onClick={handleMessageTap}>
              <RoundVideoMessage
                message={message}
                duration={videoInfo.duration}
                mimeType={videoInfo.mimeType}
                canShowReadReceipt={canShowReadReceipt}
                onOpenReadReceipt={() => {
                  hapticSelection();
                  if (menuOpen) {
                    closeContextMenu(true);
                  } else {
                    openContextMenu();
                  }
                }}
                onCancelUpload={onCancelUpload}
              />
            </div>
            {/* Полупрозрачная стеклянная пилюля реакции прямо внизу/сбоку кружка, строго вне overflow-hidden */}
            {reactions.length > 0 && (
              <div
                className={`relative z-20 mt-1 px-0.5 ${
                  isOut ? 'flex justify-end' : 'flex justify-start'
                }`}
              >
                <MessageReactionPills
                  reactions={reactions}
                  isOutgoing={isOut}
                  variant="round-video"
                  chatKind={chatKind}
                  pulseEmoticon={pulseState.emoticon}
                  pulseKey={pulseState.key}
                  containerRef={reactionBarRef}
                  onToggleReaction={(emoticon, sourceRect) => {
                    void handleToggleReaction(emoticon, {sourceRect});
                  }}
                  onLongPressReaction={(emoticon, reaction) => {
                    handleOpenReactionViewers(emoticon, reaction);
                  }}
                />
              </div>
            )}
          </div>
          {message.isDeleted && (
            <button
              type="button"
              onClick={() => {
                const when = message.deletedAt
                  ? formatTime(message.deletedAt, showSeconds)
                  : null;
                onNotify?.(
                  when ? `Сообщение удалено в ${when}` : 'Сообщение было удалено'
                );
              }}
              title={
                message.deletedAt
                  ? `Сообщение удалено в ${formatTime(message.deletedAt, showSeconds)}`
                  : 'Сообщение удалено'
              }
              aria-label="Удалённое сообщение"
              className="deleted-trash-badge mt-1"
            >
              <Trash2 />
              <span>Удалено</span>
            </button>
          )}
        </div>
        {!isOut && renderActionMenu()}
        {renderContextPopover()}
        <ReactionFlyEffect effect={flyEffect} onComplete={handleFlyComplete} />
      </div>
    );
  }

  const customBubbleClass = isOut ? customOutBubbleClass : customInBubbleClass;
  const bubbleClasses = glassBubble
    ? isOut
      ? 'border border-white/[0.32] bg-gradient-to-b from-white/[0.28] to-white/[0.15] backdrop-blur-xl text-white shadow-[0_8px_24px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.42)]'
      : 'border border-white/[0.22] bg-gradient-to-b from-white/[0.16] to-white/[0.08] backdrop-blur-xl text-white shadow-[0_8px_24px_rgba(0,0,0,0.26),inset_0_1px_0_rgba(255,255,255,0.3)]'
    : customBubbleClass
      ? customBubbleClass
      : isOut
        ? 'glass-bubble-out text-[#F3F4F6]'
        : 'glass-bubble-in text-[#E5E7EB]';

  const displayAudioDuration =
    isCurrentTrack && audioSnap.duration > 0
      ? audioSnap.duration
      : message.media?.duration || 0;

  const showMsgAvatar = Boolean(showSenderName && !isOut && message.senderId);

  return (
    <>
      <div
        onContextMenu={handleContextMenuTrigger}
        onClick={handleMessageTap}
        onClickCapture={(e) => {
          if (longPress.consumeLongPress() || Math.abs(replySwipeXRef.current) > 8) {
            clearSingleTapTimer();
            suppressSingleTapUntilRef.current = Date.now() + 450;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`group touch-no-callout flex items-end gap-1.5 ${
          isOut ? 'justify-end' : 'justify-start'
        } animate-message-in`}
      >
        {showMsgAvatar && (
          onOpenSenderProfile ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
              }}
              aria-label={`Профиль ${message.senderName || 'Участник'}`}
              className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95"
            >
              <Avatar
                id={message.senderId!}
                title={message.senderName || 'Участник'}
                size="sm"
                priority="normal"
              />
            </button>
          ) : (
            <Avatar
              id={message.senderId!}
              title={message.senderName || 'Участник'}
              size="sm"
              priority="normal"
              onPreview={onOpenAvatar}
            />
          )
        )}
        {isOut && renderActionMenu()}
        <div
          className={`luna-msg-bubble-wrap relative flex max-w-[85%] sm:max-w-[68%] flex-col ${
            isOut ? 'items-end' : 'items-start'
          }`}
        >
        {replySwipeX < -4 && onReply && (
          <div
            aria-hidden="true"
            style={{
              opacity: Math.min(1, Math.abs(replySwipeX) / 55),
              transform: `translate3d(0, -50%, 0) scale(${replySwipeX <= -55 ? 1.15 : 0.9})`,
            }}
            className={`pointer-events-none absolute right-[-6px] top-1/2 z-0 flex h-8 w-8 items-center justify-center rounded-full border transition-transform duration-150 ${
              replySwipeX <= -55
                ? 'border-[rgba(56,189,248,0.5)] bg-[rgba(14,116,144,0.45)] text-white'
                : 'border-white/15 bg-black/50 text-[#9CA3AF]'
            }`}
          >
            <Reply className="h-4 w-4" />
          </div>
        )}
        <div
          ref={bubbleAnchorRef}
          data-msg-reply-swipe={onReply && !message.isDeleted ? 'true' : undefined}
          onPointerDown={handleBubblePointerDown}
          onPointerMove={handleBubblePointerMove}
          onPointerUp={handleBubblePointerUp}
          onPointerCancel={handleBubblePointerCancel}
          onClick={handleMessageTap}
          onDoubleClick={handleMessageDoubleClick}
          onClickCapture={(e) => {
            if (longPress.consumeLongPress() || Math.abs(replySwipeXRef.current) > 8) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          style={{
            transform: replySwipeX !== 0 ? `translate3d(${replySwipeX}px, 0, 0)` : undefined,
            transition: isSwipingReply ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'pan-y',
          }}
          className={`luna-msg-bubble touch-no-callout relative z-10 w-full rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed ${
            isOut ? 'luna-msg-bubble-out rounded-br-[4px]' : 'luna-msg-bubble-in rounded-bl-[4px]'
          } ${bubbleClasses} ${effectBurstKey > 0 ? 'luna-effect-bubble-pop' : ''}`}
        >
          {showSenderName && !isOut && message.senderName && (
            onOpenSenderProfile && message.senderId ? (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSenderProfile(message.senderId!, message.senderName || 'Участник');
                }}
                className="mb-0.5 block text-left text-xs font-medium text-[#7DD3FC] hover:underline cursor-pointer"
              >
                {message.senderName}
              </button>
            ) : (
              <div className="mb-0.5 text-xs font-medium text-[#7DD3FC]">
                {message.senderName}
              </div>
            )
          )}

          {renderViaBotHeader('mb-0.5')}

          {message.forwardedFrom && (
            <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[#7DD3FC]/85">
              <Forward className="h-3 w-3 shrink-0" />
              <span className="truncate">Переслано от {message.forwardedFrom}</span>
            </div>
          )}

          {renderReplyQuote('mb-1.5')}

          {message.media && (
            <div className={message.text ? 'mb-2' : 'mb-1'}>
              {isGif && gifDocument ? (
                <ChatGifPlayer
                  message={message}
                  doc={gifDocument}
                  onDoubleClick={handleMessageDoubleClick}
                  onClick={handleMessageTap}
                />
              ) : isPhoto ? (
                photoUrl ? (
                  <div className="relative mx-auto w-fit max-w-full">
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof message.uploadProgress === 'number' && message.uploadProgress < 100) {
                          return;
                        }
                        if (onOpenPhotoViewer && photoUrl) {
                          onOpenPhotoViewer(message, photoUrl);
                        } else {
                          setLightboxOpen(true);
                        }
                      }}
                      aria-label="Открыть фотографию"
                      className={`block w-fit max-w-full overflow-hidden border border-white/[0.16] bg-black/20 cursor-pointer transition-transform duration-150 hover:scale-[1.01] ${
                        message.text ? 'rounded-t-[14px] rounded-b-[6px]' : 'rounded-[14px]'
                      }`}
                    >
                      <img
                        src={photoUrl}
                        alt={message.media.fileName || 'Фотография'}
                        referrerPolicy="no-referrer"
                        decoding="async"
                        className="block h-auto w-auto max-h-[360px] max-w-full object-contain"
                      />
                    </button>
                    {typeof message.uploadProgress === 'number' && message.uploadProgress < 100 && (
                      <div
                        className={`absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-black/50 backdrop-blur-[2px] ${
                          message.text ? 'rounded-t-[14px] rounded-b-[6px]' : 'rounded-[14px]'
                        }`}
                      >
                        {onCancelUpload ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCancelUpload(message);
                            }}
                            title="Отменить отправку"
                            aria-label="Отменить отправку"
                            className="relative flex h-[54px] w-[54px] items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/75 active:scale-95 cursor-pointer"
                          >
                            <svg
                              width={54}
                              height={54}
                              viewBox="0 0 54 54"
                              className="pointer-events-none absolute inset-0 -rotate-90"
                              aria-hidden="true"
                            >
                              <circle
                                cx={27}
                                cy={27}
                                r={25.25}
                                fill="none"
                                stroke="rgba(255,255,255,0.22)"
                                strokeWidth={3.5}
                              />
                              <circle
                                cx={27}
                                cy={27}
                                r={25.25}
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth={3.5}
                                strokeLinecap="round"
                                strokeDasharray={2 * Math.PI * 25.25}
                                strokeDashoffset={
                                  2 * Math.PI * 25.25 *
                                  (1 - Math.max(0, Math.min(1, message.uploadProgress / 100)))
                                }
                                className="transition-[stroke-dashoffset] duration-150 ease-linear"
                              />
                            </svg>
                            <X className="h-5 w-5" />
                          </button>
                        ) : (
                          <Loader2 className="h-6 w-6 animate-spin text-white" />
                        )}
                        <span className="pointer-events-none rounded-md bg-black/55 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-white">
                          {message.uploadProgress}%
                        </span>
                      </div>
                    )}
                  </div>
                ) : photoFailed ? (
                  <div className="glass-subcard flex items-center gap-3 rounded-2xl px-3 py-2">
                    <FileText className="h-5 w-5 shrink-0 text-[#9CA3AF]" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!message.rawMessage) return;
                        setPhotoFailed(false);
                        telegramService.getMessageMediaUrl(message).then((res) => {
                          if (res) {
                            setPhotoUrl(res.url);
                          } else {
                            setPhotoFailed(true);
                            onNotify?.('Не удалось загрузить фото');
                          }
                        });
                      }}
                      className="flex-1 text-left text-xs text-[#7DD3FC] hover:underline cursor-pointer"
                    >
                      Фотография · повторить
                    </button>
                    <button
                      type="button"
                      onClick={handleDownload}
                      disabled={downloading || !message.rawMessage}
                      className="glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 items-center justify-center text-[#F3F4F6] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : photoStrippedThumb ? (
                  <div
                    className={`relative overflow-hidden border border-white/[0.12] ${
                      message.text ? 'rounded-t-[14px] rounded-b-[6px]' : 'rounded-[14px]'
                    }`}
                  >
                    <img
                      src={photoStrippedThumb}
                      alt=""
                      aria-hidden="true"
                      className="block h-48 w-56 sm:w-64 max-w-full object-cover blur-md scale-105"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                      <Loader2 className="h-5 w-5 animate-spin text-white/90 drop-shadow" />
                    </div>
                  </div>
                ) : (
                  <div className="glass-subcard flex h-48 w-56 sm:w-64 animate-pulse items-center justify-center rounded-2xl">
                    <Loader2 className="h-5 w-5 animate-spin text-[#9CA3AF]" />
                  </div>
                )
              ) : isVoice ? (
                <div className="min-w-[228px] sm:min-w-[265px] py-0.5">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handlePlayAudio();
                      }}
                      disabled={loadingAudio || !message.rawMessage}
                      aria-label={isTrackPlaying ? 'Пауза' : 'Воспроизвести'}
                      className="dark-glass-btn tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-50 cursor-pointer"
                    >
                      {loadingAudio ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isTrackPlaying ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px]" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label="Перемотка голосового сообщения"
                        aria-valuemin={0}
                        aria-valuemax={Math.round(displayAudioDuration || 100)}
                        aria-valuenow={Math.round(isCurrentTrack ? audioSnap.currentTime : 0)}
                        onClick={handleWaveformSeek}
                        className="flex h-7 cursor-pointer items-center gap-[2px] py-0.5"
                      >
                        {voiceWaveform.map((level, idx) => {
                          const progressFraction =
                            isCurrentTrack && displayAudioDuration > 0
                              ? audioSnap.currentTime / displayAudioDuration
                              : 0;
                          const active =
                            isCurrentTrack &&
                            idx / Math.max(1, voiceWaveform.length - 1) <= progressFraction;
                          const heightPct = Math.max(18, Math.round((level / 31) * 100));
                          return (
                            <span
                              key={idx}
                              style={{height: `${heightPct}%`}}
                              className={`flex-1 rounded-full transition-colors duration-100 ${
                                active ? 'bg-[#38BDF8]' : 'bg-white/[0.24]'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2 font-mono-num text-[11px] text-[#94A3B8]">
                        <span className="truncate">
                          {isCurrentTrack && audioSnap.error
                            ? 'Ошибка кодека'
                            : isCurrentTrack
                              ? `${formatAudioTime(audioSnap.currentTime)} / ${formatAudioTime(displayAudioDuration)}`
                              : displayAudioDuration > 0
                                ? formatAudioTime(displayAudioDuration)
                                : '0:00'}
                        </span>

                        {isCurrentTrack && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic('selection');
                              audioPlayer.cyclePlaybackRate();
                            }}
                            title="Скорость воспроизведения"
                            className="inline-flex min-h-[42px] min-w-[42px] -my-2 -mr-1 items-center justify-center md:my-0 md:mr-0 md:min-h-0 md:min-w-0 cursor-pointer"
                          >
                            <span className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-[#38BDF8] md:hover:bg-white/[0.14]">
                              {audioSnap.playbackRate}x
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {message.id > 0 && !message.isDeleted && (
                      <TranscribeArrowButton
                        variant="voice"
                        entry={voiceTranscription.entry}
                        onClick={voiceTranscription.handleToggle}
                      />
                    )}
                  </div>

                  <VoiceTranscriptCard
                    variant="voice"
                    entry={voiceTranscription.entry}
                    onRetry={voiceTranscription.handleRetry}
                    onRate={voiceTranscription.handleRate}
                    onNotify={onNotify}
                  />
                </div>
              ) : isAudio ? (
                <div className="glass-subcard flex min-w-[220px] sm:min-w-[250px] items-center gap-3 rounded-2xl px-3 py-2.5">
                  {(() => {
                    const effectiveCover =
                      (!audioCoverFailed && audioCoverUrl) ||
                      (isCurrentTrack && audioSnap.track?.coverUrl) ||
                      null;
                    return (
                      <button
                        type="button"
                        onClick={handlePlayAudio}
                        disabled={loadingAudio || (isCurrentTrack && audioSnap.loading) || !message.rawMessage}
                        aria-label={isTrackPlaying ? 'Пауза' : 'Воспроизвести'}
                        className={`tap-bounce relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full disabled:opacity-50 cursor-pointer ${
                          effectiveCover
                            ? 'border border-white/25 bg-black/50 text-white shadow-[0_4px_12px_rgba(0,0,0,0.28)]'
                            : 'dark-glass-btn'
                        }`}
                      >
                        {effectiveCover && (
                          <>
                            <img
                              src={effectiveCover}
                              alt=""
                              onError={() => setAudioCoverFailed(true)}
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 bg-black/42 transition-opacity"
                            />
                          </>
                        )}
                        <span className="relative z-10 flex items-center justify-center">
                          {loadingAudio || (isCurrentTrack && audioSnap.loading) ? (
                            <Loader2 className="h-4.5 w-4.5 animate-spin text-white" />
                          ) : isTrackPlaying ? (
                            <Pause className="h-4.5 w-4.5 fill-current drop-shadow-sm" strokeWidth={1.6} />
                          ) : (
                            <Play className="h-4.5 w-4.5 fill-current translate-x-[1px] drop-shadow-sm" strokeWidth={1.6} />
                          )}
                        </span>
                      </button>
                    );
                  })()}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {isCurrentTrack ? (
                        <MusicEqualizer playing={isTrackPlaying} bars={4} size="sm" />
                      ) : (
                        <Music className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                      )}
                      <span className="truncate text-[13px] font-medium text-[#F3F4F6]">
                        {message.media.title ||
                          message.media.fileName?.replace(/\.[^/.]+$/, '') ||
                          'Аудиозапись'}
                      </span>
                    </div>
                    {message.media.performer && (
                      <div className="truncate text-xs text-[#9CA3AF]">
                        {message.media.performer}
                      </div>
                    )}
                    <div className="mt-0.5 flex items-center gap-2 font-mono-num text-[11px] text-[#9CA3AF]">
                      <span className={isCurrentTrack && audioSnap.error ? 'text-red-400' : ''}>
                        {isCurrentTrack && audioSnap.error
                          ? 'Ошибка'
                          : isCurrentTrack
                            ? `${formatAudioTime(audioSnap.currentTime)} / ${formatAudioTime(displayAudioDuration)}`
                            : displayAudioDuration > 0
                              ? formatAudioTime(displayAudioDuration)
                              : 'Аудио'}
                      </span>
                      {message.media.size ? (
                        <span>· {formatFileSize(message.media.size)}</span>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownload}
                    disabled={downloading || !message.rawMessage}
                    title="Скачать"
                    aria-label="Скачать аудио"
                    className="glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center text-[#F3F4F6] disabled:opacity-40 cursor-pointer"
                  >
                    {downloading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ) : isVideo && videoInfo ? (
                <div
                  onDoubleClick={handleMessageDoubleClick}
                  onClick={handleMessageTap}
                >
                  <ChatVideoPlayer
                    message={message}
                    width={videoInfo.width}
                    height={videoInfo.height}
                    duration={videoInfo.duration}
                    mimeType={videoInfo.mimeType}
                    size={videoInfo.size}
                    downloading={downloading}
                    onDownload={handleDownload}
                    onCancelUpload={onCancelUpload}
                    onNotify={onNotify}
                  />
                </div>
              ) : isApk ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (
                      typeof message.uploadProgress === 'number' &&
                      message.uploadProgress < 100
                    ) {
                      return;
                    }
                    if (!message.rawMessage) return;
                    setApkModalOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (
                        typeof message.uploadProgress === 'number' &&
                        message.uploadProgress < 100
                      ) {
                        return;
                      }
                      if (message.rawMessage) setApkModalOpen(true);
                    }
                  }}
                  className={`glass-subcard flex items-center gap-3 rounded-2xl px-3 py-2.5 transition ${
                    typeof message.uploadProgress === 'number' && message.uploadProgress < 100
                      ? ''
                      : message.rawMessage
                        ? 'cursor-pointer hover:bg-white/[0.08] active:scale-[0.99]'
                        : ''
                  }`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/20 text-emerald-300">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[#F3F4F6]">
                      {message.media.fileName || 'Приложение.apk'}
                    </div>
                    {typeof message.uploadProgress === 'number' && message.uploadProgress < 100 ? (
                      <div className="mt-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-mono-num text-[10px] text-[#E5E7EB]/85">
                          <span>Отправка… {message.uploadProgress}%</span>
                          <span>{formatFileSize(message.media.size) || ''}</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className="h-full rounded-full bg-emerald-400 transition-[width] duration-150"
                            style={{width: `${Math.max(4, message.uploadProgress)}%`}}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="font-mono-num text-[11px] text-emerald-300/85">
                        APK{message.media.size ? ` · ${formatFileSize(message.media.size)}` : ''}
                      </div>
                    )}
                  </div>
                  {typeof message.uploadProgress === 'number' && message.uploadProgress < 100 && onCancelUpload ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelUpload(message);
                      }}
                      title="Отменить отправку"
                      aria-label="Отменить отправку"
                      className="glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center text-[#F3F4F6] hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (message.rawMessage) setApkModalOpen(true);
                      }}
                      disabled={!message.rawMessage}
                      title="Установить APK"
                      aria-label="Установить APK"
                      className="flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-full border border-emerald-400/25 bg-emerald-500/20 text-emerald-200 transition hover:bg-emerald-500/30 disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="glass-subcard flex items-center gap-3 rounded-2xl px-3 py-2">
                  <FileText className="h-5 w-5 shrink-0 text-[#9CA3AF]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[#F3F4F6]">
                      {message.media.fileName || 'Файл'}
                    </div>
                    {typeof message.uploadProgress === 'number' && message.uploadProgress < 100 ? (
                      <div className="mt-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-mono-num text-[10px] text-[#E5E7EB]/85">
                          <span>Отправка… {message.uploadProgress}%</span>
                          <span>{formatFileSize(message.media.size) || ''}</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className="h-full rounded-full bg-white transition-[width] duration-150"
                            style={{width: `${Math.max(4, message.uploadProgress)}%`}}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="font-mono-num text-[11px] text-[#9CA3AF]">
                        {formatFileSize(message.media.size) || 'Вложение'}
                      </div>
                    )}
                  </div>
                  {typeof message.uploadProgress === 'number' && message.uploadProgress < 100 && onCancelUpload ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelUpload(message);
                      }}
                      title="Отменить отправку"
                      aria-label="Отменить отправку"
                      className="glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center text-[#F3F4F6] hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDownload}
                      disabled={downloading || !message.rawMessage}
                      title="Скачать"
                      aria-label="Скачать файл"
                      className="glass-btn flex min-h-[42px] min-w-[42px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 shrink-0 items-center justify-center text-[#F3F4F6] disabled:opacity-40 cursor-pointer"
                    >
                      {downloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {message.richMedia &&
            !(
              message.richMedia.kind === 'newFormat' &&
              (Boolean(message.text) ||
                (message.replyMarkup?.type === 'inline' &&
                  message.replyMarkup.rows.length > 0))
            ) && (
              <div className={message.text ? 'mb-2' : 'mb-1'}>
                <RichMessageCard
                  chatId={message.chatId}
                  messageId={message.id}
                  messageDate={message.date}
                  media={message.richMedia}
                  isOutgoing={isOut}
                  onNotify={onNotify}
                  onOpenPhone={onOpenPhone}
                  onOpenContactChat={onOpenContactChat}
                />
              </div>
            )}

          {message.text && (
            <div className="luna-msg-text whitespace-pre-wrap break-words">
              {translation?.visible && translation.text && !translation.error ? (
                <>
                  <div>{translation.text}</div>
                  <div className="mt-1.5 flex items-center gap-1.5 border-t border-white/[0.1] pt-1 text-[10.5px] leading-none text-white/55">
                    <Languages className="h-3 w-3 shrink-0 text-[#7DD3FC]" />
                    <span>Переведено на {getLanguageOption(translation.targetLang).toLabel}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        toggleMessageTranslationVisibility(message.chatId, message.id);
                      }}
                      className="ml-auto font-medium text-[#7DD3FC] hover:underline cursor-pointer"
                    >
                      Оригинал
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {renderClickableText(
                    message.text,
                    onOpenUsername,
                    onOpenPhone,
                    message.rawMessage,
                    onHashtagClick,
                    message.customEmojiEntities,
                    onOpenCustomEmoji,
                    onLinkLongPress,
                    onBotCommandClick
                  )}
                  {translation?.visible && translation.loading && (
                    <div className="mt-1.5 flex items-center gap-1.5 border-t border-white/[0.1] pt-1 text-[10.5px] text-[#7DD3FC]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Переводим…</span>
                    </div>
                  )}
                  {translation?.visible && translation.error && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.1] pt-1 text-[10.5px] text-amber-200/90">
                      <span className="truncate">{translation.error}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMessageTranslationVisibility(message.chatId, message.id);
                        }}
                        className="shrink-0 text-white/60 hover:text-white cursor-pointer"
                      >
                        Скрыть
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {!isBotMessage && message.isSelfDestructing && (
            <div className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-amber-200/85">
              <Timer className="h-3 w-3 shrink-0" />
              <span>
                Самоудаляющееся{message.ttlSeconds ? ` · ${message.ttlSeconds} с` : ''} · сохранено
              </span>
            </div>
          )}

          {!isBotMessage && message.editHistory && message.editHistory.length > 0 && (
            <div className="mt-1.5 space-y-1 border-t border-white/[0.07] pt-1.5">
              {message.editHistory.map((entry, idx) => {
                const nextVersion =
                  idx === message.editHistory!.length - 1
                    ? message.text
                    : message.editHistory![idx + 1]?.text ?? message.text;
                const diffParts = computeWordDiff(entry.text || '', nextVersion || '');
                return (
                  <p
                    key={`${entry.editedAt}-${idx}`}
                    className="text-xs leading-snug text-[#9CA3AF] break-words"
                  >
                    <span className="mr-1 text-[#9CA3AF]/75">Было:</span>
                    {diffParts.length === 0
                      ? '—'
                      : diffParts.map((part, pIdx) =>
                          part.kind === 'removed' ? (
                            <span
                              key={pIdx}
                              className="rounded bg-rose-500/15 px-0.5 text-rose-200/90 line-through decoration-rose-300/60"
                            >
                              {part.value}
                            </span>
                          ) : part.kind === 'added' ? (
                            <span
                              key={pIdx}
                              className="rounded bg-emerald-500/15 px-0.5 text-emerald-200/90"
                            >
                              {part.value}
                            </span>
                          ) : (
                            <React.Fragment key={pIdx}>{part.value}</React.Fragment>
                          )
                        )}
                  </p>
                );
              })}
            </div>
          )}

          <div
            className={`mt-1.5 flex items-end gap-2 ${
              reactions.length > 0 ? 'justify-between' : 'justify-end'
            }`}
          >
            {reactions.length > 0 && (
              <MessageReactionPills
                reactions={reactions}
                isOutgoing={isOut}
                chatKind={chatKind}
                pulseEmoticon={pulseState.emoticon}
                pulseKey={pulseState.key}
                containerRef={reactionBarRef}
                className="mt-0 min-w-0 flex-1"
                onToggleReaction={(emoticon, sourceRect) => {
                  void handleToggleReaction(emoticon, {sourceRect});
                }}
                onLongPressReaction={(emoticon, reaction) => {
                  handleOpenReactionViewers(emoticon, reaction);
                }}
              />
            )}

            <div className="shrink-0 flex flex-col items-end leading-tight">
              <div className="inline-flex items-center gap-1.5">
                {renderMessageEffectBadge()}
                {isPinned && (
                  <Pin
                    aria-label="Закреплено"
                    className="h-2.5 w-2.5 shrink-0 rotate-45 text-sky-400/90"
                  />
                )}
                {isEditedMessage && (
                  <span className="text-[10px] text-[#6B7280]">
                    {isBotMessage ? 'изменено' : 'ред.'}
                  </span>
                )}
                <button
                  type="button"
                  disabled={!canShowReadReceipt}
                  onClick={
                    canShowReadReceipt
                      ? (e) => {
                          e.stopPropagation();
                          hapticSelection();
                          if (menuOpen) {
                            closeContextMenu(true);
                          } else {
                            openContextMenu();
                          }
                        }
                      : undefined
                  }
                  title={canShowReadReceipt ? 'Кто и когда прочитал' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-md px-0.5 ${
                    canShowReadReceipt
                      ? 'cursor-pointer hover:bg-white/[0.08] transition-colors'
                      : 'cursor-default'
                  }`}
                >
                  <span className="font-mono-num text-[10px] text-[#9CA3AF]">
                    {formatTime(message.date, showSeconds)}
                  </span>
                  {isOut && (
                    <span className="inline-flex items-center">
                      {message.isRead ? (
                        <CheckCheck className="luna-read-check-glow h-3.5 w-3.5 text-[#38bdf8]" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-white/70" />
                      )}
                    </span>
                  )}
                </button>
              </div>
              {typeof message.views === 'number' && message.views > 0 && (
                <span
                  className="mt-0.5 inline-flex items-center gap-0.5 pr-0.5 font-mono-num text-[10px] text-[#9CA3AF]"
                  title={`${message.views.toLocaleString('ru-RU')} просмотров`}
                >
                  <Eye className="h-2.5 w-2.5 shrink-0 opacity-80" />
                  <span>{formatCompactCount(message.views)}</span>
                </span>
              )}
            </div>
          </div>
        </div>
        {renderInlineKeyboard()}
        {chatKind === 'channel' &&
          message.commentsEnabled &&
          onOpenComments &&
          !message.isDeleted &&
          message.id > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hapticSelection();
                onOpenComments(message);
              }}
              className="mt-1.5 flex w-full items-center gap-2 rounded-2xl border border-white/[0.14] bg-white/[0.07] px-3 py-2 text-left text-[12.5px] font-medium text-[#7DD3FC] backdrop-blur-xl shadow-[0_6px_18px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.12)] transition-all hover:bg-white/[0.12] active:scale-[0.99] cursor-pointer"
            >
              {message.recentReplierIds && message.recentReplierIds.length > 0 ? (
                <span className="inline-flex shrink-0 items-center -space-x-1.5">
                  {message.recentReplierIds.slice(0, 3).map((rid) => (
                    <span
                      key={rid}
                      className="inline-flex h-5 w-5 overflow-hidden rounded-full ring-1 ring-[#0d1422]"
                    >
                      <Avatar id={rid} title="•" size="xs" fill cacheOnly />
                    </span>
                  ))}
                </span>
              ) : (
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-sky-300/90" />
              )}
              <span className="min-w-0 flex-1 truncate">
                {formatCommentsButtonLabel(message.repliesCount ?? 0)}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-sky-300/70" />
            </button>
          )}
        {message.isDeleted && (
          <button
            type="button"
            onClick={() => {
              const when = message.deletedAt
                ? formatTime(message.deletedAt, showSeconds)
                : null;
              onNotify?.(
                when ? `Сообщение удалено в ${when}` : 'Сообщение было удалено'
              );
            }}
            title={
              message.deletedAt
                ? `Сообщение удалено в ${formatTime(message.deletedAt, showSeconds)}`
                : 'Сообщение удалено'
            }
            aria-label="Удалённое сообщение"
            className="deleted-trash-badge"
          >
            <Trash2 />
            <span>Удалено</span>
          </button>
        )}
        </div>
        {!isOut && renderActionMenu()}
      </div>

      {renderContextPopover()}

      <ReactionFlyEffect effect={flyEffect} onComplete={handleFlyComplete} />

      {effectBurstKey > 0 && effectEmoticon && (
        <MessageEffectBurst
          triggerKey={effectBurstKey}
          emoticon={effectEmoticon}
          anchorEl={bubbleAnchorRef.current}
          onComplete={effectBurstDoneRef.current}
        />
      )}

      {lightboxOpen && photoUrl && (
        <MediaViewer
          message={message}
          photoUrl={photoUrl}
          onClose={() => setLightboxOpen(false)}
          onForward={onForward}
          onNotify={onNotify}
        />
      )}

      {reactionViewerTarget && (
        <ReactionViewersModal
          reaction={reactionViewerTarget}
          users={reactionViewers}
          loading={loadingReactionViewers}
          onSelectUser={(u) => {
            onOpenSenderProfile?.(u.id, u.name);
          }}
          onClose={() => setReactionViewerTarget(null)}
        />
      )}

      {paidModalTarget && (
        <PaidStarReactionModal
          chatId={message.chatId}
          msgId={message.id}
          reaction={paidModalTarget}
          onSendStars={(count, anonymous) => handleSendPaidStars(count, anonymous)}
          onSelectUser={(userId, userName) => {
            onOpenSenderProfile?.(userId, userName);
          }}
          onNotify={onNotify}
          onClose={() => setPaidModalTarget(null)}
        />
      )}

      {apkModalOpen && isApk && (
        <ApkInstallModal
          message={message}
          onClose={() => setApkModalOpen(false)}
          onNotify={onNotify}
        />
      )}
    </>
  );
});

MessageBubble.displayName = 'MessageBubble';
