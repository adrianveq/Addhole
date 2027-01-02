import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"

function addholeSwPrecachePlugin(): Plugin {
  let outDir = "dist"
  return {
    name: "addhole-sw-precache",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const distDir = resolve(process.cwd(), outDir)
      const swPath = resolve(distDir, "sw.js")
      const assetsDir = resolve(distDir, "assets")
      if (!existsSync(swPath) || !existsSync(assetsDir)) return

      const assets = readdirSync(assetsDir)
        .filter((file) => /^(index|vendor-react|vendor-three)-.+\.(js|css)$/i.test(file))
        .sort()
        .map((file) => `/assets/${file}`)

      const hash = createHash("sha256")
        .update(assets.join("\n"))
        .digest("hex")
        .slice(0, 8)

      const cacheMarker = '/*__CACHE_NAME__*/ "addhole-v6"'
      const precacheMarker = "/*__PRECACHE_ASSETS__*/ []"
      const source = readFileSync(swPath, "utf8")
      if (!source.includes(cacheMarker) || !source.includes(precacheMarker)) {
        throw new Error("Missing SW precache markers in dist/sw.js")
      }
      const next = source
        .replace(cacheMarker, `"addhole-${hash}"`)
        .replace(precacheMarker, JSON.stringify(assets))
      writeFileSync(swPath, next, "utf8")
    },
  }
}

export default defineConfig({
  plugins: [react(), addholeSwPrecachePlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    open: true,
  },
  preview: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    target: "es2020",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return
          if (id.includes("manifold-3d")) return "vendor-manifold"
          if (id.includes("three-bvh-csg") || id.includes("three-mesh-bvh")) {
            return "vendor-three-bvh"
          }
          if (id.includes("three/examples/jsm") || id.includes("three\\examples\\jsm")) {
            return "vendor-three-addons"
          }
          if (id.includes("three")) return "vendor-three"
          if (id.includes("opentype.js") || id.includes("fflate")) {
            return "vendor-formats"
          }
          if (id.includes("react-dom") || id.includes("react")) {
            return "vendor-react"
          }
        },
      },
    },
  },
})
