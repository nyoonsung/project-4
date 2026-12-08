function safeSnapshot(state,recipientRole) {
  const snapshot=structuredClone(state);
  const ownSide=recipientRole==="host"?0:1;
  for(let side=0;side<snapshot.players.length;side++) {
    if(side===ownSide)continue;
    const player=snapshot.players[side];
    player.hand=(player.hand||[]).map(()=>({hidden:true}));
    player.deck=(player.deck||[]).map(()=>null);
  }
  return snapshot;
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname.startsWith("/api/rooms/")) {
      const code=url.pathname.split("/").filter(Boolean).at(-1).toUpperCase();
      if(!/^[A-Z0-9]{6}$/.test(code))return new Response("잘못된 방 코드입니다.",{status:400});
      const id=env.GAME_ROOMS.idFromName(code);
      return env.GAME_ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class GameRoom {
  constructor(ctx,env) {
    this.ctx=ctx;
    this.env=env;
  }

  async fetch(request) {
    if(request.headers.get("Upgrade")!=="websocket")return new Response("WebSocket 연결이 필요합니다.",{status:426});
    const url=new URL(request.url);
    const requestedRole=url.searchParams.get("role");
    const sockets=this.ctx.getWebSockets();
    if(sockets.length>=2)return new Response("이 방은 이미 가득 찼습니다.",{status:409});
    const connectedRoles=new Set(sockets.map(socket=>socket.deserializeAttachment()?.role).filter(Boolean));
    const initialized=Boolean(await this.ctx.storage.get("initialized"));
    let role=requestedRole;
    if(!initialized)role="host";
    else if(!role) {
      if(connectedRoles.has("host")&&!connectedRoles.has("guest"))role="guest";
      else return new Response("재접속 역할 정보가 필요합니다.",{status:409});
    }
    if(role!=="host"&&role!=="guest")return new Response("잘못된 참가 역할입니다.",{status:400});
    if(connectedRoles.has(role))return new Response("같은 역할의 플레이어가 이미 접속해 있습니다.",{status:409});
    if(!initialized)await this.ctx.storage.put("initialized",true);

    const lastState=await this.ctx.storage.get("lastState");
    const pair=new WebSocketPair();
    const [client,server]=Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({role,connectedAt:Date.now()});
    server.send(JSON.stringify({type:"connected",role}));

    if(lastState) {
      const snapshot=role==="host"?lastState:safeSnapshot(lastState,role);
      server.send(JSON.stringify({type:"state",payload:snapshot,restored:true,at:Date.now()}));
      for(const peer of sockets) {
        try {
          peer.send(JSON.stringify({type:"peer-reconnected",role,at:Date.now()}));
          if(role==="host"&&peer.deserializeAttachment()?.role==="guest") {
            peer.send(JSON.stringify({type:"state",payload:safeSnapshot(lastState,"guest"),restored:true,at:Date.now()}));
          }
        } catch {}
      }
    } else if(role==="guest") {
      for(const peer of sockets) {
        try { peer.send(JSON.stringify({type:"peer-joined",role,at:Date.now()})); } catch {}
      }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete("disconnectedRole");
    return new Response(null,{status:101,webSocket:client});
  }

  async webSocketMessage(socket,message) {
    let payload;
    try { payload=JSON.parse(message); } catch { return; }
    const role=socket.deserializeAttachment()?.role;
    if(payload.type==="ping") {
      socket.send(JSON.stringify({type:"pong",at:Date.now()}));
      return;
    }
    const peers=this.ctx.getWebSockets().filter(peer=>peer!==socket);
    if(payload.type==="deck"&&role==="guest") {
      const host=peers.find(peer=>peer.deserializeAttachment()?.role==="host");
      const deck=Array.isArray(payload.payload)?{deckIds:payload.payload}:payload.payload;
      if(host&&Array.isArray(deck?.deckIds)) {
        try { host.send(JSON.stringify({type:"guest-deck",payload:{deckIds:deck.deckIds,playerId:String(deck.playerId||"guest")},at:Date.now()})); } catch {}
      }
      return;
    }
    if(payload.type==="state"&&role==="host"&&payload.payload) {
      await this.ctx.storage.put("lastState",payload.payload);
      const guest=peers.find(peer=>peer.deserializeAttachment()?.role==="guest");
      if(guest) {
        try { guest.send(JSON.stringify({type:"state",payload:safeSnapshot(payload.payload,"guest"),at:Date.now()})); } catch {}
      }
      return;
    }
    if(payload.type==="action"&&role==="guest") {
      const host=peers.find(peer=>peer.deserializeAttachment()?.role==="host");
      if(host) {
        try { host.send(JSON.stringify({type:"action",payload:payload.payload??null,at:Date.now()})); } catch {}
      }
      return;
    }
    if(payload.type==="clock"&&role==="host") {
      const guest=peers.find(peer=>peer.deserializeAttachment()?.role==="guest");
      if(guest) {
        try { guest.send(JSON.stringify({type:"clock",payload:payload.payload??null,at:Date.now()})); } catch {}
      }
      return;
    }
    if(payload.type==="leave")await this.notifyDisconnect(role,"leave");
  }

  async notifyDisconnect(role,reason) {
    if(!role)return;
    await this.ctx.storage.put("disconnectedRole",role);
    await this.ctx.storage.setAlarm(Date.now()+60000);
    for(const peer of this.ctx.getWebSockets()) {
      if(peer.deserializeAttachment()?.role===role)continue;
      try { peer.send(JSON.stringify({type:"peer-disconnected",role,reason,deadline:Date.now()+60000})); } catch {}
    }
  }

  async webSocketClose(socket,code,reason) {
    const role=socket.deserializeAttachment()?.role;
    if(role)await this.notifyDisconnect(role,"close");
  }

  webSocketError(socket) {
    try { socket.close(1011,"connection error"); } catch {}
  }

  async alarm() {
    const sockets=this.ctx.getWebSockets();
    if(sockets.length!==1)return;
    const missingRole=await this.ctx.storage.get("disconnectedRole");
    if(!missingRole)return;
    for(const socket of sockets) {
      try { socket.send(JSON.stringify({type:"reconnect-timeout",missingRole,at:Date.now()})); } catch {}
    }
    await this.ctx.storage.delete("disconnectedRole");
  }
}
