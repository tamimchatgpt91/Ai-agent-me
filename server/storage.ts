import crypto from 'crypto';
import fs from 'fs';
import {
  EXPORTS_DIR,
  FILES_INDEX_PATH,
  UPLOADS_DIR,
  ensureDataDirs,
  resolveSafePath,
  sanitizeFileName,
  type FileCategory,
} from './config.ts';

export interface StoredFileRecord {
  id: string;
  ownerId: string;
  name: string;
  diskRelPath: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
  origin: 'upload' | 'generated' | 'ocr_export';
  format: string;
  batchId?: string;
  sha256: string;
  createdAt: string;
}

type IndexShape = Record<string, StoredFileRecord>;

function loadIndex(): IndexShape {
  ensureDataDirs();
  if (!fs.existsSync(FILES_INDEX_PATH)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(FILES_INDEX_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveIndex(idx: IndexShape): void {
  ensureDataDirs();
  fs.writeFileSync(FILES_INDEX_PATH, JSON.stringify(idx, null, 2));
}

export function saveUserFile(params: {
  ownerId: string;
  name: string;
  buffer: Buffer;
  mimeType: string;
  category: FileCategory;
  origin: 'upload' | 'generated' | 'ocr_export';
  format: string;
  batchId?: string;
}): StoredFileRecord {
  ensureDataDirs();
  const id = `f_${crypto.randomBytes(10).toString('hex')}`;
  const safeName = sanitizeFileName(params.name);
  const baseDir = params.origin === 'upload' ? UPLOADS_DIR : EXPORTS_DIR;
  const userDir = resolveSafePath(baseDir, params.ownerId);
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }
  const diskFileName = `${id}_${safeName}`;
  const fullPath = resolveSafePath(userDir, diskFileName);
  fs.writeFileSync(fullPath, params.buffer);

  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const record: StoredFileRecord = {
    id,
    ownerId: params.ownerId,
    name: safeName,
    diskRelPath: `${params.origin === 'upload' ? 'uploads' : 'exports'}/${params.ownerId}/${diskFileName}`,
    mimeType: params.mimeType,
    category: params.category,
    sizeBytes: params.buffer.length,
    origin: params.origin,
    format: params.format,
    batchId: params.batchId,
    sha256,
    createdAt: new Date().toISOString(),
  };

  const idx = loadIndex();
  idx[id] = record;
  saveIndex(idx);
  return record;
}

export function getUserFile(ownerId: string, fileId: string): {
  record: StoredFileRecord;
  buffer: Buffer;
} | null {
  const idx = loadIndex();
  const record = idx[fileId];
  if (!record || record.ownerId !== ownerId) return null;
  const [bucket, ...rest] = record.diskRelPath.split('/');
  const baseDir = bucket === 'uploads' ? UPLOADS_DIR : EXPORTS_DIR;
  const fullPath = resolveSafePath(baseDir, ...rest);
  if (!fs.existsSync(fullPath)) return null;
  return { record, buffer: fs.readFileSync(fullPath) };
}

export function listUserFiles(ownerId: string): StoredFileRecord[] {
  const idx = loadIndex();
  return Object.values(idx)
    .filter((r) => r.ownerId === ownerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteUserFile(ownerId: string, fileId: string): boolean {
  const idx = loadIndex();
  const record = idx[fileId];
  if (!record || record.ownerId !== ownerId) return false;
  const [bucket, ...rest] = record.diskRelPath.split('/');
  const baseDir = bucket === 'uploads' ? UPLOADS_DIR : EXPORTS_DIR;
  try {
    const fullPath = resolveSafePath(baseDir, ...rest);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore missing file cleanup error
  }
  delete idx[fileId];
  saveIndex(idx);
  return true;
}

export function renameUserFile(ownerId: string, fileId: string, newName: string): StoredFileRecord | null {
  const idx = loadIndex();
  const record = idx[fileId];
  if (!record || record.ownerId !== ownerId) return null;
  record.name = sanitizeFileName(newName);
  idx[fileId] = record;
  saveIndex(idx);
  return record;
}

export function purgeAllUserFiles(ownerId: string): number {
  const idx = loadIndex();
  let removed = 0;
  for (const [id, rec] of Object.entries(idx)) {
    if (rec.ownerId === ownerId) {
      const [bucket, ...rest] = rec.diskRelPath.split('/');
      const baseDir = bucket === 'uploads' ? UPLOADS_DIR : EXPORTS_DIR;
      try {
        const fullPath = resolveSafePath(baseDir, ...rest);
        if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      } catch {
        // ignore
      }
      delete idx[id];
      removed += 1;
    }
  }
  saveIndex(idx);
  return removed;
}
