import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Reply,
  Send,
  Smile,
  UserPlus,
  X,
} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {
  formatCommentsButtonLabel,
  humanizeCommentError,
  joinDiscussionGroup,
  loadMoreDiscussionReplies,
  openDiscussionThread,
  refreshDiscussionLatest,
  sendCommentMedia,
  sendCommentText,
  type DiscussionPermissions,
  type DiscussionThread,
} from '../services/commentsService';
import {pushBackHandler, triggerHaptic} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';
import {MessageBubble, getReplySnippet} from './MessageBubble';
import {MediaViewer} from './MediaViewer';
import {StandardEmojiPicker} from './StandardEmojiPicker';

interface CommentsModalProps {
  channelChatId: string;
  channelTitle: string;
  postMessage: ChatMessage;
  onClose: () => void;
  onOpenUserProfile: (userId: string, title: string) => void;
  onOpenAvatar?: (info: {
    entityId: string;
    title: string;
    imageUrl: string;
    originRect?: {left: number; top: number; width: number; height: number};
  }) => void;
  onOpenUsername?: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onCommentCountChange?: (postMsgId: number, nextCount: number) => void;
  onNotify: (msg: string) => void;
}

interface PendingAttachment {
  file: File;
  kind: 'photo' | 'video' | 'file';
  previewUrl?: string;
}

function classifyFileKind(file: File): 'photo' | 'video' | 'file' {
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
    return 'photo';
  }
  if (file.type.startsWith('video/')) {
    return 'video';
  }
  return 'file';
}

