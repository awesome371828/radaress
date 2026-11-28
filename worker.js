const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function response(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers }
  });
}

function cors(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.ALLOWED_ORIGIN || "https://awesome371828.github.io";

  return {
    "access-control-allow-origin": origin === allowed ? origin : allowed,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers":
      "Content-Type, X-Admin-Secret, X-Telegram-Bot-Api-Secret-Token",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}

function cleanSummary(input) {
  if (typeof input !== "string") return null;

  let text = input
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/@\w+/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || text.length > 300) return null;

  // Не публикуем координаты, маршруты, точное время,
  // прогнозы перемещения и оперативные сведения.
  const unsafe = [
    /\b\d{1,3}\.\d{4,}\s*[,;]\s*\d{1,3}\.\d{4,}\b/,
    /\bкоординат\w*\b/i,
    /\bмаршрут\w*\b/i,
    /\bтраектор\w*\b/i,
    /\bлетит\b/i,
    /\bподлет\w*\b/i,
    /\bцель\b/i,
    /\bпозици\w*\b/i,
    /\bдислокаци\w*\b/i,
    /\bточное местоположение\b/i
  ];

  if (unsafe.some(pattern => pattern.test(text))) return null;

  // Не публикуем сообщения с длинными числовыми последовательностями.
  if (/\d{4,}/.test(text)) return null;

  return text;
}

function validCategory(value) {
  const categories = [
    "infrastructure",
    "weather",
    "roads",
    "public_notice",
    "other"
  ];

  return categories.includes(value) ? value : "other";
}

async function requireAdmin(request, env) {
  const supplied = request.headers.get("X-Admin-Secret");
  return Boolean(env.ADMIN_SECRET && supplied === env.ADMIN_SECRET);
}

async function handleWebhook(request, env) {
  const secret = request.headers.get(
    "X-Telegram-Bot-Api-Secret-Token"
  );

  if (!env.TELEGRAM_WEBHOOK_SECRET ||
      secret !== env.TELEGRAM_WEBHOOK_SECRET) {
    return response({ ok: false }, 401);
  }

  if (!env.RADAR_KV) {
    return response({ ok: false, error: "KV is not configured" }, 500);
  }

  const update = await request.json();
  const post = update.channel_post;

  // Принимаем только публикации из заданного канала.
  if (!post || !post.chat || !post.chat.id) {
    return response({ ok: true, ignored: true });
  }

  if (String(post.chat.id) !== String(env.CHANNEL_ID)) {
    return response({ ok: true, ignored: true });
  }

  const id = String(post.message_id);
  const pending = {
    id,
    receivedAt: new Date().toISOString(),
    hasText: Boolean(post.text || post.caption),
    hasMedia: Boolean(post.photo || post.video || post.document),
    status: "pending"
  };

  // Сохраняем только метаданные.
  // Исходный текст, медиа и координаты не сохраняются.
  await env.RADAR_KV.put(
    `pending:${id}`,
    JSON.stringify(pending),
    { expirationTtl: 604800 }
  );

  return response({ ok: true });
}

async function handlePending(request, env) {
  if (!await requireAdmin(request, env)) {
    return response({ ok: false, error: "Unauthorized" }, 401);
  }

  const listed = await env.RADAR_KV.list({ prefix: "pending:" });
  const items = [];

  for (const key of listed.keys) {
    const value = await env.RADAR_KV.get(key.name, "json");
    if (value) items.push(value);
  }

  items.sort((a, b) =>
    b.receivedAt.localeCompare(a.receivedAt)
  );

  return response({ ok: true, items });
}

async function handlePublish(request, env) {
  if (!await requireAdmin(request, env)) {
    return response({ ok: false, error: "Unauthorized" }, 401);
  }

  const body = await request.json();

  const sourceId = String(body.sourceId || "");
  const summary = cleanSummary(body.summary);
  const category = validCategory(body.category);

  if (!sourceId || !/^\d+$/.test(sourceId)) {
    return response({ ok: false, error: "Invalid sourceId" }, 400);
  }

  if (!summary) {
    return response({
      ok: false,
      error: "Summary rejected. Use a general, non-operational notice."
    }, 400);
  }

  const record = {
    id: crypto.randomUUID(),
    category,
    summary,
    publishedAt: new Date().toISOString(),
    source: "telegram",
    status: "published"
  };

  await env.RADAR_KV.put(
    `published:${record.id}`,
    JSON.stringify(record),
    { expirationTtl: 2592000 }
  );

  await env.RADAR_KV.delete(`pending:${sourceId}`);

  return response({ ok: true, item: record });
}

async function handlePublic(env) {
  if (!env.RADAR_KV) {
    return response({ ok: false, error: "Storage unavailable" }, 500);
  }

  const listed = await env.RADAR_KV.list({ prefix: "published:" });
  const items = [];

  for (const key of listed.keys) {
    const value = await env.RADAR_KV.get(key.name, "json");
    if (value) items.push(value);
  }

  items.sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );

  return response({
    ok: true,
    updatedAt: new Date().toISOString(),
    items: items.slice(0, 100)
  });
}

export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    try {
      if (request.method === "GET" && url.pathname === "/api/public") {
        const result = await handlePublic(env);
        return new Response(result.body, {
          status: result.status,
          headers: { ...Object.fromEntries(result.headers), ...headers }
        });
      }

      if (request.method === "POST" &&
          url.pathname === "/telegram/webhook") {
        const result = await handleWebhook(request, env);
        return new Response(result.body, {
          status: result.status,
          headers: { ...Object.fromEntries(result.headers), ...headers }
        });
      }

      if (request.method === "GET" &&
          url.pathname === "/api/admin/pending") {
        const result = await handlePending(request, env);
        return new Response(result.body, {
          status: result.status,
          headers: { ...Object.fromEntries(result.headers), ...headers }
        });
      }

      if (request.method === "POST" &&
          url.pathname === "/api/admin/publish") {
        const result = await handlePublish(request, env);
        return new Response(result.body, {
          status: result.status,
          headers: { ...Object.fromEntries(result.headers), ...headers }
        });
      }

      return response({ ok: false, error: "Not found" }, 404, headers);

    } catch (error) {
      console.error("Worker error:", error);
      return response({ ok: false, error: "Internal server error" }, 500, headers);
    }
  }
};
