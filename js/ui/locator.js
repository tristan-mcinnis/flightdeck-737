// A small map of the whole flight deck, seen from the captain's seat.
// It shows which part you are looking at and, in Learn mode, a dot where the
// next control is. Click a part to go there.

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

// Map regions: shape (in the 160 x 64 map) and the page element it stands for.
const REGIONS = [
  { id: 'aft', view: 'overhead', box: [52, 1, 56, 4], src: '.oh-aft', label: 'Aft overhead' },
  { id: 'fwd', view: 'overhead', poly: '34,7 126,7 116,19 44,19', box: [44, 7, 72, 12], src: '.oh-fwd', label: 'Forward overhead' },
  { id: 'mcp', view: 'main', box: [24, 22, 112, 5], src: '#mcp', label: 'Glareshield (MCP)' },
  { id: 'panel', view: 'main', box: [12, 28, 136, 13], src: '.displays', label: 'Main panel' },
  { id: 'cdu', view: 'pedestal', box: [62, 44, 16, 9], src: '#cdu', label: 'CDU' },
  { id: 'ped', view: 'pedestal', box: [62, 54, 36, 9], src: '#pedestal', label: 'Pedestal' },
];

export function buildLocator(root, { onPick }) {
  const s = el('svg', { viewBox: '0 0 160 64', class: 'locator', role: 'img', 'aria-label': 'Flight deck map' });
  const parts = {};
  for (const r of REGIONS) {
    const [x, y, w, hgt] = r.box;
    const shape = r.poly ? el('polygon', { points: r.poly }) : el('rect', { x, y, width: w, height: hgt, rx: 1.5 });
    shape.classList.add('rg');
    const t = el('title');
    t.textContent = r.label;
    shape.append(t);
    shape.addEventListener('click', () => onPick(r.view));
    s.append(shape);
    parts[r.id] = shape;
  }
  // screens on the main panel and the right CDU, for the look of it
  for (const x of [16, 40, 66, 96, 120]) s.append(el('rect', { x, y: 30, width: 20, height: 9, class: 'scr' }));
  s.append(el('rect', { x: 82, y: 44, width: 16, height: 9, rx: 1.5, class: 'rg dim' }));
  const dot = el('circle', { r: 3.2, class: 'dot', cx: -10, cy: -10 });
  s.append(dot);
  root.append(s);

  return function update({ view, target }) {
    for (const r of REGIONS) parts[r.id].classList.toggle('on', r.view === view);
    if (!target) { dot.style.display = 'none'; return; }
    const node = target === 'cdu' ? document.querySelector('#cdu') : document.querySelector(`[data-target="${CSS.escape(target)}"]`);
    const region = node && REGIONS.find((r) => node.closest(r.src));
    if (!region) { dot.style.display = 'none'; return; }
    const box = document.querySelector(region.src).getBoundingClientRect();
    const b = node.getBoundingClientRect();
    if (!box.width || !b.width) {
      // the control is in the other view: put the dot in the middle of its part
      const [x, y, w, hgt] = region.box;
      dot.setAttribute('cx', x + w / 2); dot.setAttribute('cy', y + hgt / 2);
    } else {
      const fx = (b.left + b.width / 2 - box.left) / box.width;
      const fy = (b.top + b.height / 2 - box.top) / box.height;
      const [x, y, w, hgt] = region.box;
      dot.setAttribute('cx', x + Math.max(0, Math.min(1, fx)) * w);
      dot.setAttribute('cy', y + Math.max(0, Math.min(1, fy)) * hgt);
    }
    dot.style.display = '';
  };
}
