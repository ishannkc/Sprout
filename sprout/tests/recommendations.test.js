import { recommendations } from '../src/prioritization.js';
import { describe, it, expect } from 'vitest';
import { recordCompletion, studyRecommendations } from '../src/recommendations.js';

describe('study recommendations', () => {
  it('provides fallbacks without history', () => {
    const messages = studyRecommendations();
    expect(messages.join(' ')).toContain('0 completed and 0 pending');
    expect(messages.join(' ')).toContain('More timestamped completions');
  });
  it('records a completion only once and supports undo', () => {
    const task = { id: 1, s: 'Maths' };
    const now = new Date(2026, 11, 20, 9);
    const history = recordCompletion([], task, true, now);
    expect(recordCompletion(history, task, true, now)).toHaveLength(1);
    expect(recordCompletion(history, task, false, now)).toEqual([]);
  });
  it('uses real daily records, not demo aggregates', () => {
    const messages = studyRecommendations([], [], [{n: 99}, {k:'2026-12-20',n:2}, {k:'2026-12-21',n:4}]);
    expect(messages.join(' ')).toContain('averaged 3.0');
  });
  it('identifies frequent subjects and pending work', () => {
    const tasks = [{id:1,s:'Maths',done:true},{id:2,s:'CS',done:false,t:'Read notes'}];
    const history = recordCompletion([], tasks[0], true, new Date(2026,11,20,9));
    const messages = studyRecommendations(tasks, history);
    expect(messages.join(' ')).toContain('Maths (1)');
    expect(messages.join(' ')).toContain('CS: Read notes');
  });
  it('requires repeated evidence before suggesting a study period', () => {
    let history = [];
    for (let i=0;i<5;i++) history=recordCompletion(history,{id:i,s:'Maths'},true,new Date(2026,11,15+i,9));
    expect(studyRecommendations([],history).join(' ')).toContain('Morning has your most recorded completions');
    expect(studyRecommendations([],history.slice(0,2)).join(' ')).not.toContain('Morning has');
  });
});

describe('one personalized next step', () => {
  const now = new Date(2026, 11, 25, 10);
  const task = (id, s, fields) => ({ id, s, t: 'Read ' + s, m: 20, ...fields });
  const art = task(1, 'Art');
  const maths = task(2, 'Maths');
  const entry = (id, day, subject = 'Maths', hour = 10) => ({
    id: String(id), subject, hour, at: new Date(2026, 11, day, hour).toISOString(),
  });
  const history = [entry(4, 21, ' maths '), entry(5, 21), entry(6, 22)];
  function suggestion(tasks, records, energy = 'okay', order = null) {
    const plan = recommendations(tasks, energy, '2026-12-25', order, true);
    const context = { visible: plan.rows, manual: !!plan.order, energy, now };
    const messages = studyRecommendations(plan.rows.map(row => row.task), records, [], context);
    const steps = messages.filter(message => message.startsWith('Try '));
    expect(steps).toHaveLength(1);
    return steps[0];
  }

  it('breaks an equivalent tie using normalized subjects and explains the evidence without mutation', () => {
    const tasks = [art, maths];
    const snapshot = structuredClone({ tasks, history });
    const step = suggestion(tasks, history);
    expect(step).toContain('Read Maths');
    expect(step).toMatch(/3 completions.*2 days/i);
    expect(suggestion(tasks, history)).toBe(step);
    expect({ tasks, history }).toEqual(snapshot);
  });

  it.each([
    ['no history', []],
    ['only two completions', history.slice(1)],
    ['one local date', [entry(4, 21, 'Maths', 0), entry(5, 21), entry(6, 21, 'Maths', 23)]],
    ['invalid evidence', [null, ...history.slice(1), history[2], entry(7, 26), entry('', 22),
      { ...entry(8, 20), at: '2026-02-30T00:00:00.000Z' }]],
    ['equal evidence', [...history, entry(7, 20, 'Art'), entry(8, 21, 'Art'), entry(9, 21, 'Art')]],
  ])('keeps the leading task with %s', (_, records) => {
    const step = suggestion([art, maths], records);
    expect(step).toContain('Read Art');
    expect(step).not.toMatch(/completions/i);
  });

  it.each([
    ['deadline', { deadline: '2026-12-25' }, 'okay', /due today/i],
    ['priority', { priority: 'high' }, 'okay', /high priority/i],
    ['low energy', { m: 10 }, 'low', /low energy/i],
    ['great energy', { m: 45 }, 'great', /great energy/i],
  ])('preserves %s ahead of history', (_, fields, level, reason) => {
    const step = suggestion([{ ...art, ...fields }, maths], history, level);
    expect(step).toContain('Read Art');
    expect(step).toMatch(reason);
  });

  it('keeps the earlier deadline within the same urgency group', () => {
    const first = { ...art, deadline: '2026-12-26' };
    const later = { ...maths, deadline: '2026-12-27' };
    expect(suggestion([later, first], history)).toMatch(/Read Art.*due tomorrow/i);
  });

  it('counts distinct repeat occurrences and stops using the pattern after undo', () => {
    const repeat = { ...maths, id: '2:2026-12-23' };
    const prior = [entry('2:2026-12-21', 21), entry('2:2026-12-22', 22)];
    const done = recordCompletion(prior, repeat, true, now);
    expect(suggestion([art, maths], done)).toContain('Read Maths');
    expect(suggestion([art, maths], recordCompletion(done, repeat, false, now))).toContain('Read Art');
  });
});
