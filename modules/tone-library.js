import { readFile } from 'node:fs/promises';
import path from 'node:path';

async function readJson(relativePath) {
  const absolutePath = path.join(process.cwd(), relativePath);
  const content = await readFile(absolutePath, 'utf8');
  return JSON.parse(content);
}

async function readJsonWithFallback(paths) {
  let lastError = null;
  for (const candidate of paths) {
    try {
      return await readJson(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function normalizeId(value = '') {
  return String(value).toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

class ToneLibrary {
  async getStyle(style = 'worship') {
    return readJsonWithFallback([
      path.join('tones', 'styles', `${normalizeId(style)}.json`),
      path.join('tones', 'styles', `${String(style).toLowerCase()}.json`)
    ]);
  }

  async getFunction(funcao = 'clean') {
    return readJsonWithFallback([
      path.join('tones', 'functions', `${normalizeId(funcao)}.json`),
      path.join('tones', 'functions', `${String(funcao).toLowerCase()}.json`)
    ]);
  }

  async getDeviceProfile(device = 'hx_stomp') {
    return readJson(path.join('tones', 'profiles', `${normalizeId(device)}.json`));
  }

  async getGuitarProfile(guitar = 'strat', pickup = 'single_coil') {
    return readJson(path.join('tones', 'guitars', `${normalizeId(guitar)}.json`)).then(profile => ({
      ...profile,
      pickup: normalizeId(pickup)
    }));
  }

  async resolveSetup({ style, funcao, device, guitar, pickup }) {
    const [styleProfile, functionProfile, deviceProfile, guitarProfile] = await Promise.all([
      this.getStyle(style),
      this.getFunction(funcao),
      this.getDeviceProfile(device),
      this.getGuitarProfile(guitar, pickup)
    ]);

    return {
      styleProfile,
      functionProfile,
      deviceProfile,
      guitarProfile
    };
  }
}

export const toneLibrary = new ToneLibrary();
