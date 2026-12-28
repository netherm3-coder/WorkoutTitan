/** How much of a file is read at a time. */
export const PIECE_BYTES = 1024 * 1024;

/** Takes the next piece of a file. `false` says there is no point in reading on. */
export type TakePiece = (piece: Uint8Array) => boolean;

export type PickedFile = { name: string; text: string };

/**
 * Nothing the app reads as text comes near this: a backup of ten thousand entries is some three
 * megabytes. A video chosen by mistake is, and reading it whole could close the app.
 */
export const MAX_TEXT_BYTES = 48 * 1024 * 1024;

/** Puts pieces back together. */
export function joinPieces(pieces: readonly Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

/**
 * The text of a file that comes in pieces. Of one that is too big only the beginning is given:
 * enough to tell what it is, and not a whole file of any kind the app takes.
 */
export async function gatherText(pick: (take: TakePiece) => Promise<string | null>): Promise<PickedFile | null> {
  const pieces: Uint8Array[] = [];
  let bytes = 0;
  const name = await pick((piece) => {
    pieces.push(piece);
    bytes += piece.length;
    return bytes <= MAX_TEXT_BYTES;
  });
  if (name === null) return null;

  return { name, text: new TextDecoder().decode(bytes > MAX_TEXT_BYTES ? pieces[0] : joinPieces(pieces)) };
}
