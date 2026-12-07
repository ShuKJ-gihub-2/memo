import { connect } from 'cloudflare:sockets';

const PROXY_USER = "admin";
const PROXY_PASS = "password";

const HTML_UI = `<!DOCTYPE html>
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <title>Private Browser</title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://w3.org viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🌐</text></svg>">
    <style>
        body { margin: 0; font-family: sans-serif; background: #1e1e2e; color: #fff; display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
        #toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: #181825; border-bottom: 1px solid #313244; }
        button { background: #313244; color: #cdd6f4; border: none; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-weight: bold; }
        button:hover { background: #45475a; }
        #url-bar { flex: 1; padding: 8px 14px; border-radius: 20px; border: 1px solid #45475a; background: #11111b; color: #fff; font-size: 14px; outline: none; }
        #url-bar:focus { border-color: #89b4fa; }
        .adblock-on { background: #a6e3a1 !important; color: #11111b !important; }
        iframe { flex: 1; width: 100%; border: none; background: #fff; }
        #status { font-size: 12px; color: #a6adc8; padding: 0 8px; }
    </style>
    <script src="/baremux/index.js"></script>
    <script src="/scram/scramjet.all.js"></script>
</head>
<body>
    <div id="toolbar">
        <button onclick="goBack()">◀</button>
        <button onclick="goForward()">▶</button>
        <button onclick="reloadPage()">↻</button>
        <input type="text" id="url-bar" placeholder="準備中..." disabled onkeydown="if(event.key==='Enter') navigate()">
        <span id="status">初期化中...</span>
        <button id="adblock-btn" class="adblock-on" onclick="toggleAdblock()">🛡️ 広告ブロック: ON</button>
    </div>
    <iframe id="browser-frame"></iframe>

    <script>
        const wispUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";

        const { ScramjetController } = $scramjetLoadController();
        const scramjet = new ScramjetController({
            files: {
                wasm: "/scram/scramjet.wasm.wasm",
                all: "/scram/scramjet.all.js",
                sync: "/scram/scramjet.sync.js",
            },
            wisp: wispUrl,
            wisp_url: wispUrl,
            flags: { serviceworkers: true, syncxhr: true, rewriterLogs: false }
        });

        let adblockEnabled = true;
        let isReady = false;
        const frame = document.getElementById('browser-frame');
        const urlBar = document.getElementById('url-bar');
        const statusEl = document.getElementById('status');

        async function init() {
            try {
                await scramjet.init();
                await navigator.serviceWorker.register('/sw.js');
                await navigator.serviceWorker.ready;

                if (!navigator.serviceWorker.controller) {
                    location.reload();
                    return;
                }

                const connection = new BareMux.BareMuxConnection("/baremux/worker.js");
                await connection.setTransport("/libcurl/index.mjs", [{ wisp: wispUrl }]);

                isReady = true;
                urlBar.disabled = false;
                urlBar.placeholder = "URL (http://, https://) または検索ワードを入力...";
                statusEl.textContent = "準備完了";
                setTimeout(() => { statusEl.style.display = 'none'; }, 2000);
            } catch (err) {
                console.error("Init error:", err);
                statusEl.textContent = "初期化エラー";
            }
        }

        function navigate() {
            if (!isReady) return;
            let input = urlBar.value.trim();
            if (!input) return;

            if (!/^https?:\\/\\//i.test(input)) {
                if (input.includes('.') && !input.includes(' ')) {
                    input = 'https://' + input;
                } else {
                    input = 'https://duckduckgo.com/?q=' + encodeURIComponent(input);
                }
            }
            frame.src = scramjet.encodeUrl(input);
        }

        function toggleAdblock() {
            adblockEnabled = !adblockEnabled;
            const btn = document.getElementById('adblock-btn');
            btn.textContent = adblockEnabled ? '🛡️ 広告ブロック: ON' : '🛡️ 広告ブロック: OFF';
            btn.className = adblockEnabled ? 'adblock-on' : '';
            if (navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'TOGGLE_ADBLOCK', enabled: adblockEnabled });
            }
        }

        function goBack() { frame.contentWindow.history.back(); }
        function goForward() { frame.contentWindow.history.forward(); }
        function reloadPage() { frame.contentWindow.location.reload(); }

        setInterval(() => {
            try {
                const href = frame.contentWindow.location.href;
                if (href && href.includes('/scramjet/') && document.activeElement !== urlBar) {
                    const decoded = decodeURIComponent(href.split('/scramjet/')[1]);
                    if (decoded) urlBar.value = decoded;
                }
            } catch (e) {}
        }, 500);

        init();
    </script>
</body>
</html>`;
const SW_CODE = `importScripts('/scram/scramjet.all.js');
const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker();
let adblockEnabled = true;
const adDomains = ['doubleclick.net', 'googlesyndication.com', 'google-analytics.com', 'adnxs.com', 'amazon-adsystem.com', 'criteo.com', 'taboola.com', 'outbrain.com', 'https://yahoo.com'];

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'TOGGLE_ADBLOCK') adblockEnabled = event.data.enabled;
});

function extractTargetUrl(requestUrl) {
    try {
        const urlObj = new URL(requestUrl);
        if (urlObj.pathname.startsWith('/scramjet/')) {
            return decodeURIComponent(urlObj.pathname.slice('/scramjet/'.length));
        }
    } catch (e) {}
    return '';
}

self.addEventListener('fetch', (event) => {
    event.respondWith((async () => {
        await scramjet.loadConfig();
        if (scramjet.route(event)) {
            if (adblockEnabled) {
                const targetUrl = extractTargetUrl(event.request.url);
                if (targetUrl && adDomains.some(domain => targetUrl.includes(domain))) {
                    return new Response('', { status: 204 });
                }
            }
            return scramjet.fetch(event);
        }
        return fetch(event.request);
    })());
});`;

