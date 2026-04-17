import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { randomUUID } from 'crypto';
import { log } from './core/logger.js';

const execFileAsync = promisify(execFile);
const TEMP_AUDIO_DIR = path.join(os.tmpdir(), 'bot-squad-audio');
const DIRECT_WAV_EXTENSIONS = new Set(['.wav']);
const CONVERTIBLE_EXTENSIONS = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.oga', '.flac']);

class AudioConverter {
  async prepareForAnalysis(filePath, options = {}) {
    const absolutePath = path.resolve(filePath);
    const extension = path.extname(absolutePath).toLowerCase();

    if (!CONVERTIBLE_EXTENSIONS.has(extension)) {
      throw new Error(
        `Formato não suportado para conversão/análise: ${extension || 'desconhecido'}. ` +
        'Use mp3, m4a, wav, ogg, oga ou flac.'
      );
    }

    if (DIRECT_WAV_EXTENSIONS.has(extension)) {
      return {
        inputPath: absolutePath,
        analysisPath: absolutePath,
        converted: false,
        cleanup: async () => {}
      };
    }

    await fs.ensureDir(TEMP_AUDIO_DIR);
    const tempOutputPath = path.join(TEMP_AUDIO_DIR, `${path.parse(absolutePath).name}-${randomUUID()}.wav`);

    await this.convertToWavPcm(absolutePath, tempOutputPath, options);

    return {
      inputPath: absolutePath,
      analysisPath: tempOutputPath,
      converted: true,
      cleanup: async () => {
        try {
          await fs.remove(tempOutputPath);
        } catch (err) {
          log('warn', `[AudioConverter] Falha ao limpar temporário ${tempOutputPath}: ${err.message}`);
        }
      }
    };
  }

  async convertToWavPcm(inputPath, outputPath, options = {}) {
    const sampleRate = options.sampleRate || 44100;
    const channels = options.channels || 1;

    log('info', `[AudioConverter] Convertendo ${path.basename(inputPath)} para WAV PCM`);

    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i', inputPath,
        '-acodec', 'pcm_s16le',
        '-ar', String(sampleRate),
        '-ac', String(channels),
        outputPath
      ], {
        timeout: options.timeoutMs || 30000,
        maxBuffer: 1024 * 1024 * 8
      });

      return outputPath;
    } catch (err) {
      throw new Error(`Falha ao converter áudio com ffmpeg: ${err.stderr || err.message}`);
    }
  }
}

export const audioConverter = new AudioConverter();
