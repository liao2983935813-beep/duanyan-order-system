ALTER TABLE duanyan_orders ADD COLUMN IF NOT EXISTS order_items_json TEXT NOT NULL DEFAULT '[]';
