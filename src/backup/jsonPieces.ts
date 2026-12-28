/*
 * Reads chosen parts of a JSON object while its bytes are still arriving, without ever holding
 * the whole file.
 *
 * Record's "Вивантажити все" puts everything into one file, pictures of cans included, so it can
 * weigh a hundred megabytes. As one string that would not fit in the memory of many phones,
 * while the parts this app needs are a few hundred kilobytes. So the file is walked in pieces:
 * the wanted parts are kept and parsed, everything else is passed over.
 *
 * It works on bytes, not on characters. All the punctuation of JSON is ASCII, and in UTF-8 no
 * byte of a longer character looks like ASCII, so a piece may end in the middle of a letter.
 */

const QUOTE = 0x22;
const COMMA = 0x2c;
const COLON = 0x3a;
const OPEN_BRACKET = 0x5b;
const BACKSLASH = 0x5c;
const CLOSE_BRACKET = 0x5d;
const OPEN_BRACE = 0x7b;
const CLOSE_BRACE = 0x7d;

const isSpace = (byte: number) => byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09;

/** The bytes are not the JSON object they should be, or stop before it ends. */
export class BrokenJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrokenJsonError';
  }
}

/** A key or a value that is being read: it may have begun in an earlier piece. */
type Open = {
  /** `null` for a value nobody asked for. */
  kept: Uint8Array[] | null;
  isKey: boolean;
  shape: 'text' | 'nested' | 'bare';
  /** Whether its first byte has been read. */
  begun: boolean;
  /** How many brackets are open. Only for a `nested` value. */
  depth: number;
  inText: boolean;
  /** Backslashes the previous piece ended with, while inside a text. */
  backslashes: number;
};

export type JsonPiecesOptions = {
  /** Members to keep, by their path: "version", "collections.workouts". */
  wants: (path: string) => boolean;
  /** Objects to look into for more members, by their path. */
  opens: (path: string) => boolean;
  /** Called with each wanted member as soon as all of it has arrived. */
  found: (path: string, value: unknown) => void;
};

/**
 * Push the pieces in order, then call `end`. Throws a `BrokenJsonError` when what arrives is
 * not a JSON object, and from `end` when the object was cut off.
 */
export class JsonPieces {
  private readonly decoder = new TextDecoder();
  /** The objects being looked into, by their path; the outermost one is "". */
  private readonly inside: string[] = [];
  private expects: 'object' | 'key' | 'colon' | 'value' | 'comma' | 'nothing' = 'object';
  private path = '';
  private open: Open | null = null;

  constructor(private readonly options: JsonPiecesOptions) {}

  push(piece: Uint8Array): void {
    let at = 0;
    while (at < piece.length) {
      at = this.open ? this.readOn(this.open, piece, at) : this.step(piece, at);
    }
  }

  end(): void {
    if (this.expects !== 'nothing') throw new BrokenJsonError('The object is cut off');
  }

  /** One byte of the punctuation between keys and values. Hands back where to go on. */
  private step(piece: Uint8Array, at: number): number {
    const byte = piece[at] ?? 0;
    if (isSpace(byte)) return at + 1;

    switch (this.expects) {
      case 'object':
        // A byte order mark in front of the object is no part of it.
        if (this.inside.length === 0 && (byte === 0xef || byte === 0xbb || byte === 0xbf)) return at + 1;
        if (byte !== OPEN_BRACE) break;
        this.inside.push('');
        this.expects = 'key';
        return at + 1;

      case 'key':
        if (byte === CLOSE_BRACE) return this.leave(at);
        if (byte !== QUOTE) break;
        this.begin([], true, 'text');
        return at;

      case 'colon':
        if (byte !== COLON) break;
        this.expects = 'value';
        return at + 1;

      case 'value': {
        if (byte === OPEN_BRACE && this.options.opens(this.path)) {
          this.inside.push(this.path);
          this.expects = 'key';
          return at + 1;
        }
        const shape = byte === QUOTE ? 'text' : byte === OPEN_BRACE || byte === OPEN_BRACKET ? 'nested' : 'bare';
        this.begin(this.options.wants(this.path) ? [] : null, false, shape);
        return at;
      }

      case 'comma':
        if (byte === CLOSE_BRACE) return this.leave(at);
        if (byte !== COMMA) break;
        this.expects = 'key';
        return at + 1;

      case 'nothing':
        break;
    }
    throw new BrokenJsonError(`Unexpected byte ${byte} where ${this.expects} should be`);
  }

