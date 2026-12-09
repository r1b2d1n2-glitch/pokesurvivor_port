/* Suelo, gradas y puertas del Modo Arena. Las coordenadas son del mundo. */
G.Coliseum = (() => {
  const RX = 590, RY = 408;
  const gates = [-Math.PI / 2, -Math.PI / 6, -Math.PI * 5 / 6].map(angle => ({
    angle, x: (RX + 6) * Math.cos(angle), y: (RY + 6) * Math.sin(angle)
  }));
  let mural;

  function outside(x, y, r = 0) {
    return Math.hypot(x / (RX - r), y / (RY - r)) > 1;
  }

  function collide(entity) {
    const rx = RX - entity.r, ry = RY - entity.r;
    const distance = Math.hypot(entity.x / rx, entity.y / ry);
    if (distance <= 1) return false;
    entity.x /= distance;
    entity.y /= distance;
    return true;
  }

  function oval(ctx, rx, ry) {
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  }

  function paint() {
    const art = document.createElement('canvas');
    art.width = 784; art.height = 584;
    const ctx = art.getContext('2d');
    ctx.translate(392, 292);
    ctx.scale(0.5, 0.5);

    // Gradas de arenisca con escaleras entre los sectores.
    const tiers = ['#493331', '#785149', '#9d6d5b', '#a97d66', '#bb9071', '#c5a27e'];
    tiers.forEach((color, i) => {
      const offset = 156 - i * 24;
      oval(ctx, RX + offset, RY + offset);
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = '#533c37'; ctx.lineWidth = 6; ctx.stroke();
    });
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      const c = Math.cos(a), s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo((RX + 27) * c, (RY + 27) * s);
      ctx.lineTo((RX + 148) * c, (RY + 148) * s);
      ctx.strokeStyle = i % 3 ? '#805e51' : '#ddba8b';
      ctx.lineWidth = i % 3 ? 5 : 17; ctx.stroke();
    }
    for (let i = 0; i < 360; i++) {
      const a = i * 2.39996, off = 44 + 19 * (i % 6);
      ctx.fillStyle = ['#694342', '#774a59', '#465a65', '#e0b281'][i % 4];
      ctx.fillRect(Math.cos(a) * (RX + off), Math.sin(a) * (RY + off), 6, 8);
    }

    oval(ctx, RX + 5, RY + 5);
    ctx.fillStyle = '#66483d'; ctx.fill();
    ctx.strokeStyle = '#f2cb91'; ctx.lineWidth = 7; ctx.stroke();
    oval(ctx, RX - 2, RY - 2);
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#c39361'; ctx.fillRect(-RX, -RY, RX * 2, RY * 2);
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = i % 4 ? '#b88659' : '#dfb174';
      ctx.fillRect((G.U.hash(i, 0, 73) * 2 - 1) * RX, (G.U.hash(i, 1, 73) * 2 - 1) * RY, 2 + i % 6, 2);
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e5b982';
    oval(ctx, RX - 20, RY - 20); ctx.stroke();
    oval(ctx, RX - 27, RY - 27); ctx.stroke();
    for (const x of [-225, 225]) {
      ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + 10, 0);
      ctx.lineTo(x, 10); ctx.lineTo(x - 10, 0); ctx.closePath(); ctx.stroke();
    }
    ctx.strokeStyle = '#aa724d'; ctx.lineWidth = 7;
    oval(ctx, 137, 116); ctx.stroke();
    oval(ctx, 122, 102); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-122, 0); ctx.lineTo(-32, 0); ctx.moveTo(32, 0); ctx.lineTo(122, 0);
    ctx.stroke();
    oval(ctx, 32, 27); ctx.stroke();
    ctx.restore();
    return art;
  }

  function gate(ctx, gate, open) {
    ctx.save();
    ctx.translate(gate.x, gate.y);
    ctx.rotate(gate.angle + Math.PI / 2);
    ctx.fillStyle = '#745049'; ctx.fillRect(-60, -57, 120, 63);
    ctx.fillStyle = '#d6a77a';
    ctx.beginPath(); ctx.moveTo(-54, 4); ctx.lineTo(-54, -47);
    ctx.quadraticCurveTo(0, -112, 54, -47); ctx.lineTo(54, 4); ctx.fill();
    ctx.fillStyle = '#312332';
    ctx.beginPath(); ctx.moveTo(-37, 4); ctx.lineTo(-37, -40);
    ctx.quadraticCurveTo(0, -87, 37, -40); ctx.lineTo(37, 4); ctx.fill();
    ctx.fillStyle = open ? '#ffc968' : '#9d7657';
    for (const x of [-51, 45]) ctx.fillRect(x, -43, 6, 12);
    if (!open) {
      ctx.fillStyle = '#917362';
      for (let x = -30; x <= 30; x += 10) ctx.fillRect(x, -41, 3, 43);
      ctx.fillRect(-36, -21, 72, 4);
    }
    ctx.restore();
  }

  function draw(ctx, openGate) {
    mural ||= paint();
    ctx.fillStyle = '#31262d';
    ctx.fillRect(G.Camera.left() - 12, G.Camera.top() - 12, G.Camera.w + 24, G.Camera.h + 24);
    ctx.drawImage(mural, -784, -584, 1568, 1168);
    gates.forEach((entry, i) => gate(ctx, entry, i === openGate));
  }

  return { gates, outside, collide, draw };
})();
