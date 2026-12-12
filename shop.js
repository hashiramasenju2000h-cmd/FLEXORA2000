import {
  api,
  DEFAULT_SETTINGS,
  escapeHtml,
  formatPhone,
  formatPrice,
  imageSrc,
  isInStock,
  toast,
  waUrl,
  copyText,
} from "./shared.js";

const CART_KEY = "flexora_cart_v1";
const CUSTOMER_KEY = "flexora_customer_v1";

const state = {
  settings: { ...DEFAULT_SETTINGS },
  products: [],
  category: "Tout",
  query: "",
  onlyAvailable: false,
  sort: "default",
  cart: load(CART_KEY, []),
  customer: load(CUSTOMER_KEY, { name: "", address: "", note: "" }),
};

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const $ = (s, root = document) => root.querySelector(s);
const price = (v) => formatPrice(v, state.settings.currency);
const byId = (id) => state.products.find((p) => p.id === id);
const shopUrl = () => `${location.origin}/`;
const productUrl = (p) => `${location.origin}/#article-${p.id}`;

// ---------------- Chargement ----------------
async function init() {
  $("#year").textContent = new Date().getFullYear();
  bindGlobalEvents();
  applySettings();
  renderCartCount();

  const [settings, products] = await Promise.allSettled([api("/api/settings"), api("/api/products")]);
  if (settings.status === "fulfilled") state.settings = { ...DEFAULT_SETTINGS, ...settings.value };
  applySettings();

  if (products.status === "fulfilled") {
    state.products = products.value;
  } else {
    $("#grid").innerHTML = `<div class="empty"><h3>Le catalogue n'a pas pu être chargé</h3><p>Vérifiez votre connexion puis actualisez la page.</p><button class="btn btn--ink" onclick="location.reload()">Réessayer</button></div>`;
    return;
  }

  // Nettoyer le panier des articles supprimés
  state.cart = state.cart.filter((i) => byId(i.id));
  save(CART_KEY, state.cart);

  renderHero();
  renderCategories();
  renderGrid();
  renderCartCount();
  openFromHash();
}

function applySettings() {
  const s = state.settings;
  document.querySelectorAll("[data-shop-name]").forEach((el) => (el.textContent = s.shopName));
  document.querySelectorAll("[data-tagline]").forEach((el) => (el.textContent = s.tagline));
  document.querySelectorAll("[data-delivery]").forEach((el) => (el.textContent = s.deliveryInfo));
  document.querySelectorAll("[data-wa-display]").forEach((el) => (el.textContent = formatPhone(s.whatsapp)));
  const hello = `Bonjour ${s.shopName}, je viens de votre boutique en ligne et j'aimerais avoir des informations.`;
  document.querySelectorAll("[data-wa-link]").forEach((el) => (el.href = waUrl(s.whatsapp, hello)));
  document.title = `${s.shopName} — Boutique en ligne`;
}

// ---------------- Rendu catalogue ----------------
function renderHero() {
  const withImg = state.products.filter((p) => p.images?.length);
  const picks = [...withImg.filter((p) => p.featured), ...withImg.filter((p) => !p.featured)].slice(0, 3);
  const tiles = document.querySelectorAll(".hero__tile");
  tiles.forEach((tile, i) => {
    const p = picks[i];
    tile.classList.remove("skeleton");
    if (!p) {
      tile.classList.add("hero__tile--empty");
      return;
    }
    tile.innerHTML = `<img src="${escapeHtml(imageSrc(p.images[0], 700))}" alt="" loading="eager" /><span class="hero__tag">${escapeHtml(p.name)}<b>${price(p.price)}</b></span>`;
    tile.addEventListener("click", () => openProduct(p.id));
    tile.style.cursor = "pointer";
  });

  $("#stat-count").textContent = state.products.length;
  $("#stat-available").textContent = state.products.filter(isInStock).length;

  const cats = [...new Set(state.products.map((p) => p.category))];
  const words = cats.length ? cats : ["Nouveautés", "Qualité", "Livraison"];
  const line = [...words, "Commande sur WhatsApp", ...words, "Paiement simple"]
    .map((w) => `<span>${escapeHtml(w)}</span><i>✦</i>`)
    .join("");
  $("#marquee").innerHTML = line + line;
}

