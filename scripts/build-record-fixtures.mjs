/**
 * Makes the sample files of the import tests with Record's own code, so that the reader is
 * checked against what Record really writes and not against a guess about it.
 *
 *     node scripts/build-record-fixtures.mjs <folder with a checkout of netherm3-coder/-record>
 *
 * It runs the two exports of Record, `buildExport` of full_export.js ("Вивантажити все") and
 * `exportRecordsToCSV` of achievements.js ("Експорт рекордів"), over a small made-up database, with
 * stand-ins for the browser and for Firestore. Run it again when either of them changes there.
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const record = process.argv[2];
if (!record) {
  console.error('Say where the checkout of Record is: node scripts/build-record-fixtures.mjs ../-record');
  process.exit(1);
}
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'backup', '__tests__', 'fixtures');

const at = (day, hour = 8, minute = 0) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+02:00`);
/** A moment the way Firestore hands it over. */
const timestamp = (ms) => ({ toMillis: () => ms });

const workout = (exercise, count, date, more = {}) => ({ exercise, date, count, note: '', videoUrl: '', resultUrl: '', createdAt: at(date), ...more });

// Everything Record's forms can write, and what older versions of it left behind. Made up.
const DATABASE = {
  workouts: {
    '0AbPullupsPlain01': workout('Підтягування', '15', '2026-12-20', { note: 'після наряду, "легко"', videoUrl: 'https://youtu.be/abc?t=1&x=2' }),
    '1AbPullupsBelt002': workout('Підтягування', '8 (+20 кг)', '2026-12-18', { createdAt: at('2026-12-18', 23, 40) }),
    '2AbPullupsTimed03': workout('Підтягування', '12 (+16 кг) (0:41)', '2026-11-30'),
    '3AbPushups0000004': workout('Відтискання', '60 (1:30)', '2026-12-01'),
    '4AbDips0000000005': workout('Бруси', '20', '2026-12-02'),
    '5AbRunNew00000006': workout('Біг 5 км', '24:30 (5 км)', '2026-12-05', { resultUrl: 'https://results.example/5km' }),
    '6AbRunShort000007': workout('Біг 3 км', '12:40', '2026-03-02'),
    '7AbRunOld00000008': { exercise: 'Біг', date: '2026-03-01', count: '5 км (25:00)', note: '', videoUrl: '' },
    '8AbSprint00000009': workout('Спринт 100 м', '13.5 с (100 м)', '2026-06-10'),
    '9AbShuttleNew0010': workout('Човниковий біг 4×9м', '0:09.80 (4×9м)', '2026-10-10'),
    'aAbShuttleOld0011': { exercise: 'Човниковий біг', date: '2026-03-05', count: '10х10 м (24.5 с)' },
    'bAbBench000000012': workout('Жим лежачи', '5 (+90 кг)', '2026-11-12'),
    'cAbMarch000000013': workout('Марш-кидок 30 км', '2:15:50', '2026-09-20'),
    'dAbPlank000000014': workout('Планка', '3:30', '2026-08-01'),
    'eAbSwim0000000015': workout('Плавання', '50 (0:41.2)', '2026-07-07'),
    'fAbJump0000000016': workout('Стрибок у довжину', '240 см', '2026-07-08'),
    'gAbWords000000017': workout('Смуга перешкод', 'здав на "відмінно"', '2026-07-09'),
    'hAbStamp000000018': workout('Підтягування', '10', '2026-02-02', { createdAt: timestamp(at('2026-02-02', 7)) }),
    'iAbNumber00000019': { exercise: 'Бруси', date: '2026-02-03', count: 14, createdAt: at('2026-02-03') },
    'jAbNoDate00000020': workout('Бруси', '16', ''),
  },
  goals: { 'Підтягування': { value: 20 }, 'Біг 5 км': { value: 1380 }, 'Марш-кидок 30 км': { value: 7800 }, 'Жим лежачи': { value: 10 }, 'Біг 10 км': { value: 3000 } },
  stats: {
    global: { 'Підтягування': 45, updatedAt: at('2026-12-20') },
    pedestal: { 'Підтягування': { count: '8 (+20 кг)', date: '2026-12-18', index: 124.4, absoluteMaxReps: 15, max1RM: 46.6 }, broken: { index: NaN } },
    pedestalConfig: { hidden: ['Спринт 100 м'] },
    profile: { trainingSince: '2023-01-21', sober: null, updatedAt: at('2026-12-27') },
  },
  weight: {
    wOld0000000000001: { date: '2026-05-10', weight: 82, measurements: { neck: 39, chest: 101, waist: 88, bicep: 0 }, createdAt: at('2026-05-10') },
    wCopy000000000002: { date: '2026-06-10', weight: 81.2, height: 0, neck: 39, chest: 101, waist: 87, createdAt: at('2026-06-10') },
    wTwice00000000003: { date: '2026-12-20', weight: 79.4, updatedAt: at('2026-12-20', 7), createdAt: at('2026-12-20', 7) },
    wTwice00000000004: { date: '2026-12-20', weight: 79.1, height: 181, waist: 84, chest: 101, updatedAt: at('2026-12-20', 20), createdAt: at('2026-12-20', 20) },
    wText000000000005: { date: '2026-11-01', weight: '80,5', createdAt: timestamp(at('2026-11-01')) },
  },
  weight_private: { wOld0000000000001: { privateValue: 1, date: '2026-05-10' } },
  photos: {
    p1: { date: '2026-05-10', url: 'https://drive.google.com/file/d/AAA/view', createdAt: at('2026-05-10') },
    p2: { date: '2026-12-20', url: 'https://drive.google.com/file/d/BBB/view', createdAt: at('2026-12-20') },
  },
  cans: { c1: { name: 'Банка "Лимон" {0,5}', tags: ['a', 'b]'], note: 'слеш \\ в кінці \\' } },
  can_photos: { c1: { image: `data:image/jpeg;base64,${'QUJD'.repeat(400)}` } },
  shooting_logs: {},
  shooting_specs: {},
  private_logs: { l1: { text: 'не для цього застосунку', at: timestamp(at('2026-01-01')) } },
  private_settings: { profile: { soberAlcohol: '2023-08-24', soberSmoking: '2024-08-24', soberPublic: false, updatedAt: at('2026-12-27') } },
  income_logs: { i1: { amount: 1, note: 'теж не для нього' } },
  fund_snapshots: {},
  fund_deposits: {},
  fund_settings: {},
  secret: {},
};

