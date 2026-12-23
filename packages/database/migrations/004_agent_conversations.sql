-- Twiggy Genie — Phase 5 Context-Aware Agent Conversations & Messages
-- Strictly isolated per authenticated user_id.

CREATE TABLE IF NOT EXISTS agent_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  selected_restaurant_id TEXT,
  selected_restaurant_name TEXT,
  selected_restaurant_city TEXT,
  discussed_dishes JSONB NOT NULL DEFAULT '[]'::JSONB,
  last_recommendations JSONB NOT NULL DEFAULT '[]'::JSONB,
  active_preferences JSONB NOT NULL DEFAULT '{}'::JSONB,
  pending_confirmation JSONB,
  pending_confirmation_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_conversations_user_updated
  ON agent_conversations(user_id, updated_at DESC);

CREATE TRIGGER trg_agent_conversations_updated_at
  BEFORE UPDATE ON agent_conversations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS agent_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content TEXT NOT NULL,
  intent TEXT,
  tool_traces JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_messages_conversation_created
  ON agent_messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_agent_messages_user_id
  ON agent_messages(user_id);
