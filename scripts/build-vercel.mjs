// Menyusun situs dalam format Build Output API milik Vercel: halaman statis dan satu fungsi.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const KELUAR = ".vercel/output";
const FUNGSI = `${KELUAR}/functions/api/session.func`;
const tulis = (path, isi) => writeFileSync(path, JSON.stringify(isi, null, 2));

rmSync(KELUAR, { recursive: true, force: true });
mkdirSync(FUNGSI, { recursive: true });
cpSync("public", `${KELUAR}/static`, { recursive: true });

await build({
  entryPoints: ["src/dasbor/vercel.ts"],
  outfile: `${FUNGSI}/index.js`,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  footer: { js: "module.exports = module.exports.default;" },
  logLevel: "warning",
});
tulis(`${FUNGSI}/package.json`, { type: "commonjs" });
tulis(`${FUNGSI}/.vc-config.json`, {
  runtime: "nodejs24.x", handler: "index.js", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 10,
});
tulis(`${KELUAR}/config.json`, {
  version: 3,
  routes: [
    { src: "^/docs/?$", dest: "/docs.html" },
    { src: "^/api/status$", dest: "/api/session" },
    { handle: "filesystem" },
  ],
});
console.log(`Built ${KELUAR}`);
