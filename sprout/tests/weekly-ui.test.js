import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import { STORAGE_KEY } from '../src/storage.js';

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const state = () => JSON.parse(localStorage.getItem(STORAGE_KEY));
const task = (id, extra = {}) => ({ id, t: 'Read ' + id, s: 'Art', m: 25, done: false, ...extra });
const row = id => $('[data-week-key="task:' + id + '"]');
const assigned = () => all('[data-week-day] [data-week-key]').map(el => el.dataset.weekKey);
const go = route => {
  history.replaceState(null, '', '#/' + route);
  window.dispatchEvent(new Event('hashchange'));
};

let listeners = [];
function cleanup() {
  for (const [target, spy] of listeners) {
    for (const args of spy.mock.calls) target.removeEventListener(...args);
    spy.mockRestore();
  }
  listeners = [];
  vi.clearAllTimers();
  document.body.replaceChildren();
}
async function mount(data) {
  cleanup();
  vi.resetModules();
  if (data) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  history.replaceState(null, '', '#/week');
  listeners = [window, document].map(target => [target, vi.spyOn(target, 'addEventListener')]);
  await import('../src/main.js');
  vi.advanceTimersByTime(500);
}
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 10) });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function generate(...minutes) {
  const inputs = all('[name=capacity]');
  expect(inputs).toHaveLength(7);
  minutes.forEach((n, i) => { inputs[i].value = n; });
  $('#generate-week').click();
}

it('opens from navigation, validates minutes and schedules whole tasks around deadlines', async () => {
  await mount({ tasks: [task(1), task(2, { deadline: '2026-12-28' }), task(3, { m: 90 })] });
  expect($('#nav a[href="#/week"]').getAttribute('aria-current')).toBe('page');
  generate(-1);
  expect(state().weekly).toBeUndefined();
  generate(25, 50);
  expect(all('[data-week-day]')).toHaveLength(7);
  expect(assigned()).toEqual(['task:2', 'task:1']);
  expect($('[data-week-day]').textContent).toContain('25 / 25');
  expect(row(3).textContent).toMatch(/too long/i);
});

it('keeps completed tasks in the weekly-plan target after rebuilding assignments', async () => {
  await mount({ energy: 'great', tasks: [task(1), task(2)] });
  generate(60);
  expect(state().weekly.plannedKeys.slice().sort()).toEqual(['task:1', 'task:2']);

  go('today');
  $('#c1').click();
  expect(state().completionHistory).toHaveLength(1);
  go('week');

  expect(state().weekly.plannedKeys.slice().sort()).toEqual(['task:1', 'task:2']);
  expect(assigned()).toHaveLength(1);
});

it('persists subject priorities and escapes user text without changing task or Today order', async () => {
  const tasks = [task(1, { notes: 'keep' }), task(2, { s: '<img>', t: '<svg>' })];
  await mount({ tasks, recommendationOrder: ['2', '1'] });
  all('[name=subjectPriority]')[1].value = 'high';
  generate(25);
  await mount();
  expect(assigned()).toEqual(['task:2']);
  expect(row(2).textContent).toContain('<svg>');
  expect($('#main svg, #main img')).toBeNull();
  expect(state()).toMatchObject({ tasks, recommendationOrder: ['2', '1'] });
});

it('balances load and lets explicit energy override a dated check-in', async () => {
  await mount({ tasks: [task(1, { m: 30 }), task(2, { m: 10 })] });
  go('checkin');
  $('[data-a=energy][data-v=low]').click();
  go('week');
  generate(60, 60);
  expect(assigned()).toEqual(['task:2', 'task:1']);
  all('[name=weekdayEnergy]')[0].value = 'great';
  generate();
  expect(assigned()).toEqual(['task:1', 'task:2']);
});

it('moves, reorders, removes and restores without duplication across reload and regeneration', async () => {
  await mount({ tasks: [task(1), task(2)] });
  generate(60, 60);
  row(1).querySelector('select').value = '2026-12-29';
  row(1).querySelector('[data-week=move]').click();
  expect(row(1).closest('[data-week-day]').dataset.weekDay).toBe('2026-12-29');
  // The unpinned task rebalances to Monday. Give both tasks a single feasible day.
  expect(assigned()).toEqual(['task:2', 'task:1']);
  generate(0, 60);
  const before = assigned();
  expect(before).toEqual(['task:1', 'task:2']);
  $('[data-week=down]:enabled').click();
  generate();
  await mount();
  expect(assigned()).toEqual(before.reverse());
  row(1).querySelector('[data-week=remove]').click();
  generate();
  expect(assigned()).toEqual(['task:2']);
  row(1).querySelector('[data-week=restore]').click();
  expect(assigned().sort()).toEqual(['task:1', 'task:2']);
  expect(state().tasks).toHaveLength(2);
});

