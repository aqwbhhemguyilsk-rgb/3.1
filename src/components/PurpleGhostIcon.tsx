import React, {useId} from 'react';

interface PurpleGhostIconProps {
  className?: string;
  size?: number;
  active?: boolean;
}

/**
 * Minimalist ghost icon with eyes used for Ghost Mode and Stories Stealth Mode.
 */
export const PurpleGhostIcon: React.FC<PurpleGhostIconProps> = ({
  className = '',
  size,
  active = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `luna-ghost-grad-${uid}`;
  const sheenId = `luna-ghost-sheen-${uid}`;

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
      style={
        active
          ? {filter: 'drop-shadow(0 0 6px rgba(168, 85, 247, 0.55))'}
          : undefined
      }
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          {active ? (
            <>
              <stop offset="0%" stopColor="#DDD6FE" />
              <stop offset="48%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#6D28D9" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#A1A1AA" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#71717A" stopOpacity="0.72" />
            </>
          )}
        </linearGradient>
        <radialGradient id={sheenId} cx="38%" cy="28%" r="48%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.45' : '0.18'} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Smooth ghost silhouette with gentle wavy bottom */}
      <path
        d="M12 2.4C7.35 2.4 4.1 6.02 4.1 10.6V18.85C4.1 20.12 5.45 20.84 6.48 20.1L7.86 19.12C8.4 18.74 9.13 18.76 9.64 19.17L11.06 20.32C11.61 20.76 12.39 20.76 12.94 20.32L14.36 19.17C14.87 18.76 15.6 18.74 16.14 19.12L17.52 20.1C18.55 20.84 19.9 20.12 19.9 18.85V10.6C19.9 6.02 16.65 2.4 12 2.4Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M12 2.4C7.35 2.4 4.1 6.02 4.1 10.6V18.85C4.1 20.12 5.45 20.84 6.48 20.1L7.86 19.12C8.4 18.74 9.13 18.76 9.64 19.17L11.06 20.32C11.61 20.76 12.39 20.76 12.94 20.32L14.36 19.17C14.87 18.76 15.6 18.74 16.14 19.12L17.52 20.1C18.55 20.84 19.9 20.12 19.9 18.85V10.6C19.9 6.02 16.65 2.4 12 2.4Z"
        fill={`url(#${sheenId})`}
      />
      {/* Eyes */}
      <ellipse
        cx="9.35"
        cy="10.7"
        rx="1.25"
        ry="1.65"
        fill={active ? '#1E1033' : '#18181B'}
        fillOpacity={active ? 0.9 : 0.72}
      />
      <ellipse
        cx="14.65"
        cy="10.7"
        rx="1.25"
        ry="1.65"
        fill={active ? '#1E1033' : '#18181B'}
        fillOpacity={active ? 0.9 : 0.72}
      />
      <circle
        cx="8.95"
        cy="10.05"
        r="0.4"
        fill="#FFFFFF"
        fillOpacity={active ? 0.75 : 0.35}
      />
      <circle
        cx="14.25"
        cy="10.05"
        r="0.4"
        fill="#FFFFFF"
        fillOpacity={active ? 0.75 : 0.35}
      />
    </svg>
  );
};
