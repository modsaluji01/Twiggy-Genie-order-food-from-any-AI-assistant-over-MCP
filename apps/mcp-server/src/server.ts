import { loadMcpConfig } from "./config.js";
import { createMcpHttpServer } from "./http.js";

const config = loadMcpConfig();
const httpServer = createMcpHttpServer(config);

// Export the http.Server for Vercel's Node.js runtime without binding a TCP port in serverless.
export default httpServer;

// Bind a TCP port when running standalone (local development, Docker, Render).
if (!process.env["VERCEL"]) {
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
}
