// Every switch on the overhead and pedestal, with its positions and a short
// help line. The UI builds the panels from this table and drills refer to
// controls by these ids. Layout follows the 737NG overhead (P5 panel) from
// top-left, simplified to the parts used in normal procedures.
//
// kind:
//   select   - click cycles through positions (rotary or multi-position toggle)
//   toggle   - two positions
//   momentary - spring-loaded; press sets a one-shot action
//
// guarded: true means the switch has a red/clear guard in the real aircraft.

export const OVERHEAD = [
  {
    id: 'flightctl',
    title: 'FLIGHT CONTROLS',
    rows: [
      [
        { id: 'yawDamper', label: 'YAW DAMPER', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF',
          help: 'Yaw damper. ON in the preflight flow. Needs hydraulic system B pressure to stay on.' },
      ],
    ],
  },
  {
    id: 'fuel',
    title: 'FUEL',
    rows: [
      [
        { id: 'fuel.xfeed', label: 'CROSSFEED', kind: 'toggle', positions: ['CLOSE', 'OPEN'], def: 'CLOSE',
          help: 'Crossfeed valve. Normally closed.' },
      ],
      [
        { id: 'fuel.lFwd', label: 'L FWD', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Left main tank forward pump.' },
        { id: 'fuel.lAft', label: 'L AFT', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Left main tank aft pump.' },
        { id: 'fuel.ctrL', label: 'CTR L', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Centre tank left pump. Only ON when the centre tank has fuel.' },
        { id: 'fuel.ctrR', label: 'CTR R', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Centre tank right pump. Only ON when the centre tank has fuel.' },
        { id: 'fuel.rAft', label: 'R AFT', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Right main tank aft pump.' },
        { id: 'fuel.rFwd', label: 'R FWD', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Right main tank forward pump.' },
      ],
    ],
  },
  {
    id: 'elec',
    title: 'ELECTRICAL',
    rows: [
      [
        { id: 'elec.bat', label: 'BAT', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', guarded: true,
          help: 'Battery switch. First switch in the power-up flow. Guarded ON in normal ops.' },
        { id: 'elec.stbyPwr', label: 'STANDBY PWR', kind: 'select', positions: ['BAT', 'OFF', 'AUTO'], def: 'AUTO', guarded: true,
          help: 'Standby power. Guarded in AUTO. Check it is in AUTO at power-up.' },
        { id: 'elec.grdPwr', label: 'GRD POWER', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'GRD POWER AVAILABLE',
          help: 'Connects ground power (if a ground unit is plugged in) to both buses.' },
      ],
      [
        { id: 'elec.gen1', label: 'GEN 1', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'GEN OFF BUS',
          help: 'Engine 1 generator. Blue GEN OFF BUS means the engine is running but not powering the bus: switch ON.' },
        { id: 'elec.apuGen1', label: 'APU GEN', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF',
          help: 'APU generator to bus 1. Switch ON once APU GEN OFF BUS is lit.' },
        { id: 'elec.apuGen2', label: 'APU GEN', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF',
          help: 'APU generator to bus 2. Switch ON once APU GEN OFF BUS is lit.' },
        { id: 'elec.gen2', label: 'GEN 2', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'GEN OFF BUS',
          help: 'Engine 2 generator. Blue GEN OFF BUS means the engine is running but not powering the bus: switch ON.' },
      ],
    ],
  },
  {
    id: 'apu',
    title: 'APU',
    rows: [
      [
        { id: 'apu.switch', label: 'APU', kind: 'select', positions: ['OFF', 'ON', 'START'], def: 'OFF',
          help: 'Turn to START (it springs back to ON) to start the APU. Takes about 20 s here. OFF shuts it down after cooling.' },
      ],
    ],
  },
  {
    id: 'irs',
    title: 'IRS',
    rows: [
      [
        { id: 'irs.left', label: 'IRS L', kind: 'select', positions: ['OFF', 'ALIGN', 'NAV', 'ATT'], def: 'OFF',
          help: 'Left IRS mode. Turn to NAV (passing ALIGN). Then enter present position on the CDU POS INIT page.' },
        { id: 'irs.right', label: 'IRS R', kind: 'select', positions: ['OFF', 'ALIGN', 'NAV', 'ATT'], def: 'OFF',
          help: 'Right IRS mode. Turn to NAV (passing ALIGN). Then enter present position on the CDU POS INIT page.' },
      ],
    ],
  },
  {
    id: 'hyd',
    title: 'HYDRAULICS',
    rows: [
      [
        { id: 'hyd.eng1', label: 'ENG 1 (A)', kind: 'toggle', positions: ['OFF', 'ON'], def: 'ON', light: 'LOW PRESS',
          help: 'Engine 1 driven pump, system A. Left ON normally; pressure only once engine 1 runs.' },
        { id: 'hyd.elec2', label: 'ELEC 2 (A)', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Electric pump, system A. ON before engine start.' },
        { id: 'hyd.elec1', label: 'ELEC 1 (B)', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', light: 'LOW PRESS',
          help: 'Electric pump, system B. ON before engine start.' },
        { id: 'hyd.eng2', label: 'ENG 2 (B)', kind: 'toggle', positions: ['OFF', 'ON'], def: 'ON', light: 'LOW PRESS',
          help: 'Engine 2 driven pump, system B. Left ON normally; pressure only once engine 2 runs.' },
      ],
    ],
  },
  {
    id: 'heat',
    title: 'WINDOW / PROBE HEAT',
    rows: [
      [
        { id: 'heat.winLSide', label: 'L SIDE', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Window heat, left side.' },
        { id: 'heat.winLFwd', label: 'L FWD', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Window heat, left forward.' },
        { id: 'heat.winRFwd', label: 'R FWD', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Window heat, right forward.' },
        { id: 'heat.winRSide', label: 'R SIDE', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Window heat, right side.' },
      ],
      [
        { id: 'heat.probeA', label: 'PROBE A', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Probe heat A. ON after engine start.' },
        { id: 'heat.probeB', label: 'PROBE B', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Probe heat B. ON after engine start.' },
      ],
    ],
  },
  {
    id: 'signs',
    title: 'SIGNS / EMER',
    rows: [
      [
        { id: 'emerExit', label: 'EMER EXIT LTS', kind: 'select', positions: ['OFF', 'ARMED', 'ON'], def: 'OFF', guarded: true,
          help: 'Emergency exit lights. Guarded in ARMED for flight.' },
        { id: 'sign.noSmoke', label: 'NO SMOKING', kind: 'select', positions: ['OFF', 'AUTO', 'ON'], def: 'OFF', help: 'No smoking sign.' },
        { id: 'sign.belts', label: 'FASTEN BELTS', kind: 'select', positions: ['OFF', 'AUTO', 'ON'], def: 'OFF', help: 'Seat belt sign.' },
      ],
    ],
  },
  {
    id: 'air',
    title: 'AIR CONDITIONING / BLEED',
    rows: [
      [
        { id: 'air.packL', label: 'L PACK', kind: 'select', positions: ['OFF', 'AUTO', 'HIGH'], def: 'OFF', help: 'Left air conditioning pack. OFF for engine start (more bleed air to the starter), AUTO after.' },
        { id: 'air.isol', label: 'ISOLATION VALVE', kind: 'select', positions: ['CLOSE', 'AUTO', 'OPEN'], def: 'AUTO', help: 'Bleed duct isolation valve. AUTO normally; OPEN for engine start.' },
        { id: 'air.packR', label: 'R PACK', kind: 'select', positions: ['OFF', 'AUTO', 'HIGH'], def: 'OFF', help: 'Right air conditioning pack. OFF for engine start, AUTO after.' },
      ],
      [
        { id: 'air.bleed1', label: 'ENG 1 BLEED', kind: 'toggle', positions: ['OFF', 'ON'], def: 'ON', help: 'Engine 1 bleed air. ON.' },
        { id: 'air.apuBleed', label: 'APU BLEED', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'APU bleed air. ON to supply the starter and packs on the ground. OFF after start.' },
        { id: 'air.bleed2', label: 'ENG 2 BLEED', kind: 'toggle', positions: ['OFF', 'ON'], def: 'ON', help: 'Engine 2 bleed air. ON.' },
      ],
    ],
  },
  {
    id: 'press',
    title: 'PRESSURIZATION',
    rows: [
      [
        { id: 'press.fltAlt', label: 'FLT ALT', kind: 'number', min: 0, max: 41000, step: 1000, def: 0,
          help: 'Planned cruise altitude for the pressurization controller. Set it to your cruise level (CRZ ALT).' },
        { id: 'press.landAlt', label: 'LAND ALT', kind: 'number', min: -1000, max: 14000, step: 100, def: 0,
          help: 'Destination field elevation. QBRK is 200 ft.' },
        { id: 'press.mode', label: 'MODE', kind: 'select', positions: ['AUTO', 'ALTN', 'MAN'], def: 'AUTO', help: 'Pressurization mode. AUTO.' },
      ],
    ],
  },
  {
    id: 'engstart',
    title: 'ENGINE START',
    rows: [
      [
        { id: 'eng.start1', label: 'ENG 1 START', kind: 'select', positions: ['GRD', 'OFF', 'CONT', 'FLT'], def: 'OFF',
          help: 'Engine 1 start switch. GRD opens the start valve and motors the engine. It returns to OFF by itself at starter cutout.' },
        { id: 'eng.ignSel', label: 'IGNITION', kind: 'select', positions: ['IGN L', 'BOTH', 'IGN R'], def: 'IGN L', help: 'Igniter select.' },
        { id: 'eng.start2', label: 'ENG 2 START', kind: 'select', positions: ['GRD', 'OFF', 'CONT', 'FLT'], def: 'OFF',
          help: 'Engine 2 start switch. Usual order: start engine 2 first, then engine 1.' },
      ],
    ],
  },
  {
    id: 'lights',
    title: 'LIGHTS',
    rows: [
      [
        { id: 'lt.landL', label: 'LANDING L', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Left landing lights. ON for takeoff (Before Takeoff) and below 10 000 ft.' },
        { id: 'lt.landR', label: 'LANDING R', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Right landing lights.' },
        { id: 'lt.rwyTurnoff', label: 'RWY TURNOFF', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Runway turnoff lights. Taxi and below 10 000 ft.' },
        { id: 'lt.taxi', label: 'TAXI', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Taxi light. ON to taxi.' },
      ],
      [
        { id: 'lt.logo', label: 'LOGO', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Logo light.' },
        { id: 'lt.position', label: 'POSITION', kind: 'select', positions: ['STROBE&STEADY', 'OFF', 'STEADY'], def: 'OFF',
          help: 'Position lights. STEADY on the ground, STROBE & STEADY on the runway.' },
        { id: 'lt.anticoll', label: 'ANTI COLLISION', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Red beacon. ON just before engine start or pushback.' },
        { id: 'lt.wing', label: 'WING', kind: 'toggle', positions: ['OFF', 'ON'], def: 'OFF', help: 'Wing illumination.' },
      ],
    ],
  },
];

export const PEDESTAL = [
  { id: 'startLever1', label: 'START LEVER 1', kind: 'toggle', positions: ['CUTOFF', 'IDLE'], def: 'CUTOFF',
    help: 'Engine 1 fuel. Move to IDLE when N2 reaches 25% (or max motoring) during start.' },
  { id: 'startLever2', label: 'START LEVER 2', kind: 'toggle', positions: ['CUTOFF', 'IDLE'], def: 'CUTOFF',
    help: 'Engine 2 fuel. Move to IDLE when N2 reaches 25% (or max motoring) during start.' },
  { id: 'parkBrake', label: 'PARKING BRAKE', kind: 'toggle', positions: ['RELEASED', 'SET'], def: 'SET', help: 'Parking brake.' },
  { id: 'speedbrake', label: 'SPEED BRAKE', kind: 'select', positions: ['DOWN', 'ARMED', 'UP'], def: 'DOWN',
    help: 'Speed brake lever. ARMED for landing so spoilers deploy at touchdown.' },
  { id: 'autobrake', label: 'AUTO BRAKE', kind: 'select', positions: ['RTO', 'OFF', '1', '2', '3', 'MAX'], def: 'OFF',
    help: 'RTO for takeoff, 1 to 3 for landing.' },
  { id: 'xpdr', label: 'TRANSPONDER', kind: 'select', positions: ['STBY', 'ALT RPTG OFF', 'XPNDR', 'TA ONLY', 'TA/RA'], def: 'STBY',
    help: 'Transponder mode. TA/RA on the runway (Before Takeoff).' },
  { id: 'gear', label: 'GEAR', kind: 'select', positions: ['UP', 'OFF', 'DN'], def: 'DN',
    help: 'Landing gear lever. UP on positive rate, OFF after flap retraction, DN for landing.' },
];

export const FLAP_DETENTS = [0, 1, 2, 5, 10, 15, 25, 30, 40];
// Flap placard (max) speeds, 737-800.
export const FLAP_PLACARD = { 0: 340, 1: 250, 2: 250, 5: 250, 10: 210, 15: 200, 25: 190, 30: 175, 40: 162 };

export function allSwitches() {
  const out = {};
  for (const p of OVERHEAD) for (const r of p.rows) for (const c of r) out[c.id] = c;
  for (const c of PEDESTAL) out[c.id] = c;
  return out;
}
