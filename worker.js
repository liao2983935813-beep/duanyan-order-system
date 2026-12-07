const TENANT_ID = "duanyan";
const SESSION_COOKIE = "duanyan_admin";

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const entry = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return entry ? entry.slice(name.length + 1) : "";
}
function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function makeSession(secret) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })));
  return payload + "." + await sign(payload, secret);
}
async function validSession(request, secret) {
  const token = cookieValue(request, SESSION_COOKIE);
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !secret) return false;
  if (await sign(payload, secret) !== signature) return false;
  try { return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).exp > Date.now(); }
  catch { return false; }
}
function secureCookie(value, maxAge = 28800) {
  return SESSION_COOKIE + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + maxAge;
}
async function notifyServerChan(env, order, items) {
  if (!env.SERVERCHAN_SENDKEY) return;
  const itemText = items.map(x => x.product + " × " + x.quantity).join("\n");
  const title = "【DUANYAN】收到新的客户采购订单";
  const desp = [
    "### 新订单提醒",
    "- 订单号：" + order.id,
    "- 微信昵称：" + (order.customer.wechatName || "未填写"),
    "- 联系人：" + (order.customer.contactName || "未填写"),
    "- 联系电话：" + (order.customer.phone || "未填写"),
    "- 项目地点：" + (order.customer.projectLocation || "未填写"),
    "", "### 采购产品及数量", itemText,
    "", "### 客户备注", order.customer.notes || "未填写"
  ].join("\n");
  const response = await fetch("https://sctapi.ftqq.com/" + encodeURIComponent(env.SERVERCHAN_SENDKEY) + ".send", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({ title, desp })
  });
  if (!response.ok) console.error("ServerChan HTTP", response.status);
}
async function handleOrder(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok:false, error:"INVALID_JSON" }, 400); }
  const items = Array.isArray(body.items) ? body.items : [];
  const customer = body.customer || {};
  if (!items.length || items.length > 100) return json({ ok:false, error:"INVALID_ITEMS" }, 400);
  const normalized = [];
  for (const item of items) {
    const product = String(item.product || "").trim().slice(0, 200);
    const quantity = Number(item.quantity);
    if (!product || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      return json({ ok:false, error:"INVALID_ITEM" }, 400);
    }
    normalized.push({ product, quantity, imageAlt: String(item.imageAlt || "").slice(0, 300) });
  }
  const token = String(body.submissionToken || "").slice(0, 100);
  if (!token) return json({ ok:false, error:"MISSING_TOKEN" }, 400);
  const orderId = crypto.randomUUID();
  const now = new Date().toISOString();
  const order = {
    id: orderId,
    customer: {
      wechatName: String(customer.wechatName || "").slice(0, 150),
      contactName: String(customer.contactName || "").slice(0, 150),
      phone: String(customer.phone || "").slice(0, 80),
      projectLocation: String(customer.projectLocation || "").slice(0, 300),
      notes: String(customer.notes || "").slice(0, 2000)
    }
  };
  try {
    const existing = await env.DB.prepare("SELECT id FROM orders WHERE tenant_id = ? AND submission_token = ?")
      .bind(TENANT_ID, token).first();
    if (existing) return json({ ok:true, orderId:existing.id, duplicate:true });
    const statements = [
      env.DB.prepare(`INSERT INTO orders
        (id, tenant_id, source, submission_token, customer_wechat_name, customer_contact_name,
         customer_phone, project_location, customer_notes, raw_payload_json, status, created_at, updated_at)
        VALUES (?, ?, 'website', ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`)
        .bind(orderId, TENANT_ID, token, order.customer.wechatName, order.customer.contactName,
          order.customer.phone, order.customer.projectLocation, order.customer.notes,
          JSON.stringify(body).slice(0, 20000), now, now),
      ...normalized.map(item => env.DB.prepare(
        "INSERT INTO order_items (order_id, product_name, quantity, image_alt) VALUES (?, ?, ?, ?)"
      ).bind(orderId, item.product, item.quantity, item.imageAlt))
    ];
    await env.DB.batch(statements);
    try { await notifyServerChan(env, order, normalized); }
    catch (e) { console.error("ServerChan notification error", e); }
    return json({ ok:true, orderId });
  } catch (e) {
    console.error("Order save failed", e);
    return json({ ok:false, error:"ORDER_SAVE_FAILED" }, 500);
  }
}
async function adminApi(request, env, url) {
  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    if (!env.DUANYAN_ADMIN_PASSWORD || !env.DUANYAN_SESSION_SECRET) return json({ ok:false, error:"ADMIN_SECRETS_NOT_CONFIGURED" }, 503);
    let body; try { body = await request.json(); } catch { return json({ ok:false }, 400); }
    if (String(body.password || "") !== env.DUANYAN_ADMIN_PASSWORD) return json({ ok:false, error:"INVALID_PASSWORD" }, 401);
    const token = await makeSession(env.DUANYAN_SESSION_SECRET);
    return json({ ok:true }, 200, { "Set-Cookie":secureCookie(token), "Cache-Control":"no-store" });
  }
  if (url.pathname === "/api/admin/logout" && request.method === "POST") {
    return json({ ok:true }, 200, { "Set-Cookie":secureCookie("", 0) });
  }
  if (!await validSession(request, env.DUANYAN_SESSION_SECRET)) return json({ ok:false, error:"UNAUTHORIZED" }, 401);
  if (url.pathname === "/api/admin/orders" && request.method === "GET") {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
    const result = await env.DB.prepare(`SELECT o.*, COUNT(i.id) AS item_count
      FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
      WHERE o.tenant_id = ? GROUP BY o.id ORDER BY o.created_at DESC LIMIT ?`)
      .bind(TENANT_ID, limit).all();
    return json({ ok:true, orders:result.results || [] }, 200, { "Cache-Control":"no-store" });
  }
  const match = url.pathname.match(/^\/api\/admin\/orders\/([a-f0-9-]+)$/i);
  if (match && request.method === "GET") {
    const order = await env.DB.prepare("SELECT * FROM orders WHERE tenant_id = ? AND id = ?")
      .bind(TENANT_ID, match[1]).first();
    if (!order) return json({ ok:false, error:"NOT_FOUND" }, 404);
    const items = await env.DB.prepare("SELECT product_name AS product, quantity, image_alt AS imageAlt FROM order_items WHERE order_id = ?")
      .bind(order.id).all();
    return json({ ok:true, order, items:items.results || [] }, 200, { "Cache-Control":"no-store" });
  }
  return json({ ok:false, error:"NOT_FOUND" }, 404);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok:true, service:"duanyan-order-system", databaseConfigured:Boolean(env.DB) });
    }
    if (url.pathname === "/api/orders" && request.method === "POST") {
      if (!env.DB) return json({ ok:false, error:"DATABASE_NOT_CONFIGURED" }, 503);
      return handleOrder(request, env);
    }
    if (url.pathname.startsWith("/api/admin/")) {
      if (!env.DB) return json({ ok:false, error:"DATABASE_NOT_CONFIGURED" }, 503);
      return adminApi(request, env, url);
    }
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Assets unavailable", { status:503 });
  }
};
