import { languageName, isoCode, factsFor, wordsLookRight } from './languages.js';

const LISTEN_MS = 8000;
const MIN_LISTEN_S = 3; // a second tap stops listening early; less than this is too little to tell a language
const SHORTFALL_S = 2; // decoded clip this much shorter than the listening time = broken recording (iOS 26.0–26.1 bug)
const HISTORY_KEY = 'langdar.history';
const HISTORY_MAX = 10;
const BUSY_KEY = 'langdar.busy'; // set while a check runs; still set on load = the browser reloaded the page mid-check
// Set after such a reload: use the smaller Whisper model on this device from now on. Renamed when the models shrank,
// so that every phone tries the default model again.
const LITE_KEY = 'langdar.lite2';

const $ = (id) => document.getElementById(id);
const ui = {
  listen: $('listen'), label: $('listen-label'), status: $('status'), hint: $('hint'),
  answer: $('answer'), title: $('answer-title'), langs: $('langs'),
  wordsBox: $('words-box'), words: $('words'), speed: $('speed'), factsBox: $('facts-box'), factsTitle: $('facts-title'), facts: $('facts'),
  ok: $('ok'), info: $('info'), history: $('history'), historyList: $('history-list'), historyEmpty: $('history-empty'),
  infoBtn: $('info-btn'), historyBtn: $('history-btn'),
};

// ---- Memory check: a phone browser reloads a page that uses too much memory, without any error ----
let crashed = false;
let switchedToLite = false;
let lite = false;
try {
  crashed = localStorage.getItem(BUSY_KEY) !== null;
  localStorage.removeItem(BUSY_KEY);
  if (crashed && localStorage.getItem(LITE_KEY) === null) {
    localStorage.setItem(LITE_KEY, '1');
    switchedToLite = true;
  }
  lite = localStorage.getItem(LITE_KEY) !== null;
} catch { /* storage off: always the default model */ }

// ---- Worker with both models ----
const worker = new Worker(new URL(lite ? './worker.js?lite' : './worker.js', import.meta.url), { type: 'module' });
let models = 'idle'; // idle | loading | ready
let downloadPct = 0;
let nextId = 1;
const pending = new Map();
let onModelProgress = null;

worker.onmessage = ({ data }) => {
  if (data.type === 'progress') { downloadPct = data.pct; onModelProgress?.(); return; }
  if (data.type === 'words') { showWords(data); return; }
  if (data.type === 'ready') { models = 'ready'; onModelProgress?.(); return; }
  if (data.type === 'error' && !data.id) { models = 'idle'; onModelProgress?.(new Error(data.message)); return; }
  const p = pending.get(data.id);
  if (!p) return;
  pending.delete(data.id);
  data.type === 'error' ? p.reject(new Error(data.message)) : p.resolve(data);
};
worker.onerror = (e) => {
  for (const p of pending.values()) p.reject(new Error(e.message || 'The detector failed to start.'));
  pending.clear();
};

// Every tap: the first one starts the ~100 MB download; each one has the worker load its first model while we record.
function prepareModels() {
  if (models === 'idle') models = 'loading';
  worker.postMessage({ type: 'load' });
}

function detect(samples) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ type: 'detect', id, samples }, [samples.buffer]);
  });
}

// ---- Recording: raw mic, 8 s or until a second tap, then every track is stopped ----
let stopListening = null; // set while recording: a second tap calls it

async function record(onStart) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new UserError("This browser can't record audio.");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    if (err.name === 'NotAllowedError') throw new UserError('Microphone access is off. Allow it for this site and tap again.');
    throw new UserError("Couldn't start the microphone.");
  }
  try {
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    const start = performance.now();
    onStart();
    await new Promise((resolve) => {
      stopListening = resolve;
      setTimeout(resolve, LISTEN_MS);
    });
    stopListening = null;
    rec.stop();
    await stopped;
    return { blob: new Blob(chunks, { type: rec.mimeType }), seconds: (performance.now() - start) / 1000 };
  } finally {
    stopListening = null;
    stream.getTracks().forEach((t) => t.stop());
  }
}

async function decode(blob, minSeconds) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (buf.duration < minSeconds) throw new UserError('The recording came out too short. Try again.');
    return buf.getChannelData(0).slice();
  } catch (err) {
    throw err instanceof UserError ? err : new UserError("Couldn't read the recording. Try again.");
  } finally {
    ctx.close();
  }
}

class UserError extends Error {}

// ---- Main flow ----
let busy = false;
let wordsRunning = false; // the worker still picks out the words of the last answer: keep the memory check on

function setStatus(text) { ui.status.textContent = text; }

