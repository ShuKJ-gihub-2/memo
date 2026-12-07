const RENDER_HOST = "gateway-tx0h.onrender.com";
const BRIDGE_SECRET = "shukj"; // ← server.js の SECRET_HEADER と同じ文字にする

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const originalHost = url.host;

    url.hostname = RENDER_HOST;
    url.protocol = "https:";

    const newHeaders = new Headers(request.headers);
    newHeaders.set("Host", RENDER_HOST);
    newHeaders.set("X-Bridge-Secret", BRIDGE_SECRET);
    newHeaders.set("X-Forwarded-Host", originalHost);

    // WebSocket (wss://) のアップグレード要求の場合はそのまま透過転送する
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return fetch(url.toString(), {
        headers: newHeaders
      });
    }

    const proxyRequest = new Request(url.toString(), {
      method: request.method,
      headers: newHeaders,
      body: request.body,
      redirect: "manual"
    });

    const response = await fetch(proxyRequest);

    const responseHeaders = new Headers(response.headers);
    responseHeaders.delete("x-render-origin-server");
    responseHeaders.delete("server");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
  }
};
