import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  root: "page",
  envDir: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: null,
      includeAssets: ["icons/favicon.png"],
      manifest: {
        name: "ToDo",
        short_name: "ToDo",
        description: "A simple, free task manager and Microsoft To Do replacement.",
        id: "/",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f3f2f1",
        theme_color: "#2564cf",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          {
            name: "My Day",
            short_name: "My Day",
            url: "/?view=my-day",
            icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
          },
          {
            name: "New task",
            short_name: "New task",
            url: "/?newTask=1",
            icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
          },
        ],
      },
      workbox: {
        navigateFallback: "index.html",
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ["**/*.{js,css,html,png,jpeg,svg,woff2}"],
        cleanupOutdatedCaches: true,
        importScripts: ["offline-sync.js"],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./page/src", import.meta.url)),
    },
  },
  build: {
    outDir: "../dist/page",
    emptyOutDir: true,
  },
});
