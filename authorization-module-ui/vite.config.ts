import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import type { Plugin } from "vite"
import react from "@vitejs/plugin-react"
import * as path from "node:path"
import { defineConfig } from "vitest/config"
import packageJson from "./package.json" with { type: "json" }
// import { patchCssModules } from 'vite-css-modules'

// https://vitejs.dev/config/
// Serve the installed MSW worker only in mock development; no worker is
// copied to public/ or included in production output.
const mockWorker = (): Plugin => ({
  name: "mock-api-worker",
  apply: "serve",
  async configureServer(server) {
    if (server.config.mode !== "mock") return
    const require = createRequire(import.meta.url)
    const source = await readFile(
      require.resolve("msw/mockServiceWorker.js"),
      "utf8",
    )
    server.middlewares.use("/mockServiceWorker.js", (_request, response) => {
      response.setHeader("Content-Type", "application/javascript")
      response.setHeader("Cache-Control", "no-cache")
      response.end(source)
    })
  },
})

export default defineConfig({
  plugins: [
    react(),
    mockWorker(),
    //    patchCssModules({
    //   generateSourceTypes: true,
    // declarationMap: true,
    //   })
  ],

  server: {
    open: true,
    proxy: {
      "/auth": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },

  test: {
    root: import.meta.dirname,
    name: packageJson.name,
    environment: "jsdom",

    typecheck: {
      enabled: true,
      tsconfig: path.join(import.meta.dirname, "tsconfig.json"),
    },

    globals: true,
    watch: false,
    setupFiles: ["./src/setupTests.ts"],
  },
})
