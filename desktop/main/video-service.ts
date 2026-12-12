import type { WebContents } from 'electron';
import { MAX_GRID_CELLS } from '@shared/constants/render';
import { IPC } from '@shared/constants/ipc';
import type { FramePacket, StreamError, StreamRequest, StreamStarted } from '@shared/types/system';
import { VideoSession } from '../../engines/video-engine/session.node';
import type { WallpaperRepository } from './repositories';

function int(v: unknown, name: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} must be a number`);
  const n = Math.round(v);
  if (n < lo || n > hi) throw new Error(`${name} is out of range`);
  return n;
}

export function validateStreamRequest(r: unknown): StreamRequest {
  if (typeof r !== 'object' || r === null) throw new Error('Invalid stream request');
  const o = r as Record<string, unknown>;
  const req: StreamRequest = {
    wallpaperId: int(o.wallpaperId, 'wallpaperId', 1, 2 ** 31),
    fps: int(o.fps, 'fps', 1, 60),
    cols: int(o.cols, 'cols', 8, 1000),
    rows: int(o.rows, 'rows', 4, 600),
    contentCols: int(o.contentCols, 'contentCols', 1, 4000),
    contentRows: int(o.contentRows, 'contentRows', 1, 4000),
    padX: int(o.padX, 'padX', 0, 1000),
    padY: int(o.padY, 'padY', 0, 600),
    cropX: int(o.cropX, 'cropX', 0, 4000),
    cropY: int(o.cropY, 'cropY', 0, 4000),
    paused: o.paused === true
  };
  if (req.cols * req.rows > MAX_GRID_CELLS * 1.05) throw new Error('Grid is too large');
  return req;
}

interface Entry {
  id: number;
  session: VideoSession;
  sender: WebContents;
}

export class VideoService {
  private nextId = 1;
  private readonly entries = new Map<number, Entry>();
  private readonly bySender = new Map<number, number>();

  constructor(private readonly ffmpegPath: string, private readonly wallpapers: WallpaperRepository) {}

  start(sender: WebContents, raw: unknown): StreamStarted {
    const req = validateStreamRequest(raw);
    const rec = this.wallpapers.get(req.wallpaperId);
    if (!rec) throw new Error('Wallpaper not found');
    this.stopForSender(sender.id);

    const sessionId = this.nextId++;
    const session = new VideoSession({
      ffmpegPath: this.ffmpegPath,
      filePath: rec.sourcePath,
      isImage: rec.type === 'image',
      fps: req.fps,
      grid: { cols: req.cols, rows: req.rows, contentCols: req.contentCols, contentRows: req.contentRows, padX: req.padX, padY: req.padY, cropX: req.cropX, cropY: req.cropY },
      startPaused: req.paused
    });
    session.on('frame', (index: number, ptsMs: number, data: Buffer) => {
      if (sender.isDestroyed()) return this.stop(sessionId);
      const packet: FramePacket = { sessionId, index, ptsMs, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
      sender.send(IPC.videoFrame, packet);
    });
    session.on('error', (message: string) => {
      if (!sender.isDestroyed()) sender.send(IPC.videoError, { sessionId, message } satisfies StreamError);
    });
    session.on('warn', (m: string) => console.warn('[video]', m));
    this.entries.set(sessionId, { id: sessionId, session, sender });
    this.bySender.set(sender.id, sessionId);
    sender.once('destroyed', () => this.stopForSender(sender.id));
    session.start();
    return { sessionId };
  }

  control(sender: WebContents, sessionId: unknown, action: unknown): void {
    if (typeof sessionId !== 'number') throw new Error('Invalid session');
    const e = this.entries.get(sessionId);
    if (!e || e.sender.id !== sender.id) return;
    if (action === 'pause') e.session.pause();
    else if (action === 'play') e.session.resume();
    else if (action === 'stop') this.stop(sessionId);
    else throw new Error('Unknown action');
  }

  stop(sessionId: number): void {
    const e = this.entries.get(sessionId);
    if (!e) return;
    e.session.stop();
    this.entries.delete(sessionId);
    if (this.bySender.get(e.sender.id) === sessionId) this.bySender.delete(e.sender.id);
  }

  stopForSender(senderId: number): void {
    const id = this.bySender.get(senderId);
    if (id !== undefined) this.stop(id);
  }

  stopAll(): void {
    for (const id of [...this.entries.keys()]) this.stop(id);
  }
}
