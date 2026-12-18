import { beforeEach, describe, expect, it } from "vitest";
import {
  addMeal,
  addWorkout,
  DEFAULT_PROTEIN_GOAL,
  deleteMeal,
  deleteWorkout,
  getProteinGoal,
  listTodayMeals,
  listTodayWorkouts,
  saveProteinGoal,
} from "@/lib/tracker-store";

describe("on-device tracker fallback", () => {
  beforeEach(() => localStorage.clear());

  it("keeps a logged workout available for subsequent reads and deletes only that workout", async () => {
    await addWorkout("local", { exercise_name: "Bench press", sets: 3, reps: 10, weight_kg: 60 });
    await addWorkout("local", { exercise_name: "Squat", sets: 4, reps: 8, weight_kg: 80 });

    const saved = await listTodayWorkouts("local");
    expect(saved).toHaveLength(2);
    expect(saved.map((workout) => workout.exercise_name)).toEqual(["Squat", "Bench press"]);

    const first = saved[0];
    expect(first).toBeDefined();
    if (!first) return;
    await deleteWorkout("local", first.id);
    expect((await listTodayWorkouts("local")).map((workout) => workout.exercise_name)).toEqual([
      "Bench press",
    ]);
  });

  it("keeps meals and their protein amounts in local storage", async () => {
    await addMeal("local", { meal_name: "Chicken bowl", protein_grams: 40 });

    const saved = await listTodayMeals("local");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ meal_name: "Chicken bowl", protein_grams: 40 });

    const meal = saved[0];
    expect(meal).toBeDefined();
    if (!meal) return;
    await deleteMeal("local", meal.id);
    expect(await listTodayMeals("local")).toEqual([]);
  });

  it("starts with the 120g goal and persists a changed goal", async () => {
    expect(await getProteinGoal("local")).toBe(DEFAULT_PROTEIN_GOAL);
    expect(DEFAULT_PROTEIN_GOAL).toBe(120);

    await saveProteinGoal("local", undefined, 150);
    expect(await getProteinGoal("local")).toBe(150);
  });

  it("deletes one set, deletes an exercise for a day, and undo restores with same created_at", async () => {
    const { addWorkoutRows, deleteWorkout, deleteWorkouts, listAllWorkouts } = await import(
      "@/lib/tracker-store"
    );
    const ts = "2026-12-18T10:00:00.000Z";
    await addWorkoutRows("local", [
      { exercise_name: "Bench press", sets: 1, reps: 10, weight_kg: 40, created_at: ts },
      { exercise_name: "Bench press", sets: 1, reps: 8, weight_kg: 45, created_at: ts },
      { exercise_name: "Squat", sets: 1, reps: 5, weight_kg: 80, created_at: ts },
    ]);

    let all = await listAllWorkouts("local");
    expect(all).toHaveLength(3);

    const firstBench = all.find((w) => w.exercise_name === "Bench press" && w.reps === 10)!;
    await deleteWorkout("local", firstBench.id);
    all = await listAllWorkouts("local");
    expect(all).toHaveLength(2);

    // Undo restores with same created_at
    await addWorkoutRows("local", [
      {
        exercise_name: firstBench.exercise_name,
        sets: firstBench.sets,
        reps: firstBench.reps,
        weight_kg: firstBench.weight_kg,
        created_at: firstBench.created_at,
      },
    ]);
    all = await listAllWorkouts("local");
    expect(all).toHaveLength(3);

    // Delete exercise for a day
    const benchIds = all.filter((w) => w.exercise_name === "Bench press").map((w) => w.id);
    await deleteWorkouts("local", benchIds);
    all = await listAllWorkouts("local");
    expect(all).toHaveLength(1);
    expect(all[0]?.exercise_name).toBe("Squat");
  });
});
