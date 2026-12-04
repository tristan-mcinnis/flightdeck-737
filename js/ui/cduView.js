// Draws the CDU and turns clicks and typing into cduKey() calls.

import { h } from './panels.js';
import { cduKey, renderPage, cell } from '../cdu/cdu.js';
import { acPowered } from '../sim/aircraft.js';

const FKEYS = [
  ['INIT REF', 'RTE', 'CLB', 'CRZ', 'DES', ''],
  ['MENU', 'LEGS', 'DEP ARR', 'HOLD', 'PROG', 'EXEC'],
  ['N1 LIMIT', 'FIX', '', '', '', ''],
  ['PREV PAGE', 'NEXT PAGE', '', '', '', ''],
];
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat(['SP', 'DEL', '/', 'CLR']);
const NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '+/-'];

export function buildCdu(root, ctx) {
  const key = (k) => { cduKey(ctx.s, ctx.cdu, k); root.focus(); };
  const scr = h('div', { class: 'scr', 'aria-live': 'polite' });
  const lsks = (side) => h('div', { class: 'lsks' }, [1, 2, 3, 4, 5, 6].map((n) =>
    h('button', { class: 'lsk', 'data-target': `cdu:LSK${side}${n}`, onclick: () => key(`LSK${side}${n}`), 'aria-label': `LSK ${n}${side}` }, side === 'L' ? '—' : '—')));
  root.append(h('div', { class: 'scr-wrap' }, lsks('L'), scr, lsks('R')));

  const fk = h('div', { class: 'fkeys' });
  let execBtn;
  for (const row of FKEYS) for (const k of row) {
    if (!k) { fk.append(h('span')); continue; }
    const b = h('button', { class: `key${k === 'EXEC' ? ' exec' : ''}`, 'data-target': `cdu:${k}`, onclick: () => key(k) }, k.replace(' ', '\n'));
    if (k === 'EXEC') execBtn = b;
    fk.append(b);
  }
  const nums = h('div', { class: 'nums' }, NUMS.map((k) => h('button', { class: 'key', onclick: () => key(k) }, k)));
  const alpha = h('div', { class: 'alpha' }, ALPHA.map((k) => h('button', { class: 'key', 'data-target': k === 'DEL' || k === 'CLR' ? `cdu:${k}` : null, onclick: () => key(k) }, k)));
  root.append(h('div', { class: 'keys' }, fk, h('div', { class: 'pad' }, nums, alpha)));
  root.append(h('div', { class: 'hint', text: 'Click the CDU, then type on your keyboard. Backspace = CLR, Delete = DEL.' }));

  root.addEventListener('focus', () => root.classList.add('focus'));
  root.addEventListener('blur', () => root.classList.remove('focus'));
  root.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey) return;
    let k = null;
    if (/^[a-zA-Z0-9]$/.test(e.key)) k = e.key.toUpperCase();
    else if (e.key === '/' || e.key === '.') k = e.key;
    else if (e.key === '-') k = '+/-';
    else if (e.key === ' ') k = 'SP';
    else if (e.key === 'Backspace') k = e.shiftKey ? 'CLR_ALL' : 'CLR';
    else if (e.key === 'Delete') k = 'DEL';
    else if (e.key === 'Enter') k = 'EXEC';
    if (k) { e.preventDefault(); e.stopPropagation(); cduKey(ctx.s, ctx.cdu, k); }
  });

  let last = '';
  return (s) => {
    if (!acPowered(s)) {
      if (last !== 'off') { scr.innerHTML = ''; last = 'off'; execBtn.classList.remove('lit'); }
      return;
    }
    const pg = renderPage(s, ctx.cdu);
    const sig = JSON.stringify([pg.title, pg.page, pg.rows, pg.sp, pg.exec]);
    if (sig === last) return;
    last = sig;
    execBtn.classList.toggle('lit', pg.exec);
    scr.innerHTML = '';
    const title = h('div', { class: 'ln title' }, h('span', { text: pg.title }));
    if (pg.page) title.append(h('span', { class: 'pg', text: `${pg.page[0]}/${pg.page[1]}` }));
    scr.append(title);
    for (const r of pg.rows) {
      if (r.ctr) scr.append(h('div', { class: 'ln small ctr' }, span(cell(r.ctr), 'c-small')));
      else scr.append(h('div', { class: 'ln small' }, span(cell(r.lt), 'c-small'), span(cell(r.rt), 'c-small')));
      scr.append(h('div', { class: 'ln' }, span(cell(r.l)), span(cell(r.r))));
    }
    scr.append(h('div', { class: `ln sp${pg.spIsMsg ? ' msg' : ''}` }, h('span', { text: pg.sp || '' })));
  };
}

function span(c, extra = '') {
  return h('span', { class: `${c.c ? `c-${c.c}` : ''} ${extra}`.trim(), text: c.t });
}
