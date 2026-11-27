import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ImagePlus,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_CATALOG } from '../data/defaultCatalog';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isAdminEmail,
  OperationType,
} from '../firebase';
import {
  PRODUCT_CATEGORIES,
  type Order,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type StoreSettings,
} from '../types';
import {
  compressImageToDataUrl,
  formatInr,
  isValidIndianPincode,
} from '../utils/imageAndFormat';
import { SafeImage } from './SafeImage';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  products: Product[];
  isUsingFallbackCatalog: boolean;
  storeSettings: StoreSettings;
}

type AdminTab = 'products' | 'orders' | 'settings';

interface ProductFormState {
  id: string;
  name: string;
  category: ProductCategory;
  priceInr: string;
  weightKg: string;
  lengthCm: string;
  breadthCm: string;
  heightCm: string;
  rollCoverage: string;
  material: string;
  finish: string;
  stockQty: string;
  inStock: boolean;
  featured: boolean;
  description: string;
  imageUrl: string;
}

const EMPTY_FORM: ProductFormState = {
  id: '',
  name: '',
  category: 'Epic Walls',
  priceInr: '1000',
  weightKg: '1.2',
  lengthCm: '55',
  breadthCm: '10',
  heightCm: '10',
  rollCoverage: '57 sq. ft. (0.53m × 10m)',
  material: 'Non-Woven Vinyl · Peel & Stick',
  finish: 'Matte Textured',
  stockQty: '25',
  inStock: true,
  featured: true,
  description: '',
  imageUrl: '/src/assets/images/product_epic_signature_1795791039721.jpg',
};

