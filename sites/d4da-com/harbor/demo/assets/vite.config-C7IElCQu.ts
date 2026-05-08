import { createReadStream } from "node:fs";
import { access, copyFile, cp, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Connect } from "vite";
import { defineConfig } from "vite";

import { SAMPLE_MATTERS } from "./apps/demo/sample-matters";
import { HARBOR_SAMPLE_PACKETS } from "./apps/harbor-demo/sample-packets";

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(appRoot, "..");
const dopplerRoot = path.join(workspaceRoot, "doppler");

const MIME_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".pdf", "application/pdf"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".wasm", "application/wasm"],
  [".webp", "image/webp"],
]);

const STATIC_PUBLIC_FILES = [
  "manifest.json",
  "service-worker.js",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/open-96.png",
  "screenshots/desktop-install.png",
];

function safeJoin(baseDir: string, relativePath: string) {
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(baseDir, relativePath);
  const normalizedBase = `${resolvedBase}${path.sep}`;
  if (resolved !== resolvedBase && !resolved.startsWith(normalizedBase)) {
    return null;
  }
  return resolved;
}

async function resolveFilePath(baseDir: string, relativePath: string) {
  const candidate = safeJoin(baseDir, relativePath);
  if (!candidate) return null;
  try {
    const info = await stat(candidate);
    if (info.isDirectory()) {
      const nested = path.join(candidate, "index.html");
      await access(nested);
      return nested;
    }
    return candidate;
  } catch {
    return null;
  }
}

function serveFile(filePath: string, res: ServerResponse, method = "GET") {
  const contentType = MIME_TYPES.get(path.extname(filePath).toLowerCase()) || "application/octet-stream";
  res.statusCode = 200;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", contentType);
  if (method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

function createRuntimePathMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const method = String(req.method || "GET").toUpperCase();
    const rawUrl = String(req.url || "/");
    const url = new URL(rawUrl, "http://columbo.local");

    if (url.pathname === "/open" || url.pathname === "/review") {
      req.url = `/apps/review/index.html${url.search}`;
      next();
      return;
    }

    if (url.pathname === "/demo" || url.pathname === "/demo/") {
      // No `?sample=` param → land on the chooser; with `?sample=X` →
      // run the chosen sample. Picker cards link to `/demo/?sample=X`,
      // so the chooser → runner handoff stays on the same path.
      req.url = url.searchParams.has("sample")
        ? `/apps/demo/index.html${url.search}`
        : `/apps/demo-picker/index.html${url.search}`;
      next();
      return;
    }

    if (url.pathname === "/demo-picker" || url.pathname === "/demo-picker/") {
      req.url = `/apps/demo-picker/index.html${url.search}`;
      next();
      return;
    }

    if (url.pathname === "/harbor-demo" || url.pathname === "/harbor-demo/") {
      req.url = `/apps/harbor-demo/index.html${url.search}`;
      next();
      return;
    }

    // Static content pages — security/pricing/terms/privacy. Each is a
    // self-contained HTML file with its own <head>; shared visual feel
    // comes from styles/content-pages.css. Linked from the landing
    // footer.
    for (const slug of ["security", "pricing", "terms", "privacy"]) {
      if (url.pathname === `/${slug}` || url.pathname === `/${slug}/`) {
        req.url = `/apps/${slug}/index.html${url.search}`;
        next();
        return;
      }
    }

    // /corpus/<path> serves the public sample-corpus PDFs that the
    // /demo surface ingests on boot. /doppler/<path> serves the
    // sibling-project shader files. All other paths fall through to the
    // normal Vite module-graph handling.
    const isCorpus = url.pathname.startsWith("/corpus/");
    const isDoppler = url.pathname.startsWith("/doppler/");
    if (!isCorpus && !isDoppler) {
      next();
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.statusCode = 405;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Method Not Allowed");
      return;
    }

    const baseDir = isDoppler ? dopplerRoot : appRoot;
    const stripPrefix = isDoppler ? "/doppler/" : "/";
    const relativePath = decodeURIComponent(url.pathname.slice(stripPrefix.length));
    const filePath = await resolveFilePath(baseDir, relativePath);
    if (!filePath) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not Found");
      return;
    }

    serveFile(filePath, res, method);
  };
}

