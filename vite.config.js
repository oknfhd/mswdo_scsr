const { resolve } = require("path");
const { defineConfig } = require("vite");

module.exports = defineConfig({
  // Required for Electron's `loadFile()` (file://) so built assets use relative paths.
  base: "./",
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        inputs: resolve(__dirname, "inputs.html")
      }
    }
  }
});

