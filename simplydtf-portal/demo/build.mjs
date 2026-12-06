// Builds the browser-only test version into demo/dist (index.html + app.js + app.css + pdf worker).
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "demo/dist");
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, "demo/DemoApp.tsx")],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2022",
  jsx: "automatic",
  charset: "ascii",
  outfile: path.join(out, "app.js"),
  tsconfig: path.join(root, "tsconfig.json"),
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_SUPABASE_URL": '""',
    "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '""',
  },
  logLevel: "warning",
});

const cssIn = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const css = await postcss([tailwind({ base: root })]).process(cssIn, { from: path.join(root, "src/app/globals.css") });
writeFileSync(path.join(out, "app.css"), css.css);

// Re-emit the pdf.js worker through esbuild: it escapes raw control bytes
// that some static hosts refuse.
const require = createRequire(import.meta.url);
await build({
  entryPoints: [require.resolve("pdfjs-dist/build/pdf.worker.mjs")],
  bundle: true,
  format: "esm",
  minify: true,
  charset: "ascii",
  outfile: path.join(out, "pdf.worker.min.mjs"),
  logLevel: "warning",
});

writeFileSync(
  path.join(out, "index.html"),
  `<title>Simply DTF Ordering</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="app.css">
<style>html{color-scheme:light}body{background:#fafafa;color:#18181b;overflow-x:clip}#boot{padding:24px max(5vw,16px);font:16px system-ui}.mail h1{font-size:20px;font-weight:700;margin:0 0 16px}.mail h3{font-size:15px;font-weight:700;margin:16px 0 4px}.mail p{margin:8px 0}.mail a{color:#e11d48;text-decoration:underline}.mail th,.mail td{padding:4px 6px}</style>
<div id="root"><p id="boot">Loading the Simply DTF test version…</p></div>
<script type="module" src="app.js"></script>
`,
);
// Any raw control bytes left (inside regex/template literals) become \xNN escapes —
// identical meaning in JS strings and regexes.
for (const f of ["app.js", "pdf.worker.min.mjs"]) {
  const file = path.join(out, f);
  const src = readFileSync(file, "utf8");
  writeFileSync(file, src.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0")));
}
console.log("demo built →", out);
