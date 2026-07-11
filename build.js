const esbuild = require("esbuild");

esbuild.build({
  entryPoints: ["src/editor.js"],
  bundle: true,
  outfile: "dist/editor.bundle.js",
  format: "iife",
  globalName: "EditorBundle",
  minify: true,
  sourcemap: false,
  target: ["chrome100", "firefox100", "safari15"],
  loader: { ".css": "css" },
}).then(() => {
  console.log("✔ built dist/editor.bundle.js + dist/editor.bundle.css");
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
