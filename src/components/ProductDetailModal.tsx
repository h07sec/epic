import { useEffect, useState } from 'react';
import { Minus, Plus, Truck, X } from 'lucide-react';
import type { Product, ShippingQuoteResponse } from '../types';
import {
  fetchLiveShippingRates,
  formatInr,
  isValidIndianPincode,
} from '../utils/imageAndFormat';
import { SafeImage } from './SafeImage';

interface ProductDetailModalProps {
  product: Product | null;
  pickupPincode: string;
  initialPincode: string;
  onPincodeChange: (pin: string) => void;
  onClose: () => void;
  onAddToBag: (product: Product, quantity: number) => void;
}

export function ProductDetailModal({
  product,
  pickupPincode,
  initialPincode,
  onPincodeChange,
  onClose,
  onAddToBag,
}: ProductDetailModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [pincode, setPincode] = useState(initialPincode);
  const [quote, setQuote] = useState<ShippingQuoteResponse | null>(null);
  const [loadingRate, setLoadingRate] = useState(false);
  const [rateError, setRateError] = useState('');

  useEffect(() => {
    setQuantity(1);
    setQuote(null);
    setRateError('');
  }, [product?.id]);

  useEffect(() => {
    setPincode(initialPincode);
  }, [initialPincode]);

  useEffect(() => {
    if (!product || !isValidIndianPincode(pincode)) {
      setQuote(null);
      setRateError('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingRate(true);
      setRateError('');
      try {
        const res = await fetchLiveShippingRates({
          pickupPincode,
          deliveryPincode: pincode,
          items: [{ product, quantity }],
          signal: controller.signal,
        });
        setQuote(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setRateError(err instanceof Error ? err.message : 'Unable to fetch shipping rate.');
          setQuote(null);
        }
      } finally {
        setLoadingRate(false);
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [product, quantity, pincode, pickupPincode]);

  if (!product) return null;

  const subtotal = product.priceInr * quantity;
  const bestCourier = quote?.couriers?.[0];
  const shippingCost = bestCourier ? bestCourier.rateInr : null;
  const totalWithShipping = shippingCost !== null ? subtotal + shippingCost : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171614]/60 backdrop-blur-[2px] flex items-center justify-center p-4 md:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
    >
      <div className="bg-white border border-[#E4E0D8] w-full max-w-4xl overflow-hidden grid grid-cols-1 md:grid-cols-12 my-auto shadow-xl">
        {/* Left: Product Gallery */}
        <div className="md:col-span-6 bg-[#F1EFEA] relative min-h-[300px] md:min-h-[520px]">
          <SafeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover"
          />
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="md:col-span-6 p-6 md:p-8 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-start justify-between gap-4 mb-3">
              <p className="text-xs uppercase tracking-[0.18em] text-[#8C6239] font-medium">
                {product.category} · {product.inStock ? 'In Stock' : 'Out of Stock'}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="p-2 -mr-2 -mt-2 text-[#656059] hover:text-[#171614] transition-colors cursor-pointer"
                aria-label="Close product details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <h2 className="font-display text-3xl font-semibold text-[#171614] leading-tight mb-2">
              {product.name}
            </h2>

            <div className="flex items-baseline gap-3 mb-4">
              <span className="text-2xl font-semibold text-[#171614] tabular-nums">
                {formatInr(product.priceInr)}
              </span>
              <span className="text-xs text-[#656059]">per roll / unit</span>
            </div>

            <p className="text-sm text-[#656059] leading-relaxed mb-5">
              {product.description}
            </p>

            {/* Specifications */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 py-4 border-y border-[#E4E0D8] text-xs mb-5">
              <div>
                <dt className="text-[#656059]">Coverage / Size</dt>
                <dd className="font-medium text-[#171614] mt-0.5">{product.rollCoverage}</dd>
              </div>
              <div>
                <dt className="text-[#656059]">Material</dt>
                <dd className="font-medium text-[#171614] mt-0.5">{product.material}</dd>
              </div>
              <div>
                <dt className="text-[#656059]">Parcel Weight</dt>
                <dd className="font-medium text-[#171614] tabular-nums mt-0.5">
                  {product.weightKg} kg / unit
                </dd>
              </div>
              <div>
                <dt className="text-[#656059]">Box Dimensions</dt>
                <dd className="font-medium text-[#171614] tabular-nums mt-0.5">
                  {product.lengthCm} × {product.breadthCm} × {product.heightCm} cm
                </dd>
              </div>
            </dl>

            {/* Quantity Stepper */}
            <div className="flex items-center justify-between gap-4 mb-5">
              <span className="text-sm font-medium text-[#171614]">Quantity</span>
              <div className="inline-flex items-center border border-[#E4E0D8]">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-10 h-10 flex items-center justify-center text-[#171614] hover:bg-[#F1EFEA] transition-colors cursor-pointer"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-12 text-center text-sm font-semibold tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, product.stockQty || 50), q + 1))}
                  className="w-10 h-10 flex items-center justify-center text-[#171614] hover:bg-[#F1EFEA] transition-colors cursor-pointer"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Instant Shiprocket Pin Code Estimator */}
            <div className="bg-[#F9F8F6] border border-[#E4E0D8] p-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <label
                  htmlFor="pdp-pincode"
                  className="text-xs font-semibold text-[#171614] flex items-center gap-1.5"
                >
                  <Truck className="w-3.5 h-3.5 text-[#8C6239]" />
                  Live Shiprocket Delivery Estimator
                </label>
                <span className="text-[11px] text-[#656059] tabular-nums">
                  From {pickupPincode}
                </span>
              </div>

              <input
                id="pdp-pincode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="Enter 6-digit delivery pin code (e.g. 400001)"
                value={pincode}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setPincode(val);
                  onPincodeChange(val);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239] tabular-nums"
              />

              {loadingRate && (
                <p className="text-xs text-[#656059] mt-2.5">
                  Fetching live shipping rate for {quantity} {quantity === 1 ? 'unit' : 'units'}...
                </p>
              )}

              {rateError && (
                <p className="text-xs text-red-700 mt-2.5">{rateError}</p>
              )}

              {!loadingRate && quote && bestCourier && (
                <div className="mt-3 pt-3 border-t border-[#E4E0D8] space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#656059]">
                    <span>
                      Subtotal ({quantity} × {formatInr(product.priceInr)})
                    </span>
                    <span className="tabular-nums text-[#171614]">{formatInr(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#656059]">
                    <span>
                      {bestCourier.courierName} ({quote.chargeableWeightKg} kg)
                    </span>
                    <span className="tabular-nums text-[#171614]">
                      +{formatInr(bestCourier.rateInr)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold text-sm text-[#171614] pt-1.5 border-t border-[#E4E0D8]">
                    <span>Estimated Total</span>
                    <span className="tabular-nums">{formatInr(totalWithShipping ?? subtotal)}</span>
                  </div>
                  <p className="text-[11px] text-[#656059]">
                    Delivery in {bestCourier.estimatedDeliveryDays} · Rate scales automatically as quantity changes
                  </p>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!product.inStock}
            onClick={() => {
              onAddToBag(product, quantity);
              onClose();
            }}
            className="w-full py-3.5 px-6 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] disabled:bg-[#E4E0D8] disabled:text-[#656059] transition-colors cursor-pointer"
          >
            {product.inStock
              ? `Add ${quantity} to Bag — ${formatInr(subtotal)}`
              : 'Currently Out of Stock'}
          </button>
        </div>
      </div>
    </div>
  );
}
