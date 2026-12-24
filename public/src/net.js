// Thin WebSocket transport. The game treats the server as the only source of
// truth for health, ammo, scoring and remote movement.
export class Network {
  constructor({ onWelcome, onSnapshot, onError, onClose } = {}) {
    this.onWelcome = onWelcome;
    this.onSnapshot = onSnapshot;
    this.onError = onError;
    this.onClose = onClose;
    this.ws = null;
    this.youId = null;
    this.roomCode = null;
    this.welcomed = false;
  }

  connect({ mode = 'quick', room = '', name = 'ROOK', primary = '' } = {}) {
    this.close();
    this.welcomed = false;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({ mode, name });
    if (room) params.set('room', room);
    if (primary) params.set('primary', primary);
    const url = `${proto}//${location.host}/ws?${params.toString()}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.t === 'welcome') {
          this.youId = msg.id;
          this.roomCode = msg.room;
          this.welcomed = true;
          this.onWelcome?.(msg);
          if (!settled) { settled = true; resolve(msg); }
        } else if (msg.t === 'snapshot') {
          this.onSnapshot?.(msg);
        } else if (msg.t === 'error') {
          this.onError?.(msg.message || 'Connection error');
          if (!settled) { settled = true; reject(new Error(msg.message)); }
        }
      };
      ws.onerror = () => {
        const message = this.welcomed ? 'Connection to the arena was lost.' : 'Could not reach the arena server.';
        this.onError?.(message);
        if (!settled) { settled = true; reject(new Error(message)); }
      };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (!settled) { settled = true; reject(new Error('Connection closed.')); }
        this.onClose?.();
      };
    });
  }

  sendInput(input) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'input', ...input }));
    }
  }

  sendSlot(slot) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'slot', slot }));
    }
  }

  sendReady() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'ready' }));
    }
  }

  close() {
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try { ws.close(); } catch { /* ignore */ }
    }
  }
}
