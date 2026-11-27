import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { signInWithPopup, type User } from 'firebase/auth';
import { PackageCheck, X } from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { Order, OrderStatus } from '../types';
import { formatInr } from '../utils/imageAndFormat';

interface OrdersModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_verification: 'Pending Verification',
  payment_verified: 'Payment Verified',
  dispatched: 'Dispatched via Shiprocket',
  cancelled: 'Cancelled',
};

export function OrdersModal({ open, onClose, user }: OrdersModalProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !user) {
      setOrders([]);
      return;
    }

    setLoading(true);
    const q = query(collection(db, 'orders'), where('userId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as Order);
        rows.sort((a, b) => {
          const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return bSec - aSec;
        });
        setOrders(rows);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    );

    return () => unsub();
  }, [open, user]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171614]/60 backdrop-blur-[2px] flex items-center justify-center p-4 md:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="My Orders"
    >
      <div className="bg-white border border-[#E4E0D8] w-full max-w-3xl max-h-[88vh] flex flex-col shadow-xl">
        <div className="px-6 py-5 border-b border-[#E4E0D8] flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#8C6239] font-medium">
              Order History
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#171614]">
              Your Epic Walls Receipts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#656059] hover:text-[#171614] cursor-pointer"
            aria-label="Close orders"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {!user ? (
            <div className="py-12 text-center space-y-4">
              <PackageCheck className="w-8 h-8 text-[#8C6239] mx-auto" />
              <p className="text-sm text-[#656059]">
                Sign in with Google to view your placed wallpaper orders and uploaded payment receipts.
              </p>
              <button
                type="button"
                onClick={() => void signInWithPopup(auth, googleProvider)}
                className="px-5 py-2.5 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : loading ? (
            <p className="text-sm text-[#656059] py-8 text-center">Loading your orders...</p>
          ) : orders.length === 0 ? (
            <p className="text-sm text-[#656059] py-8 text-center">
              You have not placed any orders yet.
            </p>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="border border-[#E4E0D8] p-5 bg-[#F9F8F6] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E0D8]">
                  <div>
                    <span className="font-mono text-xs font-medium text-[#171614]">
                      {order.orderNumber}
                    </span>
                    <span className="mx-2 text-[#656059]">·</span>
                    <span className="text-xs text-[#656059]">
                      Pin Code {order.pincode} · {order.courierName}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-[#2D4A3E]">
                    {STATUS_LABELS[order.status] ?? order.status}
                  </span>
                </div>

                <div className="space-y-1 text-sm">
                  {order.items.map((item, idx) => (
                    <div key={`${order.id}-${idx}`} className="flex justify-between text-[#171614]">
                      <span>
                        {item.name} × {item.quantity}
                      </span>
                      <span className="tabular-nums">
                        {formatInr(item.priceInr * item.quantity)}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between text-xs text-[#656059] pt-1">
                    <span>Shipping ({order.totalWeightKg} kg)</span>
                    <span className="tabular-nums">{formatInr(order.shippingInr)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-[#171614] pt-2 border-t border-[#E4E0D8]">
                    <span>Total Paid</span>
                    <span className="tabular-nums">{formatInr(order.totalInr)}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
