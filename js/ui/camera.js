// The pilot's eye. The cockpit is one rig of flat planes in CSS 3D:
//
//   ceiling (overhead)  hinged at the top of the windshield, tilted toward you
//   windshield          upright, the outside view behind its frame
//   dash                upright: glareshield with the MCP, then the displays
//   console             hinged at the bottom of the dash, tilted toward you
//
// A view turns the whole rig about one hinge so that its part faces you
// flat, then scales and centres it. The other parts stay in place around it,
// at their angles, so you always see where you are. Controls stay clickable:
// browsers hit-test 3D-transformed elements.

const TILT = { ceiling: 72, console: 56 }; // degrees from upright

export function createCamera({ scene, rig, ceiling, windshield, dash, consoleEl }) {
  ceiling.style.transform = `rotateX(${-TILT.ceiling}deg)`;
  consoleEl.style.transform = `rotateX(${TILT.console}deg)`;
  let view = 'main';

  // Position of el in rig coordinates (layout, before any transform).
  const rel = (el) => {
    let x = 0; let y = 0; let e = el;
    while (e && e !== rig) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  };

  function shot(v) {
    if (v === 'overhead') {
      const box = rel(ceiling.querySelector('.oh') ?? ceiling);
      return { a: TILT.ceiling, hinge: ceiling.offsetTop + ceiling.offsetHeight, box, pad: 0.9 };
    }
    if (v === 'pedestal') {
      const box = rel(consoleEl.querySelector('.lower') ?? consoleEl);
      return { a: -TILT.console, hinge: consoleEl.offsetTop, box, pad: 0.9 };
    }
    // forward: most of the windshield and the whole dash
    const d = rel(dash.querySelector('.deck') ?? dash);
    const top = windshield.offsetTop - 30;
    const bottom = d.y + d.h + 60;
    return { a: 0, hinge: 0, box: { x: d.x - 120, y: top, w: d.w + 240, h: bottom - top }, pad: 1 };
  }

  function apply() {
    const W = scene.clientWidth;
    const H = scene.clientHeight;
    if (!W || !H) return;
    const { a, hinge, box, pad } = shot(view);
    const k = Math.max(0.25, Math.min(1.4, Math.min(W / box.w, H / box.h) * pad));
    const tx = W / 2 - k * (box.x + box.w / 2);
    const ty = H / 2 - k * (box.y + box.h / 2);
    rig.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${k.toFixed(4)}) translateY(${hinge}px) rotateX(${a}deg) translateY(${-hinge}px)`;
    rig.dataset.view = view;
  }

  // The scene fills the window below the top bar, less a docked drill panel.
  function size() {
    const side = document.getElementById('side');
    const docked = side && getComputedStyle(side).position === 'fixed' ? side.offsetHeight : 0;
    const top = scene.getBoundingClientRect().top + window.scrollY;
    scene.style.height = `${Math.max(320, window.innerHeight - top - docked - 10)}px`;
    apply();
  }
  const ro = new ResizeObserver(size);
  ro.observe(scene);
  const side = document.getElementById('side');
  if (side) ro.observe(side);
  window.addEventListener('resize', size);
  setTimeout(size, 50);
  size();

  return {
    get view() { return view; },
    look(v) { view = v; apply(); },
    refresh: size,
  };
}

// Which view shows this element.
export function viewOf(el) {
  if (!el) return null;
  if (el.closest('#view-overhead')) return 'overhead';
  if (el.closest('#view-pedestal')) return 'pedestal';
  return 'main';
}
