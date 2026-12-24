import { ArrowLeft, CheckCircle2, Minus, Plus, Tag, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Coupon, EnrichedCartItem, Order, SnsNotification } from '../shared/types.ts';
import { formatInr } from '../utils/format.ts';
import { JewelryVisual } from './JewelryVisual.tsx';

interface CartDrawerProps {
  open: boolean;
  items: EnrichedCartItem[];
  subtotalInr: number;
  coupons: Coupon[];
  onClose: () => void;
  onUpdateQty: (productId: string, quantity: number) => Promise<void>;
  onRemoveItem: (productId: string) => Promise<void>;
  onOrderCreated: (order: Order, notification: SnsNotification) => void;
  onOpenQuiz: () => void;
  onShowToast: (msg: string, kind?: 'success' | 'error') => void;
}

type DrawerStep = 'bag' | 'checkout' | 'confirmed';

export function CartDrawer({
  open,
  items,
  subtotalInr,
  coupons,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onOrderCreated,
  onOpenQuiz,
  onShowToast,
}: CartDrawerProps) {
  const [step, setStep] = useState<DrawerStep>('bag');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [appliedDiscount, setAppliedDiscount] = useState(0);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  // Checkout form state
  const [customerName, setCustomerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Chennai');
  const [stateName, setStateName] = useState('Tamil Nadu');
  const [postalCode, setPostalCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Showroom Reserve & Insured UPI');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [confirmedAlert, setConfirmedAlert] = useState<SnsNotification | null>(null);

  useEffect(() => {
    if (!open) {
      // Reset back to bag on close after order confirmation
      if (step === 'confirmed') setStep('bag');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, step]);

  // Re-validate applied coupon whenever subtotal changes
  useEffect(() => {
    if (!appliedCoupon) {
      setAppliedDiscount(0);
      return;
    }
    if (subtotalInr < appliedCoupon.minOrderInr || subtotalInr === 0) {
      setAppliedCoupon(null);
      setAppliedDiscount(0);
      setCouponMsg(null);
      if (subtotalInr > 0) {
        setCouponError(`Minimum order ₹${appliedCoupon.minOrderInr.toLocaleString('en-IN')} needed for ${appliedCoupon.code}.`);
      }
      return;
    }
    const raw = Math.round((subtotalInr * appliedCoupon.discountPercent) / 100);
    setAppliedDiscount(Math.min(raw, appliedCoupon.maxDiscountInr));
  }, [subtotalInr, appliedCoupon]);

  if (!open) return null;

  const availableCoupons = coupons.filter((c) => !c.used);
  const taxable = Math.max(0, subtotalInr - appliedDiscount);
  const gstInr = Math.round(taxable * 0.03);
  const shippingInr = items.length === 0 ? 0 : taxable >= 50000 ? 0 : 1500;
  const totalInr = taxable + gstInr + shippingInr;

  const applyCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    setApplyingCoupon(true);
    setCouponError(null);
    setCouponMsg(null);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCouponError(data.error || 'Could not apply coupon.');
        setAppliedCoupon(null);
        setAppliedDiscount(0);
        return;
      }
      setAppliedCoupon(data.coupon as Coupon);
      setAppliedDiscount(data.discountInr as number);
      setCouponInput(code);
      setCouponMsg(`${code} applied — saving ${formatInr(data.discountInr)}`);
    } catch {
      setCouponError('Network error while checking coupon.');
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleCheckoutSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          email,
          phone,
          address,
          city,
          state: stateName,
          postalCode,
          paymentMethod,
          notes,
          couponCode: appliedCoupon?.code ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Could not place order.');
        return;
      }
      setConfirmedOrder(data.order as Order);
      setConfirmedAlert(data.notification as SnsNotification);
      onOrderCreated(data.order as Order, data.notification as SnsNotification);
      setAppliedCoupon(null);
      setAppliedDiscount(0);
      setCouponInput('');
      setCouponMsg(null);
      setStep('confirmed');
      onShowToast(`Order ${data.order.orderId} confirmed — SNS alert sent.`);
    } catch {
      setFormError('Unable to reach checkout server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1F1814]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag and Checkout"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col bg-[#FAF8F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E4DDD2] px-6 py-5">
          <div className="flex items-center gap-3">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => setStep('bag')}
                aria-label="Back to shopping bag"
                className="flex h-8 w-8 items-center justify-center text-[#5C5148] hover:text-[#1F1814]"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="font-serif text-2xl font-semibold text-[#1F1814]">
              {step === 'bag' ? 'Shopping Bag' : step === 'checkout' ? 'Insured Checkout' : 'Order Confirmed'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-9 w-9 items-center justify-center text-[#5C5148] transition-colors hover:bg-[#F1ECE3] hover:text-[#1F1814]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 'confirmed' && confirmedOrder && (
            <div className="space-y-6">
              <div className="border border-[#244F3B]/30 bg-[#F1F6F3] p-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#244F3B]" />
                  <div>
                    <p className="font-serif text-2xl font-semibold text-[#1F1814]">
                      Thank you, {confirmedOrder.customerName}
                    </p>
                    <p className="mt-1 text-sm text-[#3F4A44]">
                      Order <span className="font-mono font-medium">{confirmedOrder.orderId}</span> is confirmed and queued for BIS hallmark verification.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-y border-[#E4DDD2] py-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#5C5148]">Subtotal</span>
                  <span className="font-mono tabular-nums">{formatInr(confirmedOrder.subtotalInr)}</span>
                </div>
                {confirmedOrder.discountInr > 0 && (
                  <div className="flex justify-between text-[#244F3B]">
                    <span>Discount ({confirmedOrder.couponCode})</span>
                    <span className="font-mono tabular-nums">-{formatInr(confirmedOrder.discountInr)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#5C5148]">Gold GST (3%)</span>
                  <span className="font-mono tabular-nums">{formatInr(confirmedOrder.gstInr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5C5148]">Insured Shipping</span>
                  <span className="font-mono tabular-nums">
                    {confirmedOrder.shippingInr === 0 ? 'Free' : formatInr(confirmedOrder.shippingInr)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[#E4DDD2] pt-2 text-base font-semibold">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">{formatInr(confirmedOrder.totalInr)}</span>
                </div>
              </div>

              {confirmedAlert && (
                <div className="bg-[#F1ECE3] p-4 text-sm">
                  <p className="font-mono text-[11px] font-medium tracking-wider text-[#9A742B]">
                    SNS Notification Logged · {confirmedAlert.deliveryMode === 'AWS_SNS' ? 'AWS SNS' : 'Local Demo'}
                  </p>
                  <p className="mt-1 font-medium text-[#1F1814]">{confirmedAlert.subject}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#5C5148]">{confirmedAlert.message}</p>
                  <p className="mt-2 font-mono text-[11px] text-[#5C5148]">To: {confirmedAlert.recipient}</p>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full bg-[#1F1814] text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#3A2E27]"
              >
                Continue Exploring
              </button>
            </div>
          )}

          {step === 'bag' && (
            <>
              {items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-16 text-center">
                  <p className="font-serif text-2xl font-medium text-[#1F1814]">Your bridal bag is empty</p>
                  <p className="mt-2 max-w-xs text-sm text-[#5C5148]">
                    Select temple harams, jhumkas, or heirloom suites from the collection to begin checkout.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenQuiz();
                    }}
                    className="mt-6 border border-[#7A1C24] px-5 py-2.5 text-sm font-medium text-[#7A1C24] transition-colors hover:bg-[#7A1C24] hover:text-[#FAF8F4]"
                  >
                    Take Heritage Quiz for up to 20% Off
                  </button>
                </div>
              ) : (
                <div className="space-y-6">
                  <ul className="divide-y divide-[#E4DDD2]">
                    {items.map((item) => (
                      <li key={item.productId} className="flex gap-4 py-4 first:pt-0">
                        <div className="w-24 shrink-0">
                          <JewelryVisual product={item.product} aspectClass="aspect-[4/3]" />
                        </div>
                        <div className="flex flex-1 flex-col justify-between">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-serif text-lg font-semibold leading-snug text-[#1F1814]">
                                {item.product.name}
                              </h3>
                              <p className="text-xs text-[#5C5148]">
                                {item.product.purity} · {item.product.weightGrams.toFixed(1)} g
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${item.product.name}`}
                              onClick={() => onRemoveItem(item.productId)}
                              className="p-1 text-[#5C5148] hover:text-[#7A1C24]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="mt-3 flex items-center justify-between">
                            <div className="flex items-center border border-[#D4CBB9] bg-white">
                              <button
                                type="button"
                                aria-label="Decrease item quantity"
                                onClick={() => onUpdateQty(item.productId, item.quantity - 1)}
                                className="flex h-8 w-8 items-center justify-center hover:bg-[#F1ECE3]"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-7 text-center font-mono text-xs tabular-nums">{item.quantity}</span>
                              <button
                                type="button"
                                aria-label="Increase item quantity"
                                disabled={item.quantity >= item.product.stock}
                                onClick={() => onUpdateQty(item.productId, item.quantity + 1)}
                                className="flex h-8 w-8 items-center justify-center hover:bg-[#F1ECE3] disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <span className="font-mono text-sm font-medium text-[#1F1814] tabular-nums">
                              {formatInr(item.lineTotalInr)}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Coupon Input */}
                  <div className="bg-[#F1ECE3] p-4">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#1F1814]">
                      <Tag className="h-3.5 w-3.5 text-[#9A742B]" />
                      <span>Apply Quiz or Bridal Coupon</span>
                    </div>
                    <div className="mt-2.5 flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="e.g. MUHURTHAM5"
                        className="h-10 flex-1 border border-[#D4CBB9] bg-white px-3 font-mono text-xs uppercase text-[#1F1814] placeholder:normal-case placeholder:text-[#8C8073]"
                      />
                      <button
                        type="button"
                        disabled={applyingCoupon || !couponInput.trim()}
                        onClick={() => applyCode(couponInput)}
                        className="h-10 bg-[#1F1814] px-4 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#3A2E27] disabled:opacity-50 whitespace-nowrap"
                      >
                        {applyingCoupon ? 'Checking…' : 'Apply'}
                      </button>
                    </div>

                    {couponMsg && <p className="mt-2 text-xs font-medium text-[#244F3B]">{couponMsg}</p>}
                    {couponError && <p className="mt-2 text-xs font-medium text-[#7A1C24]">{couponError}</p>}

                    {availableCoupons.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-[#E0D7C8] pt-3">
                        <p className="text-[11px] text-[#5C5148]">Your available coupons:</p>
                        <div className="flex flex-wrap gap-2">
                          {availableCoupons.slice(0, 4).map((c) => (
                            <button
                              key={c.code}
                              type="button"
                              onClick={() => applyCode(c.code)}
                              className={`border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                appliedCoupon?.code === c.code
                                  ? 'border-[#244F3B] bg-[#244F3B] text-white'
                                  : 'border-[#C9BEA9] bg-white text-[#1F1814] hover:border-[#7A1C24]'
                              }`}
                            >
                              {c.code} ({c.discountPercent}%)
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenQuiz();
                      }}
                      className="mt-3 text-xs font-medium text-[#7A1C24] underline underline-offset-4 hover:text-[#60141B]"
                    >
                      Need a higher discount? Take the 5-question Heritage Quiz
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {step === 'checkout' && (
            <form id="ornatech-checkout-form" onSubmit={handleCheckoutSubmit} className="space-y-4">
              {formError && (
                <div className="border border-[#7A1C24]/30 bg-[#7A1C24]/10 p-3 text-xs font-medium text-[#7A1C24]">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="co-name" className="block text-xs font-medium text-[#1F1814]">
                  Full Name
                </label>
                <input
                  id="co-name"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Priya Subramanian"
                  className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="co-email" className="block text-xs font-medium text-[#1F1814]">
                    Email (for SNS Order Alert)
                  </label>
                  <input
                    id="co-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="priya@example.in"
                    className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="co-phone" className="block text-xs font-medium text-[#1F1814]">
                    Phone Number
                  </label>
                  <input
                    id="co-phone"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98400 12345"
                    className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="co-address" className="block text-xs font-medium text-[#1F1814]">
                  Delivery Address
                </label>
                <input
                  id="co-address"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Door No., Street, Landmark"
                  className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="co-city" className="block text-xs font-medium text-[#1F1814]">
                    City
                  </label>
                  <input
                    id="co-city"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="co-state" className="block text-xs font-medium text-[#1F1814]">
                    State
                  </label>
                  <input
                    id="co-state"
                    required
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="co-pin" className="block text-xs font-medium text-[#1F1814]">
                    Postal Code
                  </label>
                  <input
                    id="co-pin"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="600004"
                    className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="co-pay" className="block text-xs font-medium text-[#1F1814]">
                  Payment Method (Simulated Checkout)
                </label>
                <select
                  id="co-pay"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                >
                  <option value="Showroom Reserve & Insured UPI">Showroom Reserve & Insured UPI</option>
                  <option value="UPI / NetBanking">UPI / NetBanking</option>
                  <option value="Credit / Debit Card">Credit / Debit Card</option>
                  <option value="Cash on Insured Delivery">Cash on Insured Delivery</option>
                </select>
              </div>

              <div>
                <label htmlFor="co-notes" className="block text-xs font-medium text-[#1F1814]">
                  Gift / Fitting Notes (Optional)
                </label>
                <textarea
                  id="co-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Include silk cord extension or bridal box message…"
                  className="mt-1 w-full border border-[#D4CBB9] bg-white p-3 text-sm"
                />
              </div>

              <p className="text-[11px] leading-relaxed text-[#5C5148]">
                Demo Notice: Totals, discounts, and 3% GST are verified server-side. Placing this order persists the record and logs an SNS confirmation notification locally.
              </p>
            </form>
          )}
        </div>

        {/* Footer Totals */}
        {step !== 'confirmed' && items.length > 0 && (
          <div className="border-t border-[#E4DDD2] bg-white px-6 py-5">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#5C5148]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatInr(subtotalInr)}</span>
              </div>
              {appliedDiscount > 0 && (
                <div className="flex justify-between font-medium text-[#244F3B]">
                  <span>Coupon ({appliedCoupon?.code})</span>
                  <span className="font-mono tabular-nums">-{formatInr(appliedDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#5C5148]">
                <span>Gold GST (3%)</span>
                <span className="font-mono tabular-nums">{formatInr(gstInr)}</span>
              </div>
              <div className="flex justify-between text-[#5C5148]">
                <span>Insured Delivery</span>
                <span className="font-mono tabular-nums">{shippingInr === 0 ? 'Free' : formatInr(shippingInr)}</span>
              </div>
              <div className="flex justify-between border-t border-[#E4DDD2] pt-2 text-base font-semibold text-[#1F1814]">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatInr(totalInr)}</span>
              </div>
            </div>

            {step === 'bag' ? (
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="mt-4 h-11 w-full bg-[#7A1C24] text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B]"
              >
                Proceed to Checkout
              </button>
            ) : (
              <button
                type="submit"
                form="ornatech-checkout-form"
                disabled={submitting}
                className="mt-4 h-11 w-full bg-[#7A1C24] text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] disabled:opacity-50"
              >
                {submitting ? 'Confirming Order…' : `Place Order · ${formatInr(totalInr)}`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
