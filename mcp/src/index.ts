#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { privateKeyToAccount } from "viem/accounts";
import { Delta402Client, stateFile } from "../../sdk/src/client.ts";
import { createServer, parseOrigins } from "./server.ts";

const env = (name: string) => process.env[name]?.trim() || undefined;

function required(name: string, valid: (value: string) => boolean, hint: string): string {
  const value = env(name);
  // The value itself is never printed, because one of them is a private key.
  if (!value || !valid(value)) throw new Error(`${name} is missing or invalid. ${hint}`);
  return value;
}

try {
  const key = required(
    "DELTA402_PRIVATE_KEY", (v) => /^0x[0-9a-fA-F]{64}$/.test(v),
    "Use the key of a separate wallet that holds only what you are willing to spend.",
  );
  const origins = parseOrigins(required(
    "DELTA402_ALLOWED_ORIGINS", () => true,
    'List the sellers the agent may pay, for example "https://api.example.com".',
  ));
  const network = env("DELTA402_NETWORK");
  if (network && !/^eip155:\d+$/.test(network)) throw new Error('DELTA402_NETWORK must look like "eip155:84532".');

  const client = new Delta402Client({
    ...stateFile(env("DELTA402_STATE_FILE") ?? join(homedir(), ".delta402", "mcp-state.json")),
    account: privateKeyToAccount(key as `0x${string}`),
    maxPrice: env("DELTA402_MAX_PRICE") ?? "0.01",
    dailyLimit: env("DELTA402_DAILY_LIMIT") ?? "0.10",
    network: network as `eip155:${number}` | undefined,
    asset: env("DELTA402_ASSET"),
  });
  await createServer(client, origins, env("DELTA402_DAILY_LIMIT") ?? "0.10").connect(new StdioServerTransport());
} catch (e) {
  // Standard output carries the MCP protocol, so messages go to standard error.
  console.error(`delta402-mcp: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
