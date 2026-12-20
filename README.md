# Langdar

Shazam for languages: tap, let it listen for 8 seconds, and Langdar tells which language is being spoken nearby. No translation.

**Try it:** https://vitalik-svt.github.io/langdar/ (on iPhone: ⋯ → Share → Add to Home Screen).

## Privacy
- Audio is processed on the device only. It is never stored and never sent anywhere.
- No backend, no accounts, no analytics.
- History keeps only the language and time of the last 10 answers, in the browser's local storage.
- The site, the library and the models are downloaded from GitHub Pages, jsDelivr and Hugging Face. They see the visitor's IP like any website; audio and results never go to them.
- Record people only with their consent.

## How it works
Two models run in the browser (WebAssembly, in a Web Worker) on the same 8-second clip:
- [Whisper base](https://huggingface.co/onnx-community/whisper-base) (OpenAI, MIT) via [transformers.js](https://github.com/huggingface/transformers.js) 4.3.2. It gives language probabilities from one decoder step and a short transcription of the heard words.
- [VoxLingua107 ECAPA-TDNN](https://huggingface.co/speechbrain/lang-id-voxlingua107-ecapa) (SpeechBrain, Apache 2.0; [ONNX export](https://huggingface.co/polvallverdu/voxlingua107-onnx)), a classifier over 107 languages.

Before them, a speech detector, [Silero VAD](https://huggingface.co/onnx-community/silero-vad) (MIT, 2 MB), scores every 32 ms of the clip at a fixed loudness. With less than a second of speech the answer is "Didn't hear anyone talking" (music and noise on the test clips get it). Otherwise ECAPA hears just the speech, which made it right more often in noise on the test clips; Whisper still gets the whole clip, since cutting out the pauses made it slightly worse.

The two models' distributions are combined with a geometric mean. The answer is confident when both models pick the same language with a combined score of at least 50%, or when they disagree but the combined score is at least 70% and one model alone is at least 95% sure; otherwise it says "Not sure" and shows the best guesses. The first run downloads about 100 MB, which the browser then caches.

To fit the memory a phone browser allows:
- the two models take turns: only one is loaded at a time;
- three model files are trimmed copies served from this site ([models/](models/README.md)): Whisper encoders that take the 8-second clip instead of a padded 30 s, and an 8-bit VoxLingua107 classifier;
- ONNX Runtime's load-time graph optimizations are off for Whisper: they unpack its 8-bit weights into 32-bit copies.

If the browser still reloads the page mid-check (out of memory), Langdar switches to [Whisper tiny](https://huggingface.co/onnx-community/whisper-tiny) on that device.

To answer sooner, the classifier loads while the app records, and the answer is shown as soon as the language is known; the heard words follow. History shows how long the last check took on the device.

## Files
- `index.html`, `style.css`: the screens.
- `app.js`: recording, answer, history, Info.
- `worker.js`: the models and the language decision.
- `languages.js`: language names and facts. Figures are approximate.
- `models/`: the trimmed model files and the script that makes them.
- `manifest.webmanifest`, `icons/`: installable web app.

## Run locally
```bash
python3 -m http.server 8765
```
Then open http://localhost:8765. The microphone needs `localhost` or HTTPS.

## Deploy
GitHub Pages serves the repository root as is; there is no build step.
