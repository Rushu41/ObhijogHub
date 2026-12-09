"""Minimal ONNX reader (protobuf wire format), enough to export the BlazeFace graph and weights.

The `onnx` package is not needed: only the fields used by small convolutional models are decoded.
"""
import struct

import numpy as np


def _varint(buf, i):
    shift = result = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if not b & 0x80:
            return result, i
        shift += 7


def _fields(buf):
    i = 0
    while i < len(buf):
        key, i = _varint(buf, i)
        field, wire = key >> 3, key & 7
        if wire == 0:
            value, i = _varint(buf, i)
        elif wire == 1:
            value, i = buf[i:i + 8], i + 8
        elif wire == 2:
            n, i = _varint(buf, i)
            value, i = buf[i:i + n], i + n
        elif wire == 5:
            value, i = buf[i:i + 4], i + 4
        else:
            raise ValueError(f'unsupported wire type {wire}')
        yield field, wire, value


def _signed(v):
    return v - (1 << 64) if v >= 1 << 63 else v


def _packed_varints(value):
    out, i = [], 0
    while i < len(value):
        v, i = _varint(value, i)
        out.append(_signed(v))
    return out


DTYPES = {1: np.float32, 6: np.int32, 7: np.int64, 10: np.float16}


def tensor(buf):
    dims, dtype, name, raw, floats, int64s = [], 1, '', None, [], []
    for f, w, v in _fields(buf):
        if f == 1:
            dims += _packed_varints(v) if w == 2 else [_signed(v)]
        elif f == 2:
            dtype = v
        elif f == 8:
            name = v.decode()
        elif f == 9:
            raw = bytes(v)
        elif f == 4:
            floats += list(struct.unpack(f'<{len(v) // 4}f', v)) if w == 2 else [struct.unpack('<f', v)[0]]
        elif f == 7:
            int64s += _packed_varints(v) if w == 2 else [_signed(v)]
    if raw is not None:
        array = np.frombuffer(raw, dtype=DTYPES[dtype]).copy()
    elif dtype == 7:
        array = np.array(int64s, dtype=np.int64)
    else:
        array = np.array(floats, dtype=np.float32)
    return name, array.reshape(dims) if dims else array


def attribute(buf):
    name, out = '', None
    ints, floats = [], []
    for f, w, v in _fields(buf):
        if f == 1:
            name = v.decode()
        elif f == 2:
            out = struct.unpack('<f', v)[0]
        elif f == 3:
            out = _signed(v)
        elif f == 4:
            out = v.decode(errors='replace')
        elif f == 5:
            out = tensor(v)[1].tolist()
        elif f == 7:
            floats += list(struct.unpack(f'<{len(v) // 4}f', v)) if w == 2 else [struct.unpack('<f', v)[0]]
        elif f == 8:
            ints += _packed_varints(v) if w == 2 else [_signed(v)]
    if ints:
        out = ints
    if floats:
        out = floats
    return name, out


def node(buf):
    n = {'inputs': [], 'outputs': [], 'op': '', 'attrs': {}}
    for f, _, v in _fields(buf):
        if f == 1:
            n['inputs'].append(v.decode())
        elif f == 2:
            n['outputs'].append(v.decode())
        elif f == 4:
            n['op'] = v.decode()
        elif f == 5:
            k, val = attribute(v)
            n['attrs'][k] = val
    return n


def value_name(buf):
    for f, _, v in _fields(buf):
        if f == 1:
            return v.decode()
    return ''


def read_model(path):
    with open(path, 'rb') as f:
        data = f.read()
    graph = next(v for f, _, v in _fields(data) if f == 7)
    nodes, weights, inputs, outputs = [], {}, [], []
    for f, _, v in _fields(graph):
        if f == 1:
            nodes.append(node(v))
        elif f == 5:
            k, arr = tensor(v)
            weights[k] = arr
        elif f == 11:
            inputs.append(value_name(v))
        elif f == 12:
            outputs.append(value_name(v))
    return {'nodes': nodes, 'weights': weights, 'inputs': [i for i in inputs if i not in weights], 'outputs': outputs}
