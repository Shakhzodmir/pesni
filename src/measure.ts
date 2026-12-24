import {mediaFile,unmeasured,updateRow} from "./storage";
import type {Song} from "./library";

// Анализ идёт в фоне, уже после сохранения записи. Пределы берегут память телефона.
const LIMIT_BYTES = 40 * 1024 * 1024;
const LIMIT_SECONDS = 1200;
const BINS = 96;
const SAMPLE_RATE = 8000;

// Yield between slices on slower phones.
async function encode(buffer: AudioBuffer): Promise<string | undefined> {
  if (!buffer.length || buffer.duration > LIMIT_SECONDS + 1 || !buffer.numberOfChannels) return;
  const tracks = [buffer.getChannelData(0)];
  if (buffer.numberOfChannels > 1) tracks.push(buffer.getChannelData(1));
  const rms: number[] = [];
  let previous = performance.now();
  for (let bin = 0; bin < BINS; bin++) {
    const start = Math.floor(buffer.length * bin / BINS);
    const end = Math.floor(buffer.length * (bin + 1) / BINS);
    let total = 0;
    for (const samples of tracks) {
      for (let i = start; i < end; i++) total += samples[i] * samples[i];
    }
    if (!Number.isFinite(total)) return;
    rms.push(Math.sqrt(total / Math.max(1, (end - start) * tracks.length)));
    if (performance.now() - previous > 5) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      previous = performance.now();
    }
  }

  const sorted = [...rms].sort((a,b) => a-b);
  const low = .93 * sorted[Math.round((BINS - 1) * .11)];
  const high = sorted[Math.round((BINS - 1) * .99)];
  const range = Math.max(.0001, high - low);
  return rms.map(level => {
    const v = Math.min(1, Math.max(0, (level - low) / range));
    return Math.round(31 * v ** .8).toString(32);
  }).join("");
}

async function decode(file: Blob) {
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  return context.decodeAudioData(await file.arrayBuffer());
}

/** Длительность через декодер, если телефон не сообщил её сам. */
export async function decodedLength(file: Blob) {
  if (file.size > LIMIT_BYTES) return NaN;
  try { return (await decode(file)).duration; } catch { return NaN; }
}

async function measure(file: Blob, duration: number): Promise<string | undefined> {
  if (!file.size || file.size > LIMIT_BYTES || !Number.isFinite(duration) || duration <= 0 ||
      duration > LIMIT_SECONDS || typeof OfflineAudioContext === "undefined") return;
  try {
    // decodeAudioData runs off the UI thread and resamples to the context's rate.
    // Offline contexts neither touch the live audio session nor play sound.
    return await encode(await decode(file));
  } catch {
    // Media playback can work even for containers unsupported by Web Audio.
    return undefined;
  }
}

let working = false;
/** Рисует шкалу громкости всем записям, у которых её ещё нет. По одной за раз. */
export async function fillWaves(update: (song: Song) => void) {
  if (working) return;
  working = true;
  try {
    for (let row; (row = (await unmeasured())[0]);) {
      // Отмечаем до анализа: если телефону не хватит памяти, при следующем запуске он не споткнётся о тот же файл.
      await updateRow(row.id, {measured: true});
      const file = await mediaFile(row.id);
      const duration = row.duration || (file && row.kind === "audio" ? await decodedLength(file) : NaN);
      const peaks = file && await measure(file, duration);
      const song = await updateRow(row.id, {peaks: peaks || "", ...(duration > 0 ? {duration} : {})});
      if (song) update(song);
    }
  } catch { /* Без шкалы плеер тоже работает. */ } finally { working = false; }
}
