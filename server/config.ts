import fs from 'fs';
import path from 'path';

export const APP_ROOT = process.cwd();
export const WORKSPACE_DATA_DIR = path.resolve(APP_ROOT, '.bayan_data');
export const UPLOADS_DIR = path.resolve(WORKSPACE_DATA_DIR, 'uploads');
export const EXPORTS_DIR = path.resolve(WORKSPACE_DATA_DIR, 'exports');
export const KEYS_STORE_PATH = path.resolve(WORKSPACE_DATA_DIR, 'provider_keys.enc.json');
export const FILES_INDEX_PATH = path.resolve(WORKSPACE_DATA_DIR, 'files_index.json');

export const MAX_UPLOAD_MB = Math.max(1, Math.min(200, Number(process.env.MAX_UPLOAD_MB || 50)));
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_BATCH_FILES = Math.max(1, Math.min(30, Number(process.env.MAX_BATCH_FILES || 30)));
export const QUEUE_CONCURRENCY = 3;

export function ensureDataDirs(): void {
  for (const dir of [WORKSPACE_DATA_DIR, UPLOADS_DIR, EXPORTS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const baseResolved = path.resolve(baseDir);
  const target = path.resolve(baseResolved, ...segments);
  if (target !== baseResolved && !target.startsWith(baseResolved + path.sep)) {
    throw new Error('Invalid file path outside workspace storage boundary.');
  }
  return target;
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!base) return 'unnamed_file';
  return base.length > 180 ? base.slice(0, 180) : base;
}

export type FileCategory =
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'export';

export const ALLOWED_EXTENSIONS: Record<string, { category: FileCategory; mime: string }> = {
  // Documents
  '.pdf': { category: 'document', mime: 'application/pdf' },
  '.doc': { category: 'document', mime: 'application/msword' },
  '.docx': {
    category: 'document',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.txt': { category: 'document', mime: 'text/plain' },
  '.rtf': { category: 'document', mime: 'application/rtf' },
  '.odt': { category: 'document', mime: 'application/vnd.oasis.opendocument.text' },
  '.html': { category: 'document', mime: 'text/html' },
  '.htm': { category: 'document', mime: 'text/html' },
  '.md': { category: 'document', mime: 'text/markdown' },
  // Spreadsheets
  '.xls': { category: 'spreadsheet', mime: 'application/vnd.ms-excel' },
  '.xlsx': {
    category: 'spreadsheet',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  '.csv': { category: 'spreadsheet', mime: 'text/csv' },
  '.ods': { category: 'spreadsheet', mime: 'application/vnd.oasis.opendocument.spreadsheet' },
  // Presentations
  '.ppt': { category: 'presentation', mime: 'application/vnd.ms-powerpoint' },
  '.pptx': {
    category: 'presentation',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  '.odp': { category: 'presentation', mime: 'application/vnd.oasis.opendocument.presentation' },
  // Images
  '.jpg': { category: 'image', mime: 'image/jpeg' },
  '.jpeg': { category: 'image', mime: 'image/jpeg' },
  '.png': { category: 'image', mime: 'image/png' },
  '.webp': { category: 'image', mime: 'image/webp' },
  '.bmp': { category: 'image', mime: 'image/bmp' },
  '.tif': { category: 'image', mime: 'image/tiff' },
  '.tiff': { category: 'image', mime: 'image/tiff' },
  // Audio
  '.mp3': { category: 'audio', mime: 'audio/mpeg' },
  '.wav': { category: 'audio', mime: 'audio/wav' },
  '.m4a': { category: 'audio', mime: 'audio/mp4' },
  '.aac': { category: 'audio', mime: 'audio/aac' },
  '.ogg': { category: 'audio', mime: 'audio/ogg' },
  // Video
  '.mp4': { category: 'video', mime: 'video/mp4' },
  '.mov': { category: 'video', mime: 'video/quicktime' },
  '.avi': { category: 'video', mime: 'video/x-msvideo' },
  '.mkv': { category: 'video', mime: 'video/x-matroska' },
  '.webm': { category: 'video', mime: 'video/webm' },
  // Archive
  '.zip': { category: 'archive', mime: 'application/zip' },
};

export function validateFileExtension(fileName: string): {
  valid: boolean;
  ext: string;
  category?: FileCategory;
  mime?: string;
} {
  const ext = path.extname(fileName).toLowerCase();
  const match = ALLOWED_EXTENSIONS[ext];
  if (!match) return { valid: false, ext };
  return { valid: true, ext, category: match.category, mime: match.mime };
}
