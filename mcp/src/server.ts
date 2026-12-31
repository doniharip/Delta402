import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatUsdc, type Delta402Client, type Result } from "../../sdk/src/client.ts";

/** "https://a.com, http://127.0.0.1:4021" becomes a set of origins. */
export function parseOrigins(list: string): Set<string> {
  return new Set(list.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const url = URL.parse(s);
    if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`"${s}" is not a valid origin.`);
    return url.origin;
  }));
}

/** MCP server with two tools: get paid data, and see what has been spent. */
export function createServer(client: Delta402Client, origins: ReadonlySet<string>, dailyLimit: string): McpServer {
  const server = new McpServer({ name: "delta402", version: "0.1.0" });

  server.registerTool(
    "get_paid_data",
    {
      title: "Get paid data",
      description:
        "Gets data from a paid x402 API with GET. It pays only when the data has changed since the last " +
        "purchase; checking unchanged data is free on APIs that use Delta402. Payments are automatic, within " +
        `the user's limits. Allowed sellers: ${[...origins].join(", ")}.`,
      inputSchema: { url: z.string().describe("Full address of the API endpoint") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ url }) => {
      const target = URL.parse(url);
      if (!target || !origins.has(target.origin)) {
        return answer({ status: "refused", message: "This seller is not in DELTA402_ALLOWED_ORIGINS. Only the user can add it." });
      }
      return answer(await client.get(target));
    },
  );

  server.registerTool(
    "get_spending",
    {
      title: "Get spending",
      description: "Shows how much USDC was spent today, the daily limit, and which addresses have saved data. Free.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => {
      const { day, spent, pending, saved } = client.state;
      const today = day === new Date().toISOString().slice(0, 10);
      return text({
        spent_today_usdc: today ? formatUsdc(BigInt(spent)) : "0.00",
        unconfirmed_usdc: today ? formatUsdc(BigInt(pending)) : "0.00",
        daily_limit_usdc: dailyLimit,
        saved_addresses: Object.keys(saved),
      });
    },
  );

  return server;
}

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  isError,
});

function answer(r: Result) {
  if (r.status === "unchanged") return text({ status: r.status, paid_usdc: "0.00", data: r.data });
  if (r.status === "new") {
    return text({ status: r.status, paid_usdc: formatUsdc(r.price), transaction: r.transaction, data: r.data });
  }
  return text(r, true);
}
