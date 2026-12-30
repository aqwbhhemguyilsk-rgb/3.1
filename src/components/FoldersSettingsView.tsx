import React, {useMemo, useState} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  FolderPlus,
  Folders,
  Loader2,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {AccountDialogFilter, ChatDialog} from '../types/telegram';
import {telegramService} from '../services/telegramClient';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {
  FOLDER_EMOJI_PRESETS,
  FOLDER_PRESETS,
  MAX_FOLDER_TITLE_LENGTH,
  countMatchingDialogs,
  createEmptyDialogFilter,
  describeDialogFilter,
  getDialogTypeLabel,
  getNextDialogFilterId,
  hasAnyFilterInclusion,
  isPresetActive,
  sanitizeFolderTitle,
  type FolderPresetId,
} from '../utils/dialogFilters';
import {Avatar} from './Avatar';
import {ToggleSwitch} from './ToggleSwitch';

interface FoldersSettingsViewProps {
  folders: AccountDialogFilter[];
  dialogs: ChatDialog[];
  onFoldersChange: (next: AccountDialogFilter[]) => void;
  onRefreshFolders?: () => Promise<AccountDialogFilter[] | null>;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

type EditorMode = 'list' | 'edit';
type PickerTarget = 'include' | 'exclude' | null;

export const FoldersSettingsView: React.FC<FoldersSettingsViewProps> = ({
  folders,
  dialogs,
  onFoldersChange,
  onRefreshFolders,
  onBack,
  onNotify,
}) => {
  const [mode, setMode] = useState<EditorMode>('list');
  const [editingIsNew, setEditingIsNew] = useState(false);
  const [draft, setDraft] = useState<AccountDialogFilter | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [showExclusions, setShowExclusions] = useState(false);

  const dialogByPeerKey = useMemo(() => {
    const map = new Map<string, ChatDialog>();
    for (const d of dialogs) {
      if (d.peerKey && !map.has(d.peerKey)) {
        map.set(d.peerKey, d);
      }
    }
    return map;
  }, [dialogs]);

  const sortedDialogsForPicker = useMemo(() => {
    const seen = new Set<string>();
    const unique: ChatDialog[] = [];
    for (const d of dialogs) {
      if (!d.peerKey || seen.has(d.peerKey)) continue;
      seen.add(d.peerKey);
      unique.push(d);
    }
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return unique;
    return unique.filter((d) => {
      return (
        d.title.toLowerCase().includes(q) ||
        (d.username ? `@${d.username}`.toLowerCase().includes(q) : false) ||
        getDialogTypeLabel(d).toLowerCase().includes(q)
      );
    });
  }, [dialogs, pickerQuery]);

  const matchedPreviewCount = useMemo(() => {
    if (!draft) return 0;
    return countMatchingDialogs(dialogs, draft);
  }, [dialogs, draft]);

  const handleOpenCreate = () => {
    hapticSelection();
    const nextId = getNextDialogFilterId(folders);
    setDraft(createEmptyDialogFilter(nextId));
    setEditingIsNew(true);
    setShowExclusions(false);
    setPickerTarget(null);
    setMode('edit');
  };

  const handleOpenEdit = (folder: AccountDialogFilter) => {
    hapticSelection();
    setDraft({
      ...folder,
      pinnedPeerKeys: [...folder.pinnedPeerKeys],
      includePeerKeys: [...folder.includePeerKeys],
      excludePeerKeys: [...folder.excludePeerKeys],
    });
    setEditingIsNew(false);
    setShowExclusions(
      folder.excludeMuted ||
        folder.excludeRead ||
        folder.excludeArchived ||
        folder.excludePeerKeys.length > 0
    );
    setPickerTarget(null);
    setMode('edit');
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    hapticSelection();
    setRefreshing(true);
    try {
      const fresh = onRefreshFolders
        ? await onRefreshFolders()
        : await telegramService.getDialogFilters();
      if (fresh) {
        onFoldersChange(fresh);
        onNotify?.('Папки синхронизированы с Telegram');
      } else {
        onNotify?.('Не удалось обновить папки');
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось обновить папки'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleApplyPreset = (presetId: FolderPresetId) => {
    if (!draft) return;
    const preset = FOLDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    hapticSelection();
    setDraft({
      ...draft,
      title: draft.title.trim() ? draft.title : preset.defaultTitle,
      emoticon: draft.emoticon || preset.emoticon,
      ...preset.flags,
    });
  };

  const toggleDraftFlag = (
    key:
      | 'contacts'
      | 'nonContacts'
      | 'groups'
      | 'broadcasts'
      | 'bots'
      | 'excludeMuted'
      | 'excludeRead'
      | 'excludeArchived'
  ) => {
    if (!draft) return;
    hapticSelection();
    setDraft({...draft, [key]: !draft[key]});
  };

  const togglePeerInDraft = (target: 'include' | 'exclude', peerKey: string) => {
    if (!draft || !peerKey) return;
    hapticSelection();
    if (target === 'include') {
      const exists =
        draft.includePeerKeys.includes(peerKey) ||
        draft.pinnedPeerKeys.includes(peerKey);
      if (exists) {
        setDraft({
          ...draft,
          includePeerKeys: draft.includePeerKeys.filter((k) => k !== peerKey),
          pinnedPeerKeys: draft.pinnedPeerKeys.filter((k) => k !== peerKey),
        });
      } else {
        setDraft({
          ...draft,
          includePeerKeys: [...draft.includePeerKeys, peerKey],
          excludePeerKeys: draft.excludePeerKeys.filter((k) => k !== peerKey),
        });
      }
    } else {
      const exists = draft.excludePeerKeys.includes(peerKey);
      if (exists) {
        setDraft({
          ...draft,
          excludePeerKeys: draft.excludePeerKeys.filter((k) => k !== peerKey),
        });
      } else {
        setDraft({
          ...draft,
          excludePeerKeys: [...draft.excludePeerKeys, peerKey],
          includePeerKeys: draft.includePeerKeys.filter((k) => k !== peerKey),
          pinnedPeerKeys: draft.pinnedPeerKeys.filter((k) => k !== peerKey),
        });
      }
    }
  };

  const handleSaveDraft = async () => {
    if (!draft || saving) return;
    const cleanTitle = sanitizeFolderTitle(draft.title);
    if (!cleanTitle) {
      onNotify?.('Введите название папки');
      return;
    }
    if (!hasAnyFilterInclusion(draft)) {
      onNotify?.('Выберите хотя бы один тип чатов или отдельный чат');
      return;
    }
    const payload: AccountDialogFilter = {
      ...draft,
      title: cleanTitle,
      emoticon: draft.emoticon || undefined,
    };

    setSaving(true);
    try {
      await telegramService.saveDialogFilter(payload);
      hapticImpactLight();
      const fresh = onRefreshFolders
        ? await onRefreshFolders()
        : await telegramService.getDialogFilters().catch(() => null);
      if (fresh) {
        onFoldersChange(fresh);
      } else {
        const nextList = editingIsNew
          ? [...folders.filter((f) => f.id !== payload.id), payload]
          : folders.map((f) => (f.id === payload.id ? payload : f));
        onFoldersChange(nextList);
      }
      onNotify?.(editingIsNew ? 'Папка создана' : 'Папка сохранена');
      setDraft(null);
      setPickerTarget(null);
      setMode('list');
    } catch (err) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось сохранить папку'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFolder = async (folder: AccountDialogFilter) => {
    if (deletingId !== null) return;
    setDeletingId(folder.id);
    try {
      await telegramService.deleteDialogFilter(folder.id, folder.isChatlist);
      hapticImpactLight();
      const nextLocal = folders.filter((f) => f.id !== folder.id);
      onFoldersChange(nextLocal);
      setConfirmDeleteId(null);
      onNotify?.(`Папка «${folder.title}» удалена`);
      if (onRefreshFolders) {
        void onRefreshFolders().then((fresh) => {
          if (fresh) onFoldersChange(fresh);
        });
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось удалить папку'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleMoveFolder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= folders.length || reordering) return;
    hapticSelection();
    const reordered = [...folders];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const prev = folders;
    onFoldersChange(reordered);
    setReordering(true);
    try {
      await telegramService.reorderDialogFilters(reordered.map((f) => f.id));
    } catch (err) {
      onFoldersChange(prev);
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось изменить порядок папок'
      );
    } finally {
      setReordering(false);
    }
  };

  const cleanTitle = draft ? sanitizeFolderTitle(draft.title) : '';
  const canSave = Boolean(draft && cleanTitle && hasAnyFilterInclusion(draft) && !saving);

  // Sub-modal: Searchable multi-select chat picker
  if (mode === 'edit' && draft && pickerTarget) {
    const selectedSet = new Set(
      pickerTarget === 'include'
        ? [...draft.pinnedPeerKeys, ...draft.includePeerKeys]
        : draft.excludePeerKeys
    );
    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              setPickerTarget(null);
              setPickerQuery('');
            }}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Назад</span>
          </button>

          <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
            {pickerTarget === 'include' ? 'Добавить чаты' : 'Исключить чаты'}
          </h1>

          <button
            type="button"
            onClick={() => {
              hapticImpactLight();
              setPickerTarget(null);
              setPickerQuery('');
            }}
            aria-label="Готово"
            title="Готово"
            className="glass-btn-accent tap-bounce flex h-9 min-w-[44px] items-center justify-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Check className="h-4 w-4 stroke-[2.8]" />
            {selectedSet.size > 0 && (
              <span className="font-mono-num text-[11px]">{selectedSet.size}</span>
            )}
          </button>
        </div>

        <div className="shrink-0 border-b border-white/[0.08] px-3.5 py-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-[#9CA3AF]" />
            <input
              type="text"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Поиск чата, @username или типа…"
              className="min-w-0 flex-1 bg-transparent text-[13.5px] text-[#F3F4F6] placeholder-[#6B7280] outline-none"
            />
            {pickerQuery && (
              <button
                type="button"
                onClick={() => setPickerQuery('')}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2 pb-[106px] space-y-1 tg-scroll">
          {sortedDialogsForPicker.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#9CA3AF]">
              Ничего не найдено
            </div>
          ) : (
            sortedDialogsForPicker.map((d) => {
              const selected = selectedSet.has(d.peerKey);
              return (
                <button
                  key={d.peerKey}
                  type="button"
                  onClick={() => togglePeerInDraft(pickerTarget, d.peerKey)}
                  className={`tap-bounce flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    selected ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <Avatar
                    id={d.id}
                    title={d.title}
                    size="sm"
                    isSaved={d.isSaved}
                    online={d.isOnline}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                      {d.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] text-[#9CA3AF]">
                      <span>{getDialogTypeLabel(d)}</span>
                      {d.username && <span>· @{d.username}</span>}
                      {d.isArchived && <span>· В архиве</span>}
                    </div>
                  </div>
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all ${
                      selected
                        ? pickerTarget === 'include'
                          ? 'border-[#38BDF8] bg-[#38BDF8] text-[#082F49]'
                          : 'border-red-400 bg-red-400 text-[#450A0A]'
                        : 'border-white/25 bg-transparent text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            hapticImpactLight();
            setPickerTarget(null);
            setPickerQuery('');
          }}
          aria-label="Подтвердить выбор чатов"
          title="Подтвердить выбор"
          className="glass-btn-accent tap-bounce fixed bottom-24 right-5 z-30 flex h-13 w-13 items-center justify-center rounded-full text-white shadow-[0_8px_24px_rgba(14,165,233,0.45)] cursor-pointer"
        >
          <Check className="h-6 w-6 stroke-[2.8]" />
          {selectedSet.size > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border border-white/40 bg-[#0B0D12] px-1 font-mono-num text-[10px] font-bold text-[#7DD3FC]">
              {selectedSet.size}
            </span>
          )}
        </button>
      </aside>
    );
  }

  // Editor view (Create / Edit folder)
  if (mode === 'edit' && draft) {
    const includedKeys = Array.from(
      new Set([...draft.pinnedPeerKeys, ...draft.includePeerKeys])
    );
    const excludedKeys = Array.from(new Set(draft.excludePeerKeys));

    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              setPickerTarget(null);
              setMode('list');
            }}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Отмена</span>
          </button>

          <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
            {editingIsNew ? 'Новая папка' : 'Редактировать'}
          </h1>

          <button
            type="button"
            onClick={() => void handleSaveDraft()}
            disabled={!canSave}
            className="glass-btn-accent tap-bounce flex h-9 min-w-[74px] items-center justify-center rounded-xl px-3 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Сохранить'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
          {/* Folder Name & Icon */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Название папки
              </h2>
              <span className="font-mono-num text-[11px] text-[#9CA3AF]">
                {cleanTitle.length}/{MAX_FOLDER_TITLE_LENGTH}
              </span>
            </div>

            <div className="glass-subcard rounded-2xl p-3 space-y-3">
              <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 py-2">
                {draft.emoticon && (
                  <span className="text-lg leading-none">{draft.emoticon}</span>
                )}
                <input
                  type="text"
                  value={draft.title}
                  maxLength={MAX_FOLDER_TITLE_LENGTH}
                  onChange={(e) => setDraft({...draft, title: e.target.value})}
                  placeholder="Например: Боты, Работа, Друзья"
                  className="min-w-0 flex-1 bg-transparent text-[14.5px] font-medium text-[#F3F4F6] placeholder-[#6B7280] outline-none"
                />
                {draft.title && (
                  <button
                    type="button"
                    onClick={() => setDraft({...draft, title: ''})}
                    className="text-[#9CA3AF] hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 tg-no-scrollbar">
                {FOLDER_EMOJI_PRESETS.map((emoji) => {
                  const active = (draft.emoticon || '') === emoji;
                  return (
                    <button
                      key={emoji || 'none'}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setDraft({...draft, emoticon: emoji});
                      }}
                      className={`flex h-9 min-w-[36px] shrink-0 items-center justify-center rounded-xl border px-2 text-sm transition-colors cursor-pointer ${
                        active
                          ? 'border-[#38BDF8]/70 bg-[#38BDF8]/20 text-white'
                          : 'border-white/[0.1] bg-white/[0.04] text-[#9CA3AF] hover:bg-white/[0.08]'
                      }`}
                      title={emoji ? `Иконка ${emoji}` : 'Без иконки'}
                    >
                      {emoji || '—'}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 1-tap Presets */}
          <section className="space-y-2">
            <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Быстрый выбор
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {FOLDER_PRESETS.map((preset) => {
                const active = isPresetActive(draft, preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.id)}
                    className={`tap-bounce inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#38BDF8]/65 bg-[#38BDF8]/20 text-white'
                        : 'border-white/[0.12] bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.09]'
                    }`}
                  >
                    <span>{preset.emoticon}</span>
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Chat Types */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Типы чатов
              </h2>
              <span className="font-mono-num text-[11px] text-[#7DD3FC]">
                Подходит: {matchedPreviewCount}
              </span>
            </div>

            <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl px-1">
              <FolderToggleRow
                icon={<UserCheck className="h-4 w-4 text-emerald-300" />}
                title="Контакты"
                subtitle="Только люди из вашей книги контактов"
                enabled={draft.contacts}
                onClick={() => toggleDraftFlag('contacts')}
              />
              <FolderToggleRow
                icon={<UserPlus className="h-4 w-4 text-sky-300" />}
                title="Не контакты"
                subtitle="Личные переписки с людьми не из контактов"
                enabled={draft.nonContacts}
                onClick={() => toggleDraftFlag('nonContacts')}
              />
              <FolderToggleRow
                icon={<Users className="h-4 w-4 text-violet-300" />}
                title="Группы"
                subtitle="Обычные группы и супергруппы"
                enabled={draft.groups}
                onClick={() => toggleDraftFlag('groups')}
              />
              <FolderToggleRow
                icon={<Megaphone className="h-4 w-4 text-amber-300" />}
                title="Каналы"
                subtitle="Новостные каналы и трансляции"
                enabled={draft.broadcasts}
                onClick={() => toggleDraftFlag('broadcasts')}
              />
              <FolderToggleRow
                icon={<Bot className="h-4 w-4 text-cyan-300" />}
                title="Боты"
                subtitle="Только диалоги с ботами"
                enabled={draft.bots}
                onClick={() => toggleDraftFlag('bots')}
              />
            </div>
          </section>

          {/* Included Specific Chats */}
          <section className="space-y-2">
            <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Отдельные чаты
            </h2>

            <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setPickerQuery('');
                  setPickerTarget('include');
                }}
                className="tap-bounce flex min-h-[50px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[#7DD3FC] hover:bg-white/[0.06] cursor-pointer"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/15">
                  <Plus className="h-4 w-4" />
                </span>
                <span className="text-[14px] font-medium">Добавить чаты</span>
              </button>

              {includedKeys.map((key) => {
                const dialog = dialogByPeerKey.get(key);
                const title = dialog?.title || key;
                return (
                  <div
                    key={key}
                    className="flex items-center gap-2.5 rounded-xl px-2.5 py-2"
                  >
                    {dialog ? (
                      <Avatar
                        id={dialog.id}
                        title={dialog.title}
                        size="sm"
                        isSaved={dialog.isSaved}
                      />
                    ) : (
                      <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[#9CA3AF]">
                        <MessageCircle className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
                        {title}
                      </div>
                      <div className="truncate text-[11px] text-[#9CA3AF]">
                        {dialog ? getDialogTypeLabel(dialog) : 'Чат Telegram'}
                        {draft.pinnedPeerKeys.includes(key) ? ' · Закреплён' : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePeerInDraft('include', key)}
                      title="Убрать из папки"
                      aria-label="Убрать из папки"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Exclusions */}
          <section className="space-y-2">
            <button
              type="button"
              onClick={() => setShowExclusions((v) => !v)}
              className="flex w-full items-center justify-between px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF] cursor-pointer"
            >
              <span>Исключения</span>
              <span className="text-[11px] font-normal normal-case text-[#7DD3FC]">
                {showExclusions ? 'Скрыть' : 'Настроить'}
              </span>
            </button>

            {showExclusions && (
              <div className="space-y-2">
                <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl px-1">
                  <FolderToggleRow
                    icon={<X className="h-4 w-4 text-rose-300" />}
                    title="Без звука"
                    subtitle="Скрывать заглушенные чаты"
                    enabled={draft.excludeMuted}
                    onClick={() => toggleDraftFlag('excludeMuted')}
                  />
                  <FolderToggleRow
                    icon={<X className="h-4 w-4 text-rose-300" />}
                    title="Прочитанные"
                    subtitle="Показывать только непрочитанные"
                    enabled={draft.excludeRead}
                    onClick={() => toggleDraftFlag('excludeRead')}
                  />
                  <FolderToggleRow
                    icon={<X className="h-4 w-4 text-rose-300" />}
                    title="Архив"
                    subtitle="Не включать чаты из архива"
                    enabled={draft.excludeArchived}
                    onClick={() => toggleDraftFlag('excludeArchived')}
                  />
                </div>

                <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setPickerQuery('');
                      setPickerTarget('exclude');
                    }}
                    className="tap-bounce flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-rose-300 hover:bg-white/[0.06] cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/15">
                      <Plus className="h-4 w-4" />
                    </span>
                    <span className="text-[13.5px] font-medium">Исключить чаты</span>
                  </button>

                  {excludedKeys.map((key) => {
                    const dialog = dialogByPeerKey.get(key);
                    return (
                      <div
                        key={key}
                        className="flex items-center gap-2.5 rounded-xl px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1 truncate text-[13px] text-[#F3F4F6]">
                          {dialog?.title || key}
                        </div>
                        <button
                          type="button"
                          onClick={() => togglePeerInDraft('exclude', key)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {!hasAnyFilterInclusion(draft) && (
            <p className="px-1 text-[12px] text-amber-300/90">
              Выберите хотя бы один тип чатов или добавьте отдельный чат, чтобы сохранить папку.
            </p>
          )}
        </div>
      </aside>
    );
  }

  // Main folders list view
  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={onBack}
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Назад</span>
        </button>

        <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
          Папки с чатами
        </h1>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          title="Синхронизировать с Telegram"
          aria-label="Синхронизировать с Telegram"
          className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-xl text-[#D1D5DB] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-4 tg-scroll">
        {/* Hero info card */}
        <div className="glass-subcard flex items-start gap-3 rounded-2xl p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/15 text-[#7DD3FC]">
            <Folders className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-[#F3F4F6]">
              Синхронизация с Telegram
            </div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#9CA3AF]">
              Папки появляются под строкой поиска в списке чатов и автоматически
              синхронизируются между всеми вашими устройствами.
            </p>
          </div>
        </div>

        {/* Create new folder button */}
        <button
          type="button"
          onClick={handleOpenCreate}
          className="glass-btn-accent tap-bounce flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-white cursor-pointer"
        >
          <FolderPlus className="h-4.5 w-4.5" />
          <span>Создать новую папку</span>
        </button>

        {/* Folders list */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Мои папки
            </h2>
            <span className="font-mono-num text-[11px] text-[#9CA3AF]">
              {folders.length}
            </span>
          </div>

          {folders.length === 0 ? (
            <div className="glass-subcard rounded-2xl px-4 py-8 text-center">
              <Folders className="mx-auto mb-2 h-8 w-8 text-[#6B7280]" />
              <div className="text-[13.5px] font-medium text-[#D1D5DB]">
                Папок пока нет
              </div>
              <p className="mt-1 text-[11.5px] text-[#9CA3AF]">
                Создайте первую папку — например, «Боты», «Контакты», «Группы» или «Каналы».
              </p>
            </div>
          ) : (
            <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
              {folders.map((folder, idx) => {
                const count = countMatchingDialogs(dialogs, folder);
                const confirmingDelete = confirmDeleteId === folder.id;
                const isDeleting = deletingId === folder.id;
                return (
                  <div key={folder.id} className="rounded-xl px-2.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-base">
                        {folder.emoticon || <Folders className="h-4 w-4 text-[#7DD3FC]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-semibold text-[#F3F4F6]">
                            {folder.title}
                          </span>
                          <span className="shrink-0 rounded-full border border-white/[0.12] bg-white/[0.06] px-1.5 py-0.5 font-mono-num text-[10px] text-[#9CA3AF]">
                            {count}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] text-[#9CA3AF]">
                          {describeDialogFilter(folder)}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => void handleMoveFolder(idx, -1)}
                          disabled={idx === 0 || reordering}
                          title="Выше"
                          aria-label="Переместить папку выше"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMoveFolder(idx, 1)}
                          disabled={idx === folders.length - 1 || reordering}
                          title="Ниже"
                          aria-label="Переместить папку ниже"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {!folder.isChatlist && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(folder)}
                            title="Изменить"
                            aria-label="Изменить папку"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7DD3FC] hover:bg-white/[0.08] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            hapticSelection();
                            setConfirmDeleteId(confirmingDelete ? null : folder.id);
                          }}
                          title="Удалить"
                          aria-label="Удалить папку"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {confirmingDelete && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2">
                        <span className="text-[12px] text-rose-100">
                          Удалить папку «{folder.title}»?
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#E5E7EB] cursor-pointer"
                          >
                            Отмена
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteFolder(folder)}
                            disabled={isDeleting}
                            className="flex min-w-[66px] items-center justify-center rounded-lg bg-rose-500 px-2.5 py-1 text-[11.5px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              'Удалить'
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};

interface FolderToggleRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  enabled: boolean;
  onClick: () => void;
}

const FolderToggleRow: React.FC<FolderToggleRowProps> = ({
  icon,
  title,
  subtitle,
  enabled,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 px-2 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
  >
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05]">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-[#F3F4F6]">{title}</div>
        <div className="mt-0.5 text-[11px] text-[#9CA3AF]">{subtitle}</div>
      </div>
    </div>
    <ToggleSwitch checked={enabled} label={title} />
  </button>
);
