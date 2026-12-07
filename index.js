const RENDER_HOST = "gateway-tx0h.onrender.com";
const BRIDGE_SECRET = "shukj"; // ← server.js の SECRET_HEADER と同じ文字に書き換える

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const originalHost = url.host;

    // 宛先をRenderのホストに書き換え（裏側で通信）
    url.hostname = RENDER_HOST;
    url.protocol = "https:";

    // 合言葉とHost情報をセットして転送
    const newHeaders = new Headers(request.headers);
    newHeaders.set("Host", RENDER_HOST);
    newHeaders.set("X-Bridge-Secret", BRIDGE_SECRET);
    newHeaders.set("X-Forwarded-Host", originalHost);

    // HTTPもWebSocket (wss://) もすべてそのまま転送
    const proxyRequest = new Request(url.toString(), {
      method: request.method,
      headers: newHeaders,
      body: request.body,
      redirect: "manual"
    });

    const response = await fetch(proxyRequest);

    // Renderの痕跡ヘッダを削除して完全に隠蔽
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
