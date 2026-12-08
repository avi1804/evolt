// Adapted from React Bits GlassSurface. Only the DOM mirror is needed for the dock.
/* global CSSImportRule, document, CSSStyleSheet, MutationObserver, window, Image, MessageChannel,
          getComputedStyle, Animation, KeyframeEffect, requestAnimationFrame, IntersectionObserver, cancelAnimationFrame */
const SKIPPED = new Set([
  'INPUT', 'TEXTAREA', 'SELECT', 'IFRAME',
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TITLE',
  'BASE',
  'HEAD',
  'NOSCRIPT',
  'TEMPLATE',
  'AUDIO',
  'OBJECT',
  'EMBED'
]);

const INHERITED = [
  'color',
  'color-scheme',
  'direction',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-feature-settings',
  'font-variation-settings',
  'letter-spacing',
  'line-height',
  'text-align',
  'text-indent',
  'text-rendering',
  'text-shadow',
  'text-transform',
  'white-space',
  'word-break',
  'word-spacing',
  'writing-mode',
  '-webkit-font-smoothing',
  '-webkit-text-fill-color'
];

const PINNED = {
  position: 'absolute',
  left: '0',
  top: '0',
  right: 'auto',
  bottom: 'auto',
  margin: '0',
  'box-sizing': 'border-box',
  'min-width': '0',
  'min-height': '0',
  'max-width': 'none',
  'max-height': 'none',
  translate: 'none',
  rotate: 'none',
  scale: 'none',
  'transform-origin': '0 0'
};

const STAGE =
  'position:absolute;inset:0;overflow:hidden;contain:strict;visibility:visible;pointer-events:none;user-select:none;-webkit-user-select:none;cursor:default';

const SHELL = '*,*::before,*::after{view-transition-name:none!important}[data-glass-shell]{display:contents!important}';

const MIRROR_LIMIT = 40000;

const pageStyles = {
  sheet: null,
  base: null,
  links: [],
  signature: '',
  checked: 0,
  watcher: null,
  users: 0,
  nodes: 0
};

const ruleText = rule => {
  if (typeof CSSImportRule === 'undefined' || !(rule instanceof CSSImportRule)) return rule.cssText;
  try {
    let css = '';
    for (const inner of rule.styleSheet.cssRules) css += ruleText(inner);
    if (rule.layerName != null) css = `@layer ${rule.layerName}{${css}}`;
    if (rule.supportsText) css = `@supports ${rule.supportsText}{${css}}`;
    const media = rule.media?.mediaText;
    return media && media !== 'all' ? `@media ${media}{${css}}` : css;
  } catch {
    return '';
  }
};

const readPageStyles = now => {
  if (pageStyles.signature && now - pageStyles.checked < 400) return;
  pageStyles.checked = now;
  const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
  let signature = '';
  for (const sheet of sheets) {
    let count = -1;
    try {
      count = sheet.cssRules.length;
    } catch {
      count = -1;
    }
    const text = sheet.ownerNode?.firstChild;
    signature += `${sheet.href || ''}:${count}:${text?.length ?? 0}:${sheet.disabled ? 0 : 1}:${sheet.media?.mediaText}|`;
  }
  if (signature === pageStyles.signature) return;
  pageStyles.signature = signature;
  let css = '';
  const links = [];
  for (const sheet of sheets) {
    if (sheet.disabled) continue;
    let rules = null;
    try {
      rules = sheet.cssRules;
    } catch {
      if (sheet.href) links.push(sheet.href);
      continue;
    }
    let block = '';
    for (const rule of rules) block += ruleText(rule);
    const media = sheet.media?.mediaText;
    css += media && media !== 'all' ? `@media ${media}{${block}}` : block;
  }
  pageStyles.links = links;
  try {
    pageStyles.sheet?.replaceSync(css);
  } catch {
    pageStyles.sheet?.replaceSync('');
  }
};

