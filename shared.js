// Fonctions partagées entre la boutique et l'espace administrateur

export const DEFAULT_SETTINGS = {
  whatsapp: "22794460994",
  shopName: "FLEXORA",
  tagline: "Le style et la qualité, livrés chez vous.",
  currency: "FCFA",
  deliveryInfo: "Livraison rapide · Paiement à la commande via WhatsApp",
};

export async function api(path, options = {}) {
  const init = { credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
  if (init.body && typeof init.body === "object" && !(init.body instanceof Blob)) {
    init.body = JSON.stringify(init.body);
    init.headers["content-type"] = "application/json";
  }
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Une erreur est survenue.");
    err.status = res.status;
    throw err;
  }
  return data;
}

export function formatPrice(value, currency = "FCFA") {
  const n = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value || 0);
  // Espaces insécables fines pour un rendu propre (25 000 FCFA)
  return `${n.replace(/\s/g, " ")} ${currency}`;
}

export function formatPhone(digits = "") {
  const d = String(digits).replace(/\D/g, "");
  if (d.length <= 8) return d.replace(/(\d{2})(?=\d)/g, "$1 ");
  const local = d.slice(-8).replace(/(\d{2})(?=\d)/g, "$1 ");
  return `+${d.slice(0, d.length - 8)} ${local}`;
}

export function waUrl(number, text = "") {
  const n = String(number || "").replace(/\D/g, "");
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function isInStock(p) {
  return p.available && (p.stock === null || p.stock === undefined || p.stock > 0);
}

export function imageSrc(url, width = 800) {
  if (!url) return "";
  if (url.startsWith("https://images.unsplash.com/")) {
    return url.replace(/([?&])w=\d+/, `$1w=${width}`);
  }
  return url;
}

export function toast(message, kind = "") {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.className = `toast is-visible ${kind}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.className = "toast"), 2600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}
