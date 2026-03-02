import type { WsVerifyParams, WsVerifyResult, WsMessageResult } from '../types.js';

export async function verifyWs(params: WsVerifyParams): Promise<WsVerifyResult> {
  const { url, messages = [], headers = {}, timeout = 10000 } = params;

  return new Promise<WsVerifyResult>((resolve) => {
    let ws: WebSocket;
    const messageResults: WsMessageResult[] = [];
    let pendingMessages = [...messages];
    const connectTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
      finish(false, `Connection timed out after ${timeout}ms`);
    }, timeout);

    const finish = (connected: boolean, error?: string) => {
      clearTimeout(connectTimer);
      try { ws?.close(); } catch { /* ignore */ }
      const allMatchRequired = messages.filter((m) => m.expect !== undefined);
      const allMatched = allMatchRequired.every((_, i) => {
        const r = messageResults[i];
        return r && r.matched;
      });
      resolve({
        connected,
        messages: messageResults,
        success: connected && (allMatchRequired.length === 0 || allMatched),
        error,
      });
    };

    try {
      // Node.js 22+ has built-in WebSocket
      // Pass headers via the options parameter (second arg to WebSocket constructor)
      const wsOptions = Object.keys(headers).length > 0 ? { headers } : undefined;
      ws = wsOptions ? new WebSocket(url, wsOptions as unknown as string) : new WebSocket(url);
    } catch (err) {
      clearTimeout(connectTimer);
      resolve({
        connected: false,
        messages: [],
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    ws.addEventListener('open', async () => {
      clearTimeout(connectTimer);

      if (pendingMessages.length === 0) {
        finish(true);
        return;
      }

      // Process messages sequentially
      for (const msg of pendingMessages) {
        const sendTime = Date.now();
        ws.send(msg.send);

        // Wait for response if expect is set
        if (msg.expect !== undefined) {
          const msgTimeout = msg.timeout ?? 5000;
          const received = await new Promise<string>((res) => {
            const msgTimer = setTimeout(() => res('(timeout)'), msgTimeout);
            ws.addEventListener('message', (event) => {
              clearTimeout(msgTimer);
              res(typeof event.data === 'string' ? event.data : JSON.stringify(event.data));
            }, { once: true });
          });
          const latencyMs = Date.now() - sendTime;
          const matched = received.includes(msg.expect);
          messageResults.push({ sent: msg.send, received, latencyMs, matched });
        } else {
          messageResults.push({ sent: msg.send, received: '', latencyMs: 0, matched: true });
        }
      }

      pendingMessages = [];
      finish(true);
    });

    ws.addEventListener('error', (event) => {
      const errMsg = event instanceof ErrorEvent ? event.message : 'WebSocket error';
      finish(false, errMsg);
    });

    ws.addEventListener('close', (event) => {
      if (pendingMessages.length > 0) {
        finish(false, `Connection closed unexpectedly: code ${event.code}`);
      }
    });
  });
}
