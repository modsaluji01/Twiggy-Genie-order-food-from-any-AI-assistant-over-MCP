-- Twiggy Genie — Phase 4 Order Confirmation Handshake Migration
-- Allows preview_order to persist a short-lived, tamper-evident confirmation record
-- BEFORE the order row is created, and bind it atomically upon place_order.

ALTER TABLE order_confirmations ALTER COLUMN order_id DROP NOT NULL;

ALTER TABLE order_confirmations
  ADD COLUMN IF NOT EXISTS cart_id UUID REFERENCES carts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS delivery_address_id UUID REFERENCES user_addresses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cart_snapshot_hash TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expected_subtotal INTEGER NOT NULL DEFAULT 0 CHECK (expected_subtotal >= 0),
  ADD COLUMN IF NOT EXISTS expected_delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK (expected_delivery_fee >= 0),
  ADD COLUMN IF NOT EXISTS expected_tax_amount INTEGER NOT NULL DEFAULT 0 CHECK (expected_tax_amount >= 0),
  ADD COLUMN IF NOT EXISTS expected_platform_fee INTEGER NOT NULL DEFAULT 0 CHECK (expected_platform_fee >= 0),
  ADD COLUMN IF NOT EXISTS expected_total INTEGER NOT NULL DEFAULT 0 CHECK (expected_total >= 0),
  ADD COLUMN IF NOT EXISTS expected_eta_minutes INTEGER CHECK (expected_eta_minutes IS NULL OR expected_eta_minutes > 0),
  ADD COLUMN IF NOT EXISTS expected_distance_km NUMERIC(6,2) CHECK (expected_distance_km IS NULL OR expected_distance_km >= 0),
  ADD COLUMN IF NOT EXISTS expected_prep_minutes INTEGER CHECK (expected_prep_minutes IS NULL OR expected_prep_minutes > 0),
  ADD COLUMN IF NOT EXISTS expected_travel_minutes INTEGER CHECK (expected_travel_minutes IS NULL OR expected_travel_minutes >= 0);

CREATE INDEX IF NOT EXISTS idx_order_confirmations_cart_id ON order_confirmations(cart_id);
CREATE INDEX IF NOT EXISTS idx_order_confirmations_status_expires ON order_confirmations(status, expires_at);