function normalizeAssetBase(assetBase = "/") {
  const base = String(assetBase || "/");
  return base.endsWith("/") ? base : `${base}/`;
}

function rewriteBuiltHtml(html: string, { dropManifest = false, assetBase = "/" } = {}) {
  const base = normalizeAssetBase(assetBase);
  let out = html
    .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/i, `<link rel="icon" href="${base}icons/icon.svg" type="image/svg+xml">`)
    .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/i, `<link rel="apple-touch-icon" href="${base}icons/icon-192.png">`);
  if (dropManifest) {
    // Marketing surface ships no PWA manifest (intentional split from the
    // app surface). Strip the link entirely so browsers don't 404 on it.
    out = out.replace(/<link rel="manifest" href="[^"]*"\s*\/?>\s*/i, "");
  } else {
    out = out.replace(/<link rel="manifest" href="[^"]*"\s*\/?>/i, `<link rel="manifest" href="${base}manifest.json">`);
  }
  return out;
}

type BuildKind = "marketing" | "app" | "combined" | "harbor-demo";

// Doppler runtime entry points the columbo adapters dynamically import.
// Anything reachable from these (via static `import`/`export` statements
// AND `import("...")` literal-string calls) is what we ship; everything
// else in the sibling `doppler/src/` tree is dropped from the deploy.
// Keeping this list tight is what makes the trim worthwhile — a missing
// entry means a runtime ImportError, an extra one ships dead bytes.
const DOPPLER_RUNTIME_ENTRIES = [
  "inference/pipelines/text.js",
  "inference/pipelines/structured/json-grammar-mask.js",
  "gpu/device.js",
  "storage/shard-manager.js",
  "formats/rdrr/index.js",
  "tooling/opfs-cache.js",
];

interface DopplerTraceResult {
  files: string[];
  siblingJsonDirs: string[];
}