  /** The end of an object that was being looked into. */
  private leave(at: number): number {
    this.inside.pop();
    this.expects = this.inside.length === 0 ? 'nothing' : 'comma';
    return at + 1;
  }

  private begin(kept: Uint8Array[] | null, isKey: boolean, shape: Open['shape']): void {
    this.open = { kept, isKey, shape, begun: false, depth: 0, inText: false, backslashes: 0 };
  }

  /** Reads on in an open key or value, to its end or to the end of the piece. */
  private readOn(open: Open, piece: Uint8Array, from: number): number {
    const { at, ended } = open.shape === 'bare' ? bareEnd(piece, from) : bracketsEnd(open, piece, from);

    if (open.kept && at > from) open.kept.push(piece.slice(from, at));
    if (ended) this.close(open);
    return at;
  }

  private close(open: Open): void {
    this.open = null;
    this.expects = open.isKey ? 'colon' : 'comma';
    if (!open.kept) return;

    const value = this.parse(open.kept);
    if (open.isKey) {
      const parent = this.inside[this.inside.length - 1] ?? '';
      this.path = parent === '' ? String(value) : `${parent}.${String(value)}`;
    } else {
      this.options.found(this.path, value);
    }
  }

  private parse(kept: readonly Uint8Array[]): unknown {
    const whole = new Uint8Array(kept.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of kept) {
      whole.set(part, at);
      at += part.length;
    }
    try {
      return JSON.parse(this.decoder.decode(whole)) as unknown;
    } catch (error) {
      throw new BrokenJsonError(String(error));
    }
  }
}

type Stop = { at: number; ended: boolean };

/** A number, `true`, `false` or `null` goes on until something that cannot be part of it. */
function bareEnd(piece: Uint8Array, from: number): Stop {
  for (let at = from; at < piece.length; at += 1) {
    const byte = piece[at] ?? 0;
    if (byte === COMMA || byte === CLOSE_BRACE || byte === CLOSE_BRACKET || isSpace(byte)) return { at, ended: true };
  }
  return { at: piece.length, ended: false };
}

/** A text ends with its closing quote; an object or a list where its last bracket closes. */
function bracketsEnd(open: Open, piece: Uint8Array, from: number): Stop {
  let at = from;

  if (!open.begun) {
    open.begun = true;
    open.inText = open.shape === 'text';
    open.depth = open.shape === 'nested' ? 1 : 0;
    at += 1;
  }

  while (at < piece.length) {
    if (open.inText) {
      at = textEnd(open, piece, at);
      if (!open.inText && open.depth === 0) return { at, ended: true };
      continue;
    }

    const byte = piece[at] ?? 0;
    at += 1;
    if (byte === QUOTE) open.inText = true;
    else if (byte === OPEN_BRACE || byte === OPEN_BRACKET) open.depth += 1;
    else if (byte === CLOSE_BRACE || byte === CLOSE_BRACKET) {
      open.depth -= 1;
      if (open.depth === 0) return { at, ended: true };
    }
  }
  return { at, ended: false };
}

/**
 * Finds the quote that closes a text. A search for the next quote jumps over a whole picture at
 * once, which is what makes a big file quick to read. A quote after an odd number of
 * backslashes is part of the text.
 */
function textEnd(open: Open, piece: Uint8Array, from: number): number {
  let start = from;
  for (;;) {
    const quote = piece.indexOf(QUOTE, start);
    const end = quote === -1 ? piece.length : quote;

    let slash = end;
    while (slash > start && piece[slash - 1] === BACKSLASH) slash -= 1;
    // Nothing but backslashes since the start: the ones that ended the last piece join them.
    const backslashes = end - slash + (slash === start ? open.backslashes : 0);

    if (quote === -1) {
      open.backslashes = backslashes;
      return end;
    }
    open.backslashes = 0;
    start = quote + 1;
    if (backslashes % 2 === 0) {
      open.inText = false;
      return start;
    }
  }
}
