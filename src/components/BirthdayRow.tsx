import React from 'react';
import type {UserBirthday} from '../types/telegram';

const MONTHS_GENITIVE_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

export const MONTHS_NOMINATIVE_RU = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

function pluralYearsRu(age: number): string {
  const mod100 = age % 100;
  const mod10 = age % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'лет';
  if (mod10 === 1) return 'год';
  if (mod10 >= 2 && mod10 <= 4) return 'года';
  return 'лет';
}

export function computeAgeFromBirthday(birthday: UserBirthday): number | null {
  if (!birthday.year || birthday.year < 1900) return null;
  const now = new Date();
  let age = now.getFullYear() - birthday.year;
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();
  if (
    currentMonth < birthday.month ||
    (currentMonth === birthday.month && currentDay < birthday.day)
  ) {
    age -= 1;
  }
  return age >= 0 && age <= 150 ? age : null;
}

export function formatBirthdayRu(birthday: UserBirthday): string {
  const monthIdx = Math.max(0, Math.min(11, birthday.month - 1));
  const monthName = MONTHS_GENITIVE_RU[monthIdx];
  const base = `${birthday.day} ${monthName}`;
  if (!birthday.year || birthday.year <= 0) {
    return base;
  }
  const age = computeAgeFromBirthday(birthday);
  if (age === null) {
    return `${base} ${birthday.year}`;
  }
  return `${base} ${birthday.year} (${age} ${pluralYearsRu(age)})`;
}

export const AnimatedBirthdayCake: React.FC<{className?: string}> = ({
  className = 'h-6 w-6 shrink-0',
}) => {
  const [imgFailed, setImgFailed] = React.useState(false);

  if (imgFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none select-none ${className}`}
        aria-hidden="true"
      >
        🎂
      </span>
    );
  }

  return (
    <img
      src="./assets/emoji/1f382.png"
      alt="🎂"
      draggable={false}
      onError={() => setImgFailed(true)}
      className={`select-none object-contain ${className}`}
      aria-hidden="true"
    />
  );
};

interface BirthdayRowProps {
  birthday: UserBirthday;
  className?: string;
}

export const BirthdayRow: React.FC<BirthdayRowProps> = ({
  birthday,
  className = '',
}) => (
  <div
    className={`luna-profile-glass glass-subcard flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left ${className}`}
  >
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
      <AnimatedBirthdayCake className="h-[22px] w-[22px]" />
    </span>
    <div className="min-w-0 flex-1">
      <div className="truncate text-[13.5px] font-medium text-[#F3F4F6]">
        {formatBirthdayRu(birthday)}
      </div>
      <div className="text-[11px] text-[#9CA3AF]">День рождения</div>
    </div>
  </div>
);