const joinPageStyles = () => {
  const sheet = pageStyles.sheet || new CSSStyleSheet();
  const base = pageStyles.base || new CSSStyleSheet();
  if (!pageStyles.base) base.replaceSync(SHELL);
  pageStyles.sheet = sheet;
  pageStyles.base = base;
  if (!pageStyles.users++) {
    const watcher = new MutationObserver(() => {
      pageStyles.signature = '';
    });
    watcher.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
    pageStyles.watcher = watcher;
  }
  return [sheet, base];
};

const leavePageStyles = () => {
  if (--pageStyles.users) return;
  pageStyles.watcher?.disconnect();
  pageStyles.watcher = null;
  pageStyles.signature = '';
  pageStyles.sheet?.replaceSync('');
};

const isOpaque = color => {
  if (!color || color === 'transparent') return false;
  const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (slash) return parseFloat(slash[1]) / (slash[2] ? 100 : 1) > 0.9;
  const parts = color.match(/^rgba?\(([^)]+)\)$/)?.[1].split(',');
  return !parts || parts.length < 4 || parseFloat(parts[3]) > 0.9;
};

const boxLine = (from, to, start, stride, count, lead, size) => {
  let sum = 0;
  for (let k = Math.max(0, -lead); k < Math.min(count, size - lead); k++) sum += from[start + k * stride];
  for (let i = 0; i < count; i++) {
    to[start + i * stride] = sum / size;
    const out = i - lead;
    const into = out + size;
    if (out >= 0 && out < count) sum -= from[start + out * stride];
    if (into >= 0 && into < count) sum += from[start + into * stride];
  }
};

const calmField = (w, h, ratio, calm) => {
  const sigma = calm.blur * ratio;
  const size = Math.floor((sigma * 3 * Math.sqrt(2 * Math.PI)) / 4 + 0.5);
  const pad = sigma < 2 ? Math.ceil(sigma * 3) + 1 : Math.ceil(size * 1.5) + 2;
  const gw = w + pad * 2;
  const gh = h + pad * 2;
  const halfW = Math.max(0, w / ratio / 2 - calm.inset);
  const halfH = Math.max(0, h / ratio / 2 - calm.inset);
  const rx = Math.max(0, Math.min(calm.radius, halfW));
  const ry = Math.max(0, Math.min(calm.radius, halfH));
  const field = new Float32Array(gw * gh);
  const spare = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    const y = Math.abs((j - pad + 0.5 - h / 2) / ratio);
    for (let i = 0; i < gw; i++) {
      const x = Math.abs((i - pad + 0.5 - w / 2) / ratio);
      const px = x - (halfW - rx);
      const py = y - (halfH - ry);
      const away =
        px > 0 && py > 0 && rx > 0 && ry > 0
          ? (Math.hypot(px / rx, py / ry) - 1) * Math.min(rx, ry)
          : Math.max(x - halfW, y - halfH);
      field[j * gw + i] = Math.min(1, Math.max(0, 0.5 - away * ratio));
    }
  }
  const sweep = (lead, span) => {
    for (let j = 0; j < gh; j++) boxLine(field, spare, j * gw, 1, gw, lead, span);
    for (let i = 0; i < gw; i++) boxLine(spare, field, i, gw, gh, lead, span);
  };
  if (sigma >= 2 && size % 2) {
    for (let pass = 0; pass < 3; pass++) sweep((size - 1) / 2, size);
  } else if (sigma >= 2) {
    sweep(size / 2, size);
    sweep(size / 2 - 1, size);
    sweep(size / 2, size + 1);
  } else if (sigma > 0.05) {
    const reach = Math.ceil(sigma * 3);
    const weights = [];
    let total = 0;
    for (let k = -reach; k <= reach; k++) {
      weights.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
      total += weights[k + reach];
    }
    const smooth = (from, to, dx, dy) => {
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          let sum = 0;
          for (let k = -reach; k <= reach; k++) {
            const x = i + k * dx;
            const y = j + k * dy;
            if (x >= 0 && y >= 0 && x < gw && y < gh) sum += from[y * gw + x] * weights[k + reach];
          }
          to[j * gw + i] = sum / total;
        }
      }
    };
    smooth(field, spare, 1, 0);
    smooth(spare, field, 0, 1);
  }
  return (i, j) => field[(j + pad) * gw + i + pad];
};

