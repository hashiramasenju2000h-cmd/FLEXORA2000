import { api, DEFAULT_SETTINGS, escapeHtml, formatPhone, formatPrice, imageSrc, isInStock, toast, waUrl, copyText } from "./shared.js";

const $ = (s, root = document) => root.querySelector(s);
const state = { products: [], settings: { ...DEFAULT_SETTINGS }, editing: null, images: [], query: "", uploading: 0 };
const price = (v) => formatPrice(v, state.settings.currency);

// ---------------- Démarrage ----------------
async function init() {
  bindEvents();
  const { admin } = await api("/api/me").catch(() => ({ admin: false }));
  admin ? showDashboard() : showLogin();
}

function showLogin() {
  $("#dash-view").hidden = true;
  $("#login-view").hidden = false;
  $("#login-form").password.focus();
}

async function showDashboard() {
  $("#login-view").hidden = true;
  $("#dash-view").hidden = false;
  await Promise.all([loadSettings(), loadProducts()]);
}

async function loadSettings() {
  state.settings = { ...DEFAULT_SETTINGS, ...(await api("/api/settings")) };
  const f = $("#settings-form");
  for (const key of Object.keys(DEFAULT_SETTINGS)) if (f[key]) f[key].value = state.settings[key] ?? "";
  document.querySelectorAll("[data-shop-name]").forEach((el) => (el.textContent = state.settings.shopName));
  document.querySelectorAll("[data-currency]").forEach((el) => (el.textContent = state.settings.currency));
  updateWaPreview();
  const url = `${location.origin}/`;
  $("#shop-url").textContent = url;
  $("#share-wa").href = `https://wa.me/?text=${encodeURIComponent(`Découvrez la boutique ${state.settings.shopName} et commandez directement sur WhatsApp : ${url}`)}`;
}

async function loadProducts() {
  state.products = await api("/api/products");
  renderProducts();
}

// ---------------- Liste des articles ----------------
function renderProducts() {
  const all = state.products;
  const inStock = all.filter(isInStock).length;
  $("#products-summary").textContent = all.length
    ? `${all.length} article${all.length > 1 ? "s" : ""} dans votre catalogue`
    : "Votre catalogue est vide pour le moment";

  const value = all.filter(isInStock).reduce((s, p) => s + p.price * (p.stock ?? 1), 0);
  $("#stats").innerHTML = `
    <div class="stat"><span>Articles</span><strong>${all.length}</strong></div>
    <div class="stat"><span>Disponibles</span><strong class="ok">${inStock}</strong></div>
    <div class="stat"><span>En rupture</span><strong class="bad">${all.length - inStock}</strong></div>
    <div class="stat"><span>Valeur du stock</span><strong>${price(value)}</strong></div>`;

  const cats = [...new Set(all.map((p) => p.category))];
  $("#category-list").innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");

  const q = state.query.trim().toLowerCase();
  const list = q ? all.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(q)) : all;

  if (!all.length) {
    $("#rows").innerHTML = `<div class="empty"><h3>Ajoutez votre premier article</h3><p>Photo, prix, description : il apparaîtra immédiatement sur votre boutique.</p><button class="btn btn--ink" data-new>Ajouter un article</button></div>`;
    return;
  }
  if (!list.length) {
    $("#rows").innerHTML = `<div class="empty"><h3>Aucun résultat</h3><p>Aucun article ne correspond à « ${escapeHtml(state.query)} ».</p></div>`;
    return;
  }

  $("#rows").innerHTML = list
    .map((p) => {
      const ok = isInStock(p);
      return `<div class="row ${ok ? "" : "is-out"}" data-id="${p.id}">
        <div class="row__img">${p.images[0] ? `<img src="${escapeHtml(imageSrc(p.images[0], 200))}" alt="" />` : `<div class="noimg">${escapeHtml(p.name.charAt(0))}</div>`}</div>
        <div class="row__main">
          <strong>${escapeHtml(p.name)} ${p.featured ? `<span class="pill pill--accent">En avant</span>` : ""}</strong>
          <span class="muted">${escapeHtml(p.category)} · ${p.images.length} photo${p.images.length > 1 ? "s" : ""}</span>
        </div>
        <div class="row__price">
          <strong>${price(p.price)}</strong>
          ${p.oldPrice && p.oldPrice > p.price ? `<s>${price(p.oldPrice)}</s>` : ""}
        </div>
        <div class="row__stock">
          <span class="muted small">Stock</span>
          <strong>${p.stock ?? "∞"}</strong>
        </div>
        <label class="toggle row__toggle" title="Disponible à la vente">
          <input type="checkbox" data-available ${p.available ? "checked" : ""} />
          <span class="toggle__track"><span></span></span>
          <span class="row__state">${ok ? "Disponible" : "Rupture"}</span>
        </label>
        <div class="row__actions">
          <a class="icon-btn" href="/#article-${p.id}" target="_blank" rel="noopener" title="Voir sur la boutique"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></a>
          <button class="icon-btn" data-edit title="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></button>
          <button class="icon-btn icon-btn--bad" data-delete title="Supprimer"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
        </div>
      </div>`;
    })
    .join("");
}

