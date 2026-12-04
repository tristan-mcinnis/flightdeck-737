// Fictional training airspace. All names are invented on purpose so nothing
// here can be mistaken for real charts. The "Q" ICAO prefix is not assigned
// to any country, which keeps the airport codes clear of real ones.
//
// Grid: nautical miles, x east, y north. QAAL sits at the origin.

import { move } from './geo.js';

const RWY_HALF_NM = 0.82; // 10 000 ft runway, half length in nm

function runway(center, hdg, extra = {}) {
  // Threshold is where you touch down, so it sits behind the centre on the
  // reciprocal of the landing heading.
  const thr = move(center, hdg + 180, RWY_HALF_NM);
  return { hdg, thr, lengthFt: 10000, ...extra };
}

const QAAL_POS = { x: 0, y: 0 };
const QBRK_POS = { x: 60, y: 160 };

export const AIRPORTS = {
  QAAL: {
    id: 'QAAL',
    name: 'ALDER INTL',
    pos: QAAL_POS,
    elev: 400,
    gates: ['A1', 'A2', 'B4', 'B7'],
    runways: {
      '34': runway(QAAL_POS, 340, { ils: { ident: 'IAAL', freq: '110.30', crs: 340 } }),
      '16': runway(QAAL_POS, 160, { ils: { ident: 'IALD', freq: '108.70', crs: 160 } }),
    },
    sids: {
      ALDR1: {
        runways: ['34'],
        legs: [
          { fix: 'KELPY', alt: { type: 'above', ft: 5000 } },
          { fix: 'TOFUS', alt: { type: 'above', ft: 11000 }, spd: null },
        ],
      },
      SOUTH2: {
        runways: ['16'],
        legs: [
          { fix: 'WRENN', alt: { type: 'above', ft: 4000 } },
          { fix: 'TOFUS', alt: { type: 'above', ft: 11000 } },
        ],
      },
    },
    stars: {},
    approaches: {
      ILS34: {
        runway: '34',
        legs: [
          { fix: 'CEDRA', alt: { type: 'at', ft: 4000 } },
          { fix: 'FIRAL', alt: { type: 'at', ft: 2400 } },
        ],
        missed: [{ fix: 'KELPY', alt: { type: 'at', ft: 5000 } }],
      },
    },
  },
  QBRK: {
    id: 'QBRK',
    name: 'BIRCH FIELD',
    pos: QBRK_POS,
    elev: 200,
    gates: ['1', '2', '3'],
    runways: {
      '01': runway(QBRK_POS, 10, { ils: { ident: 'IBRK', freq: '109.90', crs: 10 } }),
      '19': runway(QBRK_POS, 190, { ils: { ident: 'IBCH', freq: '111.50', crs: 190 } }),
    },
    sids: {},
    stars: {
      PIKA2: {
        runways: ['01', '19'],
        legs: [
          { fix: 'PIKAS', alt: { type: 'below', ft: 24000 } },
          { fix: 'DOLLY', alt: { type: 'at', ft: 10000 }, spd: 250 },
          { fix: 'HAZEL', alt: { type: 'above', ft: 6000 }, spd: 220 },
        ],
      },
    },
    approaches: {
      ILS01: {
        runway: '01',
        legs: [
          { fix: 'ELMRE', alt: { type: 'at', ft: 4000 }, spd: 210 },
          { fix: 'BIRKO', alt: { type: 'at', ft: 2100 } },
        ],
        missed: [{ fix: 'ROOKS', alt: { type: 'at', ft: 4000 } }],
      },
      ILS19: {
        runway: '19',
        legs: [
          { fix: 'NORBY', alt: { type: 'at', ft: 4000 }, spd: 210 },
          { fix: 'TALLO', alt: { type: 'at', ft: 2100 } },
        ],
        missed: [{ fix: 'HAZEL', alt: { type: 'at', ft: 5000 } }],
      },
    },
  },
};

// Approach fixes are placed on the extended centreline so the ILS lines up.
const q = AIRPORTS.QBRK.runways;
const a = AIRPORTS.QAAL.runways;

export const FIXES = {
  // Departure side
  KELPY: { x: -3, y: 13 },
  WRENN: { x: 4, y: -14 },
  TOFUS: { x: 9, y: 36 },
  // Airway J58
  MERLO: { x: 24, y: 78 },
  PIKAS: { x: 38, y: 118 },
  // Alternate airway J12 (longer, for re-route practice)
  OSPRY: { x: -12, y: 70 },
  LYNXX: { x: 10, y: 120 },
  // Arrival side
  DOLLY: { x: 44, y: 133 },
  HAZEL: { x: 52, y: 141 },
  ROOKS: { x: 70, y: 182 },
  ELMRE: move(q['01'].thr, 190, 12),
  BIRKO: move(q['01'].thr, 190, 5.5),
  NORBY: move(q['19'].thr, 10, 12),
  TALLO: move(q['19'].thr, 10, 5.5),
  CEDRA: move(a['34'].thr, 160, 12),
  FIRAL: move(a['34'].thr, 160, 6),
};

export const AIRWAYS = {
  J58: ['TOFUS', 'MERLO', 'PIKAS'],
  J12: ['TOFUS', 'OSPRY', 'LYNXX', 'PIKAS'],
};

export function findPoint(ident) {
  if (FIXES[ident]) return { ident, ...FIXES[ident] };
  if (AIRPORTS[ident]) return { ident, ...AIRPORTS[ident].pos };
  return null;
}

// Fixes an airway passes from `from` to `to` (excluding `from`).
export function airwaySegment(airway, from, to) {
  const pts = AIRWAYS[airway];
  if (!pts) return null;
  const i = pts.indexOf(from);
  const j = pts.indexOf(to);
  if (i < 0 || j < 0 || i === j) return null;
  return i < j ? pts.slice(i + 1, j + 1) : pts.slice(j, i).reverse();
}

export function runwayInfo(apt, rwy) {
  const ap = AIRPORTS[apt];
  return ap && ap.runways[rwy] ? { ...ap.runways[rwy], apt, id: rwy, elev: ap.elev } : null;
}
