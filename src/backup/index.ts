/**
 * The backup: everything a person entered as one file, and the way back from the file.
 * `format` is the file itself and is pure; `files` is how a file leaves and enters the app.
 */

export * from './format';
export { pickInPieces, pickTextFile, shareTextFile } from './files';
export type { PickedFile, TakePiece } from './pieces';
export * from './recordCsv';
export * from './recordExport';
export * from './recordFile';
export * from './recordImport';
export * from './table';
