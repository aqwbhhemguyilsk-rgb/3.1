import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Clock, Search, X} from 'lucide-react';
import {
  EMOJI_CATEGORIES,
  loadRecentEmojis,
  pushRecentEmoji,
  searchStandardEmojis,
} from '../data/standardEmojis';
import {hapticSelection} from '../utils/native';
import {TgEmoji} from './TgEmoji';

interface StandardEmojiPickerProps {
  onSelectEmoji: (emoji: string) => void;
  compact?: boolean;
  onClose?: () => void;
  variant?: 'default' | 'ios-dark';
  externalQuery?: string;
  hideChrome?: boolean;
}

export const StandardEmojiPicker: React.FC<StandardEmojiPickerProps> = ({
  onSelectEmoji,
  compact = false,
  onClose,
  variant = 'default',
  externalQuery,
  hideChrome = false,
}) => {
  const isIosDark = variant === 'ios-dark';
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis());
  const [activeCatId, setActiveCatId] = useState<string>(() =>
    loadRecentEmojis().length > 0 ? '__recent__' : EMOJI_CATEGORIES[0].id
  );
  const [searchQuery, setSearchQuery] = useState('');
  const effectiveQuery = externalQuery !== undefined ? externalQuery : searchQuery;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const programmaticScrollRef = useRef(false);
  const scrollResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (scrollResetTimerRef.current !== null) {
        window.clearTimeout(scrollResetTimerRef.current);
      }
    };
  }, []);

  const searchResults = useMemo(
    () => (effectiveQuery.trim() ? searchStandardEmojis(effectiveQuery) : []),
    [effectiveQuery]
  );

  const handlePick = useCallback(
    (char: string) => {
      hapticSelection();
      setRecent(pushRecentEmoji(char));
      onSelectEmoji(char);
    },
    [onSelectEmoji]
  );

  const handleJumpToCategory = useCallback((catId: string) => {
    hapticSelection();
    setSearchQuery('');
    setActiveCatId(catId);
    const container = scrollContainerRef.current;
    const target = sectionRefs.current.get(catId);
    if (!container || !target) return;

    programmaticScrollRef.current = true;
    const top = Math.max(0, target.offsetTop - 4);
    container.scrollTo({top, behavior: 'smooth'});
    if (scrollResetTimerRef.current !== null) {
      window.clearTimeout(scrollResetTimerRef.current);
    }
    scrollResetTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 360);
  }, []);

  const handleGridScroll = useCallback(() => {
    if (programmaticScrollRef.current || effectiveQuery.trim()) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const probeTop = container.scrollTop + 28;
    const orderedIds = [
      ...(recent.length > 0 ? ['__recent__'] : []),
      ...EMOJI_CATEGORIES.map((c) => c.id),
    ];
    let current = orderedIds[0] ?? EMOJI_CATEGORIES[0].id;
    for (const id of orderedIds) {
      const el = sectionRefs.current.get(id);
      if (!el) continue;
      if (el.offsetTop <= probeTop) {
        current = id;
      } else {
        break;
      }
    }
    setActiveCatId((prev) => (prev === current ? prev : current));
  }, [recent.length, effectiveQuery]);

  const setSectionRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) {
        sectionRefs.current.set(id, el);
      } else {
        sectionRefs.current.delete(id);
      }
    },
    []
  );

  const showingSearch = effectiveQuery.trim().length > 0;
  const gridColsClass = isIosDark
    ? 'grid-cols-8 gap-1'
    : compact
      ? 'grid-cols-6 sm:grid-cols-7 gap-1.5'
      : 'grid-cols-6 sm:grid-cols-8 md:grid-cols-9 gap-1.5';

  return (
    <div
      className={`flex w-full flex-col overflow-hidden ${
        compact
          ? 'glass-card h-80 rounded-3xl border border-white/18 bg-[#0b101a]/92 shadow-[0_22px_56px_rgba(0,0,0,0.72)] backdrop-blur-2xl'
          : 'h-full min-h-0 flex-1'
      }`}
    >
      {/* Clean full-width top search bar */}
      {!hideChrome && (
        <div className="flex shrink-0 items-center gap-2 px-3 pt-2.5 pb-2">
          <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3 transition-colors focus-within:border-sky-400/45 focus-within:bg-white/[0.09]">
            <Search className="h-4 w-4 shrink-0 text-[#9CA3AF]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск эмодзи…"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[#F3F4F6] placeholder-[#9CA3AF]/75 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Очистить поиск"
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-[#D1D5DB] transition-colors hover:bg-white/[0.2] hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="glass-btn tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Airy scrollable emoji feed */}
      <div
        ref={scrollContainerRef}
        onScroll={handleGridScroll}
        className={`relative flex-1 overflow-y-auto overscroll-contain tg-scroll ${
          isIosDark ? 'px-2 pt-0.5 pb-[72px]' : 'px-2.5 pb-3'
        }`}
      >
        {showingSearch ? (
          searchResults.length === 0 ? (
            <div className="flex h-full min-h-[150px] flex-col items-center justify-center gap-2 px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-[#9CA3AF]">
                <Search className="h-5 w-5 opacity-70" />
              </div>
              <p className="text-[12.5px] text-[#9CA3AF]">
                По запросу «{effectiveQuery.trim()}» ничего не найдено
              </p>
            </div>
          ) : (
            <div className="space-y-2 pt-0.5">
              <div
                className={
                  isIosDark
                    ? 'py-1 text-center text-[11px] font-medium uppercase tracking-[0.06em] text-white/45'
                    : 'px-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/45'
                }
              >
                Найдено · {searchResults.length}
              </div>
              <div className={`grid ${gridColsClass}`}>
                {searchResults.map((item) => (
                  <button
                    key={item.char}
                    type="button"
                    onClick={() => handlePick(item.char)}
                    title={item.keywords.split(' ').slice(0, 3).join(', ')}
                    className={`tap-bounce flex aspect-square items-center justify-center leading-none transition-all duration-150 hover:bg-white/[0.1] active:scale-90 cursor-pointer ${
                      isIosDark ? 'rounded-xl' : 'rounded-2xl text-[26px] hover:scale-110 active:bg-white/[0.18]'
                    }`}
                  >
                    <TgEmoji emoji={item.char} size={isIosDark ? 29 : 28} />
                  </button>
                ))}
              </div>
            </div>
          )
        ) : (
          <div className={isIosDark ? 'space-y-3 pt-0.5' : 'space-y-4 pt-0.5'}>
            {recent.length > 0 && (
              <section
                ref={setSectionRef('__recent__')}
                className="space-y-1.5"
                style={{contentVisibility: 'auto', containIntrinsicSize: '0 120px'}}
              >
                <h4
                  className={
                    isIosDark
                      ? 'py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45'
                      : 'sticky top-0 z-10 -mx-1 bg-[#0b101a]/75 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white/50 backdrop-blur-md rounded-lg'
                  }
                >
                  Недавние
                </h4>
                <div
                  className={`grid ${gridColsClass}`}
                  style={{fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'}}
                >
                  {recent.map((char) => (
                    <button
                      key={`rec-${char}`}
                      type="button"
                      onClick={() => handlePick(char)}
                      className={`tap-bounce flex aspect-square items-center justify-center leading-none transition-all duration-150 hover:bg-white/[0.1] active:scale-90 cursor-pointer ${
                        isIosDark ? 'rounded-xl' : 'rounded-2xl text-[26px] hover:scale-110 active:bg-white/[0.18]'
                      }`}
                    >
                      <TgEmoji emoji={char} size={isIosDark ? 29 : 28} />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {EMOJI_CATEGORIES.map((cat) => (
              <section
                key={cat.id}
                ref={setSectionRef(cat.id)}
                className="space-y-1.5"
                style={{contentVisibility: 'auto', containIntrinsicSize: '0 260px'}}
              >
                <h4
                  className={
                    isIosDark
                      ? 'py-1 text-center text-[11.5px] font-medium uppercase tracking-[0.06em] text-white/45'
                      : 'sticky top-0 z-10 -mx-1 bg-[#0b101a]/75 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white/50 backdrop-blur-md rounded-lg'
                  }
                >
                  {cat.label}
                </h4>
                <div
                  className={`grid ${gridColsClass}`}
                  style={{fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'}}
                >
                  {cat.items.map((item) => (
                    <button
                      key={`${cat.id}-${item.char}`}
                      type="button"
                      onClick={() => handlePick(item.char)}
                      title={item.keywords.split(' ').slice(0, 3).join(', ')}
                      className={`tap-bounce flex aspect-square items-center justify-center leading-none transition-all duration-150 hover:bg-white/[0.1] active:scale-90 cursor-pointer ${
                        isIosDark ? 'rounded-xl' : 'rounded-2xl text-[26px] hover:scale-110 active:bg-white/[0.18]'
                      }`}
                    >
                      <TgEmoji emoji={item.char} size={isIosDark ? 29 : 28} />
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Sleek bottom category dock */}
      {!hideChrome && (
        <div className="flex shrink-0 items-center justify-between gap-1 overflow-x-auto border-t border-white/[0.09] bg-black/25 px-2 py-1.5 tg-no-scrollbar">
          {recent.length > 0 && (
            <button
              type="button"
              onClick={() => handleJumpToCategory('__recent__')}
              title="Недавние"
              aria-label="Недавние"
              className={`tap-bounce flex h-9 min-w-[36px] flex-1 shrink-0 items-center justify-center rounded-xl transition-all cursor-pointer ${
                !showingSearch && activeCatId === '__recent__'
                  ? 'bg-sky-400/20 text-[#7DD3FC] ring-1 ring-sky-400/40'
                  : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Clock className="h-[18px] w-[18px]" />
            </button>
          )}
          {EMOJI_CATEGORIES.map((cat) => {
            const active = !showingSearch && activeCatId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleJumpToCategory(cat.id)}
                title={cat.label}
                aria-label={cat.label}
                className={`tap-bounce flex h-9 min-w-[36px] flex-1 shrink-0 items-center justify-center rounded-xl text-[19px] leading-none transition-all cursor-pointer ${
                  active
                    ? 'bg-sky-400/20 ring-1 ring-sky-400/40 scale-105'
                    : 'opacity-75 hover:bg-white/[0.08] hover:opacity-100'
                }`}
              >
                <TgEmoji emoji={cat.icon} size={20} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
