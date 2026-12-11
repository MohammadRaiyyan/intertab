// Serves the test page and the built package, so the browsers exercise
// exactly the files that get published.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const PORT = Number(process.env.PORT ?? 4173);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function resolveFile(pathname) {
  if (pathname === "/") return join(ROOT, "e2e", "page.html");
  if (pathname.startsWith("/dist/")) return join(ROOT, normalize(pathname));

  return undefined;
}

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", `http://${request.headers.host}`);
  const file = resolveFile(pathname);

  try {
    if (file === undefined || !file.startsWith(ROOT)) throw new Error("Not served");

    const body = await readFile(file);
    response.writeHead(200, { "content-type": CONTENT_TYPES[extname(file)] });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

server.listen(PORT, "127.0.0.1");
