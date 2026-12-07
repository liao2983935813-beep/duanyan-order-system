import { getDatabase } from "@netlify/database";

// One verified form event now performs both persistence and notification.
// Keeping persistence in the already-observed notification handler avoids
// relying on a second event function being scheduled independently.
function asText(value) {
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
    product: asText(item?.product || item?.name).trim(),
    quantity: Math.max(0, Number(item?.quantity) || 0),
    imageAlt: asText(item?.imageAlt || item?.image_alt).trim()
  })).filter((item) => item.product && item.quantity > 0);
}

async function persistOrder(event, data) {
  const parsed = parseOrder(data.order_items_json || data.order_data || data.order_json || data.order_items);
  const customer = parsed.customer && typeof parsed.customer === "object" ? parsed.customer : {};
  const items = normalizeItems(parsed.items || parsed.orderItems || data.items);
  const readableItems = items.length
    ? items.map((item) => `${item.product} × ${item.quantity}`).join("\n")
    : asText(data.order_items);

  if (!readableItems.trim()) {
    console.error("DUANYAN order storage skipped: no recognizable order items.");
    return;
  }

  const candidateDate = parsed.submittedAt || data.submitted_at || new Date().toISOString();
  const parsedDate = new Date(candidateDate);
  const submittedAt = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();
  const token = asText(parsed.submissionToken || data.submission_token || event?.id || "");
  const day = submittedAt.slice(0, 10).replaceAll("-", "");
  const suffix = (token || crypto.randomUUID()).replace(/[^a-zA-Z0-9]/g, "").slice(-8).toUpperCase();
  const orderNumber = `DY-${day}-${suffix || crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const db = getDatabase();
  await db.sql`
    INSERT INTO duanyan_orders
      (order_number, submitted_at, wechat_name, contact_name, phone, project_location,
       notes, order_items, order_items_json, netlify_submission_id)
    VALUES
      (${orderNumber}, ${submittedAt},
       ${asText(customer.wechatName || data.wechat_name)},
       ${asText(customer.contactName || data.contact_name)},
       ${asText(customer.phone || data.phone)},
       ${asText(customer.projectLocation || data.project_location)},
       ${asText(customer.notes || data.notes)},
       ${readableItems}, ${JSON.stringify(items)}, ${token || null})
    ON CONFLICT (netlify_submission_id) DO NOTHING
  `;
  console.log("DUANYAN order persistence completed.");
}

async function sendNotification(data) {
  const sendKey = Netlify.env.get("SERVERCHAN_SENDKEY");
  if (!sendKey) {
    console.log("DUANYAN notification skipped: notification key is not configured.");
    return;
  }
  const read = (key) => {
    const value = data[key];
    return value == null || value === "" ? "未填写" : asText(value);
  };
  const title = "【DUANYAN】收到新的客户采购订单";
  const desp = [
    "### 新订单提醒",
    `- 微信昵称：${read("wechat_name")}`,
    `- 联系人：${read("contact_name")}`,
    `- 联系电话：${read("phone")}`,
    `- 项目地点：${read("project_location")}`,
    "",
    "### 采购产品及数量",
    read("order_items"),
    "",
    "### 客户备注",
    read("notes"),
    "",
    "请登录 DUANYAN 订单管理后台查看并处理订单。"
  ].join("\n");

  const response = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(sendKey)}.send`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({ title, desp }).toString()
  });
  if (!response.ok) {
    console.error("DUANYAN notification failed with HTTP", response.status);
    return;
  }
  const result = await response.json().catch(() => null);
  if (!result || result.code !== 0) console.error("DUANYAN notification returned a non-success response.");
}

export default {
  async formSubmitted(event) {
    const data = event?.data ?? {};
    try {
      await persistOrder(event, data);
    } catch (error) {
      console.error("DUANYAN order persistence failed:", error?.message || String(error));
    }
    try {
      await sendNotification(data);
    } catch (error) {
      console.error("DUANYAN notification failed:", error?.message || String(error));
    }
  }
};
