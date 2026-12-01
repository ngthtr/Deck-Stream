// websocket.js — nguồn dữ liệu thật: nói chuyện với server trên PC qua WebSocket.
// Định dạng message: docs/protocol.md.
//  • tự kết nối lại với backoff 1s → 2s → 5s (tối đa 5s, lặp mãi)
//  • send(cmd) trả về Promise resolve khi nhận ack cùng id (hết hạn → reject)
//  • không nhận được gì trong `staleAfterMs` → coi như rớt mạng, đóng & nối lại
//    (Wi-Fi điện thoại rớt thường không phát sự kiện close ngay)

import { MSG, STATUS, isServerMessage } from '../protocol.js';

/**
 * @param {{
 *   url: string,
 *   ackTimeoutMs?: number,
 *   reconnectDelaysMs?: number[],
 *   staleAfterMs?: number,
 * }} options
 * @returns {import('../protocol.js').DataSource}
 */
export function createSource(options) {
  const url = options.url;
  const ackTimeoutMs = options.ackTimeoutMs || 5000;
  const delays = options.reconnectDelaysMs || [1000, 2000, 5000];
  const staleAfterMs = options.staleAfterMs || 10000;

  let ws = null;
  let onMessage = null;
  let onStatus = null;
  let attempt = 0;
  let retryTimer = 0;
  let staleTimer = 0;
  let stopped = true;
  /** @type {Map<string, {resolve:Function, reject:Function, timer:number}>} */
  const pending = new Map();

  function status(s) {
    if (onStatus) onStatus(s);
  }

  function open() {
    clearTimeout(retryTimer);
    if (stopped) return;
    status(STATUS.CONNECTING);
    let sock;
    try {
      sock = new WebSocket(url);
    } catch (err) {
      console.warn('[ws] invalid URL:', url, err);
      scheduleRetry();
      return;
    }
    ws = sock;

    sock.onopen = () => {
      if (ws !== sock) return;
      attempt = 0;
      status(STATUS.ONLINE);
      armStale();
    };

    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      armStale();
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (!isServerMessage(msg)) return;
      if (msg.type === MSG.ACK) {
        const p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          clearTimeout(p.timer);
          p.resolve(msg);
        }
        return;
      }
      if (onMessage) onMessage(msg);
    };

    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      clearTimeout(staleTimer);
      failAll('disconnected');
      if (stopped) return;
      status(STATUS.OFFLINE);
      scheduleRetry();
    };

    sock.onerror = () => {
      /* onclose sẽ được gọi ngay sau */
    };
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (stopped) return;
    const d = delays[Math.min(attempt, delays.length - 1)];
    attempt++;
    retryTimer = setTimeout(open, d);
  }

  function armStale() {
    clearTimeout(staleTimer);
    staleTimer = setTimeout(() => {
      if (ws) {
        console.warn('[ws] no data for too long → reconnecting');
        try {
          ws.close();
        } catch (e) { /* bỏ qua */ }
        // một số trình duyệt không gọi onclose khi mạng đã chết → tự xử lý
        const dead = ws;
        setTimeout(() => {
          if (ws === dead && dead.onclose) dead.onclose();
        }, 1000);
      }
    }, staleAfterMs);
  }

  function failAll(reason) {
    pending.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    });
    pending.clear();
  }

  // Có mạng trở lại / mở lại màn hình → thử nối ngay thay vì đợi hết backoff
  function nudge() {
    if (!stopped && !ws) {
      attempt = 0;
      open();
    }
  }
  function onVisibility() {
    if (!document.hidden) nudge();
  }

  return {
    connect(onMsg, onStat) {
      onMessage = onMsg;
      onStatus = onStat;
      stopped = false;
      attempt = 0;
      window.addEventListener('online', nudge);
      document.addEventListener('visibilitychange', onVisibility);
      open();
    },

    send(cmd) {
      return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== 1) {
          reject(new Error('offline'));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(cmd.id);
          reject(new Error('ack-timeout'));
        }, ackTimeoutMs);
        pending.set(cmd.id, { resolve, reject, timer });
        try {
          ws.send(JSON.stringify(cmd));
        } catch (err) {
          clearTimeout(timer);
          pending.delete(cmd.id);
          reject(err);
        }
      });
    },

    disconnect() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(staleTimer);
      window.removeEventListener('online', nudge);
      document.removeEventListener('visibilitychange', onVisibility);
      failAll('closed');
      if (ws) {
        const s = ws;
        ws = null;
        try {
          s.close();
        } catch (e) { /* bỏ qua */ }
      }
      onMessage = null;
      onStatus = null;
    },
  };
}