function waitForModels() {
  return new Promise((resolve, reject) => {
    const check = (err) => {
      if (err || models === 'idle') { onModelProgress = null; reject(new UserError("Couldn't download the language models. Check the connection and tap again.")); return; }
      if (models === 'ready') { onModelProgress = null; resolve(); return; }
      setStatus(downloadPct < 99 ? `Downloading language models… ${downloadPct}%` : 'Preparing the models…');
    };
    onModelProgress = check;
    check();
  });
}

async function listen() {
  if (stopListening) { stopListening(); return; } // second tap while listening
  if (busy) return;
  busy = true;
  try { localStorage.setItem(BUSY_KEY, '1'); } catch { /* storage off */ }
  closeAnswer();
  prepareModels();
  ui.listen.disabled = true; // until the microphone is on
  setStatus('Starting the microphone…');
  try {
    const { blob, seconds } = await record(() => {
      // The ring starts only now: iPhone may first ask for microphone access.
      ui.listen.disabled = false;
      ui.listen.style.setProperty('--listen-ms', `${LISTEN_MS}ms`);
      ui.listen.classList.add('listening');
      ui.label.textContent = 'Listening…';
      setStatus('Hold the phone towards the voices. Tap again to stop.');
    });
    const heard = performance.now();
    ui.listen.disabled = true;
    ui.listen.classList.remove('listening');
    if (seconds < MIN_LISTEN_S) throw new UserError(`Too short to tell. Let Langdar listen for at least ${MIN_LISTEN_S} seconds.`);
    ui.listen.classList.add('thinking');
    ui.label.textContent = 'Thinking…';
    const samples = await decode(blob, seconds - SHORTFALL_S);
    if (models !== 'ready') await waitForModels();
    setStatus('Comparing with 107 languages…');
    const res = await detect(samples);
    wordsRunning = Boolean(res.words);
    if (!res.quiet) speed = { ...res.ms, id: res.id, answer: performance.now() - heard }; // a check without speech keeps the last numbers
    showAnswer(res);
    setStatus('Tap to listen again.');
  } catch (err) {
    setStatus(err instanceof UserError ? err.message : `Something went wrong: ${err.message}`);
  } finally {
    ui.listen.classList.remove('listening', 'thinking');
    ui.label.textContent = 'Tap to listen';
    ui.listen.disabled = false;
    busy = false;
    if (!wordsRunning) try { localStorage.removeItem(BUSY_KEY); } catch { /* storage off */ }
  }
}

// ---- Answer ----
const pct = (p) => (p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// The answer comes first; the heard words follow a moment later (showWords).
let shown = null; // { id, code } of a confident answer on screen that still waits for its words

function showAnswer(res) {
  shown = null;
  ui.langs.replaceChildren();
  ui.wordsBox.hidden = true;
  ui.factsBox.hidden = true;
  ui.title.classList.toggle('unsure', !res.confident);
  ui.langs.classList.toggle('unsure-list', !res.confident);

  if (res.quiet) {
    ui.title.textContent = res.noSpeech ? "Didn't hear anyone talking" : "Didn't hear anything";
    ui.title.classList.add('unsure');
    ui.langs.append(el('li', { className: 'note', textContent: res.noSpeech
      ? 'Music and noise don’t count. Try again closer to the people talking.'
      : 'Try again closer to the people talking.' }));
  } else {
    ui.title.textContent = res.confident ? 'This sounds like' : 'Not sure. Best guesses:';
    for (const { code, p } of res.top3) {
      const bar = el('span', { className: 'bar' }, el('i', { style: `width:${Math.max(2, p * 100)}%` }));
      ui.langs.append(el('li', { className: 'lang' },
        el('span', { className: 'lang-name', textContent: languageName(code) }),
        el('span', { className: 'lang-p', textContent: pct(p) }),
        bar));
    }
    if (res.confident) {
      const code = res.top3[0].code;
      if (res.words) {
        shown = { id: res.id, code };
        ui.words.textContent = 'Picking out words…';
        ui.words.classList.add('pending');
        ui.words.removeAttribute('lang');
        ui.wordsBox.hidden = false;
      }
      showFacts(code);
      addToHistory(code);
    }
  }
  ui.answer.hidden = false;
  ui.answer.querySelector('.sheet-body').scrollTop = 0;
  ui.ok.focus();
}

function showWords({ id, text, ms }) {
  wordsRunning = false;
  if (!busy) try { localStorage.removeItem(BUSY_KEY); } catch { /* storage off */ } // a new check keeps its own
  if (speed && speed.id === id) speed.words = ms;
  if (!shown || shown.id !== id) return; // the answer was closed or replaced
  const { code } = shown;
  shown = null;
  if (!text || !wordsLookRight(code, text)) { ui.wordsBox.hidden = true; return; }
  ui.words.textContent = text;
  ui.words.classList.remove('pending');
  ui.words.lang = isoCode(code);
}

function showFacts(code) {
  const facts = factsFor(code);
  const name = languageName(code);
  ui.factsTitle.textContent = `About ${name}`;
  ui.facts.replaceChildren();
  if (!facts) {
    ui.facts.append(el('dd', { textContent: `No facts about ${name} yet.` }));
  } else {
    const say = ([text, tr]) => {
      const dd = el('dd', {}, el('span', { textContent: text, lang: isoCode(code) }));
      if (tr) dd.append(' ', el('span', { className: 'tr', textContent: `(${tr})` }));
      return dd;
    };
    const rows = [
      ['Family', facts.family], ['Related', facts.related], ['Speakers', facts.speakers],
      ['Where', facts.where], ['Script', facts.script],
    ];
    for (const [k, v] of rows) ui.facts.append(el('dt', { textContent: k }), el('dd', { textContent: v }));
    ui.facts.append(el('dt', { textContent: 'Hello' }), say(facts.hello));
    ui.facts.append(el('dt', { textContent: 'Thank you' }), say(facts.thanks));
  }
  ui.factsBox.hidden = false;
}

function closeAnswer() {
  ui.answer.hidden = true;
  shown = null;
}

// ---- Speed of the last check, at the end of Info: to see where the time goes on a phone ----
let speed = null;
const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
function renderSpeed() {
  if (!speed) return;
  const { answer, words, vad, wait, ecapa, whisperLoad, whisper } = speed;
  ui.speed.textContent = `Last check on this device: the answer came ${sec(answer)} after listening`
    + (words != null ? `, the words ${sec(words)} later` : '')
    + `. Speech detector ${sec(vad)}, waiting for models ${sec(wait)}, language classifier ${sec(ecapa)}, `
    + `loading Whisper ${sec(whisperLoad)}, Whisper ${sec(whisper)}.`;
  ui.speed.hidden = false;
}

// ---- History: last 10 confident answers, language + time only, this device only ----
function readHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) ?? []; } catch { return []; }
}

