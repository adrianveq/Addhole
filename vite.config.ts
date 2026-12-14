import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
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
