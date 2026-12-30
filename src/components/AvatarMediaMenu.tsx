import React, {useEffect} from 'react';
import ReactDOM from 'react-dom';
import {Film, ImagePlus} from 'lucide-react';
import {hapticSelection, pushBackHandler} from '../utils/native';
import {MAX_VIDEO_AVATAR_DURATION_SEC} from '../services/videoAvatarEncoder';

interface AvatarMediaMenuProps {
  open: boolean;
  onClose: () => void;
  onPickPhoto: () => void;
  onPickVideo: () => void;
}

export const AvatarMediaMenu: React.FC<AvatarMediaMenuProps> = ({
  open,
  onClose,
  onPickPhoto,
  onPickVideo,
}) => {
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

  if (!open) return null;

  const content = (
    <div
      className="luna-context-backdrop fixed inset-0 z-[9990] flex items-center justify-center p-4 animate-backdrop-in"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        role="menu"
        aria-label="Фото или видео профиля"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className="luna-context-menu animate-ctx-menu-in w-[236px] max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl p-1.5"
      >
        <div className="mb-1 border-b border-white/[0.08] px-2.5 pt-1.5 pb-2">
          <p className="truncate text-[11.5px] font-medium leading-tight text-[#9CA3AF]">
            Аватар профиля
          </p>
        </div>

        <div className="space-y-0.5">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              hapticSelection();
              onClose();
              onPickPhoto();
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
          >
            <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Выбрать фото</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              hapticSelection();
              onClose();
              onPickVideo();
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium text-[#F3F4F6] transition-colors md:hover:bg-white/[0.08] active:bg-white/[0.12] cursor-pointer"
          >
            <Film className="h-3.5 w-3.5 shrink-0 text-[#7DD3FC]" />
            <span className="truncate">Видео (до {MAX_VIDEO_AVATAR_DURATION_SEC} сек)</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? ReactDOM.createPortal(content, document.body)
    : content;
};
