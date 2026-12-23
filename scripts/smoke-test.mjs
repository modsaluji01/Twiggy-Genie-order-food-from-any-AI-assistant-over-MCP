import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * Reusable smoke test for both local and deployed Twiggy Genie instances.
 * Usage:
 *   API_URL=https://api.example.com MCP_URL=https://mcp.example.com/mcp [EVAL_SECRET=...] node scripts/smoke-test.mjs
 */
const apiUrl = (process.env.API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const mcpUrl = process.env.MCP_URL ?? "http://127.0.0.1:4100/mcp";
const evalSecret = process.env.EVAL_SECRET ?? "";

function assert(cond, msg) {
  if (!cond) throw new Error(`SMOKE TEST FAILED: ${msg}`);
}

async function jsonReq(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

const results = [];
const step = async (name, fn) => {
  await fn();
  results.push({ name, passed: true });
  console.log(`PASS: ${name}`);
};

await step("API /health", async () => {
  const r = await jsonReq("GET", "/health");
  assert(r.status === 200 && r.data?.status === "ok", `Expected 200 ok, got ${r.status}`);
});

let token = "";
await step("POST /api/eval/token", async () => {
  const r = await jsonReq("POST", "/api/eval/token", {
    headers: evalSecret ? { "x-eval-secret": evalSecret } : {},
    body: { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 1500 },
  });
  assert(r.status === 201 && typeof r.data?.token === "string", `Expected 201 token, got ${r.status}`);
  token = r.data.token;
});

await step("Restaurant search & R001 menu", async () => {
  const rest = await jsonReq("GET", "/api/restaurants?city=Bengaluru&isOpen=true&limit=5");
  assert(rest.status === 200 && rest.data?.restaurants?.length > 0, "No Bengaluru restaurants returned");
  const menu = await jsonReq("GET", "/api/restaurants/R001/menu?vegType=veg&limit=5");
  assert(menu.status === 200 && menu.data?.dishes?.length > 0, "No R001 veg dishes returned");
});

await step("TrustShield blocks nonveg for veg profile", async () => {
  const menu = await jsonReq("GET", "/api/restaurants/R001/menu?vegType=nonveg&limit=1");
  const dish = menu.data?.dishes?.[0];
  if (dish) {
    const blocked = await jsonReq("POST", "/api/cart/items", {
      token,
      body: { dishId: dish.externalId, quantity: 1 },
    });
    assert(blocked.status === 422 && blocked.data?.error === "DIET_VIOLATION", `Expected 422 DIET_VIOLATION, got ${blocked.status}`);
  }
});

let orderId = "";
await step("Cart -> Preview -> Place Order -> Track -> Cancel", async () => {
  const add = await jsonReq("POST", "/api/cart/items", { token, body: { dishId: "D0001", quantity: 1 } });
  assert(add.status === 201, `add_to_cart failed: ${add.status}`);

  const prev = await jsonReq("POST", "/api/orders/preview", { token, body: {} });
  assert(prev.status === 201 && prev.data?.preview?.confirmationId, "preview failed");

  const confirm = await jsonReq("POST", "/api/orders/confirm", {
    token,
    body: { confirmationId: prev.data.preview.confirmationId },
  });
  assert(confirm.status === 201 && confirm.data?.order?.status === "PLACED", "confirm failed");
  orderId = confirm.data.order.id;

  const track = await jsonReq("GET", `/api/orders/${orderId}`, { token });
  assert(track.status === 200 && track.data?.order?.status === "PLACED", "track failed");

  const cancel = await jsonReq("POST", `/api/orders/${orderId}/cancel`, {
    token,
    body: { reason: "Smoke test cleanup" },
  });
  assert(cancel.status === 200 && cancel.data?.order?.status === "CANCELLED", "cancel failed");
});

await step("Agent status endpoint", async () => {
  const status = await jsonReq("GET", "/api/agent/status", { token });
  assert(status.status === 200 && typeof status.data?.configured === "boolean", "agent status failed");
});

await step("Remote MCP /mcp connectivity & 8 tools", async () => {
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "twiggy-smoke-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    const listed = await client.listTools();
    assert(listed.tools.length === 8, `Expected 8 MCP tools, got ${listed.tools.length}`);
  } finally {
    await client.close();
  }
});

console.log(`\nSmoke test complete: ${results.length}/${results.length} passed.`);