// ---------------- Éditeur ----------------
function openEditor(product = null) {
  state.editing = product;
  state.images = product ? [...product.images] : [];
  const f = $("#editor");
  f.reset();
  $("#editor-title").textContent = product ? "Modifier l'article" : "Nouvel article";
  $("#editor-error").hidden = true;
  if (product) {
    f.name.value = product.name;
    f.category.value = product.category;
    f.price.value = product.price;
    f.oldPrice.value = product.oldPrice ?? "";
    f.stock.value = product.stock ?? "";
    f.description.value = product.description;
    f.details.value = product.details;
    f.sizes.value = product.sizes.join(", ");
    f.colors.value = product.colors.join(", ");
    f.available.checked = product.available;
    f.featured.checked = product.featured;
  }
  renderImages();
  const ov = $("#editor-overlay");
  ov.hidden = false;
  requestAnimationFrame(() => ov.classList.add("is-open"));
  document.body.classList.add("no-scroll");
  setTimeout(() => f.name.focus(), 150);
}

function closeEditor() {
  const ov = $("#editor-overlay");
  ov.classList.remove("is-open");
  setTimeout(() => (ov.hidden = true), 280);
  document.body.classList.remove("no-scroll");
}

function renderImages() {
  $("#images").innerHTML =
    state.images
      .map(
        (src, i) => `<div class="thumb ${i === 0 ? "is-main" : ""}">
        <img src="${escapeHtml(imageSrc(src, 300))}" alt="" />
        ${i === 0 ? `<span class="thumb__tag">Principale</span>` : `<button type="button" class="thumb__btn thumb__main" data-main="${i}" title="Définir comme principale">★</button>`}
        <button type="button" class="thumb__btn thumb__del" data-del-img="${i}" title="Retirer">×</button>
      </div>`,
      )
      .join("") +
    Array.from({ length: state.uploading }, () => `<div class="thumb skeleton"></div>`).join("") +
    (state.images.length + state.uploading < 8
      ? `<label class="thumb thumb--add">
          <input type="file" accept="image/*" multiple id="file-input" hidden />
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
          <span>Ajouter des photos</span>
        </label>`
      : "");
}

// Redimensionne l'image côté navigateur pour un chargement rapide
async function resizeImage(file, max = 1400) {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), "image/jpeg", 0.86));
}

async function uploadFiles(files) {
  const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 8 - state.images.length);
  state.uploading += list.length;
  renderImages();
  await Promise.all(
    list.map(async (file) => {
      try {
        const blob = await resizeImage(file);
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { "content-type": blob.type || "image/jpeg" },
          body: blob,
          credentials: "same-origin",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        state.images.push(data.url);
      } catch (e) {
        toast(e.message || "Échec de l'envoi de la photo", "error");
      } finally {
        state.uploading--;
        renderImages();
      }
    }),
  );
}

