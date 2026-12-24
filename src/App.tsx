import { Heart, Menu, Search, ShoppingBag, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CartDrawer } from './components/CartDrawer.tsx';
import { HeritageView } from './components/HeritageView.tsx';
import { JewelryVisual } from './components/JewelryVisual.tsx';
import { ManagerAndAwsModal } from './components/ManagerAndAwsModal.tsx';
import { OrdersAndSnsView } from './components/OrdersAndSnsView.tsx';
import { ProductDetailModal } from './components/ProductDetailModal.tsx';
import { QuizView } from './components/QuizView.tsx';
import type {
  Coupon,
  EnrichedCartItem,
  HeritageChapter,
  Order,
  Product,
  ProductCategory,
  QuizQuestion,
  SnsNotification,
} from './shared/types.ts';
import { formatInr } from './utils/format.ts';

type ActiveSection = 'home' | 'heritage' | 'quiz' | 'wishlist' | 'orders';

const HERO_IMAGE = '/src/assets/images/hero_bridal_temple_gold_1797952037876.jpg';

const CATEGORY_OPTIONS: Array<'All' | ProductCategory> = [
  'All',
  'Haram & Necklaces',
  'Jhumkas',
  'Oddiyanam',
  'Headpieces',
  'Vanki & Bangles',
  'Bridal Sets',
];

const CRAFT_OPTIONS = ['All', 'Temple Nakshi', 'Kemp Stone', '22K Antique Gold', 'Kasu Coin Work'];

