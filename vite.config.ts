import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

// Bridges two problems between Lovable's forced Cloudflare Nitro preset
// and TanStack Start's SPA prerender preview server:
//
// 1. Filename: nitro emits `dist/server/index.mjs`, but tanstack's preview
//    server imports `dist/server/index.js`.
// 2. Runtime: the Cloudflare-Module handler dereferences `env.ASSETS` in
//    `fetch`, and the preview server invokes `fetch(req)` with no `env`,
//    crashing SSR with `Cannot read properties of undefined (reading 'ASSETS')`.
//
// Both are patched post-nitro-build, before the tanstack post-build plugin
// runs prerender.
function aliasServerBuild(): Plugin {
  return {
    name: "lovable:alias-server-build",
    apply: "build",
    buildApp: {
      order: "post",
      async handler() {
        const root = process.cwd();
        const src = resolve(root, "dist/server/index.mjs");
        const dst = resolve(root, "dist/server/index.js");
        if (!existsSync(src)) return;
        let code = readFileSync(src, "utf8");
        // Guard the missing Cloudflare `env` during Node prerender.
        code = code.replace(
          /fetch\(cfRequest,\s*env,\s*context,\s*url\)\s*\{/,
          "fetch(cfRequest, env = {}, context = {}, url) {",
        );
        // Guard the `req.ip` setter (Node Request has `ip` as a getter only).
        code = code.replace(
          /req\.ip = cfReq\.headers\.get\("cf-connecting-ip"\) \|\| void 0;/,
          'try { req.ip = cfReq.headers.get("cf-connecting-ip") || void 0; } catch {}',
        );
        writeFileSync(src, code);
        if (!existsSync(dst)) copyFileSync(src, dst);
      },
    },
  };
}

// Copies the prerendered SPA shell to `dist/client/index.html` so any
// static host (Netlify, GitHub Pages, plain S3) can serve it without a
// custom fallback rule.
function spaShellAsIndex(): Plugin {
  return {
    name: "lovable:spa-shell-as-index",
    apply: "build",
    enforce: "post",
    buildApp: {
      order: "post",
      async handler() {
        const shell = resolve(process.cwd(), "dist/client/_shell.html");
        const index = resolve(process.cwd(), "dist/client/index.html");
        if (existsSync(shell) && !existsSync(index)) {
          copyFileSync(shell, index);
        }
      },
    },
  };
}

export default defineConfig({
  plugins: [aliasServerBuild(), spaShellAsIndex()],
  tanstackStart: {
    server: { entry: "index" },
    spa: { enabled: true },
    prerender: { failOnError: false },
  },
});