async function saveProduct(e) {
  e.preventDefault();
  const f = $("#editor");
  const err = $("#editor-error");
  err.hidden = true;
  if (state.uploading) return showError(err, "Patientez, les photos sont en cours d'envoi…");
  if (!f.name.value.trim()) return showError(err, "Donnez un nom à l'article.");
  if (!f.price.value.trim() || isNaN(Number(f.price.value.replace(/\s/g, "")))) return showError(err, "Indiquez un prix valide.");

  const body = {
    name: f.name.value,
    category: f.category.value,
    price: f.price.value.replace(/\s/g, ""),
    oldPrice: f.oldPrice.value.replace(/\s/g, ""),
    stock: f.stock.value.replace(/\s/g, ""),
    description: f.description.value,
    details: f.details.value,
    sizes: f.sizes.value,
    colors: f.colors.value,
    available: f.available.checked,
    featured: f.featured.checked,
    images: state.images,
  };
  const btn = $("#save-product");
  btn.disabled = true;
  btn.textContent = "Enregistrement…";
  try {
    if (state.editing) await api(`/api/products/${state.editing.id}`, { method: "PUT", body });
    else await api("/api/products", { method: "POST", body });
    closeEditor();
    toast(state.editing ? "Article mis à jour" : "Article ajouté à la boutique");
    await loadProducts();
  } catch (e) {
    if (e.status === 401) return showLogin();
    showError(err, e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Enregistrer l'article";
  }
}

function showError(el, msg) {
  el.textContent = msg;
  el.hidden = false;
}

function updateWaPreview() {
  const f = $("#settings-form");
  const digits = f.whatsapp.value.replace(/\D/g, "");
  $("#wa-preview").textContent = digits ? `Les clients écriront au ${formatPhone(digits)}` : "";
  $("#wa-test").href = waUrl(digits, "Test du lien de la boutique");
}

// ---------------- Événements ----------------
function bindEvents() {
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#login-error");
    err.hidden = true;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api("/api/login", { method: "POST", body: { password: e.target.password.value } });
      e.target.reset();
      await showDashboard();
    } catch (ex) {
      showError(err, ex.message);
    } finally {
      btn.disabled = false;
    }
  });

  $("#logout").addEventListener("click", async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    showLogin();
  });

  document.querySelectorAll(".tab").forEach((tab) =>
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t === tab));
      document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== tab.dataset.tab));
    }),
  );

  $("#new-product").addEventListener("click", () => openEditor());
  $("#admin-search").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderProducts();
  });

  $("#rows").addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return openEditor();
    const row = e.target.closest("[data-id]");
    if (!row) return;
    const p = state.products.find((x) => x.id === Number(row.dataset.id));
    if (e.target.closest("[data-edit]")) return openEditor(p);
    if (e.target.closest("[data-delete]")) {
      if (!confirm(`Supprimer définitivement « ${p.name} » ?`)) return;
      try {
        await api(`/api/products/${p.id}`, { method: "DELETE" });
        toast("Article supprimé");
        await loadProducts();
      } catch (ex) {
        if (ex.status === 401) return showLogin();
        toast(ex.message, "error");
      }
    }
  });

  $("#rows").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-available]")) return;
    const id = Number(e.target.closest("[data-id]").dataset.id);
    const available = e.target.checked;
    try {
      const updated = await api(`/api/products/${id}`, { method: "PATCH", body: { available } });
      state.products = state.products.map((p) => (p.id === id ? updated : p));
      renderProducts();
      toast(available ? "Article marqué disponible" : "Article marqué en rupture");
    } catch (ex) {
      e.target.checked = !available;
      if (ex.status === 401) return showLogin();
      toast(ex.message, "error");
    }
  });

  // Éditeur
  $("#editor").addEventListener("submit", saveProduct);
  $("#editor-overlay").addEventListener("click", (e) => {
    if (e.target.id === "editor-overlay" || e.target.closest("[data-close]")) closeEditor();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#editor-overlay").hidden) closeEditor();
  });
  $("#images").addEventListener("change", (e) => {
    if (e.target.id === "file-input") uploadFiles(e.target.files);
  });
  $("#images").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-img]");
    if (del) {
      state.images.splice(Number(del.dataset.delImg), 1);
      return renderImages();
    }
    const main = e.target.closest("[data-main]");
    if (main) {
      const [img] = state.images.splice(Number(main.dataset.main), 1);
      state.images.unshift(img);
      renderImages();
    }
  });
  $("#images").addEventListener("dragover", (e) => e.preventDefault());
  $("#images").addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
  });
  $("#add-url").addEventListener("click", () => {
    const input = $("#image-url");
    const url = input.value.trim();
    if (!/^https:\/\/\S+$/i.test(url)) return toast("Le lien doit commencer par https://", "error");
    if (state.images.length >= 8) return toast("8 photos maximum", "error");
    state.images.push(url);
    input.value = "";
    renderImages();
  });

  // Paramètres
  $("#settings-form").whatsapp.addEventListener("input", updateWaPreview);
  $("#settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      state.settings = { ...DEFAULT_SETTINGS, ...(await api("/api/settings", { method: "PUT", body })) };
      await loadSettings();
      renderProducts();
      toast("Paramètres enregistrés");
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast(ex.message, "error");
    }
  });
  $("#copy-url").addEventListener("click", async () => {
    if (await copyText(`${location.origin}/`)) toast("Lien de la boutique copié !");
  });
}

init();
