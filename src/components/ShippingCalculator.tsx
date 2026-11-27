import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Truck } from 'lucide-react';
import type {
  CartItem,
  ShippingCourierOption,
  ShippingQuoteResponse,
} from '../types';
import {
  fetchLiveShippingRates,
  formatInr,
  isValidIndianPincode,
} from '../utils/imageAndFormat';

interface ShippingCalculatorProps {
  pickupPincode: string;
  pincode: string;
  onPincodeChange: (pin: string) => void;
  cart: CartItem[];
  selectedCourierId: number | null;
  onSelectCourier: (courierId: number | null) => void;
  onQuoteChange: (
    quote: ShippingQuoteResponse | null,
    loading: boolean,
    error: string
  ) => void;
}

export function ShippingCalculator({
  pickupPincode,
  pincode,
  onPincodeChange,
  cart,
  selectedCourierId,
  onSelectCourier,
  onQuoteChange,
}: ShippingCalculatorProps) {
  const [quote, setQuote] = useState<ShippingQuoteResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);

  const totalQuantity = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const totalActualWeightKg = useMemo(
    () =>
      Number(
        cart
          .reduce((sum, item) => sum + item.product.weightKg * item.quantity, 0)
          .toFixed(2)
      ),
    [cart]
  );

  const syncQuote = useCallback(
    (nextQuote: ShippingQuoteResponse | null, nextLoading: boolean, nextError: string) => {
      setQuote(nextQuote);
      setLoading(nextLoading);
      setError(nextError);
      onQuoteChange(nextQuote, nextLoading, nextError);
    },
    [onQuoteChange]
  );

  useEffect(() => {
    if (cart.length === 0 || !isValidIndianPincode(pincode)) {
      syncQuote(null, false, '');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      syncQuote(null, true, '');
      try {
        const res = await fetchLiveShippingRates({
          pickupPincode,
          deliveryPincode: pincode,
          items: cart,
          signal: controller.signal,
        });
        const preferred =
          selectedCourierId &&
          res.couriers.some((c) => c.courierCompanyId === selectedCourierId)
            ? selectedCourierId
            : (res.couriers.find((c) => c.isRecommended) ?? res.couriers[0])
                ?.courierCompanyId ?? null;
        onSelectCourier(preferred);
        syncQuote(res, false, '');
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const message =
            err instanceof Error ? err.message : 'Unable to fetch shipping rates.';
          syncQuote(null, false, message);
        }
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, pincode, pickupPincode, refreshNonce]);

  const selectedCourier: ShippingCourierOption | undefined = useMemo(() => {
    if (!quote || quote.couriers.length === 0) return undefined;
    return (
      quote.couriers.find((c) => c.courierCompanyId === selectedCourierId) ??
      quote.couriers[0]
    );
  }, [quote, selectedCourierId]);

  const handleManualFetch = () => {
    if (!isValidIndianPincode(pincode)) {
      syncQuote(null, false, 'Please enter a valid 6-digit Indian pin code.');
      return;
    }
    setRefreshNonce((n) => n + 1);
  };

  return (
    <section
      aria-label="Shipping Calculator"
      className="bg-[#F9F8F6] border border-[#E4E0D8] p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-[#8C6239]" />
          <h3 className="text-sm font-semibold text-[#171614]">
            Shipping Calculator
          </h3>
        </div>
        <span className="text-xs text-[#656059] tabular-nums">
          Origin {pickupPincode} · {totalActualWeightKg} kg ({totalQuantity}{' '}
          {totalQuantity === 1 ? 'unit' : 'units'})
        </span>
      </div>

      <div>
        <label
          htmlFor="checkout-pincode"
          className="block text-xs text-[#656059] mb-1.5"
        >
          Enter your 6-digit delivery pin code. Shipping rates update automatically with your cart weight and quantity.
        </label>
        <div className="flex gap-2">
          <input
            id="checkout-pincode"
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="e.g. 400001"
            value={pincode}
            onChange={(e) =>
              onPincodeChange(e.target.value.replace(/\D/g, '').slice(0, 6))
            }
            className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239] tabular-nums"
          />
          <button
            type="button"
            onClick={handleManualFetch}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#171614] text-white text-xs font-medium hover:bg-[#8C6239] disabled:bg-[#E4E0D8] disabled:text-[#656059] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Fetching...' : 'Check Rates'}
          </button>
        </div>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-[#656059]">
          <Loader2 className="w-4 h-4 animate-spin text-[#8C6239]" />
          <span>
            Fetching live rates for {totalQuantity}{' '}
            {totalQuantity === 1 ? 'unit' : 'units'} ({totalActualWeightKg} kg)...
          </span>
        </div>
      )}

      {error && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2">
          {error}
        </p>
      )}

      {!loading && quote && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[#656059]">
            <span>
              Chargeable Weight:{' '}
              <strong className="text-[#171614] tabular-nums">
                {quote.chargeableWeightKg} kg
              </strong>{' '}
              ({quote.dimensionsCm.length}×{quote.dimensionsCm.breadth}×
              {quote.dimensionsCm.height} cm)
            </span>
            <span className="text-[#2D4A3E] font-medium">
              {quote.source === 'shiprocket_live'
                ? 'Shiprocket Live'
                : 'Carrier Rate Card'}
            </span>
          </div>

          <div className="space-y-2">
            {quote.couriers.map((courier) => {
              const isSelected =
                courier.courierCompanyId === selectedCourier?.courierCompanyId;
              return (
                <label
                  key={courier.courierCompanyId}
                  className={`flex items-center justify-between p-3 border cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-white border-[#8C6239]'
                      : 'bg-white/60 border-[#E4E0D8] hover:border-[#656059]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="shiprocket-courier"
                      checked={isSelected}
                      onChange={() => onSelectCourier(courier.courierCompanyId)}
                      className="accent-[#8C6239]"
                    />
                    <div>
                      <p className="text-xs font-semibold text-[#171614]">
                        {courier.courierName}
                      </p>
                      <p className="text-[11px] text-[#656059]">
                        Est. {courier.estimatedDeliveryDays} · ETD {courier.etd}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-[#171614] tabular-nums">
                    {formatInr(courier.rateInr)}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