const innerOffset = (child, parent) => {
  if (child.offsetParent === parent && parent === document.body) {
    const rect = parent.getBoundingClientRect();
    return [child.offsetLeft - rect.left - window.scrollX, child.offsetTop - rect.top - window.scrollY];
  }
  if (child.offsetParent === parent) return [child.offsetLeft + parent.clientLeft, child.offsetTop + parent.clientTop];
  if (child.offsetParent && child.offsetParent === parent.offsetParent) {
    return [child.offsetLeft - parent.offsetLeft, child.offsetTop - parent.offsetTop];
  }
  return null;
};

const foldAxis = (at, size) => {
  let spot = at % (size * 2);
  if (spot < 0) spot += size * 2;
  if (spot > size) spot = size * 2 - spot;
  return Math.min(size - 0.75, Math.max(0.75, spot));
};

const lensMap = (url, width, height, calm, reach, xChannel, yChannel) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const density = window.devicePixelRatio || 1;
        const ratio = Math.min(2, density, Math.sqrt(400000 / (width * height)));
        const w = Math.max(2, Math.round(width * ratio));
        const h = Math.max(2, Math.round(height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, w, h);
        const pixels = context.getImageData(0, 0, w, h);
        const data = pixels.data;
        const still = calm ? calmField(w, h, w / width, calm) : null;
        const span = reach || 1;
        for (let j = 0; j < h; j++) {
          const y = ((j + 0.5) / h) * height;
          for (let i = 0; i < w; i++) {
            const x = ((i + 0.5) / w) * width;
            const at = (j * w + i) * 4;
            let cx = data[at + xChannel];
            let cy = data[at + yChannel];
            if (still) {
              const hold = calm.strength * still(i, j);
              cx = cx * (1 - hold) + calm.level * 255 * hold;
              cy = cy * (1 - hold) + calm.level * 255 * hold;
            }
            const dx = foldAxis(x + span * (cx / 255 - 0.5), width) - x;
            const dy = foldAxis(y + span * (cy / 255 - 0.5), height) - y;
            data[at] = Math.round(255 * Math.min(1, Math.max(0, dx / span + 0.5)));
            data[at + 1] = Math.round(255 * Math.min(1, Math.max(0, dy / span + 0.5)));
            data[at + 2] = 128;
            data[at + 3] = 255;
          }
        }
        context.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = reject;
    image.src = url;
  });

const softKernel = sigma => {
  const reach = sigma > 0.9 ? 2 : 1;
  const cells = [];
  let total = 0;
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const weight = Math.exp(-(i * i + j * j) / (2 * sigma * sigma));
      cells.push(weight);
      total += weight;
    }
  }
  return { order: reach * 2 + 1, matrix: cells.map(value => (value / total).toFixed(5)).join(' ') };
};

