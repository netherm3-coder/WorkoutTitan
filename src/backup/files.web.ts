import * as DocumentPicker from 'expo-document-picker';

import { gatherText, PIECE_BYTES, type PickedFile, type TakePiece } from './pieces';

/*
 * The browser version of files.ts, for the web preview: a file leaves as a download and comes
 * back through the browser's own file dialog.
 */

export async function shareTextFile(name: string, text: string, mimeType: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function pickInPieces(take: TakePiece, onProgress?: (share: number) => void): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false });
  const asset = result.assets?.[0];
  const file = asset?.file;
  if (result.canceled || !file) return null;

  for (let read = 0; read < file.size; read += PIECE_BYTES) {
    if (!take(new Uint8Array(await file.slice(read, read + PIECE_BYTES).arrayBuffer()))) break;
    onProgress?.(Math.min(1, (read + PIECE_BYTES) / file.size));
  }
  return asset.name;
}

export function pickTextFile(): Promise<PickedFile | null> {
  return gatherText(pickInPieces);
}
