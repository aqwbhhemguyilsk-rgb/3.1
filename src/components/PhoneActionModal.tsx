import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  Check,
  Copy,
  Loader2,
  MessageCircle,
  Phone,
  PhoneCall,
  UserX,
  X,
} from 'lucide-react';
import type { ChatDialog } from '../types/telegram';
import {
  checkPhoneInTelegram,
  normalizePhoneNumber,
  type ResolvedPhoneResult,
} from '../services/phoneResolveService';
import { telegramService } from '../services/telegramClient';
import { triggerHaptic } from '../utils/native';
import { useSheetDragToDismiss } from '../utils/useSheetDragToDismiss';
import { Avatar } from './Avatar';

interface PhoneActionModalProps {
  rawPhone: string | null;
  onClose: () => void;
  onOpenChat: (dialog: ChatDialog) => void;
  onStartTelegramCall: (userId: string, fullName: string) => void;
  onNotify: (msg: string) => void;
}

export const PhoneActionModal: React.FC<PhoneActionModalProps> = ({
  rawPhone,
  onClose,
  onOpenChat,
  onStartTelegramCall,
  onNotify,
}) => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ResolvedPhoneResult | null>(null);
  const [copied, setCopied] = useState(false);
  const { sheetRef, backdropRef, dragHandleProps } = useSheetDragToDismiss({
    onClose,
    resetKey: rawPhone,
  });

  useEffect(() => {
    if (!rawPhone) {
      setResult(null);
      setLoading(false);
      setCopied(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setResult(null);
    setCopied(false);

    const normalized = normalizePhoneNumber(rawPhone) || rawPhone.trim();
    const client = telegramService.getRawClient();
    if (!client) {
      setResult({ registered: false, phone: normalized });
      setLoading(false);
      return;
    }

    checkPhoneInTelegram(client, rawPhone)
      .then((res) => {
        if (cancelled) return;
        if (res.registered && res.user) {
          telegramService.registerResolvedUser(res.user);
        }
        setResult(res);
      })
      .catch(() => {
        if (cancelled) return;
        setResult({ registered: false, phone: normalized });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawPhone]);

  useEffect(() => {
    if (!rawPhone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [rawPhone, onClose]);

  if (!rawPhone) return null;

  const displayPhone = result?.phone || normalizePhoneNumber(rawPhone) || rawPhone.trim();
  const telHref = `tel:${displayPhone.replace(/[^\d+]/g, '')}`;

  const handleCopyPhone = () => {
    triggerHaptic('light');
    navigator.clipboard?.writeText(displayPhone).catch(() => {});
    setCopied(true);
    onNotify('Номер скопирован');
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleMobileCall = () => {
    triggerHaptic('light');
    onClose();
    window.location.href = telHref;
  };

  const handleOpenTelegramChat = () => {
    if (!result?.user) return;
    triggerHaptic('medium');
    const dialog = telegramService.registerResolvedUser(result.user);
    onClose();
    onOpenChat(dialog);
  };

  const handleTelegramCall = () => {
    if (!result?.userId || !result.fullName) return;
    triggerHaptic('medium');
    onClose();
    onStartTelegramCall(result.userId, result.fullName);
  };

  return ReactDOM.createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/70 p-3 sm:p-4 backdrop-blur-sm animate-backdrop-in"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className="glass-card relative w-full max-w-sm overflow-hidden rounded-3xl border border-white/20 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.65)] animate-modal-in safe-pb"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle for mobile sheet feel */}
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
          aria-label="Закрыть"
          className="dark-glass-btn tap-bounce absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-sky-400/25 bg-sky-500/15">
              <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            </div>
            <p className="mt-4 text-[14px] font-medium text-[#F3F4F6]">
              Проверка номера в Telegram...
            </p>
            <p className="mt-1 font-mono-num text-[12.5px] text-[#9CA3AF]">
              {displayPhone}
            </p>
          </div>
        ) : result?.registered && result.userId ? (
          <div>
            {/* Registered user card */}
            <div className="flex flex-col items-center pt-1 text-center">
              <Avatar
                id={result.userId}
                title={result.fullName || displayPhone}
                size="xl"
              />
              <h4 className="mt-3 text-[17px] font-semibold text-[#F3F4F6] break-words">
                {result.fullName}
              </h4>
              {result.username && (
                <p className="mt-0.5 text-[13px] text-sky-400">
                  @{result.username}
                </p>
              )}
              <p className="mt-1 font-mono-num text-[12.5px] text-[#9CA3AF]">
                {displayPhone}
              </p>
            </div>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={handleOpenTelegramChat}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-sky-300/45 bg-sky-500/85 px-4 text-[14px] font-semibold text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(14,165,233,0.35),inset_0_1px_1px_rgba(255,255,255,0.45)] transition-all hover:bg-sky-400 active:scale-[0.98] cursor-pointer"
              >
                <MessageCircle className="h-[18px] w-[18px]" />
                <span>Написать в Telegram</span>
              </button>

              {!result.user?.bot && (
                <button
                  type="button"
                  onClick={handleTelegramCall}
                  className="glass-subcard flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-medium text-[#F3F4F6] transition-all hover:bg-white/[0.12] active:scale-[0.98] cursor-pointer"
                >
                  <Phone className="h-4 w-4 text-emerald-400" />
                  <span>Позвонить в Luna</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleMobileCall}
                className="glass-subcard flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-medium text-[#E5E7EB] transition-all hover:bg-white/[0.12] active:scale-[0.98] cursor-pointer"
              >
                <PhoneCall className="h-4 w-4 text-sky-400" />
                <span>Позвонить по мобильной связи</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPhone}
                className="glass-subcard flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-medium text-[#E5E7EB] transition-all hover:bg-white/[0.12] active:scale-[0.98] cursor-pointer"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4 text-[#9CA3AF]" />
                )}
                <span>{copied ? 'Номер скопирован' : 'Скопировать номер'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div>
            {/* Not registered state */}
            <div className="flex flex-col items-center pt-2 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-white/[0.07] text-[#9CA3AF]">
                <UserX className="h-7 w-7" />
              </div>
              <h4 className="mt-3.5 font-mono-num text-[17px] font-semibold text-[#F3F4F6]">
                {displayPhone}
              </h4>
              <p className="mt-1.5 max-w-[260px] text-[13px] leading-relaxed text-[#9CA3AF]">
                Этот номер ещё не зарегистрирован в Telegram
              </p>
            </div>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={handleMobileCall}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-sky-300/45 bg-sky-500/85 px-4 text-[14px] font-semibold text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(14,165,233,0.35),inset_0_1px_1px_rgba(255,255,255,0.45)] transition-all hover:bg-sky-400 active:scale-[0.98] cursor-pointer"
              >
                <PhoneCall className="h-[18px] w-[18px]" />
                <span>Позвонить</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPhone}
                className="glass-subcard flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-medium text-[#E5E7EB] transition-all hover:bg-white/[0.12] active:scale-[0.98] cursor-pointer"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4 text-[#9CA3AF]" />
                )}
                <span>{copied ? 'Номер скопирован' : 'Скопировать номер'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
