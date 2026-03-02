import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { verifyWs } from './verify-ws.js';

// ---------------------------------------------------------------------------
// WebSocket mock
//
// The source does `new WebSocket(url)` or `new WebSocket(url, opts)`.
// We need a class so construction works. We capture the most recent instance
// in `lastWs` so each test can drive lifecycle events.
// ---------------------------------------------------------------------------

type WsEventListener = (event: unknown) => void;

class MockWebSocket {
  url: string;
  options: unknown;
  send = vi.fn();
  close = vi.fn();
  _listeners: Record<string, WsEventListener[]> = {};

  constructor(url: string, options?: unknown) {
    this.url = url;
    this.options = options;
    // Register self as the latest instance right away
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    lastWs = this;
  }

  addEventListener(event: string, handler: WsEventListener) {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(handler);
  }

  _triggerOpen() {
    (this._listeners['open'] ?? []).forEach((h) => h({}));
  }

  _triggerMessage(data: string) {
    // The real code uses { once: true } for individual message listeners —
    // the first listener registered for 'message' gets called and removed,
    // but our simple implementation calls all of them. That's fine because
    // the source's once-listener pattern is handled at the JS engine level
    // via the options object passed to addEventListener. We just call them all.
    (this._listeners['message'] ?? []).forEach((h) => h({ data }));
    // Clear after dispatch so subsequent message events don't replay
    this._listeners['message'] = [];
  }

  _triggerError(message = 'WebSocket error') {
    // Node.js test environment has no ErrorEvent — pass a plain object
    // The source checks `event instanceof ErrorEvent ? event.message : 'WebSocket error'`
    // so passing a plain object falls through to the fallback string.
    (this._listeners['error'] ?? []).forEach((h) => h({ type: 'error', message }));
  }

  _triggerClose(code = 1000) {
    (this._listeners['close'] ?? []).forEach((h) => h({ code }));
  }
}

let lastWs: MockWebSocket | null = null;

// ErrorEvent is a browser API not available in the Node test environment.
// The source code checks `event instanceof ErrorEvent` — stub it globally so
// the reference resolves without throwing.
class FakeErrorEvent {
  message: string;
  constructor(_type: string, opts?: { message?: string }) {
    this.message = opts?.message ?? '';
  }
}

beforeEach(() => {
  lastWs = null;
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', MockWebSocket);
  vi.stubGlobal('ErrorEvent', FakeErrorEvent);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Flush microtasks and pending macro timers once. */
async function flush() {
  await Promise.resolve();
  await vi.runAllTimersAsync();
  await Promise.resolve();
}

// ---------------------------------------------------------------------------
// Successful connection — no messages
// ---------------------------------------------------------------------------

describe('verifyWs - successful connection', () => {
  it('reports connected=true and success=true when no messages required', async () => {
    const promise = verifyWs({ url: 'ws://example.com/ws' });

    await Promise.resolve(); // let the Promise executor register event listeners
    lastWs!._triggerOpen();
    await flush();

    const result = await promise;

    expect(result.connected).toBe(true);
    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.messages).toHaveLength(0);
  });

  it('closes the WebSocket after a connection-only test', async () => {
    const promise = verifyWs({ url: 'ws://example.com/ws' });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();
    await promise;

    expect(lastWs!.close).toHaveBeenCalled();
  });

  it('constructs WebSocket with the given URL', async () => {
    const promise = verifyWs({ url: 'ws://chat.example.com/room/42' });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();
    await promise;

    expect(lastWs!.url).toBe('ws://chat.example.com/room/42');
  });
});

// ---------------------------------------------------------------------------
// Message sending — no expect (fire-and-forget)
// ---------------------------------------------------------------------------

describe('verifyWs - send-only messages', () => {
  it('sends the payload to the socket', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'test-payload' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();
    await promise;

    expect(lastWs!.send).toHaveBeenCalledWith('test-payload');
  });

  it('records matched=true, received="", latencyMs=0 for send-only messages', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'fire-and-forget' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();

    const result = await promise;

    expect(result.connected).toBe(true);
    expect(result.success).toBe(true);
    expect(result.messages[0].sent).toBe('fire-and-forget');
    expect(result.messages[0].matched).toBe(true);
    expect(result.messages[0].received).toBe('');
    expect(result.messages[0].latencyMs).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Message exchange with expect
// ---------------------------------------------------------------------------

describe('verifyWs - message matching', () => {
  it('reports matched=true when response contains expected string', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'ping', expect: 'pong' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    // After open the code sends and then awaits a message event —
    // let the async for loop tick to the await point, then reply.
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('pong — server response');
    await flush();

    const result = await promise;

    expect(result.connected).toBe(true);
    expect(result.success).toBe(true);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].sent).toBe('ping');
    expect(result.messages[0].received).toBe('pong — server response');
    expect(result.messages[0].matched).toBe(true);
  });

  it('reports matched=false and success=false when response does not contain expected string', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'hello', expect: 'world' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('nothing relevant here');
    await flush();

    const result = await promise;

    expect(result.messages[0].matched).toBe(false);
    expect(result.success).toBe(false);
  });

  it('performs substring matching on the expected value', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'status', expect: '"ok"' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('{"status":"ok","code":200}');
    await flush();

    const result = await promise;
    expect(result.messages[0].matched).toBe(true);
  });

  it('records a non-negative latencyMs for messages with expect', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'ping', expect: 'pong' }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('pong');
    await flush();

    const result = await promise;
    expect(result.messages[0].latencyMs).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------------------
