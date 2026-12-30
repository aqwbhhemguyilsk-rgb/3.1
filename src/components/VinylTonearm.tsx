import React from 'react';

interface VinylTonearmProps {
  playing: boolean;
  className?: string;
}

/**
 * Metallic turntable tonearm overlay (pivot base, counterweight, arm tube,
 * headshell with finger lift handle, and stylus tip) positioned beside a vinyl record.
 * Pivots smoothly onto the groove while playing and swings off when paused.
 */
export const VinylTonearm: React.FC<VinylTonearmProps> = React.memo(
  ({playing, className = ''}) => {
    const id = React.useId().replace(/:/g, '');
    const armGradId = `luna-tonearm-metal-${id}`;
    const baseGradId = `luna-tonearm-base-${id}`;
    const headGradId = `luna-tonearm-head-${id}`;

    return (
      <div
        aria-hidden="true"
        className={`luna-turntable-tonearm pointer-events-none select-none ${
          playing ? 'is-playing' : ''
        } ${className}`}
      >
        <svg
          viewBox="0 0 92 128"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient id={armGradId} x1="68" y1="18" x2="26" y2="92" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="45%" stopColor="#CBD5E1" />
              <stop offset="78%" stopColor="#94A3B8" />
              <stop offset="100%" stopColor="#E2E8F0" />
            </linearGradient>
            <radialGradient id={baseGradId} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#F1F5F9" />
              <stop offset="42%" stopColor="#94A3B8" />
              <stop offset="78%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0F172A" />
            </radialGradient>
            <linearGradient id={headGradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="55%" stopColor="#1E293B" />
              <stop offset="100%" stopColor="#0F172A" />
            </linearGradient>
          </defs>

          {/* Static turntable pivot mounting ring (does not rotate) */}
          <g>
            <circle
              cx="66"
              cy="22"
              r="14.5"
              fill="rgba(2, 6, 23, 0.52)"
              stroke="rgba(255, 255, 255, 0.22)"
              strokeWidth="1"
            />
            <circle cx="66" cy="22" r="11" fill={`url(#${baseGradId})`} />
            <circle
              cx="66"
              cy="22"
              r="11"
              fill="none"
              stroke="rgba(255, 255, 255, 0.48)"
              strokeWidth="0.7"
            />
          </g>

          {/* Rotating arm assembly around the pivot center (66, 22) */}
          <g className="luna-turntable-arm-pivot">
            {/* Soft contact shadow */}
            <path
              d="M71 8 L66 22 L53 69 C51.5 74.5 48 79.5 43.5 83.5 L25 99"
              stroke="rgba(0, 0, 0, 0.42)"
              strokeWidth="5.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              transform="translate(2, 4)"
            />

            {/* Rear counterweight */}
            <rect
              x="64.5"
              y="3.5"
              width="9"
              height="10.5"
              rx="2.6"
              transform="rotate(15 69 8.75)"
              fill="#1E293B"
              stroke="rgba(255, 255, 255, 0.32)"
              strokeWidth="0.8"
            />
            <line
              x1="66"
              y1="8.5"
              x2="72.5"
              y2="10.2"
              stroke="rgba(226, 232, 240, 0.55)"
              strokeWidth="0.9"
            />

            {/* Arm rod connecting counterweight through gimbal down to headshell */}
            <path
              d="M68.5 11 L66 22 L53 69 C51.5 74.5 48 79.5 43.5 83.5 L30.5 94.5"
              stroke={`url(#${armGradId})`}
              strokeWidth="3.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Top specular glint along arm */}
            <path
              d="M66 22 L53 69 C51.5 74.5 48 79.5 43.5 83.5 L30.5 94.5"
              stroke="rgba(255, 255, 255, 0.65)"
              strokeWidth="0.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              transform="translate(-0.6, -0.6)"
            />

            {/* Collar coupling near headshell */}
            <rect
              x="31"
              y="88"
              width="5.5"
              height="7.5"
              rx="1.2"
              transform="rotate(49 33.75 91.75)"
              fill="#64748B"
              stroke="rgba(255, 255, 255, 0.35)"
              strokeWidth="0.6"
            />

            {/* Headshell & cartridge body */}
            <g transform="translate(26.5, 98) rotate(49)">
              <rect
                x="-11"
                y="-4.6"
                width="17"
                height="9.2"
                rx="2.3"
                fill={`url(#${headGradId})`}
                stroke="rgba(255, 255, 255, 0.42)"
                strokeWidth="0.85"
              />
              {/* Finger lift handle ("ручка") curving off the headshell */}
              <path
                d="M-5 -4.4 L-5 -10.5 C-5 -12 -3 -12.6 -1.4 -12 L2 -10.6"
                stroke="#E2E8F0"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              {/* Stylus needle tip */}
              <circle cx="-11.2" cy="0" r="2.1" fill="#F8FAFC" />
              <circle cx="-11.2" cy="0" r="3.6" fill="rgba(255, 255, 255, 0.25)" />
            </g>

            {/* Center gimbal screw cap */}
            <circle
              cx="66"
              cy="22"
              r="4.2"
              fill="#E2E8F0"
              stroke="#334155"
              strokeWidth="0.9"
            />
            <circle cx="65.1" cy="21.1" r="1.2" fill="#FFFFFF" />
          </g>
        </svg>
      </div>
    );
  }
);

VinylTonearm.displayName = 'VinylTonearm';
