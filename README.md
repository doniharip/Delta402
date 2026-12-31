# Delta402

Pay-on-change for [x402](https://docs.x402.org) APIs. **Check all you want. Pay only when something is new.**

A plain x402 API charges for every call, even when the data is the same. Delta402 sits in front of it:

- **Nothing changed:** `304`, free.
- **Something is new:** `402`, pay, then receive the new data.

## What's inside

| Part | For | Folder |
|---|---|---|
| Server SDK `delta402/server` | Sellers with an Express API | `sdk` |
| Client SDK `delta402/client` | Agents that buy data, with spending limits | `sdk` |
| MCP server `delta402-mcp` | AI assistants such as Claude | `mcp` |
| Demo site and docs | Everyone | `public`, `src` |

## Try the demo

You need Node.js 22.18 or newer.

```sh
npm install
npm run demo
```

Open http://127.0.0.1:4022 and press **Start demo**. If the page doesn't move, press **Turn on animation**: by default it follows your computer's motion setting. The demo runs in simulation mode, so signatures are checked but no money moves. The vulnerability data is made up.

The full docs are at http://127.0.0.1:4022/docs.

## Server SDK

```ts
import { payOnChange } from "delta402/server";

const price = payOnChange({
  secret: process.env.LABEL_SECRET!,        // at least 32 random characters
  key: (req) => String(req.params.id),      // versions are tracked per product
  fetchData: (id) => getProductPrice(id),
  changeOn: (d) => d.price,                 // only this decides what counts as "new"
  refreshEvery: "10m",
  staleAfter: "30m",
  storage: "data/versions.json",            // or `stateless: true` on serverless hosts
});

app.get("/price/:id", price.gate);          // 1. answer 304 if nothing changed
app.use(paymentMiddleware(routes, server)); // 2. plain x402
app.get("/price/:id", price.send);          // 3. send the data and its new label
```

**Keep that order.** Without step 2, the data goes out for free.

## Client SDK

```ts
import { privateKeyToAccount } from "viem/accounts";
import { Delta402Client, stateFile } from "delta402/client";

const client = new Delta402Client({
  ...stateFile("data/agent.json"),
  account: privateKeyToAccount(process.env.AGENT_KEY as `0x${string}`),
  maxPrice: "0.01",
  dailyLimit: "0.10",
});

const result = await client.get("https://api.example.com/price/42");
// result.status: "new", "unchanged", "unavailable", "refused", or "failed"
```

## MCP server

```json
{
  "mcpServers": {
    "delta402": {
      "command": "node",
      "args": ["/path/to/Delta402/mcp/src/index.ts"],
      "env": {
        "DELTA402_PRIVATE_KEY": "0x...",
        "DELTA402_ALLOWED_ORIGINS": "https://api.example.com"
      }
    }
  }
}
```

The assistant gets two tools, `get_paid_data` and `get_spending`. It can only pay the sellers you list, up to 0.01 USDC per purchase and 0.10 USDC per day unless you change that. Use a separate wallet, never your personal one.

## Install the packages

They are not on npm yet. `npm run pack` creates `delta402-0.1.0.tgz` and `delta402-mcp-0.1.0.tgz`, which you can install with `npm install <file>`.

## Host the site on Vercel

Import this repository at [vercel.com/new](https://vercel.com/new) and press Deploy. The build settings are in `vercel.json`, and no environment variables are needed.

The hosted demo always runs in simulation mode. It stores nothing on the server, so each visitor gets their own demo.

## Sample agent in the terminal

Start `npm run demo` or `npm run seller`, then:

```sh
npm run agent -- --lock path/to/package-lock.json --every 1h
```

Add `--once` to check a single time. The agent never pays more than `MAX_PRICE` per purchase or `DAILY_LIMIT` per day. Both are set in `.env`.

## Testnet mode

This uses test USDC on Base Sepolia and only works on your own computer.

1. Copy `.env.example` to `.env`, then fill in `MODE=testnet` and `SELLER_WALLET`.
2. Run `npm run wallet` to create the agent's wallet.
3. Send Base Sepolia USDC to the address it prints, from https://faucet.circle.com.
4. Run `npm run demo`.

A real payment on the test network has not been proven yet.

## Development

```sh
npm test               # all tests
npm run check          # type check
npm run build:vercel   # the build that Vercel runs
```
