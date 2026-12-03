import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import path from "node:path"

const root = import.meta.dirname

export default defineConfig({
  root,
  base: "/admin/",
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        editor: path.resolve(root, "editor.html"),
        public: path.resolve(root, "public.html"),
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
})
