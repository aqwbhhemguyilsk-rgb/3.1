import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowLeft, ExternalLink, Loader2, RefreshCw} from 'lucide-react';
import {audioPlayer} from '../services/audioPlayer';
import {
  deleteCachedLyrics,
  getCachedLyrics,
  getLyricsSourceLabel,
  isSafeExternalUrl,
  resolveTrackLyrics,
  subscribeLyricsUpdates,
  type LyricsProgressStage,
  type TrackLyricsData,
  type LyricLine,
} from '../services/lyricsService';
import type {SavedPlaylistTrack} from '../services/playlistService';
import {triggerHaptic} from '../utils/native';

interface PlaylistLyricsViewProps {
  track: SavedPlaylistTrack | null;
  accountKey: string;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const STAGE_LABELS: Record<LyricsProgressStage, string> = {
  cache: 'Открываем сохранённый текст…',
  embedded: 'Проверяем метаданные трека…',
  searching: 'Ищем текст на LRCLIB, Genius и Lyrics.ovh…',
};

function getSmoothWordPercent(currentTime: number, startSec: number, endSec: number): number {
  if (currentTime <= startSec) return -14;
  if (currentTime >= endSec) return 114;
  const dur = Math.max(0.1, endSec - startSec);
  const ratio = (currentTime - startSec) / dur;
  return -14 + ratio * 128;
}

const WORD_SWEEP_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(90deg, rgba(160, 166, 178, 0.4) 0%, rgba(160, 166, 178, 0.4) calc(var(--p, -14%) - 14%), rgba(255, 255, 255, 0.98) calc(var(--p, -14%) + 14%), rgba(255, 255, 255, 0.98) 100%)',
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  color: 'transparent',
};

const FULL_WORD_SWEEP_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(90deg, rgba(156, 163, 175, 0.36) 0%, rgba(156, 163, 175, 0.36) calc(var(--p, -14%) - 14%), rgba(255, 255, 255, 0.98) calc(var(--p, -14%) + 14%), rgba(255, 255, 255, 0.98) 100%)',
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  color: 'transparent',
};

const PAST_WORD_STYLE: React.CSSProperties = {color: 'rgba(160, 166, 178, 0.42)'};
const FUTURE_WORD_STYLE: React.CSSProperties = {color: 'rgba(255, 255, 255, 0.92)'};

const LYRICS_MASK_STYLE: React.CSSProperties = {
  maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
};

/**
 * Isolated single-line live synced lyric preview placed directly between the vinyl
 * record and the track title inside PlaylistModal. Always remains visible and
 * tappable so the user can open the full lyrics at any moment.
 */
