// Recorrido: escribes "mega", se pulsa esa opción y se sigue hasta que empieza la descarga.
// El estado vive en el proceso de fondo, porque el recorrido cruza páginas y pestañas.
const createTrip = ({ host, send, alive, refresh, getItems, runItem, pageUrl }) => {
  const PAGE_WAIT = 90000;
  const OPTION_WAIT = 6000;
  const MAX_STEPS = 6;
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  let running = false;

  // Aviso en la página: al abrirse otra pestaña, el panel de la extensión se cierra.
  let toast = null;
  const notify = (trip) => {
    if (!toast?.host.isConnected) {
      const holder = document.createElement('div');
      holder.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647';
      const root = holder.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>
        div{display:flex;align-items:center;gap:12px;max-width:340px;padding:12px 14px;border-radius:8px;background:#14211f;color:#fff;font:14px/1.4 "Segoe UI",system-ui,sans-serif;box-shadow:0 6px 24px #0005}
        div.wait{background:#7a3e00}
        button{flex:none;padding:4px 10px;border:1px solid #fff8;border-radius:6px;background:none;color:#fff;font:inherit;cursor:pointer}
      </style><div role="status"><span></span><button>Parar</button></div>`;
      document.documentElement.append(holder);
      toast = { host: holder, box: root.querySelector('div'), text: root.querySelector('span'), stop: root.querySelector('button') };
    }
    toast.text.textContent = trip.message;
    toast.box.className = trip.waiting && !trip.done ? 'wait' : '';
    toast.stop.style.display = trip.done ? 'none' : '';
    toast.stop.onclick = () => patch(trip.id, { done: true, message: 'Parado.' });
    if (trip.done) {
      const { host: holder } = toast;
      toast = null;
      setTimeout(() => holder.remove(), 7000);
    }
  };

  const shown = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 40 && box.height > 10 && element.checkVisibility({ visibilityProperty: true });
  };
  // Los captchas y las contraseñas son cosa del usuario: solo se detectan para esperar.
  const captchaPending = () => {
    const frames = [...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile')]
      .filter((element) => !element.closest('.grecaptcha-badge') && element.dataset.size !== 'invisible' && shown(element));
    if (!frames.length) return false;
    const answers = [...document.querySelectorAll('[name="g-recaptcha-response"], [name="h-captcha-response"], [name="cf-turnstile-response"]')];
    return !answers.some((answer) => answer.value);
  };
  const loginPending = () => [...document.querySelectorAll('input[type="password"]')].some(shown);

  const get = () => send({ type: 'trip' });
  const patch = (id, change) => send({ type: 'trip-set', id, change });

  // Los botones falsos suelen llevar a otra web: solo valen los de esta, o un archivo claro.
  const finishers = (word) =>
    getItems().filter((item) =>
      item.safeForAuto &&
      (!item.href || item.category || CD.sameSite(CD.hostOf(item.href), host) || Detector.hostHasWord(item.href, word)));

  const best = (items) => {
    const score = (item) => (item.category ? 2 : 0) + (item.signal === 'enlace' ? 2 : 0) + (item.signal === 'palabra' ? 1 : 0);
    return [...items].sort((a, b) => score(b) - score(a))[0];
  };

  const act = async (trip, target) => {
    const { element, href, category } = target;
    await patch(trip.id, { steps: trip.steps + 1, ...(href ? { expected: CD.hostOf(href) } : {}) });
    if (element.localName === 'option') {
      const select = element.closest('select');
      select.value = element.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (href && category) {
      const result = await runItem(target, 'all');
      const text = { ok: 'Descargado.', blocked: 'Bloqueado: no es un tipo de archivo permitido.' }[result];
      if (text) {
        await patch(trip.id, { done: true, ok: result === 'ok', message: text });
        return;
      }
    }
    await send({ type: 'watch', host, mode: 'all', trip: trip.id });
    if (href && element.target && element.target !== '_self') await send({ type: 'open', url: href, trip: trip.id });
    else element.click();
  };

  const run = async () => {
    if (running) return;
    running = true;
    try {
      let current = null;
      let seen = new Set();
      let page = pageUrl();
      let since = Date.now();
      let after = null;

      while (alive()) {
        const trip = await get();
        if (!trip) return;
        notify(trip);
        if (trip.done) return;
        if (trip.id !== current) {
          current = trip.id;
          seen = new Set();
          after = null;
          since = Date.now();
        }
        if (page !== pageUrl()) {
          page = pageUrl();
          seen = new Set();
          since = Date.now();
        }
        if (trip.steps >= MAX_STEPS) {
          await patch(trip.id, { done: true, message: 'Demasiados pasos seguidos. Continúa tú desde aquí.' });
          continue;
        }
        refresh();

        if (trip.stage === 'choose') {
          const option = Detector.findOption(trip.word);
          const doors = finishers(trip.word).filter((item) => !seen.has(item.key));
          if (option) {
            // En un desplegable o casilla, el botón de descargar ya estaba en la página.
            const setting = option.element.matches('option, label, input');
            seen = new Set(setting ? [] : finishers(trip.word).map((item) => item.key));
            after = setting ? option.element.closest('select') || option.element : null;
            since = Date.now();
            await patch(trip.id, { stage: 'finish', message: `Elegido: ${option.label}. Buscando el archivo…` });
            await act({ ...trip }, option);
          } else if (!trip.opened && doors.length === 1 && Date.now() - since > 1200) {
            // Un único botón de descarga: puede que las opciones salgan al pulsarlo.
            seen.add(doors[0].key);
            since = Date.now();
            await patch(trip.id, { opened: true });
            await act({ ...trip }, { ...doors[0], category: null });
          } else if (Date.now() - since > OPTION_WAIT) {
            await patch(trip.id, { done: true, message: `No veo ninguna opción con «${trip.word}» en esta página.` });
            continue;
          }
        } else {
          let choices = finishers(trip.word).filter((item) => !seen.has(item.key));
          if (after?.isConnected) {
            const later = choices.filter((item) =>
              after.compareDocumentPosition(item.element) & Node.DOCUMENT_POSITION_FOLLOWING);
            choices = later.length ? [later[0]] : choices;
          }
          const target = best(choices);
          const captcha = captchaPending();
          if (captcha || (!target && loginPending())) {
            since = Date.now();
            if (!trip.waiting) {
              await patch(trip.id, {
                waiting: true,
                until: Date.now() + 10 * 60 * 1000,
                message: captcha ? 'Te toca: resuelve el captcha y sigo yo.' : 'Te toca: inicia sesión y sigo yo.',
              });
            }
          } else if (target) {
            finishers(trip.word).forEach((item) => seen.add(item.key));
            since = Date.now();
            after = null;
            await patch(trip.id, { waiting: false, message: 'Pulsado el botón de descarga. Esperando el archivo…' });
            await act({ ...trip }, target);
          } else if (Date.now() - since > PAGE_WAIT) {
            await patch(trip.id, { done: true, message: 'No ha empezado ninguna descarga. Continúa tú desde aquí.' });
            continue;
          }
        }
        await sleep(900);
      }
    } finally {
      running = false;
    }
  };

  return { run, active: () => running };
};
