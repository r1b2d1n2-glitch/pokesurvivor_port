G.ArenaUI = (() => {
  const $ = G.UI.$;
  let selectedDifficulty;
  const time = ms => {
    const whole = Math.floor(ms / 1000);
    const seconds = String(whole % 60).padStart(2, '0');
    return `${Math.floor(whole / 60)}:${seconds}.${String(ms % 1000).padStart(3, '0')}`;
  };

  function scoresHTML(scores) {
    if (!scores.length) return '<p class="sub">Aún no hay partidas registradas.</p>';
    return `<ol class="arena-scores">${scores.slice(0, 10).map((score, i) =>
      `<li><span>#${i + 1} · ${score.defeated} ${score.defeated === 1 ? 'jefe' : 'jefes'}</span><b>${time(score.ms)}</b></li>`).join('')}</ol>`;
  }

  function renderDifficulty() {
    const difficulty = G.Arena.difficulties[selectedDifficulty];
    $('arena-difficulty-description').textContent = difficulty.description;
    for (const button of $('scr-arena').querySelectorAll('[data-arena-difficulty]')) {
      const active = button.dataset.arenaDifficulty === selectedDifficulty;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('gold', active);
      button.onclick = () => {
        selectedDifficulty = button.dataset.arenaDifficulty;
        renderDifficulty();
      };
    }
    const progress = G.DB.save.arenaProgress;
    $('arena-scores').innerHTML = scoresHTML(G.DB.arenaScores(selectedDifficulty));
    $('arena-cups').innerHTML = G.Arena.cups.map((cup, i) => {
      const trophy = progress.cups[cup.id];
      const bestTime = trophy?.times[selectedDifficulty];
      const available = G.Arena.available(cup);
      const condition = i ? `Gana ${G.Arena.cups[i - 1].name} para desbloquearla.` : 'Disponible desde el principio.';
      const schedule = cup.roster.map(j => G.DEX_BY[G.Arena.roster[j].dex].name).join(' → ');
      return `<article class="arena-cup panel" style="--cup-color:${cup.color}">
        <h3>${G.Icons.html('medal3', 26)} ${cup.name}</h3>
        <p><b>${trophy ? 'Conseguida' : available ? 'Disponible' : 'Bloqueada'}</b> · Mejor tiempo ${bestTime === undefined ? '—' : time(bestTime)}</p>
        <p class="sub">${condition}</p>
        <p>${cup.roster.length} jefes · Cura ${Math.round(cup.heal * 100)} % de vida máx. entre rondas.</p>
        <p class="arena-schedule">${schedule}</p>
        ${cup.tier ? `<p>${cup.finalPhase ? 'Variantes de élite · Final de dos fases.' : 'Variantes avanzadas · Curación reducida.'}</p>` : ''}
        <p class="sub">Primer triunfo · ${cup.coins} monedas y ${cup.tickets} ${cup.tickets === 1 ? 'ticket' : 'tickets'}.</p>
        <button class="btn small ${available ? 'gold' : ''}" data-arena-cup="${cup.id}" ${available ? '' : 'disabled'}>
          ${trophy ? 'Repetir copa' : 'Participar'}
        </button>
      </article>`;
    }).join('');
    $('arena-cups').querySelectorAll('[data-arena-cup]').forEach(button => {
      button.onclick = () => G.Game.startRun(button.dataset.arenaCup, selectedDifficulty);
    });
  }

  function open() {
    selectedDifficulty ||= G.Arena.defaultDifficulty;
    renderDifficulty();
    $('arena-survival').onclick = () => G.Game.startRun('survival', selectedDifficulty);
    $('scr-arena').querySelector('.arena-box').scrollTop = 0;
    G.UI.show('scr-arena');
  }

  function results(result, back) {
    const { mode, cup, difficulty, defeated, ms, outcome, rank, first, saved, best } = result;
    const record = !cup && G.DB.arenaScores(difficulty.id)[0];
    const complete = outcome === 'won';
    $('arena-over-title').textContent = complete ? `¡${mode.name} ganada!` :
      outcome === 'lost' ? 'Has caído en el coliseo' : 'Participación abandonada';
    $('arena-over-mode').textContent = `${mode.name} · ${difficulty.name}`;
    const count = cup ? `${defeated} / ${cup.roster.length}` : defeated;
    $('arena-over-stats').innerHTML = `
      <div><span>Jefes derrotados</span><b>${count}</b></div>
      <div><span>Combate hasta la última victoria</span><b>${defeated ? time(ms) : '—'}</b></div>
      ${record ? `<div><span>Récord personal</span><b>${record.defeated} · ${time(record.ms)}</b></div>` : ''}
      ${rank ? `<div><span>Puesto en la clasificación local</span><b>#${rank}</b></div>` : ''}
      ${best ? `<div><span>${cup ? 'Nuevo mejor tiempo' : 'Nuevo récord personal'}</span><b>★</b></div>` : ''}`;
    const next = cup && G.Arena.cups[G.Arena.cups.indexOf(cup) + 1];
    $('arena-over-note').textContent = saved === false ? 'No se pudo guardar la partida en este dispositivo.' :
      first ? `Primer triunfo · +${cup.coins} monedas y +${cup.tickets} ${cup.tickets === 1 ? 'ticket' : 'tickets'}.${next ? ` ${next.name} desbloqueada.` : ''}` :
      cup && !complete ? 'Supera toda la serie en una sola participación para ganar la copa.' : '';
    $('arena-over-back').onclick = back;
    $('arena-over-retry').onclick = () => G.Game.startRun(mode.id, difficulty.id);
    G.UI.show('scr-arena-over');
  }

  function drawBanner(ctx, w, h, run) {
    let title, sub;
    if (run.phase === 'entry') {
      title = `Entra ${run.boss.name}`;
      sub = ['Puerta norte', 'Puerta este', 'Puerta oeste'][run.gate];
    } else if (run.phase === 'break') {
      title = '¡Jefe derrotado!';
      sub = 'Elige una mejora antes de la siguiente ronda';
    } else if (run.boss.arenaShift > 0) {
      title = '¡Fase 2!';
      sub = 'El jefe cambia de patrón';
    } else if (run.message > 0) {
      title = '¡Combate!';
      sub = '';
    } else return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(25, 16, 29, .92)';
    const width = Math.min(350, w - 24);
    const y = Math.max(104, h * 0.27);
    ctx.fillRect((w - width) / 2, y, width, 54);
    ctx.strokeStyle = '#e8b866';
    ctx.strokeRect((w - width) / 2, y, width, 54);
    ctx.font = '700 22px Pixelify, system-ui';
    ctx.fillStyle = '#ffdc9a';
    ctx.fillText(title, w / 2, y + 24, width - 18);
    ctx.font = '600 13px Pixelify, system-ui';
    ctx.fillStyle = '#ffedcf';
    ctx.fillText(sub, w / 2, y + 44, width - 18);
    ctx.restore();
  }

  function drawMarker(ctx, w, h, boss) {
    if (!boss || boss.dead || G.Camera.sees(boss.x, boss.y - boss.bodyH / 2, -22)) return;
    const camera = G.Camera;
    const dx = (boss.x - camera.x) * camera.scale;
    const dy = (boss.y - boss.bodyH / 2 - camera.y) * camera.scale;
    const k = Math.min((w / 2 - 22) / Math.max(1, Math.abs(dx)),
                       (h / 2 - 45) / Math.max(1, Math.abs(dy)));
    ctx.save();
    ctx.translate(w / 2 + dx * k, h / 2 + dy * k);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath();
    ctx.moveTo(12, 0); ctx.lineTo(-8, -8); ctx.lineTo(-5, 0); ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fillStyle = '#ffd778'; ctx.fill();
    ctx.strokeStyle = '#392831'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  return { open, results, drawBanner, drawMarker, time };
})();
