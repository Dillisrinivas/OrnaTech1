function formatInr(val) {
  return "₹" + Math.round(Number(val || 0)).toLocaleString("en-IN");
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function refreshBagCount() {
  try {
    const data = await apiJson("/api/cart");
    const el = document.getElementById("nav-bag-count");
    if (el) el.textContent = String(data.totalCount || 0);
  } catch (_) {}
}

document.addEventListener("DOMContentLoaded", refreshBagCount);
