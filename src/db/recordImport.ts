import type { RecordFile } from '@/backup/recordFile';
import { fitRecordImport, measuredKey, type RecordImport } from '@/backup/recordImport';
import { convertLegacyWorkouts, type SkippedWorkout } from '@/domain';

import { saveBodyMeasurements, saveBodyWeight } from './body';
import { addEntries, listEveryEntry } from './entries';
import { listDeletedExercises, listExercises, saveExercise } from './exercises';
import { setGoal } from './goals';
import { newId } from './ids';
import { saveProfile } from './profile';
import type { Database } from './types';

/** What bringing a file in would add, and the results in it that cannot be brought at all. */
export type PlannedRecordImport = { plan: RecordImport; skipped: SkippedWorkout[] };

/**
 * Works out what bringing Record's file in would add. Changes nothing.
 *
 * What was deleted counts as known everywhere: what the person deleted stays deleted.
 */
export async function planRecordImport(
  db: Database,
  file: RecordFile,
  nameFromRecord: (name: string) => string,
): Promise<PlannedRecordImport> {
  const [ownExercises, deleted, entries, weighed, measured, goals, profile] = await Promise.all([
    listExercises(db),
    listDeletedExercises(db),
    listEveryEntry(db),
    db.getAllAsync<{ date: string }>('SELECT date FROM body_weights', []),
    db.getAllAsync<{ date: string; part: string }>('SELECT date, part FROM body_measurements', []),
    db.getAllAsync<{ discipline: string }>('SELECT discipline FROM goals', []),
    db.getAllAsync<{ key: string }>('SELECT key FROM profile', []),
  ]);
  const deletedExercises = deleted.map((item) => item.exercise);

  const conversion = convertLegacyWorkouts(file.workouts, {
    newId: () => newId(Date.now()),
    kinds: new Map([...ownExercises, ...deletedExercises].map((exercise) => [exercise.id, exercise.kind])),
  });
  const plan = fitRecordImport(
    conversion,
    file.extras,
    {
      ownExercises,
      deletedExercises,
      entries,
      weighedDays: new Set(weighed.map((row) => row.date)),
      measured: new Set(measured.map(measuredKey)),
      goals: new Set(goals.map((row) => row.discipline)),
      profile: new Set(profile.map((row) => row.key)),
    },
    nameFromRecord,
  );
  return { plan, skipped: conversion.skipped };
}

/** Adds what `planRecordImport` found. Call inside a transaction. */
export async function importRecord(db: Database, plan: RecordImport, now: number): Promise<void> {
  for (const exercise of plan.exercises) {
    await saveExercise(db, exercise, now);
  }
  await addEntries(db, plan.entries, now);

  for (const record of plan.weights) {
    await saveBodyWeight(db, record, now);
  }
  for (const { date, part, cm } of plan.measurements) {
    await saveBodyMeasurements(db, date, { [part]: cm }, now);
  }
  for (const { discipline, target } of plan.goals) {
    await setGoal(db, discipline, target, now);
  }
  await saveProfile(db, plan.profile, now);
}
