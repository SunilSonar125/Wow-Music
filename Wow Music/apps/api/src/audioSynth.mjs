import { QUALITY_TIERS, normalizeQualityTier } from './config.mjs';

const NOTE_SEMITONES = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

const CHORD_PROGRESSIONS = {
  minor: [
    [0, 3, 7, 10],   // i7
    [8, 12, 15, 19], // VI7
    [3, 7, 10, 14],  // III7
    [10, 14, 17, 21] // VII7
  ],
  major: [
    [0, 4, 7, 11],   // Imaj7
    [7, 11, 14, 17], // V7
    [9, 12, 16, 19], // vi7
    [5, 9, 12, 16]   // IVmaj7
  ],
};

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function parseKey(musicalKey = 'Am') {
  const isMinor = musicalKey.endsWith('m');
  const rootName = isMinor ? musicalKey.slice(0, -1) : musicalKey;
  const semi = NOTE_SEMITONES[rootName] ?? 9;
  return { rootMidi: 48 + semi, isMinor };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Keep a bounded LRU cache of generated WAV buffers so Range seeks are instant.
const wavCache = new Map();
const MAX_CACHE_ENTRIES = 12;

export function getOrGenerateTrackWav(track, requestedTier = 'high') {
  const tierKey = normalizeQualityTier(requestedTier);
  const tier = QUALITY_TIERS[tierKey];
  const cacheKey = `${track.id}:${tierKey}`;

  if (wavCache.has(cacheKey)) {
    const buf = wavCache.get(cacheKey);
    wavCache.delete(cacheKey);
    wavCache.set(cacheKey, buf);
    return { buffer: buf, tier };
  }

  const durationSec = Math.min(Math.max((track.duration_ms || 36000) / 1000, 12), 48);
  const buffer = synthesizeTrackWav(track, durationSec, tier.sampleRate, tier.channels);

  wavCache.set(cacheKey, buffer);
  if (wavCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = wavCache.keys().next().value;
    wavCache.delete(oldestKey);
  }
  return { buffer, tier };
}

export function estimateTrackSizeBytes(track, requestedTier = 'high') {
  const tier = QUALITY_TIERS[normalizeQualityTier(requestedTier)];
  const durationSec = Math.min(Math.max((track.duration_ms || 36000) / 1000, 12), 48);
  return 44 + Math.floor(durationSec * tier.sampleRate) * tier.channels * 2;
}

function synthesizeTrackWav(track, durationSec, sampleRate, channels) {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = totalSamples * channels * 2;
  const buffer = Buffer.allocUnsafe(44 + dataBytes);

  // RIFF/WAVE header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * 2, 28); // Byte rate
  buffer.writeUInt16LE(channels * 2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  const { rootMidi, isMinor } = parseKey(track.musical_key || 'Am');
  const prog = isMinor ? CHORD_PROGRESSIONS.minor : CHORD_PROGRESSIONS.major;
  const bpm = Math.max(70, Math.min(160, track.bpm || 110));
  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const style = track.synth_style || 'synthwave';
  const seed = hashSeed(track.id || track.title || 'wow');

  const melodyPattern = Array.from({ length: 8 }, (_, idx) => (seed >> (idx * 3)) & 3);
  const bassAmp = style === 'workout' || style === 'electronic' ? 0.28 : 0.2;
  const padAmp = style === 'ambient' || style === 'lofi' ? 0.16 : 0.11;
  const arpAmp = style === 'acoustic' ? 0.13 : 0.11;
  const drumAmp = style === 'ambient' ? 0.04 : style === 'workout' || style === 'electronic' ? 0.24 : 0.14;

  let offset = 44;
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / barDur);
    const barT = t - barIdx * barDur;
    const beatT = t % beatDur;
    const stepIdx = Math.floor(t / (beatDur / 2));
    const stepT = t % (beatDur / 2);

    const chord = prog[barIdx % prog.length];
    const chordRoot = rootMidi + chord[0];

    // Smooth global fade-in/out for clean gapless/crossfade loops
    let masterEnv = 1;
    if (t < 0.25) masterEnv = t / 0.25;
    else if (t > durationSec - 0.6) masterEnv = Math.max(0, (durationSec - t) / 0.6);

    // 1. Warm pad chord
    let padL = 0;
    let padR = 0;
    const padEnv = Math.min(1, barT / 0.18) * Math.min(1, (barDur - barT) / 0.25 + 0.15);
    for (let c = 0; c < chord.length; c += 1) {
      const f = midiToFreq(rootMidi + chord[c]);
      const vibrato = 1 + 0.002 * Math.sin(2 * Math.PI * (3.5 + c * 0.4) * t);
      const tone =
        style === 'synthwave' || style === 'electronic'
          ? Math.sin(2 * Math.PI * f * vibrato * t) + 0.28 * Math.sin(4 * Math.PI * f * t)
          : Math.sin(2 * Math.PI * f * vibrato * t) + 0.15 * Math.sin(6 * Math.PI * f * t);
      const pan = 0.35 + (c / (chord.length - 1)) * 0.3;
      padL += tone * (1 - pan * 0.35);
      padR += tone * (0.65 + pan * 0.35);
    }
    padL = (padL / chord.length) * padAmp * padEnv;
    padR = (padR / chord.length) * padAmp * padEnv;

    // 2. Bassline (octave below root)
    const bassFreq = midiToFreq(chordRoot - 12);
    const bassEnv = style === 'workout' || style === 'electronic'
      ? Math.exp(-stepT * 5.2)
      : Math.exp(-beatT * 2.8);
    const bassWave = Math.sin(2 * Math.PI * bassFreq * t) + 0.32 * Math.sin(4 * Math.PI * bassFreq * t);
    const bass = bassWave * bassAmp * (0.35 + 0.65 * bassEnv);

    // 3. Melodic arpeggio / pluck
    const arpDegree = chord[melodyPattern[stepIdx % melodyPattern.length]];
    const arpOctave = stepIdx % 4 === 3 ? 24 : 12;
    const arpFreq = midiToFreq(rootMidi + arpDegree + arpOctave);
    const arpEnv = Math.exp(-stepT * (style === 'lofi' ? 6.5 : style === 'acoustic' ? 7.5 : 8.5));
    const arpRaw =
      style === 'acoustic'
        ? Math.sin(2 * Math.PI * arpFreq * t) + 0.22 * Math.sin(4 * Math.PI * arpFreq * t) + 0.08 * Math.sin(6 * Math.PI * arpFreq * t)
        : Math.sin(2 * Math.PI * arpFreq * t) + 0.25 * Math.sin(2 * Math.PI * arpFreq * 2 * t);
    const arp = arpRaw * arpAmp * arpEnv;
    const arpPan = Math.sin(stepIdx * 0.9) * 0.45;

    // 4. Kick & subtle hi-hat percussion
    const kickEnv = Math.exp(-beatT * 18);
    const kickFreq = 50 + 95 * Math.exp(-beatT * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * beatT) * kickEnv * drumAmp;

    const hatPhase = (t + beatDur / 2) % beatDur;
    const hatEnv = Math.exp(-hatPhase * 65);
    const pseudoNoise = Math.sin(i * 12.9898 + seed * 0.001) * 43758.5453;
    const white = (pseudoNoise - Math.floor(pseudoNoise)) * 2 - 1;
    const hat = white * hatEnv * (drumAmp * 0.24);

    // Soft sidechain feel for energetic styles
    const sidechain = style === 'electronic' || style === 'workout' ? 0.65 + 0.35 * (1 - kickEnv) : 1;

    const left = Math.max(-0.98, Math.min(0.98, ((padL * sidechain) + bass + arp * (0.75 - arpPan * 0.35) + kick + hat) * masterEnv));
    const right = Math.max(-0.98, Math.min(0.98, ((padR * sidechain) + bass + arp * (0.75 + arpPan * 0.35) + kick + hat) * masterEnv));

    if (channels === 2) {
      buffer.writeInt16LE(Math.round(left * 32767), offset);
      buffer.writeInt16LE(Math.round(right * 32767), offset + 2);
      offset += 4;
    } else {
      const mono = (left + right) * 0.5;
      buffer.writeInt16LE(Math.round(mono * 32767), offset);
      offset += 2;
    }
  }

  return buffer;
}
