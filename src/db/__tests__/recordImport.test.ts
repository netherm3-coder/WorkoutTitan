import { changedExport, inPieces, recordEverything, recordTable } from '@/backup/__tests__/recordFixtures';
import { buildBackup, readBackup, serialiseBackup } from '@/backup/format';
import { writeRecordCsv } from '@/backup/recordCsv';
import { RecordFileReader, type RecordFile } from '@/backup/recordFile';
import { buildPedestal, customExercise, lifetimeTotals, PULLUPS, type LegacyWorkout } from '@/domain';
import { makeRecordHistory } from '@/domain/__tests__/recordDataset';
import { entry, resetSequence } from '@/domain/__tests__/support';

import { collectBackupData } from '../backup';
import { deleteBodyWeight, listBodyMeasurements, listBodyWeights, saveBodyMeasurements, saveBodyWeight } from '../body';
import { addEntries, deleteEntry, listEntries, updateEntry } from '../entries';
import { deleteExercise, listDeletedExercises, listExercises, saveExercise } from '../exercises';
import { clearGoal, listGoals, setGoal } from '../goals';
import { loadHistory } from '../history';
import { loadProfile, saveProfile } from '../profile';
import { importRecord, planRecordImport } from '../recordImport';

import { openTestDatabase, type TestDatabase } from './testDatabase';

let db: TestDatabase;

beforeEach(async () => {
  resetSequence();
  db = await openTestDatabase();
});

const fromRecord = (name: string) => `${name} (Record)`;

/** Workouts straight from Record, without a file on the way. */
const straight = (workouts: LegacyWorkout[]): RecordFile => ({ workouts, unreadable: [], extras: null });

/** From the text of either of Record's files to what is read from it. */
function fromFile(text: string): RecordFile {
  const reader = new RecordFileReader();
  for (const piece of inPieces(text, 100_000)) reader.push(piece);
  const reading = reader.finish();
  if (!reading.ok) throw new Error(`not read as a Record file: ${reading.problem}`);
  return reading.file;
}

async function bringIn(database: TestDatabase, file: RecordFile, now = 100) {
  const { plan } = await planRecordImport(database, file, fromRecord);
  await database.withExclusiveTransactionAsync((transaction) => importRecord(transaction, plan, now));
  return plan;
}

/** The table with more rows on top, the way Record lists the newest first. */
const withNewer = (text: string, newer: Parameters<typeof writeRecordCsv>[0]) =>
  `${writeRecordCsv(newer)}\n${text.split('\n').slice(1).join('\n')}`;

const FILE = writeRecordCsv([
  { date: '2026-03-03', exercise: 'Планка', count: '3:30' },
  { date: '2026-03-02', exercise: 'Підтягування', count: '12 (+20 кг)' },
  { date: '2026-03-01', exercise: 'Планка', count: '3:00' },
]);

