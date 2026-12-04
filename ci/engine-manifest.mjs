// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds and signs the manifest of an engine release (see docs/ENGINE-UPDATES.md).
// Usage: node ci/engine-manifest.mjs <outDir> <build> <llamaCppCommit>
// Env: ENGINE_SIGNING_KEY (Ed25519 private key, PEM). Writes <outDir>/manifest.json and manifest.sig.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [outDir, build, commit] = process.argv.slice(2);
const pkg = (p) => JSON.parse(readFileSync(p, "utf8"));
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const files = readdirSync(outDir).filter((f) => f.endsWith(".so") || f.endsWith(".gguf"));
const entry = (name) => ({ name, sha256: sha(join(outDir, name)), size: statSync(join(outDir, name)).size });

const htp = files.filter((f) => f.startsWith("libggml-htp-")).map(entry);
// librnllama.so (generic core) is loaded after the wrapper by llama.rn; ship it with every variant.
const common = files.includes("librnllama.so") ? [entry("librnllama.so")] : [];
const variants = {};
for (const f of files) {
  const m = /^librnllama_jni_(.+)\.so$/.exec(f);
  if (!m) continue;
  const core = `librnllama_${m[1]}.so`;
  if (!files.includes(core)) continue;
  variants[m[1]] = { files: [entry(f), entry(core), ...common, ...(m[1].includes("hexagon") ? htp : [])] };
}
if (Object.keys(variants).length === 0) throw new Error("no engine variants found");
const smoke = files.find((f) => f.endsWith(".gguf"));
const manifest = {
  format: "waidrin-engine",
  formatVersion: 1,
  build,
  llamaCppCommit: commit,
  llamaRn: pkg("node_modules/llama.rn/package.json").version,
  reactNative: pkg("node_modules/react-native/package.json").version,
  appVersion: pkg("app.json").expo.version,
  createdAt: new Date().toISOString(),
  variants,
  smokeModel: smoke ? entry(smoke) : null,
};
const bytes = Buffer.from(JSON.stringify(manifest, null, 1));
writeFileSync(join(outDir, "manifest.json"), bytes);
const key = createPrivateKey(process.env.ENGINE_SIGNING_KEY ?? "");
writeFileSync(join(outDir, "manifest.sig"), sign(null, bytes, key).toString("base64"));
console.log(JSON.stringify({ build, variants: Object.keys(variants), smoke: manifest.smokeModel?.name }, null, 1));