export const PlaylistInlineLyricLine: React.FC<{
  track: SavedPlaylistTrack | null;
  accountKey: string;
  onOpenFullLyrics: () => void;
}> = React.memo(({track, accountKey, onOpenFullLyrics}) => {
  const [lyrics, setLyrics] = useState<TrackLyricsData | null>(null);
  const [searching, setSearching] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [displayIdx, setDisplayIdx] = useState(-1);
  const [lineVisible, setLineVisible] = useState(false);

  const wordRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const wordPctCacheRef = useRef<Map<number, number>>(new Map());
  const lastPaintedTimeRef = useRef(-1);
  const activeIdxRef = useRef(-1);
  const visibleRef = useRef(false);
  const trackKeyRef = useRef<string | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const [audioSnap, setAudioSnap] = useState(() => {
    const s = audioPlayer.getSnapshot();
    return {
      trackKey: s.track?.key ?? null,
      audioUrl: s.track?.url ?? null,
      duration: s.duration || s.track?.duration || 0,
      playing: s.playing,
    };
  });

  useEffect(() => {
    return audioPlayer.subscribe((s) => {
      const nextTrackKey = s.track?.key ?? null;
      const nextAudioUrl = s.track?.url ?? null;
      const nextDuration = s.duration || s.track?.duration || 0;
      setAudioSnap((prev) =>
        prev.trackKey === nextTrackKey &&
        prev.audioUrl === nextAudioUrl &&
        Math.abs(prev.duration - nextDuration) < 0.5 &&
        prev.playing === s.playing
          ? prev
          : {
              trackKey: nextTrackKey,
              audioUrl: nextAudioUrl,
              duration: nextDuration,
              playing: s.playing,
            }
      );
    });
  }, []);

  const currentTrackKey = track ? `luna-playlist:${accountKey}:${track.id}` : null;
  trackKeyRef.current = currentTrackKey;
  const isThisTrackLoaded = Boolean(currentTrackKey && audioSnap.trackKey === currentTrackKey);
  const effectiveAudioUrl = isThisTrackLoaded ? audioSnap.audioUrl : null;
  const effectiveDuration =
    (isThisTrackLoaded && audioSnap.duration > 0 ? audioSnap.duration : track?.duration) || 0;

  useEffect(() => {
    if (!track?.id) {
      setLyrics(null);
      return;
    }
    return subscribeLyricsUpdates((updatedTrackId, data) => {
      if (updatedTrackId === track.id) {
        setLyrics(data);
        setSearching(false);
      }
    });
  }, [track?.id]);

  // Automatically check cache & fetch lyrics whenever the active hero track changes
  // so inline lyrics appear as soon as playback starts without needing a button click.
  useEffect(() => {
    if (!track) {
      setLyrics(null);
      setSearching(false);
      setActiveIdx(-1);
      setDisplayIdx(-1);
      setLineVisible(false);
      activeIdxRef.current = -1;
      visibleRef.current = false;
      wordPctCacheRef.current.clear();
      lastPaintedTimeRef.current = -1;
      return;
    }

    let cancelled = false;
    let resolveTimer: number | null = null;
    setActiveIdx(-1);
    setDisplayIdx(-1);
    setLineVisible(false);
    activeIdxRef.current = -1;
    visibleRef.current = false;
    wordRefs.current.clear();
    wordPctCacheRef.current.clear();
    lastPaintedTimeRef.current = -1;

    void getCachedLyrics(track.id).then((cached) => {
      if (cancelled) return;
      if (cached) {
        setLyrics(cached);
        setSearching(false);
        return;
      }
      setLyrics(null);
      setSearching(true);
      // Small debounce prevents redundant network calls when quickly skipping tracks
      resolveTimer = window.setTimeout(() => {
        if (cancelled) return;
        void resolveTrackLyrics({
          trackId: track.id,
          title: track.title,
          artist: track.performer,
          duration: effectiveDuration,
          audioUrl: effectiveAudioUrl,
        }).then((res) => {
          if (cancelled) return;
          setSearching(false);
          if (res.status === 'found' && res.data) {
            setLyrics(res.data);
          }
        });
      }, 150);
    });

    return () => {
      cancelled = true;
      if (resolveTimer !== null) {
        window.clearTimeout(resolveTimer);
      }
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };
  }, [track?.id, effectiveAudioUrl, effectiveDuration, track?.title, track?.performer]);

  // Smart rAF loop: only ticks while this track is actively playing and tab is visible.
  // Performs a single synchronous paint on seek/pause/mount, then sleeps at 0% CPU.
  useEffect(() => {
    if (!lyrics || lyrics.lines.length === 0 || !isThisTrackLoaded) {
      setLineVisible(false);
      visibleRef.current = false;
      activeIdxRef.current = -1;
      setActiveIdx(-1);
      return;
    }

    let rafId = 0;
    let running = false;
    let isDocVisible = typeof document === 'undefined' ? true : !document.hidden;
    const lines = lyrics.lines;

    const clearFadeTimer = () => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };

    const paintFrame = (force: boolean) => {
      const snap = audioPlayer.getSnapshot();
      const sameTrack = Boolean(
        trackKeyRef.current && snap.track?.key === trackKeyRef.current
      );
      if (!sameTrack) {
        if (visibleRef.current) {
          visibleRef.current = false;
          setLineVisible(false);
        }
        return false;
      }

      const t = audioPlayer.getPreciseCurrentTime();
      if (!force && Math.abs(t - lastPaintedTimeRef.current) < 0.008) {
        return snap.playing;
      }
      lastPaintedTimeRef.current = t;

      let foundIdx = -1;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const nextStart = lines[i + 1]?.startSec ?? line.endSec + 2.2;
        const holdUntil = Math.min(nextStart - 0.04, line.endSec + 0.9);
        if (t >= line.startSec && t <= holdUntil) {
          foundIdx = i;
          break;
        }
      }

      if (foundIdx !== activeIdxRef.current) {
        activeIdxRef.current = foundIdx;
        setActiveIdx(foundIdx);
        clearFadeTimer();
        wordPctCacheRef.current.clear();
        if (foundIdx === -1) {
          visibleRef.current = false;
          setLineVisible(false);
        } else if (!visibleRef.current) {
          wordRefs.current.clear();
          setDisplayIdx(foundIdx);
          visibleRef.current = true;
          fadeTimerRef.current = window.setTimeout(() => {
            setLineVisible(true);
            fadeTimerRef.current = null;
          }, 18);
        } else {
          setLineVisible(false);
          fadeTimerRef.current = window.setTimeout(() => {
            wordRefs.current.clear();
            wordPctCacheRef.current.clear();
            setDisplayIdx(foundIdx);
            fadeTimerRef.current = window.setTimeout(() => {
              setLineVisible(true);
              fadeTimerRef.current = null;
            }, 18);
          }, 160);
        }
      }

      const targetIdx = activeIdxRef.current;
      if (targetIdx >= 0 && targetIdx < lines.length) {
        const line = lines[targetIdx];
        for (let w = 0; w < line.words.length; w++) {
          const el = wordRefs.current.get(w);
          if (!el) continue;
          const word = line.words[w];
          const pct = getSmoothWordPercent(t, word.startSec, word.endSec);
          const prev = wordPctCacheRef.current.get(w);
          if (prev === undefined || Math.abs(pct - prev) >= 0.6 || force) {
            wordPctCacheRef.current.set(w, pct);
            el.style.setProperty('--p', `${pct.toFixed(1)}%`);
          }
        }
      }

      return snap.playing;
    };

    const stopLoop = () => {
      if (running) {
        running = false;
        window.cancelAnimationFrame(rafId);
      }
    };

    const tick = () => {
      if (!running) return;
      if (!isDocVisible) {
        stopLoop();
        return;
      }
      const stillPlaying = paintFrame(false);
      if (!stillPlaying) {
        stopLoop();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (running || !isDocVisible) return;
      running = true;
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      isDocVisible = !document.hidden;
      if (!isDocVisible) {
        stopLoop();
      } else {
        const playing = paintFrame(true);
        if (playing) startLoop();
      }
    };

    // Initial exact paint
    const playingNow = paintFrame(true);
    if (playingNow && isDocVisible) {
      startLoop();
    }

    const unsub = audioPlayer.subscribe((snap) => {
      const sameTrack = Boolean(
        trackKeyRef.current && snap.track?.key === trackKeyRef.current
      );
      if (!sameTrack) {
        stopLoop();
        paintFrame(true);
        return;
      }
      // Always paint on seek/pause/resume transitions so paused UI is accurate
      paintFrame(true);
      if (snap.playing && isDocVisible) {
        startLoop();
      } else {
        stopLoop();
      }
    });

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopLoop();
      clearFadeTimer();
      unsub();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [lyrics, isThisTrackLoaded]);

  if (!track) {
    return null;
  }

  const displayLine =
    lyrics && displayIdx >= 0 && displayIdx < lyrics.lines.length
      ? lyrics.lines[displayIdx]
      : null;
  const activeLine =
    lyrics && activeIdx >= 0 && activeIdx < lyrics.lines.length
      ? lyrics.lines[activeIdx]
      : null;
  const shownLine = isThisTrackLoaded ? displayLine ?? activeLine : null;
  const showSyncedLine = Boolean(shownLine && lineVisible);

  const hasFoundLyrics = Boolean(lyrics && lyrics.lines.length > 0);
  const fallbackLabel = searching
    ? 'Поиск текста…'
    : hasFoundLyrics
      ? ''
      : 'Текст не найден';

  return (
    <div className="relative flex min-h-[26px] w-full items-center justify-center overflow-hidden px-4 pt-0.5">
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          onOpenFullLyrics();
        }}
        title="Открыть полный текст"
        aria-label="Открыть полный текст песни"
        className="group relative flex min-h-[24px] min-w-[120px] max-w-full items-center justify-center rounded-full px-2.5 py-0.5 focus:outline-none cursor-pointer"
      >
        {shownLine && (
          <span
            data-font-sample="lyrics"
            className={`block max-w-full overflow-hidden whitespace-nowrap text-ellipsis text-center font-lyrics text-[14px] font-semibold leading-snug tracking-[0.005em] transition-[opacity,transform] duration-200 ease-out will-change-[transform,opacity] ${
              showSyncedLine
                ? 'translate-y-0 opacity-100'
                : '-translate-y-1 opacity-0 pointer-events-none'
            }`}
          >
            {shownLine.words.map((word, wIdx) => (
              <span
                key={`${displayIdx}:${wIdx}`}
                ref={(el) => {
                  if (el) {
                    wordRefs.current.set(wIdx, el);
                  } else {
                    wordRefs.current.delete(wIdx);
                  }
                }}
                style={WORD_SWEEP_STYLE}
                className="mr-[0.26em] inline-block last:mr-0"
              >
                {word.text}
              </span>
            ))}
          </span>
        )}

        {fallbackLabel && (
          <span
            data-font-sample="lyrics"
            className={`whitespace-nowrap text-center font-lyrics text-[12px] font-medium tracking-[0.01em] text-white/55 transition-[opacity,transform,color] duration-200 ease-out group-hover:text-white/85 ${
              shownLine ? 'absolute inset-0 flex items-center justify-center' : 'relative'
            } ${
              showSyncedLine
                ? 'translate-y-1 opacity-0 pointer-events-none'
                : 'translate-y-0 opacity-100'
            }`}
          >
            {fallbackLabel}
          </span>
        )}
      </button>
    </div>
  );
});

