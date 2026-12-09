/* El anfitrión ejecuta la simulación. El invitado recibe el lienzo y envía sus controles. */
G.LAN = (() => {
  const maxFrame = 256000;
  let connection = null, attempt = 0, videoController = null;

  async function join(action, code, handlers, address = '') {
    close();
    const request = attempt;
    let origin = document.baseURI;
    if (window.PokeSurvivorDesktop) origin = (await window.PokeSurvivorDesktop.lan(action, address)) + '/';
    else if (!/^https?:$/.test(location.protocol) || location.hostname === 'appassets.androidplatform.net') {
      throw Error('Abre el enlace de la sala en el navegador o inicia el servidor LAN en un ordenador.');
    }
    const response = await fetch(new URL('lan/room', origin), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, code, version: 1 }), signal: AbortSignal.timeout(6000)
    });
    const data = { ...await response.json(), origin };
    if (!response.ok) throw Error(data.error || 'No se pudo acceder a la sala.');
    if (request !== attempt) {
      post(data, { type: 'leave' }, true);
      throw Error('Se canceló la conexión.');
    }
    const source = new EventSource(new URL('lan/events?token=' + encodeURIComponent(data.token), origin));
    const current = connection = { ...data, source };
    source.onmessage = event => {
      if (current === connection) handlers.message(JSON.parse(event.data));
    };
    source.onopen = () => { if (current === connection) handlers.status(true, false); };
    source.onerror = () => {
      if (current === connection) handlers.status(false, source.readyState === EventSource.CLOSED);
    };
    return data;
  }

  function post(peer, message, keepalive = false) {
    return fetch(new URL('lan/send', peer.origin), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Room-Token': peer.token },
      body: JSON.stringify(message), keepalive, signal: AbortSignal.timeout(4500)
    }).then(response => response.ok).catch(() => false);
  }

  function send(message) {
    return connection ? post(connection, message) : Promise.resolve(false);
  }

  function sendFrame(blob, number) {
    if (!connection) return Promise.resolve(false);
    return fetch(new URL('lan/video', connection.origin), {
      method: 'POST', headers: { 'X-Room-Token': connection.token, 'X-Frame-Number': String(number) },
      body: blob, signal: AbortSignal.timeout(1800)
    }).then(response => response.ok).catch(() => false);
  }

  async function readFrames(response, onFrame) {
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const header = new Uint8Array(4);
    const length = new DataView(header.buffer);
    let frame = null, used = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) return;
        let newest;
        for (let offset = 0; offset < value.length;) {
          const target = frame || header;
          const count = Math.min(target.length - used, value.length - offset);
          target.set(value.subarray(offset, offset + count), used);
          offset += count; used += count;
          if (used !== target.length) continue;
          used = 0;
          if (frame) { newest = frame; frame = null; }
          else {
            const size = length.getUint32(0);
            if (size < 4 || size > maxFrame) return;
            frame = new Uint8Array(size);
          }
        }
        if (newest) onFrame(new Blob([newest], { type: 'image/jpeg' }));
      }
    } finally { await reader.cancel().catch(() => {}); }
  }

  function stopVideo() {
    videoController?.abort();
    videoController = null;
  }

  function startVideo(onFrame) {
    stopVideo();
    if (!connection) return;
    const url = new URL('lan/video?token=' + encodeURIComponent(connection.token), connection.origin);
    const controller = videoController = new AbortController();
    const receive = () => {
      if (controller.signal.aborted) return;
      fetch(url, { signal: controller.signal }).then(response => readFrames(response, onFrame)).catch(() => {})
        .finally(() => { if (!controller.signal.aborted) setTimeout(receive, 700); });
    };
    receive();
  }

  function close() {
    stopVideo();
    attempt++;
    if (!connection) return;
    const peer = connection;
    connection = null;
    peer.source.close();
    post(peer, { type: 'leave' }, true);
  }

  addEventListener('pagehide', close);
  return { join, send, sendFrame, startVideo, stopVideo, close, maxFrame };
})();
