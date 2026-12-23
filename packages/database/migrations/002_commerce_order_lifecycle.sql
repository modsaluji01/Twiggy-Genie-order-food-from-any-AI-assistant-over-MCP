-- Twiggy Genie — Phase 3 Commerce & Order Lifecycle Migration
-- Evolves orders table to the exact uppercase lifecycle:
--   PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED (+ CANCELLED)
-- Adds deterministic charge columns, transition timestamps, and order_events audit trail.

-- Drop Phase 2 status/total constraints cleanly before updating defaults & checks
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS chk_orders_total_matches;

-- Normalize any legacy rows if present
UPDATE orders SET status = CASE status
  WHEN 'pending_confirmation' THEN 'PLACED'
  WHEN 'confirmed' THEN 'ACCEPTED'
  WHEN 'preparing' THEN 'PREPARING'
  WHEN 'out_for_delivery' THEN 'OUT_FOR_DELIVERY'
  WHEN 'delivered' THEN 'DELIVERED'
  WHEN 'cancelled' THEN 'CANCELLED'
  ELSE status
END;

ALTER TABLE orders ALTER COLUMN status SET DEFAULT 'PLACED';

ALTER TABLE orders
  ADD CONSTRAINT orders_status_check CHECK (
    status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  );

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS tax_amount INTEGER NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  ADD COLUMN IF NOT EXISTS platform_fee INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
  ADD COLUMN IF NOT EXISTS delivery_distance_km NUMERIC(6,2) CHECK (delivery_distance_km IS NULL OR delivery_distance_km >= 0),
  ADD COLUMN IF NOT EXISTS travel_minutes INTEGER CHECK (travel_minutes IS NULL OR travel_minutes >= 0),
  ADD COLUMN IF NOT EXISTS prep_minutes INTEGER CHECK (prep_minutes IS NULL OR prep_minutes >= 0),
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS preparing_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS out_for_delivery_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE orders
  ADD CONSTRAINT chk_orders_total_matches
  CHECK (total_amount = subtotal + delivery_fee + tax_amount + platform_fee);

-- Optional search index for case-insensitive restaurant & dish lookups
CREATE INDEX IF NOT EXISTS idx_restaurants_name_lower ON restaurants(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_dishes_name_lower ON dishes(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

-- Order transition history (immutable event log per order)
CREATE TABLE IF NOT EXISTS order_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT CHECK (
    from_status IS NULL OR from_status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  to_status TEXT NOT NULL CHECK (
    to_status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order_created ON order_events(order_id, created_at ASC);
