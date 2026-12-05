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
    let socket = null, retry, heartbeat, attempt = 0, stopped = true;
    function scheduleRetry() {
      if (stopped || retry !== undefined) return;
      onState('disconnected');
      const delay = Math.min(30000, 750 * 2 ** Math.min(attempt++, 6));
      retry = timers.setTimeout(() => { retry = undefined; connect(); }, delay);
    }
    function connect() {
      if (stopped || socket) return;
      onState('connecting');
      let current;
      try { current = new Socket(url); } catch { scheduleRetry(); return; }
      socket = current;
      let lastSeen = Date.now();
      current.onopen = () => {
        if (socket !== current || stopped) return;
        attempt = 0; lastSeen = Date.now(); onState('connected'); onSync();
        heartbeat = timers.setInterval(() => {
          if (socket !== current) return;
          if (Date.now() - lastSeen > 60000) current.close();
          else if (current.readyState === 1) current.send(JSON.stringify({ type: 'ping' }));
        }, 25000);
      };
      current.onmessage = message => {
        if (socket !== current || stopped) return;
        lastSeen = Date.now();
        let event;
        try { event = JSON.parse(message.data); } catch { return; }
        if (typeof event?.type === 'string' && event.type !== 'pong') onEvent(event);
      };
      current.onerror = () => { if (socket === current) current.close(); };
      current.onclose = () => {
        if (socket !== current) return;
        socket = null;
        timers.clearInterval(heartbeat);
        scheduleRetry();
      };
    }
    return {
      start() { if (stopped) { stopped = false; connect(); } },
      stop() {
        stopped = true;
        timers.clearTimeout(retry); retry = undefined;
        timers.clearInterval(heartbeat);
        const current = socket; socket = null; current?.close();
      },
      get state() { return socket?.readyState; }
    };
  }

  // Reflect the server's one-input and single-next-step rules while editing.
  function connectionProblem(first, other, edges, isExecutionEdge) {
    if (first.direction === other.direction) return 'Connect an output to an input.';
    const [out, input] = first.direction === 'out' ? [first, other] : [other, first];
    // 'any' accepts any data type (never execution flow), matching the server rule in builder-extensions.js.
    const compatible = out.type === input.type || (out.type !== 'exec' && input.type !== 'exec' && (out.type === 'any' || input.type === 'any'));
    if (!compatible) return 'Those sockets carry different types.';
    if (out.nodeId === input.nodeId) return 'A node cannot connect to itself.';
    if (edges.some(edge => edge.to === input.nodeId && edge.toSocket === input.socketId))
      return 'This input already has a connection. Remove it before choosing another source.';
    if (out.type !== 'exec') return '';
    if (edges.some(edge => edge.from === out.nodeId && edge.fromSocket === out.socketId))
      return 'This flow output already has a connection. Use a branch node for multiple paths.';
    const adjacency = new Map();
    for (const edge of edges.filter(isExecutionEdge)) {
      if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
      adjacency.get(edge.from).push(edge.to);
    }
    const pending = [input.nodeId], seen = new Set();
    while (pending.length) {
      const id = pending.pop();
      if (id === out.nodeId) return 'This connection would create an execution cycle. Use a bounded repeat node.';
      if (seen.has(id)) continue;
      seen.add(id);
      pending.push(...(adjacency.get(id) || []));
    }
    return '';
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
  root.AharaneCore = { mergeMessages, createLiveConnection, conversationName, reconcileMessages, connectionProblem };
})(globalThis);
