import { getDatabase } from "@netlify/database";
import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "duanyan_admin";
const encoder = new TextEncoder();

function secret() {
  return Netlify.env.get("DUANYAN_ADMIN_PASSWORD") || "";
}
function signature(value) {
  return createHmac("sha256", secret()).update(value).digest("hex");
}
function validCookie(request) {
  const raw = request.headers.get("cookie") || "";
  const token = raw.split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  if (!token) return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || Number(expires) < Date.now()) return false;
  const expected = signature(expires);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}
function authorized(request) {
  return validCookie(request);
}
export default async (request) => {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/api/admin/login") {
    const configured = secret();
    if (!configured) return json({ error: "后台密码尚未配置" }, 503);
    const body = await request.json().catch(() => ({}));
    const supplied = String(body.password || "");
    const a = Buffer.from(supplied);
    const b = Buffer.from(configured);
    const ok = a.length === b.length && timingSafeEqual(a, b);
    if (!ok) return json({ error: "密码不正确" }, 401);
    const expires = String(Date.now() + 8 * 60 * 60 * 1000);
    const value = expires + "." + signature(expires);
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=28800` });
  }
  if (request.method === "POST" && url.pathname === "/api/admin/logout") {
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0` });
  }
  if (!authorized(request)) return json({ error: "请先登录" }, 401);
  const db = getDatabase();
  if (request.method === "GET" && url.pathname === "/api/admin/orders") {
    const rows = await db.sql`
      SELECT id, order_number, submitted_at, wechat_name, contact_name, phone,
             project_location, notes, order_items, order_items_json, excel_synced_at
      FROM duanyan_orders ORDER BY submitted_at DESC LIMIT 300
    `;
    return json({ orders: rows });
  }
  if (request.method === "POST" && url.pathname === "/api/admin/orders/synced") {
    const body = await request.json().catch(() => ({}));
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 300) : [];
    if (!ids.length) return json({ error: "没有选择订单" }, 400);
    const values = db.sql.values(ids.map(id => [id]));
    await db.sql`UPDATE duanyan_orders SET excel_synced_at = NOW() WHERE id IN (SELECT column1 FROM ${values})`;
    return json({ ok: true, updated: ids.length });
  }
  return json({ error: "Not found" }, 404);
};

export const config = { path: "/api/admin/*" };
