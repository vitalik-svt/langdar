// Langdar detection worker: Whisper (base, or tiny on a device short of memory) + VoxLingua107 ECAPA, fused into one answer.
// A speech detector (Silero VAD) first checks that someone is talking and gives ECAPA just the speech.
// Runs off the main thread so the UI never freezes. Audio arrives as 16 kHz mono Float32Array and is never stored.
import {
  env,
  AutoProcessor,
  WhisperForConditionalGeneration,
  PreTrainedModel,
  Tensor,
  softmax,
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;
// Let ONNX Runtime fetch its .wasm by URL (streaming compile, browser HTTP cache) instead of from Cache Storage as an
// ArrayBuffer: with the latter, the first detection after a reload ran ~7x slower (22 s vs 3 s in Chrome).
env.useWasmCache = false;

// worker.js?lite: app.js asks for it after the phone once reloaded the page mid-check (out of memory).
// Whisper tiny needs less memory than base but is less sure about some languages, e.g. Georgian.
const LITE = new URL(location.href).searchParams.has('lite');
const WHISPER = LITE
  ? { id: 'onnx-community/whisper-tiny', revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', encoder: 'whisper-tiny-encoder-8s.onnx' }
  : { id: 'onnx-community/whisper-base', revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', encoder: 'whisper-base-encoder-8s.onnx' };
const ECAPA = { id: 'polvallverdu/voxlingua107-onnx', revision: '80978d1e54491a9e05d4512e41b54626b87803f2' };
const VAD = { id: 'onnx-community/silero-vad', revision: 'e71cae966052b992a7eca6b17738916ce0eca4ec' };

// Three model files come from this site instead of Hugging Face (models/README.md): Whisper encoders that take the
// 8 s clip instead of a padded 30 s, and an int8 ECAPA (24 MB instead of 87 MB). Their dtypes below give them cache
// keys of their own, so a phone that cached the original files does not reuse them.
const hub = (m, path) => `https://huggingface.co/${m.id}/resolve/${m.revision}/${path}`;
const SITE_FILES = new Map([
  [hub(WHISPER, 'onnx/encoder_model_uint8.onnx'), WHISPER.encoder],
  [hub(ECAPA, 'voxlingua107_int8.onnx'), 'voxlingua107-int8.onnx'],
]);
const hubFetch = env.fetch;
env.fetch = (url, init) => hubFetch(
  SITE_FILES.has(url) ? new URL(`./models/${SITE_FILES.get(url)}`, import.meta.url).href : url, init);

// Output order of the ECAPA model (lang_map.json of the pinned revision).
const ECAPA_CODES = ('ab af am ar as az ba be bg bn bo br bs ca ceb cs cy da de el en eo es et eu fa fi fo fr gl gn gu gv ' +
  'ha haw hi hr ht hu hy ia id is it iw ja jw ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my ne nl nn no ' +
  'oc pa pl ps pt ro ru sa sco sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi war yi yo zh')
  .split(' ').map((c) => (c === 'iw' ? 'he' : c)); // same code as Whisper uses for Hebrew
const EXPECTED_BYTES = LITE ? 68e6 : 104e6; // Whisper (41 or 77 MB) + ECAPA (24 MB) + VAD (2 MB); only for a smooth progress bar

const QUIET_RMS = 1e-4; // digital silence only: quiet distant speech must still go through
// Speech detector. On the test clips it drops music and noise, and ECAPA picks the right language more often in noise
// when it hears just the speech (Whisper does not: it gets the whole clip). It hears the clip at a fixed loudness, so far
// voices count too.
const FRAME = 512; // Silero's frame at 16 kHz (32 ms); each one also gets the 64 samples before it as context
const CONTEXT = 64;
const SPEECH_P = 0.5; // Silero's own default threshold
const VAD_RMS = 0.05; // about -26 dBFS
const SPEECH_PAD = 3; // frames kept on each side of a speech frame (~0.1 s), so word edges are not cut
const MIN_SPEECH_S = 1; // less than this is no speech
// When is an answer confident (otherwise "Not sure" with the best guesses). Tuned on the test clips with street-like
// noise, where the looser rule "fused >= 70% is enough" gave Welsh for Georgian and Galician for Spanish.
const AGREE_P = 0.5; // both models pick the language and the fused score is at least this
const CONFIDENT_P = 0.7; // or the models disagree, the fused score is at least this
const SURE_P = 0.95; // and one model alone is at least this sure of it
const FLOOR = 1e-4;
const WINDOW_FRAMES = 800; // Whisper encoder input: 8 s at 100 mel frames per second

let loading = null;
let processor, whisperLangs, sot, vad;

const loaded = new Map();
function onProgress(p) {
  if (p.status !== 'progress' || !p.total) return;
  loaded.set(p.file + p.name, [p.loaded, p.total]);
  let got = 0, total = 0;
  for (const [l, t] of loaded.values()) { got += l; total += t; }
  postMessage({ type: 'progress', pct: Math.min(99, Math.floor((100 * got) / Math.max(total, EXPECTED_BYTES))) });
}

// iPhone Safari reloads a tab that uses too much memory, and a model briefly takes about twice its size while it
// loads. So only one model is in memory at a time: each detection runs ECAPA and frees it, then does the same with
// Whisper. After the first download both come from the browser cache.
// The speech detector is tiny (2 MB), so it stays loaded.
const loadVad = () => PreTrainedModel.from_pretrained(VAD.id, {
  device: 'wasm', progress_callback: onProgress, revision: VAD.revision, config: { model_type: 'custom' }, dtype: 'fp32',
});
const loadEcapa = () => PreTrainedModel.from_pretrained(ECAPA.id, {
  device: 'wasm', progress_callback: onProgress, revision: ECAPA.revision,
  config: { model_type: 'custom' }, subfolder: '', model_file_name: 'voxlingua107', dtype: 'int8',
});
async function loadWhisper() {
  const m = await WhisperForConditionalGeneration.from_pretrained(WHISPER.id, {
    device: 'wasm', progress_callback: onProgress, revision: WHISPER.revision,
    dtype: { encoder_model: 'uint8', decoder_model_merged: 'q8' },
    // ONNX Runtime's load-time optimizations unpack the decoder's 8-bit word table into 32-bit copies: with them the
    // memory peak of a check in Chrome is 366 MB instead of 272, too much for an iPhone. Without them Whisper is ~15% slower.
    session_options: { graphOptimizationLevel: 'disabled' },
  });
  // Let generate() reuse the encoder output we already computed (pinned 4.3.2 drops unknown inputs otherwise).
  m.forward_params.push('encoder_outputs');
  return m;
}
async function withModel(loadModel, use) {
  const model = await loadModel();
  try { return await use(model); } finally { await model.dispose(); }
}

function load() {
  loading ??= (async () => {
    // First tap: download the models into the cache, one after the other, and check that they load.
    vad ??= await loadVad();
    await withModel(loadEcapa, () => {});
    processor = await AutoProcessor.from_pretrained(WHISPER.id, { revision: WHISPER.revision });
    await withModel(loadWhisper, (whisper) => {
      const gc = whisper.generation_config;
      whisperLangs = Object.entries(gc.lang_to_id).map(([tok, id]) => [tok.slice(2, -2), id]); // '<|en|>' -> 'en'
      sot = gc.decoder_start_token_id;
    });
    postMessage({ type: 'ready' });
  })();
  loading.catch(() => { loading = null; }); // allow a retry after a failed download
  return loading;
}

// The app asks for this when it starts recording, so ECAPA loads during the 8 s of listening, not after them.
let ecapaNext = null;
function prepare() {
  if (!ecapaNext) {
    ecapaNext = load().then(loadEcapa);
    ecapaNext.catch(() => { ecapaNext = null; }); // the detection retries the load
  }
  return ecapaNext;
}

const top = (dist) => Object.entries(dist).sort((a, b) => b[1] - a[1]);

// Just the speech of the clip (null if there is too little): Silero VAD scores every 32 ms frame.
async function speechOnly(samples, rms) {
  const gain = VAD_RMS / rms;
  const n = Math.floor(samples.length / FRAME);
  const sr = new Tensor('int64', BigInt64Array.from([16000n]), []);
  let state = new Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
  let prev = new Float32Array(CONTEXT);
  const keep = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const input = new Float32Array(CONTEXT + FRAME);
    input.set(prev);
    for (let j = 0; j < FRAME; j++) input[CONTEXT + j] = samples[i * FRAME + j] * gain;
    prev = input.slice(-CONTEXT);
    const { output, stateN } = await vad({ input: new Tensor('float32', input, [1, input.length]), sr, state });
    state = stateN;
    if (output.data[0] > SPEECH_P) keep.fill(1, Math.max(0, i - SPEECH_PAD), i + SPEECH_PAD + 1);
  }
  const kept = keep.reduce((a, b) => a + b, 0);
  if (kept * FRAME < MIN_SPEECH_S * 16000) return null;
  const speech = new Float32Array(kept * FRAME);
  for (let i = 0, o = 0; i < n; i++) {
    if (keep[i]) { speech.set(samples.subarray(i * FRAME, (i + 1) * FRAME), o); o += FRAME; }
  }
  return speech;
}

// Posts the language as soon as it is known, then the heard words as a second message.
async function detect(id, clip) {
  let sum = 0;
  for (const x of clip) sum += x * x;
  const rms = Math.sqrt(sum / clip.length);
  if (rms < QUIET_RMS) { postMessage({ type: 'result', id, quiet: true }); return; }

  const ms = {}; // time of each stage, shown in the app's Info screen
  let t = performance.now();
  const lap = (stage) => { const now = performance.now(); ms[stage] = Math.round(now - t); t = now; };

  const speech = await speechOnly(clip, rms);
  lap('vad');
  if (!speech) { postMessage({ type: 'result', id, quiet: true, noSpeech: true, ms }); return; }

  // ECAPA: a pure language classifier over 107 languages (fbank features are computed inside the graph).
  const ecapa = await prepare();
  ecapaNext = null; // the next check loads it again
  lap('wait');
  let e;
  try {
    const { logits } = await ecapa({ audio: new Tensor('float32', speech, [1, speech.length]) });
    e = Object.fromEntries(softmax(Array.from(logits.data)).map((p, i) => [ECAPA_CODES[i], p]));
  } finally {
    await ecapa.dispose();
  }
  lap('ecapa');

  // The processor pads to 30 s; the encoder from this site takes just the 8 s window (a shorter clip stays padded).
  const input_features = (await processor(clip)).input_features.slice(null, null, [0, WINDOW_FRAMES]);
  await withModel(loadWhisper, async (whisper) => {
    lap('whisperLoad');
    // Whisper: encoder once; one decoder step after <|startoftranscript|> gives the language distribution.
    const encOut = await whisper.sessions.model.run({ input_features: input_features.ort_tensor });
    const enc = new Tensor(encOut.last_hidden_state);
    const step = await whisper({
      encoder_outputs: enc,
      decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]),
    });
    const V = step.logits.dims.at(-1);
    const row = step.logits.data.subarray(step.logits.data.length - V);
    const pw = softmax(whisperLangs.map(([, id]) => row[id]));
    const w = Object.fromEntries(whisperLangs.map(([code], i) => [code, pw[i]]));

    // Fusion: normalised geometric mean.
    const fused = {};
    let z = 0;
    for (const code of ECAPA_CODES) z += fused[code] = Math.sqrt(Math.max(w[code] ?? 0, FLOOR) * Math.max(e[code], FLOOR));
    for (const code in fused) fused[code] /= z;
    const ranked = top(fused);
    const [lang, p] = ranked[0];
    const agree = top(w)[0][0] === lang && top(e)[0][0] === lang;
    const confident = (agree && p >= AGREE_P) || (p >= CONFIDENT_P && Math.max(w[lang] ?? 0, e[lang]) >= SURE_P);
    const words = confident && lang in w;
    lap('whisper');
    postMessage({ type: 'result', id, top3: ranked.slice(0, 3).map(([code, p]) => ({ code, p })), confident, words, ms });
    if (!words) return;

    let text = '';
    try {
      const ids = await whisper.generate({
        inputs: input_features, encoder_outputs: enc, language: lang, task: 'transcribe', max_new_tokens: 24,
      });
      text = processor.tokenizer.batch_decode(ids, { skip_special_tokens: true })[0].trim();
    } finally {
      lap('words');
      postMessage({ type: 'words', id, text, ms: ms.words });
    }
  });
}

// One message at a time, so a new check never loads a model while the words of the last one are still running.
let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
async function handle(data) {
  try {
    if (data.type === 'load') {
      await load();
      prepare();
    }
    if (data.type === 'detect') {
      await load();
      await detect(data.id, data.samples);
    }
  } catch (err) {
    postMessage({ type: 'error', id: data.id, message: String(err?.message ?? err) });
  }
}
