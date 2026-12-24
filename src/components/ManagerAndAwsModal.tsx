import { Check, Cloud, Copy, KeyRound, LogOut, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type {
  AwsBlueprintResponse,
  CraftStyle,
  Order,
  OrderStatus,
  Product,
  ProductCategory,
} from '../shared/types.ts';
import { copyToClipboard, formatInr } from '../utils/format.ts';

interface ManagerAndAwsModalProps {
  open: boolean;
  initialTab: 'manager' | 'aws';
  products: Product[];
  orders: Order[];
  managerToken: string | null;
  onSetManagerToken: (token: string | null, username?: string | null) => void;
  onClose: () => void;
  onDataChanged: () => Promise<void>;
  onShowToast: (msg: string, kind?: 'success' | 'error') => void;
}

const CATEGORIES: ProductCategory[] = [
  'Haram & Necklaces',
  'Jhumkas',
  'Oddiyanam',
  'Headpieces',
  'Vanki & Bangles',
  'Bridal Sets',
];

const CRAFTS: CraftStyle[] = [
  'Temple Nakshi',
  'Kemp Stone',
  '22K Antique Gold',
  'Kasu Coin Work',
];

const STATUSES: OrderStatus[] = ['Confirmed', 'Quality Check', 'Insured Dispatch', 'Delivered'];

export function ManagerAndAwsModal({
  open,
  initialTab,
  products,
  orders,
  managerToken,
  onSetManagerToken,
  onClose,
  onDataChanged,
  onShowToast,
}: ManagerAndAwsModalProps) {
  const [tab, setTab] = useState<'manager' | 'aws'>(initialTab);
  const [blueprint, setBlueprint] = useState<AwsBlueprintResponse | null>(null);
  const [copiedPolicy, setCopiedPolicy] = useState(false);

  // Manager auth status
  const [authStatus, setAuthStatus] = useState<{
    configured: boolean;
    envConfigured: boolean;
    claimed: boolean;
    authenticated: boolean;
    username: string | null;
  } | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [managerNameInput, setManagerNameInput] = useState('Shop Manager');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // New product form
  const [newName, setNewName] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newCategory, setNewCategory] = useState<ProductCategory>('Haram & Necklaces');
  const [newCraft, setNewCraft] = useState<CraftStyle>('Temple Nakshi');
  const [newWeight, setNewWeight] = useState('32.5');
  const [newPrice, setNewPrice] = useState('245000');
  const [newStock, setNewStock] = useState('3');
  const [newOrigin, setNewOrigin] = useState('Nagercoil, Tamil Nadu');
  const [savingProduct, setSavingProduct] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    fetch('/api/aws-blueprint')
      .then((r) => r.json())
      .then((d) => setBlueprint(d as AwsBlueprintResponse))
      .catch(() => undefined);

    fetch('/api/manager/status', {
      headers: managerToken ? { Authorization: `Bearer ${managerToken}` } : {},
    })
      .then((r) => r.json())
      .then((d) => setAuthStatus(d))
      .catch(() => undefined);
  }, [open, managerToken]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isAuthenticated = Boolean(managerToken && authStatus?.authenticated);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = authStatus && !authStatus.configured ? '/api/manager/setup' : '/api/manager/login';
      const payload =
        endpoint === '/api/manager/setup'
          ? { username: managerNameInput, password: passcodeInput }
          : { password: passcodeInput };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      onSetManagerToken(data.token as string, data.username as string);
      setPasscodeInput('');
      setAuthStatus({
        configured: true,
        envConfigured: Boolean(authStatus?.envConfigured),
        claimed: true,
        authenticated: true,
        username: data.username as string,
      });
      onShowToast(
        endpoint === '/api/manager/setup'
          ? 'Manager passcode claimed and signed in.'
          : 'Signed in as Shop Manager.'
      );
    } catch {
      setAuthError('Unable to reach server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (managerToken) {
      await fetch('/api/manager/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerToken}` },
      }).catch(() => undefined);
    }
    onSetManagerToken(null, null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!managerToken || savingProduct) return;
    setSavingProduct(true);
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({
          name: newName,
          subtitle: newSubtitle,
          category: newCategory,
          craftStyle: newCraft,
          weightGrams: Number(newWeight),
          priceInr: Number(newPrice),
          stock: Number(newStock),
          origin: newOrigin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          onSetManagerToken(null, null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
        }
        onShowToast(data.error || 'Could not add jewelry piece.', 'error');
        return;
      }
      setNewName('');
      setNewSubtitle('');
      await onDataChanged();
      onShowToast(`Added ${data.product.name} to catalog.`);
    } catch {
      onShowToast('Network error while adding jewelry piece.', 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleStockAdjust = async (product: Product, nextStock: number) => {
    if (!managerToken || nextStock < 0) return;
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(product.productId)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ stock: nextStock }),
      });
      if (!res.ok) {
        if (res.status === 401) {
          onSetManagerToken(null, null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
        }
        const err = await res.json().catch(() => ({}));
        onShowToast(err.error || 'Update failed.', 'error');
        return;
      }
      await onDataChanged();
      onShowToast(`Updated stock for ${product.name}.`);
    } catch {
      onShowToast('Network error while updating stock.', 'error');
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!managerToken) return;
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(product.productId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${managerToken}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          onSetManagerToken(null, null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
        }
        const err = await res.json().catch(() => ({}));
        onShowToast(err.error || 'Could not remove piece.', 'error');
        return;
      }
      await onDataChanged();
      onShowToast(`Removed ${product.name}.`);
    } catch {
      onShowToast('Network error while removing piece.', 'error');
    }
  };

  const handleOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (!managerToken) return;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        if (res.status === 401) {
          onSetManagerToken(null, null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
        }
        const err = await res.json().catch(() => ({}));
        onShowToast(err.error || 'Could not update status.', 'error');
        return;
      }
      await onDataChanged();
      onShowToast(`Order ${orderId} updated to ${status} (SNS event logged).`);
    } catch {
      onShowToast('Network error while updating order status.', 'error');
    }
  };

  const handleCopyPolicy = async () => {
    if (!blueprint) return;
    const ok = await copyToClipboard(JSON.stringify(blueprint.iamPolicy, null, 2));
    if (ok) {
      setCopiedPolicy(true);
      onShowToast('IAM policy JSON copied.');
      setTimeout(() => setCopiedPolicy(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1814]/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shop Manager and AWS Blueprint"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col bg-[#FAF8F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4DDD2] px-6 py-4">
          <div className="flex items-center gap-4">
            <h2 className="font-serif text-2xl font-semibold text-[#1F1814]">OrnaTech Operations</h2>
            <div className="inline-flex border border-[#D4CBB9] bg-[#F1ECE3] p-1">
              <button
                type="button"
                onClick={() => setTab('manager')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === 'manager' ? 'bg-white text-[#1F1814] shadow-sm' : 'text-[#5C5148] hover:text-[#1F1814]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Shop Manager</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('aws')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === 'aws' ? 'bg-white text-[#1F1814] shadow-sm' : 'text-[#5C5148] hover:text-[#1F1814]'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>AWS Blueprint</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {isAuthenticated && tab === 'manager' && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C5148] hover:text-[#7A1C24]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close operations panel"
              className="flex h-9 w-9 items-center justify-center text-[#5C5148] hover:bg-[#F1ECE3] hover:text-[#1F1814]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'manager' && (
            <>
              {!isAuthenticated ? (
                <form onSubmit={handleAuthSubmit} className="mx-auto max-w-md space-y-4 py-8">
                  <h3 className="font-serif text-3xl font-semibold text-[#1F1814]">
                    {authStatus && !authStatus.configured
                      ? 'Set Up Shop Manager Passcode'
                      : 'Manager Sign In'}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#5C5148]">
                    {authStatus && !authStatus.configured
                      ? 'First-run setup: choose a passcode to protect catalog edits and order status updates. It is stored hashed on the server.'
                      : 'Enter your manager passcode to add or update jewelry inventory and dispatch customer orders.'}
                  </p>

                  {authError && (
                    <div className="border border-[#7A1C24]/30 bg-[#7A1C24]/10 p-3 text-xs font-medium text-[#7A1C24]">
                      {authError}
                    </div>
                  )}

                  {authStatus && !authStatus.configured && (
                    <div>
                      <label htmlFor="mgr-user" className="block text-xs font-medium text-[#1F1814]">
                        Display Name
                      </label>
                      <input
                        id="mgr-user"
                        value={managerNameInput}
                        onChange={(e) => setManagerNameInput(e.target.value)}
                        className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="mgr-pass" className="block text-xs font-medium text-[#1F1814]">
                      Manager Passcode
                    </label>
                    <input
                      id="mgr-pass"
                      type="password"
                      required
                      minLength={6}
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="mt-1 h-10 w-full border border-[#D4CBB9] bg-white px-3 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="h-11 w-full bg-[#7A1C24] text-sm font-medium text-[#FAF8F4] hover:bg-[#60141B] disabled:opacity-50"
                  >
                    {authBusy
                      ? 'Verifying…'
                      : authStatus && !authStatus.configured
                        ? 'Claim & Enter Portal'
                        : 'Sign In'}
                  </button>
                </form>
              ) : (
                <div className="space-y-8">
                  {/* Add Product Form */}
                  <form onSubmit={handleAddProduct} className="bg-[#F1ECE3] p-5">
                    <h3 className="flex items-center gap-2 font-serif text-2xl font-semibold text-[#1F1814]">
                      <Plus className="h-4 w-4 text-[#7A1C24]" />
                      <span>Add Jewelry Piece</span>
                    </h3>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <input
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Piece name"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 text-sm lg:col-span-2"
                      />
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value as ProductCategory)}
                        className="h-10 border border-[#D4CBB9] bg-white px-3 text-sm"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <select
                        value={newCraft}
                        onChange={(e) => setNewCraft(e.target.value as CraftStyle)}
                        className="h-10 border border-[#D4CBB9] bg-white px-3 text-sm"
                      >
                        {CRAFTS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <input
                        value={newSubtitle}
                        onChange={(e) => setNewSubtitle(e.target.value)}
                        placeholder="Short subtitle"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 text-sm lg:col-span-2"
                      />
                      <input
                        type="number"
                        step="0.1"
                        min="1"
                        required
                        value={newWeight}
                        onChange={(e) => setNewWeight(e.target.value)}
                        placeholder="Weight (g)"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 font-mono text-sm"
                      />
                      <input
                        type="number"
                        min="1000"
                        required
                        value={newPrice}
                        onChange={(e) => setNewPrice(e.target.value)}
                        placeholder="Price (INR)"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 font-mono text-sm"
                      />
                      <input
                        value={newOrigin}
                        onChange={(e) => setNewOrigin(e.target.value)}
                        placeholder="Workshop origin"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 text-sm lg:col-span-2"
                      />
                      <input
                        type="number"
                        min="0"
                        required
                        value={newStock}
                        onChange={(e) => setNewStock(e.target.value)}
                        placeholder="Vault stock"
                        className="h-10 border border-[#D4CBB9] bg-white px-3 font-mono text-sm"
                      />
                      <button
                        type="submit"
                        disabled={savingProduct}
                        className="h-10 bg-[#7A1C24] px-4 text-xs font-medium text-[#FAF8F4] hover:bg-[#60141B] disabled:opacity-50"
                      >
                        {savingProduct ? 'Saving…' : 'Save Piece'}
                      </button>
                    </div>
                  </form>

                  {/* Inventory Table */}
                  <div>
                    <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">
                      Catalog Vault ({products.length})
                    </h3>
                    <div className="mt-3 overflow-x-auto border border-[#E4DDD2] bg-white">
                      <table className="w-full min-w-[680px] text-left text-sm">
                        <thead className="border-b border-[#E4DDD2] bg-[#FAF8F4] text-xs font-medium text-[#5C5148]">
                          <tr>
                            <th className="px-4 py-3">Piece</th>
                            <th className="px-4 py-3">Category</th>
                            <th className="px-4 py-3 text-right">Weight</th>
                            <th className="px-4 py-3 text-right">Price</th>
                            <th className="px-4 py-3 text-center">Stock</th>
                            <th className="px-4 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4DDD2]">
                          {products.map((p) => (
                            <tr key={p.productId}>
                              <td className="px-4 py-3">
                                <p className="font-medium text-[#1F1814]">{p.name}</p>
                                <p className="font-mono text-[11px] text-[#5C5148]">{p.productId}</p>
                              </td>
                              <td className="px-4 py-3 text-xs text-[#5C5148]">{p.category}</td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{p.weightGrams.toFixed(1)} g</td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatInr(p.priceInr)}</td>
                              <td className="px-4 py-3 text-center">
                                <div className="inline-flex items-center border border-[#D4CBB9]">
                                  <button
                                    type="button"
                                    onClick={() => handleStockAdjust(p, p.stock - 1)}
                                    disabled={p.stock <= 0}
                                    className="px-2 py-0.5 text-xs hover:bg-[#F1ECE3] disabled:opacity-40"
                                  >
                                    −
                                  </button>
                                  <span className="w-7 text-center font-mono text-xs tabular-nums">{p.stock}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleStockAdjust(p, p.stock + 1)}
                                    className="px-2 py-0.5 text-xs hover:bg-[#F1ECE3]"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  aria-label={`Delete ${p.name}`}
                                  onClick={() => handleDeleteProduct(p)}
                                  className="p-1 text-[#5C5148] hover:text-[#7A1C24]"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Order Status Management */}
                  <div>
                    <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">
                      Customer Orders ({orders.length})
                    </h3>
                    <div className="mt-3 space-y-2">
                      {orders.map((o) => (
                        <div
                          key={o.orderId}
                          className="flex flex-col justify-between gap-3 border border-[#E4DDD2] bg-white px-4 py-3 sm:flex-row sm:items-center"
                        >
                          <div>
                            <p className="font-mono text-xs font-medium text-[#1F1814]">
                              {o.orderId} <span aria-hidden="true">·</span> {o.customerName}
                            </p>
                            <p className="text-xs text-[#5C5148]">
                              {o.city} · <span className="font-mono tabular-nums">{formatInr(o.totalInr)}</span>
                            </p>
                          </div>
                          <select
                            aria-label={`Update status for ${o.orderId}`}
                            value={o.status}
                            onChange={(e) => handleOrderStatus(o.orderId, e.target.value as OrderStatus)}
                            className="h-9 border border-[#D4CBB9] bg-[#FAF8F4] px-3 text-xs font-medium text-[#1F1814]"
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'aws' && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="bg-[#F1ECE3] p-4">
                  <p className="text-xs text-[#9A742B]">Runtime Mode</p>
                  <p className="mt-1 text-sm font-medium text-[#1F1814]">{blueprint?.mode ?? 'Local Demo Mode'}</p>
                </div>
                <div className="bg-[#F1ECE3] p-4">
                  <p className="text-xs text-[#9A742B]">AWS Region</p>
                  <p className="mt-1 font-mono text-sm font-medium text-[#1F1814]">{blueprint?.region ?? 'ap-south-1'}</p>
                </div>
                <div className="bg-[#F1ECE3] p-4">
                  <p className="text-xs text-[#9A742B]">Credential Strategy</p>
                  <p className="mt-1 text-sm font-medium text-[#1F1814]">IAM Role &amp; Instance Profile</p>
                </div>
              </div>

              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">DynamoDB Table Schema (7 Tables)</h3>
                <div className="mt-3 overflow-x-auto border border-[#E4DDD2] bg-white">
                  <table className="w-full min-w-[660px] text-left text-xs">
                    <thead className="border-b border-[#E4DDD2] bg-[#FAF8F4] font-medium text-[#5C5148]">
                      <tr>
                        <th className="px-4 py-3">Table Name</th>
                        <th className="px-4 py-3">Partition Key</th>
                        <th className="px-4 py-3">Sort Key</th>
                        <th className="px-4 py-3">Purpose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4DDD2]">
                      {blueprint?.tables.map((t) => (
                        <tr key={t.tableName}>
                          <td className="px-4 py-3 font-mono font-medium text-[#1F1814]">{t.tableName}</td>
                          <td className="px-4 py-3 font-mono text-[#7A1C24]">{t.partitionKey}</td>
                          <td className="px-4 py-3 font-mono text-[#5C5148]">{t.sortKey ?? '—'}</td>
                          <td className="px-4 py-3 text-[#5C5148]">{t.purpose}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">Least-Privilege IAM Policy</h3>
                    <button
                      type="button"
                      onClick={handleCopyPolicy}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7A1C24] hover:text-[#60141B]"
                    >
                      {copiedPolicy ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedPolicy ? 'Copied' : 'Copy JSON'}</span>
                    </button>
                  </div>
                  <pre className="mt-3 max-h-72 overflow-auto bg-[#1F1814] p-4 font-mono text-[11px] leading-relaxed text-[#F1ECE3]">
                    {JSON.stringify(blueprint?.iamPolicy ?? {}, null, 2)}
                  </pre>
                </div>

                <div>
                  <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">EC2 Deployment Steps</h3>
                  <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#5C5148]">
                    {blueprint?.ec2Steps.map((step, i) => (
                      <li key={i} className="flex gap-3 bg-[#F1ECE3] p-3">
                        <span className="font-mono text-xs font-medium text-[#9A742B]">0{i + 1}.</span>
                        <span className="text-[#1F1814]/90">{step}</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs text-[#5C5148]">
                    Full single-file Flask backend (<span className="font-mono">app.py</span>), templates, static assets, and AWS CLI script are included in the workspace root.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