/** `buildExport` of full_export.js with a stand-in for Firestore, which it reads page by page. */
async function fullExport() {
  const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  const firestore = {
    collection: (_db, name) => ({ name }),
    query: (from, ...rules) => ({ from, rules }),
    orderBy: () => ({}),
    documentId: () => '__name__',
    limit: (size) => ({ size }),
    startAfter: (last) => ({ last }),
    waitForPendingWrites: async () => {},
    getDocsFromServer: async ({ from, rules }) => {
      const saved = DATABASE[from.name];
      if (!saved) throw denied;
      const last = rules.find((rule) => rule.last)?.last.id;
      const { size } = rules.find((rule) => rule.size);
      const ids = Object.keys(saved).sort().filter((id) => last === undefined || id > last);
      return { docs: ids.slice(0, size).map((id) => ({ id, data: () => saved[id] })) };
    },
  };

  const source = readFileSync(join(record, 'full_export.js'), 'utf8')
    .replace(/import \{[^}]*\} from "[^"]*firebase-firestore\.js";/, `const { ${Object.keys(firestore).join(', ')} } = globalThis.firestore;`);
  if (/^import /m.test(source)) throw new Error('full_export.js imports something new');

  const saved = { userHeight: '180', chartMetric: '{"Плавання":"time"}', workoutTheme: 'dark' };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  Object.assign(globalThis, { firestore, localStorage: { getItem: (key) => saved[key] ?? null } });
  // The moment of making it goes into the file; a fixed one keeps the sample the same.
  Date.now = () => at('2026-12-28', 9);

  const { buildExport } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const { blob } = await buildExport({}, { appVersion: 'records-v199' });
  return blob.text();
}

/** `exportRecordsToCSV` of achievements.js with a stand-in for the page it saves from. */
async function table() {
  let saved = null;
  class Saved {
    constructor(parts) {
      saved = parts.join('');
    }
  }
  const window = {};
  const anything = () => new Proxy(function () {}, { get: () => anything(), apply: () => anything(), set: () => true });
  runInNewContext(readFileSync(join(record, 'achievements.js'), 'utf8'), {
    window,
    document: { createElement: () => ({ click() {} }), getElementById: () => null, addEventListener() {}, body: anything() },
    localStorage: { getItem: () => null, setItem() {} },
    URL: { createObjectURL: () => '', revokeObjectURL() {} },
    Blob: Saved,
    console,
    setTimeout,
    Date,
  });
  // The journal hands it the loaded results, newest first, old names already filled out.
  const rows = Object.values(DATABASE.workouts)
    .map((row) => (row.exercise === 'Біг' ? { ...row, exercise: 'Біг 5 км' } : row.exercise === 'Човниковий біг' ? { ...row, exercise: 'Човниковий біг 10х10' } : row))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  window.exportRecordsToCSV(rows);
  return saved;
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'record-everything.json'), await fullExport());
writeFileSync(join(out, 'record-table.csv'), await table());
console.log('Written to', out);
