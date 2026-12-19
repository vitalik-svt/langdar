# Models served from this site

Langdar loads most model files from Hugging Face. These three are trimmed copies served from this site instead, so the
models fit the memory a phone browser allows. `make_models.py` rebuilds them from the pinned sources.

| File | Source | Change |
|---|---|---|
| `whisper-base-encoder-8s.onnx` | [onnx-community/whisper-base](https://huggingface.co/onnx-community/whisper-base) `onnx/encoder_model_uint8.onnx`, rev `27a07b4` | Takes clips shorter than 30 s |
| `whisper-tiny-encoder-8s.onnx` | [onnx-community/whisper-tiny](https://huggingface.co/onnx-community/whisper-tiny) `onnx/encoder_model_uint8.onnx`, rev `ff41770` | Takes clips shorter than 30 s |
| `voxlingua107-int8.onnx` | [polvallverdu/voxlingua107-onnx](https://huggingface.co/polvallverdu/voxlingua107-onnx) `voxlingua107.onnx`, rev `80978d1` | Conv weights quantized to 8 bits: 87 MB → 24 MB |

- **Whisper encoder.** The original adds a fixed table of 1500 positions, so it only accepts 30 s of audio. Langdar's
  clip is 8 s, so 22 s of it were padding. The change slices that table to the input length, and the encoder then
  processes only the real 8 s. On the test clips the language answer stayed the same, the encoder got ~4x faster, and
  its memory dropped.
- **VoxLingua107 classifier.** Dynamic int8 quantization of the convolutions. The built-in feature extractor stays
  fp32. On 35 test clips the top answer was the same in 34 of them; the one that differed was music.

## Licences
- Whisper: © OpenAI, [MIT](https://github.com/openai/whisper/blob/main/LICENSE).
- VoxLingua107 ECAPA-TDNN: © SpeechBrain, [Apache 2.0](https://huggingface.co/speechbrain/lang-id-voxlingua107-ecapa).
  ONNX export by polvallverdu, Apache 2.0. Modified as described above.