describe("bringing Record's table in", () => {
  it('changes nothing while it is only being planned', async () => {
    await planRecordImport(db, fromFile(FILE), fromRecord);

    expect(await listEntries(db)).toEqual([]);
    expect(await listExercises(db)).toEqual([]);
  });

  it('adds the entries and the exercises they need', async () => {
    const plan = await bringIn(db, fromFile(FILE));

    expect(plan).toMatchObject({ alreadyHere: 0 });
    expect((await listExercises(db)).map((exercise) => [exercise.name, exercise.kind])).toEqual([['Планка', 'duration']]);
    expect((await loadHistory(db)).entries.map((item) => [item.date, item.exerciseId, item.reps, item.loadKg, item.durationMs])).toEqual([
      ['2026-03-01', 'custom:планка', null, null, 180_000],
      ['2026-03-02', 'pullups', 12, 20, null],
      ['2026-03-03', 'custom:планка', null, null, 210_000],
    ]);
  });

  it('adds nothing when the same file is brought in again', async () => {
    await bringIn(db, fromFile(FILE));
    const before = await listEntries(db);

    const again = await bringIn(db, fromFile(FILE), 200);

    expect(again).toMatchObject({ entries: [], exercises: [], alreadyHere: 3 });
    expect(await listEntries(db)).toEqual(before);
  });

  it('adds only the new rows when Record has been used some more', async () => {
    await bringIn(db, fromFile(FILE));
    const later = withNewer(FILE, [{ date: '2026-03-05', exercise: 'Підтягування', count: '14' }]);

    const plan = await bringIn(db, fromFile(later), 200);

    expect(plan).toMatchObject({ alreadyHere: 3 });
    expect(plan.entries.map((item) => item.date)).toEqual(['2026-03-05']);
    expect(await listEntries(db)).toHaveLength(4);
  });

  it('leaves alone what the person corrected or deleted after the first time', async () => {
    await bringIn(db, fromFile(FILE));
    const [first, second] = await listEntries(db);
    if (!first || !second) throw new Error('expected entries');
    await updateEntry(db, { ...first, note: 'виправлено' }, 2);
    await deleteEntry(db, second.id, 2);

    await bringIn(db, fromFile(FILE), 200);

    const after = await listEntries(db);
    expect(after).toHaveLength(2);
    expect(after.find((item) => item.id === first.id)?.note).toBe('виправлено');
    expect(after.find((item) => item.id === second.id)).toBeUndefined();
  });

  it('does not touch entries made in the app itself', async () => {
    const mine = entry(PULLUPS, '2026-04-01', { reps: 15 });
    await addEntries(db, [mine], 1);

    await bringIn(db, fromFile(FILE));

    expect(await listEntries(db)).toHaveLength(4);
    expect(await listEntries(db)).toContainEqual(mine);
  });

  it('joins old results to an exercise made by hand under the same name', async () => {
    await saveExercise(db, customExercise({ id: 'own:1', name: 'Планка', kind: 'duration', better: 'higher' }), 1);

    await bringIn(db, fromFile(FILE));

    expect((await listExercises(db)).map((exercise) => exercise.id)).toEqual(['own:1']);
    expect((await loadHistory(db)).entries.filter((item) => item.exerciseId === 'own:1')).toHaveLength(2);
  });

  it('keeps a deleted exercise deleted when the file has nothing new for it', async () => {
    await bringIn(db, fromFile(FILE));
    await deleteExercise(db, 'custom:планка', 2);

    await bringIn(db, fromFile(FILE), 200);

    expect(await listDeletedExercises(db)).toEqual([expect.objectContaining({ entries: 2 })]);
    expect((await loadHistory(db)).entries).toHaveLength(1);
  });

  it('brings a deleted exercise back with its old entries when the file has new rows for it', async () => {
    await bringIn(db, fromFile(FILE));
    await deleteExercise(db, 'custom:планка', 2);
    const later = withNewer(FILE, [{ date: '2026-03-06', exercise: 'Планка', count: '4:00' }]);

    await bringIn(db, fromFile(later), 200);

    expect(await listDeletedExercises(db)).toEqual([]);
    expect((await loadHistory(db)).entries.filter((item) => item.exerciseId === 'custom:планка')).toHaveLength(3);
  });

  it('adds all of it or none of it', async () => {
    const { plan } = await planRecordImport(db, fromFile(FILE), fromRecord);
    const broken = { ...plan, entries: [...plan.entries, { ...plan.entries[0], id: plan.entries[1]?.id }] } as typeof plan;

    await expect(db.withExclusiveTransactionAsync((transaction) => importRecord(transaction, broken, 1))).rejects.toThrow();

    expect(await listEntries(db)).toEqual([]);
    expect(await listExercises(db)).toEqual([]);
  });

  it('gives the same records and totals through the file as straight from Record', async () => {
    const original = makeRecordHistory(2026, 400);
    const direct = await openTestDatabase();
    await bringIn(direct, straight(original));

    // The table drops the ids, the links and the time of day. None of them may change a number.
    await bringIn(db, fromFile(writeRecordCsv(original)));

    const viaFile = await loadHistory(db);
    const asIs = await loadHistory(direct);
    const records = (history: typeof viaFile) =>
      [...buildPedestal(history)].map(([discipline, record]) => [discipline, record.entry.date, record.score, record.peak]).sort();

    expect(viaFile.entries).toHaveLength(400);
    expect(lifetimeTotals(viaFile)).toEqual(lifetimeTotals(asIs));
    expect(records(viaFile)).toEqual(records(asIs));
  });
});

/** What the phone holds, as a backup would have it. */
const contents = (database: TestDatabase) => collectBackupData(database);

