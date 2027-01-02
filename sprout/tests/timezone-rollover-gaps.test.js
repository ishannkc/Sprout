import { afterEach, describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import { localDateKey, scheduleTask, completeOccurrence, occurrenceKey, rollover } from '../src/recurrence.js';
import { deadlineInfo } from '../src/prioritization.js';
import { currentStudyStreak, longestStudyStreak, weeklyPlanProgress } from '../src/achievements.js';
import { normalizeHistory } from '../src/study-patterns.js';
import { analyzeWorkload } from '../src/workload-monitor.js';
import { STORAGE_KEY } from '../src/storage.js';

const originalTz = process.env.TZ;
const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden');

function setTz(timeZone) {
  process.env.TZ = timeZone;
}

function setHidden(value) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
}

afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
  if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden);
  else delete document.hidden;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('DST fall-back and spring-forward date boundaries', () => {
  it('keeps both repeated 01:30 hours on the same local date during fall-back DST', () => {
    setTz('America/Los_Angeles');
    const first = new Date('2026-11-01T08:30:00.000Z'); // 2026-11-01 01:30 PDT
    const second = new Date('2026-11-01T09:30:00.000Z'); // 2026-11-01 01:30 PST
    expect(localDateKey(first)).toBe('2026-11-01');
    expect(localDateKey(second)).toBe('2026-11-01');

    const history = [
      { id: '1', subject: 'Maths', at: new Date('2026-10-31T23:00:00.000Z').toISOString() }, // Oct 31 16:00 PDT
      { id: '2', subject: 'Maths', at: second.toISOString() }, // Nov 1 01:30 PST
      { id: '3', subject: 'Maths', at: new Date('2026-11-02T17:00:00.000Z').toISOString() }, // Nov 2 09:00 PST
    ];
    expect(longestStudyStreak(history)).toBe(3);
    expect(currentStudyStreak(history, new Date('2026-11-02T18:00:00.000Z'))).toBe(3);
  });

  it('computes exact integer deadline offsets across DST and leap-year transitions', () => {
    // Spring-forward week (23-hour day on 2026-03-08)
    expect(deadlineInfo({ deadline: '2026-03-09' }, '2026-03-07')).toMatchObject({ days: 2, urgency: 'soon' });
    expect(deadlineInfo({ deadline: '2026-03-08' }, '2026-03-09')).toMatchObject({ days: -1, urgency: 'overdue' });

    // Fall-back week (25-hour day on 2026-11-01)
    expect(deadlineInfo({ deadline: '2026-11-02' }, '2026-10-31')).toMatchObject({ days: 2, urgency: 'soon' });
    expect(deadlineInfo({ deadline: '2026-11-01' }, '2026-11-01')).toMatchObject({ days: 0, urgency: 'today' });

    // Leap year vs non-leap year Feb->Mar boundaries
    expect(deadlineInfo({ deadline: '2028-03-01' }, '2028-02-28').days).toBe(2);
    expect(deadlineInfo({ deadline: '2027-03-01' }, '2027-02-28').days).toBe(1);
  });
});

