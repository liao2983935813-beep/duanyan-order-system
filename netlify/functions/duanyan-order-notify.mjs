// DUANYAN Netlify Forms event notification
// Triggered only after Netlify verifies a form submission.
export default {
  async formSubmitted(event) {
    const sendKey = Netlify.env.get("SERVERCHAN_SENDKEY");
    if (!sendKey) {
      console.error("DUANYAN notification: SERVERCHAN_SENDKEY is not configured.");
      return;
    }

    const data = event?.data ?? {};
    const read = (key) => {
      const value = data[key];
      if (Array.isArray(value)) return value.join(", ");
      return value == null || value === "" ? "未填写" : String(value);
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
      "请登录 Netlify 后台的 Forms → duanyan-orders 查看并处理订单。"
    ].join("\n");

    const response = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(sendKey)}.send`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ title, desp }).toString()
    });

    if (!response.ok) {
      console.error("DUANYAN ServerChan notification failed with HTTP", response.status);
      return;
    }
    const result = await response.json().catch(() => null);
    if (!result || result.code !== 0) {
      console.error("DUANYAN ServerChan returned a non-success response.");
    }
  }
};
