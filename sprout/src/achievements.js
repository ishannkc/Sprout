import { calendar, localDateKey } from './recurrence.js';

export const ACHIEVEMENTS = [
  {
    id: '7-day-study-streak',
    name: '7-Day Study Streak',
    requirement: 'Finish a little task each day for a whole week.',
    target: 7,
    streak: true,
  },
  {
    id: 'weekly-goal-achieved',
    name: 'Weekly Goal Achieved',
    requirement: 'Complete every task in your Weekly plan this week.',
  },
  {
    id: '50-tasks-completed',
    name: '50 Tasks Completed',
    requirement: 'Finish 50 tasks. Every little win helps your garden grow.',
    target: 50,
  },
  {
    id: 'consistent-learner',
    name: 'Consistent Learner',
    requirement: 'Keep your study garden growing with a task each day for a week.',
    target: 7,
    streak: true,
  },
];

function completionDate(entry) {
  if (!entry || typeof entry.at !== 'string') return null;
  const date = new Date(entry.at);
  return localDateKey(date);
}

function validCompletions(history) {
  return (Array.isArray(history) ? history : []).filter(entry =>
    entry && typeof entry.id === 'string' && completionDate(entry)
  );
}

export function longestStudyStreak(history) {
  const dates = [...new Set(
    (Array.isArray(history) ? history : []).map(completionDate).filter(Boolean)
  )].sort();
  let longest = 0;
  let current = 0;
  let previous = null;
  for (const date of dates) {
    const day = calendar(date);
    if (previous && day.getTime() - previous.getTime() === 86400000) current++;
    else current = 1;
    longest = Math.max(longest, current);
    previous = day;
  }
  return longest;
}

export function currentStudyStreak(history, now = new Date()) {
  const dates = [...new Set(
    (Array.isArray(history) ? history : []).map(completionDate).filter(Boolean)
  )].sort();
  if (!dates.length) return 0;

  const today = localDateKey(now);
  const last = calendar(dates[dates.length - 1]);
  const todayDate = calendar(today);
  if (!todayDate) return 0;
  const daysSinceLast = (todayDate.getTime() - last.getTime()) / 86400000;
  if (daysSinceLast < 0 || daysSinceLast > 1) return 0;

  let streak = 1;
  for (let i = dates.length - 1; i > 0; i--) {
    const current = calendar(dates[i]);
    const previous = calendar(dates[i - 1]);
    if (current.getTime() - previous.getTime() !== 86400000) break;
    streak++;
  }
  return streak;
}

export function currentWeekStart(now = new Date()) {
  const todayKey = localDateKey(now);
  const monday = calendar(todayKey);
  if (!monday) return null;
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return monday.toISOString().slice(0, 10);
}

function currentWeekBounds(now) {
  const start = currentWeekStart(now);
  const monday = calendar(start);
  if (!monday) return null;
  monday.setUTCDate(monday.getUTCDate() + 7);
  return { start, end: monday.toISOString().slice(0, 10) };
}

function completionIdForPlanKey(key) {
  const task = /^task:(-?\d+)$/.exec(key);
  if (task) return task[1];
  const occurrence = /^occ:(-?\d+):(\d{4}-\d{2}-\d{2})$/.exec(key);
  return occurrence ? `${occurrence[1]}:${occurrence[2]}` : null;
}

export function completedWeeklyPlanKeys(history, plannedKeys, now = new Date()) {
  const bounds = currentWeekBounds(now);
  if (!bounds || !Array.isArray(plannedKeys)) return [];
  const completedIds = new Set(validCompletions(history)
    .filter(entry => {
      const date = completionDate(entry);
      return date >= bounds.start && date < bounds.end;
    })
    .map(entry => entry.id));
  return [...new Set(plannedKeys.filter(key =>
    typeof key === 'string' && completedIds.has(completionIdForPlanKey(key))
  ))];
}

export function weeklyPlanProgress(history, plannedKeys, now = new Date()) {
  const keys = Array.isArray(plannedKeys)
    ? [...new Set(plannedKeys.filter(key => typeof key === 'string' && completionIdForPlanKey(key)))]
    : [];
  const completed = new Set(completedWeeklyPlanKeys(history, keys, now));
  return {
    target: keys.length,
    progress: keys.filter(key => completed.has(key)).length,
  };
}

export function normalizeEarnedBadges(value) {
  const validIds = new Set(ACHIEVEMENTS.map(achievement => achievement.id));
  return Array.isArray(value)
    ? [...new Set(value.filter(id => typeof id === 'string' && validIds.has(id)))]
    : [];
}

export function newlyEarnedBadges(history, earnedBadges = [], demoMode = false, plannedKeys = [], now = new Date()) {
  if (demoMode) return [];
  const earned = new Set(normalizeEarnedBadges(earnedBadges));
  const completions = validCompletions(history);
  const taskCount = new Set(completions.map(entry => entry.id)).size;
  const streak = longestStudyStreak(completions);
  const weeklyPlan = weeklyPlanProgress(completions, plannedKeys, now);
  const goalsMet = new Set();
  if (streak >= 7) {
    goalsMet.add('7-day-study-streak');
    goalsMet.add('consistent-learner');
  }
  if (taskCount >= 50) goalsMet.add('50-tasks-completed');
  if (weeklyPlan.target && weeklyPlan.progress >= weeklyPlan.target)
    goalsMet.add('weekly-goal-achieved');
  return ACHIEVEMENTS
    .filter(achievement => goalsMet.has(achievement.id) && !earned.has(achievement.id))
    .map(achievement => achievement.id);
}

export function achievementProgress(history, earnedBadges = [], now = new Date(), plannedKeys = []) {
  const earned = new Set(normalizeEarnedBadges(earnedBadges));
  const completions = validCompletions(history);
  const taskCount = new Set(completions.map(entry => entry.id)).size;
  const weeklyPlan = weeklyPlanProgress(completions, plannedKeys, now);
  const values = {
    '7-day-study-streak': currentStudyStreak(completions, now),
    'weekly-goal-achieved': weeklyPlan.progress,
    '50-tasks-completed': taskCount,
    'consistent-learner': currentStudyStreak(completions, now),
  };
  return ACHIEVEMENTS.map(achievement => ({
    ...achievement,
    target: achievement.id === 'weekly-goal-achieved'
      ? weeklyPlan.target || null
      : achievement.target,
    earned: earned.has(achievement.id),
    progress: values[achievement.id],
  }));
}
