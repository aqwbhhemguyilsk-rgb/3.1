import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Forward,
  Loader2,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  PRIVACY_MODE_LABELS,
  PRIVACY_SETTING_META,
  fetchAllPrivacySettings,
  fetchPrivacyContacts,
  updatePrivacySetting,
  type PrivacyMode,
  type PrivacySettingKey,
  type PrivacySettingsMap,
  type PrivacyUserRef,
} from '../services/privacyService';
import {Avatar} from './Avatar';
import {hapticImpactLight, hapticSelection, pushBackHandler} from '../utils/native';

interface PrivacySecurityViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const KEY_ICONS: Record<PrivacySettingKey, React.ReactNode> = {
  lastSeen: <Clock className="h-4 w-4" />,
  phoneNumber: <Phone className="h-4 w-4" />,
  profilePhoto: <Camera className="h-4 w-4" />,
  calls: <PhoneCall className="h-4 w-4" />,
  invites: <Users className="h-4 w-4" />,
  forwards: <Forward className="h-4 w-4" />,
};

const MODE_ORDER: PrivacyMode[] = ['everybody', 'contacts', 'nobody'];

export const PrivacySecurityView: React.FC<PrivacySecurityViewProps> = ({
  onBack,
  onNotify,
}) => {
  const [settings, setSettings] = useState<PrivacySettingsMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<PrivacySettingKey | null>(null);
  const [saving, setSaving] = useState(false);

  // Exception contact picker state
  const [pickerListType, setPickerListType] = useState<'allow' | 'disallow' | null>(null);
  const [contacts, setContacts] = useState<PrivacyUserRef[] | null>(null);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactSearch, setContactSearch] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAllPrivacySettings();
      setSettings(data);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось загрузить настройки приватности'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (!activeKey && !pickerListType) return;
    return pushBackHandler(() => {
      if (pickerListType) {
        setPickerListType(null);
        setContactSearch('');
        return true;
      }
      setActiveKey(null);
      return true;
    });
  }, [activeKey, pickerListType]);

  const ensureContactsLoaded = useCallback(async () => {
    if (contacts !== null || contactsLoading) return;
    setContactsLoading(true);
    try {
      const list = await fetchPrivacyContacts();
      setContacts(list);
    } catch {
      setContacts([]);
    } finally {
      setContactsLoading(false);
    }
  }, [contacts, contactsLoading]);

  const persistPrivacyRule = async (
    key: PrivacySettingKey,
    mode: PrivacyMode,
    allowUsers: PrivacyUserRef[],
    disallowUsers: PrivacyUserRef[],
    successMsg = 'Настройка приватности сохранена'
  ) => {
    if (!settings || saving) return;
    const prev = settings[key];
    const nextAllow = mode === 'everybody' ? [] : allowUsers;
    const nextDisallow = mode === 'nobody' ? [] : disallowUsers;

    setSaving(true);
    setSettings((curr) =>
      curr
        ? {
            ...curr,
            [key]: {
              mode,
              allowUsers: nextAllow,
              disallowUsers: nextDisallow,
              hasExceptions: nextAllow.length + nextDisallow.length > 0,
              exceptionCount: nextAllow.length + nextDisallow.length,
            },
          }
        : curr
    );

    try {
      const updated = await updatePrivacySetting(key, mode, {
        allowUserIds: nextAllow.map((u) => u.id),
        disallowUserIds: nextDisallow.map((u) => u.id),
      });
      setSettings((curr) => (curr ? {...curr, [key]: updated} : curr));
      onNotify?.(successMsg);
    } catch (err) {
      setSettings((curr) => (curr ? {...curr, [key]: prev} : curr));
      onNotify?.(
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось сохранить настройку приватности'
      );
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = activeKey ? PRIVACY_SETTING_META.find((m) => m.key === activeKey) : null;
  const activeVal = activeKey && settings ? settings[activeKey] : null;

  const filteredContacts = useMemo(() => {
    if (!contacts) return [];
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.username && c.username.toLowerCase().includes(q)) ||
        c.id.includes(q)
    );
  }, [contacts, contactSearch]);

  // Contact Picker Sub-View
  if (activeKey && activeMeta && activeVal && pickerListType) {
    const isAllow = pickerListType === 'allow';
    const currentList = isAllow ? activeVal.allowUsers : activeVal.disallowUsers;
    const oppositeList = isAllow ? activeVal.disallowUsers : activeVal.allowUsers;
    const selectedIds = new Set(currentList.map((u) => u.id));

    const toggleContact = (contact: PrivacyUserRef) => {
      if (saving) return;
      hapticSelection();
      const exists = selectedIds.has(contact.id);
      const nextCurrent = exists
        ? currentList.filter((u) => u.id !== contact.id)
        : [...currentList, contact];
      const nextOpposite = exists
        ? oppositeList
        : oppositeList.filter((u) => u.id !== contact.id);

      void persistPrivacyRule(
        activeKey,
        activeVal.mode,
        isAllow ? nextCurrent : nextOpposite,
        isAllow ? nextOpposite : nextCurrent,
        exists ? 'Контакт удалён из списка' : 'Контакт добавлен в исключения'
      );
    };

    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              hapticImpactLight();
              setPickerListType(null);
              setContactSearch('');
            }}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Назад</span>
          </button>

          <h1 className="truncate text-[14.5px] font-semibold text-[#F3F4F6]">
            {isAllow ? 'Всегда разрешать' : 'Всегда запрещать'}
          </h1>

          <div className="w-[68px] text-right">
            {saving && <Loader2 className="ml-auto h-4 w-4 animate-spin text-[#38BDF8]" />}
          </div>
        </div>

        <div className="shrink-0 px-4 pt-3 pb-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Поиск контактов..."
              className="glass-input h-10 w-full rounded-2xl pl-9 pr-8 text-[13.5px] text-[#F3F4F6] placeholder-[#9CA3AF]/70 outline-none"
            />
            {contactSearch && (
              <button
                type="button"
                onClick={() => setContactSearch('')}
                className="absolute right-2.5 flex h-5 w-5 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/[0.1] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-1 pb-[106px] space-y-3 tg-scroll">
          {currentList.length > 0 && (
            <section className="space-y-1.5">
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Выбранные ({currentList.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {currentList.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={saving}
                    onClick={() => toggleContact(u)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium cursor-pointer transition ${
                      isAllow
                        ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                        : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    }`}
                  >
                    <span className="max-w-[140px] truncate">{u.name}</span>
                    <X className="h-3 w-3 shrink-0 opacity-80" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-1.5">
            <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Контакты
            </div>
            {contactsLoading ? (
              <div className="flex min-h-[160px] items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
              </div>
            ) : filteredContacts.length === 0 ? (
              <div className="glass-subcard rounded-2xl p-6 text-center text-[13px] text-[#9CA3AF]">
                Контакты не найдены
              </div>
            ) : (
              <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
                {filteredContacts.map((contact) => {
                  const selected = selectedIds.has(contact.id);
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      disabled={saving}
                      onClick={() => toggleContact(contact)}
                      className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-60 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar id={contact.id} title={contact.name} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
                            {contact.name}
                          </div>
                          {contact.username && (
                            <div className="truncate text-[11px] text-[#9CA3AF]">
                              @{contact.username}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                          selected
                            ? isAllow
                              ? 'border-emerald-400 bg-emerald-500 text-white'
                              : 'border-rose-400 bg-rose-500 text-white'
                            : 'border-white/[0.2] bg-transparent'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5 stroke-[2.8]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </aside>
    );
  }

  // Per-Rule Detail View (Mode + Always Allow / Always Disallow exceptions)
  if (activeKey && activeMeta && activeVal) {
    const showAllow = activeVal.mode !== 'everybody';
    const showDisallow = activeVal.mode !== 'nobody';

    return (
      <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              hapticImpactLight();
              setActiveKey(null);
            }}
            className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Назад</span>
          </button>

          <h1 className="truncate text-[14.5px] font-semibold text-[#F3F4F6]">
            {activeMeta.title}
          </h1>

          <div className="w-[68px] text-right">
            {saving && <Loader2 className="ml-auto h-4 w-4 animate-spin text-[#38BDF8]" />}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-5 tg-scroll">
          {/* Base visibility mode */}
          <section className="space-y-2">
            <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              {activeMeta.subtitle}
            </h2>
            <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
              {MODE_ORDER.map((mode) => {
                const selected = activeVal.mode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      hapticSelection();
                      if (selected) return;
                      void persistPrivacyRule(
                        activeKey,
                        mode,
                        activeVal.allowUsers,
                        activeVal.disallowUsers
                      );
                    }}
                    className="tap-bounce flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-60 cursor-pointer"
                  >
                    <span className="text-[14px] font-medium text-[#F3F4F6]">
                      {PRIVACY_MODE_LABELS[mode]}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-[#38BDF8] stroke-[2.6]" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Exceptions */}
          <section className="space-y-2">
            <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Исключения
            </h2>
            <div className="glass-subcard divide-y divide-white/[0.06] rounded-2xl p-1">
              {showAllow && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setPickerListType('allow');
                    void ensureContactsLoaded();
                  }}
                  className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                      <UserCheck className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                        Всегда разрешать
                      </div>
                      <div className="truncate text-[11.5px] text-[#9CA3AF]">
                        {activeVal.allowUsers.length > 0
                          ? activeVal.allowUsers.map((u) => u.name).slice(0, 2).join(', ') +
                            (activeVal.allowUsers.length > 2 ? ` и ещё ${activeVal.allowUsers.length - 2}` : '')
                          : 'Добавить пользователей'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {activeVal.allowUsers.length > 0 && (
                      <span className="font-mono-num rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        {activeVal.allowUsers.length}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                  </div>
                </button>
              )}

              {showDisallow && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setPickerListType('disallow');
                    void ensureContactsLoaded();
                  }}
                  className="tap-bounce flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
                      <UserMinus className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                        Всегда запрещать
                      </div>
                      <div className="truncate text-[11.5px] text-[#9CA3AF]">
                        {activeVal.disallowUsers.length > 0
                          ? activeVal.disallowUsers.map((u) => u.name).slice(0, 2).join(', ') +
                            (activeVal.disallowUsers.length > 2 ? ` и ещё ${activeVal.disallowUsers.length - 2}` : '')
                          : 'Добавить пользователей'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {activeVal.disallowUsers.length > 0 && (
                      <span className="font-mono-num rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                        {activeVal.disallowUsers.length}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                  </div>
                </button>
              )}
            </div>
            <p className="px-2 text-[11.5px] leading-relaxed text-[#8B8F9C]">
              Эти исключения имеют приоритет над основным правилом и синхронизируются напрямую с Telegram.
            </p>
          </section>
        </div>
      </aside>
    );
  }

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.1] px-3.5 py-3">
        <button
          type="button"
          onClick={() => {
            hapticImpactLight();
            onBack();
          }}
          aria-label="Назад в настройки"
          className="dark-glass-btn tap-bounce flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[#7DD3FC] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Назад</span>
        </button>

        <h1 className="truncate text-[15px] font-semibold text-[#F3F4F6]">
          Приватность
        </h1>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadSettings()}
          aria-label="Обновить настройки приватности"
          className="dark-glass-btn tap-bounce flex h-9 w-9 items-center justify-center rounded-xl text-[#D1D5DB] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-4 tg-scroll">
        <div className="flex items-center gap-2 px-1">
          <ShieldCheck className="h-3.5 w-3.5 text-[#7DD3FC]" />
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
            Конфиденциальность Telegram
          </h2>
        </div>

        {loading && !settings ? (
          <div className="flex min-h-[220px] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
          </div>
        ) : error && !settings ? (
          <div className="glass-subcard flex flex-col items-center gap-3 rounded-2xl p-6 text-center">
            <p className="text-[13px] text-[#FCA5A5]">{error}</p>
            <button
              type="button"
              onClick={() => void loadSettings()}
              className="dark-glass-btn tap-bounce h-9 rounded-xl px-4 text-xs font-medium text-[#7DD3FC] cursor-pointer"
            >
              Повторить
            </button>
          </div>
        ) : (
          <div className="glass-subcard divide-y divide-white/[0.07] rounded-2xl p-1">
            {PRIVACY_SETTING_META.map((item) => {
              const val = settings?.[item.key];
              const allowN = val?.allowUsers.length ?? 0;
              const disallowN = val?.disallowUsers.length ?? 0;

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setActiveKey(item.key);
                  }}
                  className="tap-bounce flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/12 text-[#7DD3FC]">
                      {KEY_ICONS[item.key]}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#9CA3AF]">
                        {allowN > 0 || disallowN > 0
                          ? [
                              allowN > 0 ? `+${allowN} разр.` : '',
                              disallowN > 0 ? `-${disallowN} запр.` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-full border border-white/[0.14] bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-medium text-[#E5E7EB]">
                      {val ? PRIVACY_MODE_LABELS[val.mode] : '—'}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="px-2 text-[11.5px] leading-relaxed text-[#8B8F9C]">
          Нажмите на любой пункт, чтобы выбрать режим и настроить отдельные контакты в «Всегда разрешать» или «Всегда запрещать».
        </p>
      </div>
    </aside>
  );
};
