import { RecordExportReader, type RecordExport } from '../recordExport';

import { changedExport, inPieces, recordEverything } from './recordFixtures';

function read(text: string, size?: number) {
  const reader = new RecordExportReader();
  for (const piece of inPieces(text, size)) {
    if (!reader.push(piece)) break;
  }
  return reader.finish();
}

function dataOf(text: string, size?: number): RecordExport {
  const reading = read(text, size);
  if (!reading.ok) throw new Error(`refused: ${reading.problem}`);
  return reading.data;
}

describe('the file of "Вивантажити все", written by Record itself', () => {
  it('gives every result with its note, its links and the moment it was written', () => {
    const { workouts } = dataOf(recordEverything());

    expect(workouts).toHaveLength(20);
    expect(workouts[0]).toEqual({
      id: '0AbPullupsPlain01',
      exercise: 'Підтягування',
      count: '15',
      date: '2026-12-20',
      note: 'після наряду, "легко"',
      videoUrl: 'https://youtu.be/abc?t=1&x=2',
      resultUrl: '',
      createdAt: Date.parse('2026-12-20T08:00:00+02:00'),
    });
    expect(workouts.find((workout) => workout.id === '5AbRunNew00000006')?.resultUrl).toBe('https://results.example/5km');
  });

  it('reads what old versions of Record left behind: no time, a database timestamp, a number for a result', () => {
    const { workouts } = dataOf(recordEverything());
    const byId = (id: string) => workouts.find((workout) => workout.id === id);

    expect(byId('7AbRunOld00000008')).toMatchObject({ exercise: 'Біг', count: '5 км (25:00)', createdAt: null });
    expect(byId('hAbStamp000000018')?.createdAt).toBe(Date.parse('2026-02-02T07:00:00+02:00'));
    expect(byId('iAbNumber00000019')).toMatchObject({ count: '14', note: '', videoUrl: '' });
  });

  it('gives one weight a day, the one saved last, also when it was saved as text', () => {
    expect(dataOf(recordEverything()).extras.weights).toEqual([
      { date: '2026-05-10', kg: 82 },
      { date: '2026-06-10', kg: 81.2 },
      { date: '2026-11-01', kg: 80.5 },
      { date: '2026-12-20', kg: 79.1 },
    ]);
  });

  it('gives the measurements, nested or not, without zeros and without what Record had copied itself', () => {
    const { measurements, copiedMeasurements } = dataOf(recordEverything()).extras;

    expect(measurements).toEqual([
      { date: '2026-05-10', part: 'neck', cm: 39 },
      { date: '2026-05-10', part: 'chest', cm: 101 },
      { date: '2026-05-10', part: 'waist', cm: 88 },
      // The neck and the chest of June are the numbers of May, filled in by the form.
      { date: '2026-06-10', part: 'waist', cm: 87 },
      // By December the form was left empty, so the same chest is a new measurement.
      { date: '2026-12-20', part: 'chest', cm: 101 },
      { date: '2026-12-20', part: 'waist', cm: 84 },
    ]);
    expect(copiedMeasurements).toBe(2);
  });

  it('gives the height, the days of the counters, the goals and how many photos there are', () => {
    expect(dataOf(recordEverything()).extras).toMatchObject({
      heightCm: 181,
      trainingSince: '2023-01-21',
      soberSince: '2023-08-24',
      smokeFreeSince: '2024-08-24',
      photoLinks: 2,
    });
    expect(dataOf(recordEverything()).extras.goals).toEqual(
      expect.arrayContaining([
        { exercise: 'Підтягування', value: 20 },
        { exercise: 'Біг 5 км', value: 1380 },
      ]),
    );
  });

  it.each([1, 7, 64, 100_000])('reads the same in pieces of %s bytes', (size) => {
    expect(dataOf(recordEverything(), size)).toEqual(dataOf(recordEverything()));
  });

  it('takes nothing from the parts that are not sport', () => {
    const everything = JSON.stringify(dataOf(recordEverything()));

    for (const alien of ['Банка', 'не для цього застосунку', 'теж не для нього', 'privateValue', 'base64']) {
      expect(recordEverything()).toContain(alien);
      expect(everything).not.toContain(alien);
    }
  });
});

