import { BrokenJsonError, JsonPieces } from '../jsonPieces';

const encode = (text: string) => new TextEncoder().encode(text);

/** Reads the text in pieces of `size` bytes and hands back every member that was asked for. */
function readIn(size: number, text: string | Uint8Array, wants: (path: string) => boolean, opens = (path: string) => path === 'in') {
  const bytes = typeof text === 'string' ? encode(text) : text;
  const found: [string, unknown][] = [];
  const pieces = new JsonPieces({ wants, opens, found: (path, value) => found.push([path, value]) });
  for (let at = 0; at < bytes.length; at += size) pieces.push(bytes.subarray(at, at + size));
  pieces.end();
  return found;
}

/** Numbers that look random but are the same on every run. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * sides);
  };
}

const TEXTS = ['', 'Підтягування', 'а "лапки" б', 'кінець \\', '\\"', '\\\\', '{"не": [об’єкт]}', ', : }', 'рядок\nдругий', '🙂', '"', '\u0001'];

function anything(roll: (sides: number) => number, depth = 0): unknown {
  switch (roll(depth > 3 ? 5 : 7)) {
    case 0:
      return null;
    case 1:
      return roll(2) === 0;
    case 2:
      return roll(2_000_000) / 100 - 10_000;
    case 3:
    case 4:
      return `${TEXTS[roll(TEXTS.length)] ?? ''}${TEXTS[roll(TEXTS.length)] ?? ''}`;
    case 5:
      return Array.from({ length: roll(4) }, () => anything(roll, depth + 1));
    default:
      return object(roll, depth + 1);
  }
}

function object(roll: (sides: number) => number, depth: number, size = roll(5)): Record<string, unknown> {
  return Object.fromEntries(Array.from({ length: size }, (_value, index) => [`${TEXTS[roll(TEXTS.length)] ?? ''}${index}`, anything(roll, depth)]));
}

describe('JsonPieces', () => {
  it('hands over the wanted members and passes over the rest', () => {
    const text = '{"a":1,"skip":{"b":[1,2,{"a":"}"}]},"in":{"c":"так","d":{"e":null}},"last":true}';

    expect(readIn(1000, text, (path) => ['a', 'in.d', 'last'].includes(path))).toEqual([
      ['a', 1],
      ['in.d', { e: null }],
      ['last', true],
    ]);
  });

  it('gives the same whatever the size of the pieces, down to one byte', () => {
    const text = '{ "a" : "а \\"б\\" \\\\" , "in" : { "б" : [ "\\\\\\"", 1.5e3 ] , "c" : -2 } , "d" : { } , "e" : [ ] }';
    const whole = readIn(10_000, text, () => true);

    expect(whole).toEqual([
      ['a', 'а "б" \\'],
      ['in.б', ['\\"', 1500]],
      ['in.c', -2],
      ['d', {}],
      ['e', []],
    ]);
    for (let size = 1; size <= 40; size += 1) expect(readIn(size, text, () => true)).toEqual(whole);
  });

  it('reads 300 made-up objects the way JSON.parse does, in odd pieces', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const roll = dice(seed);
      const value = { ...object(roll, 0, 1 + roll(6)), in: object(roll, 1, roll(5)) };
      const text = JSON.stringify(value, null, roll(3));

      const found = readIn(1 + roll(23), text, (path) => path !== 'in');

      const { in: inner, ...outer } = value;
      expect(Object.fromEntries(found.filter(([path]) => !path.startsWith('in.')))).toEqual(outer);
      expect(Object.fromEntries(found.filter(([path]) => path.startsWith('in.')).map(([path, item]) => [path.slice(3), item]))).toEqual(inner);
    }
  });

  it('does not keep what nobody asked for, however big it is', () => {
    const picture = `data:image/jpeg;base64,${'A'.repeat(300_000)}`;
    const text = JSON.stringify({ in: { photos: { x: { image: picture } }, notes: { a: 1 } } });

    expect(readIn(65_536, text, (path) => path === 'in.notes')).toEqual([['in.notes', { a: 1 }]]);
  });

  it('passes over a byte order mark', () => {
    expect(readIn(2, `\uFEFF{"a":1}`, () => true)).toEqual([['a', 1]]);
  });

  it.each(['{"a":1', '{"a":"b', '{"a":{"b":1}', '{"a"', '{"in":{"b":1}', '', '  '])('says that %j is cut off', (text) => {
    expect(() => readIn(3, text, () => true)).toThrow(BrokenJsonError);
  });

  it.each(['[1]', 'Дата,Вправа', '{"a" 1}', '{"a":1 "b":2}', '{a:1}', '{"a":1}{', '{"a":tru}'])('refuses %j', (text) => {
    expect(() => readIn(3, text, () => true)).toThrow(BrokenJsonError);
  });
});
