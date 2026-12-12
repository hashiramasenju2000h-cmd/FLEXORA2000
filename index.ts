import type { Config, Context } from "@netlify/server";
import { getStore } from "@netlify/blobs";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { products, settings } from "../../db/schema.ts";

const COOKIE = "flexora_admin";
const SESSION_DAYS = 30;
const SETTING_KEYS = ["whatsapp", "shopName", "tagline", "currency", "deliveryInfo"] as const;
const MAX_UPLOAD = 6 * 1024 * 1024;

const images = () => getStore({ name: "product-images", consistency: "strong" });

// ---------- helpers ----------
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

const error = (message: string, status = 400) => json({ error: message }, status);

function sign(payload: string) {
  const secret = process.env.ADMIN_PASSWORD ?? "";
  return createHmac("sha256", `flexora-session:${secret}`).update(payload).digest("hex");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function isAdmin(context: Context) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const token = context.cookies.get(COOKIE);
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, sign(exp));
}

const toStringList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
    : typeof v === "string"
      ? v.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 30)
      : [];

const toInt = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(String(v).replace(/[^\d.-]/g, "")));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function parseProduct(body: any) {
  const name = String(body?.name ?? "").trim();
  const price = toInt(body?.price);
  if (!name) throw new Error("Le nom de l'article est obligatoire.");
  if (price === null) throw new Error("Le prix est obligatoire.");
  return {
    name: name.slice(0, 160),
    description: String(body.description ?? "").trim().slice(0, 2000),
    details: String(body.details ?? "").trim().slice(0, 4000),
    category: String(body.category ?? "").trim().slice(0, 60) || "Divers",
    price,
    oldPrice: toInt(body.oldPrice),
    stock: toInt(body.stock),
    available: Boolean(body.available),
    featured: Boolean(body.featured),
    images: toStringList(body.images).slice(0, 8),
    sizes: toStringList(body.sizes),
    colors: toStringList(body.colors),
  };
}

async function readSettings() {
  const rows = await db.select().from(settings);
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

const isOwnImage = (url: string) => url.startsWith("/img/");

async function deleteImages(urls: string[]) {
  const store = images();
  await Promise.all(urls.filter(isOwnImage).map((u) => store.delete(u.slice(5)).catch(() => {})));
}

// ---------- handler ----------
export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method.toUpperCase();

  try {
    // Images servies depuis Netlify Blobs
    if (path.startsWith("/img/") && method === "GET") {
      const key = decodeURIComponent(path.slice(5));
      const result = await images().getWithMetadata(key, { type: "arrayBuffer" });
      if (!result) return new Response("Not found", { status: 404 });
      return new Response(result.data, {
        headers: {
          "content-type": String(result.metadata?.contentType ?? "image/jpeg"),
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }

    // ----- Public -----
    if (path === "/api/products" && method === "GET") {
      const rows = await db
        .select()
        .from(products)
        .orderBy(desc(products.featured), desc(products.available), desc(products.createdAt));
      return json(rows);
    }

    const productMatch = path.match(/^\/api\/products\/(\d+)$/);

    if (productMatch && method === "GET") {
      const [row] = await db.select().from(products).where(eq(products.id, Number(productMatch[1])));
      return row ? json(row) : error("Article introuvable", 404);
    }

    if (path === "/api/settings" && method === "GET") {
      return json(await readSettings());
    }

    // ----- Authentification -----
    if (path === "/api/login" && method === "POST") {
      const expected = process.env.ADMIN_PASSWORD;
      if (!expected) return error("Le mot de passe administrateur n'est pas configuré.", 500);
      const { password } = await req.json().catch(() => ({}));
      if (typeof password !== "string" || !safeEqual(password, expected)) {
        await new Promise((r) => setTimeout(r, 600));
        return error("Mot de passe incorrect.", 401);
      }
      const exp = String(Date.now() + SESSION_DAYS * 86400_000);
      context.cookies.set({
        name: COOKIE,
        value: `${exp}.${sign(exp)}`,
        httpOnly: true,
        secure: url.protocol === "https:",
        sameSite: "Strict",
        path: "/",
        expires: Number(exp),
      });
      return json({ ok: true });
    }

    if (path === "/api/logout" && method === "POST") {
      context.cookies.delete({ name: COOKIE, path: "/" });
      return json({ ok: true });
    }

    if (path === "/api/me" && method === "GET") {
      return json({ admin: isAdmin(context) });
    }

    // ----- Administration (propriétaire uniquement) -----
    if (path.startsWith("/api/")) {
      if (!isAdmin(context)) return error("Accès réservé au propriétaire.", 401);
    }

    if (path === "/api/products" && method === "POST") {
      const data = parseProduct(await req.json());
      const [row] = await db.insert(products).values(data).returning();
      return json(row, 201);
    }

    if (productMatch && method === "PUT") {
      const id = Number(productMatch[1]);
      const [current] = await db.select().from(products).where(eq(products.id, id));
      if (!current) return error("Article introuvable", 404);
      const data = parseProduct(await req.json());
      const [row] = await db
        .update(products)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(products.id, id))
        .returning();
      const removed = current.images.filter((u) => !data.images.includes(u));
      context.waitUntil(deleteImages(removed));
      return json(row);
    }

    if (productMatch && method === "PATCH") {
      const id = Number(productMatch[1]);
      const body = await req.json();
      const patch: Partial<typeof products.$inferInsert> = { updatedAt: new Date() };
      if ("available" in body) patch.available = Boolean(body.available);
      if ("featured" in body) patch.featured = Boolean(body.featured);
      if ("stock" in body) patch.stock = toInt(body.stock);
      const [row] = await db.update(products).set(patch).where(eq(products.id, id)).returning();
      return row ? json(row) : error("Article introuvable", 404);
    }

    if (productMatch && method === "DELETE") {
      const id = Number(productMatch[1]);
      const [row] = await db.delete(products).where(eq(products.id, id)).returning();
      if (!row) return error("Article introuvable", 404);
      context.waitUntil(deleteImages(row.images));
      return json({ ok: true });
    }

    if (path === "/api/settings" && method === "PUT") {
      const body = await req.json();
      for (const key of SETTING_KEYS) {
        if (!(key in body)) continue;
        let value = String(body[key] ?? "").trim().slice(0, 300);
        if (key === "whatsapp") {
          value = value.replace(/\D/g, "");
          if (value.length < 8) return error("Numéro WhatsApp invalide (indicatif pays inclus).");
        }
        await db
          .insert(settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: settings.key, set: { value } });
      }
      return json(await readSettings());
    }

    if (path === "/api/upload" && method === "POST") {
      const type = req.headers.get("content-type") ?? "";
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) return error("Format d'image non supporté.");
      const data = await req.arrayBuffer();
      if (data.byteLength === 0) return error("Image vide.");
      if (data.byteLength > MAX_UPLOAD) return error("Image trop lourde (6 Mo maximum).");
      const key = `${randomUUID()}.${type.split("/")[1]}`;
      await images().set(key, data, { metadata: { contentType: type } });
      return json({ url: `/img/${key}` }, 201);
    }

    return error("Route introuvable", 404);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inattendue";
    if (e instanceof SyntaxError) return error("Requête invalide.");
    if (/obligatoire/.test(message)) return error(message);
    console.error(e);
    return error("Erreur du serveur, veuillez réessayer.", 500);
  }
};

export const config: Config = {
  path: ["/api/*", "/img/*"],
};
