importScripts('common.js');

// Descargas que hemos pedido y aún no sabemos qué son: URL -> { mode, key, resolve }.
const pending = new Map();
// Webs donde acabamos de pulsar un botón solos: las descargas que salgan de ahí se vigilan.
let watches = [];

const HISTORY_MAX = 3000;
let queue = Promise.resolve();
const editHistory = (edit) => {
  queue = queue.then(async () => {
    const { history = [] } = await chrome.storage.local.get('history');
    await chrome.storage.local.set({ history: edit(history).slice(-HISTORY_MAX) });
  }).catch(console.error);
  return queue;
};
const remember = (key) => editHistory((list) => [...list.filter((entry) => entry !== key), key]);
const forget = (key) => editHistory((list) => list.filter((entry) => entry !== key));

const discard = async (id) => {
  await chrome.downloads.cancel(id).catch(() => {});
  await chrome.downloads.erase({ id }).catch(() => {});
};

const isPage = (item) => /^(text\/html|application\/xhtml\+xml)/i.test(item.mime || '') || /^html?$/.test(CD.extOf(item.filename));

// Sin clic tuyo solo pasan tipos conocidos (vídeo, PDF, imagen, documentos...).
// Es una lista de permitidos, así que programas e instaladores quedan siempre fuera.
const judge = async (item, mode) => {
  if (isPage(item)) return 'page';
  // Se pidió un PDF o un vídeo y llega un texto: es el mensaje de error del servidor.
  const expected = CD.categoryOfUrl(item.url);
  const got = CD.extOf(item.filename);
  if (expected && ['txt', 'json', 'xml'].includes(got) && !new URL(item.url).pathname.toLowerCase().endsWith(`.${got}`)) return 'error';
  if (mode === 'one') return 'ok';
  const category = CD.categoryOfName(item.filename);
  if (!category) return 'blocked';
  if (mode === 'auto' && !(await CD.loadSettings()).types[category]) return 'blocked';
  return 'ok';
};

const originHost = (item) => {
  const blob = /^blob:(https?:.*)$/.exec(item.finalUrl || item.url || '');
  return CD.hostOf(blob ? blob[1] : item.referrer);
};

const fromWatch = (item, watch) => {
  const origin = originHost(item);
  if (origin === '' || origin === watch.host) return true;
  return Boolean(watch.trip) && CD.sameSite(CD.hostOf(item.finalUrl || item.url), watch.host);
};

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const own = item.byExtensionId === chrome.runtime.id ? pending.get(item.url) : null;
  const now = Date.now();
  watches = watches.filter((watch) => watch.until > now);
  const watch = own || item.byExtensionId ? null : watches.find((entry) => fromWatch(item, entry));
  if (!own && !watch) return undefined;

  judge(item, (own || watch).mode).then(async (verdict) => {
    // Se responde antes de cancelar: la cancelación también avisa, y parecería un fallo.
    own?.resolve(verdict);
    if (watch?.trip) {
      watches = watches.filter((entry) => entry !== watch);
      await patchTrip(watch.trip, {
        done: true,
        ok: verdict === 'ok',
        message: verdict === 'ok' ? `Descargando ${item.filename.split(/[\\/]/).pop()}` : 'Bloqueado: no es un tipo de archivo permitido.',
      });
    }
    if (verdict !== 'ok') await discard(item.id);
    suggest();
  });
  return true;
});

chrome.downloads.onChanged.addListener(async (delta) => {
  if (delta.state?.current && delta.state.current !== 'in_progress') {
    for (const job of pending.values()) {
      if (job.id === delta.id) await settle(job);
    }
  }
  if (!delta.state || delta.state.current === 'in_progress') return;
  const name = `download:${delta.id}`;
  const { [name]: key } = await chrome.storage.session.get(name);
  if (!key) return;
  await chrome.storage.session.remove(name);
  if (delta.state.current === 'interrupted') await forget(key);
});

// Un archivo pequeño, u otra extensión, puede terminar la descarga antes de que nos pregunten el nombre.
const settle = async (job) => {
  const [item] = await chrome.downloads.search({ id: job.id });
  if (!item || item.state === 'in_progress' || job.settled) return;
  if (item.state === 'interrupted') {
    job.resolve('error');
    return;
  }
  const verdict = await judge(item, job.mode);
  if (job.settled) return;
  if (verdict !== 'ok') {
    await chrome.downloads.removeFile(item.id).catch(() => {});
    await chrome.downloads.erase({ id: item.id });
  }
  job.resolve(verdict);
};