function renderCategories() {
  const counts = {};
  state.products.forEach((p) => (counts[p.category] = (counts[p.category] || 0) + 1));
  const cats = ["Tout", ...Object.keys(counts).sort((a, b) => a.localeCompare(b, "fr"))];
  $("#categories").innerHTML = cats
    .map(
      (c) =>
        `<button role="tab" class="chip ${c === state.category ? "is-active" : ""}" data-cat="${escapeHtml(c)}" aria-selected="${c === state.category}">${escapeHtml(c)}<small>${c === "Tout" ? state.products.length : counts[c]}</small></button>`,
    )
    .join("");
}

function visibleProducts() {
  const q = state.query.trim().toLowerCase();
  let list = state.products.filter((p) => {
    if (state.category !== "Tout" && p.category !== state.category) return false;
    if (state.onlyAvailable && !isInStock(p)) return false;
    if (q && !`${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sorters = {
    "price-asc": (a, b) => a.price - b.price,
    "price-desc": (a, b) => b.price - a.price,
    new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  };
  if (sorters[state.sort]) list = [...list].sort(sorters[state.sort]);
  return list;
}

function stockBadge(p) {
  if (!isInStock(p)) return `<span class="badge badge--out">Rupture de stock</span>`;
  if (p.stock !== null && p.stock <= 3) return `<span class="badge badge--low">Plus que ${p.stock}</span>`;
  return `<span class="badge badge--in">Disponible</span>`;
}

function discount(p) {
  return p.oldPrice && p.oldPrice > p.price ? Math.round((1 - p.price / p.oldPrice) * 100) : 0;
}

function renderGrid() {
  const list = visibleProducts();
  const grid = $("#grid");
  if (!state.products.length) {
    grid.innerHTML = `<div class="empty"><h3>La boutique se prépare</h3><p>Les premiers articles arrivent très bientôt. Revenez vite&nbsp;!</p></div>`;
    return;
  }
  if (!list.length) {
    grid.innerHTML = `<div class="empty"><h3>Aucun article trouvé</h3><p>Essayez une autre recherche ou une autre catégorie.</p><button class="btn btn--ghost" id="reset-filters">Réinitialiser les filtres</button></div>`;
    return;
  }
  grid.innerHTML = list
    .map((p, i) => {
      const off = discount(p);
      const out = !isInStock(p);
      return `
      <article class="card ${out ? "is-out" : ""}" style="--i:${i}" data-open="${p.id}" tabindex="0" aria-label="${escapeHtml(p.name)}">
        <div class="card__media">
          ${p.images?.[0] ? `<img src="${escapeHtml(imageSrc(p.images[0], 600))}" alt="${escapeHtml(p.name)}" loading="lazy" data-fallback="${escapeHtml(p.name.charAt(0))}" />` : `<div class="noimg">${escapeHtml(p.name.charAt(0))}</div>`}
          <div class="card__badges">${stockBadge(p)}${off ? `<span class="badge badge--promo">-${off}%</span>` : ""}</div>
          ${out ? "" : `<button class="card__quick" data-quick="${p.id}" aria-label="Ajouter ${escapeHtml(p.name)} au panier"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`}
        </div>
        <div class="card__body">
          <p class="card__cat">${escapeHtml(p.category)}</p>
          <h3 class="card__name">${escapeHtml(p.name)}</h3>
          <div class="card__price">
            <strong>${price(p.price)}</strong>
            ${p.oldPrice && p.oldPrice > p.price ? `<s>${price(p.oldPrice)}</s>` : ""}
          </div>
        </div>
      </article>`;
    })
    .join("");
}

// ---------------- Fiche article ----------------
let current = null;

function openProduct(id) {
  const p = byId(id);
  if (!p) return;
  current = { id, size: p.sizes[0] ?? null, color: p.colors[0] ?? null, qty: 1, img: 0 };
  renderProduct();
  showOverlay("#product-overlay");
  history.replaceState(null, "", `#article-${id}`);
}

function maxQty(p) {
  return p.stock !== null && p.stock !== undefined ? Math.max(1, p.stock) : 99;
}

function renderProduct() {
  const p = byId(current.id);
  const out = !isInStock(p);
  const off = discount(p);
  const details = p.details
    .split("\n")
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  const imgs = p.images.length ? p.images : [null];

  $("#product-detail").innerHTML = `
    <div class="pd">
      <div class="pd__gallery">
        <div class="pd__main">
          ${imgs[current.img] ? `<img src="${escapeHtml(imageSrc(imgs[current.img], 1100))}" alt="${escapeHtml(p.name)}" />` : `<div class="noimg noimg--lg">${escapeHtml(p.name.charAt(0))}</div>`}
          ${off ? `<span class="badge badge--promo pd__promo">-${off}%</span>` : ""}
        </div>
        ${
          imgs.length > 1
            ? `<div class="pd__thumbs">${imgs
                .map(
                  (src, i) =>
                    `<button class="${i === current.img ? "is-active" : ""}" data-thumb="${i}" aria-label="Photo ${i + 1}"><img src="${escapeHtml(imageSrc(src, 200))}" alt="" /></button>`,
                )
                .join("")}</div>`
            : ""
        }
      </div>
      <div class="pd__info">
        <p class="card__cat">${escapeHtml(p.category)}</p>
        <h2 id="pd-name" class="pd__name">${escapeHtml(p.name)}</h2>
        <div class="pd__price">
          <strong>${price(p.price)}</strong>
          ${p.oldPrice && p.oldPrice > p.price ? `<s>${price(p.oldPrice)}</s><span class="save">Vous économisez ${price(p.oldPrice - p.price)}</span>` : ""}
        </div>
        <div class="pd__stock">${stockBadge(p)}${!out && p.stock !== null ? `<span class="muted">${p.stock} en stock</span>` : ""}</div>
        ${p.description ? `<p class="pd__desc">${escapeHtml(p.description)}</p>` : ""}
        ${details.length ? `<div class="pd__details"><h4>Détails de l'article</h4><ul>${details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul></div>` : ""}

        ${optionGroup("Taille", "size", p.sizes)}
        ${optionGroup("Couleur", "color", p.colors)}

        ${
          out
            ? `<div class="pd__out"><p>Cet article est actuellement en rupture de stock.</p>
               <a class="btn btn--ghost btn--block" target="_blank" rel="noopener" href="${waUrl(state.settings.whatsapp, `Bonjour ${state.settings.shopName}, l'article « ${p.name} » sera-t-il bientôt de nouveau disponible ? ${productUrl(p)}`)}">Être prévenu sur WhatsApp</a></div>`
            : `
          <div class="pd__qty">
            <span class="opt-label">Quantité</span>
            <div class="stepper">
              <button data-step="-1" aria-label="Diminuer">−</button>
              <output id="pd-qty">${current.qty}</output>
              <button data-step="1" aria-label="Augmenter">+</button>
            </div>
            <span class="pd__subtotal">Sous-total&nbsp;: <b>${price(p.price * current.qty)}</b></span>
          </div>
          <div class="pd__actions">
            <button class="btn btn--ink btn--block" id="pd-add">Ajouter au panier</button>
            <button class="btn btn--wa btn--block" id="pd-order">
              <svg class="wa-icon" viewBox="0 0 32 32" aria-hidden="true"><use href="#wa" /></svg>
              Commander sur WhatsApp
            </button>
          </div>`
        }
        <button class="linklike pd__share" id="pd-share">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12h8M14 8l4 4-4 4"/><path d="M4 5v14"/></svg>
          Partager cet article
        </button>
      </div>
    </div>`;
}

function optionGroup(label, key, values) {
  if (!values?.length) return "";
  return `<div class="opt"><span class="opt-label">${label} : <b>${escapeHtml(current[key] ?? "")}</b></span>
    <div class="opt__list">${values
      .map(
        (v) =>
          `<button class="opt__btn ${current[key] === v ? "is-active" : ""}" data-opt="${key}" data-value="${escapeHtml(v)}">${escapeHtml(v)}</button>`,
      )
      .join("")}</div></div>`;
}

// ---------------- Panier ----------------
function addToCart(id, size, color, qty) {
  const p = byId(id);
  const existing = state.cart.find((i) => i.id === id && i.size === size && i.color === color);
  if (existing) existing.qty = Math.min(existing.qty + qty, maxQty(p));
  else state.cart.push({ id, size, color, qty: Math.min(qty, maxQty(p)) });
  save(CART_KEY, state.cart);
  renderCartCount(true);
}

function cartLines() {
  return state.cart
    .map((item, index) => ({ ...item, index, product: byId(item.id) }))
    .filter((l) => l.product);
}

function cartTotal(lines = cartLines()) {
  return lines.filter((l) => isInStock(l.product)).reduce((sum, l) => sum + l.product.price * l.qty, 0);
}

function renderCartCount(bump = false) {
  const n = state.cart.reduce((s, i) => s + i.qty, 0);
  const el = $("#cart-count");
  el.textContent = n;
  el.hidden = n === 0;
  if (bump) {
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
  }
}

function renderCart() {
  const lines = cartLines();
  const body = $("#cart-body");
  const foot = $("#cart-foot");
  if (!lines.length) {
    body.innerHTML = `<div class="cart-empty">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14l-1.3 10.2a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8z" /><path d="M9 7a3 3 0 0 1 6 0" /></svg>
      <h3>Votre panier est vide</h3><p>Ajoutez des articles pour préparer votre commande WhatsApp.</p>
      <button class="btn btn--ink" data-close>Découvrir les articles</button></div>`;
    foot.innerHTML = "";
    return;
  }
  body.innerHTML =
    lines
      .map((l) => {
        const p = l.product;
        const out = !isInStock(p);
        const opts = [l.size && `Taille ${l.size}`, l.color && l.color].filter(Boolean).join(" · ");
        return `<div class="line ${out ? "is-out" : ""}">
        <div class="line__img">${p.images[0] ? `<img src="${escapeHtml(imageSrc(p.images[0], 200))}" alt="" />` : `<div class="noimg">${escapeHtml(p.name.charAt(0))}</div>`}</div>
        <div class="line__info">
          <strong>${escapeHtml(p.name)}</strong>
          ${opts ? `<span class="muted">${escapeHtml(opts)}</span>` : ""}
          ${out ? `<span class="badge badge--out">Plus disponible</span>` : `<span class="muted">${price(p.price)} l'unité</span>`}
          <div class="line__row">
            <div class="stepper stepper--sm">
              <button data-line-step="-1" data-index="${l.index}" aria-label="Diminuer">−</button>
              <output>${l.qty}</output>
              <button data-line-step="1" data-index="${l.index}" aria-label="Augmenter">+</button>
            </div>
            <b>${price(p.price * l.qty)}</b>
          </div>
        </div>
        <button class="line__remove" data-remove="${l.index}" aria-label="Retirer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>`;
      })
      .join("") +
    `<form class="customer" id="customer-form">
      <h4>Vos informations <span class="muted">(facultatif)</span></h4>
      <input name="name" placeholder="Votre nom" value="${escapeHtml(state.customer.name)}" autocomplete="name" />
      <input name="address" placeholder="Ville / quartier de livraison" value="${escapeHtml(state.customer.address)}" autocomplete="street-address" />
      <textarea name="note" rows="2" placeholder="Remarque (heure de livraison, précision…)">${escapeHtml(state.customer.note)}</textarea>
    </form>`;

  const count = lines.filter((l) => isInStock(l.product)).reduce((s, l) => s + l.qty, 0);
  foot.innerHTML = `
    <div class="total"><span>Total (${count} article${count > 1 ? "s" : ""})</span><strong>${price(cartTotal(lines))}</strong></div>
    <p class="muted small">Le paiement et la livraison se finalisent avec le fournisseur sur WhatsApp.</p>
    <button class="btn btn--wa btn--block btn--lg" id="checkout" ${count ? "" : "disabled"}>
      <svg class="wa-icon" viewBox="0 0 32 32" aria-hidden="true"><use href="#wa" /></svg>
      Commander sur WhatsApp
    </button>
    <button class="linklike small" id="clear-cart">Vider le panier</button>`;
}

function buildMessage(lines) {
  const s = state.settings;
  const valid = lines.filter((l) => isInStock(l.product));
  const total = valid.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const rows = valid.map((l, i) => {
    const p = l.product;
    const parts = [`${i + 1}. *${p.name}*`];
    const opts = [l.size && `Taille : ${l.size}`, l.color && `Couleur : ${l.color}`].filter(Boolean);
    if (opts.length) parts.push(`   ${opts.join(" | ")}`);
    parts.push(`   Quantité : ${l.qty} × ${price(p.price)} = *${price(p.price * l.qty)}*`);
    parts.push(`   Réf. #${p.id} — ${productUrl(p)}`);
    return parts.join("\n");
  });
  const c = state.customer;
  const info = [c.name && `Nom : ${c.name}`, c.address && `Livraison : ${c.address}`, c.note && `Remarque : ${c.note}`].filter(Boolean);

  return [
    `Bonjour ${s.shopName}, je souhaite passer cette commande :`,
    "",
    ...rows.flatMap((r) => [r, ""]),
    `*TOTAL : ${price(total)}*`,
    ...(info.length ? ["", ...info] : []),
    "",
    "Merci de me confirmer la disponibilité, le paiement et la livraison.",
  ].join("\n");
}

function sendOrder(lines) {
  const url = waUrl(state.settings.whatsapp, buildMessage(lines));
  window.open(url, "_blank", "noopener") || (location.href = url);
}

// ---------------- Overlays ----------------
function showOverlay(sel) {
  const el = $(sel);
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("is-open"));
  document.body.classList.add("no-scroll");
}

