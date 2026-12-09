G.ShopUI = (() => {
  const $ = G.UI.$;
  let slot;
  let timer;

  function update() {
    if (!G.UI.isOpen('scr-shop')) { clearInterval(timer); return; }
    const rotation = G.Skins.rotation();
    const seconds = Math.ceil(rotation.remaining / 1000);
    $('shop-countdown').textContent = G.U.mmss(seconds);
    $('shop-balance').textContent = G.DB.save.coins.toLocaleString(G.I18n.lang);
    if (slot !== rotation.slot) {
      slot = rotation.slot;
      render(rotation.offers);
    }
  }

  function render(offers) {
    const save = G.DB.save;
    $('shop-grid').innerHTML = offers.map(skin => {
      const owned = save.skins.owned[skin.id];
      const status = owned ? 'Comprada' : save.coins < skin.price ? 'Saldo insuficiente' : 'Disponible';
      return `<article class="panel shop-offer">
        <h3 translate="no">${G.DEX_BY[skin.dex].name}</h3>
        <canvas aria-label="Vista previa de la skin" class="stage" width="130" height="90" style="--stage-c:${skin.color}"></canvas>
        <p><b>${skin.name}</b> <span class="coin"></span> ${skin.price}</p>
        <small>${status}</small>
        <button class="btn small ${owned ? '' : 'gold'}" data-skin-buy="${skin.id}" ${owned ? 'disabled' : ''}>${owned ? 'Comprada' : 'Comprar'}</button>
      </article>`;
    }).join('');
    for (const [i, card] of [...$('shop-grid').children].entries()) {
      const skin = offers[i];
      G.UI.sprite(card.querySelector('canvas'), skin.dex, { skin: skin.id, hero: true, lively: true, scale: 3 });
      card.querySelector('button').onclick = () => {
        const status = G.DB.buySkin(skin.id);
        $('shop-message').textContent = ({
          ok: 'Skin comprada. Puedes elegirla al seleccionar su Pokémon.',
          owned: 'Ya tienes esta skin.',
          balance: 'Saldo insuficiente.',
          expired: 'La oferta ha cambiado.',
          storage: 'No se pudo guardar la compra.'
        })[status];
        if (status === 'ok') { G.Audio.sfx('buy'); G.UI.refreshCoins(); }
        slot = null;
        update();
      };
    }
  }

  function open() {
    $('shop-message').textContent = '';
    G.UI.show('scr-shop');
    slot = null;
    clearInterval(timer);
    update();
    timer = setInterval(update, 125);
  }

  function picker(select, dex, selected = '', shiny = false) {
    const choices = G.Skins.options(dex);
    if (shiny && G.DB.ownsShiny(dex)) choices.push({ id: 'shiny', name: 'Shiny' });
    select.replaceChildren(...choices.map(skin => new Option(G.I18n.t(skin.name), skin.id)));
    select.value = choices.some(skin => skin.id === selected) ? selected : '';
  }

  return { open, picker };
})();
