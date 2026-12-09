/* Variantes cosméticas, con una rotación por cada media hora del reloj local. */
G.Skins = (() => {
  const interval = 30 * 60 * 1000;
  const palettes = [
    { id: 'jade', name: 'Jade', color: '#46db96' },
    { id: 'coral', name: 'Coral', color: '#ff737b' },
    { id: 'indigo', name: 'Índigo', color: '#8b81ff' },
    { id: 'amber', name: 'Ámbar', color: '#ffc148' }
  ];
  const dexes = [1, 4, 7, 9, 25, 39, 52, 59, 65, 94, 133, 149, 152, 155, 158, 196, 197, 252, 255, 258, 280, 376, 387, 390, 393, 448, 495, 498, 501, 570, 700, 722, 725, 728, 810, 813, 816, 906, 909, 912];
  const catalog = dexes.flatMap(dex => palettes.map((palette, i) => ({
    ...palette, dex, id: `${dex}-${palette.id}`, price: 350 + i * 90 + (G.DEX_BY[dex].rarity - 1) * 55
  })));
  const byId = Object.fromEntries(catalog.map(skin => [skin.id, skin]));
  const recolors = new WeakMap();

  function rotation(now = Date.now()) {
    const local = now - new Date(now).getTimezoneOffset() * 60000;
    const slot = Math.floor(local / interval);
    return { slot, remaining: interval - (local % interval), offers: offers(slot) };
  }

  function offers(slot) {
    // Avanza una tanda completa en una permutación de todo el catálogo.
    // 37 es coprimo con los 160 elementos, por lo que visita todos los colores.
    const offset = (slot * 8) % catalog.length;
    return Array.from({ length: 8 }, (_, i) => catalog[((offset + i) * 37) % catalog.length]);
  }

  function variant(dex, id) {
    const skin = byId[id];
    return skin?.dex === dex ? skin : null;
  }

  function options(dex) {
    const skins = Object.keys(G.DB.save.skins.owned).map(id => variant(dex, id)).filter(Boolean);
    return [{ id: '', name: 'Color original' }, ...skins];
  }

  function recolor(img, skin) {
    let byColor = recolors.get(img);
    if (!byColor) recolors.set(img, byColor = new Map());
    if (byColor.has(skin.id)) return byColor.get(skin.id);
    // Ajuste de color también compatible con lienzos sin CanvasRenderingContext2D.filter.
    const mask = document.createElement('canvas');
    mask.width = img.width; mask.height = img.height;
    const ctx = mask.getContext('2d');
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = skin.color; ctx.fillRect(0, 0, mask.width, mask.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(img, 0, 0);
    const sheet = document.createElement('canvas');
    sheet.width = img.width; sheet.height = img.height;
    const draw = sheet.getContext('2d');
    draw.drawImage(img, 0, 0);
    draw.globalCompositeOperation = 'color'; draw.globalAlpha = 0.88;
    draw.drawImage(mask, 0, 0);
    byColor.set(skin.id, sheet);
    return sheet;
  }

  return { byId, variant, options, rotation, recolor };
})();