PlaylistInlineLyricLine.displayName = 'PlaylistInlineLyricLine';

interface LyricLineRowProps {
  line: LyricLine;
  lineIdx: number;
  isActive: boolean;
  isPast: boolean;
  isNearActive: boolean;
  onSeek: (startSec: number, idx: number) => void;
  setLineRef: (idx: number, el: HTMLButtonElement | null) => void;
  setWordRef: (key: string, el: HTMLSpanElement | null) => void;
}

const LyricLineRow: React.FC<LyricLineRowProps> = React.memo(
  ({
    line,
    lineIdx,
    isActive,
    isPast,
    isNearActive,
    onSeek,
    setLineRef,
    setWordRef,
  }) => {
    const handleClick = useCallback(() => {
      onSeek(line.startSec, lineIdx);
    }, [onSeek, line.startSec, lineIdx]);

    const handleBtnRef = useCallback(
      (el: HTMLButtonElement | null) => {
        setLineRef(lineIdx, el);
      },
      [setLineRef, lineIdx]
    );

    return (
      <button
        ref={handleBtnRef}
        type="button"
        data-font-sample="lyrics"
        onClick={handleClick}
        className={`block w-full origin-left break-words text-left font-lyrics leading-[1.36] tracking-[0.005em] transition-[transform,opacity] duration-250 ease-out cursor-pointer focus:outline-none ${
          isActive
            ? 'scale-[1.015] text-[24px] sm:text-[26px] font-bold'
            : isPast
              ? 'text-[20.5px] sm:text-[22.5px] font-medium opacity-42 hover:opacity-75'
              : 'text-[20.5px] sm:text-[22.5px] font-medium text-white/92 hover:text-white'
        }`}
      >
        {isNearActive ? (
          line.words.map((word, wIdx) => {
            const wordKey = `${lineIdx}:${wIdx}`;
            return (
              <span
                key={wordKey}
                ref={(el) => setWordRef(wordKey, el)}
                style={
                  isPast
                    ? PAST_WORD_STYLE
                    : isActive
                      ? FULL_WORD_SWEEP_STYLE
                      : FUTURE_WORD_STYLE
                }
                className="mr-[0.26em] inline-block"
              >
                {word.text}
              </span>
            );
          })
        ) : (
          <span className={isPast ? 'text-[#9ca3af]/65' : 'text-white/92'}>
            {line.text}
          </span>
        )}
      </button>
    );
  }
);

