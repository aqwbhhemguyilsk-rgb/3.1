import React from 'react';
import {
  Clock,
  ExternalLink,
  FolderClosed,
  MapPin,
  MessageSquareHeart,
  Mic,
  Sparkles,
  Star,
  Store,
  Upload,
  Zap,
} from 'lucide-react';
import {openExternalLink} from '../utils/native';
import {
  TgBadge,
  TgSettingsGroup,
  TgSettingsRow,
  TgSubViewShell,
} from './settings/SettingsPrimitives';

interface TelegramPremiumViewProps {
  isPremium?: boolean;
  onBack: () => void;
}

export const TelegramPremiumView: React.FC<TelegramPremiumViewProps> = ({
  isPremium = false,
  onBack,
}) => (
  <TgSubViewShell title="Telegram Premium" onBack={onBack}>
    <div className="flex flex-col items-center px-3 py-3 text-center">
      <TgBadge color="premium" className="!h-16 !w-16 !rounded-[20px] mb-3 shadow-lg">
        <Star className="h-8 w-8 fill-white" />
      </TgBadge>
      <h2 className="text-[17px] font-semibold text-[#F5F5F7]">
        {isPremium ? 'Telegram Premium активен' : 'Telegram Premium'}
      </h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#9CA3AF]">
        {isPremium
          ? 'На вашем аккаунте включены все возможности подписки Telegram Premium.'
          : 'Оформить или продлить подписку можно в официальном приложении Telegram или через @PremiumBot.'}
      </p>
    </div>

    <TgSettingsGroup title="Преимущества подписки">
      <TgSettingsRow
        badge={
          <TgBadge color="blue">
            <Upload className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Загрузка файлов до 4 ГБ"
        subtitle="Вместо стандартного ограничения 2 ГБ"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="green">
            <Zap className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Максимальная скорость"
        subtitle="Без ограничений скорости загрузки медиа"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="purple">
            <Mic className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Расшифровка голосовых"
        subtitle="Перевод голосовых и видеосообщений в текст"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="pink">
            <Sparkles className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Анимированные эмодзи и статусы"
        subtitle="Уникальные реакции и значок рядом с именем"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="orange">
            <FolderClosed className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Расширенные лимиты"
        subtitle="До 1000 каналов, 20 папок и 10 закрепов"
      />
    </TgSettingsGroup>

    <TgSettingsGroup>
      <TgSettingsRow
        badge={
          <TgBadge color="premium">
            <ExternalLink className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Открыть @PremiumBot"
        subtitle="Управление подпиской в Telegram"
        showChevron
        onClick={() => openExternalLink('https://t.me/PremiumBot')}
      />
    </TgSettingsGroup>
  </TgSubViewShell>
);

interface TelegramBusinessViewProps {
  isPremium?: boolean;
  onBack: () => void;
}

export const TelegramBusinessView: React.FC<TelegramBusinessViewProps> = ({
  isPremium = false,
  onBack,
}) => (
  <TgSubViewShell title="Telegram Business" onBack={onBack}>
    <div className="flex flex-col items-center px-3 py-3 text-center">
      <TgBadge color="green" className="!h-16 !w-16 !rounded-[20px] mb-3 shadow-lg">
        <Store className="h-8 w-8" />
      </TgBadge>
      <h2 className="text-[17px] font-semibold text-[#F5F5F7]">
        Telegram Business
      </h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#9CA3AF]">
        {isPremium
          ? 'Все функции Telegram Business доступны в рамках вашей подписки Premium.'
          : 'Инструменты для компаний и магазинов включены в подписку Telegram Premium.'}
      </p>
    </div>

    <TgSettingsGroup title="Инструменты для бизнеса">
      <TgSettingsRow
        badge={
          <TgBadge color="blue">
            <Clock className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Часы работы"
        subtitle="Расписание, отображаемое в профиле"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="orange">
            <MapPin className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Адрес компании"
        subtitle="Местоположение на карте в профиле"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="pink">
            <MessageSquareHeart className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Приветствие и автоответ"
        subtitle="Автоматические сообщения новым клиентам"
      />
      <TgSettingsRow
        badge={
          <TgBadge color="purple">
            <Zap className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Быстрые ответы"
        subtitle="Шаблоны сообщений по команде /"
      />
    </TgSettingsGroup>

    <TgSettingsGroup footer="Настройка расписания, приветствий и ботов доступна в официальном клиенте Telegram.">
      <TgSettingsRow
        badge={
          <TgBadge color="green">
            <ExternalLink className="h-[17px] w-[17px]" />
          </TgBadge>
        }
        title="Подробнее о Telegram Business"
        showChevron
        onClick={() => openExternalLink('https://telegram.org/blog/telegram-business')}
      />
    </TgSettingsGroup>
  </TgSubViewShell>
);
