/* ============ game.js â€” flujo del juego y bucle principal ============
 *
 *   arranque â”€â”€> test de personalidad â”€â”€> menĂº â”€â”€> run â”€â”€> resumen â”€â”€> menĂº
 *                 (sĂ³lo la 1Âª vez)           â”‚
 *                                          â”œâ”€ PokĂ©mon (colecciĂ³n)
 *                                          â”œâ”€ Mejoras
 *                                          â””â”€ Gacha
 *
 * Estados del bucle: 'ui' (menĂºs, con el mundo de fondo), 'playing',
 * 'levelup', 'paused', 'over'.
 */
G.Game = (() => {
  let cv, ctx, dpr = 1, w = 0, h = 0;
  let state = 'ui';
  let time = 0, last = 0, pendingLevels = 0;
  let pl = null, players = [], coop = null;
  const coopChoices = [];
  let caught = [];          // shinies conseguidos en esta run
  let biome = -1;

  const st = { get time() { return time; } };

  // ---------------- arranque ----------------

  function init() {
    cv = document.getElementById('game');
    ctx = cv.getContext('2d');
    resize();
    addEventListener('resize', resize);
    G.Touch.init(cv);
    // En mĂ³vil: al cambiar de app o girarlo en vertical, la partida se pausa.
    document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
    G.RunUI.wirePause(() => { state = 'playing'; G.UI.hideAll(); }, quitRun);
    Backdrop.init();
    last = performance.now();
    requestAnimationFrame(loop);
  }

  function resize() {
    // ResoluciĂ³n interna como mucho Ă—1,5: en pantallas Ă—2 dibujar el doble de
    // pĂ­xeles era de lo que mĂ¡s costaba, y con el pixel art no se nota.
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    w = cv.clientWidth; h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    G.Camera.resize(w, h, dpr);
    checkOrientation();
  }

  /** MĂ³vil en vertical: aviso de girarlo (y pausa). */
  function checkOrientation() {
    const portrait = G.Touch.active && innerHeight > innerWidth;
    const el = document.getElementById('rotate');
    if (!el) return;
    if (portrait && !document.getElementById('rotate-ico').innerHTML) document.getElementById('rotate-ico').innerHTML = G.Icons.html('phone', 48);
    el.classList.toggle('hidden', !portrait);
    if (portrait) autoPause();
  }

  /** Pausa sola (al cambiar de app, girar el mĂ³vil...). */
  function autoPause() {
    G.Touch.reset();
    if (state === 'playing') { state = 'paused'; G.RunUI.showPause(); }
  }

  /** Pausa/continĂºa (tecla Esc o P, o el botĂ³n de pausa del mĂ³vil). */
  function togglePause() {
    if (state === 'playing') { state = 'paused'; G.RunUI.showPause(); G.Audio.sfx('pause'); }
    else if (state === 'paused') { state = 'playing'; G.UI.hideAll(); }
  }

  // ---------------- run ----------------

  function startRun(arenaMode = null, arenaDifficulty, group = null) {
    if (arenaMode && !G.Arena.start(arenaMode, arenaDifficulty, !!group)) return;
    coop = group;
    coopChoices.length = 0;
    if (!arenaMode) G.Arena.reset();
    G.Camera.coliseum = !!arenaMode;
    G.Camera.resize(w, h, dpr);
    const save = G.DB.save;

    G.UI.hideAll();
    G.UI.chrome(false);
    G.FX.clear();
    G.Projectiles.clear();
    G.Combat.clearFields();
    G.EnemyMgr.clear();
    G.Pickups.clear();
    G.Spawner.reset();
    G.Rift.reset();
    G.Judgment.reset();
    G.Events.reset();
    G.Weather.reset();
    G.Path.clear();
    G.Hazards.clear();
    G.World.reset(Math.floor(Math.random() * 1e6), !!arenaMode);
    G.World.setBiome(0, true);
    biome = 0;
    time = 0; pendingLevels = 0;

    const solo = { dex: save.partner, skin: save.partnerShiny && G.DB.ownsShiny(save.partner) ? 'shiny' :
      save.skins.equipped[save.partner] };
    players = (coop?.players || [solo]).map((selection, index) => {
      const player = createPlayer(selection, index === 0 || coop?.transport === 'local');
      if (coop) {
        player.coopIndex = index;
        player.x = index ? 40 : -40;
      }
      if (arenaMode) player.y = 95;
      return player;
    });
    pl = players[0];
    banked = { t1: 0, t10: 0 };
    caught = [];
    G.Camera.x = coop ? 0 : pl.x; G.Camera.y = arenaMode ? 0 : pl.y; G.Camera.shake = 0;
    for (const p of players) G.Sprites.preload([p.dex], 8000, p.shiny);
    G.Audio.music(arenaMode ? 'boss' : G.BIOME_MUSIC[0]);
    deathT = 0;
    state = 'playing';
  }

  function createPlayer(selection, useSave) {
    const save = G.DB.save;
    const mon = G.DEX_BY[selection.dex] || G.DEX_BY[save.partner];
    const perks = G.Upgrades.perks(useSave ? G.DB.upgradesOf(mon.dex) : {});
    const player = new G.Player(mon, perks, selection.skin === 'shiny');
    player.anim.skin = G.Skins.variant(mon.dex, selection.skin)?.id;
    // Atajos: movimientos con hueco fijo (save.pbind[dex] = [id del 1, id del 2, ...]),
    // antes de aprender nada: addMove ya los coloca.
    if (useSave) (save.pbind?.[mon.dex] || []).forEach((id, i) => { if (id) player.bind[id] = i; });
    player.addMove(G.startMoveOf(mon.dex));
    // Mejora "Veto": movimientos que no quieres que te salgan.
    player.banned = new Set(useSave ? (save.pban?.[mon.dex] || []).slice(0, perks.bans) : []);
    // Mejora "Repertorio": un segundo movimiento de ataque al azar.
    if (perks.startMoves >= 2) {
      const pool = G.Moves.poolFor(mon).filter(id => !player.hasMove(id) && !player.banned.has(id) && G.Moves.BY_ID[id].kind !== 'buff');
      if (pool.length) player.addMove(G.U.pick(pool));
      player.setActive(0);
    }
    return player;
  }

  function quitRun() {
    if (coop) finishCoop();
    else if (G.Arena.run) finishArena(pl.dead ? 'lost' : 'quit');
    else endRun(false);
  }

  function finishArena(outcome) {
    if (state === 'over') return;
    state = 'over';
    G.Audio.music(null);
    G.Audio.sfx(outcome === 'won' ? 'legend' : outcome === 'lost' ? 'gameover' : 'back');
    G.ArenaUI.results(G.Arena.finish(outcome), () => {
      toUI();
      G.Audio.music('village');
      G.UI.chrome(true);
      G.ArenaUI.open();
    });
  }

  function toUI() {
    state = 'ui';
    pl = null; players = []; coop = null;
    G.Arena.reset();
    G.Camera.coliseum = false;
    G.Camera.resize(w, h, dpr);
    Backdrop.restore();
  }

  /** Todos los jugadores de la partida (tĂº). */
  function everyone() { return players; }

  /** Experiencia que hace falta para el siguiente nivel (cofres con candado). */
  function levelXp() {
    if (!pl) return 20;
    const k = (pl.xpMul || 1);
    return Math.ceil((pl.xpNext - pl.xp + 1) / k);
  }

  // Destello de pantalla completa (viaje a la grieta).
  let flashT = 0, flashDur = 1, flashCol = '#fff';
  function flash(col, dur) { flashCol = col; flashDur = dur; flashT = dur; }

  /**
   * Los tickets recogidos se guardan en cuanto los coges (como los shinies):
   * antes sĂ³lo al acabar, y si la pestaĂ±a se cerraba de golpe se perdĂ­an.
   * `banked` = los de esta partida que ya estĂ¡n en la partida guardada.
   */
  let banked = { t1: 0, t10: 0 };
  function bankTickets(save_ = true) {
    const sv = G.DB.save;
    if (!sv || !pl) return;
    sv.tickets = sv.tickets || { t1: 0, t10: 0 };
    const d1 = Math.max(0, pl.t1 - banked.t1), d10 = Math.max(0, pl.t10 - banked.t10);
    if (!d1 && !d10) return;
    sv.tickets.t1 += d1; sv.tickets.t10 += d10;
    banked = { t1: pl.t1, t10: pl.t10 };
    if (save_) G.DB.commit('run');
  }

  /** Has llevado a casa a un PokĂ©mon perdido y se une a ti (events.js). */
  G.onRescue = (dex, name) => {
    if (!G.DB.save || !pl) return;
    const isNew = !G.DB.owns(dex);
    if (isNew) { G.DB.grant(dex, 'rescue'); G.DB.commit(true); }
    else pl.coins += 150;
    G.Spawner.say(isNew ? 'Â¡' + name + ' se une a tu equipo!' : 'Â¡' + name + ' te da las gracias! (+150 monedas, ya lo tenĂ­as)', 4);
    G.Audio.sfx('shinyGet');
  };

  /** Un shiny salvaje cae: te lo quedas (y la versiĂ³n normal si no la tenĂ­as). */
  G.onShinyCaught = e => {
    if (!G.DB.save || !pl) return;
    const isNew = G.DB.grantShiny(e.dex, 'wild');
    G.DB.save.stats.shinies++;
    G.DB.commit(true);
    caught.push({ dex: e.dex, isNew });
    G.Spawner.say(isNew ? 'Â¡Has conseguido a ' + e.name + ' shiny!' : 'Â¡Otro ' + e.name + ' shiny! (+300 monedas)', 4);
    if (!isNew) pl.coins += 300;
    G.Audio.sfx('shinyGet');
  };

  function endRun(dead = true) {
    if (state === 'over' || !pl) return;
    state = 'over';
    G.Audio.music(null);
    G.Audio.sfx(dead ? 'gameover' : 'back');
    const save = G.DB.save;
    const mul = pl.coinMul;
    const parts = {
      tiempo: Math.floor(time / 5),
      derrotados: Math.floor(pl.kills * 0.25),
      jefes: pl.bosses * 80,
      recogidas: pl.coins
    };
    const coins = Math.round((parts.tiempo + parts.derrotados + parts.jefes + parts.recogidas) * mul);
    const record = time > save.stats.bestTime;

    save.coins += coins;
    bankTickets(false);
    save.stats.runs++;
    save.stats.totalKills += pl.kills;
    save.stats.bestTime = Math.max(save.stats.bestTime, Math.floor(time));
    save.stats.bestLevel = Math.max(save.stats.bestLevel, pl.level);
    save.stats.coinsEarned += coins;
    const judge = G.Judgment.summary();
    if (judge) G.Progress.event('judgeEnd', judge);
    G.Judgment.reset();
    G.Progress.event('runEnd', { time, level: pl.level, coins: pl.coins, types: pl.mon.types, group: false });
    G.Progress.checkAch();
    // Se guarda al acabar la partida (con todo lo ganado).
    G.DB.commit();

    G.RunUI.showOver({
      dead, time, level: pl.level, kills: pl.kills, bosses: pl.bosses, coins, record, t1: pl.t1, t10: pl.t10, judge,
      moves: pl.moves, caught,
      breakdown: Object.entries(parts).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' Â· ') +
                 (mul > 1 ? ` Â· Ă—${mul.toFixed(2)} Fortuna` : '')
    }, () => { pl = null; G.Flow.afterRun(); });
  }

  // ---------------- subida de nivel ----------------

  function maybeLevelUp() {
    if (pendingLevels <= 0 || state !== 'playing') return;
    // Nunca abras cartas con el PokĂ©mon caĂ­do (morir y recoger XP en el mismo frame).
    if (pl.dead) return;
    pendingLevels--;
    state = 'levelup';
    G.Audio.sfx('levelup');
    G.RunUI.showLevelUp(pl.level, G.LevelUp.offer(pl), card => {
      G.Audio.sfx('confirm');
      card.apply(pl);
      state = 'playing';
    });
  }

  // ---------------- vĂ­nculos ----------------

  /**
   * VĂ­nculo de un legendario: eliges quĂ© movimientos se fusionan.
   * Si ahora no se puede (no hay dos sueltos), se guarda hasta que aprendas
   * otro movimiento. Se mira en cada fotograma: si otra pantalla la tapa
   * (cartas de nivel, pausa), vuelve a salir al cerrarla.
   * @param quiet  no avisar si todavĂ­a no se puede
   */
  function offerBond(quiet = false) {
    if (!pl || pl.bonds <= 0 || pl.dead || state !== 'playing' || G.Rift.inArena) return;
    if (['scr-bond', 'scr-pause', 'scr-item', 'scr-levelup'].some(G.UI.isOpen)) return;
    const opt = pl.bondOptions();
    if (!opt) {
      if (!quiet) G.Spawner.say('Guardas el vĂ­nculo: aprende otro movimiento para usarlo', 3, true);
      return;
    }
    // Se para el juego mientras eliges.
    state = 'choice';
    G.Audio.sfx('levelup');
    G.RunUI.showBond(opt, picked => {
      const group = pl.fuse(picked, opt.group);
      G.Audio.sfx('legend');
      G.FX.ring(pl.x, pl.y, 8, 130, '#ff8ad8', 0.8, 6);
      G.FX.burst(pl.x, pl.y - pl.bodyH * 0.5, '#ffb3e6', 40, 240);
      G.Spawner.say('Â¡VĂ­nculo! ' + group.length + ' movimientos a la vez', 2.6, true);
      if (state === 'choice') state = 'playing';
    });
  }

  // ---------------- recogida ----------------

  const PICK_SFX = { xp: 'xp', xpBig: 'xp', coin: 'coin', heal: 'heal', bomb: 'break', magnet: 'confirm', ticket: 'shiny', ticket10: 'legend', item: 'legend' };

  /*
   * La elecciĂ³n de objeto y las cartas de nivel no pueden taparse: si llega un
   * objeto con las cartas abiertas, espera a que elijas carta; y si las cartas
   * llegan con la elecciĂ³n de objeto abierta, Ă©sta vuelve a salir al terminar.
   */
  let openItem = null;           // { cur, next, take } elecciĂ³n de objeto sin terminar
  const laterItems = [];         // objetos recogidos con las cartas de nivel abiertas
  function afterLevelUp() {
    if (state !== 'playing') return;
    if (openItem && !G.UI.isOpen('scr-item')) {
      const o = openItem;
      if (o.mine) state = 'choice';
      G.RunUI.showItemChoice(o.cur, o.next, o.take);
      return;
    }
    if (laterItems.length) offerItem(laterItems.shift());
  }

  /** Has cogido un objeto: si no llevas ninguno te lo pones; si no, eliges. */
  function offerItem(id) {
    if (!pl || !G.Items.BY[id]) return;
    if (state === 'levelup' || G.UI.isOpen('scr-levelup')) { laterItems.push(id); return; }
    let mine = false;            // esta elecciĂ³n es la que ha parado el juego
    const take = got => {
      openItem = null;
      if (got !== pl.item) {
        pl.equip(got);
        G.Spawner.say('Â¡Llevas ' + G.Items.BY[got].name + '!', 2.6, true);
        G.Progress.event('item', { id: got });
      }
      if (!mine) { afterLevelUp(); return; }
      if (state === 'choice') state = 'playing';
      afterLevelUp();
    };
    if (!pl.item) { take(id); return; }
    if (pl.item === id) { G.Spawner.say('Ya llevas ' + G.Items.BY[id].name, 2, true); return; }
    // Se para el juego mientras eliges.
    if (state === 'playing') {
      mine = true;
      state = 'choice';
    }
    openItem = { cur: pl.item, next: id, take, get mine() { return mine; } };
    G.RunUI.showItemChoice(pl.item, id, take);
  }

  function onCollect(p, who = pl) {
    if (coop) { collectCoop(p, who); return; }
    G.Audio.sfx(PICK_SFX[p.kind]);
    if (p.kind === 'xp' || p.kind === 'xpBig') {
      pendingLevels += pl.gainXp(p.value);
      return;
    }
    if (p.kind === 'coin') {
      pl.coins += p.value;
      G.FX.dmgText(who.x, who.y - who.bodyH - 6, '+' + p.value, '#ffd23f');
      return;
    }
    if (p.kind === 'item') {
      offerItem(p.value);
      return;
    }
    if (p.kind === 'ticket' || p.kind === 'ticket10') {
      if (p.kind === 'ticket') pl.t1++; else pl.t10++;
      bankTickets();
      G.FX.dmgText(who.x, who.y - who.bodyH - 8, p.kind === 'ticket' ? '+1 ticket' : 'Â¡Ticket Ă—10!', p.kind === 'ticket' ? '#ffd23f' : '#d9a6ff', true);
      G.FX.ring(who.x, who.y, 6, 50, p.kind === 'ticket' ? '#ffd23f' : '#c47bff', 0.4, 3);
      return;
    }
    if (p.kind === 'heal') {
      pl.heal(pl.maxHp * 0.3);
      G.FX.ring(who.x, who.y, 6, 60, '#5fe08a', 0.4, 3);
      return;
    }
    if (p.kind === 'magnet') {
      G.Pickups.pullAll();
      G.FX.ring(who.x, who.y, 10, 420, '#ff9ed8', 0.6, 4);
      return;
    }
    if (p.kind === 'bomb') {
      if (G.U.dist2(who.x, who.y, pl.x, pl.y) < 500 * 500) G.Camera.kick(0.8);
      const R = G.Camera.outerRadius();
      G.FX.ring(who.x, who.y, 20, R, '#ff7b3d', 0.5, 6);
      for (const e of G.EnemyMgr.all()) {
        if (!G.Camera.sees(e.x, e.y, 0)) continue;
        e.hurt(60 + pl.level * 14, '#ff7b3d', e.x - who.x, e.y - who.y, 160);
      }
    }
  }

  // ---------------- teclado ----------------

  function handleKeys() {
    if (G.SettingsUI.isOpen) { if (G.Input.tap('escape')) G.SettingsUI.close(); return; }
    // La Sentencia de Arceus: Espacio, Intro o Esc saltan la animaciĂ³n (si se puede).
    if (G.Judgment.cinematic && state === 'playing') {
      if (['space', 'enter', 'escape'].some(k => G.Input.tap(k))) G.Judgment.skip();
      return;
    }
    if (state === 'coop-choice') {
      for (let i = 0; i < 3; i++) if (G.Input.tap('digit' + (i + 1))) {
        document.querySelectorAll('#coop-choice-cards button')[i]?.click();
      }
      return;
    }
    if (state === 'levelup') {
      for (let i = 0; i < 3; i++) {
        if (G.Input.tap('digit' + (i + 1)) || G.Input.tap('numpad' + (i + 1))) G.RunUI.pick(i);
      }
      if (G.Input.tap('keyr')) G.RunUI.reroll();
      return;
    }
    if (G.UI.isOpen('scr-bond')) {
      for (let i = 0; i < 4; i++) {
        if (G.Input.tap('digit' + (i + 1)) || G.Input.tap('numpad' + (i + 1))) G.RunUI.pickBond(i);
      }
      return;
    }
    if (G.UI.isOpen('scr-item')) {
      for (let i = 0; i < 2; i++) {
        if (G.Input.tap('digit' + (i + 1)) || G.Input.tap('numpad' + (i + 1))) document.querySelectorAll('#item-cards .card')[i].click();
      }
      return;
    }
    if (state === 'ui') {
      // Esc en una subpantalla del menĂº vuelve al menĂº.
      if (G.Input.tap('escape') && ['scr-dex', 'scr-upgrades', 'scr-gacha', 'scr-goals', 'scr-arena', 'scr-shop'].some(G.UI.isOpen)
          && document.getElementById('pull-fx').classList.contains('hidden')) G.MenuUI.open();
      return;
    }
    if (state === 'over' && G.UI.isOpen('scr-arena-over') && G.Input.tap('escape')) {
      document.getElementById('arena-over-back').click(); return;
    }
    if (G.Input.tap('escape') || G.Input.tap('keyp')) { togglePause(); return; }
    if (state !== 'playing' || !pl) return;
    if (coop) { G.Coop.keys(); return; }
    for (let i = 0; i < 4; i++) {
      if (G.Input.tap('digit' + (i + 1)) || G.Input.tap('numpad' + (i + 1))) pl.setActive(i);
    }
    if (G.Input.tap('keyq')) pl.cycle(-1);
    if (G.Input.tap('keye') || G.Input.tap('tab')) pl.cycle(1);
  }

  // ---------------- bucle ----------------

  let deathT = 0;

  let frameDt = 0, speedK = 1;
  let fpsShown = 60, fpsAcc = 0, fpsN = 0;
  // El siguiente fotograma se pide ANTES de nada: si algo falla a mitad, el
  // juego sigue (antes se quedaba congelado para siempre y habĂ­a que recargar;
  // asĂ­ se perdiĂ³ una partida enorme al abrirse una grieta).
  // Si falla fotograma tras fotograma (el juego ya no avanza ni se ve), la
  // partida se da por terminada a los ~3 s y se guarda: tiempo, derrotados y
  // rĂ©cords. Mejor eso que una pantalla negra y perderlo todo.
  let loopErrs = 0, errRun = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    try { frame(ts); errRun = 0; }
    catch (e) {
      if (loopErrs++ < 5) console.error('[Game] fallo en un fotograma:', e);
      G.Input.endFrame();
      if (++errRun === 180 && pl && state !== 'ui' && state !== 'over') {
        try {
          G.UI.hideAll();
          quitRun();
          G.UI.toast('El juego ha fallado: tu partida se ha guardado hasta aquĂ­', 5000);
        } catch (e2) { console.error('[Game] no se pudo cerrar la partida:', e2); }
      }
    }
  }

  function frame(ts) {
    const real = (ts - last) / 1000 || 0;
    const dt = Math.min(1 / 30, real) * speedK;
    last = ts;
    if (state === 'playing') G.Settings.sample(real);
    fpsAcc += real; fpsN++;
    if (fpsAcc >= 0.5) { fpsShown = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    frameDt = state === 'playing' ? dt : 0;

    if (G.Coop.guest) {
      G.Coop.guestFrame(ctx, w, h, dpr, ts);
      G.UI.tick(dt); G.Input.endFrame();
      return;
    }
    const wasPlaying = state === 'playing';
    handleKeys();

    if (state === 'playing') {
      if (coop) updateCoop(dt, wasPlaying ? Math.max(0, real) : 0);
      else if (G.Arena.run) updateArena(dt, wasPlaying ? Math.max(0, real) : 0);
      else update(dt);
    }
    else if (pl && state !== 'ui') { G.FX.update(dt * 0.25); pl.anim.update(dt * 0.25); }

    if (pl && state !== 'ui') {
      render();
      if (coop && state !== 'over') G.Coop.hostFrame(cv, ts);
    } else Backdrop.render(ctx, w, h, dpr, dt);
    G.UI.tick(dt);

    G.Input.endFrame();
  }

  function updateArena(dt, realDt) {
    const run = G.Arena.run;
    if (pl.dead) {
      deathT += dt;
      pl.update(dt);
      G.FX.update(dt);
      if (deathT > 1.15) finishArena('lost');
      return;
    }

    pl.update(dt);
    const gate = G.Coliseum.gates[run.gate];
    const framing = run.phase === 'entry' ? 0.53 : 0;
    G.Camera.follow(pl.x * (0.66 - framing * 0.28) + gate.x * framing,
                    pl.y * (0.66 - framing * 0.28) + gate.y * framing, dt);
    const result = G.Arena.update(dt, realDt, players, () => {
      time += dt;
      updateCombat(dt, everyone(), false);
    }, resume => {
      pl.level++;
      state = 'levelup';
      G.Audio.sfx('levelup');
      G.RunUI.showLevelUp(pl.level, G.LevelUp.offer(pl, 3, true), card => {
        G.Audio.sfx('confirm');
        card.apply(pl);
        resume();
        state = 'playing';
      }, true);
    });
    G.FX.update(dt);
    if (result === 'won') finishArena(result);
  }

  function update(dt) {
    if (flashT > 0) flashT -= dt;
    // La Sentencia de Arceus: mientras dura la animaciĂ³n, todo lo demĂ¡s se para.
    if (G.Judgment.cinematic) {
      G.Judgment.cineTick(dt);
      pl.anim.update(dt);
      G.World.update(dt, G.Camera);
      G.FX.update(dt);
      G.Audio.music(G.Judgment.music);
      return;
    }
    // Tras caer, deja que se vea la animaciĂ³n de Faint antes del resumen.
    // (En la arena de la grieta no: allĂ­ caer sĂ³lo te echa de vuelta.)
    if (pl.dead && !G.Rift.inArena) {
      deathT += dt;
      pl.update(dt);
      G.EnemyMgr.update(dt * 0.3, pl);
      G.FX.update(dt);
      G.Camera.follow(pl.x, pl.y, dt);
      if (deathT > 1.3) { deathT = 0; endRun(true); }
      return;
    }
    time += dt;

    const b = Math.floor(time / 240);
    if (b !== biome && !G.Rift.inArena && !G.Judgment.active) {
      biome = b;
      G.World.setBiome(b);
      G.Audio.sfx('biome');
      G.Spawner.say('â€” ' + G.World.biomeName() + ' â€”', 3);
      G.FX.ring(pl.x, pl.y, 10, G.Camera.outerRadius(), '#ffffff', 0.7, 6);
    }

    pl.update(dt);
    G.Camera.follow(pl.x, pl.y, dt);
    G.World.update(dt, G.Camera);

    const all = everyone();
    G.Path.update(dt, all); G.Spawner.update(dt, all, time);
    updateCombat(dt, all, true);
    G.Interact.update(dt, pl);
    G.Rift.update(dt, pl, time);
    G.Judgment.update(dt, pl, time);
    G.Events.update(dt, all, time);
    G.Weather.update(dt, time, pl);
    G.FX.update(dt);

    G.Audio.music(G.Judgment.active ? G.Judgment.music : G.Rift.inArena ? 'rift' : G.EnemyMgr.bossAlive() ? 'boss' : G.BIOME_MUSIC[biome % G.BIOME_MUSIC.length]);
    maybeLevelUp();
    if (pl.bonds > 0) offerBond(true);
  }

  function collectCoop(p, who) {
    G.Audio.sfx(PICK_SFX[p.kind]);
    if (p.kind === 'xp' || p.kind === 'xpBig') {
      const active = players.filter(o => !o.dead);
      for (const o of active) {
        const levels = o.gainXp(p.value * (active.length === 2 ? 0.68 : 1));
        for (let i = 0; i < levels; i++) coopChoices.push({ player: o });
      }
    } else if (p.kind === 'item') {
      const offer = G.Items.BY[p.value];
      if (!offer || who.item === p.value) return;
      if (!who.item) who.equip(p.value);
      else coopChoices.push({ player: who, cards: [
        { title: G.Items.BY[who.item].name, desc: 'Conservar el objeto equipado.', apply() {} },
        { title: offer.name, desc: offer.desc || 'Equipar este objeto.', apply: p => p.equip(offer.id || p.value) }
      ] });
    } else if (p.kind === 'coin') {
      who.coins += p.value;
      G.FX.dmgText(who.x, who.y - who.bodyH - 6, '+' + p.value, '#ffd23f');
    } else if (p.kind === 'ticket') who.t1++;
    else if (p.kind === 'ticket10') who.t10++;
    else if (p.kind === 'heal') who.heal(who.maxHp * 0.3);
    else if (p.kind === 'magnet') G.Pickups.pullAll();
    else if (p.kind === 'bomb') {
      for (const e of G.EnemyMgr.all()) if (G.Camera.sees(e.x, e.y, 0)) e.hurt(60 + who.level * 14, '#ff7b3d');
    }
  }

  function coopUpgrade(then) {
    const next = coopChoices.shift();
    if (!next) { then(); return; }
    if (next.player.dead) { coopUpgrade(then); return; }
    state = 'coop-choice';
    const cards = next.cards || G.LevelUp.offer(next.player, 3, !!G.Arena.run);
    G.Coop.ask(next.player, cards, card => {
      card.apply(next.player);
      coopUpgrade(then);
    });
  }

  function updateCoop(dt, realDt) {
    if (players.every(p => p.dead)) {
      deathT += dt;
      players.forEach(p => p.update(dt));
      G.FX.update(dt);
      if (deathT > 1.1) finishCoop();
      return;
    }
    for (const p of players) p.update(dt);
    G.Coop.camera(dt);
    if (G.Arena.run) {
      G.Arena.update(dt, realDt, players, () => {
        time += dt;
        updateCombat(dt, players, false);
      }, resume => {
        for (const p of players) if (!p.dead) { p.level++; coopChoices.push({ player: p }); }
        coopUpgrade(() => { resume(); state = 'playing'; });
      });
    } else {
      time += dt;
      const b = Math.floor(time / 240);
      if (b !== biome) { biome = b; G.World.setBiome(b); G.Audio.sfx('biome'); }
      const alive = players.filter(p => !p.dead);
      G.World.update(dt, G.Camera);
      G.Path.update(dt, alive); G.Spawner.update(dt, players, time);
      updateCombat(dt, players, true);
      for (const p of alive) G.Interact.update(dt, p);
      G.Weather.update(dt, time, players);
      G.Audio.music(G.EnemyMgr.bossAlive() ? 'boss' : G.BIOME_MUSIC[biome % G.BIOME_MUSIC.length]);
      if (coopChoices.length) coopUpgrade(() => { state = 'playing'; });
    }
    G.FX.update(dt);
  }

  function finishCoop() {
    if (state === 'over') return;
    state = 'over';
    G.Audio.music(null); G.Audio.sfx('gameover');
    G.Coop.results(players, Math.floor(time), pl.kills, G.Arena.run?.defeated ?? pl.bosses);
  }

  function leaveCoopPlayer() {
    const p = players[1];
    if (!coop || !p || p.dead) return;
    p.invuln = 0;
    p.hurt(p.maxHp + 1, null, true);
    if (!p.dead) { p.invuln = 0; p.hurt(p.maxHp + 1, null, true); }
    G.Coop.skipRemoteChoice();
  }

  function updateCombat(dt, all, pickups) {
    G.EnemyMgr.update(dt, all);
    G.EnemyMgr.rebuildGrid();
    for (const p of all) G.Combat.tick(dt, p, time);
    G.Projectiles.update(dt, pl, G.EnemyMgr.all());
    G.Combat.resolve(dt, all, time);
    G.Combat.updateFields(dt);
    if (pickups) G.Pickups.update(dt, all, onCollect);
    G.Hazards.update(dt);
  }

  // ---------------- dibujo ----------------

  function drawScene(cam, extra) {
    const t = performance.now() / 1000;
    const arena = G.Arena.run;
    if (arena) G.Coliseum.draw(ctx, arena.phase === 'entry' ? arena.gate : -1);
    else {
      G.World.drawGround(ctx, cam);
      G.World.drawLiquid(ctx, cam, t);
    }
    G.Hazards.draw(ctx);
    G.Combat.drawGroundFields(ctx);
    G.Pickups.draw(ctx);

    // Todo lo que tiene "pies" se ordena por Y: objetos, enemigos, jugador.
    const items = [];
    // Los planos (manantiales, trampas) siempre debajo de todo lo demĂ¡s.
    if (arena?.phase === 'entry') items.push({ y: arena.boss.y, ent: arena.boss });
    if (!arena) for (const p of G.World.visibleProps(cam)) items.push({ y: p.flat ? p.y - 4000 : p.y, prop: p });
    for (const e of G.EnemyMgr.drawables(cam)) items.push({ y: e.y, ent: e });
    for (const e of extra) items.push({ y: e.y, ent: e });
    const rift = G.Rift.drawable();
    if (rift) items.push({ y: rift.y, ent: rift });
    const arceus = pl && state !== 'ui' ? G.Judgment.drawable() : null;
    if (arceus) items.push({ y: arceus.y, ent: arceus });
    if (pl && state !== 'ui') for (const d of G.Events.drawables()) items.push({ y: d.y, ent: d });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) {
      if (it.prop) G.World.drawProp(ctx, it.prop, t);
      else it.ent.draw(ctx);
    }
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    ctx.scale(G.Camera.scale, G.Camera.scale);
    G.Camera.apply(ctx);
    drawScene(G.Camera, players);
    G.Projectiles.draw(ctx);
    G.Combat.drawAirFields(ctx);
    G.FX.draw(ctx);
    G.Judgment.drawAir(ctx);
    ctx.restore();

    G.Weather.draw(ctx, w, h, frameDt);
    G.World.drawVignette(ctx, w, h);
    // Niebla: la viĂ±eta se cierra un poco (sin tapar el centro).
    const fog = G.Weather.vignette;
    if (fog > 0) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.62);
      g.addColorStop(0, 'rgba(200,205,220,0)');
      g.addColorStop(1, `rgba(200,205,220,${0.45 * fog})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    if (coop) G.Coop.draw(ctx, w, h, players, time);
    else {
      if (!G.Judgment.cinematic) G.HUD.draw(ctx, w, h, pl, st);
      G.Judgment.drawOverlay(ctx, w, h);
      G.Touch.draw(ctx);
    }
    if (G.Settings.get('fps')) {
      ctx.save();
      ctx.font = '700 11px Pixelify,"Pixelify VI",monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = fpsShown >= 50 ? '#5fe08a' : fpsShown >= 30 ? '#ffd23f' : '#ff5f6d';
      ctx.fillText(fpsShown + ' FPS', w - 10, h - 8);
      ctx.restore();
    }
    if (flashT > 0) {
      ctx.save();
      // "Menos destellos": el fogonazo de pantalla se queda en un tercio.
      ctx.globalAlpha = Math.min(1, flashT / flashDur * 1.4) * (G.Settings.get('calm') ? 0.3 : 1);
      ctx.fillStyle = flashCol;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  // ---------------- fondo de los menĂºs ----------------

  /**
   * El mundo de verdad, con PokĂ©mon salvajes paseando y la cĂ¡mara a la deriva.
   * AsĂ­ el menĂº enseĂ±a desde el primer segundo cĂ³mo se ve el juego.
   */
  const Backdrop = (() => {
    let wanderers = [], t = 0, ready = false, biomeT = 0, bi = 0;
    const CAST = [1, 4, 7, 25, 133, 52, 39, 35, 16, 43, 60, 69, 74, 92, 129, 147, 113, 143, 54, 79];

    function init() {
      G.World.reset(4242);
      G.World.setBiome(0, true);
      G.Camera.x = 0; G.Camera.y = 0;
      wanderers = CAST.map(dex => spawn(dex, true));
      ready = true;
    }

    function spawn(dex, anywhere) {
      const a = new G.Sprites.Animator(dex, 1);
      const r = G.Sprites.bodyRadius(dex);
      let x = 0, y = 0;
      for (let i = 0; i < 20; i++) {
        x = G.Camera.x + G.U.rand(-1, 1) * (anywhere ? G.Camera.w * 0.6 : G.Camera.w * 0.7);
        y = G.Camera.y + G.U.rand(-1, 1) * (anywhere ? G.Camera.h * 0.6 : G.Camera.h * 0.7);
        if (G.World.isFree(x, y, r)) break;
      }
      return { dex, anim: a, x, y, r, vx: 0, vy: 0, t: 0, draw(ctx) {
        G.Sprites.drawShadow(ctx, this.dex, this.x, this.y);
        this.anim.draw(ctx, this.x, this.y);
      } };
    }

    function step(dt) {
      t += dt;
      G.World.update(dt, G.Camera);
      // Deriva lenta de la cĂ¡mara.
      G.Camera.x += Math.cos(t * 0.05) * 14 * dt;
      G.Camera.y += Math.sin(t * 0.037) * 10 * dt;
      G.Camera.follow(G.Camera.x, G.Camera.y, dt);

      biomeT += dt;
      if (biomeT > 30) { biomeT = 0; bi = (bi + 1) % 3; G.World.setBiome(bi); }

      for (const wd of wanderers) {
        wd.t -= dt;
        if (wd.t <= 0) {
          // Pasea, se para o "ataca" al aire de vez en cuando.
          wd.t = G.U.rand(1, 3.5);
          const r = Math.random();
          if (r < 0.55) {
            const a = Math.random() * 6.2832, s = G.U.rand(25, 55);
            wd.vx = Math.cos(a) * s; wd.vy = Math.sin(a) * s;
          } else {
            wd.vx = wd.vy = 0;
            if (r > 0.85) wd.anim.play(G.U.pick(['Attack', 'Shoot', 'Charge']));
          }
        }
        wd.x += wd.vx * dt; wd.y += wd.vy * dt;
        G.World.collide(wd);
        const moving = Math.abs(wd.vx) + Math.abs(wd.vy) > 1;
        if (moving) wd.anim.dir = G.Sprites.dirFromAngle(Math.atan2(wd.vy, wd.vx));
        wd.anim.loop(moving ? 'Walk' : 'Idle');
        wd.anim.update(dt);
        // Si se queda fuera de cĂ¡mara, reaparece dentro.
        if (!G.Camera.sees(wd.x, wd.y, 120)) Object.assign(wd, spawn(wd.dex, false));
      }
    }

    function render(ctx, w, h, dpr, dt) {
      if (!ready) return;
      step(dt);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.scale(G.Camera.scale, G.Camera.scale);
      G.Camera.apply(ctx);
      drawScene(G.Camera, wanderers);
      ctx.restore();
      G.World.drawVignette(ctx, w, h);
    }

    /** Al volver de una run, recupera el mundo del menĂº. */
    function restore() {
      G.World.reset(4242);
      G.World.setBiome(bi, true);
      G.FX.clear(); G.Projectiles.clear(); G.Combat.clearFields(); G.EnemyMgr.clear(); G.Pickups.clear();
      wanderers = CAST.map(dex => spawn(dex, true));
    }

    return { init, render, restore };
  })();

  return {
    init, startRun, everyone, leaveCoopPlayer, levelXp, flash, offerBond,
    /** Para pruebas: salta el reloj de la run. */
    debugTime(t) { time = t; },
    /** Para grabar vĂ­deos: cĂ¡mara lenta (0,5 = mitad de velocidad). */
    debugSpeed(k) { speedK = k; },
    togglePause,
    /** Abandona la partida en curso. */
    quit() { if (state !== 'ui' && state !== 'over') quitRun(); },
    /** Para grabar vĂ­deos: abre las cartas de subir de nivel. */
    debugLevelUp() { pl.level++; pendingLevels++; },
    toUI,
    get state() { return state; }, get player() { return pl; }, st
  };
})();

/* ============ Flow â€” transiciones entre pantallas ============ */
G.Flow = {
  boot() {
    G.UI.initChrome();
    G.TestUI.init(); G.MenuUI.init(); G.GachaUI.init();
    G.GoalsUI.init(); G.SettingsUI.init(); G.SupportUI.init(); G.NewsUI.init();
    G.Audio.music('village');     // suena tras el primer clic (lo exige el navegador)
    G.Game.init();
    // Carga la partida guardada (o crea una nueva).
    G.DB.ready();
    document.getElementById('boot').classList.add('hidden');
    // En otra tarea: crear el sonido para comprobarlo cuesta ~60 ms y no debe bloquear la carga.
    setTimeout(() => this.tapToStart(() => this.afterBoot()), 0);
  },
  /**
   * "Pulsa para empezar": los navegadores no dejan que una web suene hasta
   * que se toca algo. Con esta pantalla la mĂºsica empieza en cuanto entras.
   * (Si el navegador ya deja sonar, no sale.)
   */
  tapToStart(then) {
    G.Audio.unlock();
    if (G.Audio.canPlay()) { then(); return; }
    const el = document.getElementById('tap-start');
    el.classList.remove('hidden');
    const go = e => {
      if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      G.Audio.unlock();
      el.classList.add('hidden');
      el.removeEventListener('click', go); removeEventListener('keydown', go, true);
      then();
    };
    el.addEventListener('click', go);
    addEventListener('keydown', go, true);
  },
  afterBoot() {
    G.Audio.music('village');
    if (!G.DB.save.partner) G.TestUI.start();
    else this.goMenu();
  },
  goMenu() {
    if (G.Game.state !== 'ui') G.Game.toUI();
    G.Audio.music('village');
    G.MenuUI.open();
  },
  /** Al cerrar el resumen: vuelve al menĂº. */
  afterRun() { this.goMenu(); },
  play() { G.Game.startRun(); }
};
