import { createHmac, timingSafeEqual } from "node:crypto";
import { getDatabase } from "@netlify/database";
const COOKIE = "duanyan_admin";
const MAX_AGE = 8 * 60 * 60;
function secret() {
  const value = Netlify.env.get("DUANYAN_ADMIN_PASSWORD");
  if (!value) throw new Error("DUANYAN_ADMIN_PASSWORD is not configured");
  return value;
}
function sign(value) { return createHmac("sha256", secret()).update(value).digest("base64url"); }
function validCookie(req) {
  const raw = (req.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  if (!raw) return false;
  let token;
  try { token = decodeURIComponent(raw.slice(COOKIE.length + 1)); } catch { return false; }
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const a = Buffer.from(signature), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); return Number.isFinite(data.exp) && data.exp > Date.now(); } catch { return false; }
}
function cookieHeader(value, maxAge) { return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`; }
function json(data, status = 200, headers = {}) { return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } }); }
export default async (req) => {
  const url = new URL(req.url);
  const path = "/" + url.pathname.split("/").filter(Boolean).join("/");
  if (req.method === "POST" && path === "/api/admin/login") {
    let body; try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const supplied = String(body?.password ?? ""), expected = secret();
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return json({ error: "密码不正确" }, 401);
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
    return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(payload + "." + sign(payload), MAX_AGE) });
  }
  if (req.method === "POST" && path === "/api/admin/logout") return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("", 0) });
  if (!validCookie(req)) return json({ error: "请先登录" }, 401);
  if (req.method === "GET" && path === "/api/admin/orders") {
    try {
      const db = getDatabase();
      const pending = url.searchParams.get("pending") === "1";
      const latest = url.searchParams.get("latest") === "1";
      const afterId = Math.max(0, Number(url.searchParams.get("after_id") || 0) || 0);
      const rows = pending
        ? await db.sql`SELECT id, order_number, submitted_at, wechat_name, contact_name, phone, project_location, notes, order_items, order_items_json, excel_synced_at FROM duanyan_orders WHERE excel_synced_at IS NULL ORDER BY id ASC LIMIT 500`
        : latest
          ? await db.sql`SELECT id, order_number, submitted_at, wechat_name, contact_name, phone, project_location, notes, order_items, order_items_json, excel_synced_at FROM duanyan_orders ORDER BY id DESC LIMIT 500`
          : await db.sql`SELECT id, order_number, submitted_at, wechat_name, contact_name, phone, project_location, notes, order_items, order_items_json, excel_synced_at FROM duanyan_orders WHERE id > ${afterId} ORDER BY id ASC LIMIT 500`;
      return json({ orders: rows });
    } catch (error) { console.error("DUANYAN admin orders query failed", error); return json({ error: "订单数据库暂不可用" }, 503); }
  }
  if (req.method === "POST" && path === "/api/admin/orders/synced") {
    let body;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))] : [];
    if (!ids.length || ids.length > 500) return json({ error: "订单编号列表无效" }, 400);
    try {
      const db = getDatabase();
      for (const id of ids) await db.sql`UPDATE duanyan_orders SET excel_synced_at = NOW() WHERE id = ${id}`;
      return json({ ok: true, updated: ids.length });
    } catch (error) { console.error("DUANYAN sync status update failed", error); return json({ error: "同步状态更新失败" }, 503); }
  }
  return json({ error: "Not found" }, 404);
};
export const config = { path: "/api/admin/*", rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 60 } };