describe('bringing the full file of Record in', () => {
  it('adds the results, the body, the goals and the profile', async () => {
    const { plan, skipped } = await planRecordImport(db, fromFile(recordEverything()), fromRecord);
    await db.withExclusiveTransactionAsync((transaction) => importRecord(transaction, plan, 100));

    // One of the twenty has no day.
    expect(skipped).toHaveLength(1);
    expect(await listEntries(db)).toHaveLength(19);
    expect(await listBodyWeights(db)).toEqual([
      { date: '2026-05-10', kg: 82 },
      { date: '2026-06-10', kg: 81.2 },
      { date: '2026-11-01', kg: 80.5 },
      { date: '2026-12-20', kg: 79.1 },
    ]);
    expect(await listBodyMeasurements(db)).toHaveLength(6);
    expect(await listGoals(db)).toEqual(
      new Map([
        ['custom:марш-кидок@30000', 7_800_000],
        ['pullups', 20],
        ['run@10000', 3_000_000],
        ['run@5000', 1_380_000],
      ]),
    );
    expect(await loadProfile(db)).toEqual({
      heightCm: 181,
      trainingSince: '2023-01-21',
      soberSince: '2023-08-24',
      smokeFreeSince: '2024-08-24',
    });
  });

  it('keeps the notes, the links and the moment a result was written', async () => {
    await bringIn(db, fromFile(recordEverything()));

    const entries = await listEntries(db);
    expect(entries.find((item) => item.id === '0AbPullupsPlain01')).toMatchObject({
      reps: 15,
      note: 'після наряду, "легко"',
      videoUrl: 'https://youtu.be/abc?t=1&x=2',
      createdAt: Date.parse('2026-12-20T08:00:00+02:00'),
    });
  });

  it('adds nothing the second time', async () => {
    await bringIn(db, fromFile(recordEverything()));
    const before = await contents(db);

    const again = await bringIn(db, fromFile(recordEverything()), 200);

    expect(again).toMatchObject({ entries: [], exercises: [], weights: [], measurements: [], goals: [], profile: {}, alreadyHere: 19 });
    expect(await contents(db)).toEqual(before);
  });

  it.each([
    ['the table first, the full file later', recordTable, recordEverything],
    ['the full file first, the table later', recordEverything, recordTable],
  ])('does not repeat a result that came with the other file: %s', async (_, first, second) => {
    await bringIn(db, fromFile(first()));
    const plan = await bringIn(db, fromFile(second()), 200);

    expect(plan).toMatchObject({ entries: [], alreadyHere: 19 });
    expect(await listEntries(db)).toHaveLength(19);
  });

  it('changes nothing the person has on the phone', async () => {
    await saveBodyWeight(db, { date: '2026-05-10', kg: 90 }, 1);
    await saveBodyMeasurements(db, '2026-05-10', { waist: 95 }, 1);
    await setGoal(db, 'pullups', 30, 1);
    await saveProfile(db, { heightCm: 179, soberSince: '2024-01-01' }, 1);

    await bringIn(db, fromFile(recordEverything()));

    expect(await listBodyWeights(db)).toContainEqual({ date: '2026-05-10', kg: 90 });
    expect(await listBodyMeasurements(db)).toContainEqual({ date: '2026-05-10', part: 'waist', cm: 95 });
    expect(await listBodyMeasurements(db)).toContainEqual({ date: '2026-05-10', part: 'neck', cm: 39 });
    expect((await listGoals(db)).get('pullups')).toBe(30);
    expect(await loadProfile(db)).toEqual({
      heightCm: 179,
      trainingSince: '2023-01-21',
      soberSince: '2024-01-01',
      smokeFreeSince: '2024-08-24',
    });
  });

  it('leaves deleted what the person deleted', async () => {
    await bringIn(db, fromFile(recordEverything()));
    await deleteBodyWeight(db, '2026-05-10', 2);
    await saveBodyMeasurements(db, '2026-05-10', { waist: null }, 2);
    await clearGoal(db, 'pullups', 2);
    await saveProfile(db, { soberSince: null }, 2);
    await deleteEntry(db, '0AbPullupsPlain01', 2);
    const before = await contents(db);

    await bringIn(db, fromFile(recordEverything()), 200);

    expect(await contents(db)).toEqual(before);
  });

  it('reads an own exercise the way it was read before, though Record has other results in it by now', async () => {
    await bringIn(db, fromFile(changedExport((file) => (file.collections.workouts = { a: { exercise: 'Плавання', date: '2026-07-07', count: '50' } }))));

    await bringIn(
      db,
      fromFile(
        changedExport((file) => {
          file.collections.workouts = Object.fromEntries(
            ['50', '0:41', '0:40', '0:39'].map((count, index) => ['abcd'[index], { exercise: 'Плавання', date: `2026-07-0${7 + index % 3}`, count }]),
          );
        }),
      ),
      200,
    );

    // The exercise measures a number; three times cannot become its numbers, so they stay words.
    expect((await listExercises(db)).map((exercise) => exercise.kind)).toEqual(['count']);
    expect((await listEntries(db)).map((item) => [item.value, item.text]).sort()).toEqual([
      [null, '0:39'],
      [null, '0:40'],
      [null, '0:41'],
      [50, null],
    ]);
  });

  it('leaves a phone whose backup can be read back whole', async () => {
    await bringIn(db, fromFile(recordEverything()));
    // And what Record's form never wrote but a person could have typed long ago.
    const odd = ['багато', '0', '12+10+8', '-5', '0:00'].flatMap((count, index) =>
      ['Підтягування', 'Біг', 'Жим лежачи', 'Планка', 'Плавання'].map((exercise) => ({
        id: `${exercise}${index}`,
        date: '2026-01-02',
        exercise,
        count,
      })),
    );
    await bringIn(db, straight(odd), 200);
    const data = await contents(db);

    const reading = readBackup(serialiseBackup(buildBackup(data, new Date('2026-12-28T07:00:00Z'), '1.0.0')));

    expect(data.entries).toHaveLength(19 + 25);
    expect(reading).toMatchObject({ ok: true, backup: data });
  });
});