describe('where the full file says the same thing twice, or says it badly', () => {
  it('takes the public days of the counters when there are no private ones', () => {
    const { extras } = dataOf(
      changedExport((file) => {
        file.collections.private_settings = {};
        file.collections.stats.profile.sober = { alcohol: '2022-01-01', smoking: '2022-02-02' };
      }),
    );

    expect(extras).toMatchObject({ soberSince: '2022-01-01', smokeFreeSince: '2022-02-02' });
  });

  it('has no days and no height when Record has none', () => {
    const { extras } = dataOf(
      changedExport((file) => {
        file.collections.private_settings = {};
        file.collections.stats = {};
        file.collections.weight = {};
        file.local = {};
      }),
    );

    expect(extras).toMatchObject({
      heightCm: null,
      trainingSince: null,
      soberSince: null,
      smokeFreeSince: null,
      weights: [],
      measurements: [],
    });
  });

  it('takes the height kept by the browser when no weigh-in has one', () => {
    const { extras } = dataOf(
      changedExport((file) => {
        for (const document of Object.values<Record<string, unknown>>(file.collections.weight)) delete document.height;
      }),
    );

    expect(extras.heightCm).toBe(180);
  });

  it.each([3, 1810, 'не знаю'])('does not take %s for a height', (height) => {
    const { extras } = dataOf(
      changedExport((file) => {
        file.local.userHeight = String(height);
        file.collections.weight = { a: { date: '2026-12-01', weight: 80, height } };
      }),
    );

    expect(extras.heightCm).toBeNull();
  });

  it('passes over documents of another shape', () => {
    const { workouts, extras } = dataOf(
      changedExport((file) => {
        file.collections.workouts = { a: null, b: 'oops', c: {} };
        file.collections.weight = { a: { date: '31.12.2026', weight: 80 }, b: { date: '2026-12-01', weight: -5 }, c: [] };
        file.collections.goals = { 'Бруси': { value: 0 }, 'Відтискання': 5 };
        file.collections.photos = [];
        file.collections.stats = null;
      }),
    );

    expect(workouts).toEqual([
      { id: 'c', exercise: '', count: '', date: '', note: '', videoUrl: '', resultUrl: '', createdAt: null },
    ]);
    expect(extras).toMatchObject({ weights: [], goals: [], photoLinks: 0, trainingSince: null });
  });
});

describe('a file that is not a whole export', () => {
  it.each([
    ['other JSON', '{"name":"package","version":"1.0.0"}'],
    ['an empty object', '{}'],
    ['a list', '[1,2]'],
    ['not JSON', 'щось інше'],
    ['nothing', ''],
  ])('is told apart when it is %s', (_, text) => {
    expect(read(text)).toEqual({ ok: false, problem: 'notRecordFile' });
  });

  it("is named when it is this app's own backup", () => {
    expect(read('{"format":"record-backup","version":1,"entries":[]}')).toEqual({ ok: false, problem: 'ownBackup' });
  });

  it('is refused when a newer Record made it', () => {
    expect(read(changedExport((file) => (file.version = 2)))).toEqual({ ok: false, problem: 'newerVersion' });
  });

  it('is refused when it stops before its end, wherever that is', () => {
    const text = recordEverything();
    for (const share of [0.02, 0.3, 0.6, 0.9, 0.999]) {
      expect(read(text.slice(0, Math.floor(text.length * share)))).toEqual({ ok: false, problem: 'cutOff' });
    }
  });

  it('is refused when Record did not finish it', () => {
    expect(read(changedExport((file) => delete file.complete))).toEqual({ ok: false, problem: 'cutOff' });
  });

  it('is not read on once it turns out to be the wrong one', () => {
    const reader = new RecordExportReader();
    const [first = new Uint8Array()] = inPieces('{"format":"record-backup","version":1,"entries":[]}');

    expect(reader.push(first)).toBe(false);
    expect(reader.push(new Uint8Array([0x7b]))).toBe(false);
    expect(reader.finish()).toEqual({ ok: false, problem: 'ownBackup' });
  });
});
