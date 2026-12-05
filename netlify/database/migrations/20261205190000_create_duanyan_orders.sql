CREATE TABLE IF NOT EXISTS duanyan_orders (
  id BIGSERIAL PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  wechat_name TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  project_location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  order_items TEXT NOT NULL DEFAULT '',
  order_items_json TEXT NOT NULL DEFAULT '[]',
  netlify_submission_id TEXT UNIQUE,
  excel_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE duanyan_orders
  ADD COLUMN IF NOT EXISTS order_items_json TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS duanyan_orders_submitted_at_idx
  ON duanyan_orders (submitted_at DESC);
