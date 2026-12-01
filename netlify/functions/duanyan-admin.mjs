import { createHmac, timingSafeEqual } from "node:crypto";
import { getDatabase } from "@netlify/database";

const COOKIE = "duanyan_admin";
const MAX_AGE = 8 * 60 * 60;

function secret() {
  const value = Netlify.env.get("DUANYAN_ADMIN_PASSWORD");
  if (!value) throw new Error("DUANYAN_ADMIN_PASSWORD is not configured");
  return value;
}
function sign(value) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}
function validCookie(req) {
  const raw = (req.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  if (!raw) return false;
  const token = decodeURIComponent(raw.slice(COOKIE.length + 1));
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number.isFinite(data.exp) && data.exp > Date.now();
  } catch { return false; }
}
function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\\/+$/, "");
  if (req.method === "POST" && path === "/api/admin/login") {
    let body;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const supplied = String(body?.password ?? "");
    const expected = secret();
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    const ok = a.length === b.length && timingSafeEqual(a, b);
    if (!ok) return json({ error: "密码不正确" }, 401);
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
    const token = payload + "." + sign(payload);
    return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(token, MAX_AGE), "Cache-Control": "no-store" });
  }
  if (req.method === "POST" && path === "/api/admin/logout") {
    return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("", 0), "Cache-Control": "no-store" });
  }
  if (!validCookie(req)) return json({ error: "请先登录" }, 401, { "Cache-Control": "no-store" });
  if (req.method === "GET" && path === "/api/admin/orders") {
    try {
      const db = getDatabase();
      const rows = await db.sql`SELECT order_number, submitted_at, wechat_name, contact_name, phone, project_location, notes, order_items, excel_synced_at FROM duanyan_orders ORDER BY submitted_at DESC LIMIT 500`;
      return json({ orders: rows }, 200, { "Cache-Control": "no-store" });
    } catch (error) {
      console.error("DUANYAN admin orders query failed", error);
      return json({ error: "订单数据库暂不可用" }, 503, { "Cache-Control": "no-store" });
    }
  }
  return json({ error: "Not found" }, 404);
};

export const config = { path: "/api/admin/*" };
