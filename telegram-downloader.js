// integrations/telegram-downloader.js
// Módulo crítico: download seguro de arquivos enviados pelo Telegram.
// Suporta áudio (IR/WAV), fotos, documentos e vídeos.
// Garante download com retry, validação de tipo e limite de tamanho.

import axios from 'axios';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';
import { log } from '../core/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOWNLOAD_DIR = process.env.DOWNLOAD_PATH
  ? path.join(process.env.DOWNLOAD_PATH, 'downloads')
  : path.join(__dirname, '..', 'storage', 'downloads');

// Limites e tipos permitidos
const LIMITE_MB = {
  audio: 50,
  document: 50,
  photo: 20,
  video: 100
};

const TIPOS_PERMITIDOS = {
  audio: ['.wav', '.mp3', '.ogg', '.flac', '.oga', '.m4a'],
  document: ['.wav', '.pdf', '.txt', '.json', '.zip'],
  photo: ['.jpg', '.jpeg', '.png', '.webp']
};

class TelegramDownloader {
  constructor() {
    this.token = process.env.TELEGRAM_BOT_TOKEN;
    this.baseUrl = `https://api.telegram.org/bot${this.token}`;
    this.fileUrl = `https://api.telegram.org/file/bot${this.token}`;
  }

  /**
   * Baixa qualquer arquivo recebido pelo Telegram.
   * @param {object} fileObj - Objeto de arquivo do Telegram (audio, document, photo, voice)
   * @param {string} tipo - Tipo: 'audio' | 'document' | 'photo' | 'voice'
   * @returns {object} { caminho, nome, tamanhoMB, extensao } ou lança erro
   */
  async baixar(fileObj, tipo = 'document') {
    if (!this.token) {
      throw new Error('TELEGRAM_BOT_TOKEN não configurado');
    }

    const fileId = this._extrairFileId(fileObj, tipo);
    if (!fileId) {
      throw new Error(`Não foi possível extrair file_id do objeto: ${JSON.stringify(fileObj)}`);
    }

    // Obtém o caminho do arquivo no servidor do Telegram
    const filePath = await this._getFilePath(fileId);
    const nomeOriginal = fileObj.file_name || this._gerarNome(filePath, tipo);
    const extensao = path.extname(nomeOriginal).toLowerCase() || this._inferirExtensao(tipo, filePath);
    const tamanhoBytes = fileObj.file_size || 0;
    const tamanhoMB = tamanhoBytes / (1024 * 1024);

    // Valida tamanho
    const limiteMB = LIMITE_MB[tipo] || 50;
    if (tamanhoMB > limiteMB) {
      throw new Error(`Arquivo muito grande: ${tamanhoMB.toFixed(1)}MB (limite: ${limiteMB}MB)`);
    }

    // Valida extensão
    const tiposPermitidos = TIPOS_PERMITIDOS[tipo];
    if (tiposPermitidos && !tiposPermitidos.includes(extensao) && extensao !== '') {
      log('warn', `[TelegramDownloader] Extensão incomum: ${extensao} para tipo ${tipo}`);
    }

    // Garante diretório de download
    await fs.ensureDir(DOWNLOAD_DIR);

    const nomeArquivo = `${Date.now()}_${nomeOriginal.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const caminhoLocal = path.join(DOWNLOAD_DIR, nomeArquivo);

    // Faz o download com retry
    await this._downloadComRetry(`${this.fileUrl}/${filePath}`, caminhoLocal);

    log('info', `[TelegramDownloader] Arquivo salvo: ${caminhoLocal} (${tamanhoMB.toFixed(2)}MB)`);

    return {
      caminho: caminhoLocal,
      nome: nomeOriginal,
      nomeLocal: nomeArquivo,
      tamanhoMB: parseFloat(tamanhoMB.toFixed(2)),
      extensao,
      tipo
    };
  }

  /**
   * Baixa uma foto do Telegram (pega a maior resolução disponível).
   */
  async baixarFoto(photoArray) {
    if (!Array.isArray(photoArray) || photoArray.length === 0) {
      throw new Error('Array de fotos inválido');
    }
    // Pega a maior resolução (último item do array)
    const melhorFoto = photoArray[photoArray.length - 1];
    return this.baixar(melhorFoto, 'photo');
  }

  /**
   * Retorna o file_path do arquivo no servidor do Telegram.
   */
  async _getFilePath(fileId, tentativas = 3) {
    for (let i = 1; i <= tentativas; i++) {
      try {
        const response = await axios.get(`${this.baseUrl}/getFile`, {
          params: { file_id: fileId },
          timeout: 10000
        });

        if (!response.data.ok) {
          throw new Error(`Telegram API error: ${response.data.description}`);
        }

        return response.data.result.file_path;
      } catch (err) {
        log('warn', `[TelegramDownloader] getFile tentativa ${i}/${tentativas}: ${err.message}`);
        if (i < tentativas) await sleep(1000 * i);
        else throw err;
      }
    }
  }

  /**
   * Faz o download com retry exponencial.
   */
  async _downloadComRetry(url, destino, tentativas = 3) {
    for (let i = 1; i <= tentativas; i++) {
      try {
        const response = await axios({
          method: 'GET',
          url,
          responseType: 'stream',
          timeout: 60000
        });

        await new Promise((resolve, reject) => {
          const writer = fs.createWriteStream(destino);
          response.data.pipe(writer);
          writer.on('finish', resolve);
          writer.on('error', reject);
        });

        return;
      } catch (err) {
        log('warn', `[TelegramDownloader] Download tentativa ${i}/${tentativas}: ${err.message}`);
        // Remove arquivo parcial
        try { await fs.remove(destino); } catch {}
        if (i < tentativas) await sleep(2000 * i);
        else throw new Error(`Falha no download após ${tentativas} tentativas: ${err.message}`);
      }
    }
  }

  _extrairFileId(fileObj, tipo) {
    if (!fileObj) return null;
    // Para fotos, o objeto é direto
    if (fileObj.file_id) return fileObj.file_id;
    // Para arrays (photo), pega o maior
    if (Array.isArray(fileObj)) return fileObj[fileObj.length - 1]?.file_id;
    return null;
  }

  _gerarNome(filePath, tipo) {
    const ext = path.extname(filePath) || this._inferirExtensao(tipo, filePath);
    return `arquivo_${tipo}_${Date.now()}${ext}`;
  }

  _inferirExtensao(tipo, filePath = '') {
    const extFromPath = path.extname(filePath);
    if (extFromPath) return extFromPath;
    const mapa = { audio: '.ogg', photo: '.jpg', document: '.bin', voice: '.ogg' };
    return mapa[tipo] || '.bin';
  }

  /**
   * Remove arquivos baixados mais antigos que maxHoras horas.
   */
  async limparArquivosAntigos(maxHoras = 24) {
    try {
      const arquivos = await fs.readdir(DOWNLOAD_DIR);
      const agora = Date.now();
      let removidos = 0;

      for (const arquivo of arquivos) {
        const caminho = path.join(DOWNLOAD_DIR, arquivo);
        const stat = await fs.stat(caminho);
        const idadeHoras = (agora - stat.mtimeMs) / (1000 * 60 * 60);

        if (idadeHoras > maxHoras) {
          await fs.remove(caminho);
          removidos++;
        }
      }

      if (removidos > 0) {
        log('info', `[TelegramDownloader] Limpeza: ${removidos} arquivos removidos`);
      }
    } catch (err) {
      log('warn', `[TelegramDownloader] Erro na limpeza: ${err.message}`);
    }
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export const telegramDownloader = new TelegramDownloader();
