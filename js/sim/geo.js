// Flat-earth helpers. Positions are in nautical miles on a local grid:
// x grows east, y grows north. Headings are degrees true, 0..360.

export const norm360 = (d) => ((d % 360) + 360) % 360;

// Signed shortest turn from a to b, -180..180 (positive = turn right).
export const angleDiff = (a, b) => {
  const d = norm360(b - a);
  return d > 180 ? d - 360 : d;
};

export const bearing = (from, to) =>
  norm360((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI);

export const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export const move = (p, hdg, nm) => {
  const r = (hdg * Math.PI) / 180;
  return { x: p.x + Math.sin(r) * nm, y: p.y + Math.cos(r) * nm };
};

// Cross-track distance of p from the line a->b (positive = right of track).
export const crossTrack = (a, b, p) => {
  const crs = (bearing(a, b) * Math.PI) / 180;
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  // Unit vector of course is (sin, cos); right-normal is (cos, -sin).
  return dx * Math.cos(crs) - dy * Math.sin(crs);
};

// Distance travelled along a->b by the projection of p.
export const alongTrack = (a, b, p) => {
  const crs = (bearing(a, b) * Math.PI) / 180;
  return (p.x - a.x) * Math.sin(crs) + (p.y - a.y) * Math.cos(crs);
};

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Move value toward target at a max rate per second.
export const approach = (v, target, ratePerSec, dt) => {
  const step = ratePerSec * dt;
  if (Math.abs(target - v) <= step) return target;
  return v + Math.sign(target - v) * step;
};

// True airspeed from indicated airspeed, rule of thumb: +2% per 1000 ft.
export const tasFromIas = (ias, altFt) => ias * (1 + 0.02 * (altFt / 1000));