LyricLineRow.displayName = 'LyricLineRow';

export const PlaylistLyricsView: React.FC<PlaylistLyricsViewProps> = ({
  track,
  accountKey,
  onBack,
  onNotify,
}) => {
  const [lyrics, setLyrics] = useState<TrackLyricsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState<LyricsProgressStage>('searching');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeLineIdx, setActiveLineIdx] = useState(0);
  const [userScrolling, setUserScrolling] = useState(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wordRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const wordPctCacheRef = useRef<Map<string, number>>(new Map());
  const lastPaintedTimeRef = useRef(-1);
  const activeLineRef = useRef(0);
  const lastUserScrollRef = useRef(0);
  const autoScrollTimerRef = useRef<number | null>(null);
  const lookupTokenRef = useRef(0);
  const trackKeyRef = useRef<string | null>(null);

  const [audioSnap, setAudioSnap] = useState(() => {
    const s = audioPlayer.getSnapshot();
    return {
      trackKey: s.track?.key ?? null,
      audioUrl: s.track?.url ?? null,
      duration: s.duration || s.track?.duration || 0,
      playing: s.playing,
    };
  });

  useEffect(() => {
    return audioPlayer.subscribe((s) => {
      const nextTrackKey = s.track?.key ?? null;
      const nextAudioUrl = s.track?.url ?? null;
      const nextDuration = s.duration || s.track?.duration || 0;
      setAudioSnap((prev) =>
        prev.trackKey === nextTrackKey &&
        prev.audioUrl === nextAudioUrl &&
        Math.abs(prev.duration - nextDuration) < 0.5 &&
        prev.playing === s.playing
          ? prev
          : {
              trackKey: nextTrackKey,
              audioUrl: nextAudioUrl,
              duration: nextDuration,
              playing: s.playing,
            }
      );
    });
  }, []);

  const currentTrackKey = track ? `luna-playlist:${accountKey}:${track.id}` : null;
  trackKeyRef.current = currentTrackKey;
  const isThisTrackLoaded = Boolean(currentTrackKey && audioSnap.trackKey === currentTrackKey);
  const effectiveAudioUrl = isThisTrackLoaded ? audioSnap.audioUrl : null;
  const effectiveDuration =
    (isThisTrackLoaded && audioSnap.duration > 0 ? audioSnap.duration : track?.duration) || 0;

  const setLineRef = useCallback((idx: number, el: HTMLButtonElement | null) => {
    lineRefs.current[idx] = el;
  }, []);

  const setWordRef = useCallback((key: string, el: HTMLSpanElement | null) => {
    if (el) {
      wordRefs.current.set(key, el);
    } else {
      wordRefs.current.delete(key);
      wordPctCacheRef.current.delete(key);
    }
  }, []);

  const loadLyrics = useCallback(
    async (opts?: {forceRefresh?: boolean}) => {
      if (!track) return;
      const token = ++lookupTokenRef.current;
      setLoading(true);
      setErrorMsg(null);
      if (opts?.forceRefresh) {
        await deleteCachedLyrics(track.id);
      }

      const result = await resolveTrackLyrics({
        trackId: track.id,
        title: track.title,
        artist: track.performer,
        duration: effectiveDuration,
        audioUrl: effectiveAudioUrl,
        forceRefresh: opts?.forceRefresh,
        onStage: (nextStage) => {
          if (lookupTokenRef.current === token) {
            setStage(nextStage);
          }
        },
      });

      if (lookupTokenRef.current !== token) return;
      setLoading(false);

      if (result.status === 'found' && result.data) {
        setLyrics(result.data);
        setActiveLineIdx(0);
        activeLineRef.current = 0;
        wordRefs.current.clear();
        wordPctCacheRef.current.clear();
        lastPaintedTimeRef.current = -1;
        return;
      }

      setLyrics(null);
      setErrorMsg(result.message || 'Не удалось найти текст для этого трека.');
    },
    [track, effectiveDuration, effectiveAudioUrl]
  );

  useEffect(() => {
    setLyrics(null);
    setErrorMsg(null);
    setActiveLineIdx(0);
    activeLineRef.current = 0;
    wordRefs.current.clear();
    wordPctCacheRef.current.clear();
    lastPaintedTimeRef.current = -1;
    if (track) {
      void loadLyrics();
    }
    return () => {
      lookupTokenRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, Boolean(effectiveAudioUrl)]);

  const scrollToLine = useCallback((idx: number, smooth = true) => {
    const scroller = scrollerRef.current;
    const el = lineRefs.current[idx];
    if (!scroller || !el) return;
    const targetTop = Math.max(
      0,
      el.offsetTop - scroller.clientHeight * 0.32 + el.offsetHeight * 0.5
    );
    scroller.scrollTo({
      top: targetTop,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  // Smart rAF loop: only runs while track is actively playing and tab is visible.
  // Avoids redundant DOM writes when paused or time hasn't changed.
  useEffect(() => {
    if (!lyrics || lyrics.lines.length === 0) return;

    let rafId = 0;
    let running = false;
    let isDocVisible = typeof document === 'undefined' ? true : !document.hidden;
    const lines = lyrics.lines;

    const paintFrame = (force: boolean) => {
      const snap = audioPlayer.getSnapshot();
      const sameTrack = Boolean(
        trackKeyRef.current && snap.track?.key === trackKeyRef.current
      );
      const t = sameTrack ? audioPlayer.getPreciseCurrentTime() : 0;

      if (!force && Math.abs(t - lastPaintedTimeRef.current) < 0.008) {
        return sameTrack && snap.playing;
      }
      lastPaintedTimeRef.current = t;

      let nextIdx = 0;
      for (let i = 0; i < lines.length; i++) {
        if (t >= lines[i].startSec) {
          nextIdx = i;
        } else {
          break;
        }
      }

      if (nextIdx !== activeLineRef.current) {
        activeLineRef.current = nextIdx;
        setActiveLineIdx(nextIdx);
        if (Date.now() - lastUserScrollRef.current > 3800) {
          scrollToLine(nextIdx, true);
        }
      }

      const startIdx = Math.max(0, nextIdx - 1);
      const endIdx = Math.min(lines.length - 1, nextIdx + 1);
      for (let i = startIdx; i <= endIdx; i++) {
        const line = lines[i];
        for (let w = 0; w < line.words.length; w++) {
          const k = `${i}:${w}`;
          const el = wordRefs.current.get(k);
          if (!el) continue;
          const word = line.words[w];
          const pct = sameTrack
            ? getSmoothWordPercent(t, word.startSec, word.endSec)
            : -14;
          const prev = wordPctCacheRef.current.get(k);
          if (prev === undefined || Math.abs(pct - prev) >= 0.6 || force) {
            wordPctCacheRef.current.set(k, pct);
            el.style.setProperty('--p', `${pct.toFixed(1)}%`);
          }
        }
      }

      return sameTrack && snap.playing;
    };

    const stopLoop = () => {
      if (running) {
        running = false;
        window.cancelAnimationFrame(rafId);
      }
    };

    const tick = () => {
      if (!running) return;
      if (!isDocVisible) {
        stopLoop();
        return;
      }
      const stillPlaying = paintFrame(false);
      if (!stillPlaying) {
        stopLoop();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (running || !isDocVisible) return;
      running = true;
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      isDocVisible = !document.hidden;
      if (!isDocVisible) {
        stopLoop();
      } else {
        const playing = paintFrame(true);
        if (playing) startLoop();
      }
    };

    const playingNow = paintFrame(true);
    scrollToLine(activeLineRef.current, false);
    if (playingNow && isDocVisible) {
      startLoop();
    }

    const unsub = audioPlayer.subscribe((snap) => {
      const sameTrack = Boolean(
        trackKeyRef.current && snap.track?.key === trackKeyRef.current
      );
      paintFrame(true);
      if (sameTrack && snap.playing && isDocVisible) {
        startLoop();
      } else {
        stopLoop();
      }
    });

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopLoop();
      unsub();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [lyrics, scrollToLine]);

  useEffect(() => {
    return () => {
      if (autoScrollTimerRef.current !== null) {
        window.clearTimeout(autoScrollTimerRef.current);
      }
    };
  }, []);

  const handleUserScroll = useCallback(() => {
    lastUserScrollRef.current = Date.now();
    setUserScrolling((prev) => (prev ? prev : true));
    if (autoScrollTimerRef.current !== null) {
      window.clearTimeout(autoScrollTimerRef.current);
    }
    autoScrollTimerRef.current = window.setTimeout(() => {
      setUserScrolling(false);
    }, 3900);
  }, []);

  const handleSeekLine = useCallback(
    (startSec: number, idx: number) => {
      if (!isThisTrackLoaded) {
        onNotify?.('Сначала включите этот трек');
        return;
      }
      triggerHaptic('selection');
      audioPlayer.seek(startSec);
      activeLineRef.current = idx;
      lastPaintedTimeRef.current = -1;
      setActiveLineIdx(idx);
      lastUserScrollRef.current = 0;
      setUserScrolling(false);
      scrollToLine(idx, true);
    },
    [isThisTrackLoaded, onNotify, scrollToLine]
  );

  const performerDisplay =
    track?.performer && track.performer.toLowerCase() !== 'неизвестный исполнитель'
      ? track.performer
      : '';

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Minimal borderless top bar isolated above scrolling lyrics */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-4 pb-2.5 pt-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          aria-label="Назад к плейлисту"
          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1 text-center">
          <div className="truncate text-[14.5px] font-semibold leading-tight text-white">
            {track?.title || 'Текст песни'}
          </div>
          {performerDisplay && (
            <div className="mt-0.5 truncate text-[11.5px] text-white/55">
              {performerDisplay}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={loading || !track}
          onClick={() => {
            triggerHaptic('light');
            void loadLyrics({forceRefresh: true});
          }}
          aria-label="Обновить текст"
          title="Найти текст заново"
          className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className={`h-[17px] w-[17px] ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Main borderless Spotify-style lyrics viewport — strictly clipped so it never overlaps the seek bar */}
      <div className="relative isolate min-h-0 flex-1 overflow-hidden [contain:layout_style]">
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center px-8 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-white/85" />
            <p className="mt-3.5 text-[14px] font-medium text-white/85">
              {STAGE_LABELS[stage]}
            </p>
            <p className="mt-1 text-[12px] text-white/45">
              После загрузки текст сохранится и будет работать офлайн
            </p>
          </div>
        ) : lyrics && lyrics.lines.length > 0 ? (
          <>
            <div
              ref={scrollerRef}
              onWheel={handleUserScroll}
              onTouchStart={handleUserScroll}
              onPointerDown={(e) => {
                if (e.pointerType === 'touch') handleUserScroll();
              }}
              style={LYRICS_MASK_STYLE}
              className="tg-scroll h-full overflow-x-hidden overflow-y-auto overscroll-contain px-6 pb-20 pt-14"
            >
              <div className="space-y-6 pr-1">
                {lyrics.lines.map((line, lineIdx) => (
                  <LyricLineRow
                    key={`${lineIdx}:${line.startSec}`}
                    line={line}
                    lineIdx={lineIdx}
                    isActive={lineIdx === activeLineIdx}
                    isPast={lineIdx < activeLineIdx}
                    isNearActive={Math.abs(lineIdx - activeLineIdx) <= 1}
                    onSeek={handleSeekLine}
                    setLineRef={setLineRef}
                    setWordRef={setWordRef}
                  />
                ))}
              </div>

              <div className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-white/40">
                <span>{getLyricsSourceLabel(lyrics.source, lyrics.timingMode)}</span>
                {lyrics.sources
                  .filter((s) => isSafeExternalUrl(s.url))
                  .slice(0, 2)
                  .map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-white/50 underline-offset-2 transition-colors hover:text-white/85 hover:underline"
                    >
                      <span>{src.title || 'Источник'}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
              </div>
            </div>

            {userScrolling && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    lastUserScrollRef.current = 0;
                    setUserScrolling(false);
                    scrollToLine(activeLineRef.current, true);
                  }}
                  className="pointer-events-auto tap-bounce rounded-full bg-white/[0.16] px-4 py-1.5 text-[12px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/[0.24] cursor-pointer"
                >
                  К текущему месту
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-8 text-center">
            <p className="text-[15px] font-semibold text-white/90">
              Текст не найден
            </p>
            <p className="mt-2 max-w-[290px] text-[13px] leading-relaxed text-white/55">
              {errorMsg || 'Точный текст не найден ни в метаданных, ни на LRCLIB, Genius и Lyrics.ovh.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  void loadLyrics({forceRefresh: true});
                }}
                className="tap-bounce inline-flex items-center gap-2 rounded-full bg-white/[0.12] px-4 py-2 text-[13px] font-medium text-white/90 transition-colors hover:bg-white/[0.2] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Повторить поиск</span>
              </button>
              {track?.title && (
                <a
                  href={`https://genius.com/search?q=${encodeURIComponent([performerDisplay, track.title].filter(Boolean).join(' '))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-bounce inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white/80 transition-colors hover:bg-white/[0.16] hover:text-white"
                >
                  <span>Искать на Genius</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {track?.title && (
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent([performerDisplay, track.title, 'текст песни'].filter(Boolean).join(' '))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-bounce inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white/80 transition-colors hover:bg-white/[0.16] hover:text-white"
                >
                  <span>Найти в Google</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
