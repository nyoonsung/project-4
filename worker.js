export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/rooms/")) {
      const code = url.pathname.split("/").filter(Boolean).at(-1).toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) return new Response("잘못된 방 코드입니다.", {status:400});
      const id = env.GAME_ROOMS.idFromName(code);
      return env.GAME_ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class GameRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket 연결이 필요합니다.", {status:426});
    }
    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= 2) return new Response("이 방은 이미 가득 찼습니다.", {status:409});
    const hasHost = sockets.some((socket) => socket.deserializeAttachment()?.role === "host");
    const role = hasHost ? "guest" : "host";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({role, connectedAt:Date.now()});
    server.send(JSON.stringify({type:"connected",role}));
    for (const socket of sockets) {
      try { socket.send(JSON.stringify({type:"peer-joined",role})); } catch {}
    }
    return new Response(null,{status:101,webSocket:client});
  }

  webSocketMessage(socket, message) {
    let payload;
    try { payload = JSON.parse(message); } catch { return; }
    const attachment = socket.deserializeAttachment() || {};
    if (payload.type === "ping") {
      socket.send(JSON.stringify({type:"pong",at:Date.now()}));
      return;
    }
    if (payload.type === "state" && attachment.role !== "host") return;
    if (!["state","action","clock","leave"].includes(payload.type)) return;
    const outgoing = JSON.stringify({
      type:payload.type,
      payload:payload.payload ?? null,
      at:Date.now()
    });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === socket) continue;
      try { peer.send(outgoing); } catch {}
    }
  }

  webSocketClose(socket, code, reason) {
    const attachment = socket.deserializeAttachment() || {};
    const notice = JSON.stringify({type:"peer-disconnected",role:attachment.role,code,reason:String(reason||"")});
    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== socket) { try { peer.send(notice); } catch {} }
    }
  }

  webSocketError(socket) {
    try { socket.close(1011,"connection error"); } catch {}
  }
}