async function traceDopplerImports(srcRoot: string, entries: ReadonlyArray<string>): Promise<DopplerTraceResult> {
  const seen = new Set<string>();
  const siblingJsonDirs = new Set<string>();
  async function resolveFile(specifier: string, fromFile: string): Promise<string | null> {
    if (!specifier.startsWith(".") && !specifier.startsWith("/")) return null;
    const resolved = path.resolve(path.dirname(fromFile), specifier);
    for (const candidate of [resolved, `${resolved}.js`, `${resolved}.mjs`, `${resolved}/index.js`]) {
      try {
        await access(candidate);
        return candidate;
      } catch {
        // try next candidate
      }
    }
    return null;
  }
  function stripJsComments(code: string): string {
    // Multi-line `export { ... } from "..."` blocks in Doppler embed
    // explanatory comments mid-block (`// Types live in .d.ts`), which
    // breaks a single-pass regex over the whole `import|export ... from`
    // span. Strip both comment forms before scanning so the import
    // detector sees a continuous keyword-to-quote run. Approximate but
    // good enough for path extraction — the only risk is stripping the
    // contents of string literals that contain `//` or `/*`, but
    // import-path values themselves don't contain those sequences.
    return code
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
  }
  async function visit(file: string) {
    if (seen.has(file)) return;
    seen.add(file);
    let code: string;
    try {
      code = await readFile(file, "utf8");
    } catch {
      return;
    }
    const cleaned = stripJsComments(code);
    // Three pass detector. The first catches `import x from "..."` /
    // `import "..."` / `export ... from "..."` / `import("...")`
    // literal-string dynamic imports. The second catches bare
    // `from "..."` clauses missed by the first when long multi-line
    // import lists with TS `type` modifiers or other unexpected
    // punctuation interrupt the keyword-to-quote span. The third
    // catches Doppler's runtime JSON loader — `loadJson("./path.json",
    // import.meta.url, ...)` — which reaches outside the ES-import
    // graph (fetch under the hood) so the static tracer only sees it
    // when we explicitly look. Without this, JSON config siblings
    // (config/kernels/*.json, etc.) ship as the SPA-fallback HTML.
    const importRe = /(?:import|export)\s+(?:[\w*\s{},]+\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;
    const fromRe = /\bfrom\s+["']([^"']+)["']/g;
    const loadJsonRe = /\bloadJson\s*\(\s*["']([^"']+)["']/g;
    const specifiers = new Set<string>();
    for (const match of cleaned.matchAll(importRe)) {
      const specifier = match[1] || match[2];
      if (specifier) specifiers.add(specifier);
    }
    for (const match of cleaned.matchAll(fromRe)) {
      if (match[1]) specifiers.add(match[1]);
    }
    for (const match of cleaned.matchAll(loadJsonRe)) {
      if (match[1]) specifiers.add(match[1]);
    }
    // Template-literal loadJson sources (e.g. `loadJson(\`${id}.json\`,
    // baseUrl)`) can't be statically resolved. When we see one, snapshot
    // the directory of the file containing the call so every JSON in
    // there ships alongside the JS that reads them. config/platforms/
    // is the current consumer.
    if (/\bloadJson\s*\(\s*[`]/.test(cleaned)) {
      siblingJsonDirs.add(path.dirname(file));
    }
    for (const specifier of specifiers) {
      const resolved = await resolveFile(specifier, file);
      if (resolved && resolved.startsWith(srcRoot)) await visit(resolved);
    }
  }
  for (const entry of entries) await visit(path.join(srcRoot, entry));
  return { files: [...seen], siblingJsonDirs: [...siblingJsonDirs] };
}

async function copyJsonSiblings(directory: string, srcRoot: string, destRoot: string) {
  // For directories flagged by template-literal `loadJson` calls
  // (e.g. config/platforms/), mirror every `.json` file in the
  // directory — but NOT subdirectories (the template literal pattern
  // is invariably `${id}.json` in the same dir as the calling JS).
  if (!directory.startsWith(srcRoot)) return;
  const relative = path.relative(srcRoot, directory);
  const destDir = path.join(destRoot, relative);
  let entries: { name: string; isFile(): boolean }[];
  try {
    const { readdir } = await import("node:fs/promises");
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const source = path.join(directory, entry.name);
    const destination = path.join(destDir, entry.name);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}

function rewriteWorkspacePathsForRoot(content: string): string {
  // Source manifest.json + service-worker.js use `/review` as the SPA
  // base (the combined build's URL shape). The split `app` build emits
  // the workspace at `/index.html`; rewriting these constants here keeps
  // a single source of truth for both build kinds.
  return content
    .replace(/"\/review\/index\.html"/g, '"/index.html"')
    .replace(/"\/review\/"/g, '"/"')
    .replace(/"\/review"/g, '"/"');
}

function columboRuntimePathsPlugin(buildKind: BuildKind) {
  const runtimePathMiddleware = createRuntimePathMiddleware();

  return {
    name: "columbo-runtime-paths",
    configureServer(server: { middlewares: Connect.Server }) {
      server.middlewares.use(runtimePathMiddleware);
    },
    configurePreviewServer(server: { middlewares: Connect.Server }) {
      server.middlewares.use(runtimePathMiddleware);
    },
    async writeBundle(options: { dir?: string }) {
      const outDir = options.dir || path.join(appRoot, "dist");

      if (buildKind === "app") {
        // App build only emits apps/review/index.html. Promote it to root
        // so the SPA serves at /index.html on the app origin (no /review/
        // prefix in the URL bar). All asset paths are absolute (/assets,
        // /icons, etc.) so moving the HTML doesn't need link rewrites.
        const promoted = path.join(outDir, "index.html");
        const reviewIndex = path.join(outDir, "apps", "review", "index.html");
        await rename(reviewIndex, promoted);
        await rm(path.join(outDir, "apps"), { recursive: true, force: true });
        const builtHtml = rewriteBuiltHtml(await readFile(promoted, "utf8"));
        await writeFile(promoted, builtHtml);
        // /open is a PWA contract (manifest file_handler + share_target).
        // It serves the same SPA bundle as /; the SW intercepts POST.
        await mkdir(path.join(outDir, "open"), { recursive: true });
        await writeFile(path.join(outDir, "open", "index.html"), builtHtml);

        for (const relativePath of STATIC_PUBLIC_FILES) {
          const sourcePath = path.join(appRoot, relativePath);
          const destinationPath = path.join(outDir, relativePath);
          await mkdir(path.dirname(destinationPath), { recursive: true });
          if (relativePath === "manifest.json" || relativePath === "service-worker.js") {
            const source = await readFile(sourcePath, "utf8");
            await writeFile(destinationPath, rewriteWorkspacePathsForRoot(source));
          } else {
            await copyFile(sourcePath, destinationPath);
          }
        }

        for (const sample of SAMPLE_MATTERS) {
          const pdfRelative = path.join("corpus", "examples", sample.sourcePath);
          const replayRelative = sample.replayManifest.replace(/^\//, "");
          for (const relative of [pdfRelative, replayRelative]) {
            const source = path.join(appRoot, relative);
            const destination = path.join(outDir, relative);
            await mkdir(path.dirname(destination), { recursive: true });
            await copyFile(source, destination);
          }
        }

        // Trim sibling `doppler/src/` to only the files reachable
        // from DOPPLER_RUNTIME_ENTRIES (transitive static + literal-
        // string dynamic imports + literal `loadJson(...)` runtime
        // fetches). Drops cli/, client/, generation/, loaders/,
        // models/, types/, plus unused subtrees inside experimental/,
        // inference/, etc. Kernels still ship as a bulk recursive
        // copy because the device layer fetches WGSL shaders as text
        // at runtime — they aren't ESM imports the tracer can see.
        // Sibling JSON dirs (template-literal `loadJson(\`${id}.json\`)`
        // call sites — currently config/platforms/) get every JSON
        // file alongside the calling JS so dynamic id-based loads
        // resolve.
        const dopplerSrcSource = path.join(dopplerRoot, "src");
        const dopplerSrcDestination = path.join(outDir, "doppler", "src");
        const reachable = await traceDopplerImports(dopplerSrcSource, DOPPLER_RUNTIME_ENTRIES);
        for (const sourceFile of reachable.files) {
          const relative = path.relative(dopplerSrcSource, sourceFile);
          const destination = path.join(dopplerSrcDestination, relative);
          await mkdir(path.dirname(destination), { recursive: true });
          await copyFile(sourceFile, destination);
        }
        for (const directory of reachable.siblingJsonDirs) {
          await copyJsonSiblings(directory, dopplerSrcSource, dopplerSrcDestination);
        }
        const kernelsSource = path.join(dopplerSrcSource, "gpu", "kernels");
        const kernelsDestination = path.join(dopplerSrcDestination, "gpu", "kernels");
        await cp(kernelsSource, kernelsDestination, { recursive: true });
        return;
      }

      if (buildKind === "harbor-demo") {
        // Harbor demo build: a self-contained surface that boots Columbo
        // with productId="harbor". Promote apps/harbor-demo/index.html to
        // root, copy the synthetic packet PDFs, and trim/copy Doppler the
        // same way the app build does.
        const built = path.join(outDir, "apps", "harbor-demo", "index.html");
        const promoted = path.join(outDir, "index.html");
        await rename(built, promoted);
        await rm(path.join(outDir, "apps"), { recursive: true, force: true });
        const builtHtml = rewriteBuiltHtml(await readFile(promoted, "utf8"), {
          dropManifest: true,
          assetBase: "/harbor/demo/",
        });
        await writeFile(promoted, builtHtml);

        for (const relativePath of STATIC_PUBLIC_FILES) {
          if (relativePath === "manifest.json" || relativePath === "service-worker.js") continue;
          const sourcePath = path.join(appRoot, relativePath);
          const destinationPath = path.join(outDir, relativePath);
          await mkdir(path.dirname(destinationPath), { recursive: true });
          await copyFile(sourcePath, destinationPath);
        }

        for (const packet of HARBOR_SAMPLE_PACKETS) {
          for (const assetPath of [packet.sourcePath, packet.replayManifest]) {
            const relative = assetPath.replace(/^\//, "");
            const source = path.join(appRoot, relative);
            const destination = path.join(outDir, relative);
            await mkdir(path.dirname(destination), { recursive: true });
            await copyFile(source, destination);
          }
        }

        const dopplerSrcSource = path.join(dopplerRoot, "src");
        const dopplerSrcDestination = path.join(outDir, "doppler", "src");
        const reachable = await traceDopplerImports(dopplerSrcSource, DOPPLER_RUNTIME_ENTRIES);
        for (const sourceFile of reachable.files) {
          const relative = path.relative(dopplerSrcSource, sourceFile);
          const destination = path.join(dopplerSrcDestination, relative);
          await mkdir(path.dirname(destination), { recursive: true });
          await copyFile(sourceFile, destination);
        }
        for (const directory of reachable.siblingJsonDirs) {
          await copyJsonSiblings(directory, dopplerSrcSource, dopplerSrcDestination);
        }
        const kernelsSource = path.join(dopplerSrcSource, "gpu", "kernels");
        const kernelsDestination = path.join(dopplerSrcDestination, "gpu", "kernels");
        await cp(kernelsSource, kernelsDestination, { recursive: true });
        return;
      }

      if (buildKind === "marketing") {
        // Marketing build: no review SPA, no service worker, no manifest,
        // no doppler. Just static landing + content + demos.
        const builtIndexPath = path.join(outDir, "index.html");
        const builtIndexHtml = rewriteBuiltHtml(
          await readFile(builtIndexPath, "utf8"),
          { dropManifest: true },
        );
        await writeFile(builtIndexPath, builtIndexHtml);
        // Sub-app HTMLs build under apps/<host>/index.html but serve at
        // /<host>/. Promote each to the flat dist layout so the deployed
        // URL paths stay stable.
        const subAppHosts = ["catalog", "demo", "demo-picker", "security", "pricing", "terms", "privacy"];
        for (const host of subAppHosts) {
          const built = path.join(outDir, "apps", host, "index.html");
          const promoted = path.join(outDir, host, "index.html");
          await mkdir(path.dirname(promoted), { recursive: true });
          await rename(built, promoted);
        }
        await rm(path.join(outDir, "apps"), { recursive: true, force: true });
        for (const relativePath of STATIC_PUBLIC_FILES) {
          if (relativePath === "manifest.json" || relativePath === "service-worker.js") continue;
          const sourcePath = path.join(appRoot, relativePath);
          const destinationPath = path.join(outDir, relativePath);
          await mkdir(path.dirname(destinationPath), { recursive: true });
          await copyFile(sourcePath, destinationPath);
        }
        for (const sample of SAMPLE_MATTERS) {
          const pdfRelative = path.join("corpus", "examples", sample.sourcePath);
          const replayRelative = sample.replayManifest.replace(/^\//, "");
          for (const relative of [pdfRelative, replayRelative]) {
            const source = path.join(appRoot, relative);
            const destination = path.join(outDir, relative);
            await mkdir(path.dirname(destination), { recursive: true });
            await copyFile(source, destination);
          }
        }
        return;
      }

      // Combined (legacy) build — emits everything into one dist/. Used
      // by tests and any consumer that hasn't switched to mode-scoped
      // builds yet.
      const builtIndexPath = path.join(outDir, "index.html");
      const builtIndexHtml = rewriteBuiltHtml(await readFile(builtIndexPath, "utf8"));
      await writeFile(builtIndexPath, builtIndexHtml);
      // Sub-apps (review + marketing hosts) build under apps/<host>/.
      // Promote every host to a flat dist layout so the deployed URLs
      // stay stable.
      const combinedSubAppHosts = ["review", "catalog", "demo", "demo-picker", "security", "pricing", "terms", "privacy"];
      for (const host of combinedSubAppHosts) {
        const built = path.join(outDir, "apps", host, "index.html");
        const promoted = path.join(outDir, host, "index.html");
        await mkdir(path.dirname(promoted), { recursive: true });
        await rename(built, promoted);
      }
      await rm(path.join(outDir, "apps"), { recursive: true, force: true });
      const builtReviewPath = path.join(outDir, "review", "index.html");
      const builtReviewHtml = rewriteBuiltHtml(await readFile(builtReviewPath, "utf8"));
      await writeFile(builtReviewPath, builtReviewHtml);
      await mkdir(path.join(outDir, "open"), { recursive: true });
      await writeFile(path.join(outDir, "open", "index.html"), builtReviewHtml);
      for (const relativePath of STATIC_PUBLIC_FILES) {
        const sourcePath = path.join(appRoot, relativePath);
        const destinationPath = path.join(outDir, relativePath);
        await mkdir(path.dirname(destinationPath), { recursive: true });
        await copyFile(sourcePath, destinationPath);
      }
      for (const sample of SAMPLE_MATTERS) {
        const pdfRelative = path.join("corpus", "examples", sample.sourcePath);
        const replayRelative = sample.replayManifest.replace(/^\//, "");
        for (const relative of [pdfRelative, replayRelative]) {
          const source = path.join(appRoot, relative);
          const destination = path.join(outDir, relative);
          await mkdir(path.dirname(destination), { recursive: true });
          await copyFile(source, destination);
        }
      }
      // Combined build: same trace-and-trim as the app build.
      const dopplerSrcSource = path.join(dopplerRoot, "src");
      const dopplerSrcDestination = path.join(outDir, "doppler", "src");
      const reachable = await traceDopplerImports(dopplerSrcSource, DOPPLER_RUNTIME_ENTRIES);
      for (const sourceFile of reachable.files) {
        const relative = path.relative(dopplerSrcSource, sourceFile);
        const destination = path.join(dopplerSrcDestination, relative);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(sourceFile, destination);
      }
      for (const directory of reachable.siblingJsonDirs) {
        await copyJsonSiblings(directory, dopplerSrcSource, dopplerSrcDestination);
      }
      const kernelsSource = path.join(dopplerSrcSource, "gpu", "kernels");
      const kernelsDestination = path.join(dopplerSrcDestination, "gpu", "kernels");
      await cp(kernelsSource, kernelsDestination, { recursive: true });
    },
  };
}

const MARKETING_INPUTS = {
  // /  — kinetic public landing animation.
  landing: path.join(appRoot, "index.html"),
  // /catalog — design-system reference page. Internal.
  catalog: path.join(appRoot, "apps/catalog/index.html"),
  // /demo — live local sample import; landing CTA target.
  demo: path.join(appRoot, "apps/demo/index.html"),
  // /demo-picker — sample-matter chooser.
  demoPicker: path.join(appRoot, "apps/demo-picker/index.html"),
  // Public content pages — static HTML, no Preact runtime.
  security: path.join(appRoot, "apps/security/index.html"),
  pricing: path.join(appRoot, "apps/pricing/index.html"),
  terms: path.join(appRoot, "apps/terms/index.html"),
  privacy: path.join(appRoot, "apps/privacy/index.html"),
};

const APP_INPUTS = {
  // The workspace SPA. The plugin's writeBundle promotes this from
  // dist-app/apps/review/index.html to dist-app/index.html so
  // app.valera.systems serves the workspace at /.
  review: path.join(appRoot, "apps/review/index.html"),
};

const HARBOR_DEMO_INPUTS = {
  // Standalone Harbor demo. Promoted from
  // dist-harbor-demo/apps/harbor-demo/index.html to
  // dist-harbor-demo/index.html so /harbor/demo can mount it directly.
  harborDemo: path.join(appRoot, "apps/harbor-demo/index.html"),
};

const COMBINED_INPUTS = { ...MARKETING_INPUTS, ...APP_INPUTS };

export default defineConfig(({ mode }) => {
  const buildKind: BuildKind =
    mode === "marketing"
      ? "marketing"
      : mode === "app"
        ? "app"
        : mode === "harbor-demo"
          ? "harbor-demo"
          : "combined";
  const outDir =
    buildKind === "marketing"
      ? "generated/dist-marketing"
      : buildKind === "app"
        ? "generated/dist-app"
        : buildKind === "harbor-demo"
          ? "generated/dist-harbor-demo"
          : "generated/dist";
  const input =
    buildKind === "marketing"
      ? MARKETING_INPUTS
      : buildKind === "app"
        ? APP_INPUTS
        : buildKind === "harbor-demo"
          ? HARBOR_DEMO_INPUTS
          : COMBINED_INPUTS;

  return {
    base: buildKind === "harbor-demo" ? "/harbor/demo/" : "/",
    build: {
      emptyOutDir: true,
      outDir,
      rollupOptions: { input },
    },
    optimizeDeps: {
      include: [],
      noDiscovery: true,
    },
    plugins: [columboRuntimePathsPlugin(buildKind)],
    server: {
      fs: {
        allow: [appRoot, workspaceRoot],
      },
    },
    preview: {
      host: "127.0.0.1",
    },
  };
});
