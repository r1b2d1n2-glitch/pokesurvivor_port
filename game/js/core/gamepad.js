/* Controller support for the offline edition. */
(() => {
  const directions = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const physicalKeys = new Set();
  const movement = new Set();
  const menuSelectors = [
    '#tap-start', '#pull-fx', '#sound-panel', '#scr-settings',
    'section.scr:not(#scr-menu)', '#scr-menu'
  ];
  const controls = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), .card, .cell:not(.locked)';
  let previousButtons = [];
  let previousDirection = -1;
  let nextMenuRepeat = 0;
  let selected = null;
  const defaultButtons = [0, 1, 4, 5, 9];
  const actionIndices = [0, 1, 4, 5, 9];
  const actionLabels = ['Confirmar', 'Volver', 'Ataque anterior', 'Ataque siguiente', 'Pausa'];
  let controllerIndex = null;
  let nativeController = null;
  let currentPad = null;
  let bindings = defaultButtons;
  let activeDevice = '';
  let calibration = null;
  let rawButtons = [];

  function bindingKey(pad) { return 'ps.gamepad.' + pad.id; }

  function loadBindings(pad) {
    try {
      const values = JSON.parse(localStorage.getItem(bindingKey(pad)));
      if (Array.isArray(values) && values.length === actionIndices.length &&
          values.every(index => Number.isInteger(index) && index >= 0 && index < pad.buttons.length)) return values;
    } catch {}
    return defaultButtons;
  }

  function updateControls() {
    const panel = document.getElementById('set-body');
    if (!panel || !document.querySelector('#scr-settings:not(.hidden) [data-t=ctl].on')) {
      calibration = null;
      return;
    }
    let status = panel.querySelector('#gamepad-status');
    if (!status) {
      const section = document.createElement('section');
      section.innerHTML = '<h3 class="set-h">Mando</h3><p class="sub" id="gamepad-status" role="status"></p>' +
        '<button type="button" class="btn small" id="gamepad-calibrate" hidden>Configurar botones</button>';
      panel.append(section);
      status = section.querySelector('#gamepad-status');
      section.querySelector('button').onclick = () => {
        if (calibration) calibration = null;
        else if (currentPad?.mapping !== 'standard') calibration = [];
        updateControls();
      };
    }
    const button = panel.querySelector('#gamepad-calibrate');
    const text = calibration ? 'Pulsa el botón para: ' + actionLabels[calibration.length]
      : currentPad ? 'Detectado: ' + (currentPad.id || 'mando')
        + (currentPad.mapping === 'standard' ? '' : ' · Puedes configurar los botones.')
      : 'Pulsa un botón del mando para comprobar la conexión.';
    if (status.textContent !== text) status.textContent = text;
    button.classList.toggle('hidden', !currentPad || currentPad.mapping === 'standard');
    button.hidden = !currentPad || currentPad.mapping === 'standard';
    const buttonLabel = calibration ? 'Cancelar configuración' : 'Configurar botones';
    if (!button.hidden && button.textContent !== buttonLabel) button.textContent = buttonLabel;
  }

  window.addEventListener('pokesurvivor-native-gamepad', ({detail}) => {
    nativeController = detail ? {
      index: -1, id: 'Mando Android', mapping: 'standard', connected: true,
      axes: [detail.x, detail.y],
      buttons: Array.from({length: 16}, (_, index) => ({pressed: Boolean(detail.mask & (1 << index))}))
    } : null;
  });

  function key(type, code, value = code) {
    window.dispatchEvent(new KeyboardEvent(type, {code, key: value, bubbles: true, cancelable: true}));
  }

  function tap(code, value = code) {
    key('keydown', code, value);
    key('keyup', code, value);
  }

  function setMovement(states) {
    directions.forEach((code, index) => {
      if (states[index] && !movement.has(code)) {
        movement.add(code);
        if (!physicalKeys.has(code)) key('keydown', code);
      } else if (!states[index] && movement.delete(code) && !physicalKeys.has(code)) {
        key('keyup', code);
      }
    });
  }

  function trackKeyboard(event) {
    if (!event.isTrusted || !directions.includes(event.code)) return;
    if (event.type === 'keydown') physicalKeys.add(event.code);
    else {
      physicalKeys.delete(event.code);
      // The game's keyup listener releases this key. Restore it on the next poll if held.
      movement.delete(event.code);
    }
  }

  function visible(element) {
    return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
  }

  function highlight(element) {
    if (selected === element) return;
    selected?.classList.remove('gamepad-focus');
    selected = element;
    selected?.classList.add('gamepad-focus');
    selected?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }

  function activeMenu() {
    for (const selector of menuSelectors) {
      const match = Array.from(document.querySelectorAll(selector)).find(visible);
      if (match) return match;
    }
    return null;
  }

  function navigate(menu, direction, justPressed, now) {
    const choices = Array.from(menu.querySelectorAll(controls)).filter(visible);
    if (!choices.includes(selected)) highlight(null);
    if (choices.length && direction !== -1 && (direction !== previousDirection || now >= nextMenuRepeat)) {
      const index = choices.indexOf(selected);
      const delta = direction === 0 || direction === 2 ? -1 : 1;
      const next = index === -1 ? (delta > 0 ? 0 : choices.length - 1) : (index + delta + choices.length) % choices.length;
      highlight(choices[next] ?? null);
      nextMenuRepeat = now + (direction === previousDirection ? 120 : 330);
    }
    if (selected instanceof HTMLSelectElement && (justPressed(4) || justPressed(5))) {
      const index = (selected.selectedIndex + (justPressed(4) ? -1 : 1) + selected.options.length) % selected.options.length;
      selected.selectedIndex = index;
      selected.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (justPressed(0)) {
      if (menu.id === 'tap-start') menu.click();
      else (selected ?? choices[0])?.click();
    }
    if (justPressed(1)) {
      const back = menu.querySelector('[data-back], [data-close], #set-close, #starter-back, #btn-resume, #btn-again, #pull-close, #bond-back');
      if (back && visible(back)) back.click();
      else if (menu.id !== 'scr-menu') tap('Escape');
    }
    previousDirection = direction;
  }

  function reset() {
    setMovement([]);
    previousButtons = [];
    previousDirection = -1;
    controllerIndex = null;
    calibration = null;
    currentPad = null;
    rawButtons = [];
    highlight(null);
  }

  window.addEventListener('keydown', trackKeyboard);
  window.addEventListener('keyup', trackKeyboard);
  window.addEventListener('blur', () => { physicalKeys.clear(); nativeController = null; reset(); });
  window.addEventListener('pointerdown', () => highlight(null));

  function connectedPads() {
    try {
      return Array.from(navigator.getGamepads?.() || [])
        .filter(p => p?.connected && p.axes.length >= 2 && p.buttons.length > 0);
    } catch { return []; }
  }

  G.Gamepads = {
    players() {
      const connected = connectedPads();
      return connected.length || !nativeController ? connected : [nativeController];
    }
  };

  function poll(now) {
    requestAnimationFrame(poll);
    if (document.hidden || !document.hasFocus()) return;
    const connected = connectedPads();
    const used = connected.find(p => p.buttons.some(b => b.pressed));
    const pad = nativeController || used || connected.find(p => p.index === controllerIndex)
      || connected.find(p => p.mapping === 'standard') || connected[0];
    if (!pad) {
      if (controllerIndex !== null) reset();
      updateControls();
      return;
    }
    if (controllerIndex !== pad.index || activeDevice !== pad.id) {
      reset();
      bindings = loadBindings(pad);
      activeDevice = pad.id;
    }
    controllerIndex = pad.index;
    currentPad = pad;
    updateControls();

    const pressed = Array.from(pad.buttons, button => Boolean(button.pressed || button.value >= 0.6));
    if (calibration) {
      const index = pressed.findIndex((down, i) => down && !rawButtons[i]);
      if (index >= 0 && !calibration.includes(index)) {
        calibration.push(index);
        if (calibration.length === actionIndices.length) {
          bindings = calibration;
          try { localStorage.setItem(bindingKey(pad), JSON.stringify(bindings)); } catch {}
          calibration = null;
        }
      }
      rawButtons = pressed;
      previousButtons = Object.fromEntries(actionIndices.map((action, i) => [action, pressed[bindings[i]]]));
      setMovement([]);
      return;
    }
    rawButtons = pressed;
    const buttons = pressed.slice();
    if (pad.mapping !== 'standard') {
      actionIndices.forEach((action, index) => { buttons[action] = pressed[bindings[index]]; });
    }
    const justPressed = index => buttons[index] && !previousButtons[index];
    const [x = 0, y = 0] = pad.axes;
    const move = [buttons[12] || y < -0.32, buttons[13] || y > 0.32, buttons[14] || x < -0.32, buttons[15] || x > 0.32];
    const menu = activeMenu();
    if (G.Coop?.controlsActive && !menu) {
      setMovement([]);
      highlight(null);
      if (justPressed(9) && !G.Coop.guest) G.Game.togglePause();
      previousButtons = buttons;
      return;
    }
    setMovement(menu ? [] : move);
    if (menu) navigate(menu, move.indexOf(true), justPressed, now);
    else {
      highlight(null);
      previousDirection = -1;
      if (justPressed(4)) tap('KeyQ', 'q');
      if (justPressed(5)) tap('KeyE', 'e');
      if (justPressed(0)) tap('Enter');
    }
    if (justPressed(9) && (!menu || menu.id === 'scr-pause')) tap('Escape');
    previousButtons = buttons;
  }

  requestAnimationFrame(poll);
})();
