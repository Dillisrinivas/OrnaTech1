import { Heart, Minus, Plus, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Product } from '../shared/types.ts';
import { formatInr } from '../utils/format.ts';
import { JewelryVisual } from './JewelryVisual.tsx';

interface ProductDetailModalProps {
  product: Product | null;
  wishlisted: boolean;
  onClose: () => void;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (productId: string, quantity: number) => Promise<void>;
}

export function ProductDetailModal({
  product,
  wishlisted,
  onClose,
  onToggleWishlist,
  onAddToCart,
}: ProductDetailModalProps) {
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setQty(1);
  }, [product?.productId]);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, onClose]);

  if (!product) return null;

  const outOfStock = product.stock <= 0;

  const handleAdd = async () => {
    if (outOfStock || busy) return;
    setBusy(true);
    try {
      await onAddToCart(product.productId, qty);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1814]/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-5xl overflow-y-auto bg-[#FAF8F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product details"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center bg-[#FAF8F4]/90 text-[#1F1814] transition-colors hover:bg-[#1F1814] hover:text-[#FAF8F4]"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left Gallery */}
          <div className="md:col-span-6 lg:col-span-7">
            <JewelryVisual product={product} aspectClass="aspect-[4/3] md:h-full md:aspect-auto md:min-h-[520px]" />
          </div>

          {/* Right Contiguous Purchase Module */}
          <div className="flex flex-col justify-between p-6 md:col-span-6 md:p-8 lg:col-span-5 lg:p-10">
            <div>
              <p className="text-xs font-medium tracking-wider text-[#9A742B]">
                {product.category} <span aria-hidden="true">·</span> {product.craftStyle}
              </p>

              <h2 id="pdp-title" className="mt-2 font-serif text-3xl font-semibold leading-tight text-[#1F1814] md:text-4xl">
                {product.name}
              </h2>

              <p className="mt-2 text-sm leading-relaxed text-[#5C5148]">{product.subtitle}</p>

              <div className="mt-5 flex items-baseline justify-between border-y border-[#E4DDD2] py-4">
                <div>
                  <p className="font-mono text-2xl font-medium text-[#1F1814] tabular-nums">
                    {formatInr(product.priceInr)}
                  </p>
                  <p className="mt-0.5 text-xs text-[#5C5148]">Inclusive of craftwork · 3% GST at checkout</p>
                </div>
                <p className="text-xs font-medium text-[#244F3B]">
                  {outOfStock ? 'Currently Reserved' : `${product.stock} in Vault`}
                </p>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-[#1F1814]/90">{product.description}</p>

              <div className="mt-5 bg-[#F1ECE3] p-4">
                <p className="text-xs font-semibold text-[#7A1C24]">Traditional Bridal Note</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5C5148]">{product.heritageStory}</p>
              </div>

              {/* Specifications */}
              <dl className="mt-6 divide-y divide-[#E4DDD2] border-y border-[#E4DDD2] text-sm">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Gold Purity</dt>
                  <dd className="font-medium text-[#1F1814]">{product.purity}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Gross Weight</dt>
                  <dd className="font-mono text-[#1F1814] tabular-nums">{product.weightGrams.toFixed(1)} g</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Stones</dt>
                  <dd className="text-right text-[#1F1814]">{product.stones}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Dimensions</dt>
                  <dd className="text-right text-[#1F1814]">{product.dimensions}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Origin</dt>
                  <dd className="text-right text-[#1F1814]">{product.origin}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#5C5148]">Hallmark Ref</dt>
                  <dd className="font-mono text-xs text-[#1F1814]">{product.hallmarkId}</dd>
                </div>
              </dl>
            </div>

            <div className="mt-7 space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center border border-[#D4CBB9] bg-white">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={qty <= 1 || outOfStock}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="flex h-11 w-10 items-center justify-center text-[#1F1814] transition-colors hover:bg-[#F1ECE3] disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-10 text-center font-mono text-sm tabular-nums">{qty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={qty >= product.stock || outOfStock}
                    onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
                    className="flex h-11 w-10 items-center justify-center text-[#1F1814] transition-colors hover:bg-[#F1ECE3] disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={outOfStock || busy}
                  onClick={handleAdd}
                  className="flex h-11 flex-1 items-center justify-center bg-[#7A1C24] px-6 text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  {outOfStock ? 'Out of Stock' : busy ? 'Adding…' : `Add to Bag · ${formatInr(product.priceInr * qty)}`}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.productId)}
                  aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center border transition-colors ${
                    wishlisted
                      ? 'border-[#7A1C24] bg-[#7A1C24] text-[#FAF8F4]'
                      : 'border-[#D4CBB9] bg-white text-[#1F1814] hover:border-[#7A1C24] hover:text-[#7A1C24]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>

              <p className="flex items-center gap-2 text-xs text-[#5C5148]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#9A742B]" />
                <span>Complimentary insured bridal delivery above ₹50,000 with tamper-proof certificate.</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
