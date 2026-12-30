import React from 'react';
import {RichTextRenderer} from './RichTextRenderer';
import type {CustomEmojiEntityRef} from '../types/telegram';

interface BioTextRendererProps {
  text: string;
  entities?: unknown[];
  customEmojiEntities?: CustomEmojiEntityRef[];
  onOpenCustomEmoji?: (documentId: string) => void;
  onOpenUsername: (username: string) => void;
  onOpenPhone?: (phone: string) => void;
  onHashtagClick?: (hashtag: string) => void;
  className?: string;
}

export const BioTextRenderer: React.FC<BioTextRendererProps> = ({
  text,
  entities,
  customEmojiEntities,
  onOpenCustomEmoji,
  onOpenUsername,
  onOpenPhone,
  onHashtagClick,
  className = '',
}) => {
  if (!text) return null;
  return (
    <RichTextRenderer
      text={text}
      entities={entities}
      customEmojiEntities={customEmojiEntities}
      onOpenCustomEmoji={onOpenCustomEmoji}
      onOpenUsername={onOpenUsername}
      onOpenPhone={onOpenPhone}
      onHashtagClick={onHashtagClick}
      className={className}
    />
  );
};