export default function App() {
  const [section, setSection] = useState<ActiveSection>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Domain state loaded from Express API (backed by instance/demo_data.json)
  const [products, setProducts] = useState<Product[]>([]);
  const [heritage, setHeritage] = useState<HeritageChapter[]>([]);
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [cartItems, setCartItems] = useState<EnrichedCartItem[]>([]);
  const [cartSubtotal, setCartSubtotal] = useState(0);
  const [cartCount, setCartCount] = useState(0);
  const [orders, setOrders] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<SnsNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Collection filters
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>('All');
  const [craftFilter, setCraftFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('featured');

  // Overlays & modals
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [opsModalOpen, setOpsModalOpen] = useState(false);
  const [opsModalTab, setOpsModalTab] = useState<'manager' | 'aws'>('manager');

  // Shop Manager auth token strictly in memory (never persisted in localStorage)
  const [managerToken, setManagerToken] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ msg: string; kind: 'success' | 'error' } | null>(null);

  const showToast = useCallback((msg: string, kind: 'success' | 'error' = 'success') => {
    setToast({ msg, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(async () => {
    try {
      setLoadError(null);
      const [prodRes, herRes, quizRes, coupRes, wishRes, cartRes, ordRes, notifRes] = await Promise.all([
        fetch('/api/products'),
        fetch('/api/heritage'),
        fetch('/api/quiz'),
        fetch('/api/coupons'),
        fetch('/api/wishlist'),
        fetch('/api/cart'),
        fetch('/api/orders'),
        fetch('/api/notifications'),
      ]);
      const responses = [prodRes, herRes, quizRes, coupRes, wishRes, cartRes, ordRes, notifRes];
      const failed = responses.find((r) => !r.ok);
      if (failed) throw new Error(`Service error (${failed.status})`);

      const [prodData, herData, quizData, coupData, wishData, cartData, ordData, notifData] = await Promise.all([
        prodRes.json(),
        herRes.json(),
        quizRes.json(),
        coupRes.json(),
        wishRes.json(),
        cartRes.json(),
        ordRes.json(),
        notifRes.json(),
      ]);

      setProducts(prodData.products ?? []);
      setHeritage(herData.chapters ?? []);
      setQuizQuestions(quizData.questions ?? []);
      setCoupons(coupData.coupons ?? []);
      setWishlistIds(wishData.ids ?? []);
      setCartItems(cartData.items ?? []);
      setCartSubtotal(cartData.subtotalInr ?? 0);
      setCartCount(cartData.totalCount ?? 0);
      setOrders(ordData.orders ?? []);
      setNotifications(notifData.notifications ?? []);
    } catch {
      setLoadError('Could not connect to the OrnaTech server. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...products];
    if (section === 'wishlist') {
      list = list.filter((p) => wishlistIds.includes(p.productId));
    } else {
      if (categoryFilter !== 'All') list = list.filter((p) => p.category === categoryFilter);
      if (craftFilter !== 'All') list = list.filter((p) => p.craftStyle === craftFilter);
    }
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.craftStyle.toLowerCase().includes(q) ||
          p.origin.toLowerCase().includes(q)
      );
    }
    switch (sortBy) {
      case 'price_asc':
        list.sort((a, b) => a.priceInr - b.priceInr);
        break;
      case 'price_desc':
        list.sort((a, b) => b.priceInr - a.priceInr);
        break;
      case 'weight_desc':
        list.sort((a, b) => b.weightGrams - a.weightGrams);
        break;
      default:
        list.sort((a, b) => Number(b.featured) - Number(a.featured));
        break;
    }
    return list;
  }, [products, section, wishlistIds, categoryFilter, craftFilter, searchQuery, sortBy]);

  const handleToggleWishlist = async (productId: string) => {
    try {
      const res = await fetch('/api/wishlist/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update wishlist.', 'error');
        return;
      }
      setWishlistIds(data.ids ?? []);
      showToast(data.saved ? 'Saved to your wishlist.' : 'Removed from wishlist.');
    } catch {
      showToast('Network error updating wishlist.', 'error');
    }
  };

  const handleAddToCart = async (productId: string, quantity = 1) => {
    try {
      const res = await fetch('/api/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, quantity }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not add item to bag.', 'error');
        return;
      }
      setCartItems(data.items ?? []);
      setCartSubtotal(data.subtotalInr ?? 0);
      setCartCount(data.totalCount ?? 0);
      showToast('Added to your bridal bag.');
    } catch {
      showToast('Network error adding to bag.', 'error');
    }
  };

  const handleUpdateCartQty = async (productId: string, quantity: number) => {
    try {
      const res = await fetch(`/api/cart/${encodeURIComponent(productId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update quantity.', 'error');
        return;
      }
      setCartItems(data.items ?? []);
      setCartSubtotal(data.subtotalInr ?? 0);
      setCartCount(data.totalCount ?? 0);
    } catch {
      showToast('Network error updating bag quantity.', 'error');
    }
  };

  const handleRemoveCartItem = async (productId: string) => {
    try {
      const res = await fetch(`/api/cart/${encodeURIComponent(productId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not remove item from bag.', 'error');
        return;
      }
      setCartItems(data.items ?? []);
      setCartSubtotal(data.subtotalInr ?? 0);
      setCartCount(data.totalCount ?? 0);
    } catch {
      showToast('Network error removing item from bag.', 'error');
    }
  };

  const handleOrderCreated = (order: Order, notification: SnsNotification) => {
    setOrders((prev) => [order, ...prev]);
    setNotifications((prev) => [notification, ...prev]);
    setCartItems([]);
    setCartSubtotal(0);
    setCartCount(0);
    loadAll();
  };

  const goTo = (next: ActiveSection) => {
    setSection(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToCollection = (cat?: 'All' | ProductCategory) => {
    if (cat) setCategoryFilter(cat);
    setSection('home');
    setMobileMenuOpen(false);
    setTimeout(() => {
      document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const openOps = (tab: 'manager' | 'aws') => {
    setOpsModalTab(tab);
    setOpsModalOpen(true);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF8F4] text-[#1F1814]">
      {/* Strict 3-Zone Single-Line Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#E4DDD2] bg-[#FAF8F4]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-6">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => goTo('home')}
            className="font-serif text-2xl font-bold tracking-tight text-[#1F1814] whitespace-nowrap shrink-0"
          >
            OrnaTech
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden items-center gap-7 text-sm font-medium text-[#5C5148] md:flex" aria-label="Primary navigation">
            <button
              type="button"
              onClick={() => scrollToCollection()}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1F1814] ${
                section === 'home' ? 'text-[#1F1814] underline decoration-[#7A1C24] decoration-1 underline-offset-8' : ''
              }`}
            >
              Collection
            </button>
            <button
              type="button"
              onClick={() => goTo('heritage')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1F1814] ${
                section === 'heritage' ? 'text-[#1F1814] underline decoration-[#7A1C24] decoration-1 underline-offset-8' : ''
              }`}
            >
              Heritage
            </button>
            <button
              type="button"
              onClick={() => goTo('quiz')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1F1814] ${
                section === 'quiz' ? 'text-[#1F1814] underline decoration-[#7A1C24] decoration-1 underline-offset-8' : ''
              }`}
            >
              Quiz
            </button>
            <button
              type="button"
              onClick={() => goTo('wishlist')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1F1814] ${
                section === 'wishlist' ? 'text-[#1F1814] underline decoration-[#7A1C24] decoration-1 underline-offset-8' : ''
              }`}
            >
              Wishlist ({wishlistIds.length})
            </button>
            <button
              type="button"
              onClick={() => goTo('orders')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1F1814] ${
                section === 'orders' ? 'text-[#1F1814] underline decoration-[#7A1C24] decoration-1 underline-offset-8' : ''
              }`}
            >
              Orders
            </button>
          </nav>

          {/* Zone 3: 1 primary action button (+ mobile menu icon on small screens) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="inline-flex h-10 items-center gap-2 bg-[#7A1C24] px-4 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] whitespace-nowrap shrink-0 tabular-nums"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Bag ({cartCount})</span>
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center text-[#1F1814] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <nav className="border-t border-[#E4DDD2] bg-[#FAF8F4] px-6 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm font-medium text-[#1F1814]">
              <button type="button" onClick={() => scrollToCollection()} className="py-1 text-left">Collection</button>
              <button type="button" onClick={() => goTo('heritage')} className="py-1 text-left">Heritage</button>
              <button type="button" onClick={() => goTo('quiz')} className="py-1 text-left">Heritage Quiz</button>
              <button type="button" onClick={() => goTo('wishlist')} className="py-1 text-left">Wishlist ({wishlistIds.length})</button>
              <button type="button" onClick={() => goTo('orders')} className="py-1 text-left">Orders &amp; SNS Alerts</button>
              <button type="button" onClick={() => openOps('manager')} className="py-1 text-left text-[#7A1C24]">Shop Manager</button>
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {loading ? (
          <div className="mx-auto max-w-[1200px] px-6 py-28 text-center">
            <p className="font-serif text-2xl text-[#5C5148]">Loading heirloom collection…</p>
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-[1200px] px-6 py-28 text-center">
            <p className="font-serif text-2xl text-[#7A1C24]">{loadError}</p>
            <button
              type="button"
              onClick={loadAll}
              className="mt-4 bg-[#7A1C24] px-6 py-2.5 text-sm font-medium text-[#FAF8F4]"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {section === 'home' && (
              <>
                {/* Section 1: Editorial Split Hero */}
                <section className="mx-auto max-w-[1200px] px-6 pb-10 pt-10 md:pb-14 md:pt-14">
                  <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
                    <div className="flex flex-col justify-center lg:col-span-5">
                      <p className="text-xs font-medium tracking-wider text-[#9A742B]">
                        22K BIS Hallmarked <span aria-hidden="true">·</span> South Indian Bridal House
                      </p>
                      <h1 className="mt-4 font-serif text-[clamp(2.5rem,4.4vw,3.9rem)] font-semibold leading-[1.06] text-[#1F1814]">
                        Heirloom Temple Gold, Curated for Your Muhurtham
                      </h1>
                      <p className="mt-5 max-w-md text-base leading-relaxed text-[#5C5148]">
                        Browse handcrafted Lakshmi harams, Kemp mango malas, and antique bridal sets. Learn the craft behind each motif, save favourites, and earn up to 20% off with our heritage quiz.
                      </p>
                      <div className="mt-8 flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => scrollToCollection()}
                          className="h-12 bg-[#7A1C24] px-7 text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] whitespace-nowrap"
                        >
                          Explore Collection
                        </button>
                        <button
                          type="button"
                          onClick={() => goTo('quiz')}
                          className="h-12 border border-[#1F1814] px-7 text-sm font-medium text-[#1F1814] transition-colors hover:bg-[#1F1814] hover:text-[#FAF8F4] whitespace-nowrap"
                        >
                          Take Heritage Quiz
                        </button>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <div className="relative h-full min-h-[300px] overflow-hidden bg-[#2C1816] aspect-[16/10] lg:aspect-auto">
                        <img
                          src={HERO_IMAGE}
                          alt="South Indian bridal 22K antique temple gold Lakshmi haram, mango mala, and peacock jhumkas arranged on maroon Kanchipuram silk"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1F1814]/80 via-[#1F1814]/35 to-transparent p-6">
                          <p className="text-xs font-medium tracking-wider text-[#F1ECE3]/85">Featured Suite</p>
                          <p className="mt-0.5 font-serif text-xl font-medium text-white">
                            Kanchipuram Muhurtham Trio · Nagercoil Nakshi
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Full-width 4-column craft promises row */}
                  <div className="mt-10 grid grid-cols-2 gap-6 border-y border-[#E4DDD2] py-6 md:grid-cols-4">
                    <div>
                      <p className="font-serif text-xl font-semibold text-[#1F1814]">22K Hallmarked</p>
                      <p className="mt-0.5 text-xs text-[#5C5148]">BIS 916 certified gold purity</p>
                    </div>
                    <div>
                      <p className="font-serif text-xl font-semibold text-[#1F1814]">Hand-Carved Nakshi</p>
                      <p className="mt-0.5 text-xs text-[#5C5148]">Nagercoil &amp; Thanjavur craft</p>
                    </div>
                    <div>
                      <p className="font-serif text-xl font-semibold text-[#1F1814]">Quiz Rewards</p>
                      <p className="mt-0.5 text-xs text-[#5C5148]">Up to 20% off checkout coupons</p>
                    </div>
                    <div>
                      <p className="font-serif text-xl font-semibold text-[#1F1814]">Insured Delivery</p>
                      <p className="mt-0.5 text-xs text-[#5C5148]">Free above ₹50,000 with SNS alerts</p>
                    </div>
                  </div>
                </section>

                {/* Section 2: Featured Bridal Collection */}
                <section id="collection" className="mx-auto max-w-[1200px] px-6 py-12 md:py-16">
                  <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                    <div>
                      <p className="text-xs font-medium tracking-wider text-[#9A742B]">The Vault</p>
                      <h2 className="mt-1.5 font-serif text-4xl font-semibold text-[#1F1814]">
                        Bridal Jewellery Collection
                      </h2>
                    </div>
                    <p className="text-sm text-[#5C5148] tabular-nums">
                      Showing {filteredProducts.length} heirloom {filteredProducts.length === 1 ? 'piece' : 'pieces'}
                    </p>
                  </div>

                  {/* Filter Toolbar */}
                  <div className="mt-7 flex flex-col gap-4 border-y border-[#E4DDD2] py-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {CATEGORY_OPTIONS.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                            categoryFilter === cat
                              ? 'bg-[#1F1814] text-[#FAF8F4]'
                              : 'bg-[#F1ECE3] text-[#5C5148] hover:text-[#1F1814]'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="relative flex-1 sm:max-w-sm">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C8073]" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search haram, jhumka, Nagercoil…"
                          className="h-10 w-full border border-[#D4CBB9] bg-white pl-9 pr-3 text-sm placeholder:text-[#8C8073]"
                        />
                      </div>

                      <div className="flex items-center gap-3">
                        <select
                          aria-label="Filter by craft style"
                          value={craftFilter}
                          onChange={(e) => setCraftFilter(e.target.value)}
                          className="h-10 border border-[#D4CBB9] bg-white px-3 text-xs font-medium text-[#1F1814]"
                        >
                          {CRAFT_OPTIONS.map((c) => (
                            <option key={c} value={c}>{c === 'All' ? 'All Crafts' : c}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Sort jewelry"
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value)}
                          className="h-10 border border-[#D4CBB9] bg-white px-3 text-xs font-medium text-[#1F1814]"
                        >
                          <option value="featured">Featured First</option>
                          <option value="price_asc">Price: Low to High</option>
                          <option value="price_desc">Price: High to Low</option>
                          <option value="weight_desc">Weight: Heaviest First</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Product Grid (3-col desktop, uniform 4:3 frames) */}
                  {filteredProducts.length === 0 ? (
                    <div className="py-20 text-center">
                      <p className="font-serif text-2xl text-[#5C5148]">No jewelry pieces match your current filters.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setCategoryFilter('All');
                          setCraftFilter('All');
                          setSearchQuery('');
                        }}
                        className="mt-4 text-sm font-medium text-[#7A1C24] underline underline-offset-4"
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    <div className="mt-8 grid grid-cols-1 gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredProducts.map((product) => {
                        const saved = wishlistIds.includes(product.productId);
                        return (
                          <article key={product.productId} className="group flex flex-col">
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(product)}
                              className="block w-full text-left"
                            >
                              <JewelryVisual product={product} aspectClass="aspect-[4/3]" />
                            </button>

                            <div className="mt-4 flex flex-1 flex-col justify-between">
                              <div>
                                <div className="flex items-center justify-between gap-2 text-xs text-[#5C5148]">
                                  <span className="truncate">{product.category} · {product.craftStyle}</span>
                                  <span className="shrink-0 font-mono tabular-nums">{product.weightGrams.toFixed(1)} g</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedProduct(product)}
                                  className="mt-1.5 block text-left"
                                >
                                  <h3 className="font-serif text-2xl font-semibold leading-snug text-[#1F1814] transition-colors group-hover:text-[#7A1C24]">
                                    {product.name}
                                  </h3>
                                </button>
                                <p className="mt-1 line-clamp-2 text-sm text-[#5C5148]">{product.subtitle}</p>
                              </div>

                              <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#E4DDD2] pt-3.5">
                                <span className="font-mono text-base font-medium text-[#1F1814] tabular-nums">
                                  {formatInr(product.priceInr)}
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                                    onClick={() => handleToggleWishlist(product.productId)}
                                    className={`flex h-9 w-9 items-center justify-center border transition-colors ${
                                      saved
                                        ? 'border-[#7A1C24] bg-[#7A1C24] text-[#FAF8F4]'
                                        : 'border-[#D4CBB9] text-[#5C5148] hover:border-[#7A1C24] hover:text-[#7A1C24]'
                                    }`}
                                  >
                                    <Heart className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={product.stock <= 0}
                                    onClick={() => handleAddToCart(product.productId, 1)}
                                    className="h-9 bg-[#1F1814] px-4 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#7A1C24] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                                  >
                                    {product.stock <= 0 ? 'Sold Out' : 'Add to Bag'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Section 3: Heritage Story Teaser & Quiz Callout */}
                <section className="border-t border-[#E4DDD2] bg-[#F1ECE3]">
                  <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 px-6 py-16 lg:grid-cols-12 lg:items-center">
                    <div className="lg:col-span-7">
                      <p className="text-xs font-medium tracking-wider text-[#9A742B]">Learn Before You Collect</p>
                      <h2 className="mt-2 font-serif text-4xl font-semibold text-[#1F1814]">
                        Every Motif Carries a Regional Blessing
                      </h2>
                      <p className="mt-3 max-w-xl text-base leading-relaxed text-[#5C5148]">
                        Explore the stories behind Nagercoil Temple Nakshi, Kemp ruby cabochons, Kasu coins, and the ceremonial Oddiyanam — then test your eye in our five-question quiz to unlock an instant checkout coupon.
                      </p>
                      <div className="mt-6 flex flex-wrap gap-4">
                        <button
                          type="button"
                          onClick={() => goTo('heritage')}
                          className="h-11 bg-[#1F1814] px-6 text-sm font-medium text-[#FAF8F4] hover:bg-[#3A2E27]"
                        >
                          Read Craft Guide
                        </button>
                        <button
                          type="button"
                          onClick={() => goTo('quiz')}
                          className="h-11 border border-[#7A1C24] px-6 text-sm font-medium text-[#7A1C24] hover:bg-[#7A1C24] hover:text-[#FAF8F4]"
                        >
                          Unlock Quiz Coupon
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-[#D8CCB6] border-y border-[#D8CCB6] lg:col-span-5">
                      {heritage.slice(0, 3).map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => goTo('heritage')}
                          className="flex w-full items-baseline justify-between gap-4 py-4 text-left transition-colors hover:text-[#7A1C24]"
                        >
                          <span className="font-serif text-xl font-medium">
                            {ch.indexLabel}. {ch.title}
                          </span>
                          <span className="shrink-0 text-xs text-[#5C5148]">{ch.region}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              </>
            )}

            {section === 'heritage' && (
              <HeritageView
                chapters={heritage}
                onBrowseCategory={(cat) => scrollToCollection(cat)}
                onStartQuiz={() => goTo('quiz')}
              />
            )}

            {section === 'quiz' && (
              <QuizView
                questions={quizQuestions}
                coupons={coupons}
                onCouponEarned={(coupon) => setCoupons((prev) => [coupon, ...prev])}
                onRefreshNotifications={loadAll}
                onOpenBag={() => setBagOpen(true)}
                onShowToast={showToast}
              />
            )}

            {section === 'wishlist' && (
              <section className="mx-auto max-w-[1200px] px-6 py-14 md:py-20">
                <div className="border-b border-[#E4DDD2] pb-8">
                  <p className="text-xs font-medium tracking-wider text-[#9A742B]">Saved Favourites</p>
                  <h2 className="mt-2 font-serif text-4xl font-semibold text-[#1F1814] md:text-5xl">
                    Your Bridal Wishlist
                  </h2>
                  <p className="mt-2 text-sm text-[#5C5148]">
                    Keep favourite temple pieces side by side before adding them to your insured shopping bag.
                  </p>
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="py-20 text-center">
                    <p className="font-serif text-2xl text-[#5C5148]">No pieces saved yet.</p>
                    <button
                      type="button"
                      onClick={() => scrollToCollection('All')}
                      className="mt-4 bg-[#7A1C24] px-6 py-2.5 text-sm font-medium text-[#FAF8F4]"
                    >
                      Explore Bridal Collection
                    </button>
                  </div>
                ) : (
                  <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredProducts.map((product) => (
                      <article key={product.productId} className="group flex flex-col">
                        <button type="button" onClick={() => setSelectedProduct(product)} className="block w-full text-left">
                          <JewelryVisual product={product} aspectClass="aspect-[4/3]" />
                        </button>
                        <div className="mt-4 flex flex-1 flex-col justify-between">
                          <div>
                            <p className="text-xs text-[#5C5148]">
                              {product.category} · {product.weightGrams.toFixed(1)} g
                            </p>
                            <h3 className="mt-1 font-serif text-2xl font-semibold text-[#1F1814]">{product.name}</h3>
                          </div>
                          <div className="mt-4 flex items-center justify-between border-t border-[#E4DDD2] pt-3">
                            <span className="font-mono text-base font-medium tabular-nums">{formatInr(product.priceInr)}</span>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleWishlist(product.productId)}
                                className="h-9 border border-[#D4CBB9] px-3 text-xs text-[#5C5148] hover:border-[#7A1C24] hover:text-[#7A1C24]"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                disabled={product.stock <= 0}
                                onClick={() => handleAddToCart(product.productId, 1)}
                                className="h-9 bg-[#7A1C24] px-4 text-xs font-medium text-[#FAF8F4] hover:bg-[#60141B] disabled:opacity-45"
                              >
                                Move to Bag
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            {section === 'orders' && (
              <OrdersAndSnsView
                orders={orders}
                notifications={notifications}
                onOpenManager={() => openOps('manager')}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E4DDD2] bg-[#FAF8F4]">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-6 px-6 py-10 md:flex-row md:items-center">
          <div>
            <p className="font-serif text-2xl font-semibold text-[#1F1814]">OrnaTech</p>
            <p className="mt-1 text-xs text-[#5C5148]">
              South Indian Bridal Temple Jewellery · BIS 916 Hallmarked Collection
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#5C5148]">
            <button type="button" onClick={() => scrollToCollection('All')} className="hover:text-[#1F1814]">Collection</button>
            <button type="button" onClick={() => goTo('heritage')} className="hover:text-[#1F1814]">Heritage</button>
            <button type="button" onClick={() => goTo('quiz')} className="hover:text-[#1F1814]">Quiz</button>
            <button type="button" onClick={() => goTo('orders')} className="hover:text-[#1F1814]">Orders</button>
            <button type="button" onClick={() => openOps('manager')} className="text-[#7A1C24] hover:text-[#60141B]">Shop Manager</button>
            <button type="button" onClick={() => openOps('aws')} className="hover:text-[#1F1814]">AWS Architecture</button>
          </div>
        </div>
      </footer>

      {/* Product Detail Modal */}
      <ProductDetailModal
        product={selectedProduct}
        wishlisted={selectedProduct ? wishlistIds.includes(selectedProduct.productId) : false}
        onClose={() => setSelectedProduct(null)}
        onToggleWishlist={handleToggleWishlist}
        onAddToCart={handleAddToCart}
      />

      {/* Slide-over Bag & Checkout Drawer */}
      <CartDrawer
        open={bagOpen}
        items={cartItems}
        subtotalInr={cartSubtotal}
        coupons={coupons}
        onClose={() => setBagOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onOrderCreated={handleOrderCreated}
        onOpenQuiz={() => goTo('quiz')}
        onShowToast={showToast}
      />

      {/* Shop Manager & AWS Architecture Modal */}
      <ManagerAndAwsModal
        open={opsModalOpen}
        initialTab={opsModalTab}
        products={products}
        orders={orders}
        managerToken={managerToken}
        onSetManagerToken={(tok) => setManagerToken(tok)}
        onClose={() => setOpsModalOpen(false)}
        onDataChanged={loadAll}
        onShowToast={showToast}
      />

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-[60] max-w-sm px-5 py-3 text-sm font-medium shadow-lg transition-opacity ${
            toast.kind === 'error' ? 'bg-[#7A1C24] text-[#FAF8F4]' : 'bg-[#1F1814] text-[#FAF8F4]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