export function AdminPanelModal({
  open,
  onClose,
  user,
  products,
  isUsingFallbackCatalog,
  storeSettings,
}: AdminPanelModalProps) {
  const [tab, setTab] = useState<AdminTab>('products');
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [seedingCatalog, setSeedingCatalog] = useState(false);
  const [productError, setProductError] = useState('');
  const [productSuccess, setProductSuccess] = useState('');

  // Orders state
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [previewScreenshot, setPreviewScreenshot] = useState<string | null>(null);

  // Settings state
  const [pickupPincode, setPickupPincode] = useState(storeSettings.pickupPincode);
  const [upiId, setUpiId] = useState(storeSettings.upiId);
  const [merchantName, setMerchantName] = useState(storeSettings.merchantName);
  const [customQrImageUrl, setCustomQrImageUrl] = useState(storeSettings.customQrImageUrl || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState('');
  const [shiprocketStatus, setShiprocketStatus] = useState<{
    configured: boolean;
    authenticated: boolean;
    authError?: string;
  } | null>(null);

  const authorizedAdmin = Boolean(user && user.emailVerified && isAdminEmail(user.email));

  useEffect(() => {
    setPickupPincode(storeSettings.pickupPincode);
    setUpiId(storeSettings.upiId);
    setMerchantName(storeSettings.merchantName);
    setCustomQrImageUrl(storeSettings.customQrImageUrl || '');
  }, [storeSettings]);

  useEffect(() => {
    if (!open || !authorizedAdmin) return;

    fetch('/api/shipping/status')
      .then((r) => r.json())
      .then((d: { configured?: boolean; authenticated?: boolean; authError?: string }) =>
        setShiprocketStatus({
          configured: Boolean(d.configured),
          authenticated: Boolean(d.authenticated),
          authError: d.authError,
        })
      )
      .catch(() =>
        setShiprocketStatus({ configured: false, authenticated: false })
      );

    const unsub = onSnapshot(
      collection(db, 'orders'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Order);
        list.sort((a, b) => {
          const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return bSec - aSec;
        });
        setOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );

    return () => unsub();
  }, [open, authorizedAdmin]);

  if (!open) return null;

  const handleProductImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setProductError('');
    try {
      const compressed = await compressImageToDataUrl(file, 900, 0.78);
      setForm((prev) => ({ ...prev, imageUrl: compressed }));
    } catch (err) {
      setProductError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const handleQrUpload = async (file: File | undefined) => {
    if (!file) return;
    setSettingsMessage('');
    try {
      const compressed = await compressImageToDataUrl(file, 700, 0.85);
      setCustomQrImageUrl(compressed);
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : 'Unable to process QR image.');
    }
  };

  const handleSeedDefaultCatalog = async () => {
    setSeedingCatalog(true);
    setProductError('');
    setProductSuccess('');
    try {
      for (const item of DEFAULT_CATALOG) {
        await setDoc(doc(db, 'products', item.id), {
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setProductSuccess('Starter wallpaper catalog published to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSeedingCatalog(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setProductError('');
    setProductSuccess('');

    const priceInr = Number(form.priceInr);
    const weightKg = Number(form.weightKg);
    const lengthCm = Number(form.lengthCm);
    const breadthCm = Number(form.breadthCm);
    const heightCm = Number(form.heightCm);
    const stockQty = Number(form.stockQty);

    if (form.name.trim().length < 2) {
      setProductError('Product name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(priceInr) || priceInr < 1) {
      setProductError('Price (INR) must be at least ₹1.');
      return;
    }
    if (!Number.isFinite(weightKg) || weightKg < 0.1) {
      setProductError('Weight must be at least 0.1 kg for Shiprocket calculations.');
      return;
    }
    if (form.description.trim().length < 10) {
      setProductError('Description must be at least 10 characters.');
      return;
    }
    if (!form.imageUrl.trim()) {
      setProductError('Please upload a product photo or provide an image path.');
      return;
    }

    setSavingProduct(true);
    const id =
      editingId ??
      `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const payload = {
      id,
      name: form.name.trim().slice(0, 120),
      category: form.category,
      priceInr: Math.round(priceInr),
      weightKg: Number(weightKg.toFixed(2)),
      lengthCm: Math.max(1, Math.round(lengthCm || 55)),
      breadthCm: Math.max(1, Math.round(breadthCm || 10)),
      heightCm: Math.max(1, Math.round(heightCm || 10)),
      rollCoverage: form.rollCoverage.trim().slice(0, 80),
      material: form.material.trim().slice(0, 80),
      finish: form.finish.trim().slice(0, 60),
      stockQty: Math.max(0, Math.round(stockQty || 0)),
      inStock: form.inStock,
      featured: form.featured,
      description: form.description.trim().slice(0, 1500),
      imageUrl: form.imageUrl.trim(),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingId) {
        const existingProduct = products.find((p) => p.id === editingId);
        await setDoc(doc(db, 'products', editingId), {
          ...payload,
          createdAt: existingProduct?.createdAt ?? serverTimestamp(),
        });
        setProductSuccess(`Updated "${payload.name}".`);
      } else {
        await setDoc(doc(db, 'products', id), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        setProductSuccess(`Added "${payload.name}" to catalog.`);
      }
      setForm(EMPTY_FORM);
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${id}`);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleEditProduct = (product: Product) => {
    setEditingId(product.id);
    setForm({
      id: product.id,
      name: product.name,
      category: product.category,
      priceInr: String(product.priceInr),
      weightKg: String(product.weightKg),
      lengthCm: String(product.lengthCm),
      breadthCm: String(product.breadthCm),
      heightCm: String(product.heightCm),
      rollCoverage: product.rollCoverage,
      material: product.material,
      finish: product.finish ?? '',
      stockQty: String(product.stockQty),
      inStock: product.inStock,
      featured: product.featured,
      description: product.description,
      imageUrl: product.imageUrl,
    });
    setProductError('');
    setProductSuccess('');
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      if (editingId === productId) {
        setEditingId(null);
        setForm(EMPTY_FORM);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
    }
  };

  const handleOrderStatusChange = async (orderId: string, status: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMessage('');
    if (!isValidIndianPincode(pickupPincode)) {
      setSettingsMessage('Please enter a valid 6-digit Indian warehouse pin code.');
      return;
    }
    if (upiId.trim().length < 3 || merchantName.trim().length < 2) {
      setSettingsMessage('Please enter a valid UPI ID and Merchant Name.');
      return;
    }

    setSavingSettings(true);
    try {
      await setDoc(doc(db, 'settings', 'store'), {
        pickupPincode: pickupPincode.trim(),
        upiId: upiId.trim(),
        merchantName: merchantName.trim(),
        customQrImageUrl: customQrImageUrl.trim(),
        updatedAt: serverTimestamp(),
      });
      setSettingsMessage('Store shipping origin and QR payment settings saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/store');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredOrders =
    orderFilter === 'all' ? orders : orders.filter((o) => o.status === orderFilter);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171614]/65 backdrop-blur-[2px] flex items-center justify-center p-4 md:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Epic Walls Admin Panel"
    >
      <div className="bg-white border border-[#E4E0D8] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E0D8] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#8C6239] font-medium">
              Epic Walls Atelier Console
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#171614]">
              Store & Catalog Administration
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <div className="flex items-center gap-3 text-xs text-[#656059]">
                <span className="hidden sm:inline">{user.email}</span>
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E4E0D8] hover:border-[#171614] text-[#171614] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-[#656059] hover:text-[#171614] cursor-pointer"
              aria-label="Close admin panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Auth Gate */}
        {!authorizedAdmin ? (
          <div className="p-10 text-center space-y-4">
            <h3 className="font-display text-3xl text-[#171614]">
              Administrator Sign-In Required
            </h3>
            <p className="text-sm text-[#656059] max-w-md mx-auto leading-relaxed">
              Sign in with an authorized Epic Walls Google account to add wallpapers, update shipping weights, verify customer payment screenshots, and manage QR settings.
            </p>
            {user && !isAdminEmail(user.email) && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 inline-block px-4 py-2">
                Signed in as {user.email}, which does not have admin access.
              </p>
            )}
            <div>
              <button
                type="button"
                onClick={() => void signInWithPopup(auth, googleProvider)}
                className="px-6 py-3 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="px-6 pt-3 border-b border-[#E4E0D8] flex items-center gap-6 bg-[#F9F8F6]">
              {(
                [
                  ['products', `Products (${products.length})`],
                  ['orders', `Orders & Screenshots (${orders.length})`],
                  ['settings', 'Shipping & QR Settings'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === key
                      ? 'border-[#8C6239] text-[#171614]'
                      : 'border-transparent text-[#656059] hover:text-[#171614]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-6">
              {tab === 'products' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                  {/* Left: Add / Edit Form */}
                  <form
                    onSubmit={(e) => void handleSaveProduct(e)}
                    className="lg:col-span-5 space-y-4 bg-[#F9F8F6] border border-[#E4E0D8] p-5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-xl font-semibold text-[#171614]">
                        {editingId ? 'Edit Wallpaper Product' : 'Add New Wallpaper'}
                      </h3>
                      {editingId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setForm(EMPTY_FORM);
                          }}
                          className="text-xs text-[#8C6239] underline cursor-pointer"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#171614] mb-1">
                        Product Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="e.g. Mysore Silk Botanical Wallpaper"
                        className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Collection *
                        </label>
                        <select
                          value={form.category}
                          onChange={(e) =>
                            setForm({ ...form, category: e.target.value as ProductCategory })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                        >
                          {PRODUCT_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Price (₹ INR) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={form.priceInr}
                          onChange={(e) => setForm({ ...form, priceInr: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239] tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Mandatory Shiprocket Parcel Fields */}
                    <div className="grid grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-[#171614] mb-1">
                          Weight (kg) *
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          required
                          value={form.weightKg}
                          onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                          className="w-full px-2.5 py-2 text-sm bg-white border border-[#E4E0D8] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#171614] mb-1">
                          L (cm) *
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={form.lengthCm}
                          onChange={(e) => setForm({ ...form, lengthCm: e.target.value })}
                          className="w-full px-2.5 py-2 text-sm bg-white border border-[#E4E0D8] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#171614] mb-1">
                          B (cm) *
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={form.breadthCm}
                          onChange={(e) => setForm({ ...form, breadthCm: e.target.value })}
                          className="w-full px-2.5 py-2 text-sm bg-white border border-[#E4E0D8] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#171614] mb-1">
                          H (cm) *
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={form.heightCm}
                          onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                          className="w-full px-2.5 py-2 text-sm bg-white border border-[#E4E0D8] tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Roll Coverage / Size *
                        </label>
                        <input
                          type="text"
                          required
                          value={form.rollCoverage}
                          onChange={(e) => setForm({ ...form, rollCoverage: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Stock Qty *
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={form.stockQty}
                          onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Material *
                        </label>
                        <input
                          type="text"
                          required
                          value={form.material}
                          onChange={(e) => setForm({ ...form, material: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#171614] mb-1">
                          Surface Finish
                        </label>
                        <input
                          type="text"
                          value={form.finish}
                          onChange={(e) => setForm({ ...form, finish: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#171614] mb-1">
                        Description *
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Describe pattern repeat, adhesive type, and room suitability..."
                        className="w-full px-3 py-2 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-[#171614]">
                        Product Photo *
                      </label>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-[#E4E0D8] hover:border-[#8C6239] text-xs font-medium cursor-pointer">
                          <ImagePlus className="w-4 h-4 text-[#8C6239]" />
                          Upload Image
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => void handleProductImageUpload(e.target.files?.[0])}
                          />
                        </label>
                        <input
                          type="text"
                          value={form.imageUrl}
                          onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                          placeholder="Or paste image URL"
                          className="flex-1 px-3 py-2 text-xs bg-white border border-[#E4E0D8]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-6 pt-1 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.inStock}
                          onChange={(e) => setForm({ ...form, inStock: e.target.checked })}
                          className="accent-[#8C6239]"
                        />
                        In Stock
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.featured}
                          onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                          className="accent-[#8C6239]"
                        />
                        Featured in Catalog
                      </label>
                    </div>

                    {productError && (
                      <p className="text-xs text-red-700">{productError}</p>
                    )}
                    {productSuccess && (
                      <p className="text-xs text-[#2D4A3E] font-medium">{productSuccess}</p>
                    )}

                    <button
                      type="submit"
                      disabled={savingProduct}
                      className="w-full py-3 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer flex items-center justify-center gap-2"
                    >
                      {savingProduct ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                      {editingId ? 'Save Product Changes' : 'Add Product to Store'}
                    </button>
                  </form>

                  {/* Right: Product Inventory List */}
                  <div className="lg:col-span-7 space-y-4">
                    {isUsingFallbackCatalog && (
                      <div className="bg-[#F9F8F6] border border-[#E4E0D8] p-4 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-[#656059]">
                          Your live Firestore database currently has 0 products and is showing the starter showcase. Publish the starter catalog to edit or customize these items directly.
                        </p>
                        <button
                          type="button"
                          disabled={seedingCatalog}
                          onClick={() => void handleSeedDefaultCatalog()}
                          className="px-4 py-2 bg-[#8C6239] text-white text-xs font-medium hover:bg-[#734E2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {seedingCatalog ? 'Publishing...' : 'Publish Starter Catalog to DB'}
                        </button>
                      </div>
                    )}

                    <div className="divide-y divide-[#E4E0D8] border border-[#E4E0D8]">
                      {products.map((product) => (
                        <div
                          key={product.id}
                          className="p-4 flex items-center justify-between gap-4 bg-white"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <div className="w-16 h-16 shrink-0 bg-[#F1EFEA] border border-[#E4E0D8] overflow-hidden">
                              <SafeImage
                                src={product.imageUrl}
                                alt={product.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] uppercase tracking-[0.14em] text-[#8C6239]">
                                {product.category} · {product.weightKg} kg
                              </p>
                              <h4 className="text-sm font-semibold text-[#171614] truncate">
                                {product.name}
                              </h4>
                              <p className="text-xs text-[#656059] tabular-nums">
                                {formatInr(product.priceInr)} · Stock: {product.stockQty}
                              </p>
                            </div>
                          </div>

                          {!isUsingFallbackCatalog && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleEditProduct(product)}
                                className="p-2 border border-[#E4E0D8] hover:border-[#171614] text-[#171614] cursor-pointer"
                                aria-label={`Edit ${product.name}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteProduct(product.id)}
                                className="p-2 border border-[#E4E0D8] hover:border-red-600 text-[#656059] hover:text-red-700 cursor-pointer"
                                aria-label={`Delete ${product.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'orders' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ['all', 'All Orders'],
                        ['pending_verification', 'Pending Verification'],
                        ['payment_verified', 'Payment Verified'],
                        ['dispatched', 'Dispatched'],
                        ['cancelled', 'Cancelled'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setOrderFilter(key)}
                        className={`px-3.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                          orderFilter === key
                            ? 'bg-[#171614] text-white border-[#171614]'
                            : 'bg-white text-[#656059] border-[#E4E0D8] hover:text-[#171614]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {filteredOrders.length === 0 ? (
                    <p className="text-sm text-[#656059] py-10 text-center">
                      No orders in this category yet.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {filteredOrders.map((order) => (
                        <div
                          key={order.id}
                          className="border border-[#E4E0D8] p-5 bg-[#F9F8F6] grid grid-cols-1 md:grid-cols-12 gap-5"
                        >
                          <div className="md:col-span-8 space-y-2.5">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="font-mono text-xs font-semibold text-[#171614]">
                                {order.orderNumber}
                              </span>
                              <span className="text-xs text-[#656059]">
                                {order.customerName} · {order.customerPhone} · {order.customerEmail}
                              </span>
                            </div>

                            <p className="text-xs text-[#656059]">
                              Ship to: {order.addressLine}, {order.city}, {order.state} —{' '}
                              <strong className="text-[#171614] tabular-nums">{order.pincode}</strong>
                            </p>

                            <div className="bg-white border border-[#E4E0D8] p-3 text-xs space-y-1">
                              {order.items.map((item, idx) => (
                                <div key={`${order.id}-item-${idx}`} className="flex justify-between">
                                  <span>
                                    {item.name} × {item.quantity}
                                  </span>
                                  <span className="tabular-nums">
                                    {formatInr(item.priceInr * item.quantity)}
                                  </span>
                                </div>
                              ))}
                              <div className="flex justify-between text-[#656059] pt-1 border-t border-[#E4E0D8]">
                                <span>
                                  {order.courierName} ({order.totalWeightKg} kg)
                                </span>
                                <span className="tabular-nums">{formatInr(order.shippingInr)}</span>
                              </div>
                              <div className="flex justify-between font-semibold text-[#171614] pt-1">
                                <span>Total Paid</span>
                                <span className="tabular-nums">{formatInr(order.totalInr)}</span>
                              </div>
                            </div>

                            {order.utrReference && (
                              <p className="text-xs font-mono text-[#171614]">
                                UTR / Ref: {order.utrReference}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <span className="text-xs text-[#656059] mr-1">Update Status:</span>
                              {(
                                [
                                  ['pending_verification', 'Pending'],
                                  ['payment_verified', 'Verify Payment'],
                                  ['dispatched', 'Mark Dispatched'],
                                  ['cancelled', 'Cancel'],
                                ] as const
                              ).map(([st, label]) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => void handleOrderStatusChange(order.id, st)}
                                  className={`px-3 py-1 text-xs font-medium border cursor-pointer ${
                                    order.status === st
                                      ? 'bg-[#2D4A3E] text-white border-[#2D4A3E]'
                                      : 'bg-white text-[#171614] border-[#E4E0D8] hover:border-[#171614]'
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Payment Screenshot Proof */}
                          <div className="md:col-span-4 flex flex-col justify-between">
                            <div>
                              <p className="text-xs font-medium text-[#171614] mb-2">
                                Payment Screenshot
                              </p>
                              <button
                                type="button"
                                onClick={() => setPreviewScreenshot(order.paymentScreenshotUrl)}
                                className="block w-full border border-[#E4E0D8] bg-white p-1.5 hover:border-[#8C6239] cursor-pointer"
                              >
                                <img
                                  src={order.paymentScreenshotUrl}
                                  alt={`Payment proof for ${order.orderNumber}`}
                                  className="h-36 w-full object-contain"
                                />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'settings' && (
                <form
                  onSubmit={(e) => void handleSaveSettings(e)}
                  className="max-w-xl space-y-5"
                >
                  <div className="bg-[#F9F8F6] border border-[#E4E0D8] p-4 text-xs text-[#656059] leading-relaxed space-y-1.5">
                    <strong className="text-[#171614] block">
                      Shiprocket Live API Status:{' '}
                      {shiprocketStatus === null
                        ? 'Checking...'
                        : shiprocketStatus.authenticated
                        ? 'Connected & Authenticated'
                        : shiprocketStatus.configured
                        ? 'Credentials Found — Authentication Rejected'
                        : 'Using Zone & Weight Estimator (Credentials Not Set)'}
                    </strong>
                    {shiprocketStatus?.authError ? (
                      <p className="text-red-700">{shiprocketStatus.authError}</p>
                    ) : (
                      <p>
                        To fetch live carrier quotes directly from your Shiprocket account, add{' '}
                        <code className="font-mono text-[#171614]">SHIPROCKET_EMAIL</code> and{' '}
                        <code className="font-mono text-[#171614]">SHIPROCKET_PASSWORD</code> from a dedicated API User in AI Studio Settings → Secrets.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#171614] mb-1">
                      Indore Dispatch Warehouse Pin Code *
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={pickupPincode}
                      onChange={(e) =>
                        setPickupPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8] tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#171614] mb-1">
                      UPI ID (for Dynamic Checkout QR) *
                    </label>
                    <input
                      type="text"
                      required
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8] font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#171614] mb-1">
                      Merchant Display Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E4E0D8]"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-[#171614]">
                      Optional Custom Static UPI QR Image (overrides auto-generated QR)
                    </label>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-3.5 py-2 border border-[#E4E0D8] hover:border-[#8C6239] text-xs font-medium cursor-pointer">
                        <ImagePlus className="w-4 h-4 text-[#8C6239]" />
                        Upload Custom QR
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => void handleQrUpload(e.target.files?.[0])}
                        />
                      </label>
                      {customQrImageUrl && (
                        <button
                          type="button"
                          onClick={() => setCustomQrImageUrl('')}
                          className="text-xs text-red-700 underline cursor-pointer"
                        >
                          Use Dynamic Amount QR Instead
                        </button>
                      )}
                    </div>
                    {customQrImageUrl && (
                      <img
                        src={customQrImageUrl}
                        alt="Custom Store QR Preview"
                        className="w-36 h-36 object-contain border border-[#E4E0D8] p-2 bg-white"
                      />
                    )}
                  </div>

                  {settingsMessage && (
                    <p className="text-xs text-[#2D4A3E] font-medium">{settingsMessage}</p>
                  )}

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-6 py-3 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors cursor-pointer"
                  >
                    {savingSettings ? 'Saving Settings...' : 'Save Shipping & QR Settings'}
                  </button>
                </form>
              )}
            </div>
          </>
        )}
      </div>

      {/* Lightbox for Payment Screenshot Inspection */}
      {previewScreenshot && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-6"
          onClick={() => setPreviewScreenshot(null)}
        >
          <img
            src={previewScreenshot}
            alt="Full payment screenshot"
            className="max-h-[88vh] max-w-full object-contain bg-white p-2"
          />
        </div>
      )}
    </div>
  );
}
