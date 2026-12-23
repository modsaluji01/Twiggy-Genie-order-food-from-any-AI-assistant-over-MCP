import { loadMcpConfig } from "./config.js";
import { createMcpHttpServer } from "./http.js";

const config = loadMcpConfig();
const httpServer = createMcpHttpServer(config);

function shutdown(signal: string): void {
  console.log(`[twiggy-mcp] Received ${signal}, shutting down...`);
  httpServer.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

httpServer.listen(config.port, config.host, () => {
  console.log(
    `[twiggy-mcp] Streamable HTTP MCP server listening on http://${config.host}:${config.port}/mcp (API: ${config.commerceApiBaseUrl})`,
  );
});
