import React, { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-24 h-24 text-2xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  online,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const initial = (name || 'P').trim().charAt(0).toUpperCase();

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${SIZE_MAP[size]} rounded-full object-cover ring-2 ring-white dark:ring-slate-800 shadow-md`}
        />
      ) : (
        <div
          aria-label={name}
          className={`${SIZE_MAP[size]} rounded-full bg-gradient-to-br from-[#257bff] to-[#0648b8] text-white font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-800 shadow-md`}
        >
          {initial}
        </div>
      )}
      {online && (
        <span
          title="Online now"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
};
