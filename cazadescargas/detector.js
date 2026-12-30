// Busca en la página todo lo que parezca un botón o enlace de descarga.
const Detector = (() => {
  const CLICKABLE = 'a[href], button, [role="button"], [role="menuitem"], input[type="button"], input[type="submit"], summary, [onclick]';
  const ICONS = 'svg, i, img, use, [class*="icon" i], [class*="material-symbols"], [class*="download" i], [class*="descarg" i]';

  // ---------- Palabras ----------
  const plain = (text) =>
    (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  const WORD = /(^|[^a-z])(descarg(a|ar|as|ue|alo|ala|alos|alas|ate)|downloads?|bajar|baixar|telecharger|herunterladen|scarica(re)?)(?![a-z])/;
  // "12.500 descargas" es un contador, no un botón.
  const COUNTER = /\d[\d.,]*\s*(k|m|mil|millones)?\s*\+?\s*(descargas|downloads)|(descargas|downloads)\s*:?\s*\d/;
  // Nunca se pulsa solo un botón que además compre, borre o suscriba.
  const DANGER = /(^|[^a-z])(compra|comprar|pagar|pago|suscrib|suscrip|contratar|eliminar|borrar|buy|purchase|pay|subscribe|checkout|upgrade|delete|remove)/;
  const APP = /(^|[^a-z])(app|aplicacion|google play|app store)(?![a-z])/;

  // "Cómo descargar..." es un artículo que habla de descargar.
  const ARTICLE = /^(como|how to|que es|what is)\s/;

  const wordMatch = (text, max) => {
    const value = plain(text);
    return value.length > 0 && value.length <= max && WORD.test(value) && !COUNTER.test(value) && !ARTICLE.test(value);
  };

  // ---------- Nombre interno del icono ----------
  const NAME = /download|descarg|save[-_]alt|(arrow[-_]down[-_](to[-_](line|bracket|tray)|tray))|((tray|box|cloud|file)[-_]arrow[-_]down)/i;
  const NAME_NOT = /downloaded|(no|not|un)[-_]?download|downloads?[-_]?(count|page|section|wrapper|container|list|area|number)|download(able|ing)/i;
  const nameMatch = (value) =>
    String(value || '').split(/\s+/).some((token) => NAME.test(token) && !NAME_NOT.test(token));

  // ---------- Forma del icono ----------
  // Se comparan los trazos con dibujos conocidos: flecha abajo con bandeja.
  // Los de subir archivo están para descartar el icono contrario.
  const SHAPES = {
    download: [
      ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10L12 15L17 10', 'M12 15V3'],
      ['M12 3v12', 'M7 11l5 5l5-5', 'M4 20h16'],
      ['M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z'],
      ['M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z'],
      ['M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3'],
    ],
    other: [
      ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8L12 3L7 8', 'M12 3V15'],
      ['M12 16V4', 'M7 9l5-5l5 5', 'M4 20h16'],
      ['M5 10h4v6h6v-6h4l-7-7-7 7zM5 18v2h14v-2H5z'],
      ['M12 5v14', 'M19 12l-7 7l-7-7'],
      ['M22 12h-6l-2 3h-4l-2-3H2', 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'],
      ['M3 3h18v18H3z', 'M3 14h5l2 3h4l2-3h5'],
      ['M6 9l6 6l6-6'],
    ],
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const POINTS = 90;
  const MAX_DISTANCE = 0.062;

  const normalise = (points) => {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const width = maxX - minX;
    const height = maxY - minY;
    if (!(width > 0) || !(height > 0)) return null;
    const ratio = width / height;
    if (ratio < 0.55 || ratio > 1.8) return null;
    return points.map(([x, y]) => [(x - minX) / width, (y - minY) / height]);
  };

  const samplePoints = (shapes, project) => {
    const lengths = shapes.map((shape) => {
      try {
        return shape.getTotalLength();
      } catch {
        return 0;
      }
    });
    const total = lengths.reduce((sum, length) => sum + length, 0);
    if (!total) return null;
    const points = [];
    shapes.forEach((shape, index) => {
      if (!lengths[index]) return;
      const count = Math.max(2, Math.round((POINTS * lengths[index]) / total));
      for (let i = 0; i < count; i += 1) {
        const point = shape.getPointAtLength((lengths[index] * i) / (count - 1));
        points.push(project(shape, point));
      }
    });
    return points.length > 10 ? normalise(points) : null;
  };

  let templates = null;
  const getTemplates = () => {
    templates ||= Object.fromEntries(
      Object.entries(SHAPES).map(([kind, icons]) => [
        kind,
        icons
          .map((paths) =>
            samplePoints(
              paths.map((d) => {
                const path = document.createElementNS(SVG_NS, 'path');
                path.setAttribute('d', d);
                return path;
              }),
              (_, point) => [point.x, point.y],
            ),
          )
          .filter(Boolean),
      ]),
    );
    return templates;
  };

  const oneWay = (from, to) => {
    let sum = 0;
    for (const [x, y] of from) {
      let best = Infinity;
      for (const [u, v] of to) {
        const distance = (x - u) ** 2 + (y - v) ** 2;
        if (distance < best) best = distance;
      }
      sum += Math.sqrt(best);
    }
    return sum / from.length;
  };
  const distance = (a, b) => Math.max(oneWay(a, b), oneWay(b, a));

  const shapeCache = new WeakMap();
  const shapeMatch = (svg) => {
    const drawing = svg.innerHTML;
    const cached = shapeCache.get(svg);
    if (cached?.drawing === drawing) return cached.result;
    let result = false;
    const shapes = [...svg.querySelectorAll('path, line, polyline, polygon, rect')].filter((shape) => {
      if (shape.closest('defs, clipPath, mask, symbol')) return false;
      const style = getComputedStyle(shape);
      return style.fill !== 'none' || style.stroke !== 'none';
    });
    if (shapes.length > 0 && shapes.length <= 8 && drawing.length < 4000) {
      const points = samplePoints(shapes, (shape, point) => {
        const matrix = shape.getCTM();
        const projected = matrix ? point.matrixTransform(matrix) : point;
        return [projected.x, projected.y];
      });
      if (points) {
        const nearest = (kind) => Math.min(...getTemplates()[kind].map((template) => distance(points, template)));
        const score = nearest('download');
        result = score < MAX_DISTANCE && score < nearest('other');
      }
    }
    shapeCache.set(svg, { drawing, result });
    return result;
  };

  // ---------- Recorrido de la página ----------
  const roots = () => {
    const found = [document];
    for (let i = 0; i < found.length; i += 1) {
      for (const element of found[i].querySelectorAll('*')) {
        if (element.shadowRoot) found.push(element.shadowRoot);
      }
    }
    return found;
  };

  const visible = (element) => {
    const box = element.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) return false;
    return element.checkVisibility({ visibilityProperty: true });
  };

  const AD_HOST = /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com|taboola\.com|outbrain\.com)$/;
  const STORE_HOST = /(^|\.)(play\.google\.com|apps\.apple\.com|apps\.microsoft\.com|itunes\.apple\.com)$/;
  const isAd = (element, href) =>
    Boolean(element.closest('ins.adsbygoogle, [id^="google_ads"], [data-ad-slot], [data-ad-client]')) ||
    (href && AD_HOST.test(CD.hostOf(href)));

  // Algunas webs ponen el clic en un <div> cualquiera: se reconoce por el cursor de mano.
  const pointerAncestor = (element) => {
    let current = element.closest('svg') || element;
    for (let i = 0; i < 4 && current && current !== document.body; i += 1) {
      const parent = current.parentElement;
      if (getComputedStyle(current).cursor === 'pointer' && (!parent || getComputedStyle(parent).cursor !== 'pointer')) {
        return current instanceof HTMLElement ? current : parent;
      }
      current = parent;
    }
    return null;
  };

  const attributes = (element) =>
    ['aria-label', 'title', 'data-tooltip', 'data-original-title', 'data-title', 'data-tip', 'alt']
      .map((name) => element.getAttribute(name))
      .filter(Boolean);

  const iconMatch = (element) => {
    for (const icon of element.querySelectorAll(ICONS)) {
      const names = [
        icon.getAttribute('class'),
        icon.getAttribute('data-icon'),
        icon.getAttribute('data-testid'),
        icon.getAttribute('href') || icon.getAttribute('xlink:href'),
        icon.localName === 'img' ? (icon.getAttribute('src') || '').split('?')[0].split('/').pop().slice(0, 80) : '',
      ];
      if (names.some(nameMatch)) return true;
      if (attributes(icon).some((value) => wordMatch(value, 60))) return true;
    }
    return false;
  };

  const linkOf = (element) => {
    if (element.localName !== 'a' || !element.href) return null;
    const raw = element.getAttribute('href').trim();
    if (raw === '' || raw.startsWith('#')) return null;
    return /^https?:$/.test(element.protocol) ? element.href : null;
  };

  // Sin ninguna señal de descarga, un .xml o .json suele ser un feed o datos de la web.
  const WEAK = /\.(xml|json|txt|vtt|srt|ttf|otf|woff2)$/i;
  const externalApp = (element) =>
    element.localName === 'a' && element.hasAttribute('href') && !/^(https?|blob|data|javascript):$/.test(element.protocol);

  const inspect = (element) => {
    const href = linkOf(element);
    if (href && STORE_HOST.test(new URL(href).hostname)) return null;
    if (!visible(element) || isAd(element, href)) return null;

    const text = element.localName === 'input' ? element.value : element.innerText;
    const extra = attributes(element);
    const category = href ? CD.categoryOfUrl(href) : null;

    let signal = null;
    if (element.hasAttribute('download')) signal = 'enlace';
    else if (wordMatch(text, 45) || extra.some((value) => wordMatch(value, 80))) signal = 'palabra';
    else if (
      [element.getAttribute('class'), element.id, element.dataset.testid, element.dataset.action].some(nameMatch) ||
      iconMatch(element)
    ) signal = 'icono';
    else if ([...element.querySelectorAll('svg')].some((svg) => visible(svg) && shapeMatch(svg))) signal = 'icono';

    if (!signal && (!category || WEAK.test(new URL(href).pathname))) return null;

    const everything = plain([text, ...extra].join(' '));
    const form = element.closest('form');
    const unfilledForm = Boolean(
      form && element.localName !== 'a' &&
        [...form.querySelectorAll('input, textarea')].some(
          (field) => !/^(hidden|submit|button|checkbox|radio|image|reset)$/.test(field.type) && visible(field),
        ),
    );

    return {
      element,
      href,
      category,
      signal: signal || 'archivo',
      label: labelFor(element, text, extra, href),
      // Una galería con miniaturas enlazadas no debe vaciarse sola: esas imágenes esperan tu clic.
      safeForAuto:
        !DANGER.test(everything) && !APP.test(everything) && !unfilledForm && !externalApp(element) &&
        !element.disabled && element.getAttribute('aria-disabled') !== 'true' &&
        (Boolean(signal) || (category && category !== 'image')),
    };
  };

  const labelFor = (element, text, extra, href) => {
    const own = [text, ...extra].map((value) => (value || '').replace(/\s+/g, ' ').trim()).find(Boolean);
    const file = href ? decodeSafe(new URL(href).pathname.split('/').pop()) : '';
    const generic = !own || wordMatch(own, 20);
    if (generic && file && CD.categoryOfName(file)) return file.slice(0, 90);
    if (generic) {
      const near = nearbyTitle(element);
      if (near) return near.slice(0, 90);
    }
    return (own || file || 'Descarga').slice(0, 90);
  };

  const nearbyTitle = (element) => {
    let current = element.parentElement;
    for (let i = 0; i < 4 && current && current !== document.body; i += 1) {
      const title = current.querySelector('h1, h2, h3, h4, h5, figcaption, [class*="title" i]');
      if (title && !element.contains(title) && title.textContent.trim()) return title.textContent.replace(/\s+/g, ' ').trim();
      current = current.parentElement;
    }
    return '';
  };

  const decodeSafe = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };

  const scan = () => {
    const candidates = new Set();
    for (const root of roots()) {
      for (const element of root.querySelectorAll(CLICKABLE)) {
        candidates.add(element.localName === 'a' ? element : element.closest('a[href]') || element);
      }
      for (const icon of root.querySelectorAll(ICONS)) {
        if (icon.closest(CLICKABLE)) continue;
        const holder = pointerAncestor(icon);
        if (holder) candidates.add(holder);
      }
    }
    const found = [...candidates].map(inspect).filter(Boolean);
    // Si una tarjeta entera es pulsable y dentro está el botón, vale el botón.
    return found.filter((item) => !found.some((other) => other !== item && item.element.contains(other.element)));
  };

  // ---------- La opción que escribe el usuario ----------
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasTokens = (text, tokens) => {
    const value = plain(text);
    return tokens.every((token) => new RegExp(`(^|[^a-z0-9])${escapeRegex(token)}`).test(value));
  };
  const alternatives = (query) =>
    plain(query).split(',').map((part) => part.trim().split(' ').filter(Boolean)).filter((tokens) => tokens.length);

  const hostHasWord = (href, query) => {
    const host = CD.hostOf(href);
    return alternatives(query).some((tokens) => tokens.length === 1 && hasTokens(host, tokens));
  };

  const CHOICES = `${CLICKABLE}, option, label, input[type="radio"], [role="option"], [role="tab"], [role="radio"]`;

  // "MEGA | 1,2 GB | Descargar": el nombre está en la fila, no en el enlace.
  const rowText = (element) => {
    let text = '';
    let current = element.parentElement;
    for (let i = 0; i < 3 && current && current !== document.body; i += 1) {
      if (current.querySelectorAll(CLICKABLE).length > 1) break;
      const value = current.innerText || '';
      if (value.length > 160) break;
      text = value;
      current = current.parentElement;
    }
    return text;
  };

  const scoreOption = (element, tokens) => {
    const shown = element.localName === 'option' ? element.closest('select') : element;
    if (!shown || !visible(shown) || element.disabled || element.getAttribute('aria-disabled') === 'true') return 0;
    const href = linkOf(element);
    if (isAd(element, href) || externalApp(element)) return 0;

    const text = (element.localName === 'option' ? element.textContent : element.localName === 'input' ? element.value : element.innerText) || '';
    const names = [
      ...attributes(element),
      ...[...element.querySelectorAll('img, svg, i')].flatMap((icon) => [
        ...attributes(icon),
        icon.getAttribute('class'),
        icon.localName === 'img' ? (icon.getAttribute('src') || '').split('?')[0].split('/').pop() : '',
      ]),
    ].filter(Boolean);
    if (DANGER.test(plain([text, ...names].join(' '))) || APP.test(plain(text))) return 0;

    const signal = inspect(element) ? 2 : 0;
    const length = plain(text).length;
    const share = tokens.join(' ').length / Math.max(1, length);
    const outside = href && CD.hostOf(href) !== CD.hostOf(location.href);
    let score = 0;
    if (outside && tokens.length === 1 && hasTokens(CD.hostOf(href), tokens)) score = 6;
    // "Mega Man X (PS1)" contiene la palabra, pero no es una opción de descarga.
    if (length <= 90 && hasTokens(text, tokens) && (signal || share >= 0.3)) score = Math.max(score, length <= 40 ? 5 : 3);
    if (names.some((name) => hasTokens(name, tokens))) score = Math.max(score, 4);
    if (!score && (signal || outside) && hasTokens(rowText(element), tokens)) score = 3 + (signal ? 0 : 2);
    if (!score) return 0;
    if (element.closest('nav, header, footer, [role="navigation"]')) score -= 3;
    return score + signal;
  };

  const findOption = (query) => {
    const elements = new Set();
    for (const root of roots()) {
      for (const element of root.querySelectorAll(CHOICES)) elements.add(element);
      for (const element of root.querySelectorAll('li, div, span, td')) {
        if (element.childElementCount > 2 || element.closest(CHOICES)) continue;
        const text = element.textContent;
        if (text.length > 60 || !alternatives(query).some((tokens) => hasTokens(text, tokens))) continue;
        const holder = pointerAncestor(element);
        if (holder) elements.add(holder);
      }
    }
    for (const tokens of alternatives(query)) {
      let winner = null;
      let top = 4;
      for (const element of elements) {
        const score = scoreOption(element, tokens);
        if (score > top) {
          winner = element;
          top = score;
        }
      }
      if (winner) {
        const href = linkOf(winner);
        const label = (winner.innerText || winner.textContent || winner.value || '').replace(/\s+/g, ' ').trim();
        return {
          element: winner,
          href,
          category: href ? CD.categoryOfUrl(href) : null,
          label: (label || tokens.join(' ')).slice(0, 60),
          key: href ? CD.fileKey(href) : `${location.href}|${label}`,
        };
      }
    }
    return null;
  };

  return { scan, findOption, hostHasWord };
})();
