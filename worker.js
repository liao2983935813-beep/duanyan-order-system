/**
 * DUANYAN Cloudflare Worker
 *
 * Static catalogue is served through the ASSETS binding.
 * API routes are intentionally staged: order persistence and admin routes
 * must be completed and tested against the D1 schema before production use.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({
        ok: true,
        service: "duanyan-order-system",
        databaseConfigured: Boolean(env.DB),
        version: "cloudflare-migration"
      });
    }

    // Do not accept customer orders until the D1-backed handler is installed.
    if (url.pathname.startsWith("/api/")) {
      return Response.json(
        { ok: false, error: "API_NOT_READY", message: "订单服务尚未启用，请稍后再试。" },
        { status: 503 }
      );
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("DUANYAN assets binding is not configured.", { status: 503 });
  }
};
