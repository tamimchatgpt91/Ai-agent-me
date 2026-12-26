export const MAX_BATCH_FILES = 30;
export const MAX_FILE_SIZE_MB = 50;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

export const SUPPORTED_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.txt', '.rtf', '.odt', '.html', '.htm', '.md',
  '.xls', '.xlsx', '.csv', '.ods',
  '.ppt', '.pptx', '.odp',
  '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff',
  '.mp3', '.wav', '.m4a', '.aac', '.ogg',
  '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.zip',
]);

export const ACCEPT_ATTRIBUTE = Array.from(SUPPORTED_EXTENSIONS).join(',');

export function validateBatchFiles(fileList: FileList | File[]): {
  valid: File[];
  errors: string[];
} {
  const arr = Array.from(fileList);
  const errors: string[] = [];
  const valid: File[] = [];

  if (arr.length > MAX_BATCH_FILES) {
    errors.push(`Maximum ${MAX_BATCH_FILES} files per batch. Only the first ${MAX_BATCH_FILES} were queued.`);
  }

  for (const f of arr.slice(0, MAX_BATCH_FILES)) {
    const dot = f.name.lastIndexOf('.');
    const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : '';
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      errors.push(`"${f.name}": unsupported format (${ext || 'unknown'}).`);
      continue;
    }
    if (f.size > MAX_FILE_SIZE_BYTES) {
      errors.push(`"${f.name}": exceeds ${MAX_FILE_SIZE_MB} MB limit.`);
      continue;
    }
    valid.push(f);
  }

  return { valid, errors };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
