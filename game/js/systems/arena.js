/* Duelos del coliseo con rotación infinita y series fijas para las copas. */
G.Arena = (() => {
  const difficulties = {
    easy: { id: 'easy', name: 'Fácil', hp: 1.65, dmg: 1.28, speed: 1.05, pressure: 0,
            description: 'Jefes más resistentes, con más margen para esquivar.' },
    medium: { id: 'medium', name: 'Medio', hp: 2.6, dmg: 1.65, speed: 1.18, pressure: 2,
              description: 'Combinaciones de ataques desde la primera ronda.' },
    extreme: { id: 'extreme', name: 'TRAKATRA BOYBERRY', hp: 3.8, dmg: 2.15, speed: 1.32, pressure: 4,
               description: 'Todos los jefes tienen dos fases y encadenan ataques más rápido.' }
  };
  const defaultDifficulty = 'medium';
  const roster = [
    { dex: 59, hp: 130, spd: 76, dmg: 8, range: 340, attacks: ['dash', 'rain'], hard: ['dash', 'rain', 'dash'] },
    { dex: 76, hp: 185, spd: 64, dmg: 10, range: 140, attacks: ['slam', 'leap'], hard: ['leap', 'slam', 'rain'] },
    { dex: 416, hp: 215, spd: 68, dmg: 9, range: 310, kite: true, minion: 415, attacks: ['summon', 'volley'], hard: ['summon', 'rain', 'nova'] },
    { dex: 376, hp: 250, spd: 70, dmg: 11, range: 360, kite: true, attacks: ['beam', 'leap'], hard: ['beam', 'leap', 'nova'] },
    { dex: 248, hp: 305, spd: 72, dmg: 12, range: 310, attacks: ['rain', 'dash'], hard: ['dash', 'rain', 'slam'] }
  ];
  const cups = [
    { id: 'bronze', name: 'Copa Bronce', color: '#eda779', roster: [0, 1, 2], tier: 0, heal: 0.40, coins: 300, tickets: 1 },
    { id: 'silver', name: 'Copa Plata', color: '#d3e6f4', roster: [1, 0, 2, 3], tier: 1, heal: 0.18, coins: 600, tickets: 2 },
    { id: 'gold', name: 'Copa Oro', color: '#ffcf5c', roster: [0, 3, 1, 2, 4], tier: 2, heal: 0.15, coins: 1000, tickets: 3, finalPhase: true }
  ];
  const survival = { id: 'survival', name: 'Supervivencia de jefes', heal: 0.30 };
  const entryDuration = 1.65;
  let run = null;

  function available(cup) {
    const i = cups.indexOf(cup);
    return i <= 0 || !!G.DB.save.arenaProgress.cups[cups[i - 1].id];
  }

  function start(mode, difficultyId = defaultDifficulty, group = false) {
    const cup = cups.find(c => c.id === mode);
    if (mode !== survival.id && (!cup || !available(cup))) return false;
    const difficulty = difficulties[difficultyId];
    if (!difficulty?.id) return false;
    run = { mode: cup || survival, cup, difficulty, group, phase: '', defeated: 0, elapsed: 0, lastClear: 0,
            record: cup ? null : G.DB.arenaScores(difficultyId)[0], message: 0 };
    prepareEntry();
    return true;
  }

  function prepareEntry() {
    const { cup, defeated, difficulty } = run;
    const i = cup ? cup.roster[defeated] : defeated % roster.length;
    const cycle = Math.floor(defeated / roster.length);
    const tier = cup ? cup.tier : cycle;
    run.profile = roster[i];
    run.tier = tier;
    run.gate = defeated % G.Coliseum.gates.length;
    run.phase = 'entry';
    run.timer = entryDuration;
    const profile = run.profile, gate = G.Coliseum.gates[run.gate];
    const hp = 1 + tier * 0.31 + (cup ? 0 : i * 0.055);
    const sc = {
      hp: hp * difficulty.hp * (run.group ? 1.6 : 1),
      spd: difficulty.speed * (1 + Math.min(0.36, tier * 0.075)),
      dmg: difficulty.dmg * (1 + tier * 0.21)
    };
    const def = { ...profile, xp: 0, shotDmg: profile.dmg * 0.93, behavior: 'chase' };
    run.boss = new G.Enemy(def, gate.x, gate.y, sc, true);
    run.boss.arenaCombat = true;
    run.boss.arenaAI = { ...profile, pressure: tier + difficulty.pressure,
      twoPhases: difficulty.id === 'extreme' || (cup?.finalPhase && defeated === cup.roster.length - 1) ||
        (!cup && cycle > 0) || (difficulty.id === 'medium' && defeated >= 2 && !cup) };
    G.Sprites.preload(profile.minion ? [profile.dex, profile.minion] : [profile.dex], 8000);
    G.Audio.sfx('boss');
  }

  function update(dt, realDt, players, updateCombat, upgrade) {
    if (run.phase === 'combat') {
      run.elapsed += realDt;
      run.message = Math.max(0, run.message - dt);
      updateCombat();
      if (players.every(p => p.dead) || !run.boss.dead) return null;
      run.defeated++;
      run.lastClear = Math.round(run.elapsed * 1000);
      // Quedan la animación de caída y sus efectos, sin ataques de la ronda anterior.
      G.EnemyMgr.update(0, players);
      G.EnemyMgr.clear(true);
      G.Projectiles.clear();
      G.Combat.clearFields(); G.Hazards.clear();
      if (run.cup && run.defeated === run.cup.roster.length) return 'won';
      for (const p of players) if (!p.dead) p.heal(p.maxHp * run.mode.heal);
      run.phase = 'break';
      run.timer = 1.6;
    } else {
      run.timer -= dt;
      if (run.phase === 'entry') {
        const gate = G.Coliseum.gates[run.gate];
        const depth = 1 - G.U.clamp(1 - run.timer / entryDuration, 0, 1) * 0.37;
        const boss = run.boss;
        boss.x = gate.x * depth; boss.y = gate.y * depth;
        boss.anim.dir = G.Sprites.dirFromAngle(Math.atan2(-gate.y, -gate.x));
        boss.anim.loop('Walk'); boss.anim.update(dt);
        if (run.timer <= 0) {
          G.EnemyMgr.add(boss);
          run.phase = 'combat';
          run.message = 1.2;
          G.Audio.sfx('confirm');
        }
      } else {
        G.EnemyMgr.update(dt, players);
        if (run.timer <= 0) {
          run.phase = 'upgrade';
          upgrade(() => prepareEntry());
        }
      }
    }
    return null;
  }

  function finish(outcome) {
    const { mode, cup, difficulty, defeated, lastClear } = run;
    const result = { mode, cup, difficulty, defeated, ms: lastClear, outcome };
    if (outcome === 'won' || (!cup && outcome === 'lost')) {
      Object.assign(result, G.DB.recordArenaResult(mode.id, defeated, lastClear, cup, difficulty.id));
    }
    return result;
  }

  return { cups, roster, difficulties, defaultDifficulty, available, start, update, finish,
    reset() { run = null; },
    get run() { return run; }
  };
})();
