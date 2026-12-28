import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { gatherText, PIECE_BYTES, type PickedFile, type TakePiece } from './pieces';

/*
 * Getting a file out of the app and back in. On a phone a file leaves through the system share
 * sheet (save to Files or Drive, send to oneself) and comes back through the system file picker.
 * The browser version of this module is in files.web.ts.
 */

/** Writes the text to a file of the given name and offers it to the share sheet. */
export async function shareTextFile(name: string, text: string, mimeType: string): Promise<void> {
  const file = new File(Paths.cache, name);
  // A copy made earlier the same day has the same name.
  if (file.exists) file.delete();
  file.create();
  await file.write(text);

  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}

/**
 * Lets the person choose a file and hands it over piece by piece, until its end or until `take`
 * says there is no point in going on: a file may be bigger than fits in memory. Gives the name of
 * the file, or `null` when they back out.
 */
export async function pickInPieces(take: TakePiece, onProgress?: (share: number) => void): Promise<string | null> {
  // Any type: Android often labels a .json file as plain text or as unknown, and a filter by
  // type would grey the backup out.
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const asset = result.assets?.[0];
  if (result.canceled || !asset) return null;

  const copy = new File(asset.uri);
  try {
    const handle = copy.open(FileMode.ReadOnly);
    try {
      const size = handle.size ?? 0;
      let read = 0;
      for (;;) {
        const piece = await handle.readBytes(PIECE_BYTES);
        if (piece.length === 0 || !take(piece)) break;
        read += piece.length;
        onProgress?.(size > 0 ? Math.min(1, read / size) : 1);
      }
    } finally {
      handle.close();
    }
  } finally {
    // What was read is a copy the picker made for the app. It is of no more use, and it may hold
    // a whole private archive.
    discard(copy);
  }
  return asset.name;
}

/** Lets the person choose a file and reads it as text. `null` when they back out. */
export function pickTextFile(): Promise<PickedFile | null> {
  return gatherText(pickInPieces);
}

function discard(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch (error) {
    // It stays in the cache, which Android clears by itself.
    console.warn('Could not remove the copy of the chosen file', error);
  }
}
