import { useState } from 'react';
import type { Product, SvgMotifType } from '../shared/types.ts';

interface JewelryVisualProps {
  product: Pick<Product, 'name' | 'imageUrl' | 'svgMotif' | 'category' | 'purity'>;
  className?: string;
  aspectClass?: string;
}

function ArchivalMotifPlate({ motif, name, purity }: { motif: SvgMotifType; name: string; purity: string }) {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-[#EFE9DD] p-6 text-[#1F1814]">
      <div className="absolute inset-3 border border-[#D8CCB6]" aria-hidden="true" />
      <svg
        viewBox="0 0 280 180"
        className="h-3/4 w-3/4 max-h-48 text-[#9A742B]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={`Archival motif drawing for ${name}`}
      >
        {motif === 'kasu' && (
          <g>
            <path
              d="M52 38 C52 132, 228 132, 228 38"
              stroke="#B58E3E"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            {[
              [62, 54],
              [70, 74],
              [82, 92],
              [98, 108],
              [118, 118],
              [140, 122],
              [162, 118],
              [182, 108],
              [198, 92],
              [210, 74],
              [218, 54],
            ].map(([cx, cy], idx) => (
              <g key={idx}>
                <circle cx={cx} cy={cy} r={idx === 5 ? 16 : 12} fill="#C8A24B" fillOpacity="0.28" stroke="#8C6621" strokeWidth="1.4" />
                <circle cx={cx} cy={cy} r={idx === 5 ? 10 : 7} stroke="#8C6621" strokeWidth="0.9" />
                <circle cx={cx} cy={cy} r={idx === 5 ? 3 : 2} fill="#7A1C24" />
              </g>
            ))}
            <circle cx={140} cy={144} r={5} fill="#C8A24B" fillOpacity="0.45" stroke="#8C6621" strokeWidth="1.1" />
            <path d="M140 138 L140 149" stroke="#8C6621" strokeWidth="0.9" />
          </g>
        )}

        {motif === 'kada' && (
          <g>
            <ellipse cx="114" cy="92" rx="54" ry="52" stroke="#8C6621" strokeWidth="11" strokeOpacity="0.24" />
            <ellipse cx="114" cy="92" rx="54" ry="52" stroke="#8C6621" strokeWidth="2.2" />
            <ellipse cx="114" cy="92" rx="46" ry="44" stroke="#9A742B" strokeWidth="1" strokeDasharray="4 4" />
            <ellipse cx="166" cy="92" rx="54" ry="52" stroke="#8C6621" strokeWidth="11" strokeOpacity="0.2" />
            <ellipse cx="166" cy="92" rx="54" ry="52" stroke="#8C6621" strokeWidth="2.2" />
            <ellipse cx="166" cy="92" rx="46" ry="44" stroke="#9A742B" strokeWidth="1" strokeDasharray="4 4" />
            <circle cx="140" cy="48" r="5" fill="#7A1C24" />
            <circle cx="140" cy="136" r="5" fill="#7A1C24" />
            <path d="M132 92 L140 78 L148 92 L140 106 Z" fill="#C8A24B" fillOpacity="0.4" stroke="#8C6621" strokeWidth="1.1" />
          </g>
        )}

        {motif === 'choker' && (
          <g>
            <path
              d="M44 52 Q140 136 236 52"
              stroke="#8C6621"
              strokeWidth="12"
              strokeOpacity="0.22"
              strokeLinecap="round"
            />
            <path d="M44 52 Q140 136 236 52" stroke="#8C6621" strokeWidth="1.8" />
            {[
              [62, 68],
              [84, 83],
              [106, 94],
              [128, 100],
              [152, 100],
              [174, 94],
              [196, 83],
              [218, 68],
            ].map(([x, y], idx) => (
              <g key={idx}>
                <ellipse cx={x} cy={y} rx="6" ry="10" fill="#7A1C24" fillOpacity="0.88" stroke="#8C6621" strokeWidth="0.9" />
                <circle cx={x} cy={y + 16} r="3" fill="#FAF8F4" stroke="#B6A88D" strokeWidth="0.9" />
              </g>
            ))}
            <circle cx="140" cy="126" r="12" fill="#C8A24B" fillOpacity="0.32" stroke="#8C6621" strokeWidth="1.4" />
            <circle cx="140" cy="126" r="5.5" fill="#7A1C24" />
            <circle cx="140" cy="146" r="4" fill="#FAF8F4" stroke="#B6A88D" strokeWidth="0.9" />
          </g>
        )}
      </svg>
      <p className="mt-1 text-center font-mono text-[11px] tracking-wider text-[#6D5B42]">
        Archival Vault Plate · {purity}
      </p>
    </div>
  );
}

export function JewelryVisual({ product, className = '', aspectClass = 'aspect-[4/3]' }: JewelryVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const showFallback = !product.imageUrl || imgFailed;
  const fallbackMotif: SvgMotifType = product.svgMotif
    ? product.svgMotif
    : product.category === 'Vanki & Bangles'
      ? 'kada'
      : product.category === 'Bridal Sets'
        ? 'choker'
        : 'kasu';

  return (
    <div className={`relative w-full overflow-hidden bg-[#EFE9DD] ${aspectClass} ${className}`}>
      {showFallback ? (
        <ArchivalMotifPlate motif={fallbackMotif} name={product.name} purity={product.purity} />
      ) : (
        <img
          src={product.imageUrl!}
          alt={product.name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      )}
    </div>
  );
}
