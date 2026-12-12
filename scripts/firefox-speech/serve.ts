// Serves this folder on http://localhost:8796 (a secure context, needed for speech and the mic).
// Run: just firefox-speech, then open it in Firefox (?lang=ja-JP for another language).
const root = import.meta.dir;
const server = Bun.serve({
  port: 8796,
  hostname: "localhost",
  async fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname);
    if (path === "/") path = "/index.html";
    if (path.includes("..")) return new Response("bad path", { status: 400 });
    const f = Bun.file(root + path);
    return (await f.exists()) ? new Response(f) : new Response("not found", { status: 404 });
  },
});
console.log("serving " + server.url);
