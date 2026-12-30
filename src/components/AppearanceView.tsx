import React, {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, Check, Heart, Loader2, Sparkles} from 'lucide-react';
import {
  DEFAULT_TG_REACTIONS,
  getAvailableReactionsList,
  isSameReactionEmoji,
  loadAvailableReactions,
  subscribeAvailableReactions,
  type AvailableReactionMeta,
} from '../services/reactionsService';
import {telegramService} from '../services/telegramClient';
import {
  setDefaultDoubleTapReaction,
  syncDefaultReactionWithTelegram,
  useDefaultDoubleTapReaction,
} from '../utils/defaultReactionSettings';
import {hapticImpactLight, hapticSelection} from '../utils/native';
import {ReactionSticker} from './ReactionSticker';

interface AppearanceViewProps {
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const REACTION_TITLES_RU: Record<string, string> = {
  '👍': 'Нравится',
  '❤': 'Сердце',
  '❤️': 'Сердце',
  '🔥': 'Огонь',
  '🥰': 'Влюблённость',
  '👏': 'Аплодисменты',
  '😁': 'Улыбка',
  '🤔': 'Раздумье',
  '🤯': 'Взрыв мозга',
  '😱': 'Шок',
  '🤬': 'Ярость',
  '😢': 'Грусть',
  '🎉': 'Праздник',
  '🤩': 'Восторг',
  '🤮': 'Отвращение',
  '💩': 'Какашка',
  '🙏': 'Спасибо',
  '👌': 'Ок',
  '🕊': 'Голубь',
  '🕊️': 'Голубь',
  '🤡': 'Клоун',
  '🥱': 'Зевок',
  '🥴': 'Ошеломление',
  '😍': 'Обожаю',
  '🐳': 'Кит',
  '❤️‍🔥': 'Пылающее сердце',
  '🌚': 'Луна',
  '🌭': 'Хот-дог',
  '💯': 'Сотка',
  '🤣': 'Смех до слёз',
  '⚡': 'Молния',
  '🍌': 'Банан',
  '🏆': 'Кубок',
  '💔': 'Разбитое сердце',
  '🤨': 'Подозрение',
  '😐': 'Нейтрально',
  '🍓': 'Клубника',
  '🍾': 'Шампанское',
  '💋': 'Поцелуй',
  '😈': 'Дьяволёнок',
  '😴': 'Сон',
  '😭': 'Рыдание',
  '🤓': 'Ботаник',
  '👻': 'Призрак',
  '👀': 'Глаза',
  '🎃': 'Тыква',
  '🙈': 'Не вижу',
  '😇': 'Ангел',
  '🤝': 'Рукопожатие',
  '✍️': 'Пишу',
  '🤗': 'Обнимаю',
  '🫡': 'Отдаю честь',
  '💅': 'Маникюр',
  '🗿': 'Моаи',
  '💘': 'Стрела Амура',
  '🦄': 'Единорог',
  '😘': 'Воздушный поцелуй',
  '😎': 'Круто',
  '🤖': 'Робот',
  '👾': 'Пришелец',
  '😡': 'Злость',
};

function normalizeQuickReactionEmoji(emoticon: string): string {
  return emoticon.replace(/\uFE0F/g, '').trim();
}

function getReactionLabel(item: {reaction: string; title?: string}): string {
  const ru =
    REACTION_TITLES_RU[item.reaction] ??
    REACTION_TITLES_RU[normalizeQuickReactionEmoji(item.reaction)];
  if (ru) return ru;
  if (item.title && item.title !== item.reaction) return item.title;
  return item.reaction;
}

const ALLOWED_QUICK_REACTIONS: ReadonlyArray<{emoji: string; title: string}> = [
  {emoji: '❤️', title: 'Сердце'},
  {emoji: '👍', title: 'Нравится'},
  {emoji: '🔥', title: 'Огонь'},
  {emoji: '👏', title: 'Аплодисменты'},
  {emoji: '😁', title: 'Улыбка'},
  {emoji: '🥰', title: 'Влюблённость'},
  {emoji: '🎉', title: 'Праздник'},
  {emoji: '🤩', title: 'Восторг'},
  {emoji: '🙏', title: 'Спасибо'},
  {emoji: '🕊️', title: 'Голубь'},
  {emoji: '😎', title: 'Круто'},
  {emoji: '🤖', title: 'Робот'},
];

function filterQuickReactions(
  source: Array<{reaction: string; title: string}>
): Array<{reaction: string; title: string}> {
  const filtered: Array<{reaction: string; title: string}> = [];
  for (const target of ALLOWED_QUICK_REACTIONS) {
    const targetNorm = normalizeQuickReactionEmoji(target.emoji);
    const match = source.find((r) => {
      if (!r || !r.reaction) return false;
      const norm = normalizeQuickReactionEmoji(r.reaction);
      return norm === targetNorm || (targetNorm === '🕊' && norm === '🐦');
    });
    if (match) {
      filtered.push(match);
    } else {
      filtered.push({reaction: target.emoji, title: target.title});
    }
  }
  return filtered;
}

export const AppearanceView: React.FC<AppearanceViewProps> = ({
  onBack,
  onNotify,
}) => {
  const selectedReaction = useDefaultDoubleTapReaction();
  const [catalogTick, setCatalogTick] = useState(0);
  const [loading, setLoading] = useState(() => getAvailableReactionsList().length === 0);
  const [syncingEmoticon, setSyncingEmoticon] = useState<string | null>(null);
  const [previewPlayKey, setPreviewPlayKey] = useState(1);

  useEffect(() => {
    const unsubscribe = subscribeAvailableReactions(() => {
      setCatalogTick((t) => t + 1);
      if (getAvailableReactionsList().length > 0) {
        setLoading(false);
      }
    });

    const client = telegramService.getRawClient();
    if (client && getAvailableReactionsList().length === 0) {
      setLoading(true);
      void loadAvailableReactions(client).finally(() => {
        setLoading(false);
      });
    } else {
      setLoading(false);
    }

    return unsubscribe;
  }, []);

  const reactions = useMemo<Array<{reaction: string; title: string}>>(() => {
    const serverList: AvailableReactionMeta[] = getAvailableReactionsList();
    const base =
      serverList.length > 0
        ? serverList.map((r) => ({reaction: r.reaction, title: r.title}))
        : DEFAULT_TG_REACTIONS.map((em) => ({reaction: em, title: em}));
    return filterQuickReactions(base);
  }, [catalogTick]);

  const handleSelectReaction = async (emoticon: string) => {
    hapticSelection();
    setDefaultDoubleTapReaction(emoticon);
    setPreviewPlayKey((k) => k + 1);
    setSyncingEmoticon(emoticon);

    const client = telegramService.getRawClient();
    const synced = await syncDefaultReactionWithTelegram(client, emoticon);
    setSyncingEmoticon((curr) => (curr === emoticon ? null : curr));

    if (synced) {
      onNotify?.(`Быстрая реакция: ${emoticon} (синхронизировано с Telegram)`);
    } else {
      onNotify?.(`Быстрая реакция: ${emoticon}`);
    }
  };

  return (
    <aside className="glass-panel flex h-full w-full flex-col border-r safe-pt safe-pl animate-modal-in">
      {/* Header */}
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
          Быстрая реакция
        </h1>

        <div className="w-[74px]" />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[106px] space-y-4 tg-scroll">
        {/* Preview card */}
        <section className="glass-subcard rounded-2xl p-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setPreviewPlayKey((k) => k + 1);
              }}
              aria-label="Воспроизвести анимацию реакции"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#38BDF8]/30 bg-[#38BDF8]/12 transition-transform active:scale-95 cursor-pointer"
            >
              <ReactionSticker
                emoticon={selectedReaction}
                kind="select"
                size={38}
                playMode="once"
                playKey={previewPlayKey}
                priority="high"
              />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#7DD3FC]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Быстрая реакция</span>
              </div>
              <div className="mt-0.5 truncate text-[15px] font-semibold text-[#F3F4F6]">
                {getReactionLabel({reaction: selectedReaction})}{' '}
                <span className="font-normal">{selectedReaction}</span>
              </div>
              <p className="mt-0.5 text-[11.5px] leading-snug text-[#9CA3AF]">
                Ставится двойным нажатием на любое сообщение и синхронизируется с Telegram.
              </p>
            </div>
          </div>
        </section>

