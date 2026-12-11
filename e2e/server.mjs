// Serves the test pages, the built package and the built examples, so the
// browsers exercise exactly the files that get published.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = join(import.meta.dirname, "..");
const PORT = Number(process.env.PORT ?? 4173);
const EXAMPLE_PAGE = /^\/examples\/([a-z0-9-]+)\/$/;

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

const PAGES = {
  "/": join(ROOT, "e2e", "page.html"),
  "/lab": join(ROOT, "e2e", "lab.html"),
};

const STATIC_PREFIXES = ["/dist/", "/examples/.built/"];

function examplePage(name, markup) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root">${markup}</div>
    <script type="module" src="/examples/.built/${name}/main.js"></script>
  </body>
</html>`;
}

/** The example rendered on the server, for the examples that have a server entry. */
async function renderOnServer(name) {
  const entry = join(ROOT, "examples", ".built", name, "server", "server.js");
  if (!existsSync(entry)) return "";

  const { render } = await import(pathToFileURL(entry).href);

  return render();
}

async function respond(pathname) {
  const example = EXAMPLE_PAGE.exec(pathname);
  if (example !== null) {
    const [, name] = example;

    return { type: CONTENT_TYPES[".html"], body: examplePage(name, await renderOnServer(name)) };
  }

  const page = PAGES[pathname];
  if (page !== undefined) return { type: CONTENT_TYPES[".html"], body: await readFile(page) };

  const file = join(ROOT, normalize(pathname));
  const served = STATIC_PREFIXES.some((prefix) => file.startsWith(join(ROOT, prefix)));
  if (!served) throw new Error("Not served");

  return { type: CONTENT_TYPES[extname(file)], body: await readFile(file) };
}

async function handle(request, response) {
  const { pathname } = new URL(request.url ?? "/", `http://${request.headers.host}`);

  try {
    const { type, body } = await respond(pathname);
    response.writeHead(200, { "content-type": type });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
}

// The iframe tests reach this server as both 127.0.0.1 and localhost, which
// are different origins to a browser. `localhost` may resolve to either
// loopback family, so listen on both and tolerate a machine without IPv6.
createServer(handle).listen(PORT, "127.0.0.1");
createServer(handle)
  .on("error", () => {})
  .listen(PORT, "::1");
