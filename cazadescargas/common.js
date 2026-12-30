// Compartido por la página, el panel y el proceso de fondo.
const CD = (() => {
  const DEFAULTS = {
    enabled: true,
    highlight: true,
    trusted: [],
    types: { video: true, pdf: true, image: true, other: true },
    limit: 10,
  };

  const EXT = {
    video: ['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'wmv', 'mpg', 'mpeg', 'ogv', '3gp'],
    pdf: ['pdf'],
    image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tif', 'tiff', 'heic', 'psd', 'ai', 'eps'],
    other: [
      'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus',
      'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'csv', 'epub', 'mobi',
      'zip', 'rar', '7z', 'gz', 'tar', 'srt', 'vtt', 'ttf', 'otf', 'woff2', 'stl', 'glb', 'json', 'xml',
    ],
  };
  const CATEGORY_BY_EXT = Object.fromEntries(
    Object.entries(EXT).flatMap(([category, list]) => list.map((ext) => [ext, category])),
  );

  const extOf = (name) => {
    const match = /\.([a-z0-9]{1,8})$/i.exec(name || '');
    return match ? match[1].toLowerCase() : '';
  };

  const categoryOfName = (name) => CATEGORY_BY_EXT[extOf(name)] || null;

  const categoryOfUrl = (href) => {
    try {
      return categoryOfName(decodeURIComponent(new URL(href).pathname));
    } catch {
      return null;
    }
  };

  const hostOf = (href) => {
    try {
      return new URL(href).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const isTrusted = (host, trusted) =>
    Boolean(host) && trusted.some((entry) => host === entry || host.endsWith(`.${entry}`));

  // download12.mediafire.com y mediafire.com son la misma web.
  const site = (host) => {
    const parts = host.split('.');
    return parts.slice(/^(com?|org|net|gob|edu)$/.test(parts.at(-2)) ? -3 : -2).join('.');
  };
  const sameSite = (a, b) => Boolean(a) && Boolean(b) && site(a) === site(b);

  // Muchas webs firman sus enlaces: el mismo archivo cambia de URL en cada visita.
  const VOLATILE = /^(x-amz-.*|x-goog-.*|token|expires?|exp|signature|sig|hash|policy|key-pair-id|utm_.*|_|ts|timestamp|nonce)$/i;
  const fileKey = (href) => {
    try {
      const url = new URL(href);
      url.hash = '';
      for (const name of [...url.searchParams.keys()]) {
        if (VOLATILE.test(name)) url.searchParams.delete(name);
      }
      return url.href;
    } catch {
      return href;
    }
  };

  const loadSettings = async () => {
    const saved = await chrome.storage.local.get(DEFAULTS);
    saved.types = { ...DEFAULTS.types, ...saved.types };
    return saved;
  };

  return { DEFAULTS, extOf, categoryOfName, categoryOfUrl, hostOf, isTrusted, sameSite, fileKey, loadSettings };
})();
