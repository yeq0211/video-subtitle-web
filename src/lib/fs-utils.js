import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';

export async function createJobDirectory(rootPath) {
  return mkdtemp(path.join(rootPath, 'job-'));
}

export async function removeTarget(targetPath) {
  if (!targetPath) {
    return;
  }

  await rm(targetPath, { recursive: true, force: true });
}

export function sanitizeFilename(filename) {
  return (
    filename
      .normalize('NFKD')
      .replace(/[^\w.\-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'video'
  );
}