const createMirror = (glass, host, pick, fail) => {
  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  const stage = document.createElement('div');
  const channel = new MessageChannel();
  let source = null;
  let pairs = new WeakMap();
  let twins = new WeakMap();
  let extras = new Map();
  let media = [];
  let shells = [];
  let links = [];
  let copy = null;
  let frame = 0;
  let waiting = false;
  let alive = true;
  let visible = true;
  let stale = true;
  let placed = '';
  let linked = '';
  let nudge = [0, 0];
  let beat = 0;
  let tally = 0;
  let weight = 0;

  host.setAttribute('inert', '');
  stage.style.cssText = STAGE;
  shadow.replaceChildren(stage);
  shadow.adoptedStyleSheets = joinPageStyles();

  const pin = () => {
    if (!copy) return;
    for (const name in PINNED) copy.style.setProperty(name, PINNED[name], 'important');
    if (source === document.body) copy.style.setProperty('overflow', 'visible', 'important');
    placed = '';
  };

  const reflect = node => {
    if (node.nodeType === 3) {
      const text = document.createTextNode(node.data);
      pairs.set(node, text);
      return text;
    }
    if (node.nodeType !== 1 || SKIPPED.has(node.tagName) || node.hasAttribute('data-glass-lens')) return null;
    if (node === glass) {
      const blank = node.cloneNode(false);
      blank.style.setProperty('visibility', 'hidden', 'important');
      pairs.set(node, blank);
      return blank;
    }
    const tag = node.tagName;
    let twin = null;
    tally++;
    if (tag === 'VIDEO') {
      twin = document.createElement('canvas');
      for (const name of ['class', 'style', 'id']) {
        if (node.hasAttribute(name)) twin.setAttribute(name, node.getAttribute(name));
      }
    } else {
      twin = node.cloneNode(false);
      twin.removeAttribute('autofocus');
      if (tag === 'IFRAME') {
        twin.removeAttribute('src');
        twin.removeAttribute('srcdoc');
      }
    }
    pairs.set(node, twin);
    if (tag === 'VIDEO' || tag === 'CANVAS') media.push({ from: node, to: twin, stamp: -1 });
    if (tag === 'VIDEO' || tag === 'CANVAS' || tag === 'IFRAME') return twin;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const part = reflect(child);
      if (part) twin.appendChild(part);
    }
    if (tag === 'SELECT') twin.value = node.value;
    return twin;
  };

  const inherit = () => {
    const base = getComputedStyle(document.documentElement);
    for (const name of INHERITED) stage.style.setProperty(name, base.getPropertyValue(name));
    const canvas = [base.backgroundColor, getComputedStyle(document.body).backgroundColor].find(isOpaque);
    stage.style.backgroundColor = source === document.body && canvas ? canvas : 'transparent';
  };

  const build = () => {
    stale = false;
    pairs = new WeakMap();
    twins = new WeakMap();
    for (const twin of extras.values()) twin.cancel();
    extras = new Map();
    media = [];
    shells = [];
    tally = 0;
    copy = reflect(source);
    pageStyles.nodes += tally - weight;
    weight = tally;
    if (pageStyles.nodes > MIRROR_LIMIT) {
      copy = null;
      fail();
    }
    if (!copy) return;
    let top = copy;
    for (let node = source.parentElement; node; node = node.parentElement) {
      const shell = node.cloneNode(false);
      shell.setAttribute('data-glass-shell', '');
      shell.appendChild(top);
      shells.push([node, shell]);
      top = shell;
    }
    inherit();
    pin();
    copy.style.setProperty('width', `${source.offsetWidth}px`, 'important');
    copy.style.setProperty('height', `${source.offsetHeight}px`, 'important');
    stage.replaceChildren(top);
    nudge = [0, 0];
    for (const child of source.children) {
      const twin = pairs.get(child);
      if (child === glass || twin?.nodeType !== 1 || !child.offsetParent) continue;
      const flow = getComputedStyle(child).position;
      if (flow !== 'static' && flow !== 'relative') continue;
      const theirs = innerOffset(child, source);
      const mine = innerOffset(twin, copy);
      if (theirs && mine) nudge = [theirs[0] - mine[0], theirs[1] - mine[1]];
      break;
    }
    for (const node of source.querySelectorAll('*')) {
      if (!node.scrollTop && !node.scrollLeft) continue;
      const twin = pairs.get(node);
      if (twin?.nodeType !== 1) continue;
      twin.scrollTop = node.scrollTop;
      twin.scrollLeft = node.scrollLeft;
    }
    placed = '';
    beat = 0;
  };

  const place = () => {
    if (!copy || !source) return null;
    const box = glass.getBoundingClientRect();
    const rect = source.getBoundingClientRect();
    const width = source.offsetWidth;
    const height = source.offsetHeight;
    if (!box.width || !box.height || !width || !height) return null;
    const key = `${box.left}|${box.top}|${box.width}|${box.height}|${rect.left}|${rect.top}|${rect.width}|${rect.height}|${width}|${height}`;
    if (key === placed) return box;
    placed = key;
    const ratio = window.devicePixelRatio || 1;
    const gx = box.width / (glass.offsetWidth || box.width);
    const gy = box.height / (glass.offsetHeight || box.height);
    const kx = rect.width / width / gx;
    const ky = rect.height / height / gy;
    const x = Math.round(((rect.left - box.left) / gx + nudge[0] * kx) * ratio) / ratio;
    const y = Math.round(((rect.top - box.top) / gy + nudge[1] * ky) * ratio) / ratio;
    copy.style.setProperty('width', `${width}px`, 'important');
    copy.style.setProperty('height', `${height}px`, 'important');
    copy.style.setProperty('transform', `translate(${x}px, ${y}px) scale(${kx}, ${ky})`, 'important');
    return box;
  };

  const paint = box => {
    if (!media.length) return;
    media = media.filter(item => item.from.isConnected && item.to.isConnected);
    for (const item of media) {
      const { from, to } = item;
      const rect = from.getBoundingClientRect();
      if (rect.right < box.left || rect.left > box.right || rect.bottom < box.top || rect.top > box.bottom) continue;
      const video = from.tagName === 'VIDEO';
      if (video && from.readyState < 2) continue;
      const stamp = video ? from.currentTime : -1;
      if (video && stamp === item.stamp) continue;
      const width = video ? from.videoWidth : from.width;
      const height = video ? from.videoHeight : from.height;
      if (!width || !height) continue;
      const fit = Math.min(1, 1600 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * fit));
      const h = Math.max(1, Math.round(height * fit));
      if (to.width !== w || to.height !== h) {
        to.width = w;
        to.height = h;
      }
      const context = to.getContext('2d');
      if (!context) continue;
      item.stamp = stamp;
      try {
        context.clearRect(0, 0, w, h);
        context.drawImage(from, 0, 0, w, h);
      } catch {
        item.stamp = -1;
      }
    }
  };

  const follow = () => {
    if (typeof source.getAnimations !== 'function') return;
    const seen = new Set();
    for (const animation of source.getAnimations({ subtree: true })) {
      const effect = animation.effect;
      const target = effect?.target && effect.target !== glass ? pairs.get(effect.target) : null;
      if (!target || target.nodeType !== 1) continue;
      const pseudo = effect.pseudoElement || null;
      let twin = twins.get(animation);
      if (!twin || twin.effect?.target !== target) {
        const name = animation.animationName;
        const property = animation.transitionProperty;
        twin = null;
        if (name || property) {
          twin = target
            .getAnimations()
            .find(
              other =>
                (other.effect?.pseudoElement || null) === pseudo &&
                (name ? other.animationName === name : other.transitionProperty === property)
            );
        } else {
          try {
            const timing = { ...effect.getTiming(), pseudoElement: pseudo };
            twin = new Animation(new KeyframeEffect(target, effect.getKeyframes(), timing), animation.timeline);
            extras.set(animation, twin);
          } catch {
            twin = null;
          }
        }
        if (!twin) continue;
        twins.set(animation, twin);
      }
      seen.add(animation);
      try {
        if (twin.timeline !== animation.timeline) twin.timeline = animation.timeline;
        if (twin.playbackRate !== animation.playbackRate) twin.playbackRate = animation.playbackRate;
        if (animation.playState === 'paused' || animation.startTime === null) {
          if (twin.playState !== 'paused') twin.pause();
          twin.currentTime = animation.currentTime;
        } else if (twin.startTime !== animation.startTime) {
          twin.startTime = animation.startTime;
        }
      } catch {
        twins.delete(animation);
      }
    }
    for (const [animation, twin] of extras) {
      if (seen.has(animation)) continue;
      twin.cancel();
      extras.delete(animation);
    }
  };

  const relink = () => {
    const key = pageStyles.links.join('|');
    if (key === linked) return;
    linked = key;
    for (const link of links) link.remove();
    links = pageStyles.links.map(href => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      shadow.insertBefore(link, stage);
      return link;
    });
  };

  const record = records => {
    if (stale || !copy) return;
    for (const entry of records) {
      const target = entry.target;
      const twin = pairs.get(target);
      if (!twin) continue;
      if (entry.type === 'characterData') {
        twin.data = target.data;
        continue;
      }
      const tag = target.tagName;
      if (entry.type === 'attributes') {
        const name = entry.attributeName;
        if (name === 'autofocus' || (tag === 'IFRAME' && (name === 'src' || name === 'srcdoc'))) continue;
        if (tag === 'VIDEO' && name !== 'class' && name !== 'style' && name !== 'id') continue;
        const space = entry.attributeNamespace;
        const value = space ? target.getAttributeNS(space, name) : target.getAttribute(name);
        if (value === null && space) twin.removeAttributeNS(space, name);
        else if (value === null) twin.removeAttribute(name);
        else if (space) twin.setAttributeNS(space, name, value);
        else twin.setAttribute(name, value);
        if (target === glass) twin.style.setProperty('visibility', 'hidden', 'important');
        if (target === source) pin();
        continue;
      }
      if (target === glass || tag === 'CANVAS' || tag === 'VIDEO' || tag === 'IFRAME') continue;
      for (const node of entry.removedNodes) {
        const old = pairs.get(node);
        if (old && old.parentNode === twin) old.remove();
      }
      for (const node of entry.addedNodes) {
        if (node.parentNode !== target) continue;
        const old = pairs.get(node);
        if (old?.parentNode) old.remove();
        const part = reflect(node);
        if (!part) continue;
        let anchor = null;
        for (let next = node.nextSibling; next && !anchor; next = next.nextSibling) {
          const candidate = pairs.get(next);
          if (candidate && candidate.parentNode === twin) anchor = candidate;
        }
        twin.insertBefore(part, anchor);
      }
      pageStyles.signature = '';
      beat = 0;
    }
  };

  const reshell = records => {
    for (const entry of records) {
      const shell = shells.find(item => item[0] === entry.target)?.[1];
      const name = entry.attributeName;
      if (!shell || !name) continue;
      const value = entry.target.getAttribute(name);
      if (value === null) shell.removeAttribute(name);
      else shell.setAttribute(name, value);
    }
    inherit();
    placed = '';
  };

  const onScroll = event => {
    const twin = pairs.get(event.target);
    if (!twin || twin.nodeType !== 1) return;
    twin.scrollTop = event.target.scrollTop;
    twin.scrollLeft = event.target.scrollLeft;
  };

  const observer = new MutationObserver(record);
  const chain = new MutationObserver(reshell);

  const detach = () => {
    observer.disconnect();
    chain.disconnect();
    pageStyles.nodes -= weight;
    weight = 0;
    if (!source) return;
    source.removeEventListener('scroll', onScroll, true);
    source = null;
    copy = null;
  };

  const attach = node => {
    detach();
    source = node;
    stale = true;
    observer.observe(node, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      chain.observe(parent, { attributes: true });
    }
    node.addEventListener('scroll', onScroll, true);
  };

  function wake() {
    if (waiting || !alive || !visible || document.hidden) return;
    waiting = true;
    channel.port2.postMessage(0);
  }

  const tick = now => {
    frame = 0;
    waiting = false;
    if (!alive || !visible || document.hidden) return;
    wake();
    if (!source?.isConnected || beat % 30 === 0) {
      const next = pick();
      if (next && next !== source) attach(next);
    }
    if (!source?.isConnected) return;
    readPageStyles(now);
    relink();
    if (stale) build();
    const box = place();
    if (!box) return;
    paint(box);
    if (beat++ % 4 === 0) follow();
  };

  const onMove = () => {
    if (alive && visible && !stale) place();
    wake();
  };

  channel.port1.onmessage = () => {
    if (alive && !frame) frame = requestAnimationFrame(tick);
  };
  const sight = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting);
    wake();
  });
  sight.observe(glass);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);
  wake();

  return () => {
    alive = false;
    cancelAnimationFrame(frame);
    channel.port1.onmessage = null;
    channel.port1.close();
    channel.port2.close();
    detach();
    sight.disconnect();
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    for (const twin of extras.values()) twin.cancel();
    shadow.replaceChildren();
    shadow.adoptedStyleSheets = [];
    leavePageStyles();
  };
};

export { createMirror, lensMap, softKernel }
