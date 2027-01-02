import { useState } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
  roundedClass?: string;
}

/**
 * Nerazzurri-inspired Jaga Harian emblem (vertical blue-black stripes,
 * brushed gold ring, two stars, and geometric JH monogram).
 */
export function BrandLogo({
  size = 36,
  className = '',
  roundedClass = 'rounded-xl',
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center ${roundedClass} bg-gradient-to-br from-[#0068C9] via-[#012E7A] to-[#060B17] text-white ring-1 ring-[#D4AF37]/70 shadow-sm ${className}`}
      >
        <span className="font-extrabold tracking-tight" style={{ fontSize: Math.max(10, Math.round(size * 0.36)) }}>
          JH
        </span>
      </span>
    );
  }

  return (
    <img
      src="/src/assets/images/nerazzurri_app_icon_1798857370658.jpg"
      alt="Logo Jaga Harian"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      style={{ width: size, height: size }}
      className={`shrink-0 object-cover ${roundedClass} ring-1 ring-[#D4AF37]/60 shadow-sm shadow-[#012E7A]/25 ${className}`}
    />
  );
}
