import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { ArrowRight, Menu, Search, ShoppingBag, X } from 'lucide-react';
import { AdminPanelModal } from './components/AdminPanelModal';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer';
import { OrdersModal } from './components/OrdersModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { SafeImage } from './components/SafeImage';
import {
  DEFAULT_CATALOG,
  DEFAULT_STORE_SETTINGS,
  HERO_BANNER_IMAGE,
} from './data/defaultCatalog';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  PRODUCT_CATEGORIES,
  type CartItem,
  type Product,
  type ProductCategory,
  type StoreSettings,
} from './types';
import { formatInr } from './utils/imageAndFormat';

const CART_STORAGE_KEY = 'epic_walls_bag_v1';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [firestoreProducts, setFirestoreProducts] = useState<Product[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);

  const [selectedCategory, setSelectedCategory] = useState<'All' | ProductCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [customerPincode, setCustomerPincode] = useState('');
  const [bagOpen, setBagOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Product);
        list.sort((a, b) => Number(b.featured) - Number(a.featured));
        setFirestoreProducts(list);
        setProductsLoaded(true);
      },
      (err) => {
        setProductsLoaded(true);
        handleFirestoreError(err, OperationType.LIST, 'products');
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'store'),
      (snap) => {
        if (snap.exists()) {
          setStoreSettings(snap.data() as StoreSettings);
        } else {
          fetch('/api/shipping/status')
            .then((r) => r.json())
            .then((d: { defaultPickupPincode?: string }) => {
              if (d.defaultPickupPincode) {
                setStoreSettings((prev) => ({
                  ...prev,
                  pickupPincode: d.defaultPickupPincode!,
                }));
              }
            })
            .catch(() => {});
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/store')
    );

    return () => {
      unsubProducts();
      unsubSettings();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  const isUsingFallbackCatalog = productsLoaded && firestoreProducts.length === 0;
  const displayProducts = isUsingFallbackCatalog ? DEFAULT_CATALOG : firestoreProducts;

  const filteredProducts = useMemo(() => {
    return displayProducts.filter((product) => {
      const matchesCat =
        selectedCategory === 'All' || product.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        product.name.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        product.material.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [displayProducts, selectedCategory, searchQuery]);

  const totalBagCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const handleAddToBag = (product: Product, quantity = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, product, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prev, { product, quantity }];
    });
    setBagOpen(true);
  };

  const handleUpdateQty = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item
      )
    );
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  return (
    <div className="min-h-screen bg-[#F9F8F6] text-[#171614] flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#F9F8F6]/95 backdrop-blur-sm border-b border-[#E4E0D8]">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            className="font-display text-2xl font-semibold tracking-tight text-[#171614] whitespace-nowrap shrink-0"
          >
            Epic Walls
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#656059]">
            <a
              href="#catalog"
              className="hover:text-[#171614] transition-colors whitespace-nowrap shrink-0"
            >
              Shop
            </a>
            <a
              href="#catalog"
              onClick={() => setSelectedCategory('All')}
              className="hover:text-[#171614] transition-colors whitespace-nowrap shrink-0"
            >
              Collections
            </a>
            <a
              href="#about"
              className="hover:text-[#171614] transition-colors whitespace-nowrap shrink-0"
            >
              About
            </a>
            <button
              type="button"
              onClick={() => setOrdersOpen(true)}
              className="hover:text-[#171614] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              My Orders
            </button>
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="hover:text-[#171614] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#171614] text-white text-xs font-medium hover:bg-[#8C6239] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">Bag ({totalBagCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-[#171614] cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E4E0D8] bg-[#F9F8F6] px-6 py-4 flex flex-col gap-3 text-sm font-medium text-[#171614]">
            <a
              href="#catalog"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1"
            >
              Shop
            </a>
            <a
              href="#about"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1"
            >
              About
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setOrdersOpen(true);
              }}
              className="py-1 text-left cursor-pointer"
            >
              My Orders
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setAdminOpen(true);
              }}
              className="py-1 text-left cursor-pointer"
            >
              Admin
            </button>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Section 1: Storefront Hero */}
        <section className="max-w-[1280px] mx-auto px-6 py-10 md:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between py-2">
              <div className="space-y-6">
                <p className="text-xs uppercase tracking-[0.2em] text-[#8C6239] font-medium">
                  Indore Wallpaper &amp; Surface Atelier
                </p>
                <h1
                  className="font-display font-semibold text-[#171614] leading-[1.06] text-balance"
                  style={{ fontSize: 'clamp(2.5rem, 4.2vw, 3.85rem)' }}
                >
                  Wall that Speaks Your Style
                </h1>
                <p className="text-[15px] text-[#656059] leading-relaxed max-w-md">
                  Architectural peel-and-stick wallpapers, 3D fluted panels, and bespoke head cushions crafted for residential and studio interiors across India.
                </p>

                <div className="pt-2">
                  <a
                    href="#catalog"
                    className="inline-flex items-center gap-3 px-6 py-3.5 bg-[#171614] text-white text-sm font-medium hover:bg-[#8C6239] transition-colors"
                  >
                    Shop Wallpapers
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>

              {/* Quiet Craftsmanship Row */}
              <div className="grid grid-cols-2 gap-4 pt-10 mt-10 border-t border-[#E4E0D8] text-xs">
                <div>
                  <p className="font-semibold text-[#171614]">Premium Quality</p>
                  <p className="text-[#656059] mt-0.5">Washable architectural substrates</p>
                </div>
                <div>
                  <p className="font-semibold text-[#171614]">Thoughtful Design</p>
                  <p className="text-[#656059] mt-0.5">Expressive weaves &amp; reliefs</p>
                </div>
                <div>
                  <p className="font-semibold text-[#171614]">Made for Your Space</p>
                  <p className="text-[#656059] mt-0.5">Live pin code courier rates</p>
                </div>
                <div>
                  <p className="font-semibold text-[#171614]">Personal Service</p>
                  <p className="text-[#656059] mt-0.5">Direct Indore studio dispatch</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 min-h-[340px] lg:min-h-[520px] bg-[#F1EFEA] border border-[#E4E0D8] overflow-hidden">
              <SafeImage
                src={HERO_BANNER_IMAGE}
                alt="Epic Walls luxury textured architectural wallpaper living room"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Our Catalog */}
        <section
          id="catalog"
          className="max-w-[1280px] mx-auto px-6 py-12 md:py-16 border-t border-[#E4E0D8]"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#8C6239] font-medium mb-2">
                Our Catalog
              </p>
              <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#171614]">
                Wall Coverings &amp; Panels
              </h2>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#656059] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                placeholder="Search patterns or materials..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#E4E0D8] focus:outline-none focus:border-[#8C6239]"
              />
            </div>
          </div>

          {/* Interactive Category Filter Bar */}
          <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-8">
            {(['All', ...PRODUCT_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-2 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#171614] text-white border-[#171614]'
                    : 'bg-white text-[#656059] border-[#E4E0D8] hover:border-[#171614] hover:text-[#171614]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="py-16 text-center bg-white border border-[#E4E0D8]">
              <p className="font-display text-2xl text-[#171614] mb-2">
                No wall coverings match your filter
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="text-xs text-[#8C6239] underline cursor-pointer"
              >
                Reset catalog filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {filteredProducts.map((product) => (
                <article
                  key={product.id}
                  className="bg-white border border-[#E4E0D8] flex flex-col group transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setActiveProduct(product)}
                    className="aspect-[4/3] w-full bg-[#F1EFEA] overflow-hidden cursor-pointer text-left"
                  >
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </button>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.14em] text-[#656059] mb-1.5">
                        <span className="text-[#8C6239] font-medium">
                          {product.category}
                        </span>
                        <span className="tabular-nums">{product.weightKg} kg / unit</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setActiveProduct(product)}
                        className="text-left cursor-pointer"
                      >
                        <h3 className="text-base font-semibold text-[#171614] group-hover:text-[#8C6239] transition-colors">
                          {product.name}
                        </h3>
                      </button>

                      <p className="text-xs text-[#656059] mt-1">
                        {product.rollCoverage}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#E4E0D8] flex items-center justify-between gap-3">
                      <span className="text-[15px] font-semibold text-[#171614] tabular-nums">
                        {formatInr(product.priceInr)}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveProduct(product)}
                          className="px-3 py-2 text-xs font-medium border border-[#E4E0D8] text-[#171614] hover:border-[#171614] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          disabled={!product.inStock}
                          onClick={() => handleAddToBag(product, 1)}
                          className="px-3.5 py-2 text-xs font-medium bg-[#171614] text-white hover:bg-[#8C6239] disabled:bg-[#E4E0D8] disabled:text-[#656059] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {product.inStock ? 'Add to Bag' : 'Sold Out'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: About Us */}
        <section
          id="about"
          className="bg-[#F1EFEA] border-t border-[#E4E0D8] py-14 md:py-20"
        >
          <div className="max-w-[1280px] mx-auto px-6 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-7 space-y-4">
              <p className="text-xs uppercase tracking-[0.2em] text-[#8C6239] font-medium">
                About Us
              </p>
              <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#171614] text-balance">
                Premium Wallpapers That Elevate Your Space
              </h2>
              <p className="text-[15px] text-[#656059] leading-relaxed max-w-xl">
                Explore expressive patterns and elegant finishes to create a space that feels distinctly yours. From our Indore showroom on Manik Bagh Road, every roll and 3D panel is packed to protect surface texture and dispatched pan-India via Shiprocket with live pin-code rate calculation.
              </p>
            </div>

            <div className="md:col-span-5 bg-white border border-[#E4E0D8] p-6 space-y-3 text-sm">
              <p className="text-xs uppercase tracking-[0.16em] text-[#8C6239] font-medium">
                How Checkout Works
              </p>
              <p className="text-[#171614] font-medium">
                01. Select your wallpapers and roll quantity
              </p>
              <p className="text-[#171614] font-medium">
                02. Enter your 6-digit pin code for live Shiprocket shipping
              </p>
              <p className="text-[#171614] font-medium">
                03. Scan our UPI QR &amp; upload your payment screenshot
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Section 4: Footer & Atelier Contact */}
      <footer id="contact" className="bg-[#171614] text-[#F9F8F6] py-12">
        <div className="max-w-[1280px] mx-auto px-6 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <p className="font-display text-2xl font-semibold">Epic Walls</p>
            <p className="text-sm text-[#B8B2A8] max-w-sm leading-relaxed">
              Wall that Speaks Your Style. Architectural wallpapers, Soho &amp; Iconic collections, 3D panels, and modular head cushions.
            </p>
          </div>

          <div className="md:col-span-4 space-y-2 text-sm text-[#B8B2A8]">
            <p className="text-xs uppercase tracking-[0.16em] text-[#D2B48C] font-medium mb-2">
              Indore Showroom
            </p>
            <p className="leading-relaxed">
              Survey No. 262, Godown No. 3, Ground Floor, 4/263/4, Manik Bagh Rd, Near Choithram Hospital, Lakepark Colony, Indore, Madhya Pradesh, India
            </p>
            <p className="pt-1 tabular-nums text-white">+91 8065072849</p>
            <p className="text-white">Epicwalls786@gmail.com</p>
          </div>

          <div className="md:col-span-3 space-y-2 text-sm text-[#B8B2A8]">
            <p className="text-xs uppercase tracking-[0.16em] text-[#D2B48C] font-medium mb-2">
              Explore More
            </p>
            <div className="flex flex-col gap-1.5 items-start">
              <a href="#top" className="hover:text-white transition-colors">
                Home
              </a>
              <a href="#catalog" className="hover:text-white transition-colors">
                Shop
              </a>
              <button
                type="button"
                onClick={() => setOrdersOpen(true)}
                className="hover:text-white transition-colors cursor-pointer"
              >
                My Orders
              </button>
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Admin Panel
              </button>
            </div>
          </div>
        </div>

        <div className="max-w-[1280px] mx-auto px-6 mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs text-[#9E978E]">
          <span>© 2026 Epic Walls · epicwallsindore.com</span>
          <span>Dispatch Origin: Pin Code {storeSettings.pickupPincode}</span>
        </div>
      </footer>

      {/* Interactive Modals & Drawers */}
      <ProductDetailModal
        product={activeProduct}
        pickupPincode={storeSettings.pickupPincode}
        initialPincode={customerPincode}
        onPincodeChange={setCustomerPincode}
        onClose={() => setActiveProduct(null)}
        onAddToBag={handleAddToBag}
      />

      <CartCheckoutDrawer
        open={bagOpen}
        onClose={() => setBagOpen(false)}
        cart={cart}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCart([])}
        pincode={customerPincode}
        onPincodeChange={setCustomerPincode}
        storeSettings={storeSettings}
        user={user}
      />

      <OrdersModal
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
        user={user}
      />

      <AdminPanelModal
        open={adminOpen}
        onClose={() => setAdminOpen(false)}
        user={user}
        products={displayProducts}
        isUsingFallbackCatalog={isUsingFallbackCatalog}
        storeSettings={storeSettings}
      />
    </div>
  );
}