const download = async ({ url, mode, key }) => {
  if (!/^https?:/i.test(url)) return 'error';
  const target = new URL(url).href;
  if (pending.has(target)) return 'ok';
  const job = { mode, key };
  const verdict = new Promise((resolve) => {
    job.resolve = (value) => {
      job.settled = true;
      resolve(value);
    };
  });
  const timer = setTimeout(() => job.resolve('error'), 60000);
  pending.set(target, job);
  try {
    job.id = await chrome.downloads.download({ url: target, conflictAction: 'uniquify' });
    await settle(job);
    const result = await verdict;
    if (result === 'ok') {
      await remember(key);
      const [current] = await chrome.downloads.search({ id: job.id });
      if (current?.state === 'in_progress') await chrome.storage.session.set({ [`download:${job.id}`]: key });
    } else if (result === 'error') {
      await discard(job.id);
    }
    return result;
  } catch {
    return 'error';
  } finally {
    clearTimeout(timer);
    pending.delete(target);
  }
};

// ---------- Recorridos ----------
const TRIP_LIFE = 5 * 60 * 1000;
const tripName = (tabId) => `trip:${tabId}`;
let tripQueue = Promise.resolve();
const inTripQueue = (work) => {
  const result = tripQueue.then(work);
  tripQueue = result.catch(console.error);
  return result;
};
const readTrip = async (tabId) => {
  const { [tripName(tabId)]: trip } = await chrome.storage.session.get(tripName(tabId));
  return trip && Date.now() < trip.until ? trip : null;
};
const allTrips = async () =>
  Object.entries(await chrome.storage.session.get(null)).filter(([name]) => name.startsWith('trip:'));

// El mismo recorrido puede estar en dos pestañas: la de origen y la que se abrió.
const patchTrip = (id, change) => inTripQueue(async () => {
  for (const [name, trip] of await allTrips()) {
    if (trip.id === id && !trip.done) await chrome.storage.session.set({ [name]: { ...trip, ...change } });
  }
});
const startTrip = (tabId, word) => inTripQueue(() => chrome.storage.session.set({
  [tripName(tabId)]: {
    id: crypto.randomUUID(), word, stage: 'choose', steps: 0, until: Date.now() + TRIP_LIFE,
    message: `Buscando «${word}»…`,
  },
}));
// La pestaña nueva continúa y la de origen solo muestra cómo va.
const moveTrip = (from, to) => inTripQueue(async () => {
  const trip = await readTrip(from);
  if (!trip || trip.done || trip.moved) return;
  await chrome.storage.session.set({ [tripName(to)]: trip, [tripName(from)]: { ...trip, moved: true } });
});

chrome.tabs.onRemoved.addListener((tabId) => { chrome.storage.session.remove(tripName(tabId)); });
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (!change.url || !tab.openerTabId || await readTrip(tabId)) return;
  const trip = await readTrip(tab.openerTabId);
  if (!trip || trip.done || trip.moved) return;
  // Las pestañas emergentes de publicidad no heredan el recorrido.
  const host = CD.hostOf(change.url);
  const named = trip.word.toLowerCase().split(/[\s,]+/).some((word) => word.length > 2 && host.split('.').includes(word));
  if (!named && !CD.sameSite(host, trip.expected || '')) return;
  await moveTrip(tab.openerTabId, tabId);
  chrome.tabs.sendMessage(tabId, { type: 'trip-go' }).catch(() => {});
});

const setBadge = async (tabId, count) => {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#0f766e' });
  await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
  await chrome.action.setBadgeText({ tabId, text: count ? String(Math.min(count, 99)) : '' });
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return undefined;
  switch (message.type) {
    case 'count':
      if (sender.tab) setBadge(sender.tab.id, message.count).catch(() => {});
      return undefined;
    case 'download':
      download(message).then(reply);
      return true;
    case 'trip':
      readTrip(sender.tab?.id).then((trip) => reply(trip && !trip.moved ? trip : null));
      return true;
    case 'trip-set':
      patchTrip(message.id, message.change).then(() => reply(true));
      return true;
    case 'trip-start':
      startTrip(message.tabId, message.word).then(() => reply(true));
      return true;
    case 'watch':
      if (message.trip) {
        watches = watches.filter((entry) => entry.trip !== message.trip);
        watches.push({ host: message.host, mode: message.mode, trip: message.trip, until: Date.now() + TRIP_LIFE });
        reply(true);
        return undefined;
      }
      if (message.mode === 'one') watches = watches.filter((entry) => entry.host !== message.host);
      else watches.push({ host: message.host, mode: message.mode, until: Date.now() + 15000 });
      remember(message.key).then(() => reply(true));
      return true;
    case 'open':
      if (!/^https?:/i.test(message.url)) return undefined;
      chrome.tabs.create({ url: message.url, openerTabId: sender.tab?.id }).then(async (tab) => {
        if (message.trip) await moveTrip(sender.tab.id, tab.id);
        chrome.tabs.sendMessage(tab.id, { type: 'trip-go' }).catch(() => {});
        reply(true);
      });
      return true;
    default:
      return undefined;
  }
});
