import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { webCsp } from "./csp";
import { inlineStyles } from "./inline-styles";
import { ROBOTS, searchMetadata, SITEMAP } from "./search-metadata";
import { initialShell } from "./initial-shell";
const base = process.env.BASE_PATH || "/";
const sourceCommit =
  process.env.CHRONOSHIFT_SOURCE_COMMIT || process.env.GITHUB_SHA || "local";
if (
  process.env.CHRONOSHIFT_SOURCE_COMMIT &&
  !/^[a-f0-9]{40}$/.test(sourceCommit)
)
  throw new Error("CHRONOSHIFT_SOURCE_COMMIT must be a full source SHA");
if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base))
  throw new Error("BASE_PATH must be / or a path such as /ChronoShift/");
// Retain the HTML policy for offline shells and hosts without custom headers.
// Inject at build time so the development server can still use Vite's HMR.
const { html, styles } = await inlineStyles(
  await Bun.file("dist/index.html").text(),
  base,
);
const policy = webCsp(styles);
const shell = await initialShell();
const shellMarker = /<div id="root">\s*<!-- converter-shell -->\s*<\/div>/;
if (!shellMarker.test(html)) throw new Error("Missing initial shell marker");
const rendered = html.replace(
  shellMarker,
  () => `<div id="root" data-initial-shell="true">${shell}</div>`,
);
const canonicalShell = searchMetadata(rendered).replace(
  "<head>",
  `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}">\n    <meta name="referrer" content="no-referrer">`,
);
await Bun.write("dist/index.html", canonicalShell);
await Bun.write("dist/robots.txt", ROBOTS);
await Bun.write("dist/sitemap.xml", SITEMAP);
const headers = `/*
  Content-Security-Policy: ${policy}; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY

${base}assets/*
  Cache-Control: public, max-age=31536000, immutable
`;
await Bun.write("dist/_headers", headers);
async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : Promise.resolve([join(dir, e.name)]),
    ),
  );
  return nested.flat();
}
await Bun.write(
  "dist/release.json",
  JSON.stringify({ sourceCommit, base }, null, 2),
);
const assets = (await files("dist"))
  .filter(
    (p) =>
      ![
        "sw.js",
        "sw-template.js",
        "_headers",
        "_redirects",
        "robots.txt",
        "sitemap.xml",
      ].includes(p.slice(p.lastIndexOf("/") + 1)),
  )
  .sort();
const manifest = {
  id: base,
  name: "Time to Local",
  short_name: "Time to Local",
  description: "Convert times privately, even offline.",
  start_url: base,
  scope: base,
  display: "standalone",
  background_color: "#0a0a0b",
  theme_color: "#0a0a0b",
  icons: [
    {
      src: `${base}icon.svg`,
      sizes: "any",
      type: "image/svg+xml",
      purpose: "any",
    },
    ...[192, 512].map((size) => ({
      src: `${base}icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose: "any maskable",
    })),
  ],
  share_target: {
    action: `${base}share`,
    method: "POST",
    enctype: "multipart/form-data",
    params: { title: "title", text: "text", url: "url" },
  },
};
await Bun.write("dist/manifest.webmanifest", JSON.stringify(manifest, null, 2));
const hash = new Bun.CryptoHasher("sha256");
for (const p of assets) {
  hash.update(p);
  hash.update(await Bun.file(p).arrayBuffer());
}
hash.update(base);
hash.update(headers);
const template = await Bun.file("web/sw-template.js").text();
hash.update(template);
const version = hash.digest("hex").slice(0, 16);
const integrity = Object.fromEntries(
  await Promise.all(
    assets.map(async (p) => [
      base + p.slice(5),
      new Bun.CryptoHasher("sha256")
        .update(await Bun.file(p).arrayBuffer())
        .digest("hex"),
    ]),
  ),
);
await Bun.write(
  "dist/sw.js",
  template
    .replace("__VERSION__", version)
    .replace("__BASE__", JSON.stringify(base))
    .replace("__INTEGRITY__", JSON.stringify(integrity))
    .replace("__SHELL__", () => JSON.stringify(canonicalShell))
    .replace(
      "__PRECACHE__",
      JSON.stringify(assets.map((p) => base + p.slice(5))),
    ),
);
await Bun.file("dist/sw-template.js")
  .delete()
  .catch(() => {});
console.log(
  `Offline version ${version}: ${assets.length} local assets, ${base}`,
);
