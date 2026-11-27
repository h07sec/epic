import { useCallback, useEffect, useMemo, useState } from 'react';
import { signInWithPopup, type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Copy,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  CartItem,
  Order,
  ShippingCourierOption,
  ShippingQuoteResponse,
  StoreSettings,
} from '../types';
import {
  compressImageToDataUrl,
  formatInr,
  isValidIndianPincode,
} from '../utils/imageAndFormat';
import { SafeImage } from './SafeImage';
import { ShippingCalculator } from './ShippingCalculator';

interface CartCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  onUpdateQty: (productId: string, quantity: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  pincode: string;
  onPincodeChange: (pin: string) => void;
  storeSettings: StoreSettings;
  user: User | null;
}

type CheckoutStep = 'bag' | 'payment' | 'confirmed';

export function CartCheckoutDrawer({
  open,
  onClose,
  cart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  pincode,
  onPincodeChange,
  storeSettings,
  user,
}: CartCheckoutDrawerProps) {
  const [step, setStep] = useState<CheckoutStep>('bag');
  const [quote, setQuote] = useState<ShippingQuoteResponse | null>(null);
  const [selectedCourierId, setSelectedCourierId] = useState<number | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [shippingError, setShippingError] = useState('');

  // Customer delivery fields
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');

  // Payment QR & Screenshot
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [utrReference, setUtrReference] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotError, setScreenshotError] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.displayName || '');
      setCustomerEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  useEffect(() => {
    if (!open && step === 'confirmed') {
      setStep('bag');
      setConfirmedOrder(null);
    }
  }, [open, step]);

  const subtotalInr = useMemo(
    () => cart.reduce((sum, item) => sum + item.product.priceInr * item.quantity, 0),
    [cart]
  );

  const totalQuantity = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const handleQuoteChange = useCallback(
    (
      nextQuote: ShippingQuoteResponse | null,
      nextLoading: boolean,
      nextError: string
    ) => {
      setQuote(nextQuote);
      setLoadingShipping(nextLoading);
      setShippingError(nextError);
    },
    []
  );

  const selectedCourier: ShippingCourierOption | undefined = useMemo(() => {
    if (!quote || quote.couriers.length === 0) return undefined;
    return (
      quote.couriers.find((c) => c.courierCompanyId === selectedCourierId) ??
      quote.couriers[0]
    );
  }, [quote, selectedCourierId]);

  const shippingInr = selectedCourier ? selectedCourier.rateInr : 0;
  const totalInr = subtotalInr + shippingInr;

  // Generate dynamic scannable UPI QR code with exact ₹ total
  useEffect(() => {
    if (step !== 'payment' || totalInr <= 0) return;
    const upiUri = `upi://pay?pa=${encodeURIComponent(storeSettings.upiId)}&pn=${encodeURIComponent(
      storeSettings.merchantName
    )}&am=${totalInr.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Epic Walls Order')}`;

    QRCode.toDataURL(upiUri, { width: 260, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [step, totalInr, storeSettings.upiId, storeSettings.merchantName]);

  if (!open) return null;

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(storeSettings.upiId);
      setCopiedUpi(true);
      window.setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // Clipboard fallback not required
    }
  };

  const handleScreenshotUpload = async (file: File | undefined) => {
    if (!file) return;
    setScreenshotError('');
    try {
      const compressed = await compressImageToDataUrl(file, 960, 0.78);
      setScreenshotDataUrl(compressed);
    } catch (err) {
      setScreenshotError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const canProceedToPayment =
    cart.length > 0 &&
    isValidIndianPincode(pincode) &&
    Boolean(selectedCourier) &&
    !loadingShipping &&
    !shippingError;

  const handleProceedToPayment = () => {
    setSubmitError('');
    if (!canProceedToPayment) return;
    setStep('payment');
  };

  const handleGoogleSignIn = async () => {
    setSubmitError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handlePlaceOrder = async () => {
    setSubmitError('');

    if (!user) {
      setSubmitError('Please sign in with Google above to submit your order.');
      return;
    }

    if (customerName.trim().length < 2) {
      setSubmitError('Please enter your full name.');
      return;
    }
    if (!/^[0-9+\-\s]{8,20}$/.test(customerPhone.trim())) {
      setSubmitError('Please enter a valid 10-digit phone number.');
      return;
    }
    if (addressLine.trim().length < 5 || city.trim().length < 2 || stateName.trim().length < 2) {
      setSubmitError('Please complete your full delivery address, city, and state.');
      return;
    }
    if (!isValidIndianPincode(pincode) || !selectedCourier || !quote) {
      setSubmitError('Please enter a valid 6-digit pin code for live shipping calculation.');
      return;
    }
    if (!screenshotDataUrl || screenshotDataUrl.length < 20) {
      setSubmitError('Please upload your payment screenshot to confirm the order.');
      return;
    }

    setSubmittingOrder(true);
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const orderNumber = `EW-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

    const orderPayload: Order = {
      id: orderId,
      orderNumber,
      userId: user.uid,
      customerName: customerName.trim().slice(0, 100),
      customerEmail: (customerEmail.trim() || user.email || 'customer@epicwalls.in').slice(0, 120),
      customerPhone: customerPhone.trim().slice(0, 20),
      addressLine: addressLine.trim().slice(0, 300),
      city: city.trim().slice(0, 80),
      state: stateName.trim().slice(0, 80),
      pincode: pincode.trim(),
      items: cart.map((item) => ({
        productId: item.product.id,
        name: item.product.name,
        category: item.product.category,
        priceInr: Math.round(item.product.priceInr),
        weightKg: Number(item.product.weightKg),
        quantity: Math.round(item.quantity),
        imageUrl: item.product.imageUrl.slice(0, 400),
      })),
      totalQuantity: Math.round(totalQuantity),
      totalWeightKg: quote.chargeableWeightKg,
      subtotalInr: Math.round(subtotalInr),
      shippingInr: Math.round(selectedCourier.rateInr),
      totalInr: Math.round(totalInr),
      courierName: selectedCourier.courierName.slice(0, 100),
      shippingSource: quote.source,
      ...(utrReference.trim() ? { utrReference: utrReference.trim().slice(0, 80) } : {}),
      paymentScreenshotUrl: screenshotDataUrl,
      status: 'pending_verification',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'orders', orderId), orderPayload);
      setConfirmedOrder(orderPayload);
      onClearCart();
      setScreenshotDataUrl('');
      setUtrReference('');
      setStep('confirmed');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}`);
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171614]/55 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag and Checkout"
    >
      <div className="w-full max-w-xl bg-white h-full flex flex-col border-l border-[#E4E0D8] shadow-2xl">
        {/* Drawer Header */}
        <div className="px-6 py-5 border-b border-[#E4E0D8] flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#8C6239] font-medium">
              {step === 'bag'
                ? 'Your Bag'
                : step === 'payment'
                ? 'QR Payment & Confirmation'
                : 'Order Confirmed'}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#171614]">
              {step === 'bag'
                ? `Selected Wallpapers (${totalQuantity})`
                : step === 'payment'
                ? `Pay ${formatInr(totalInr)} via UPI`
                : `Order ${confirmedOrder?.orderNumber ?? ''}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#656059] hover:text-[#171614] transition-colors cursor-pointer"
            aria-label="Close bag"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {step === 'confirmed' && confirmedOrder && (
            <div className="space-y-6">
              <div className="bg-[#F9F8F6] border border-[#E4E0D8] p-6">
                <div className="flex items-center gap-3 mb-3">
                  <CheckCircle2 className="w-6 h-6 text-[#2D4A3E]" />
                  <div>
                    <p className="text-xs uppercase tracking-[0.16em] text-[#2D4A3E] font-semibold">
                      Payment Screenshot Submitted
                    </p>
                    <h3 className="font-display text-2xl font-semibold text-[#171614]">
                      Thank you, {confirmedOrder.customerName}
                    </h3>
                  </div>
                </div>
                <p className="text-sm text-[#656059] leading-relaxed">
                  Your order <strong className="text-[#171614]">{confirmedOrder.orderNumber}</strong> has been recorded. Our Indore atelier team will verify your payment screenshot and dispatch via{' '}
                  <strong className="text-[#171614]">{confirmedOrder.courierName}</strong> to pin code{' '}
                  <strong className="text-[#171614] tabular-nums">{confirmedOrder.pincode}</strong>.
                </p>
              </div>

              <div className="border border-[#E4E0D8] p-5 space-y-2.5 text-sm">
                <div className="flex justify-between text-[#656059]">
                  <span>Items ({confirmedOrder.totalQuantity} units)</span>
                  <span className="tabular-nums text-[#171614]">
                    {formatInr(confirmedOrder.subtotalInr)}
                  </span>
                </div>
                <div className="flex justify-between text-[#656059]">
                  <span>
                    Shipping ({confirmedOrder.courierName} · {confirmedOrder.totalWeightKg} kg)
                  </span>
                  <span className="tabular-nums text-[#171614]">
                    {formatInr(confirmedOrder.shippingInr)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-base text-[#171614] pt-2.5 border-t border-[#E4E0D8]">
                  <span>Total Paid</span>
                  <span className="tabular-nums">{formatInr(confirmedOrder.totalInr)}</span>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#656059] mb-2">
                  Uploaded Payment Proof
                </p>
                <img
                  src={confirmedOrder.paymentScreenshotUrl}
                  alt="Uploaded payment confirmation"
                  className="max-h-52 border border-[#E4E0D8] object-contain bg-[#F9F8F6]"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setStep('bag');
                  onClose();
                }}
                className="w-full py-3 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer"
              >
                Continue Exploring Catalog
              </button>
            </div>
          )}

          {step === 'bag' && cart.length === 0 && (
            <div className="py-16 text-center space-y-4">
              <p className="font-display text-2xl text-[#171614]">Your bag is empty</p>
              <p className="text-sm text-[#656059] max-w-xs mx-auto">
                Add wallpapers, 3D panels, or head cushions to calculate live Shiprocket delivery rates for your pin code.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer"
              >
                Browse Wallpapers
              </button>
            </div>
          )}

          {step === 'bag' && cart.length > 0 && (
            <>
              {/* Cart Items */}
              <div className="divide-y divide-[#E4E0D8]">
                {cart.map(({ product, quantity }) => (
                  <div key={product.id} className="py-4 first:pt-0 flex gap-4">
                    <div className="w-20 h-20 shrink-0 bg-[#F1EFEA] border border-[#E4E0D8] overflow-hidden">
                      <SafeImage
                        src={product.imageUrl}
                        alt={product.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.14em] text-[#8C6239]">
                            {product.category}
                          </p>
                          <h3 className="text-sm font-semibold text-[#171614] truncate">
                            {product.name}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(product.id)}
                          className="p-1 text-[#656059] hover:text-red-700 transition-colors cursor-pointer"
                          aria-label={`Remove ${product.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="text-xs text-[#656059] mt-0.5 tabular-nums">
                        {formatInr(product.priceInr)} each · {(product.weightKg * quantity).toFixed(2)} kg total
                      </p>

                      <div className="flex items-center justify-between mt-3">
                        <div className="inline-flex items-center border border-[#E4E0D8]">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, quantity - 1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-[#F1EFEA] cursor-pointer"
                            aria-label="Decrease item quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-9 text-center text-xs font-semibold tabular-nums">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, quantity + 1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-[#F1EFEA] cursor-pointer"
                            aria-label="Increase item quantity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <span className="text-sm font-semibold text-[#171614] tabular-nums">
                          {formatInr(product.priceInr * quantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Shipping Calculator Component */}
              <ShippingCalculator
                pickupPincode={storeSettings.pickupPincode}
                pincode={pincode}
                onPincodeChange={onPincodeChange}
                cart={cart}
                selectedCourierId={selectedCourierId}
                onSelectCourier={setSelectedCourierId}
                onQuoteChange={handleQuoteChange}
              />

              {/* Price Summary */}
              <div className="border-t border-[#E4E0D8] pt-4 space-y-2 text-sm">
                <div className="flex justify-between text-[#656059]">
                  <span>Product Subtotal ({totalQuantity} items)</span>
                  <span className="tabular-nums text-[#171614]">{formatInr(subtotalInr)}</span>
                </div>
                <div className="flex justify-between text-[#656059]">
                  <span>Shiprocket Delivery ({isValidIndianPincode(pincode) ? pincode : 'Enter pin'})</span>
                  <span className="tabular-nums text-[#171614]">
                    {selectedCourier ? formatInr(shippingInr) : '—'}
                  </span>
                </div>
                <div className="flex justify-between text-base font-semibold text-[#171614] pt-2 border-t border-[#E4E0D8]">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {selectedCourier ? formatInr(totalInr) : formatInr(subtotalInr)}
                  </span>
                </div>
              </div>
            </>
          )}

          {step === 'payment' && (
            <div className="space-y-6">
              {/* Delivery Address Details */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#171614]">1. Delivery Details</h3>
                  <button
                    type="button"
                    onClick={() => setStep('bag')}
                    className="text-xs text-[#8C6239] underline cursor-pointer"
                  >
                    Edit Bag / Pin Code
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder="Full Name *"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                  />
                  <input
                    type="tel"
                    placeholder="Phone (+91) *"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239] tabular-nums"
                  />
                </div>
                <input
                  type="email"
                  placeholder="Email Address *"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                />
                <input
                  type="text"
                  placeholder="Street Address / House / Flat No. *"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                />
                <div className="grid grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="City *"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                  />
                  <input
                    type="text"
                    placeholder="State *"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                  />
                  <input
                    type="text"
                    value={pincode}
                    readOnly
                    className="px-3.5 py-2.5 text-sm bg-[#F1EFEA] border border-[#E4E0D8] text-[#656059] tabular-nums"
                  />
                </div>
              </div>

              {/* QR Payment Display */}
              <div className="bg-[#F9F8F6] border border-[#E4E0D8] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#171614]">
                    2. Scan QR & Pay {formatInr(totalInr)}
                  </h3>
                  <span className="text-xs text-[#656059] tabular-nums">
                    {formatInr(subtotalInr)} + {formatInr(shippingInr)} shipping
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-5 bg-white border border-[#E4E0D8] p-4">
                  <div className="w-44 h-44 shrink-0 border border-[#E4E0D8] p-2 bg-white flex items-center justify-center">
                    {storeSettings.customQrImageUrl ? (
                      <img
                        src={storeSettings.customQrImageUrl}
                        alt="Epic Walls UPI QR Code"
                        className="w-full h-full object-contain"
                      />
                    ) : qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR Code for ${formatInr(totalInr)}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <Loader2 className="w-6 h-6 animate-spin text-[#8C6239]" />
                    )}
                  </div>

                  <div className="flex-1 space-y-2.5 text-center sm:text-left">
                    <p className="text-xs uppercase tracking-[0.16em] text-[#8C6239] font-medium">
                      {storeSettings.merchantName}
                    </p>
                    <p className="text-2xl font-semibold text-[#171614] tabular-nums">
                      {formatInr(totalInr)}
                    </p>
                    <div className="flex items-center justify-center sm:justify-start gap-2">
                      <code className="text-xs font-mono bg-[#F1EFEA] px-2.5 py-1 text-[#171614]">
                        {storeSettings.upiId}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="p-1.5 border border-[#E4E0D8] hover:border-[#8C6239] text-[#171614] cursor-pointer"
                        aria-label="Copy UPI ID"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {copiedUpi && (
                        <span className="text-xs text-[#2D4A3E] font-medium">Copied</span>
                      )}
                    </div>
                    <p className="text-xs text-[#656059] leading-relaxed">
                      Scan with PhonePe, Google Pay, Paytm, or BHIM UPI, then upload your payment screenshot below.
                    </p>
                  </div>
                </div>
              </div>

              {/* Payment Screenshot Upload */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#171614]">
                  3. Upload Payment Screenshot *
                </h3>

                <label className="block border border-dashed border-[#8C6239] bg-[#F9F8F6] hover:bg-[#F1EFEA] transition-colors p-5 text-center cursor-pointer">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleScreenshotUpload(e.target.files?.[0])}
                  />
                  {screenshotDataUrl ? (
                    <div className="space-y-3">
                      <img
                        src={screenshotDataUrl}
                        alt="Payment screenshot preview"
                        className="max-h-44 mx-auto border border-[#E4E0D8] object-contain bg-white"
                      />
                      <p className="text-xs font-medium text-[#2D4A3E]">
                        Screenshot attached — click to replace
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 py-2">
                      <ImagePlus className="w-6 h-6 text-[#8C6239] mx-auto" />
                      <p className="text-sm font-medium text-[#171614]">
                        Click to upload UPI payment screenshot
                      </p>
                      <p className="text-xs text-[#656059]">
                        PNG, JPG, or WebP up to 10 MB
                      </p>
                    </div>
                  )}
                </label>

                {screenshotError && (
                  <p className="text-xs text-red-700">{screenshotError}</p>
                )}

                <input
                  type="text"
                  placeholder="Optional UTR / UPI Transaction Reference ID"
                  value={utrReference}
                  onChange={(e) => setUtrReference(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239] font-mono"
                />
              </div>

              {/* Google Sign-In Gate if guest */}
              {!user && (
                <div className="bg-[#F1EFEA] border border-[#E4E0D8] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-[#8C6239] shrink-0 mt-0.5" />
                    <p className="text-xs text-[#171614] leading-relaxed">
                      Verify your Google account with one click to link your order receipt and screenshot securely.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    className="px-4 py-2 bg-[#171614] text-white text-xs font-medium hover:bg-[#8C6239] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              {submitError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5">
                  {submitError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Drawer Footer CTA */}
        {step !== 'confirmed' && cart.length > 0 && (
          <div className="px-6 py-4 border-t border-[#E4E0D8] bg-white">
            {step === 'bag' ? (
              <button
                type="button"
                disabled={!canProceedToPayment}
                onClick={handleProceedToPayment}
                className="w-full py-3.5 px-6 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] disabled:bg-[#E4E0D8] disabled:text-[#656059] transition-colors cursor-pointer"
              >
                {canProceedToPayment
                  ? `Proceed to QR Payment — ${formatInr(totalInr)}`
                  : 'Enter Valid Pin Code to Continue'}
              </button>
            ) : (
              <button
                type="button"
                disabled={submittingOrder || !user}
                onClick={() => void handlePlaceOrder()}
                className="w-full py-3.5 px-6 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] disabled:bg-[#E4E0D8] disabled:text-[#656059] transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {submittingOrder && <Loader2 className="w-4 h-4 animate-spin" />}
                {submittingOrder ? 'Confirming Order...' : `Submit Order & Confirm Payment (${formatInr(totalInr)})`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
