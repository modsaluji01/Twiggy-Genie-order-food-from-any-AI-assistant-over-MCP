-- Twiggy Genie — Phase 6 TrustShield High-Value Order Approval (> INR 2,000)

ALTER TABLE order_confirmations
  ADD COLUMN IF NOT EXISTS requires_high_value_approval BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS high_value_approved_at TIMESTAMPTZ;
