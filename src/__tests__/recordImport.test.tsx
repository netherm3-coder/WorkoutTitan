import { act, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';

import { writeRecordCsv } from '@/backup';
import { inPieces, recordEverything, recordTable } from '@/backup/__tests__/recordFixtures';
import { pickInPieces } from '@/backup/files';
import { addEntries, listBodyWeights, listEntries, listExercises, loadHistory, loadProfile, type Connection } from '@/db';
import { openTestDatabase } from '@/db/__tests__/testDatabase';
import { openRecordDatabase } from '@/db/open';
import { PULLUPS } from '@/domain';
import { makeRecordHistory } from '@/domain/__tests__/recordDataset';
import { entry, resetSequence } from '@/domain/__tests__/support';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('@/backup/files', () => ({ pickInPieces: jest.fn(), pickTextFile: jest.fn(), shareTextFile: jest.fn() }));

const open = jest.mocked(openRecordDatabase);
const pick = jest.mocked(pickInPieces);

async function startApp(initialUrl: string, seed?: (db: Connection) => Promise<void>) {
  const db = await openTestDatabase();
  await seed?.(db);
  open.mockResolvedValueOnce(db);

  const app = await renderRouter('src/app', { initialUrl });
  await screen.findAllByRole('header');
  return { app, db, user: userEvent.setup() };
}

const FILE = writeRecordCsv([
  { date: '2026-03-05', exercise: 'Підтягування', count: 'багато' },
  { date: '2026-03-04', exercise: 'Жим лежачи', count: '100 кг' },
  { date: '2026-03-03', exercise: 'Планка', count: '3:30' },
  { date: '2026-03-02', exercise: 'Підтягування', count: '12 (+20 кг)' },
  { date: '2026-03-01', exercise: 'Планка', count: '3:00' },
  { date: '', exercise: 'Бруси', count: '20' },
]);

/** What the system's file picker will hand over next, in pieces as it does. */
const choose = (text: string, name = 'records_2026-12-28.csv') =>
  pick.mockImplementationOnce(async (take) => {
    for (const piece of inPieces(text, 4096)) {
      if (!take(piece)) break;
    }
    return name;
  });

beforeEach(() => {
  resetSequence();
  const locales = [{ languageCode: 'en', regionCode: 'US' }] as unknown as ReturnType<typeof getLocales>;
  jest.mocked(getLocales).mockReturnValue(locales);
  pick.mockReset().mockResolvedValue(null);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('bringing entries over from Record', () => {
  it('is reached from settings and says what to do in Record', async () => {
    const { user } = await startApp('/settings');

    await user.press(screen.getByRole('link', { name: 'Bring over from Record' }));

    expect(await screen.findByRole('header', { name: 'Bring over from Record' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'In the web app Record, open "Налаштування" and press "Вивантажити все", then "Зібрати файл" and "Зберегти файл".',
      ),
    ).toBeOnTheScreen();
  });

  it('shows what was found in the file and changes nothing until asked', async () => {
    choose(FILE);
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('File "records_2026-12-28.csv"')).toBeOnTheScreen();
    expect(screen.getByText('Results in the file: 6')).toBeOnTheScreen();
    expect(screen.getByText('New entries: 5')).toBeOnTheScreen();
    expect(screen.queryByText(/Already on the phone/)).not.toBeOnTheScreen();
    // A table has results only.
    expect(screen.queryByText(/^Weigh-ins/)).not.toBeOnTheScreen();
    expect(screen.getByText('New exercises of your own: 1')).toBeOnTheScreen();
    // Held, not raced: a longer plank is the better one, unlike in Record.
    expect(screen.getByText('Планка: Time, more is better')).toBeOnTheScreen();
    expect(screen.getByText('The name and which way is better can be changed later in "Your exercises".')).toBeOnTheScreen();
    expect(screen.getByText('Will stay as text, because no numbers could be read: 1')).toBeOnTheScreen();
    expect(screen.getByText('For example, Підтягування: "багато"')).toBeOnTheScreen();
    expect(screen.getByText('A bench press with a weight only, taken as one rep: 1')).toBeOnTheScreen();
    expect(screen.queryByText(/A shuttle run without a scheme/)).not.toBeOnTheScreen();
    expect(screen.getByText('No date or no result, so not brought over: 1')).toBeOnTheScreen();
    expect(await listEntries(db)).toEqual([]);
  });

  it('brings the entries over once asked, and the rest of the app sees them', async () => {
    choose(FILE);
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Bring it over' }));

    expect(await screen.findByText('Done. Entries added: 5. On the phone now: 5')).toBeOnTheScreen();
    expect((await listExercises(db)).map((exercise) => exercise.name)).toEqual(['Планка']);
    expect((await loadHistory(db)).entries.map((item) => [item.date, item.exerciseId])).toEqual([
      ['2026-03-01', 'custom:планка'],
      ['2026-03-02', 'pullups'],
      ['2026-03-03', 'custom:планка'],
      ['2026-03-04', 'benchPress'],
      ['2026-03-05', 'pullups'],
    ]);

    await user.press(screen.getByRole('button', { name: 'Back' }));
    await user.press(await screen.findByRole('tab', { name: 'Workouts' }));
    expect((await screen.findAllByText('Планка')).length).toBeGreaterThan(0);
  });

  it('offers nothing to bring when the file was brought over before', async () => {
    choose(FILE);
    choose(FILE);
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Bring it over' }));
    await screen.findByText(/Done\./);
    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('Already on the phone: 5')).toBeOnTheScreen();
    expect(screen.getByText('New entries: 0')).toBeOnTheScreen();
    expect(screen.getByText('There is nothing new in the file.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Bring it over' })).not.toBeOnTheScreen();
    expect(await listEntries(db)).toHaveLength(5);
  });

  it('leaves the entries made in the app alone', async () => {
    choose(FILE);
    const mine = entry(PULLUPS, '2026-04-01', { reps: 15 });
    const { db, user } = await startApp('/record-import', (database) => addEntries(database, [mine], 1));

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Bring it over' }));

    expect(await screen.findByText('Done. Entries added: 5. On the phone now: 6')).toBeOnTheScreen();
    expect(await listEntries(db)).toContainEqual(mine);
  });

  it('brings over a whole history of 400 rows', async () => {
    choose(writeRecordCsv(makeRecordHistory(2026, 400)));
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    expect(await screen.findByText('New entries: 400')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Bring it over' }));

    expect(await screen.findByText('Done. Entries added: 400. On the phone now: 400')).toBeOnTheScreen();
    expect(await listEntries(db)).toHaveLength(400);
  });

  it('adds nothing when the person changes their mind', async () => {
    choose(FILE);
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Do not bring over' }));

    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeOnTheScreen();
    expect(await listEntries(db)).toEqual([]);
  });

  it('counts the lines it could not make out and names them', async () => {
    choose(`${FILE}\nщось не те\n"2026-03-09","Бруси"\n`);
    const { user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('Lines that could not be made out: 2 (numbers: 8, 9)')).toBeOnTheScreen();
  });

  it.each([
    ['a backup of this app', '{"format":"record-backup","version":1}', 'This is a backup of this app. It goes in on the screen "Backup".'],
    ['some other table', 'Name,Age\nAnna,30\n', 'This is not a file from Record. It takes the one that "Вивантажити все" saves.'],
    [
      'a file that was cut off',
      recordEverything().slice(0, 3000),
      'The file is cut off or damaged, so nothing was taken from it. Make it in Record once more.',
    ],
    [
      'a file of a newer Record',
      recordEverything().replace('"version":1', '"version":2'),
      'This file was made by a newer Record than this app knows. Update the app and try again.',
    ],
  ])('refuses %s and says what is wrong', async (_, text, message) => {
    choose(text, 'file');
    const { user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Bring it over' })).not.toBeOnTheScreen();
  });

  it('says so when the file cannot be read at all', async () => {
    pick.mockRejectedValueOnce(new Error('permission denied'));
    const { user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('Could not read the file.')).toBeOnTheScreen();
  });

  it('leaves the phone as it was when bringing over fails', async () => {
    choose(FILE);
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    const bring = await screen.findByRole('button', { name: 'Bring it over' });
    jest.spyOn(db, 'withExclusiveTransactionAsync').mockRejectedValueOnce(new Error('disk full'));
    await user.press(bring);

    expect(await screen.findByText('Could not bring them over. Nothing on the phone has changed.')).toBeOnTheScreen();
    expect(await listEntries(db)).toEqual([]);
  });
});

describe('bringing the full file of Record over', () => {
  it('says what it has beside the results, and brings all of it', async () => {
    choose(recordEverything(), 'kimnata-rekordiv-2026-12-28.json');
    const { db, user } = await startApp('/record-import');

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('Results in the file: 20')).toBeOnTheScreen();
    for (const line of [
      'New entries: 19',
      'No date or no result, so not brought over: 1',
      'Weigh-ins: 4, of them new: 4',
      'Measurements: 6, of them new: 6',
      'Without the repeats Record itself had filled in from the time before: 2',
      'Height, cm: 181',
      'Training started: 21 January 2023',
      'First day without alcohol: 24 August 2023',
      'First day without smoking: 24 August 2024',
      'New goals: 4',
      'Goals to be set here again: Жим лежачи. In Record their numbers mean something else, or the exercise has no results.',
      'Progress photos are not brought over (2): in Record they are links to Google Drive. Add them here from the gallery.',
    ]) {
      expect(screen.getByText(line)).toBeOnTheScreen();
    }
    expect(await listEntries(db)).toEqual([]);

    await user.press(screen.getByRole('button', { name: 'Bring it over' }));

    expect(await screen.findByText('Done. Entries added: 19. On the phone now: 19')).toBeOnTheScreen();
    expect(screen.getByText('Also added: weigh-ins 4, measurements 6, goals 4')).toBeOnTheScreen();
    expect(await listBodyWeights(db)).toHaveLength(4);
    expect(await loadProfile(db)).toMatchObject({ heightCm: 181, smokeFreeSince: '2024-08-24' });
  });

  it('shows the height it brought on the body screen that was already open', async () => {
    choose(recordEverything(), 'kimnata-rekordiv-2026-12-28.json');
    const { db, user } = await startApp('/body');
    expect(screen.getByLabelText('Height, cm')).toHaveDisplayValue('');

    await user.press(screen.getByRole('tab', { name: 'Settings' }));
    await user.press(await screen.findByRole('link', { name: 'Bring over from Record' }));
    await user.press(await screen.findByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Bring it over' }));
    await screen.findByText('Done. Entries added: 19. On the phone now: 19');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    await user.press(await screen.findByRole('tab', { name: 'Body' }));

    expect(await screen.findByLabelText('Height, cm')).toHaveDisplayValue('181');
    // Saving the untouched field must not lose it, as it did when the field was still empty.
    await user.press(screen.getByRole('button', { name: 'Save height' }));
    expect(await loadProfile(db)).toMatchObject({ heightCm: 181 });
  });

  it('brings the body and the goals even when the table brought every result before', async () => {
    choose(recordTable());
    const { db, user } = await startApp('/record-import');
    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    await user.press(await screen.findByRole('button', { name: 'Bring it over' }));
    await screen.findByText('Done. Entries added: 19. On the phone now: 19');

    choose(recordEverything(), 'kimnata-rekordiv-2026-12-28.json');
    await user.press(screen.getByRole('button', { name: 'Choose a file' }));

    expect(await screen.findByText('New entries: 0')).toBeOnTheScreen();
    expect(screen.getByText('Already on the phone: 19')).toBeOnTheScreen();
    expect(screen.getByText('Weigh-ins: 4, of them new: 4')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Bring it over' }));

    expect(await screen.findByText('Done. Entries added: 0. On the phone now: 19')).toBeOnTheScreen();
    expect(await listBodyWeights(db)).toHaveLength(4);
  });

  it('shows how much of a big file is read, and stops reading for a screen that is gone', async () => {
    const steps: (() => void)[] = [];
    let taken = 0;
    pick.mockImplementationOnce(async (take, onProgress) => {
      const pieces = inPieces(recordEverything(), 1500);
      for (const [index, piece] of pieces.entries()) {
        await new Promise<void>((resolve) => steps.push(resolve));
        if (!take(piece)) break;
        taken += 1;
        onProgress?.((index + 1) / pieces.length);
      }
      return 'big.json';
    });
    const { user } = await startApp('/record-import');
    const next = () => act(async () => steps.shift()?.());

    await user.press(screen.getByRole('button', { name: 'Choose a file' }));
    expect(screen.getByRole('button', { name: 'Reading the file… 0%' })).toBeDisabled();
    await next();
    expect(screen.getByRole('button', { name: /^Reading the file… (1|2)\d%$/ })).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Back' }));
    await next();
    await next();

    expect(taken).toBe(1);
    expect(steps).toEqual([]);
  });
});
