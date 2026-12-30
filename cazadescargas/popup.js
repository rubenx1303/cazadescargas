const $ = (id) => document.getElementById(id);
const KIND = { video: 'Vídeo', pdf: 'PDF', image: 'Imagen', other: 'Archivo' };
const STATUS = {
  working: 'Descargando…',
  ok: 'Descargado',
  clicked: 'Botón pulsado',
  before: 'Ya lo descargaste antes',
  page: 'Lleva a otra página',
  blocked: 'Bloqueado por el tipo de archivo',
  error: 'No se pudo descargar',
};

let settings;
let tab;
let state = null;
let drawn = '';

const ask = (message) => chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).catch(() => null);
const save = async (change) => {
  Object.assign(settings, change);
  await chrome.storage.local.set(change);
  drawSettings();
  setTimeout(() => update(), 150);
};

const drawSettings = () => {
  $('enabled').checked = settings.enabled;
  $('power-text').textContent = settings.enabled ? 'Encendida' : 'Apagada';
  $('highlight').checked = settings.highlight;
  $('limit').value = settings.limit;
  document.querySelectorAll('[data-kind]').forEach((box) => { box.checked = settings.types[box.dataset.kind]; });
  $('trusted-box').hidden = settings.trusted.length === 0;
  $('trusted-list').replaceChildren(...settings.trusted.map((host) => {
    const row = document.createElement('li');
    const remove = document.createElement('button');
    remove.className = 'plain';
    remove.textContent = 'Quitar';
    remove.setAttribute('aria-label', `Quitar ${host}`);
    remove.onclick = () => save({ trusted: settings.trusted.filter((entry) => entry !== host) });
    row.append(host, remove);
    return row;
  }));
};

const row = (item) => {
  const line = document.createElement('li');
  const name = document.createElement('button');
  const title = document.createElement('span');
  const note = document.createElement('small');
  const get = document.createElement('button');
  name.className = 'name';
  name.title = 'Ver en la página';
  title.textContent = item.label;
  note.textContent = STATUS[item.status] || KIND[item.category] || 'Botón de descarga';
  note.classList.toggle('bad', ['error', 'blocked'].includes(item.status));
  name.append(title, note);
  name.onclick = () => ask({ type: 'show', key: item.key });
  get.className = 'get';
  get.textContent = 'Bajar';
  get.setAttribute('aria-label', `Bajar ${item.label}`);
  get.disabled = item.status === 'working';
  get.onclick = async () => {
    get.disabled = true;
    await ask({ type: 'one', key: item.key });
    update();
  };
  line.append(name, get);
  return line;
};

const say = (text) => {
  $('message').hidden = !text;
  $('message').textContent = text || '';
};

const drawState = () => {
  const web = /^https?:/.test(tab.url || '');
  $('site').hidden = !web || !settings.enabled;
  $('trip').hidden = !web || !settings.enabled || !state;
  $('reload').hidden = true;
  $('bar').hidden = true;
  if (web) {
    const host = CD.hostOf(tab.url);
    const trusted = CD.isTrusted(host, settings.trusted);
    $('host').textContent = host;
    $('trusted').checked = trusted;
    $('trust-text').textContent = trusted ? 'Descarga sola al entrar' : 'Activa para que descargue sola aquí';
  }

  const items = (settings.enabled && state?.items) || [];
  const signature = JSON.stringify(items);
  if (signature !== drawn) {
    drawn = signature;
    $('items').replaceChildren(...items.map(row));
  }

  if (!settings.enabled) return say('Enciéndela para buscar descargas.');
  if (!web) return say('El navegador no permite usar extensiones en esta página.');
  if (!state) {
    $('reload').hidden = false;
    return say('Recarga la página para que pueda buscar en ella.');
  }
  if (!items.length) return say('No hay descargas a la vista en esta página.');

  const left = items.filter((item) => !item.status && (item.safe || item.category === 'image')).length;
  $('bar').hidden = items.length < 2;
  $('all').disabled = left === 0;
  $('all').textContent = left ? `Bajar todo (${left})` : 'No queda nada por bajar';
  return say(state.limitReached ? `Se alcanzó el máximo de ${settings.limit} por página. Puedes bajar el resto desde aquí.` : '');
};

const update = async (rescan = false) => {
  state = /^https?:/.test(tab.url || '') ? await ask({ type: 'list', rescan }) : null;
  drawState();
  await drawTrip();
};

let trip = null;
const drawTrip = async () => {
  const name = `trip:${tab.id}`;
  trip = (await chrome.storage.session.get(name))[name] || null;
  const busy = Boolean(trip) && !trip.done && Date.now() < trip.until;
  $('go').textContent = busy ? 'Parar' : 'Ir';
  $('trip-text').hidden = !trip;
  $('trip-text').textContent = trip?.message || '';
};
const goTo = async (word) => {
  $('word').value = word;
  await chrome.storage.local.set({ lastWord: word });
  await chrome.runtime.sendMessage({ type: 'trip-start', tabId: tab.id, word });
  await ask({ type: 'trip-go' });
  await drawTrip();
};

// Texto del botón y palabra que se busca. "1080" encuentra tanto "1080p" como "1080".
const QUICK = [
  ['Mega', 'mega'], ['MediaFire', 'mediafire'], ['Google Drive', 'drive'],
  ['1080p', '1080'], ['720p', '720'], ['MP4', 'mp4'], ['PDF', 'pdf'],
];
$('quick').append(...QUICK.map(([label, word]) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = () => goTo(word);
  return button;
}));

$('trip').onsubmit = async (event) => {
  event.preventDefault();
  if ($('go').textContent === 'Parar') {
    await chrome.runtime.sendMessage({ type: 'trip-set', id: trip.id, change: { done: true, message: 'Parado.' } });
    await drawTrip();
  } else {
    const word = $('word').value.trim();
    if (word) await goTo(word);
  }
};

$('enabled').onchange = (event) => save({ enabled: event.target.checked });
$('highlight').onchange = (event) => save({ highlight: event.target.checked });
$('limit').onchange = (event) => {
  const value = Math.round(Number(event.target.value));
  save({ limit: Math.min(100, Math.max(1, value || CD.DEFAULTS.limit)) });
};
document.querySelectorAll('[data-kind]').forEach((box) => {
  box.onchange = () => save({ types: { ...settings.types, [box.dataset.kind]: box.checked } });
});
$('trusted').onchange = (event) => {
  const host = CD.hostOf(tab.url);
  const others = settings.trusted.filter((entry) => !CD.isTrusted(host, [entry]));
  save({ trusted: event.target.checked ? [...others, host] : others });
};
$('all').onclick = async () => {
  $('all').disabled = true;
  await ask({ type: 'all' });
  update();
};
$('reload').onclick = async () => {
  await chrome.tabs.reload(tab.id);
  window.close();
};
$('forget').onclick = async () => {
  await chrome.storage.local.set({ history: [] });
  $('forget').textContent = 'Olvidado';
  update();
};

(async () => {
  settings = await CD.loadSettings();
  // ?tab=ID permite abrir el panel en una pestaña normal para probarlo.
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  tab = forced ? await chrome.tabs.get(forced) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  drawSettings();
  $('word').value = (await chrome.storage.local.get({ lastWord: '' })).lastWord;
  await update(true);
  if (!$('trip').hidden) $('word').select();
  setInterval(() => update(), 1000);
})();