function addToHistory(lang) {
  const items = [{ lang, t: Date.now() }, ...readHistory()].slice(0, HISTORY_MAX);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items)); } catch { /* storage off: skip */ }
}

const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
function renderHistory() {
  const items = readHistory();
  ui.historyList.replaceChildren(...items.map(({ lang, t }) => el('li', {},
    el('span', { textContent: languageName(lang) }),
    el('time', { dateTime: new Date(t).toISOString(), textContent: when.format(t) }))));
  ui.historyEmpty.hidden = items.length > 0;
}

// ---- Screens behind the corner buttons (a second tap closes) ----
function toggleScreen(screen, btn) {
  const open = screen.hidden;
  for (const [s, b] of [[ui.info, ui.infoBtn], [ui.history, ui.historyBtn]]) {
    s.hidden = true;
    b.setAttribute('aria-expanded', 'false');
  }
  if (open) {
    if (screen === ui.history) renderHistory();
    if (screen === ui.info) renderSpeed();
    screen.hidden = false;
    screen.scrollTop = 0;
    btn.setAttribute('aria-expanded', 'true');
  }
}

ui.listen.addEventListener('click', listen);
ui.ok.addEventListener('click', closeAnswer);
ui.infoBtn.addEventListener('click', () => toggleScreen(ui.info, ui.infoBtn));
ui.historyBtn.addEventListener('click', () => toggleScreen(ui.history, ui.historyBtn));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!ui.info.hidden) toggleScreen(ui.info, ui.infoBtn);
  else if (!ui.history.hidden) toggleScreen(ui.history, ui.historyBtn);
  else closeAnswer();
});

// iOS Safari only: suggest installing first (the Home Screen app keeps its own storage).
if (navigator.standalone === false) ui.hint.hidden = false;

if (switchedToLite) {
  setStatus("The last check didn't finish: the phone ran short of memory. Langdar switched to a lighter model. Tap to try again.");
} else if (crashed) {
  setStatus("The last check didn't finish: the phone ran short of memory. Close other apps and tabs, then try again.");
}

// Debug hook for local tests only (http://localhost): run the detector on a clip URL and show the answer.
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
  window.langdarTest = async (url) => {
    prepareModels();
    const samples = await decode(await (await fetch(url)).blob(), 0);
    if (models !== 'ready') await waitForModels();
    const t = performance.now();
    const res = await detect(samples.slice(0, 16000 * 8));
    if (!res.quiet) speed = { ...res.ms, id: res.id, answer: performance.now() - t };
    showAnswer(res);
    setStatus('Tap to listen again.');
    return { ms: Math.round(performance.now() - t), ...res };
  };
}
