-- Twiggy Genie — Phase 10 Group Ordering & Preference Memory

CREATE TABLE IF NOT EXISTS group_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE CHECK (LENGTH(TRIM(invite_code)) >= 6),
  restaurant_id UUID REFERENCES restaurants(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (LENGTH(TRIM(title)) > 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'LOCKED', 'ORDERED', 'CANCELLED')),
  final_order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_orders_host ON group_orders(host_user_id);
CREATE INDEX IF NOT EXISTS idx_group_orders_invite ON group_orders(invite_code);

CREATE TRIGGER trg_group_orders_updated_at
  BEFORE UPDATE ON group_orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS group_order_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_order_id UUID NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('host', 'member')),
  diet_snapshot TEXT NOT NULL CHECK (diet_snapshot IN ('veg', 'nonveg', 'jain', 'eggetarian')),
  allergens_snapshot TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_order_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_order_members(group_order_id);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_order_members(user_id);

CREATE TABLE IF NOT EXISTS group_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_order_id UUID NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  member_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id UUID NOT NULL REFERENCES dishes(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  unit_price INTEGER NOT NULL CHECK (unit_price > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_order_id, member_user_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_group_items_group ON group_order_items(group_order_id);

CREATE TRIGGER trg_group_items_updated_at
  BEFORE UPDATE ON group_order_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS user_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pref_key TEXT NOT NULL CHECK (LENGTH(TRIM(pref_key)) > 0 AND LENGTH(pref_key) <= 64),
  pref_value TEXT NOT NULL CHECK (LENGTH(TRIM(pref_value)) > 0 AND LENGTH(pref_value) <= 240),
  source TEXT NOT NULL DEFAULT 'explicit' CHECK (source IN ('explicit', 'order_history')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, pref_key)
);

CREATE INDEX IF NOT EXISTS idx_user_preferences_user ON user_preferences(user_id);

CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON user_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
