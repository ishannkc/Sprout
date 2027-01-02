import { describe, expect, it } from "vitest";
import {
  achievementProgress,
  currentStudyStreak,
  longestStudyStreak,
  newlyEarnedBadges,
  normalizeEarnedBadges,
  weeklyPlanProgress,
} from "../src/achievements.js";
import { loadState, saveState } from "../src/storage.js";

const completion = (id, date, hour = 12) => ({
  id: String(id),
  subject: "Maths",
  at: new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hour,
  ).toISOString(),
  hour,
});

describe("achievement progress", () => {
  it("calculates consecutive local study days without double-counting same-day tasks", () => {
    const history = Array.from({ length: 7 }, (_, i) =>
      completion(i, new Date(2026, 11, 20 + i, 9)),
    );
    history.push(completion("same-day-extra", new Date(2026, 11, 22, 23)));
    expect(longestStudyStreak(history)).toBe(7);
    expect(currentStudyStreak(history, new Date(2026, 11, 26, 23))).toBe(7);
    expect(newlyEarnedBadges(history)).toContain("7-day-study-streak");
    expect(newlyEarnedBadges(history)).toContain("consistent-learner");
  });

  it("uses local calendar boundaries when timestamps straddle midnight UTC", () => {
    const late = new Date(2026, 11, 20, 23, 55);
    const early = new Date(2026, 11, 21, 0, 5);
    const history = [completion("late", late), completion("early", early)];
    expect(longestStudyStreak(history)).toBe(2);
    expect(currentStudyStreak(history, new Date(2026, 11, 21, 0, 10))).toBe(2);
  });

  it("awards each badge once and never removes stored awards when history shrinks", () => {
    const history = Array.from({ length: 7 }, (_, i) =>
      completion(i, new Date(2026, 11, 20 + i, 9)),
    );
    expect(newlyEarnedBadges(history)).toContain("consistent-learner");
    expect(newlyEarnedBadges(history, ["consistent-learner"])).not.toContain(
      "consistent-learner",
    );
    expect(
      normalizeEarnedBadges([
        "consistent-learner",
        "consistent-learner",
        "first-task-completed",
        "invalid",
      ]),
    ).toEqual(["consistent-learner"]);
    expect(
      achievementProgress([], ["consistent-learner"]).find(
        (badge) => badge.id === "consistent-learner",
      ).earned,
    ).toBe(true);
  });

  it("counts recurring task occurrences as distinct tasks and task IDs only once", () => {
    const history = [
      completion("recurring:2026-12-20", new Date(2026, 11, 20, 9)),
      completion("recurring:2026-12-21", new Date(2026, 11, 21, 9)),
      completion("single", new Date(2026, 11, 21, 10)),
      completion("single", new Date(2026, 11, 21, 10)),
    ];
    expect(newlyEarnedBadges(history)).not.toContain("first-task-completed");
    expect(
      achievementProgress(history).find(
        (badge) => badge.id === "50-tasks-completed",
      ).progress,
    ).toBe(3);
  });

  it("awards the 50-task milestone only for 50 distinct completion records", () => {
    const history = Array.from({ length: 50 }, (_, i) =>
      completion(`task:${i}`, new Date(2026, 11, 1 + i, 9)),
    );
    expect(newlyEarnedBadges(history)).toContain("50-tasks-completed");
    expect(newlyEarnedBadges([...history, history[0]])).toContain(
      "50-tasks-completed",
    );
    expect(newlyEarnedBadges(history.slice(0, 49))).not.toContain(
      "50-tasks-completed",
    );
  });

  it("tracks completions against tasks scheduled in the current weekly plan", () => {
    const history = [
      completion("prior-sunday", new Date(2026, 11, 27, 9)),
      completion("1", new Date(2026, 11, 28, 9)),
      completion("2:2026-12-29", new Date(2026, 11, 29, 9)),
      completion("unplanned", new Date(2026, 11, 29, 10)),
      completion("next-monday", new Date(2027, 0, 4, 9)),
    ];
    const plannedKeys = ["task:1", "occ:2:2026-12-29", "task:3"];
    const now = new Date(2026, 11, 30, 12);
    expect(weeklyPlanProgress(history, plannedKeys, now)).toEqual({
      target: 3,
      progress: 2,
    });
    expect(newlyEarnedBadges(history, [], false, plannedKeys, now)).not.toContain(
      "weekly-goal-achieved",
    );
    expect(newlyEarnedBadges([
      ...history,
      completion("3", new Date(2026, 11, 30, 9)),
    ], [], false, plannedKeys, now)).toContain(
      "weekly-goal-achieved",
    );
    expect(
      achievementProgress(history, [], now, plannedKeys).find(
        (badge) => badge.id === "weekly-goal-achieved",
      ),
    ).toMatchObject({
      target: 3,
      progress: 2,
    });
  });

  it("keeps badge awards after loading saved state again", () => {
    const defaults = {
      tasks: [],
      hist: [],
      completionHistory: [],
      occurrenceHistory: [],
      earnedBadges: [],
      demoMode: false,
      weekly: {},
      set: {},
    };
    const state = {
      ...defaults,
      earnedBadges: ["consistent-learner"],
      weekly: { week: "2026-12-28", plannedKeys: ["task:1"] },
    };
    saveState(localStorage, state);
    const restored = loadState(localStorage, defaults);
    expect(restored.earnedBadges).toEqual(["consistent-learner"]);
    expect(restored.weekly.plannedKeys).toEqual(["task:1"]);
    expect(newlyEarnedBadges([], restored.earnedBadges)).not.toContain(
      "consistent-learner",
    );
    localStorage.removeItem("sprout.v1");
  });

  it("does not award configured goals or streaks in demo mode", () => {
    const history = Array.from({ length: 7 }, (_, i) =>
      completion(i, new Date(2026, 11, 20 + i, 9)),
    );
    const now = new Date(2026, 11, 26, 12);
    const plannedKeys = ["task:1"];
    expect(newlyEarnedBadges(history, [], true, plannedKeys, now)).toEqual([]);
    const progress = achievementProgress(history, [], now, plannedKeys);
    expect(
      progress.find((badge) => badge.id === "weekly-goal-achieved"),
    ).toMatchObject({
      earned: false,
      progress: 1,
      target: 1,
    });
    expect(
      progress.find((badge) => badge.id === "consistent-learner"),
    ).toMatchObject({
      earned: false,
      progress: 7,
      target: 7,
    });
  });
});