        {/* Available base reactions list */}
        <section>
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <Heart className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Быстрая реакция (двойное нажатие)
              </h2>
            </div>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />}
          </div>

          <div className="glass-subcard divide-y divide-white/[0.06] overflow-hidden rounded-2xl p-1">
            {reactions.map((item, idx) => {
              const isSelected = isSameReactionEmoji(selectedReaction, item.reaction);
              const isSyncing = syncingEmoticon === item.reaction;
              const label = getReactionLabel(item);
              return (
                <button
                  key={item.reaction}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => void handleSelectReaction(item.reaction)}
                  className={`tap-bounce flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[rgba(14,116,144,0.22)]'
                      : 'hover:bg-white/[0.05] active:bg-white/[0.08]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05]">
                      <ReactionSticker
                        emoticon={item.reaction}
                        kind="static"
                        size={26}
                        playMode={isSelected ? 'once' : 'idle'}
                        playKey={isSelected ? previewPlayKey : 0}
                        lazy={idx >= 12}
                        priority={idx < 12 ? 'high' : 'low'}
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-[#F3F4F6]">
                        {label}
                      </div>
                      {label !== item.reaction && (
                        <div className="text-[11px] text-[#9CA3AF]">{item.reaction}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {isSyncing && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />
                    )}
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full border transition-all ${
                        isSelected
                          ? 'border-sky-300 bg-sky-500 text-white'
                          : 'border-white/25 bg-transparent text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <p className="px-2 text-[11.5px] leading-relaxed text-[#8B8F9C]">
          В списке отображаются базовые реакции Telegram без необходимости подписки Premium.
        </p>
      </div>
    </aside>
  );
};
