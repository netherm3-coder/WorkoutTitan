import * as DocumentPicker from 'expo-document-picker';

import { pickInPieces, pickTextFile } from '../files';
import { MAX_TEXT_BYTES, PIECE_BYTES } from '../pieces';

/* The system's picker and the phone's files, as far as reading a chosen file needs them. */
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

const mockDisk = new Map<string, { length: number; at(index: number): number }>();
const mockOpen = new Set<string>();
let mockFailure: Error | null = null;

jest.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  Paths: { cache: 'file:///cache' },
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    delete() {
      if (mockOpen.has(this.uri)) throw new Error('deleted while it was open');
      mockDisk.delete(this.uri);
    }
    open(mode: string) {
      const content = mockDisk.get(this.uri);
      if (!content || mode !== 'r') throw new Error('cannot open');
      mockOpen.add(this.uri);
      let offset = 0;
      return {
        size: content.length,
        readBytes: async (length: number) => {
          if (mockFailure) throw mockFailure;
          const piece = Uint8Array.from({ length: Math.min(length, content.length - offset) }, (_, index) => content.at(offset + index));
          offset += piece.length;
          return piece;
        },
        close: () => mockOpen.delete(this.uri),
      };
    }
  },
}));

const COPY = 'file:///cache/DocumentPicker/1.json';

function choose(content: string | { length: number; at(index: number): number }, name = 'backup.json') {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : null;
  mockDisk.set(COPY, bytes ? { length: bytes.length, at: (index) => bytes[index] ?? 0 } : (content as { length: number; at(index: number): number }));
  jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({
    canceled: false,
    assets: [{ uri: COPY, name, lastModified: 0 }],
  });
}

beforeEach(() => {
  mockDisk.clear();
  mockOpen.clear();
  mockFailure = null;
});

describe('pickInPieces', () => {
  it('hands the file over in order, says how far it is, and removes the copy the picker made', async () => {
    const size = PIECE_BYTES * 2 + 10;
    choose({ length: size, at: (index) => index % 251 }, 'big.json');
    const pieces: number[] = [];
    let expected = 0;
    const shares: number[] = [];

    const name = await pickInPieces(
      (piece) => {
        pieces.push(piece.length);
        expect(piece[0]).toBe(expected % 251);
        expected += piece.length;
        return true;
      },
      (share) => shares.push(share),
    );

    expect(name).toBe('big.json');
    expect(pieces).toEqual([PIECE_BYTES, PIECE_BYTES, 10]);
    expect(shares).toEqual([PIECE_BYTES / size, (2 * PIECE_BYTES) / size, 1]);
    expect(mockDisk.size).toBe(0);
    expect(mockOpen.size).toBe(0);
  });

  it('stops when there is no point in going on', async () => {
    choose({ length: PIECE_BYTES * 3, at: () => 0 });
    let taken = 0;

    await pickInPieces(() => (taken += 1) < 2);

    expect(taken).toBe(2);
    expect(mockDisk.size).toBe(0);
  });

  it('removes the copy also when the file cannot be read', async () => {
    choose('{}');
    mockFailure = new Error('disk error');

    await expect(pickInPieces(() => true)).rejects.toThrow('disk error');

    expect(mockDisk.size).toBe(0);
    expect(mockOpen.size).toBe(0);
  });

  it('gives nothing when the person backs out', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: true, assets: null });
    const take = jest.fn(() => true);

    expect(await pickInPieces(take)).toBeNull();
    expect(take).not.toHaveBeenCalled();
  });
});

describe('pickTextFile', () => {
  it('gives the text of the file', async () => {
    choose('{"note":"після сну"}');

    expect(await pickTextFile()).toEqual({ name: 'backup.json', text: '{"note":"після сну"}' });
    expect(mockDisk.size).toBe(0);
  });

  it('gives an empty file as empty', async () => {
    choose('');

    expect(await pickTextFile()).toEqual({ name: 'backup.json', text: '' });
  });

  it('gives nothing when the person backs out', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: true, assets: null });

    expect(await pickTextFile()).toBeNull();
  });
});

describe('gatherText', () => {
  it('gives only the beginning of a file too big to be any the app reads', async () => {
    const { gatherText } = jest.requireActual<typeof import('../pieces')>('../pieces');
    const piece = new Uint8Array(8 * 1024 * 1024).fill(0x61);
    let read = 0;

    const file = await gatherText(async (take) => {
      do read += piece.length;
      while (take(piece));
      return 'video.mp4';
    });

    expect(read).toBeGreaterThan(MAX_TEXT_BYTES);
    expect(read).toBeLessThanOrEqual(MAX_TEXT_BYTES + piece.length);
    expect(file).toMatchObject({ name: 'video.mp4' });
    expect(file?.text).toHaveLength(piece.length);
  });
});
