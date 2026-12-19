# Rebuilds the three model files in this folder from their pinned sources on Hugging Face.
# Needs: pip install onnx onnxruntime. Run from the repository root: python3 models/make_models.py
import os
import tempfile
import urllib.request

import onnx
from onnx import TensorProto, helper
from onnxruntime.quantization import QuantType, quantize_dynamic

HF = 'https://huggingface.co'
OUT = os.path.dirname(os.path.abspath(__file__))
WHISPER = {
    'whisper-base-encoder-8s.onnx': 'onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    'whisper-tiny-encoder-8s.onnx': 'onnx-community/whisper-tiny/resolve/ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
}
ECAPA = 'polvallverdu/voxlingua107-onnx/resolve/80978d1e54491a9e05d4512e41b54626b87803f2/voxlingua107.onnx'
ECAPA_STFT = ['node_Conv_416', 'node_Conv_417']  # fixed cos/sin kernels of the built-in feature extractor: kept fp32


def download(path, tmp):
    dst = os.path.join(tmp, path.replace('/', '_'))
    urllib.request.urlretrieve(f'{HF}/{path}', dst)
    return dst


def short_input(src, dst):
    """Whisper's encoder adds a fixed table of 1500 positions (30 s). Slice it to the input length instead,
    so the encoder takes any clip up to 30 s and does not have to process 22 s of padding."""
    m = onnx.load(src)
    nodes = m.graph.node
    add = next(n for n in nodes if n.op_type == 'Add' and 'embed_positions.weight' in n.input)
    x = next(i for i in add.input if i != 'embed_positions.weight')
    const = lambda name, v: helper.make_node(
        'Constant', [], [name], value=helper.make_tensor(name, TensorProto.INT64, [1], [v]))
    new = [
        helper.make_node('Shape', [x], ['pos/shape']),
        const('pos/zero', 0), const('pos/one', 1), const('pos/two', 2),
        helper.make_node('Slice', ['pos/shape', 'pos/one', 'pos/two', 'pos/zero'], ['pos/len']),
        helper.make_node('Slice', ['embed_positions.weight', 'pos/zero', 'pos/len', 'pos/zero'], ['pos/table']),
    ]
    add.input[list(add.input).index('embed_positions.weight')] = 'pos/table'
    at = list(nodes).index(add)
    for k, n in enumerate(new):
        nodes.insert(at + k, n)
    onnx.checker.check_model(m)
    onnx.save(m, dst)


with tempfile.TemporaryDirectory() as tmp:
    for name, repo in WHISPER.items():
        short_input(download(f'{repo}/onnx/encoder_model_uint8.onnx', tmp), os.path.join(OUT, name))
    quantize_dynamic(download(ECAPA, tmp), os.path.join(OUT, 'voxlingua107-int8.onnx'),
                     op_types_to_quantize=['Conv'], nodes_to_exclude=ECAPA_STFT, weight_type=QuantType.QUInt8)
print('done')
