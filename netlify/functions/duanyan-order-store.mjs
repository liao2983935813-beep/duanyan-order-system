import { getDatabase } from "@netlify/database";

export default {
  async formSubmitted(event) {
    const data = event?.data ?? {};
    const read = (key) => {
      const value = data[key];
      if (Array.isArray(value)) return value.join(", ");
      return value == null ? "" : String(value);
    };
    const orderNumber = "DY" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14) + "-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    try {
      const db = getDatabase();
      await db.sql`INSERT INTO duanyan_orders
        (order_number, wechat_name, contact_name, phone, project_location, notes, order_items, netlify_submission_id)
        VALUES (${orderNumber}, ${read("wechat_name")}, ${read("contact_name")}, ${read("phone")}, ${read("project_location")}, ${read("notes")}, ${read("order_items")}, ${event?.id ?? null})
        ON CONFLICT (order_number) DO NOTHING`;
    } catch (error) {
      console.error("DUANYAN order persistence failed", error);
      throw error;
    }
  }
};
