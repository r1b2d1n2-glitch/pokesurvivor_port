G.Coop = (() => {
  const $ = G.UI.$;
  const colors = ['#7bdcff', '#ffbc70'];
  const wasd = ['keya', 'keyd', 'keyw', 'keys'];
  const arrows = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'];
  const sticks = [null, null], padEdges = [];
  let party = null, room = null, guest = false;
  let remoteCycle = 0, inputPending = false, lastInput = 0;
  let remote = [0, 0], remoteAt = 0;
  const frameInterval = 1000 / 60;
  const videoWidths = [768, 896, 1080, 1280];
  const maxVideoLevel = videoWidths.length - 1;
  let projection = null, framesInFlight = 0, nextFrameAt = 0;
  let videoLevel = maxVideoLevel, videoCost = 16, nextAdjustment = 0;
  let frameNumber = 0, latestEncoded = 0;
  let lastPicture = null, pendingPicture = null, queuedPicture = null;
  const decodedPictures = [];
  let lastDecodedAt = 0;
  let paintedPicture = null, paintedWidth = 0, paintedHeight = 0, paintedDpr = 0;
  let choice = null, choicePacket = null, choiceNumber = 0, connected = false;
  let joining = false, joinAttempt = 0;
  let guestPowers = null, powerSequence = 0, powerRequest = null;
  const paintedSlots = ['', ''];
  let sentPowers = '', powersInFlight = false, retryPowersAt = 0;

  function setStatus(message) { $('coop-status').textContent = message; }

  function open() {
    leave();
    $('coop-room-code').value = new URL(location.href).searchParams.get('sala') || '';
    const desktop = Boolean(window.PokeSurvivorDesktop);
    $('coop-room-address-label').classList.toggle('hidden', !desktop);
    const address = $('coop-room-address');
    address.classList.toggle('hidden', !desktop);
    address.disabled = !desktop;
    address.required = desktop;
    address.oninput = () => {
      try {
        const code = new URL(address.value).searchParams.get('sala');
        if (code && /^[0-9a-f]{6}$/i.test(code)) $('coop-room-code').value = code;
      } catch {}
    };
    choose('home');
    G.UI.show('scr-coop');
    $('coop-box').scrollTop = 0;
    $('coop-local-button').onclick = () => {
      choose('local');
      renderPicker($('coop-local-p1'), 0);
      renderPicker($('coop-local-p2'), 1);
    };
    $('coop-lan-button').onclick = () => choose('lan');
    $('coop-local-start').onclick = () => {
      const players = [readPicker($('coop-local-p1')), readPicker($('coop-local-p2'))];
      const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
      start({ id, players, mode: $('coop-local-mode').value, transport: 'local' });
    };
    $('coop-lan-create').onclick = () => enterRoom('create');
    $('coop-lan-join').onsubmit = e => { e.preventDefault(); enterRoom('join'); };
    if ($('coop-room-code').value) choose('lan');
    $('coop-room-leave').onclick = open;
    $('coop-menu-back').onclick = () => { leave(); G.Flow.goMenu(); };
    $('coop-result-back').onclick = () => { leave(); G.Flow.goMenu(); open(); };
    $('coop-guest-leave').onclick = () => { leave(); G.Flow.goMenu(); open(); };
    wireControls();
  }

  function choose(panel) {
    for (const id of ['home', 'local', 'lan', 'room']) $('coop-' + id).classList.toggle('hidden', id !== panel);
    $('coop-server-help').classList.toggle('hidden', location.protocol !== 'file:' || Boolean(window.PokeSurvivorDesktop));
    setStatus('');
  }

  function renderPicker(box, index) {
    box.replaceChildren($('coop-picker-template').content.cloneNode(true));
    const save = G.DB.save;
    const pkmn = Object.keys(save.owned).map(Number).filter(dex => G.DEX_BY[dex]);
    if (!pkmn.includes(save.partner)) pkmn.unshift(save.partner);
    pkmn.sort((a, b) => G.DEX_BY[a].name.localeCompare(G.DEX_BY[b].name, G.I18n.lang));
    box.querySelector('h3').textContent = 'P' + (index + 1);
    const pokemon = box.querySelector('[data-pokemon]');
    const skin = box.querySelector('[data-skin]');
    pokemon.replaceChildren(...pkmn.map(dex => new Option(G.DEX_BY[dex].name, dex)));
    pokemon.value = save.partner;
    const show = () => {
      const dex = Number(pokemon.value), value = skin.value;
      G.UI.sprite(box.querySelector('canvas'), dex, { scale: 3, hero: true, lively: true,
        skin: value, shiny: value === 'shiny' });
    };
    const refresh = () => {
      const dex = Number(pokemon.value);
      G.ShopUI.picker(skin, dex, (dex === save.partner && save.partnerShiny ? 'shiny' : save.skins.equipped[dex]), true);
      show();
    };
    pokemon.onchange = () => { refresh(); selectionChanged(); };
    skin.onchange = () => { show(); selectionChanged(); };
    refresh();
  }

  function readPicker(box) {
    return { dex: Number(box.querySelector('[data-pokemon]').value), skin: box.querySelector('[data-skin]').value };
  }

  function selectionChanged() {
    if (!room || guest || party) return;
    room.ready = false;
    updateReady();
    sendSelection();
  }

  function updateReady() {
    $('coop-ready').setAttribute('aria-pressed', String(room.ready));
    $('coop-ready').textContent = room.ready ? 'Listo ✓' : 'Marcar como listo';
  }

  function sendSelection() {
    G.LAN.send({ type: 'select', ...readPicker($('coop-room-picker')), ready: room.ready });
  }

  async function enterRoom(action) {
    if (joining) return;
    joining = true;
    const attempt = ++joinAttempt;
    setStatus('Conectando…');
    try {
      const data = await G.LAN.join(action, $('coop-room-code').value, { message, status }, $('coop-room-address').value);
      if (attempt !== joinAttempt) return;
      room = { ...data, ready: false };
      choose('room');
      $('coop-room-id').textContent = data.code;
      const link = $('coop-room-link');
      const currentAddress = new URL('./', data.origin);
      const localHost = /^(?:localhost|127\.|\[::1\])/.test(currentAddress.hostname);
      const address = localHost && data.addresses.length ? data.addresses[0] : currentAddress;
      link.href = new URL('./?sala=' + data.code, address);
      link.textContent = link.href;
      $('coop-room-mode-label').classList.toggle('hidden', data.role === 1);
      $('coop-room-start').classList.toggle('hidden', data.role === 1);
      $('coop-room-start').disabled = true;
      $('coop-room-start').onclick = async () => {
        if (!await G.LAN.send({ type: 'start' })) setStatus('Espera a que ambos jugadores estén conectados y listos.');
      };
      $('coop-room-mode').onchange = () => G.LAN.send({ type: 'mode', mode: $('coop-room-mode').value });
      $('coop-ready').onclick = () => { room.ready = !room.ready; updateReady(); sendSelection(); };
      $('coop-room-other').textContent = 'Esperando al otro jugador…';
      renderPicker($('coop-room-picker'), data.role);
      updateReady();
      sendSelection();
    } catch (error) {
      if (attempt === joinAttempt) setStatus(error.message || 'No se pudo conectar con el servidor LAN.');
    } finally { if (attempt === joinAttempt) joining = false; }
  }

  function status(ok, closed) {
    connected = ok;
    if (ok) {
      if (room && !party && !guest) sendSelection();
      if (party && choicePacket) publishChoice(choicePacket);
      setStatus('');
      $('coop-notice').classList.add('hidden');
      return;
    }
    const message = closed ? 'Se cerró la conexión LAN.' : 'Conexión interrumpida. Reconectando…';
    setStatus(message);
    if (party || guest) notice(message);
    if (closed) disconnected();
  }

  function disconnected() {
    if (guest) { guest = false; hideControls(); showDisconnected(); }
    else if (party?.transport === 'lan' && G.Game.state !== 'over') {
      G.Game.leaveCoopPlayer();
      notice('Se perdió la conexión LAN. P1 puede continuar.');
    } else if (room) {
      G.LAN.close();
      room = null;
      choose('lan');
      setStatus('La sala LAN se ha cerrado.');
    }
  }

  function message(packet) {
    if (!room) return;
    switch (packet.type) {
      case 'lobby': {
        const other = packet.players[1 - room.role];
        const player = other && G.DEX_BY[other.dex];
        const style = other && (G.Skins.variant(other.dex, other.skin)?.name || (other.skin === 'shiny' ? 'Shiny' : 'Color original'));
        $('coop-room-other').textContent = player ? `P${2 - room.role} · ${player.name} · ${style} · ${other.ready ? 'Listo ✓' : 'Eligiendo…'}`
          : 'Esperando al otro jugador…';
        if (room.role === 0) $('coop-room-mode').value = packet.mode;
        $('coop-room-mode-name').textContent = packet.mode === 'arena' ? 'Arena · Supervivencia de jefes' : 'Mazmorra';
        $('coop-room-start').disabled = !(packet.players.length === 2 && packet.players.every(p => p?.ready));
        break;
      }
      case 'start':
        if (room.role === 0) start({ id: packet.run, players: packet.players, mode: packet.mode, transport: 'lan' });
        else {
          guest = true;
          room.run = packet.run;
          G.UI.hideAll(); G.UI.chrome(false); G.Audio.music(null);
          showControls();
          notice('Conectado. Esperando la imagen del anfitrión…');
          G.LAN.startVideo(receivePicture);
        }
        break;
      case 'input':
        remote = G.U.norm(packet.x, packet.y).map(value => value * Math.min(1, Math.hypot(packet.x, packet.y)));
        remoteAt = performance.now();
        if (packet.cycle !== remoteCycle) {
          remoteCycle = packet.cycle;
          G.Game.everyone()[1]?.cycle(1);
        }
        break;
      case 'power':
        if (party?.transport === 'lan' && G.Game.state === 'playing') G.Game.everyone()[1]?.setActive(packet.slot);
        break;
      case 'loadout':
        if (guest) {
          guestPowers = packet;
          powerRequest = null;
          renderPowers(packet);
        }
        break;
      case 'frame': if (guest) receivePicture(packet.frame); break;
      case 'choice': if (guest) {
        if (!packet.cards.length && !packet.waiting) G.UI.hide('scr-coop-choice');
        else showChoice(packet.cards, packet.waiting ? 'Esperando a P1…' : 'P2 · Elige una mejora',
          index => G.LAN.send({ type: 'pick', choice: packet.choice, index }).then(ok => { if (!ok) notice('No se pudo enviar la elección.'); }));
      } break;
      case 'pick': if (choice?.player === 1 && choice.id === packet.choice) pick(packet.index); break;
      case 'result': if (guest && packet.run === room.run) {
        guest = false;
        showResult(packet, [1]);
      } break;
      case 'left':
        if (guest || packet.role === 0) disconnected();
        else if (party) {
          G.Game.leaveCoopPlayer();
          notice('P2 salió de la sala. P1 puede continuar.');
        } else setStatus('P2 salió de la sala.');
        break;
    }
  }

  function start(config) {
    guest = false; choice = null; choicePacket = null;
    remote = [0, 0]; remoteAt = 0; remoteCycle = 0;
    videoLevel = maxVideoLevel; videoCost = 16; nextAdjustment = 0; nextFrameAt = 0;
    framesInFlight = 0; frameNumber = 0; latestEncoded = 0;
    sentPowers = ''; powersInFlight = false; retryPowersAt = 0;
    party = config;
    G.Game.startRun(config.mode === 'arena' ? 'survival' : null, undefined, config);
    showControls();
  }

  function leave() {
    joinAttempt++; joining = false;
    G.LAN.close();
    party = null; room = null; guest = false; choice = null; choicePacket = null; connected = false;
    framesInFlight = 0; inputPending = false;
    guestPowers = null; powerRequest = null; powerSequence = 0;
    $('coop-power-slots').replaceChildren();
    $('coop-power-slots-p2').replaceChildren();
    paintedSlots.fill('');
    lastPicture = null; pendingPicture = null; queuedPicture = null; paintedPicture = null; decodedPictures.length = 0;
    hideControls();
  }

  function padAxis(index) {
    const pad = G.Gamepads.players()[index];
    if (!pad) { padEdges[index] = false; return [0, 0]; }
    const button = i => Boolean(pad.buttons[i]?.pressed);
    const next = button(0) || button(5);
    const prev = button(4);
    const edges = (next ? 1 : 0) | (prev ? 2 : 0);
    const pressed = edges & ~padEdges[index];
    if (pressed) cycleMove(index, pressed & 2 ? -1 : 1);
    padEdges[index] = edges;
    const x = (button(15) ? 1 : button(14) ? -1 : pad.axes[0]) || 0;
    const y = (button(13) ? 1 : button(12) ? -1 : pad.axes[1]) || 0;
    const magnitude = Math.hypot(x, y);
    const strength = G.U.clamp((magnitude - 0.22) / 0.78, 0, 1);
    return magnitude ? [x / magnitude * strength, y / magnitude * strength] : [0, 0];
  }

  function movement(index) {
    if (sticks[index]) return sticks[index].axis;
    const keys = !guest && party?.transport === 'local' ? (index ? arrows : wasd) : [...wasd, ...arrows];
    const held = key => G.Input.held(key);
    const x = +held(keys[1]) - +held(keys[0]) + (keys.length > 4 ? +held(keys[5]) - +held(keys[4]) : 0);
    const y = +held(keys[3]) - +held(keys[2]) + (keys.length > 4 ? +held(keys[7]) - +held(keys[6]) : 0);
    const pad = padAxis(index);
    return x || y ? G.U.norm(x, y) : pad;
  }

  function axis(player, index) {
    if (document.hidden && party.transport !== 'lan') return [0, 0];
    const v = index === 1 && party.transport === 'lan' ?
      (performance.now() - remoteAt < 400 ? remote : [0, 0]) : movement(index);
    const other = G.Game.everyone()[1 - index];
    if (!other || other.dead) return v;
    const dx = player.x - other.x, dy = player.y - other.y, distance = Math.hypot(dx, dy);
    const limit = tetherLimit();
    const stretch = G.U.clamp((distance - limit * 0.73) / (limit * 0.27), 0, 1);
    if (!stretch || !distance) return v;
    const outward = Math.max(0, (v[0] * dx + v[1] * dy) / distance) * stretch;
    return [v[0] - outward * dx / distance, v[1] - outward * dy / distance];
  }

  function tetherLimit() { return Math.min(G.Camera.w * 0.70, G.Camera.h * 0.74); }

  function camera(dt) {
    const players = G.Game.everyone();
    const live = players.filter(p => !p.dead);
    if (live.length === 2) {
      const [a, b] = live;
      const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
      const excess = Math.max(0, distance - tetherLimit());
      if (excess) {
        const pull = excess / distance * Math.min(0.5, dt * 12);
        a.x += dx * pull; a.y += dy * pull; G.World.collide(a);
        b.x -= dx * pull; b.y -= dy * pull; G.World.collide(b);
      }
    }
    const active = live.length ? live : players;
    const x = active.reduce((sum, p) => sum + p.x, 0) / active.length;
    const y = active.reduce((sum, p) => sum + p.y, 0) / active.length;
    const arena = G.Arena.run;
    if (arena?.phase === 'entry') {
      const gate = G.Coliseum.gates[arena.gate];
      G.Camera.follow(x * 0.55 + gate.x * 0.40, y * 0.55 + gate.y * 0.40, dt);
    } else G.Camera.follow(x, y, dt);
  }

  function wireControls() {
    for (let i = 0; i < 2; i++) {
      const el = $('coop-stick-' + i);
      const press = e => {
        if (sticks[i] || e.pointerType === 'mouse') return;
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch {}
        const rect = el.getBoundingClientRect();
        sticks[i] = { id: e.pointerId, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, axis: [0, 0] };
        move(e);
      };
      const move = e => {
        const stick = sticks[i];
        if (!stick || e.pointerId !== stick.id) return;
        const x = e.clientX - stick.x, y = e.clientY - stick.y, distance = Math.hypot(x, y) || 1;
        const strength = Math.min(1, distance / 30), offset = 29 * strength;
        stick.axis = [x / distance * strength, y / distance * strength];
        el.firstElementChild.style.transform = `translate(${x / distance * offset}px, ${y / distance * offset}px)`;
      };
      el.onpointerdown = press;
      el.onpointermove = move;
      el.onpointerup = el.onpointercancel = el.onlostpointercapture = e => {
        if (sticks[i]?.id === e.pointerId) resetStick(i);
      };
    }
    $('coop-control-pause').onclick = () => G.Game.togglePause();
  }

  function resetStick(i) {
    sticks[i] = null;
    $('coop-stick-' + i)?.firstElementChild.style.removeProperty('transform');
  }
  addEventListener('blur', () => { resetStick(0); resetStick(1); });

  function showControls() {
    $('coop-controls').classList.remove('hidden');
    const local = party?.transport === 'local';
    $('coop-controls').classList.toggle('two', local);
    $('coop-controls').classList.toggle('guest', guest);
    $('coop-controls').classList.toggle('lan', !local);
    $('coop-powers-p2').classList.toggle('hidden', !local);
    $('coop-power-title').textContent = guest ? 'P2 · Poderes' : 'P1 · Poderes';
    $('coop-stick-0').setAttribute('aria-label', guest ? 'Joystick P2' : 'Joystick P1');
    $('coop-guest-exit').classList.toggle('hidden', !guest);
    resetStick(0); resetStick(1);
  }

  function hideControls() {
    G.LAN.stopVideo();
    for (const id of ['coop-controls', 'coop-guest-exit', 'coop-notice']) $(id)?.classList.add('hidden');
    resetStick(0); resetStick(1);
  }

  function setPower(slot, index = 0) {
    if (guest) {
      if (!guestPowers?.slots[slot] || G.UI.isOpen('scr-coop-choice') ||
          (powerRequest?.slot ?? guestPowers.active) === slot) return;
      const request = powerRequest = { type: 'power', slot, sequence: ++powerSequence };
      G.LAN.send(request).then(ok => {
        if (powerRequest === request) {
          powerRequest = null;
          if (!ok) notice('No se pudo cambiar de poder.');
        }
      });
    } else if (G.Game.state === 'playing') G.Game.everyone()[index]?.setActive(slot);
  }

  function cycleMove(index, direction = 1) {
    if (guest) {
      const total = guestPowers?.slots.length || 0;
      if (total) setPower(((powerRequest?.slot ?? guestPowers.active) + direction + total) % total);
    } else if (G.Game.state === 'playing') G.Game.everyone()[index]?.cycle(direction);
  }

  function powerKeys() {
    if (G.Input.tap('keyq')) cycleMove(0, -1);
    if (G.Input.tap('keye')) cycleMove(0, 1);
    const local = party?.transport === 'local';
    for (let i = 0; i < 4; i++) {
      if (G.Input.tap('digit' + (i + 1))) setPower(i);
      if (G.Input.tap('numpad' + (i + 1))) setPower(i, local ? 1 : 0);
    }
    if (!local) return;
    if (G.Input.tap('comma')) cycleMove(1, -1);
    if (G.Input.tap('period') || G.Input.tap('numpad0')) cycleMove(1);
  }

  function notice(text) {
    $('coop-notice').textContent = text;
    $('coop-notice').classList.toggle('hidden', !text);
  }

  function showChoice(cards, title, select) {
    $('coop-choice-title').textContent = title;
    $('coop-choice-cards').replaceChildren(...cards.map((card, i) => {
      const button = document.createElement('button');
      button.className = 'btn';
      const name = document.createElement('b');
      const desc = document.createElement('small');
      name.textContent = card.title; desc.textContent = card.desc;
      button.append(name, desc);
      button.onclick = () => select(i);
      return button;
    }));
    G.UI.show('scr-coop-choice');
  }

  function publishChoice(packet) {
    choicePacket = packet;
    G.LAN.send(packet).then(ok => ok || (choicePacket === packet && G.LAN.send(packet))).then(ok => {
      if (!ok && choicePacket === packet && connected) notice('No se pudo sincronizar la mejora con P2.');
    });
  }

  function ask(player, cards, done) {
    const index = player.coopIndex;
    choice = { id: ++choiceNumber, player: index, cards, done };
    if (party.transport === 'lan') {
      const views = index === 1 ? cards.map(({ title, desc }) => ({ title, desc })) : [];
      publishChoice({ type: 'choice', choice: choice.id, cards: views, waiting: index === 0 });
    }
    if (party.transport === 'lan' && index === 1) showChoice([], 'Esperando a P2…');
    else showChoice(cards, `P${index + 1} · Elige una mejora`, pick);
  }

  function pick(index) {
    if (!choice?.cards[index]) return;
    const request = choice;
    choice = null;
    G.UI.hide('scr-coop-choice');
    request.done(request.cards[index]);
    if (party.transport === 'lan' && !choice) publishChoice({ type: 'choice', choice: request.id, cards: [] });
  }

  function skipRemoteChoice() {
    if (choice?.player === 1) pick(0);
  }

  function results(players, seconds, kills, bosses) {
    const loot = players.map(p => ({
      coins: Math.round((Math.floor(seconds / 5) + Math.floor(kills * 0.16) + bosses * 55 + p.coins) * p.coinMul),
      t1: p.t1, t10: p.t10
    }));
    const result = { type: 'result', run: party.id, seconds, kills, bosses, loot };
    const lan = party.transport === 'lan';
    showResult(result, lan ? [0] : [0, 1]);
    if (lan) {
      $('coop-result-back').disabled = true;
      G.LAN.send(result).then(ok => ok || G.LAN.send(result)).then(ok => {
        $('coop-result-back').disabled = false;
        if (!ok) $('coop-reward-note').textContent = 'No se pudo enviar el resultado a P2.';
      });
    }
  }

  function showResult(result, indices) {
    $('coop-result-back').disabled = false;
    hideControls();
    // Una reclamación por perfil y ronda, incluso si el anfitrión reenvía el resultado.
    const allLoot = indices.map(i => result.loot[i]);
    const reward = Object.fromEntries(['coins', 't1', 't10'].map(key => [key, allLoot.reduce((sum, loot) => sum + loot[key], 0)]));
    const saved = G.DB.coopReward(result.run, reward, result.seconds);
    $('coop-result-title').textContent = 'Partida cooperativa terminada';
    $('coop-result-stats').textContent = `${G.U.mmss(result.seconds)} · ${result.kills} derrotados · ${result.bosses} jefes`;
    const list = $('coop-result-loot');
    list.replaceChildren(...indices.map(i => {
      const row = document.createElement('li');
      const loot = result.loot[i];
      row.textContent = `P${i + 1} · ${loot.coins} monedas · ${loot.t1} tickets · ${loot.t10} tickets ×10`;
      return row;
    }));
    $('coop-reward-note').textContent = saved ? '' : 'No se pudo guardar la recompensa.';
    G.UI.show('scr-coop-over');
  }

  function showDisconnected() {
    $('coop-result-title').textContent = 'El anfitrión abandonó la sala';
    $('coop-result-stats').textContent = '';
    $('coop-result-loot').replaceChildren();
    $('coop-reward-note').textContent = '';
    G.UI.show('scr-coop-over');
  }

  function loadout(player) {
    return { type: 'loadout', active: player.active,
      slots: player.slots.map(([move]) => ({ id: move.id, name: move.name, level: move.lvl })) };
  }

  function renderPowers(powers, index = 0) {
    const slots = $(index === 0 ? 'coop-power-slots' : 'coop-power-slots-p2');
    const fingerprint = JSON.stringify(powers.slots);
    if (paintedSlots[index] !== fingerprint) {
      paintedSlots[index] = fingerprint;
      slots.replaceChildren(...powers.slots.map((move, i) => {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'btn';
        button.dataset.slot = i;
        button.innerHTML = G.Icons.html('move:' + move.id, 22);
        const label = document.createElement('span');
        label.textContent = move.name;
        const key = document.createElement('kbd');
        key.textContent = i + 1;
        button.append(key, label);
        button.title = `${i + 1} · ${move.name} · Nv. ${move.level}`;
        button.setAttribute('aria-label', button.title);
        button.onclick = () => setPower(i, index);
        return button;
      }));
    }
    for (const [i, button] of [...slots.children].entries()) {
      const active = i === powers.active;
      if (button.classList.contains('gold') !== active || !button.hasAttribute('aria-pressed')) {
        button.classList.toggle('gold', active);
        button.setAttribute('aria-pressed', String(active));
      }
    }
  }

  function syncPowers(players) {
    renderPowers(loadout(players[0]));
    if (!connected || powersInFlight || performance.now() < retryPowersAt) return;
    const packet = loadout(players[1]);
    const fingerprint = JSON.stringify(packet);
    if (fingerprint === sentPowers) return;
    const current = party;
    powersInFlight = true;
    G.LAN.send(packet).then(ok => {
      if (party !== current) return;
      powersInFlight = false;
      if (ok) sentPowers = fingerprint;
      else retryPowersAt = performance.now() + 350;
    });
  }

  function hostFrame(canvas, now) {
    if (party?.transport !== 'lan' || !connected || framesInFlight >= 3 || now + 1 < nextFrameAt) return;
    // Conserva la cadencia si el monitor refresca a 90, 120 o 144 Hz.
    const skipped = Math.max(0, Math.floor((now - nextFrameAt) / frameInterval));
    nextFrameAt += (skipped + 1) * frameInterval;
    projection ||= document.createElement('canvas');
    const scale = Math.min(1, videoWidths[videoLevel] / canvas.width, 720 / canvas.height);
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    if (projection.width !== width || projection.height !== height) {
      projection.width = width; projection.height = height;
    }
    projection.getContext('2d').drawImage(canvas, 0, 0, width, height);
    const current = party;
    const started = performance.now();
    const number = ++frameNumber;
    framesInFlight++;
    projection.toBlob(async blob => {
      if (party !== current) return;
      try {
        if (number < latestEncoded) return;
        latestEncoded = number;
        const sent = blob && blob.size <= G.LAN.maxFrame && await G.LAN.sendFrame(blob, number);
        if (party !== current) return;
        const finished = performance.now();
        videoCost += ((sent ? finished - started : 60) - videoCost) * 0.075;
        if (finished >= nextAdjustment && videoCost > 30 && videoLevel > 0) {
          videoLevel--;
          nextAdjustment = finished + 700;
        } else if (finished >= nextAdjustment && videoCost < 20 && videoLevel < maxVideoLevel) {
          videoLevel++;
          nextAdjustment = finished + 1500;
        }
      } finally {
        if (party === current) framesInFlight--;
      }
    }, 'image/jpeg', 0.76);
  }

  function receivePicture(frame) {
    if (!guest) return;
    if (pendingPicture) { queuedPicture = frame; return; }
    const img = pendingPicture = new Image();
    const objectUrl = typeof frame === 'string' ? null : URL.createObjectURL(frame);
    const finish = loaded => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (pendingPicture !== img) return;
      if (loaded) {
        lastDecodedAt = performance.now();
        decodedPictures.push(img);
        if (decodedPictures.length > 3) decodedPictures.shift();
      }
      pendingPicture = null;
      const next = queuedPicture;
      queuedPicture = null;
      if (next) receivePicture(next);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = objectUrl || frame;
  }

  function guestFrame(ctx, width, height, dpr, now) {
    if (!G.UI.isOpen('scr-coop-choice')) powerKeys();
    if (connected && !inputPending && now - lastInput >= 55) {
      lastInput = now;
      const blocked = document.hidden || (G.Touch.active && innerHeight > innerWidth) || G.UI.isOpen('scr-coop-choice');
      const [x, y] = blocked ? [0, 0] : movement(0);
      inputPending = true;
      G.LAN.send({ type: 'input', x, y, cycle: 0 }).finally(() => { inputPending = false; });
    }
    // Un fotograma de margen absorbe variaciones entre los relojes de ambos navegadores.
    if (decodedPictures.length > 1 || (decodedPictures.length && (!lastPicture || now - lastDecodedAt > 34))) {
      if (!lastPicture && connected) notice('');
      lastPicture = decodedPictures.shift();
    }
    if (!lastPicture || (paintedPicture === lastPicture && paintedWidth === width &&
        paintedHeight === height && paintedDpr === dpr)) return;
    paintedPicture = lastPicture;
    paintedWidth = width; paintedHeight = height; paintedDpr = dpr;
    const scale = Math.min(width / lastPicture.width, height / lastPicture.height);
    const w = lastPicture.width * scale, h = lastPicture.height * scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#141321'; ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(lastPicture, (width - w) / 2, (height - h) / 2, w, h);
  }

  function draw(ctx, width, height, players, time) {
    if (G.Game.state !== 'over') {
      if (party?.transport === 'lan') syncPowers(players);
      else players.forEach((p, index) => renderPowers(loadout(p), index));
    }
    G.Touch.clearButtons();
    ctx.save();
    ctx.font = '700 13px Pixelify, system-ui';
    for (const [i, p] of players.entries()) {
      const side = i === 0 ? 14 : width - 14;
      const bar = Math.min(160, width / 4);
      const x = i === 0 ? side : side - bar;
      ctx.textAlign = i === 0 ? 'left' : 'right';
      ctx.fillStyle = colors[i];
      ctx.fillText(`P${i + 1} · ${p.mon.name} · Nv. ${p.level}`, side, 22, bar);
      ctx.fillStyle = '#201727'; ctx.fillRect(x, 29, bar, 12);
      ctx.fillStyle = colors[i]; ctx.fillRect(x, 29, bar * p.hp / p.maxHp, 12);
      ctx.fillStyle = '#fff';
      ctx.fillText(p.dead ? 'Caído' : Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp), side, 55);
      const move = p.activeMove();
      if (move) ctx.fillText(move.name, side, 71, bar);
      if (p.item) ctx.fillText(G.Items.BY[p.item].name, side, 86, bar);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#241a2c'; ctx.fillRect(width / 2 - 60, 12, 120, 27);
    ctx.fillStyle = '#fff';
    const arena = G.Arena.run;
    ctx.fillText(arena ? 'Ronda ' + (arena.defeated + 1) : G.U.mmss(time), width / 2, 30);
    const boss = G.EnemyMgr.all().find(e => e.boss && !e.dead);
    if (boss) {
      const bw = Math.min(340, width * 0.48);
      ctx.fillStyle = '#32202a'; ctx.fillRect((width - bw) / 2, 45, bw, 10);
      ctx.fillStyle = '#ffd36e'; ctx.fillRect((width - bw) / 2, 45, bw * Math.max(0, boss.hp / boss.maxHp), 10);
      ctx.fillText(boss.name, width / 2, 70);
    }
    if (arena) G.ArenaUI.drawBanner(ctx, width, height, arena);
    if (G.Game.state === 'paused') {
      ctx.fillStyle = '#241a2c'; ctx.fillRect(width / 2 - 90, height / 2 - 20, 180, 36);
      ctx.fillStyle = '#fff'; ctx.fillText('Partida en pausa', width / 2, height / 2 + 3);
    }
    ctx.restore();
  }

  return { open, leave, axis, camera, keys: powerKeys, ask, pick, skipRemoteChoice, results, hostFrame, guestFrame, draw, colors,
    get party() { return party; }, get guest() { return guest; }, get controlsActive() { return !!party || guest; } };
})();
