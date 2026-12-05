import { getDatabase } from "@netlify/database";

function text(value) {
  if (Array.isArray(value)) return value.join(", ");
  return value == null ? "" : String(value);
}

function parseOrder(raw) {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function normalizeItems(value) {
  const source = Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : [];
  return source.map((item) => ({
    product: text(item?.product || item?.name).trim(),
    quantity: Math.max(0, Number(item?.quantity) || 0),
    imageAlt: text(item?.imageAlt || item?.image_alt).trim()
  })).filter((item) => item.product && item.quantity > 0);
}

export default {
  async formSubmitted(event) {
    const data = event?.data ?? {};
    const parsed = parseOrder(data.order_items || data.order_data || data.order_json);
    const customer = parsed.customer && typeof parsed.customer === "object" ? parsed.customer : {};
    const items = normalizeItems(parsed.items || parsed.orderItems || data.items);
    const fallbackText = text(data.order_items);
    const readableItems = items.length
      ? items.map((item) => `${item.product} × ${item.quantity}`).join("\\n")
      : fallbackText;

    if (!items.length && !readableItems.trim()) {
      console.error("DUANYAN order storage skipped: no recognizable order items.");
      return;
    }

    const submittedAt = parsed.submittedAt || data.submitted_at || new Date().toISOString();
    const token = text(parsed.submissionToken || data.submission_token || event?.id || "");
    const day = new Date(submittedAt).toISOString().slice(0, 10).replaceAll("-", "");
    const orderNumber = `DY-${day}-${(token || crypto.randomUUID()).replace(/[^a-zA-Z0-9]/g, "").slice(-8).toUpperCase()}`;

    const db = getDatabase();
    await db.sql`
      INSERT INTO duanyan_orders
        (order_number, submitted_at, wechat_name, contact_name, phone, project_location,
         notes, order_items, order_items_json, netlify_submission_id)
      VALUES
        (${orderNumber},
         ${submittedAt},
         ${text(customer.wechatName || data.wechat_name)},
         ${text(customer.contactName || data.contact_name)},
         ${text(customer.phone || data.phone)},
         ${text(customer.projectLocation || data.project_location)},
         ${text(customer.notes || data.notes)},
         ${readableItems},
         ${JSON.stringify(items)},
         ${token || null})
      ON CONFLICT (netlify_submission_id) DO NOTHING
    `;
  }
};
