import { expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import { STORAGE_KEY } from '../src/storage.js';

it('shows badges in the empty Insights state and does not award them for demo completion', async () => {
  localStorage.clear();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    tasks: [{ id: 1, t: 'Read', s: 'Maths', done: false }],
    hist: [],
    completionHistory: [],
    occurrenceHistory: [],
    earnedBadges: [],
    demoMode: true,
    energy: 'low',
    set: {},
  }));
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {} }));
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', '#/insights');
  await import('../src/main.js');
  await new Promise(resolve => setTimeout(resolve, 10));

  const insights = document.querySelector('#main');
  expect(insights.textContent).toContain('No history yet');
  expect(insights.textContent).toContain('Your badges');
  expect(insights.textContent).toContain('study garden grow');
  expect(insights.textContent).toContain('Generate a plan in Weekly plan to track this badge.');
  expect(insights.textContent).toContain('Weekly Goal Achieved');
  expect(insights.querySelector('.weekly-goal-form')).toBeNull();
  expect(insights.textContent).not.toContain('First Task Completed');
  expect(insights.querySelectorAll('.achievement-art[aria-hidden="true"] svg')).toHaveLength(4);
  expect(insights.querySelector('.achievement-art-7-day-study-streak svg .art-streak-leaves')).toBeTruthy();
  expect(insights.querySelector('.achievement-art-weekly-goal-achieved svg .art-trophy')).toBeTruthy();
  expect(insights.querySelector('.achievement-art-50-tasks-completed svg .art-number-premium').textContent).toBe('50');
  expect(insights.querySelector('.achievement-art-consistent-learner svg .art-wreath-leaf')).toBeTruthy();

  history.replaceState(null, '', '#/week');
  window.dispatchEvent(new Event('hashchange'));
  document.querySelectorAll('[name=capacity]').forEach(input => { input.value = '30'; });
  document.querySelector('#generate-week').click();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).weekly.plannedKeys).toEqual(['task:1']);

  history.replaceState(null, '', '#/today');
  window.dispatchEvent(new Event('hashchange'));
  const checkbox = document.querySelector('#main input[data-a="tog"]');
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change', { bubbles: true }));

  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  expect(saved.demoMode).toBe(true);
  expect(saved.completionHistory).toHaveLength(1);
  expect(saved.earnedBadges).toEqual([]);

  history.replaceState(null, '', '#/');
  window.dispatchEvent(new Event('hashchange'));
  document.querySelector('[data-a="fresh"]').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  history.replaceState(null, '', '#/today');
  window.dispatchEvent(new Event('hashchange'));
  const realTask = document.querySelector('#main input[data-a="tog"]');
  realTask.checked = true;
  realTask.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 60));

  const realSaved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  expect(realSaved.demoMode).toBe(false);
  expect(realSaved.earnedBadges).toContain('weekly-goal-achieved');
  expect(realSaved.earnedBadges).not.toContain('first-task-completed');
  expect(document.querySelector('#live').textContent).toContain('Badge earned');

  history.replaceState(null, '', '#/insights');
  window.dispatchEvent(new Event('hashchange'));
  expect(document.querySelector('.achievements [role=status]').textContent).toContain('1 of 1 scheduled tasks completed');
  expect(document.querySelector('.achievement-earned.achievement-unlock')).toBeTruthy();
  expect(document.querySelectorAll('.achievement-leaf-burst i')).toHaveLength(7);
});
