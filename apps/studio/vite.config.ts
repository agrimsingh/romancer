import react from "@vitejs/plugin-react";
import { createReadStream, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const repoRoot = resolve(__dirname, "../..");

function serveRoms(): Plugin {
  return {
    name: "serve-roms",
    configureServer(server) {
      server.middlewares.use("/roms", (req, res, next) => {
        const name = decodeURIComponent((req.url ?? "/").replace(/^\//, ""));
        if (!name || name.includes("..")) return next();
        const file = join(repoRoot, "roms", name);
        if (!existsSync(file)) return next();
        res.setHeader("Content-Type", "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveRoms()],
  server: {
    port: 5173,
    fs: {
      allow: [resolve(__dirname, "../..")],
    },
  },
  publicDir: "public",
});