function handleWisp(ws) {
    ws.accept();
    const streams = new Map();

    const sendFrame = (type, streamId, payload) => {
        const buf = new Uint8Array(5 + payload.length);
        const view = new DataView(buf.buffer);
        buf[0] = type;
        view.setUint32(1, streamId, true);
        buf.set(payload, 5);
        try { ws.send(buf); } catch (e) {}
    };

    const sendContinue = (streamId, bufferRemaining) => {
        const payload = new Uint8Array(4);
        new DataView(payload.buffer).setUint32(0, bufferRemaining, true);
        sendFrame(0x03, streamId, payload);
    };

    const sendClose = (streamId, reason) => {
        sendFrame(0x04, streamId, new Uint8Array([reason]));
        const s = streams.get(streamId);
        if (s) {
            try { s.writer.close(); } catch (e) {}
            try { s.socket.close(); } catch (e) {}
            streams.delete(streamId);
        }
    };

    sendContinue(0, 127);

    ws.addEventListener('message', async (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const data = new Uint8Array(event.data);
        if (data.length < 5) return;

        const type = data[0];
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const streamId = view.getUint32(1, true);
        const payload = data.subarray(5);

        if (type === 0x01) { // CONNECT
            if (payload.length < 3) return;
            const streamType = payload[0];
            if (streamType !== 0x01) {
                sendClose(streamId, 0x03);
                return;
            }
            const port = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint16(1, true);
            const hostname = new TextDecoder().decode(payload.subarray(3));

            try {
                const socket = connect({ hostname, port });
                const writer = socket.writable.getWriter();
                const reader = socket.readable.getReader();
                streams.set(streamId, { socket, writer, reader });
                sendContinue(streamId, 127);

                (async () => {
                    try {
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) {
                                sendClose(streamId, 0x02);
                                break;
                            }
                            if (value && value.length > 0) {
                                sendFrame(0x02, streamId, value);
                            }
                        }
                    } catch (e) {
                        sendClose(streamId, 0x01);
                    }
                })();
            } catch (e) {
                sendClose(streamId, 0x01);
            }
        } else if (type === 0x02) { // DATA
            const s = streams.get(streamId);
            if (s) {
                try {
                    await s.writer.write(payload);
                    sendContinue(streamId, 127);
                } catch (e) {
                    sendClose(streamId, 0x01);
                }
            }
        } else if (type === 0x04) { // CLOSE
            sendClose(streamId, 0x02);
        }
    });

    ws.addEventListener('close', () => {
        for (const [id] of streams) sendClose(id, 0x02);
    });
}

export default {
    async fetch(request) {
        const url = new URL(request.url);

        if (url.pathname.startsWith('/wisp') && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
            const pair = new WebSocketPair();
            const [client, server] = Object.values(pair);
            handleWisp(server);
            return new Response(null, { status: 101, webSocket: client });
        }

        const auth = request.headers.get('Authorization');
        const expected = 'Basic ' + btoa(PROXY_USER + ':' + PROXY_PASS);
        if (auth !== expected) {
            return new Response('Unauthorized', {
                status: 401,
                headers: { 'WWW-Authenticate': 'Basic realm="Private Browser"' }
            });
        }

        if (url.pathname === '/' || url.pathname === '/index.html') {
            return new Response(HTML_UI, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        if (url.pathname === '/sw.js') {
            return new Response(SW_CODE, { headers: { 'Content-Type': 'application/javascript; charset=utf-8' } });
        }

        const cdnBase = 'https://' + 'cdn.jsdelivr.net/npm';
        let targetCdn = null;

        if (url.pathname.startsWith('/baremux/')) {
            targetCdn = cdnBase + '/@mercuryworkshop/bare-mux@2.1.7/dist/' + url.pathname.slice('/baremux/'.length);
        } else if (url.pathname.startsWith('/libcurl/')) {
            targetCdn = cdnBase + '/@mercuryworkshop/libcurl-transport@1.5.0/dist/' + url.pathname.slice('/libcurl/'.length);
        } else if (url.pathname.startsWith('/scram/')) {
            targetCdn = cdnBase + '/@mercuryworkshop/scramjet@2.0.0-alpha/dist/' + url.pathname.slice('/scram/'.length);
        }

        if (targetCdn) {
            const res = await fetch(targetCdn);
            const headers = new Headers(res.headers);
            headers.set('Access-Control-Allow-Origin', '*');
            if (targetCdn.endsWith('.wasm')) headers.set('Content-Type', 'application/wasm');
            if (targetCdn.endsWith('.js') || targetCdn.endsWith('.mjs')) headers.set('Content-Type', 'application/javascript; charset=utf-8');
            return new Response(res.body, { status: res.status, headers });
        }

        return new Response('Not Found', { status: 404 });
    }
};
