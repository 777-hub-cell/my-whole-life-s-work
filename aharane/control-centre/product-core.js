/* Buildless shared primitives: identity, ordering and reconnect coordination. */
(function (root) {
  'use strict';
  function mergeMessages(previous, next, deleted = []) {
    const rows = new Map(previous.map(row => [row.id, row]));
    for (const row of next) if (row?.id) rows.set(row.id, { ...rows.get(row.id), ...row });
    for (const id of deleted) rows.delete(id);
    return [...rows.values()].sort((a, b) => Number(a.timestamp) - Number(b.timestamp) || String(a.id).localeCompare(String(b.id)));
  }
  function createLiveConnection({ url, WebSocket: Socket = root.WebSocket, onEvent, onSync, onState = () => {}, timers = root }) {
    let socket, retry, heartbeat, attempt = 0, stopped = true, lastSeen = 0;
    function connect() {
      if (stopped) return;
      onState('connecting');
      socket = new Socket(url);
      socket.onopen = () => {
        attempt = 0; lastSeen = Date.now(); onState('connected'); onSync();
        heartbeat = timers.setInterval(() => {
          if (Date.now() - lastSeen > 60000) { socket.close(); return; }
          if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'ping' }));
        }, 25000);
      };
      socket.onmessage = message => { lastSeen = Date.now(); try { const event = JSON.parse(message.data); if (event.type !== 'pong') onEvent(event); } catch {} };
      socket.onerror = () => socket.close();
      socket.onclose = () => {
        timers.clearInterval(heartbeat); onState('disconnected');
        if (!stopped) retry = timers.setTimeout(connect, Math.min(30000, 750 * 2 ** Math.min(attempt++, 6)));
      };
    }
    return { start() { if (!stopped) return; stopped = false; connect(); }, stop() { stopped = true; timers.clearTimeout(retry); timers.clearInterval(heartbeat); if (socket) { socket.onclose = null; socket.close(); } }, get state() { return socket?.readyState; } };
  }
  function reconcileMessages(container, html) {
    const template=document.createElement('template');template.innerHTML=html;
    const key=node=>node.dataset?.messageId?'message:'+node.dataset.messageId:node.classList?.contains('day')?'day:'+node.textContent:null;
    const existing=new Map([...container.children].map(node=>[key(node),node]).filter(([id])=>id));
    let cursor=container.firstChild;
    for(const proposed of [...template.content.childNodes]){
      const old=existing.get(key(proposed));let chosen=proposed;
      if(old&&old.innerHTML===proposed.innerHTML&&old.className===proposed.className){chosen=old;for(const [name,value]of Object.entries(proposed.dataset))chosen.dataset[name]=value}
      if(chosen!==cursor)container.insertBefore(chosen,cursor);
      cursor=chosen.nextSibling;
    }
    while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next}
  }
  function conversationName(chat){const group=chat.group===true||String(chat.jid||'').endsWith('@g.us');return group?(chat.subjectKnown===true&&chat.name?chat.name:'WhatsApp group'):(chat.name||String(chat.jid||'').split('@')[0]||'Contact')}
  root.AharaneCore = { mergeMessages, createLiveConnection, conversationName, reconcileMessages };
})(globalThis);
