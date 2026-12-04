import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

export interface HistoryItem {
  jobId: string;
  title: string;
  filename: string;
  format: string;
  engine: string;
  defaultEmotion: string;
  durationSec: number;
  createdAt: string;
  scriptPreview: string;
}

@Injectable()
export class TtsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TtsService.name);
  private readonly projectRoot = path.resolve(__dirname, '..', '..', '..', '..');
  private readonly workerDir = path.join(this.projectRoot, 'python-worker');
  private readonly storageDir = path.join(this.projectRoot, 'storage');
  private readonly outputsDir = path.join(this.storageDir, 'outputs');
  private readonly promptsDir = path.join(this.storageDir, 'prompts');
  private readonly lexiconPath = path.join(this.storageDir, 'lexicon.json');
  private readonly historyPath = path.join(this.outputsDir, 'history.json');

  private readonly workerPort = Number(process.env.PYTHON_WORKER_PORT ?? 4105);
  private readonly workerUrl =
    process.env.PYTHON_WORKER_URL ?? `http://127.0.0.1:${this.workerPort}`;

  private workerProc: ChildProcess | null = null;

  onModuleInit() {
    fs.mkdirSync(this.outputsDir, { recursive: true });
    fs.mkdirSync(this.promptsDir, { recursive: true });
    if (!fs.existsSync(this.historyPath)) {
      fs.writeFileSync(this.historyPath, '[]', 'utf8');
    }
    if (!process.env.PYTHON_WORKER_URL) {
      this.spawnPythonWorker();
    }
  }

  onModuleDestroy() {
    if (this.workerProc && !this.workerProc.killed) {
      this.workerProc.kill('SIGTERM');
    }
  }

  private spawnPythonWorker() {
    const venvPython = path.join(this.workerDir, '.venv', 'bin', 'python');
    const pythonBin = fs.existsSync(venvPython) ? venvPython : 'python3';

    this.logger.log(`Starting Python TTS worker on ${this.workerUrl}...`);
    this.workerProc = spawn(
      pythonBin,
      ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(this.workerPort)],
      {
        cwd: this.workerDir,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    this.workerProc.stdout?.on('data', (d: Buffer) => {
      this.logger.log(`[py] ${d.toString().trim()}`);
    });
    this.workerProc.stderr?.on('data', (d: Buffer) => {
      const msg = d.toString().trim();
      if (msg) this.logger.log(`[py] ${msg}`);
    });
    this.workerProc.on('exit', (code) => {
      this.logger.warn(`Python TTS worker exited with code ${code}`);
    });
  }

  private async callWorker<T>(endpoint: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.workerUrl}${endpoint}`, init);
    } catch (err) {
      throw new BadGatewayException(
        `Python TTS worker unreachable at ${this.workerUrl}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    const text = await res.text();
    if (!res.ok) {
      throw new BadGatewayException(`Worker error (${res.status}): ${text}`);
    }
    return JSON.parse(text) as T;
  }

  async getHealth() {
    try {
      const worker = await this.callWorker<Record<string, unknown>>('/health');
      return {
        apiStatus: 'ok',
        workerConnected: true,
        ...worker,
      };
    } catch (err) {
      return {
        apiStatus: 'ok',
        workerConnected: false,
        ready: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  getLexicon(): Record<string, string> {
    if (!fs.existsSync(this.lexiconPath)) return {};
    return JSON.parse(fs.readFileSync(this.lexiconPath, 'utf8')) as Record<string, string>;
  }

  saveLexicon(entries: Record<string, string>): Record<string, string> {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(entries)) {
      const word = k.trim();
      const ph = String(v ?? '').trim();
      if (word && ph) cleaned[word] = ph;
    }
    fs.writeFileSync(this.lexiconPath, JSON.stringify(cleaned, null, 2), 'utf8');
    return cleaned;
  }

  listPrompts(): string[] {
    if (!fs.existsSync(this.promptsDir)) return [];
    return fs
      .readdirSync(this.promptsDir)
      .filter((f) => f.endsWith('.wav'))
      .sort();
  }

  async uploadPrompt(file: Express.Multer.File, name: string) {
    if (!file) throw new BadRequestException('Audio file is required');
    const form = new FormData();
    const bytes = new Uint8Array(file.buffer);
    form.append('file', new Blob([bytes]), file.originalname || 'voice.wav');
    form.append('name', name || 'custom_voice');
    return this.callWorker<{ promptFile: string }>('/convert-prompt', {
      method: 'POST',
      body: form,
    });
  }

  async phonemize(body: Record<string, unknown>) {
    if (!body?.script || typeof body.script !== 'string') {
      throw new BadRequestException('script string is required');
    }
    return this.callWorker('/phonemize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async synthesize(body: Record<string, unknown>) {
    if (!Array.isArray(body?.chunks) || body.chunks.length === 0) {
      throw new BadRequestException('chunks array is required');
    }
    const res = await this.callWorker<{
      jobId: string;
      filename: string;
      format: string;
      durationSec: number;
      chunks: unknown[];
    }>('/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const firstText = String(
      (body.chunks[0] as Record<string, unknown>)?.persianText ?? '',
    ).slice(0, 90);
    const entry: HistoryItem = {
      jobId: res.jobId,
      title: String(body.title ?? 'persian-tts'),
      filename: res.filename,
      format: res.format,
      engine: String(body.engine ?? 'pocket-tts-v2'),
      defaultEmotion: String(body.defaultEmotion ?? 'broadcast'),
      durationSec: res.durationSec,
      createdAt: new Date().toISOString(),
      scriptPreview: firstText,
    };
    const history = this.getHistory();
    history.unshift(entry);
    fs.writeFileSync(this.historyPath, JSON.stringify(history.slice(0, 40), null, 2), 'utf8');

    return {
      ...res,
      audioUrl: `/api/v1/tts/audio/${encodeURIComponent(res.filename)}`,
      historyEntry: entry,
    };
  }

  getHistory(): HistoryItem[] {
    if (!fs.existsSync(this.historyPath)) return [];
    return JSON.parse(fs.readFileSync(this.historyPath, 'utf8')) as HistoryItem[];
  }

  resolveAudioPath(filename: string): string {
    const safe = path.basename(filename);
    const full = path.join(this.outputsDir, safe);
    if (!fs.existsSync(full)) {
      throw new NotFoundException(`Audio file not found: ${safe}`);
    }
    return full;
  }

  resolvePromptPath(filename: string): string {
    const safe = path.basename(filename);
    const full = path.join(this.promptsDir, safe);
    if (!fs.existsSync(full)) {
      throw new NotFoundException(`Prompt file not found: ${safe}`);
    }
    return full;
  }

  deleteAudio(filename: string) {
    const safe = path.basename(filename);
    const full = path.join(this.outputsDir, safe);
    if (fs.existsSync(full)) fs.unlinkSync(full);
    const filtered = this.getHistory().filter((h) => h.filename !== safe);
    fs.writeFileSync(this.historyPath, JSON.stringify(filtered, null, 2), 'utf8');
    return { deleted: safe };
  }
}
