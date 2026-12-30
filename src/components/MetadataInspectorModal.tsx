import React, {useEffect, useMemo, useState} from 'react';
import ReactDOM from 'react-dom';
import bigInt from 'big-integer';
import {Api} from 'teleproto';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSearch,
  Link2,
  Loader2,
  Smartphone,
  X,
} from 'lucide-react';
import type {ChatMessage} from '../types/telegram';
import {inspectUrlInfo} from '../services/osintService';
import {telegramService} from '../services/telegramClient';
import {
  extractDeviceMetadataFromBytes,
  type ExtractedDeviceMeta,
} from '../utils/mediaDeviceMeta';
import {
  copyTextToClipboard,
  hapticImpactLight,
  openExternalLink,
  pushBackHandler,
} from '../utils/native';

interface MetadataInspectorModalProps {
  open: boolean;
  url?: string | null;
  message?: ChatMessage | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

function isDeviceInspectableMedia(message?: ChatMessage | null): boolean {
  const m = message?.media;
  if (!m) return false;
  if (m.isAnimatedTgs || m.isVideoSticker) return false;
  return m.type === 'photo' || m.type === 'video' || m.type === 'voice' || Boolean(m.isRound);
}

function toUint8(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return null;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatTimestamp(unixSec?: number): string {
  if (!unixSec) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(unixSec * 1000));
}

const MAX_HEADER_BYTES = 262144; // 256 KB
const TAIL_BYTES = 131072; // 128 KB
const CHUNK_SIZE = 65536; // 64 KB

export const MetadataInspectorModal: React.FC<MetadataInspectorModalProps> = ({
  open,
  url,
  message,
  onClose,
  onNotify,
}) => {
  const [deviceMeta, setDeviceMeta] = useState<ExtractedDeviceMeta | null>(null);
  const [deviceLoading, setDeviceLoading] = useState(false);

  const urlInfo = useMemo(() => (url ? inspectUrlInfo(url) : null), [url]);

  const extractedUrls = useMemo(() => {
    if (!message?.text) return [];
    const matches = message.text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+|t\.me\/[^\s<>"{}|\\^`[\]]+/gi);
    return matches ? Array.from(new Set(matches)).slice(0, 6) : [];
  }, [message?.text]);

  const canInspectDevice = open && isDeviceInspectableMedia(message);

  useEffect(() => {
    if (!canInspectDevice || !message?.media) {
      setDeviceMeta(null);
      setDeviceLoading(false);
      return;
    }

    let cancelled = false;
    const mediaType = message.media.isRound ? 'video' : message.media.type;

    const run = async () => {
      setDeviceLoading(true);
      setDeviceMeta(null);

      try {
        const client = telegramService.getRawClient();
        const rawMsg = message.rawMessage as Api.Message | undefined;
        if (!client || !rawMsg?.media) {
          if (!cancelled) {
            setDeviceMeta({
              device: null,
              make: null,
              model: null,
              software: null,
              lens: null,
              capturedAt: null,
              note: 'Не удалось прочитать файл сообщения (нет активного подключения)',
            });
          }
          return;
        }

        let bytes: Uint8Array | null = null;

        if (rawMsg.media instanceof Api.MessageMediaPhoto) {
          const raw = await client.downloadMedia(rawMsg, {});
          bytes = toUint8(raw);
        } else if (
          rawMsg.media instanceof Api.MessageMediaDocument &&
          rawMsg.media.document instanceof Api.Document
        ) {
          const doc = rawMsg.media.document;
          const location = new Api.InputDocumentFileLocation({
            id: doc.id,
            accessHash: doc.accessHash,
            fileReference: doc.fileReference,
            thumbSize: '',
          });

          const headChunks: Uint8Array[] = [];
          let read = 0;
          for await (const rawChunk of client.iterDownload(location, {
            requestSize: CHUNK_SIZE,
            dcId: doc.dcId,
          })) {
            if (cancelled) return;
            const c = toUint8(rawChunk);
            if (!c || c.byteLength === 0) break;
            headChunks.push(c);
            read += c.byteLength;
            if (read >= MAX_HEADER_BYTES) break;
          }

          const headBytes = concatBytes(headChunks);
          let parsed = extractDeviceMetadataFromBytes(headBytes, mediaType);

          // MP4 / QuickTime video & round messages often keep moov/udta metadata near EOF
          const totalSize = Number(doc.size?.toString?.() ?? message.media?.size ?? 0);
          if (
            !parsed.device &&
            (mediaType === 'video' || message.media?.isRound) &&
            Number.isFinite(totalSize) &&
            totalSize > MAX_HEADER_BYTES + 65536
          ) {
            const alignedOffset = Math.max(
              0,
              Math.floor((totalSize - TAIL_BYTES) / 4096) * 4096
            );
            const tailChunks: Uint8Array[] = [];
            let tailRead = 0;
            try {
              for await (const rawChunk of client.iterDownload(location, {
                requestSize: CHUNK_SIZE,
                offset: bigInt(alignedOffset),
                dcId: doc.dcId,
              })) {
                if (cancelled) return;
                const c = toUint8(rawChunk);
                if (!c || c.byteLength === 0) break;
                tailChunks.push(c);
                tailRead += c.byteLength;
                if (tailRead >= TAIL_BYTES + 4096) break;
              }
              if (tailChunks.length > 0) {
                const tailParsed = extractDeviceMetadataFromBytes(
                  concatBytes(tailChunks),
                  mediaType
                );
                if (tailParsed.device || tailParsed.software) {
                  parsed = {
                    device: tailParsed.device ?? parsed.device,
                    make: tailParsed.make ?? parsed.make,
                    model: tailParsed.model ?? parsed.model,
                    software: tailParsed.software ?? parsed.software,
                    lens: tailParsed.lens ?? parsed.lens,
                    capturedAt: tailParsed.capturedAt ?? parsed.capturedAt,
                    note: tailParsed.device ? null : parsed.note,
                  };
                }
              }
            } catch {
              // ignore tail read failures and keep head result
            }
          }

          if (!cancelled) {
            setDeviceMeta(parsed);
          }
          return;
        }

        if (!cancelled) {
          if (bytes && bytes.byteLength > 0) {
            setDeviceMeta(extractDeviceMetadataFromBytes(bytes, mediaType));
          } else {
            setDeviceMeta(extractDeviceMetadataFromBytes(new Uint8Array(0), mediaType));
          }
        }
      } catch {
        if (!cancelled) {
          setDeviceMeta({
            device: null,
            make: null,
            model: null,
            software: null,
            lens: null,
            capturedAt: null,
            note: 'Не удалось прочитать метаданные устройства из файла',
          });
        }
      } finally {
        if (!cancelled) setDeviceLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [canInspectDevice, message?.id, message?.chatId, message?.media, message?.rawMessage]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
    };
  }, [open, onClose]);

  if (!open || (!url && !message)) return null;

  const copyVal = async (val: string, label: string) => {
    hapticImpactLight();
    const ok = await copyTextToClipboard(val);
    onNotify?.(ok ? `${label} скопирован` : 'Не удалось скопировать');
  };

  const renderRow = (label: string, value: string, copyable = false) => (
    <div key={label} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[12.5px]">
      <span className="shrink-0 text-[#9CA3AF]">{label}</span>
      {copyable ? (
        <button
          type="button"
          onClick={() => void copyVal(value, label)}
          className="inline-flex min-w-0 items-center gap-1.5 text-right font-mono-num text-[#F3F4F6] hover:text-[#7DD3FC] cursor-pointer"
        >
          <span className="break-all">{value}</span>
          <Copy className="h-3 w-3 shrink-0 text-[#7DD3FC]" />
        </button>
      ) : (
        <span className="break-all text-right font-medium text-[#F3F4F6]">{value}</span>
      )}
    </div>
  );

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card flex max-h-[86dvh] w-full sm:max-w-[440px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/[0.14] shadow-2xl animate-modal-in"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-[#38BDF8]">
              {urlInfo ? <Link2 className="h-5 w-5" /> : <FileSearch className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
                {urlInfo ? 'Инспектор ссылки' : 'Метаданные медиа'}
              </h2>
              <p className="truncate text-[11.5px] text-[#9CA3AF]">
                {urlInfo ? urlInfo.host : `ID #${message?.id}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть инспектор"
            className="dark-glass-btn tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#CBD5E1] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 tg-scroll">
          {/* URL Inspection Section */}
          {urlInfo && (
            <>
              <div
                className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-[12.5px] ${
                  urlInfo.warnings.length > 0
                    ? 'border-amber-400/30 bg-amber-500/12 text-amber-100'
                    : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-100'
                }`}
              >
                {urlInfo.warnings.length > 0 ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                )}
                <div className="space-y-1">
                  {urlInfo.warnings.length > 0 ? (
                    urlInfo.warnings.map((w) => <div key={w}>{w}</div>)
                  ) : (
                    <div>Подозрительных признаков редиректа или подмены не обнаружено.</div>
                  )}
                </div>
              </div>

              <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl">
                {renderRow('Протокол', urlInfo.protocol)}
                {renderRow('Домен', urlInfo.host, true)}
                {urlInfo.isTelegramLink && urlInfo.telegramType && renderRow('Тип t.me', urlInfo.telegramType)}
                {urlInfo.isTelegramLink && urlInfo.telegramTarget && renderRow('Цель', urlInfo.telegramTarget, true)}
                {renderRow('Путь', urlInfo.pathname)}
                {urlInfo.hash && renderRow('Якорь', urlInfo.hash)}
                {renderRow('Полный URL', urlInfo.raw, true)}
              </div>

              {urlInfo.queryParams.length > 0 && (
                <section className="space-y-2">
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                    Параметры запроса ({urlInfo.queryParams.length})
                  </div>
                  <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl">
                    {urlInfo.queryParams.map(([k, v], i) => renderRow(k, v, i >= 0))}
                  </div>
                </section>
              )}

              <button
                type="button"
                onClick={() => openExternalLink(urlInfo.raw)}
                className="dark-glass-btn tap-bounce flex h-10 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-semibold text-[#7DD3FC] cursor-pointer"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Открыть в браузере</span>
              </button>
            </>
          )}

          {/* Message & File Metadata Section */}
          {message && (
            <>
              {/* Device Info Section (Photo / Video / Voice / Round video) */}
              {isDeviceInspectableMedia(message) && (
                <section className="space-y-2">
                  <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#7DD3FC]">
                    <Smartphone className="h-3.5 w-3.5" />
                    <span>Устройство</span>
                  </div>
                  <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl border border-sky-400/20">
                    {deviceLoading ? (
                      <div className="flex items-center gap-2.5 px-3.5 py-3 text-[12.5px] text-[#CBD5E1]">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#38BDF8]" />
                        <span>Анализируем файл…</span>
                      </div>
                    ) : deviceMeta ? (
                      <>
                        {renderRow(
                          'Устройство',
                          deviceMeta.device ?? 'Не определено',
                          Boolean(deviceMeta.device)
                        )}
                        {deviceMeta.software &&
                          renderRow('Программа / кодек', deviceMeta.software, true)}
                        {deviceMeta.lens && renderRow('Объектив', deviceMeta.lens)}
                        {deviceMeta.capturedAt &&
                          renderRow('Дата съёмки', deviceMeta.capturedAt)}
                        {!deviceMeta.device && deviceMeta.note && (
                          <div className="px-3.5 py-2.5 text-[11.5px] leading-snug text-[#9CA3AF]">
                            {deviceMeta.note}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="px-3.5 py-2.5 text-[12px] text-[#9CA3AF]">
                        Данные устройства не найдены
                      </div>
                    )}
                  </div>
                </section>
              )}

              <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl">
                {renderRow('ID сообщения', String(message.id), true)}
                {renderRow('ID чата', message.chatId, true)}
                {message.senderId && renderRow('ID отправителя', message.senderId, true)}
                {renderRow('Отправлено', formatTimestamp(message.date))}
                {message.editDate && renderRow('Изменено', formatTimestamp(message.editDate))}
                {message.forwardedFrom && renderRow('Переслано от', message.forwardedFrom)}
                {message.forwardedFromId && renderRow('ID источника', message.forwardedFromId, true)}
                {message.forwardedFromDate && renderRow('Дата оригинала', formatTimestamp(message.forwardedFromDate))}
                {typeof message.views === 'number' && renderRow('Просмотры', message.views.toLocaleString('ru-RU'))}
                {message.viaBotUsername && renderRow('Через бота', `@${message.viaBotUsername}`)}
              </div>

              {message.media && (
                <section className="space-y-2">
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                    Параметры вложения
                  </div>
                  <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl">
                    {renderRow('Тип медиа', message.media.isRound ? 'Видеосообщение' : message.media.type)}
                    {message.media.docId && renderRow('ID документа', message.media.docId, true)}
                    {message.media.fileName && renderRow('Имя файла', message.media.fileName, true)}
                    {message.media.mimeType && renderRow('MIME-тип', message.media.mimeType, true)}
                    {message.media.size !== undefined && renderRow('Размер', formatFileSize(message.media.size))}
                    {message.media.width && message.media.height &&
                      renderRow('Разрешение', `${message.media.width} × ${message.media.height}`)}
                    {message.media.duration !== undefined &&
                      renderRow('Длительность', formatDuration(message.media.duration))}
                    {message.media.title && renderRow('Название', message.media.title)}
                    {message.media.performer && renderRow('Исполнитель', message.media.performer)}
                  </div>
                </section>
              )}

              {extractedUrls.length > 0 && (
                <section className="space-y-2">
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                    Найденные ссылки ({extractedUrls.length})
                  </div>
                  <div className="space-y-1.5">
                    {extractedUrls.map((u) => {
                      const info = inspectUrlInfo(u);
                      return (
                        <div key={u} className="glass-subcard rounded-2xl px-3.5 py-2.5 text-[12px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-semibold text-[#7DD3FC]">{info.host}</span>
                            {info.warnings.length > 0 && (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                            )}
                          </div>
                          <div className="mt-0.5 break-all text-[11px] text-[#9CA3AF]">{u}</div>
                          {info.telegramType && (
                            <div className="mt-1 text-[11px] text-emerald-300">
                              {info.telegramType}
                              {info.telegramTarget ? `: ${info.telegramTarget}` : ''}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