export const CommentsModal: React.FC<CommentsModalProps> = ({
  channelChatId,
  channelTitle,
  postMessage,
  onClose,
  onOpenUserProfile,
  onOpenAvatar,
  onOpenUsername,
  onOpenPhone,
  onCommentCountChange,
  onNotify,
}) => {
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: postMessage.id,
  });
  const [thread, setThread] = useState<DiscussionThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [totalCount, setTotalCount] = useState<number>(postMessage.repliesCount ?? 0);
  const [permissions, setPermissions] = useState<DiscussionPermissions>({
    canSendMessages: true,
    canSendPhotos: true,
    canSendVideos: true,
    canSendFiles: true,
    canSendMedia: true,
    needsJoin: false,
    isRestricted: false,
  });
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [postExpanded, setPostExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [showCommentEmoji, setShowCommentEmoji] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [activePhotoViewer, setActivePhotoViewer] = useState<{
    message: ChatMessage;
    photoUrl: string;
  } | null>(null);
  const commentPhotoMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.media?.type === 'photo' &&
          (typeof m.uploadProgress !== 'number' || m.uploadProgress >= 100)
      ),
    [messages]
  );
  const handleOpenPhotoViewer = useCallback((msg: ChatMessage, url: string) => {
    setActivePhotoViewer({message: msg, photoUrl: url});
  }, []);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback((smooth = false) => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    });
  }, []);

  // Back button / Escape handling
  useEffect(() => {
    const removeBack = pushBackHandler(() => {
      if (document.querySelector('[data-profile-modal="true"]')) {
        return false;
      }
      if (attachMenuOpen) {
        setAttachMenuOpen(false);
        return true;
      }
      onClose();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-profile-modal="true"]')) {
          return;
        }
        if (attachMenuOpen) {
          setAttachMenuOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      removeBack();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [attachMenuOpen, onClose]);

  // Close attach menu on outside click
  useEffect(() => {
    if (!attachMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        attachMenuRef.current &&
        !attachMenuRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [attachMenuOpen]);

  // Cleanup attachment preview URL
  useEffect(() => {
    return () => {
      if (attachment?.previewUrl) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    };
  }, [attachment?.previewUrl]);

  const loadThread = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await openDiscussionThread(channelChatId, postMessage.id, 40);
      setThread(loaded);
      setMessages(loaded.messages);
      setTotalCount(loaded.totalCount);
      setPermissions(loaded.permissions);
      setHasMoreOlder(loaded.hasMoreOlder);
      onCommentCountChange?.(postMessage.id, loaded.totalCount);
      scrollToBottom(false);
    } catch (err) {
      const parsed = humanizeCommentError(err);
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [channelChatId, postMessage.id, onCommentCountChange, scrollToBottom]);

  useEffect(() => {
    void loadThread();
  }, [loadThread]);

  const handleRefresh = async () => {
    if (!thread || refreshing) return;
    setRefreshing(true);
    try {
      const res = await refreshDiscussionLatest(thread, 40);
      setMessages((prev) => {
        const byId = new Map<number, ChatMessage>();
        for (const m of prev) byId.set(m.id, m);
        for (const m of res.messages) byId.set(m.id, m);
        return Array.from(byId.values()).sort((a, b) => a.id - b.id);
      });
      setTotalCount(res.totalCount);
      setPermissions(res.permissions);
      onCommentCountChange?.(postMessage.id, res.totalCount);
      scrollToBottom(true);
    } catch (err) {
      onNotify(humanizeCommentError(err).message);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!thread || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    try {
      const oldestId = messages[0].id;
      const res = await loadMoreDiscussionReplies(thread, oldestId, 40);
      if (res.messages.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [
            ...res.messages.filter((m) => !seen.has(m.id)),
            ...prev,
          ];
          return merged.sort((a, b) => a.id - b.id);
        });
        requestAnimationFrame(() => {
          if (el) {
            el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
          }
        });
      }
      setHasMoreOlder(res.hasMoreOlder);
      setTotalCount(res.totalCount);
    } catch (err) {
      onNotify(humanizeCommentError(err).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleJoinDiscussion = async () => {
    if (!thread || joining) return;
    setJoining(true);
    try {
      const nextPerms = await joinDiscussionGroup(thread);
      setPermissions(nextPerms);
      onNotify('Вы вступили в группу обсуждения');
    } catch (err) {
      onNotify(humanizeCommentError(err).message);
    } finally {
      setJoining(false);
    }
  };

  const clearAttachment = () => {
    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
    setAttachment(null);
    setUploadProgress(null);
  };

  const handleSelectFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    forcedKind?: 'photo' | 'video' | 'file'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setAttachMenuOpen(false);
    if (!file) return;

    const kind = forcedKind ?? classifyFileKind(file);
    if (kind === 'photo' && !permissions.canSendPhotos) {
      onNotify('Администраторы запретили отправлять фото в этой группе');
      return;
    }
    if (kind === 'video' && !permissions.canSendVideos) {
      onNotify('Администраторы запретили отправлять видео в этой группе');
      return;
    }
    if (kind === 'file' && !permissions.canSendFiles) {
      onNotify('Администраторы запретили отправлять файлы в этой группе');
      return;
    }

    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
    const previewUrl = kind === 'photo' ? URL.createObjectURL(file) : undefined;
    setAttachment({file, kind, previewUrl});
    textareaRef.current?.focus();
  };

  const handleSend = async () => {
    if (!thread || sending) return;
    const text = draft.trim();
    if (!text && !attachment) return;
    if (!permissions.canSendMessages) {
      onNotify(permissions.restrictionReason || 'Отправка комментариев запрещена');
      return;
    }

    setSending(true);
    setUploadProgress(attachment ? 0 : null);
    triggerHaptic('light');
    try {
      let sentMsg: ChatMessage | null = null;
      if (attachment) {
        sentMsg = await sendCommentMedia(
          thread,
          attachment.file,
          attachment.kind,
          text,
          replyTo?.id,
          (pct) => setUploadProgress(pct)
        );
      } else {
        sentMsg = await sendCommentText(thread, text, replyTo?.id);
      }

      if (sentMsg) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === sentMsg!.id)) return prev;
          return [...prev, sentMsg!];
        });
        setTotalCount((c) => {
          const next = c + 1;
          onCommentCountChange?.(postMessage.id, next);
          return next;
        });
      }

      setDraft('');
      setShowCommentEmoji(false);
      setReplyTo(null);
      clearAttachment();
      scrollToBottom(true);
    } catch (err) {
      const parsed = humanizeCommentError(err);
      onNotify(parsed.message);
      if (
        parsed.disableWrite ||
        parsed.disablePhotos ||
        parsed.disableVideos ||
        parsed.disableFiles ||
        parsed.disableMedia ||
        parsed.needsJoin
      ) {
        setPermissions((prev) => ({
          ...prev,
          canSendMessages: parsed.disableWrite ? false : prev.canSendMessages,
          canSendPhotos: parsed.disablePhotos || parsed.disableMedia ? false : prev.canSendPhotos,
          canSendVideos: parsed.disableVideos || parsed.disableMedia ? false : prev.canSendVideos,
          canSendFiles: parsed.disableFiles || parsed.disableMedia ? false : prev.canSendFiles,
          canSendMedia: parsed.disableMedia ? false : prev.canSendMedia,
          needsJoin: parsed.needsJoin ? true : prev.needsJoin,
          isRestricted: true,
          restrictionReason: parsed.disableWrite ? parsed.message : prev.restrictionReason,
        }));
      }
    } finally {
      setSending(false);
      setUploadProgress(null);
    }
  };

  const handleOpenProfileSafe = useCallback(
    (senderId: string, senderName: string) => {
      if (!senderId) return;
      onOpenUserProfile(senderId, senderName || 'Участник');
    },
    [onOpenUserProfile]
  );

  const messageById = useMemo(() => {
    const map = new Map<number, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    if (thread?.postMessage) {
      map.set(thread.postMessage.id, thread.postMessage);
    }
    return map;
  }, [messages, thread?.postMessage]);

  const postSnippet = useMemo(() => {
    const text = postMessage.text?.trim();
    if (text) return text;
    return getReplySnippet(postMessage);
  }, [postMessage]);

  const canAttachAny =
    permissions.canSendPhotos ||
    permissions.canSendVideos ||
    permissions.canSendFiles;

  const canSendNow =
    permissions.canSendMessages &&
    !sending &&
    (draft.trim().length > 0 || Boolean(attachment));

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Комментарии"
      onClick={onClose}
      className="fixed inset-0 z-[55] flex flex-col justify-end md:items-center md:justify-center"
    >
      {/* Translucent backdrop matching attachment sheet */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className="fixed inset-0 bg-black/38 backdrop-blur-[5px] transition-opacity"
      />

      {/* Frosted white-gray floating glass sheet matching ChatAttachAlert */}
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 mx-2 mb-2 flex h-[84dvh] max-h-[780px] w-[calc(100%-16px)] max-w-2xl flex-col overflow-hidden rounded-[32px] border border-white/[0.22] bg-gradient-to-b from-white/[0.14] via-[#0c1220]/42 to-[#070b14]/62 shadow-[inset_0_1px_1px_rgba(255,255,255,0.36),inset_0_-1px_1px_rgba(255,255,255,0.1),0_24px_70px_rgba(0,0,0,0.52)] backdrop-blur-3xl sm:mx-auto sm:mb-4 sm:w-full safe-pb animate-modal-in"
      >
        {/* Top drag handle */}
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group flex shrink-0 justify-center pt-2.5 pb-2 touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="h-[4px] w-10 rounded-full bg-white/35 transition-all duration-150 group-active:scale-x-110 group-active:bg-white/65" />
        </div>

        {/* Header */}
        <div className="relative z-10 flex items-center gap-3 border-b border-white/[0.14] px-4 pt-1 pb-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть комментарии"
            className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] backdrop-blur-xl transition-colors hover:bg-white/[0.22] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-white">
              {loading
                ? 'Комментарии'
                : totalCount > 0
                  ? formatCommentsButtonLabel(totalCount)
                  : 'Комментарии'}
            </h2>
            <p className="truncate text-xs text-white/65">
              {thread?.discussionTitle || channelTitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading || refreshing}
            title="Обновить комментарии"
            aria-label="Обновить комментарии"
            className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] backdrop-blur-xl transition-colors hover:bg-white/[0.22] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Original post preview (frosted white-gray glass card) */}
        <button
          type="button"
          onClick={() => setPostExpanded((v) => !v)}
          className="relative z-10 mx-3.5 mt-3 flex items-start gap-2.5 rounded-[22px] border border-white/[0.2] bg-white/[0.1] px-3.5 py-2.5 text-left backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-white/[0.16] cursor-pointer"
        >
          <div className="mt-0.5 h-8 w-0.5 shrink-0 rounded-full bg-white/70" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-white/95">
              {channelTitle}
            </div>
            <p
              className={`mt-0.5 text-[12.5px] leading-snug text-white/75 whitespace-pre-wrap break-words ${
                postExpanded ? '' : 'line-clamp-2'
              }`}
            >
              {postSnippet}
            </p>
          </div>
          {postSnippet.length > 90 && (
            <span className="mt-1 shrink-0 text-white/55">
              {postExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          )}
        </button>

        {/* Scrollable comments list */}
        <div
          ref={scrollRef}
          className="relative z-10 flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 overscroll-contain tg-scroll"
        >
          {loading ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 text-white/75">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] backdrop-blur-xl">
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              </div>
              <span className="text-xs">Загрузка комментариев...</span>
            </div>
          ) : error ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex flex-col items-center gap-3 rounded-[26px] border border-white/[0.2] bg-white/[0.09] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-xl">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.14] text-white/90">
                  <Lock className="h-5 w-5" />
                </div>
                <p className="max-w-xs text-sm text-white/85">{error}</p>
                <button
                  type="button"
                  onClick={() => void loadThread()}
                  className="tap-bounce rounded-full border border-white/[0.24] bg-white/[0.14] px-5 py-1.5 text-[12.5px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] backdrop-blur-xl hover:bg-white/[0.22] cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex flex-col items-center gap-2.5 rounded-[26px] border border-white/[0.2] bg-white/[0.09] px-7 py-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-xl">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.28] bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.34)]">
                  <MessageSquare className="h-5 w-5 text-white" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Пока нет комментариев
                </p>
                <p className="text-xs text-white/60">
                  Напишите первым под этим постом
                </p>
              </div>
            </div>
          ) : (
            <>
              {hasMoreOlder && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    onClick={() => void handleLoadOlder()}
                    disabled={loadingOlder}
                    className="tap-bounce inline-flex items-center gap-1.5 rounded-full border border-white/[0.24] bg-white/[0.14] px-4 py-1.5 text-xs font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl transition-colors hover:bg-white/[0.22] disabled:opacity-50 cursor-pointer"
                  >
                    {loadingOlder && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Загрузить более ранние
                  </button>
                </div>
              )}

              {messages.map((comment) => {
                const replyTarget =
                  comment.replyToMsgId &&
                  comment.replyToMsgId !== thread?.rootMessageId
                    ? messageById.get(comment.replyToMsgId)
                    : undefined;
                return (
                  <MessageBubble
                    key={comment.id}
                    message={comment}
                    chatKind="group"
                    glassBubble
                    showSenderName={!comment.out}
                    replyToMessage={replyTarget}
                    onReply={
                      permissions.canSendMessages
                        ? (msg) => {
                            setReplyTo(msg);
                            textareaRef.current?.focus();
                          }
                        : undefined
                    }
                    onOpenSenderProfile={handleOpenProfileSafe}
                    onOpenAvatar={onOpenAvatar}
                    onOpenUsername={onOpenUsername}
                    onOpenPhone={onOpenPhone}
                    onOpenPhotoViewer={handleOpenPhotoViewer}
                    onNotify={onNotify}
                  />
                );
              })}
            </>
          )}
        </div>

        {/* Bottom frosted glass composer */}
        <div className="relative z-20 border-t border-white/[0.14] px-3.5 py-2.5">
          {!permissions.canSendMessages ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[22px] border border-white/[0.2] bg-white/[0.1] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-xl">
              <div className="flex min-w-0 items-center gap-2 text-xs text-white/85">
                <Lock className="h-4 w-4 shrink-0 text-white/75" />
                <span className="truncate">
                  {permissions.restrictionReason || 'Комментирование ограничено'}
                </span>
              </div>
              {permissions.needsJoin && (
                <button
                  type="button"
                  onClick={() => void handleJoinDiscussion()}
                  disabled={joining}
                  className="tap-bounce inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.92] px-4 py-1.5 text-xs font-semibold text-[#0b1120] shadow-[0_4px_14px_rgba(255,255,255,0.25)] hover:bg-white disabled:opacity-50 cursor-pointer"
                >
                  {joining ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  Вступить
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {/* Reply chip */}
              {replyTo && (
                <div className="flex items-center gap-2 rounded-[18px] border border-white/[0.2] bg-white/[0.11] px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.26)] backdrop-blur-xl">
                  <Reply className="h-3.5 w-3.5 shrink-0 text-white/85" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold text-white">
                      {replyTo.out ? 'Ваш комментарий' : replyTo.senderName || 'Участник'}
                    </div>
                    <div className="truncate text-[11.5px] text-white/65">
                      {getReplySnippet(replyTo)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Отменить ответ"
                    className="rounded-full p-1 text-white/65 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Attachment preview */}
              {attachment && (
                <div className="flex items-center gap-2.5 rounded-[20px] border border-white/[0.22] bg-white/[0.12] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.26)] backdrop-blur-xl">
                  {attachment.previewUrl ? (
                    <img
                      src={attachment.previewUrl}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-xl object-cover border border-white/25"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15">
                      {attachment.kind === 'video' ? (
                        <Film className="h-5 w-5 text-white" />
                      ) : (
                        <FileText className="h-5 w-5 text-white" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-white">
                      {attachment.file.name || 'Вложение'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-white/65">
                      {uploadProgress !== null
                        ? `Загрузка: ${uploadProgress}%`
                        : `${(attachment.file.size / 1024).toFixed(0)} КБ`}
                    </div>
                    {uploadProgress !== null && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/20">
                        <div
                          className="h-full rounded-full bg-white transition-all duration-150"
                          style={{width: `${Math.max(4, uploadProgress)}%`}}
                        />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearAttachment}
                    disabled={sending}
                    aria-label="Удалить вложение"
                    className="rounded-full p-1.5 text-white/70 hover:bg-white/15 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Composer bar */}
              <div className="flex items-end gap-2">
                {/* Attach button + popover */}
                <div ref={attachMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setAttachMenuOpen((v) => !v)}
                    disabled={sending}
                    title={canAttachAny ? 'Прикрепить вложение' : 'Вложения запрещены в группе'}
                    aria-label="Прикрепить вложение"
                    className={`tap-bounce flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-xl transition-colors cursor-pointer disabled:opacity-40 ${
                      canAttachAny
                        ? 'border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] hover:bg-white/[0.22]'
                        : 'border-white/[0.12] bg-white/[0.06] text-white/40'
                    }`}
                  >
                    {canAttachAny ? (
                      <Paperclip className="h-4.5 w-4.5" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                  </button>

                  {attachMenuOpen && (
                    <div className="absolute bottom-12 left-0 z-30 w-52 overflow-hidden rounded-[22px] border border-white/[0.22] bg-[#0c1220]/75 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_18px_40px_rgba(0,0,0,0.5)] backdrop-blur-3xl">
                      <button
                        type="button"
                        onClick={() => {
                          if (!permissions.canSendPhotos) {
                            onNotify('В этой группе запрещено отправлять фото');
                            setAttachMenuOpen(false);
                            return;
                          }
                          photoInputRef.current?.click();
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                          permissions.canSendPhotos
                            ? 'text-white hover:bg-white/[0.14]'
                            : 'text-white/40 hover:bg-white/[0.06]'
                        }`}
                      >
                        <ImageIcon className="h-4 w-4 shrink-0 text-white/90" />
                        <span className="flex-1">Фото</span>
                        {!permissions.canSendPhotos && (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-white/50" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!permissions.canSendVideos) {
                            onNotify('В этой группе запрещено отправлять видео');
                            setAttachMenuOpen(false);
                            return;
                          }
                          videoInputRef.current?.click();
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                          permissions.canSendVideos
                            ? 'text-white hover:bg-white/[0.14]'
                            : 'text-white/40 hover:bg-white/[0.06]'
                        }`}
                      >
                        <Film className="h-4 w-4 shrink-0 text-white/90" />
                        <span className="flex-1">Видео</span>
                        {!permissions.canSendVideos && (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-white/50" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!permissions.canSendFiles) {
                            onNotify('В этой группе запрещено отправлять файлы');
                            setAttachMenuOpen(false);
                            return;
                          }
                          fileInputRef.current?.click();
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                          permissions.canSendFiles
                            ? 'text-white hover:bg-white/[0.14]'
                            : 'text-white/40 hover:bg-white/[0.06]'
                        }`}
                      >
                        <FileText className="h-4 w-4 shrink-0 text-white/90" />
                        <span className="flex-1">Файл</span>
                        {!permissions.canSendFiles && (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-white/50" />
                        )}
                      </button>
                    </div>
                  )}

                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleSelectFile(e, 'photo')}
                  />
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => handleSelectFile(e, 'video')}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => handleSelectFile(e, 'file')}
                  />
                </div>

                {/* Textarea */}
                <div className="relative flex min-w-0 flex-1 items-end gap-1.5 rounded-[22px] border border-white/[0.22] bg-white/[0.12] px-2.5 py-2 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] focus-within:border-white/[0.38] focus-within:bg-white/[0.16]">
                  {showCommentEmoji && (
                    <div className="fixed inset-x-3 bottom-[84px] z-40 mx-auto max-w-md sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:mb-2 sm:w-80">
                      <StandardEmojiPicker
                        compact
                        onSelectEmoji={(emoji) => {
                          const el = textareaRef.current;
                          setDraft((prev) => {
                            const start =
                              el && typeof el.selectionStart === 'number'
                                ? el.selectionStart
                                : prev.length;
                            const end =
                              el && typeof el.selectionEnd === 'number'
                                ? el.selectionEnd
                                : start;
                            const next = prev.slice(0, start) + emoji + prev.slice(end);
                            const caret = start + emoji.length;
                            window.requestAnimationFrame(() => {
                              const target = textareaRef.current;
                              if (!target) return;
                              target.style.height = 'auto';
                              target.style.height = `${Math.min(112, target.scrollHeight)}px`;
                              target.focus();
                              try {
                                target.setSelectionRange(caret, caret);
                              } catch {
                                // ignore
                              }
                            });
                            return next;
                          });
                        }}
                        onClose={() => setShowCommentEmoji(false)}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setShowCommentEmoji((v) => !v)}
                    title="Эмодзи"
                    aria-label="Добавить эмодзи"
                    className={`tap-bounce flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                      showCommentEmoji
                        ? 'bg-sky-400/25 text-sky-300'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <Smile className="h-[18px] w-[18px]" />
                  </button>
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={draft}
                    disabled={sending}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      e.currentTarget.style.height = 'auto';
                      e.currentTarget.style.height = `${Math.min(112, e.currentTarget.scrollHeight)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      attachment ? 'Подпись...' : 'Написать комментарий...'
                    }
                    className="max-h-28 w-full resize-none bg-transparent text-[14px] leading-snug text-white placeholder-white/55 outline-none"
                  />
                </div>

                {/* Send button (white pill circle matching ChatAttachAlert primary action) */}
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!canSendNow}
                  aria-label="Отправить комментарий"
                  className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.92] text-[#0b1120] shadow-[0_4px_14px_rgba(255,255,255,0.25)] transition-all hover:bg-white disabled:border disabled:border-white/[0.18] disabled:bg-white/[0.1] disabled:text-white/35 disabled:shadow-none cursor-pointer disabled:cursor-default"
                >
                  {sending ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {activePhotoViewer && (
        <MediaViewer
          message={activePhotoViewer.message}
          photoUrl={activePhotoViewer.photoUrl}
          items={commentPhotoMessages}
          onClose={() => setActivePhotoViewer(null)}
          onNotify={onNotify}
        />
      )}
    </div>,
    document.body
  );
};