it('rechecks pins on capacity changes, completion, undo and deletion', async () => {
  await mount({ tasks: [task(1)], energy: 'great' });
  generate(30, 30);
  row(1).querySelector('select').value = '2026-12-29';
  row(1).querySelector('[data-week=move]').click();
  generate(30, 10);
  expect(assigned()).toEqual([]);
  expect(row(1).textContent).toMatch(/enough time/i);
  generate(30, 30);
  go('today');
  $('#c1').click();
  go('week');
  expect(assigned()).toEqual([]);
  go('today');
  $('#c1').click();
  go('week');
  expect(row(1).closest('[data-week-day]').dataset.weekDay).toBe('2026-12-29');
  go('plan');
  $('[data-a=del]').click();
  go('week');
  expect(assigned()).toEqual([]);
  expect(state().weekly.pins).toEqual([]);
});

it('reconciles a real recurring successor and drops weekly exclusions on Monday resume', async () => {
  await mount({ energy: 'great', tasks: [task(1, { recurrence: { frequency: 'daily', start: '2026-12-28' },
    scheduledFor: '2026-12-28' }), task(2)] });
  generate(60, 60);
  row(2).querySelector('[data-week=remove]').click();
  go('today');
  $('#c1').click();
  go('week');
  expect(assigned()).toEqual(['occ:1:2026-12-29']);
  vi.setSystemTime(new Date(2027, 0, 4, 9));
  window.dispatchEvent(new Event('pageshow'));
  expect($('[data-week-day]').dataset.weekDay).toBe('2027-01-04');
  expect(assigned().sort()).toEqual(['occ:1:2026-12-29', 'task:2']);
  expect(state().weekly.excluded).toEqual([]);
});

function resumeMonday(weeks) {
  vi.setSystemTime(new Date(2026, 11, 28 + 7 * weeks, 10));
  window.dispatchEvent(new Event('pageshow'));
}

it('learns from two real Monday check-ins without task or focus activity', async () => {
  await mount({ tasks: [task(1, { m: 30 })] });
  for (const week of [0, 1]) {
    resumeMonday(week);
    go('checkin');
    $('[data-a=energy][data-v=low]').click();
  }
  go('week');
  generate(60, 60);
  await mount();
  resumeMonday(2);
  expect(row(1).closest('[data-week-day]').dataset.weekDay).toBe('2027-01-12');
});

it('does not learn a Monday preference from stale energy logged with later activity', async () => {
  await mount({ tasks: [task(1, { m: 30 })], energy: 'low', energyDate: '2026-12-27' });
  for (const week of [0, 1]) {
    resumeMonday(week);
    go('today');
    $('#c1').click();
  }
  expect(state().hist).toHaveLength(2);
  resumeMonday(2);
  go('week');
  generate(60, 60);
  expect(row(1).closest('[data-week-day]').dataset.weekDay).toBe('2027-01-11');
});

it('keeps one priority across subject color aliases and a case-only edit', async () => {
  await mount({ tasks: [task(1), task(2, { s: 'maths' })], subs: ['Art', 'Maths'],
    subjectColors: { maths: '#334455' }, weekly: { availability: [25, 0, 0, 0, 0, 0, 0],
      subjectPriorities: [['Maths', 'high']] } });
  expect(assigned()).toEqual(['task:2']);
  expect(all('[name=subjectPriority]')).toHaveLength(2);
  expect(state().subjectColors.maths).toBe('#334455');
});

it('renders the same task the engine counted when restored IDs collide', async () => {
  await mount({ tasks: [task(1), task(1, { done: true, t: 'Old copy', m: 90 })] });
  generate(25);
  expect(assigned()).toEqual(['task:1']);
  expect(row(1).textContent).toContain('Read 1');
  expect(row(1).textContent).toContain('25 min');
});