describe('UTC vs local week and day boundary handling', () => {
  it('assigns Sunday late-night local completion to the ending week in negative UTC offsets', () => {
    setTz('America/Los_Angeles');
    const sundayLate = new Date(2026, 11, 27, 23, 45, 0); // 2026-12-27 Sun 23:45 PST (2026-12-28 Mon UTC)
    const history = [{ id: '1', subject: 'Maths', at: sundayLate.toISOString() }];

    expect(weeklyPlanProgress(history, ['task:1'], sundayLate)).toEqual({ target: 1, progress: 1 });
    expect(weeklyPlanProgress(history, ['task:1'], new Date(2026, 11, 28, 9, 0, 0))).toEqual({ target: 1, progress: 0 });
  });

  it('assigns Monday early-morning local completion to the new week in positive UTC offsets', () => {
    setTz('Asia/Kolkata');
    const mondayEarly = new Date(2026, 11, 28, 0, 15, 0); // 2026-12-28 Mon 00:15 IST (2026-12-27 Sun UTC)
    const history = [{ id: '2', subject: 'Physics', at: mondayEarly.toISOString() }];

    expect(weeklyPlanProgress(history, ['task:2'], mondayEarly)).toEqual({ target: 1, progress: 1 });
    expect(weeklyPlanProgress(history, ['task:2'], new Date(2026, 11, 27, 22, 0, 0))).toEqual({ target: 1, progress: 0 });
  });

  it('groups year-end late-night local completions into the local date for study patterns and workload consistency', () => {
    setTz('America/Los_Angeles');
    const nyeLate = new Date(2026, 11, 31, 23, 30, 0); // 2026-12-31 Thu 23:30 PST (2027-01-01 Fri UTC)
    const now = new Date(2027, 0, 2, 10, 0, 0);
    const completionHistory = [
      { id: '10', subject: 'Bio', at: nyeLate.toISOString(), hour: 23 },
    ];

    const normalized = normalizeHistory(completionHistory, now);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].date).toBe('2026-12-31');
    expect(normalized[0].weekday).toBe('Thursday');

    const report = analyzeWorkload({ completionHistory, today: '2027-01-02' });
    expect(report.consistency.recentCompleted).toBe(1);
    expect(report.consistency.recentActive).toBe(1);
  });

  it('rolls over custom-day and weekly recurrences across the year boundary without losing history', () => {
    const base = { id: 42, t: 'Review', s: 'CS', m: 20, tiny: 'Skim', done: false };
    const customTask = scheduleTask(base, { frequency: 'custom', days: [1, 3, 5] }, '2026-12-30');
    const customDone = completeOccurrence(customTask, [], '2026-12-30', occurrenceKey(customTask));
    expect(customDone.task.nextScheduledFor).toBe('2027-01-01');
    expect(rollover(customDone.task, '2027-01-01')).toMatchObject({
      scheduledFor: '2027-01-01',
      done: false,
    });
    expect(customDone.history).toEqual([
      expect.objectContaining({ scheduledFor: '2026-12-30', completedOn: '2026-12-30' }),
    ]);

    const weeklyTask = scheduleTask({ ...base, id: 43 }, { frequency: 'weekly' }, '2026-12-28');
    const weeklyDone = completeOccurrence(weeklyTask, [], '2026-12-28', occurrenceKey(weeklyTask));
    expect(weeklyDone.task.nextScheduledFor).toBe('2027-01-04');
    // Same day stays checked; next day promotes the successor as pending but not yet due until 2027-01-04.
    expect(rollover(weeklyDone.task, '2026-12-28')).toBe(weeklyDone.task);
    const promoted = rollover(weeklyDone.task, '2027-01-03');
    expect(promoted).toMatchObject({ scheduledFor: '2027-01-04', done: false });
    expect(rollover(promoted, '2027-01-04')).toBe(promoted);
    expect(weeklyDone.history).toEqual([
      expect.objectContaining({ scheduledFor: '2026-12-28', completedOn: '2026-12-28' }),
    ]);
  });
});

describe('overnight session visibilitychange rollover', () => {
  it('preserves completed one-time tasks and history while rolling over recurring tasks on resume', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 23, 55, 0));

    const plainDone = { id: 1, t: 'Finished essay', s: 'English', m: 30, tiny: 'Write intro', done: true };
    const recurringBase = scheduleTask(
      { id: 2, t: 'Daily kanji', s: 'Japanese', m: 15, tiny: '3 cards', done: false },
      { frequency: 'daily' },
      '2026-12-31',
    );
    const recurringDone = completeOccurrence(recurringBase, [], '2026-12-31', occurrenceKey(recurringBase));
    const completionHistory = [
      { id: '1', subject: 'English', at: new Date(2026, 11, 31, 20, 0, 0).toISOString(), hour: 20 },
      { id: '2:2026-12-31', subject: 'Japanese', at: new Date(2026, 11, 31, 21, 0, 0).toISOString(), hour: 21 },
    ];

    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      energy: 'great',
      energyDate: '2026-12-31',
      tasks: [plainDone, recurringDone.task],
      completionHistory,
      occurrenceHistory: recurringDone.history,
      hist: [{ k: '2026-12-31', d: 'Thu', e: 'Great', n: 2 }],
    }));

    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {} }));
    vi.stubGlobal('scrollTo', vi.fn());
    history.replaceState(null, '', '#/calendar');
    setHidden(false);

    await import('../src/main.js');
    await vi.advanceTimersByTimeAsync(10);

    // Move clock to next year morning without triggering midnight timeout directly.
    vi.setSystemTime(new Date(2027, 0, 1, 8, 30, 0));

    // Hidden tab event must not prematurely advance state.
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    let persisted = JSON.parse(localStorage.getItem(STORAGE_KEY));
    expect(persisted.tasks.find(t => t.id === 2).done).toBe(true);

    // Becoming visible triggers watchMidnight() rollover and refreshes calendar.
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    persisted = JSON.parse(localStorage.getItem(STORAGE_KEY));

    // One-time completed task and history remain completely intact.
    expect(persisted.tasks.find(t => t.id === 1).done).toBe(true);
    expect(persisted.completionHistory).toHaveLength(2);
    expect(persisted.occurrenceHistory).toHaveLength(1);
    expect(persisted.occurrenceHistory[0].completedOn).toBe('2026-12-31');

    // Recurring task rolled over cleanly to 2027-01-01 as pending.
    expect(persisted.tasks.find(t => t.id === 2)).toMatchObject({
      scheduledFor: '2027-01-01',
      done: false,
    });
    expect(document.querySelector('#cal-period-label').textContent).toBe('January 2027');
  });
});