function hideOverlay(el) {
  el.classList.remove("is-open");
  setTimeout(() => (el.hidden = true), 280);
  if (el.id === "product-overlay" && location.hash.startsWith("#article-")) {
    history.replaceState(null, "", location.pathname + location.search);
  }
  if (!document.querySelector(".overlay.is-open")) document.body.classList.remove("no-scroll");
}

function openFromHash() {
  const m = location.hash.match(/^#article-(\d+)$/);
  if (m && byId(Number(m[1]))) openProduct(Number(m[1]));
}

async function share(url, title) {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch {
      /* annulé */
    }
  }
  if (await copyText(url)) toast("Lien copié !");
}

// ---------------- Événements ----------------
function bindGlobalEvents() {
  $("#search").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderGrid();
  });
  $("#only-available").addEventListener("change", (e) => {
    state.onlyAvailable = e.target.checked;
    renderGrid();
  });
  $("#sort").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderGrid();
  });
  $("#categories").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    state.category = b.dataset.cat;
    renderCategories();
    renderGrid();
  });

  $("#grid").addEventListener("click", (e) => {
    if (e.target.closest("#reset-filters")) {
      state.category = "Tout";
      state.query = "";
      state.onlyAvailable = false;
      $("#search").value = "";
      $("#only-available").checked = false;
      renderCategories();
      renderGrid();
      return;
    }
    const quick = e.target.closest("[data-quick]");
    if (quick) {
      e.stopPropagation();
      const p = byId(Number(quick.dataset.quick));
      if (p.sizes.length > 1 || p.colors.length > 1) return openProduct(p.id);
      addToCart(p.id, p.sizes[0] ?? null, p.colors[0] ?? null, 1);
      toast(`« ${p.name} » ajouté au panier`);
      return;
    }
    const card = e.target.closest("[data-open]");
    if (card) openProduct(Number(card.dataset.open));
  });
  $("#grid").addEventListener("keydown", (e) => {
    const card = e.target.closest("[data-open]");
    if (card && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openProduct(Number(card.dataset.open));
    }
  });

  $("#product-detail").addEventListener("click", (e) => {
    const p = byId(current.id);
    const thumb = e.target.closest("[data-thumb]");
    if (thumb) {
      current.img = Number(thumb.dataset.thumb);
      return renderProduct();
    }
    const opt = e.target.closest("[data-opt]");
    if (opt) {
      current[opt.dataset.opt] = opt.dataset.value;
      return renderProduct();
    }
    const step = e.target.closest("[data-step]");
    if (step) {
      current.qty = Math.min(maxQty(p), Math.max(1, current.qty + Number(step.dataset.step)));
      return renderProduct();
    }
    if (e.target.closest("#pd-add")) {
      addToCart(p.id, current.size, current.color, current.qty);
      toast(`« ${p.name} » ajouté au panier`);
      hideOverlay($("#product-overlay"));
      return;
    }
    if (e.target.closest("#pd-order")) {
      sendOrder([{ id: p.id, size: current.size, color: current.color, qty: current.qty, product: p }]);
      return;
    }
    if (e.target.closest("#pd-share")) share(productUrl(p), p.name);
  });

  $("#open-cart").addEventListener("click", () => {
    renderCart();
    showOverlay("#cart-overlay");
  });

  $("#cart-overlay").addEventListener("click", (e) => {
    const stepBtn = e.target.closest("[data-line-step]");
    if (stepBtn) {
      const item = state.cart[Number(stepBtn.dataset.index)];
      const p = byId(item.id);
      item.qty = Math.min(maxQty(p), item.qty + Number(stepBtn.dataset.lineStep));
      if (item.qty < 1) state.cart.splice(Number(stepBtn.dataset.index), 1);
    } else if (e.target.closest("[data-remove]")) {
      state.cart.splice(Number(e.target.closest("[data-remove]").dataset.remove), 1);
    } else if (e.target.closest("#clear-cart")) {
      state.cart = [];
    } else if (e.target.closest("#checkout")) {
      sendOrder(cartLines());
      return;
    } else return;
    save(CART_KEY, state.cart);
    renderCart();
    renderCartCount();
  });

  $("#cart-overlay").addEventListener("input", (e) => {
    const form = e.target.closest("#customer-form");
    if (!form) return;
    state.customer = Object.fromEntries(new FormData(form));
    save(CUSTOMER_KEY, state.customer);
  });

  document.querySelectorAll(".overlay").forEach((ov) =>
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-close]")) hideOverlay(ov);
    }),
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".overlay.is-open").forEach(hideOverlay);
  });
  window.addEventListener("hashchange", openFromHash);

  // Image cassée : afficher l'initiale de l'article
  document.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.broken) return;
      img.dataset.broken = "1";
      const div = document.createElement("div");
      div.className = "noimg";
      div.textContent = img.dataset.fallback || img.alt?.charAt(0) || "F";
      img.replaceWith(div);
    },
    true,
  );

  $("#share-shop").addEventListener("click", () => share(shopUrl(), state.settings.shopName));
}

init();
