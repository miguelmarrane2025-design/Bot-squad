import { analyzeReferenceTone, toneAnalyzer } from '../tone-analyzer.js';
import { convertReferenceToneToDevices } from '../tone-match-engine.js';
import { generatePresetFromTone, savePresetFromTone } from '../preset-from-tone.js';

const filePath = process.argv[2];

if (!filePath) {
  console.error('Uso: node scripts/test-reference-tone.js /caminho/do/audio.wav');
  process.exit(1);
}

try {
  const analysis = await analyzeReferenceTone(filePath);
  const savedAnalysisPath = await toneAnalyzer.saveAnalysis(analysis);
  const deviceSuggestions = convertReferenceToneToDevices(analysis);
  const presetFromTone = generatePresetFromTone(analysis, deviceSuggestions);
  const savedPresetPath = await savePresetFromTone(presetFromTone);

  console.log(JSON.stringify({ analysis, savedAnalysisPath, deviceSuggestions, presetFromTone, savedPresetPath }, null, 2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
