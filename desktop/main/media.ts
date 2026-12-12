import { dialog, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { MediaInfo, WallpaperRecord } from '@shared/types/render';
import { IMAGE_EXTS, mediaTypeForExt, VIDEO_EXTS } from '../../engines/video-engine/probe';
import { probeFile, safeBaseName, thumbnailDataUrl } from '../../engines/video-engine/ffmpeg.node';
import type { WallpaperRepository } from './repositories';

export class MediaService {
  private readonly thumbCache = new Map<number, string>();

  constructor(
    private readonly ffmpegPath: string,
    private readonly libraryDir: string,
    private readonly wallpapers: WallpaperRepository
  ) {}

  /** Shows the native file dialog and imports the chosen file. The renderer never supplies a path. */
  async pickAndImport(parent: BrowserWindow | null, profileId: number, copy: boolean): Promise<WallpaperRecord | null> {
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose a video or image',
      properties: ['openFile'],
      filters: [
        { name: 'Videos and images', extensions: [...VIDEO_EXTS, ...IMAGE_EXTS].map((e) => e.slice(1)) },
        { name: 'All files', extensions: ['*'] }
      ]
    };
    const res = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return this.importFile(res.filePaths[0], profileId, copy);
  }

  async importFile(file: string, profileId: number, copy: boolean): Promise<WallpaperRecord> {
    const real = await fs.promises.realpath(file);
    const stat = await fs.promises.stat(real);
    if (!stat.isFile()) throw new Error('That is not a file');
    const ext = path.extname(real);
    const type = mediaTypeForExt(ext);
    if (!type) throw new Error(`Unsupported file type "${ext || 'none'}". Use a video (MP4, MOV, WebM, ...) or an image.`);
    const info: MediaInfo = await probeFile(this.ffmpegPath, real);

    let stored = real;
    if (copy) {
      await fs.promises.mkdir(this.libraryDir, { recursive: true });
      stored = path.join(this.libraryDir, `${Date.now()}-${safeBaseName(real)}`);
      await fs.promises.copyFile(real, stored, fs.constants.COPYFILE_FICLONE);
    }
    return this.wallpapers.add(profileId, { sourcePath: stored, originalName: path.basename(real).slice(0, 120), type, info });
  }

  async thumbnail(id: number): Promise<string | null> {
    const cached = this.thumbCache.get(id);
    if (cached) return cached;
    const rec = this.wallpapers.get(id);
    if (!rec) return null;
    try {
      const url = await thumbnailDataUrl(this.ffmpegPath, rec.sourcePath, rec.info.durationSec);
      this.thumbCache.set(id, url);
      return url;
    } catch {
      return null;
    }
  }

  forget(id: number): void {
    this.thumbCache.delete(id);
  }

  /** Deletes a library copy once no wallpaper row refers to it. Only files inside the library are ever removed. */
  async cleanup(rec: WallpaperRecord): Promise<void> {
    const rel = path.relative(this.libraryDir, rec.sourcePath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    if (this.wallpapers.isPathUsed(rec.sourcePath)) return;
    await fs.promises.rm(rec.sourcePath, { force: true });
  }
}
