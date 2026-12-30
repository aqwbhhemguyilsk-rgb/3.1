import React from 'react';

interface MusicEqualizerProps {
  playing: boolean;
  bars?: 4 | 5;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const DELAYS = [0, -0.32, -0.58, -0.18, -0.44];
const DURATIONS = [0.68, 0.86, 0.62, 0.78, 0.72];

export const MusicEqualizer: React.FC<MusicEqualizerProps> = ({
  playing,
  bars = 5,
  size = 'md',
  className = '',
}) => {
  const heightClass =
    size === 'sm' ? 'h-3.5 gap-[2px]' : size === 'lg' ? 'h-8 gap-[4px]' : 'h-5 gap-[2.5px]';
  const widthClass = size === 'sm' ? 'w-[2px]' : size === 'lg' ? 'w-[4px]' : 'w-[3px]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-end justify-center ${heightClass} ${className}`}
    >
      {Array.from({length: bars}).map((_, idx) => {
        const delay = `${DELAYS[idx % DELAYS.length]}s`;
        const duration = `${DURATIONS[idx % DURATIONS.length]}s`;
        return (
          <span
            key={idx}
            style={
              playing
                ? ({
                    '--eq-delay': delay,
                    '--eq-dur': duration,
                    animationDelay: delay,
                    animationDuration: duration,
                    animationPlayState: 'running',
                  } as React.CSSProperties)
                : undefined
            }
            className={`music-eq-bar ${widthClass} ${playing ? 'is-playing' : 'is-paused'}`}
          />
        );
      })}
    </span>
  );
};
