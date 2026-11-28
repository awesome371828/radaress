const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});

const cors = (request, env) => ({
  "access-control-allow-origin": env.ALLOWED_ORIGIN || "https://awesome371828.github.io",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,x-telegram-bot-api-secret-token,x-admin-secret",
  "vary": "Origin"
});

const forbidden = /(бпла|беспилот|дрон|fpv|ракет|снаряд|артиллер|пво|перехват|цель|траектор|маршрут|курс|летит|подлет|вылет|прилет|удар|атака|позици|координат|широт|долгот|\b\d{1,2}[.,]\d{3,}\b)/iu;

function cleanSummary(input) {
  if (typeof input !== "string") return null;
  const value = input.replace(/https?:\/\/\S+/giu, "").replace(/@\w+/gu, "")
    .replace(/[\u0000-\u001f<>]/gu, " ").replace(/\s+/gu, " ").trim();
  if (value.length < 8 || value.length > 240 || forbidden.test(value) || /\d{2,}/u.test(value)) return null;
  return value;
}

export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    const url = new URL(request.url);

    if (url.pathname === "/api/public" && request.method === "GET") {
      const keys = await env.RADAR_KV.list({ prefix: "published:", limit: 50 });
      const items = [];
      for (const key of keys.keys) {
        const item = await env.RADAR_KV.get(key.name, "json");
        if (item) items.push(item);
      }
      items.sort((a, b) => b.createdAt - a.createdAt);
      return json({ items, source: "moderated", updatedAt: Date.now() }, 200, headers);
    }

    if (url.pathname === "/telegram/webhook" && request.method === "POST") {
      const supplied = request.headers.get("x-telegram-bot-api-secret-token");
      if (!env.TELEGRAM_WEBHOOK_SECRET || supplied !== env.TELEGRAM_WEBHOOK_SECRET) return json({ error: "unauthorized" }, 401, headers);
      const update = await request.json().catch(() => null);
      const post = update?.channel_post;
      if (post && (!env.CHANNEL_ID || String(post.chat?.id) === String(env.CHANNEL_ID))) {
        // Keep only an internal moderation marker. Never ingest raw operational text, coordinates, media or routes.
        const id = String(post.message_id || update.update_id);
        await env.RADAR_KV.put("pending:" + id, JSON.stringify({
          id, receivedAt: Date.now(), hasText: Boolean(post.text || post.caption),
          hasMedia: Boolean(post.photo || post.video || post.document)
        }), { expirationTtl: 60 * 60 * 24 * 14 });
      }
      return json({ ok: true }, 200, headers);
    }

    if (url.pathname === "/api/admin/publish" && request.method === "POST") {
      if (!env.ADMIN_SECRET || request.headers.get("x-admin-secret") !== env.ADMIN_SECRET) return json({ error: "unauthorized" }, 401, headers);
      const body = await request.json().catch(() => ({}));
      const summary = cleanSummary(body.summary);
      const category = ["infrastructure", "weather", "roads", "public_notice", "other"].includes(body.category) ? body.category : null;
      if (!summary || !category) return json({ error: "summary_or_category_rejected" }, 400, headers);
      const id = crypto.randomUUID();
      const item = { id, summary, category, createdAt: Date.now(), label: "Проверенная сводка" };
      await env.RADAR_KV.put("published:" + id, JSON.stringify(item), { expirationTtl: 60 * 60 * 24 * 30 });
      if (body.sourceId) await env.RADAR_KV.delete("pending:" + String(body.sourceId));
      return json({ ok: true, item }, 201, headers);
    }

    if (url.pathname === "/api/admin/pending" && request.method === "GET") {
      if (!env.ADMIN_SECRET || request.headers.get("x-admin-secret") !== env.ADMIN_SECRET) return json({ error: "unauthorized" }, 401, headers);
      const keys = await env.RADAR_KV.list({ prefix: "pending:", limit: 100 });
      const items = [];
      for (const key of keys.keys) {
        const item = await env.RADAR_KV.get(key.name, "json");
        if (item) items.push(item);
      }
      return json({ items }, 200, headers);
    }

    return json({ error: "not_found" }, 404, headers);
  }
};