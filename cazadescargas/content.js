(async () => {
  const host = CD.hostOf(location.href);
  const pageUrl = () => location.href.split('#')[0];
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  let settings = await CD.loadSettings();
  let history = new Set((await chrome.storage.local.get({ history: [] })).history);
  let items = [];
  let page = pageUrl();
  let autoCount = 0;
  let autoTries = 0;
  let autoRunning = false;
  const status = new Map();
  const outlined = new Map();

  const trusted = () => CD.isTrusted(host, settings.trusted);
  // Al actualizar o quitar la extensión, este código queda huérfano en las pestañas abiertas.
  const alive = () => Boolean(chrome.runtime?.id);
  const send = (message) => (alive() ? chrome.runtime.sendMessage(message).catch(() => undefined) : Promise.resolve());

  const paint = () => {
    const wanted = new Set(settings.enabled && settings.highlight ? items.map((item) => item.element) : []);
    for (const [element, previous] of outlined) {
      if (wanted.has(element)) continue;
      element.style.outline = previous.outline;
      element.style.outlineOffset = previous.offset;
      outlined.delete(element);
    }
    for (const element of wanted) {
      if (outlined.has(element)) continue;
      outlined.set(element, { outline: element.style.outline, offset: element.style.outlineOffset });
      element.style.outline = '2px solid #0f9f8f';
      element.style.outlineOffset = '2px';
    }
  };

  const refresh = () => {
    if (pageUrl() !== page) {
      page = pageUrl();
      autoCount = 0;
      autoTries = 0;
      status.clear();
    }
    const byKey = new Map();
    const repeats = new Map();
    if (settings.enabled) {
      for (const item of Detector.scan()) {
        if (item.href) {
          item.key = CD.fileKey(item.href);
        } else {
          const base = `${page}|${item.label}`;
          const nth = repeats.get(base) || 0;
          repeats.set(base, nth + 1);
          item.key = `${base}|${nth}`;
        }
        if (!byKey.has(item.key)) byKey.set(item.key, item);
      }
    }
    items = [...byKey.values()];
    paint();
    send({ type: 'count', count: items.length });
  };

  const press = async (item, mode) => {
    await send({ type: 'watch', host, mode, key: item.key });
    item.element.click();
    return 'clicked';
  };

  const run = async (item, mode) => {
    status.set(item.key, 'working');
    let result;
    if (!item.href) {
      result = await press(item, mode);
    } else {
      result = await send({ type: 'download', url: item.href, mode, key: item.key });
      const ownFile = item.element.hasAttribute('download') && new URL(item.href).origin === location.origin;
      if (result === 'error' && ownFile) {
        // Hay servidores que solo entregan el archivo si la petición sale de su propia página.
        result = await press(item, mode);
      } else if (mode === 'one' && (result === 'page' || result === 'error')) {
        if (item.element.target === '_blank') send({ type: 'open', url: item.href });
        else item.element.click();
        result = 'page';
      }
    }
    status.set(item.key, result || 'error');
    return result;
  };

  const trip = createTrip({ host, send, alive, refresh, getItems: () => items, runItem: run, pageUrl });

  const nextAuto = () =>
    items.find((item) =>
      item.safeForAuto && !status.has(item.key) && !history.has(item.key) &&
      (!item.category || settings.types[item.category]));

  const auto = async () => {
    if (autoRunning || trip.active()) return;
    autoRunning = true;
    try {
      while (
        alive() && settings.enabled && trusted() && !trip.active() &&
        document.visibilityState === 'visible' && autoCount < settings.limit && autoTries < settings.limit * 3
      ) {
        const item = nextAuto();
        if (!item) break;
        autoTries += 1;
        const result = await run(item, 'auto');
        // Lo que no acaba en archivo no gasta cupo, aunque los intentos también tienen tope.
        if (result === 'ok' || result === 'clicked') autoCount += 1;
        await sleep(700);
        refresh();
      }
    } finally {
      autoRunning = false;
    }
  };

  let timer = null;
  const schedule = (delay = 900) => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!alive()) {
        observer.disconnect();
        items = [];
        paint();
        return;
      }
      refresh();
      auto();
    }, delay);
  };
  const observer = new MutationObserver(() => schedule());

  const describe = () => ({
    host,
    trusted: trusted(),
    limitReached: trusted() && (autoCount >= settings.limit || autoTries >= settings.limit * 3) && Boolean(nextAuto()),
    items: items.map((item) => ({
      key: item.key,
      label: item.label,
      category: item.category,
      signal: item.signal,
      safe: item.safeForAuto,
      status: status.get(item.key) || (history.has(item.key) ? 'before' : null),
    })),
  });

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return undefined;
    if (message.type === 'list') {
      if (message.rescan) refresh();
      reply(describe());
      return undefined;
    }
    if (message.type === 'one') {
      const item = items.find((entry) => entry.key === message.key);
      if (item) run(item, 'one');
      reply(Boolean(item));
      return undefined;
    }
    if (message.type === 'all') {
      const batch = items.filter((item) => item.safeForAuto || item.category === 'image')
        .filter((item) => !status.has(item.key) && !history.has(item.key));
      batch.forEach((item) => status.set(item.key, 'working'));
      (async () => {
        for (const item of batch) {
          await run(item, 'all');
          await sleep(400);
        }
      })();
      reply(batch.length);
      return undefined;
    }
    if (message.type === 'trip-go') {
      trip.run();
      reply(true);
      return undefined;
    }
    if (message.type === 'show') {
      items.find((entry) => entry.key === message.key)?.element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return undefined;
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    if (changes.history) history = new Set(changes.history.newValue || []);
    if (Object.keys(changes).some((name) => name in CD.DEFAULTS)) {
      settings = await CD.loadSettings();
      schedule(50);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(200);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (settings.enabled) trip.run();
  schedule(300);
  // Botones que aparecen dentro de componentes cerrados no avisan al observador.
  setTimeout(() => schedule(), 3000);
})();
