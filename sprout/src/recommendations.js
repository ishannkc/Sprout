import { localDateKey } from './recurrence.js';

// Pure, offline recommendations. Completion times are observations, not focus duration.
export function recordCompletion(history, task, done, now = new Date()) {
  const entries = Array.isArray(history) ? history : [];
  const next = entries.filter(entry => entry.id !== String(task.id));
  if (done) next.push({ id: String(task.id), subject: task.s || 'General', at: now.toISOString(), hour: now.getHours() });
  return next.slice(-500);
}

// The list already owns eligibility, ordering and energy limits. Only break
// ties within the leading group, without moving any rows or progress slots.
function nextStep(visible, subjects, { manual, energy, expanded }) {
  const pending = visible.filter(row => !row.task.done);
  const first = pending[0];
  if (!first) {
    const hint = expanded ? 'Extra tasks are optional.' : 'Use Show more for optional tasks.';
    return `Your visible goal is complete. ${hint}`;
  }

  let pick = first;
  let reason;
  if (manual) {
    reason = 'First in your manual order.';
  } else {
    let best = 0;
    for (const row of pending) {
      if (row.urgency !== first.urgency || row.priority !== first.priority ||
          row.deadline !== first.deadline || row.duration !== first.duration) break;
      const stats = subjects.get(subjectKey(row.task.s));
      if (!stats || stats.count < 3 || stats.dates.size < 2 || stats.count <= best) continue;
      best = stats.count;
      pick = row;
      if (pick !== first) reason = `You recorded ${best} completions in this subject across ${stats.dates.size} days.`;
    }
    if (!reason) {
      if (pick.urgency === 'overdue') reason = 'This task is overdue.';
      else if (pick.urgency === 'today') reason = 'Due today.';
      else if (pick.urgency === 'soon') reason = pick.days === 1 ? 'Due tomorrow.' : 'Due in two days.';
      else if (pick.priority === 'high') reason = 'High priority.';
      else if (pick.energyFit && energy) reason = `Fits your ${energy} energy setting.`;
      else reason = 'First in your automatic order.';
    }
  }
  const { s, t, tiny } = pick.task;
  let step = t || tiny;
  if (energy === 'low' && typeof tiny === 'string' && tiny) {
    step = !t || tiny.includes(t) ? tiny : `${t} — ${tiny}`;
  }
  return `Try next — ${s || 'General'}: ${step}. ${reason}`;
}

const subjectKey = subject => String(subject || 'General').trim().toLowerCase();

export function studyRecommendations(tasks = [], history = [], days = [], context = {}) {
  const { now, visible } = context;
  const pending = tasks.filter(task => !task.done);
  const completed = tasks.filter(task => task.done);
  const messages = [`${completed.length} completed and ${pending.length} pending in your current plan.`];
  const entries = [];
  const subjects = new Map();
  const seen = new Set();
  for (const entry of Array.isArray(history) ? history : []) {
    if (typeof entry?.id !== 'string' || !entry.id.trim() || seen.has(entry.id) ||
        typeof entry.subject !== 'string' || !entry.subject.trim() || typeof entry.at !== 'string') continue;
    const date = new Date(entry.at);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== entry.at || (now && date > now)) continue;
    seen.add(entry.id);
    entries.push(entry);
    const key = subjectKey(entry.subject);
    const stats = subjects.get(key) || { name: entry.subject.trim(), count: 0, dates: new Set() };
    stats.count++;
    stats.dates.add(localDateKey(date));
    subjects.set(key, stats);
  }
  if (pending.length) {
    messages.push(nextStep(visible ?? [{ task: pending[0] }], subjects, context));
  }
  const [top] = [...subjects.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  if (top) messages.push(`Most recorded completions: ${top.name} (${top.count}). Keep building on that progress.`);
  const actualDays = days.filter(day => day && typeof day.k === 'string' && Number.isFinite(day.n) && day.n >= 0);
  if (actualDays.length >= 2) {
    const average = actualDays.reduce((sum, day) => sum + day.n, 0) / actualDays.length;
    messages.push(`Across ${actualDays.length} recorded days, you averaged ${average.toFixed(1)} completed visible tasks. Use that as a gentle planning guide.`);
  } else messages.push('Complete tasks across a few days to discover your usual completion pattern.');
  const periods = new Map();
  for (const entry of entries) {
    if (!Number.isInteger(entry.hour) || entry.hour < 0 || entry.hour > 23) continue;
    const period = entry.hour < 12 ? 'Morning' : entry.hour < 18 ? 'Afternoon' : 'Evening';
    const bucket = periods.get(period) || [];
    bucket.push(entry);
    periods.set(period, bucket);
  }
  const counts = [...periods].sort((a,b) => b[1].length - a[1].length);
  if (entries.length >= 5 && counts.length && counts[0][1].length >= 3 &&
      new Set(counts[0][1].map(entry => localDateKey(new Date(entry.at)))).size >= 3 &&
      (!counts[1] || counts[0][1].length > counts[1][1].length)) {
    messages.push(`${counts[0][0]} has your most recorded completions. Try a study block then if it suits you.`);
  } else messages.push('More timestamped completions across different days will help reveal study-time patterns.');
  return messages;
}