// Multiple messages in sequence
// ---------------------------------------------------------------------------

describe('verifyWs - multiple messages in sequence', () => {
  it('processes two messages and reports results for each', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [
        { send: 'msg1', expect: 'reply1' },
        { send: 'msg2', expect: 'reply2' },
      ],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();

    // Message 1: let the loop reach its await, then deliver reply
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('reply1');

    // Message 2: same
    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('reply2');

    await flush();

    const result = await promise;

    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toMatchObject({ sent: 'msg1', matched: true });
    expect(result.messages[1]).toMatchObject({ sent: 'msg2', matched: true });
    expect(result.success).toBe(true);
  });

  it('reports success=false when the second of two messages fails to match', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [
        { send: 'ok-msg', expect: 'ok' },
        { send: 'fail-msg', expect: 'expected' },
      ],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();

    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('ok'); // first matches

    await Promise.resolve();
    await Promise.resolve();
    lastWs!._triggerMessage('wrong-reply'); // second does not match
    await flush();

    const result = await promise;

    expect(result.messages[0].matched).toBe(true);
    expect(result.messages[1].matched).toBe(false);
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Connection timeout
// ---------------------------------------------------------------------------

describe('verifyWs - connection timeout', () => {
  it('reports connected=false with timeout error when open never fires', async () => {
    const promise = verifyWs({ url: 'ws://example.com/ws', timeout: 1000 });

    // Advance well past the timeout
    await vi.advanceTimersByTimeAsync(1001);
    await Promise.resolve();

    const result = await promise;

    expect(result.connected).toBe(false);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/timed out/i);
    expect(result.error).toContain('1000ms');
  });
});

// ---------------------------------------------------------------------------
// Message timeout
// ---------------------------------------------------------------------------

describe('verifyWs - message timeout', () => {
  it('records "(timeout)" as received when server reply does not arrive in time', async () => {
    const promise = verifyWs({
      url: 'ws://example.com/ws',
      messages: [{ send: 'ping', expect: 'pong', timeout: 500 }],
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await Promise.resolve();
    await Promise.resolve();

    // Advance past the per-message timeout without triggering a reply
    await vi.advanceTimersByTimeAsync(600);
    await vi.runAllTimersAsync();
    await Promise.resolve();

    const result = await promise;

    expect(result.messages[0].received).toBe('(timeout)');
    expect(result.messages[0].matched).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Error events
// ---------------------------------------------------------------------------

describe('verifyWs - error handling', () => {
  it('reports connected=false when WebSocket emits an error event', async () => {
    const promise = verifyWs({ url: 'ws://bad-host.invalid' });

    await Promise.resolve();
    lastWs!._triggerError('Connection refused');
    await flush();

    const result = await promise;

    expect(result.connected).toBe(false);
    expect(result.success).toBe(false);
    // Note: the plain object fallback gives 'WebSocket error' not the custom message
    expect(result.error).toBeDefined();
  });

  it('reports connected=false with error message when WebSocket constructor throws', async () => {
    class ThrowingWebSocket {
      constructor() {
        throw new TypeError('Invalid URL scheme');
      }
    }
    vi.stubGlobal('WebSocket', ThrowingWebSocket);

    const result = await verifyWs({ url: 'ftp://not-a-ws-url' });

    expect(result.connected).toBe(false);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid URL scheme');
    expect(result.messages).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Headers
// ---------------------------------------------------------------------------

describe('verifyWs - headers', () => {
  it('passes headers object in the options argument when headers are provided', async () => {
    const constructorCalls: Array<{ url: string; options: unknown }> = [];

    class CapturingWebSocket extends MockWebSocket {
      constructor(url: string, options?: unknown) {
        super(url, options);
        constructorCalls.push({ url, options });
      }
    }
    vi.stubGlobal('WebSocket', CapturingWebSocket);

    const promise = verifyWs({
      url: 'ws://example.com/ws',
      headers: { Authorization: 'Bearer token123', 'X-Custom': 'value' },
    });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();
    await promise;

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].url).toBe('ws://example.com/ws');
    expect((constructorCalls[0].options as { headers: Record<string, string> }).headers).toEqual({
      Authorization: 'Bearer token123',
      'X-Custom': 'value',
    });
  });

  it('does not pass an options argument when no headers are provided', async () => {
    const constructorCalls: Array<{ url: string; options: unknown }> = [];

    class CapturingWebSocket extends MockWebSocket {
      constructor(url: string, options?: unknown) {
        super(url, options);
        constructorCalls.push({ url, options });
      }
    }
    vi.stubGlobal('WebSocket', CapturingWebSocket);

    const promise = verifyWs({ url: 'ws://example.com/ws' });

    await Promise.resolve();
    lastWs!._triggerOpen();
    await flush();
    await promise;

    expect(constructorCalls).toHaveLength(1);
    expect(constructorCalls[0].options).toBeUndefined();
  });
});
