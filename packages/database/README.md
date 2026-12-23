# @twiggy/database

PostgreSQL database layer for Twiggy Genie (Phase 2).

## Tables (`migrations/001_initial_schema.sql`)

All tables use UUID primary keys, foreign keys, `TIMESTAMPTZ` timestamps, `CHECK` constraints, and targeted indexes:

- `users`
- `user_profiles`
- `user_addresses`
- `restaurants`
- `dishes`
- `carts`
- `cart_items`
- `orders`
- `order_items`
- `order_confirmations`
- `user_sessions` (stores SHA-256 refresh-token hashes only)
- `audit_logs`

## Commands

```bash
# Start local PostgreSQL 16 (requires Docker)
docker compose up -d postgres

# Apply SQL migrations
DATABASE_URL="postgresql://twiggy:twiggy_dev_password@127.0.0.1:5432/twiggy_genie" \
  npm run migrate --workspace @twiggy/database

# Seed official dataset (120 restaurants, 3,000 dishes)
DATABASE_URL="postgresql://twiggy:twiggy_dev_password@127.0.0.1:5432/twiggy_genie" \
  npm run seed --workspace @twiggy/database
```
