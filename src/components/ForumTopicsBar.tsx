import React, {useEffect, useState} from 'react';
import {Hash, Loader2, Lock, Plus, X} from 'lucide-react';
import {telegramService} from '../services/telegramClient';
import {
  createForumTopic,
  fetchForumTopics,
  type ForumTopicItem,
} from '../services/groupAdminService';
import {hapticSelection} from '../utils/native';

interface ForumTopicsBarProps {
  chatId: string;
  activeTopicId: number | null;
  onSelectTopic: (topicId: number | null, title?: string) => void;
  onNotify?: (msg: string) => void;
}

const TOPIC_COLORS = [0x6fb9f0, 0xffd67e, 0xcb86db, 0x8eee98, 0xff93b2, 0xfb6f5f];

export const ForumTopicsBar: React.FC<ForumTopicsBarProps> = ({
  chatId,
  activeTopicId,
  onSelectTopic,
  onNotify,
}) => {
  const [topics, setTopics] = useState<ForumTopicItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newColor, setNewColor] = useState(TOPIC_COLORS[0]);
  const [submitting, setSubmitting] = useState(false);

  const loadTopics = async () => {
    const client = telegramService.getRawClient();
    if (!client) return;
    setLoading(true);
    try {
      const list = await fetchForumTopics(client, chatId);
      setTopics(list);
    } catch {
      setTopics([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTopics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  const handleCreateTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || submitting) return;
    const client = telegramService.getRawClient();
    if (!client) return;
    setSubmitting(true);
    try {
      const createdId = await createForumTopic(client, chatId, newTitle.trim(), newColor);
      onNotify?.(`Тема «${newTitle.trim()}» создана`);
      setNewTitle('');
      setCreatingOpen(false);
      await loadTopics();
      if (createdId) {
        onSelectTopic(createdId, newTitle.trim());
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Не удалось создать тему');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && topics.length === 0) {
    return (
      <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] bg-[#070b14]/90 px-3 py-1.5 text-[11px] text-white/50">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7DD3FC]" />
        <span>Загрузка тем…</span>
      </div>
    );
  }

  if (topics.length === 0 && !creatingOpen) {
    return null;
  }

  return (
    <div className="shrink-0 border-b border-white/[0.08] bg-[#070b14]/92 backdrop-blur-md">
      <div className="flex items-center gap-1.5 overflow-x-auto px-2.5 py-1.5 no-scrollbar">
        <button
          type="button"
          onClick={() => {
            hapticSelection();
            onSelectTopic(null);
          }}
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition cursor-pointer ${
            activeTopicId === null
              ? 'bg-[#38BDF8]/20 text-[#7DD3FC] ring-1 ring-[#38BDF8]/40'
              : 'bg-white/[0.05] text-white/65 hover:text-white'
          }`}
        >
          Все темы
        </button>

        {topics.map((topic) => {
          const isActive = activeTopicId === topic.id;
          const colorHex = `#${(topic.iconColor & 0xffffff).toString(16).padStart(6, '0')}`;
          return (
            <button
              key={topic.id}
              type="button"
              onClick={() => {
                hapticSelection();
                onSelectTopic(topic.id, topic.title);
              }}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition cursor-pointer ${
                isActive
                  ? 'bg-[#38BDF8]/22 text-white ring-1 ring-[#38BDF8]/50'
                  : 'bg-white/[0.05] text-white/75 hover:bg-white/[0.09]'
              }`}
            >
              <Hash className="h-3 w-3 shrink-0" style={{color: colorHex}} />
              <span className="max-w-[140px] truncate">{topic.title}</span>
              {topic.closed && <Lock className="h-2.5 w-2.5 text-white/45" />}
              {topic.unreadCount > 0 && (
                <span className="rounded-full bg-sky-500 px-1.5 font-mono-num text-[10px] font-semibold text-white">
                  {topic.unreadCount}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            hapticSelection();
            setCreatingOpen((p) => !p);
          }}
          title="Новая тема"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#7DD3FC] transition hover:bg-white/[0.15] cursor-pointer"
        >
          {creatingOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        </button>
      </div>

      {creatingOpen && (
        <form
          onSubmit={handleCreateTopic}
          className="flex items-center gap-2 border-t border-white/[0.07] px-2.5 py-2"
        >
          <div className="flex items-center gap-1">
            {TOPIC_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewColor(c)}
                className={`h-4 w-4 rounded-full transition cursor-pointer ${
                  newColor === c ? 'ring-2 ring-white ring-offset-1 ring-offset-[#070b14]' : 'opacity-65'
                }`}
                style={{backgroundColor: `#${c.toString(16).padStart(6, '0')}`}}
              />
            ))}
          </div>
          <input
            type="text"
            value={newTitle}
            maxLength={64}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Название темы…"
            className="h-8 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-2.5 text-xs text-white placeholder:text-white/40 outline-none focus:border-sky-400/60"
          />
          <button
            type="submit"
            disabled={submitting || !newTitle.trim()}
            className="glass-btn-accent flex h-8 shrink-0 items-center gap-1 rounded-xl px-3 text-[11.5px] font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Создать'}
          </button>
        </form>
      )}
    </div>
  );
};
