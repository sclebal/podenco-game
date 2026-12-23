"""Makes src/assets/dog-rig.glb lighter without changing what is seen. Run it on a freshly generated rig:
   python3 tools/slim_dog.py src/assets/dog-rig.glb   (numpy and Pillow; safe to run twice)

It drops what the game never draws (the whiskers), stores normals, weights, UVs and rotations as integers,
keeps two keys on the tracks that never move and halves the coat texture: the shader in
src/render/painted/style.ts never reads its full-size level. Cloudflare does not compress .glb, so
every byte here goes over the network."""
import io, json, struct, sys
import numpy as np
from PIL import Image

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
SIZES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
WIDTH = 1024  # of the coat texture

path = sys.argv[1]
data = open(path, 'rb').read()
length = struct.unpack('<I', data[12:16])[0]
gltf = json.loads(data[20:20 + length])
binary = data[28 + length:]
accessors, views = gltf['accessors'], gltf['bufferViews']

def view_bytes(i):
    v = views[i]
    return binary[v.get('byteOffset', 0):][:v['byteLength']]

def read(i):
    a, v = accessors[i], views[accessors[i]['bufferView']]
    n, t = SIZES[a['type']], TYPES[a['componentType']]
    step = v.get('byteStride', n * t().itemsize)
    raw = view_bytes(a['bufferView'])[a.get('byteOffset', 0):]
    return np.array([np.frombuffer(raw, t, n, k * step) for k in range(a['count'])])

arrays = [read(i) for i in range(len(accessors))]

def add(values, like, component, normalized):
    accessors.append({**{k: like[k] for k in ('type',)}, 'componentType': component, 'count': len(values), **({'normalized': True} if normalized else {})})
    arrays.append(values.astype(TYPES[component]))
    return len(accessors) - 1

# Whiskers: with an outline they looked like wires, so the game removed them on load.
drop = {i for i, m in enumerate(gltf['meshes']) if m['name'] == 'whiskers'}
for node in gltf['nodes']:
    if node.get('mesh') in drop:
        del node['mesh'], node['skin']
assert all(i == len(gltf['meshes']) - 1 for i in drop), 'whiskers is expected last'
gltf['meshes'] = [m for i, m in enumerate(gltf['meshes']) if i not in drop]

for mesh in gltf['meshes']:
    for p in mesh['primitives']:
        attributes = p['attributes']
        for name, i in list(attributes.items()):
            if accessors[i]['componentType'] != 5126:
                continue
            x = arrays[i].astype(np.float64)
            if name == 'NORMAL':  # under half a degree of error
                attributes[name] = add(np.round(x * 127), accessors[i], 5120, True)
            elif name == 'TEXCOORD_0':
                assert x.min() >= 0 and x.max() <= 1
                attributes[name] = add(np.round(x * 65535), accessors[i], 5123, True)
            elif name == 'WEIGHTS_0':
                w = np.round(x * 65535).astype(np.int64)
                w[np.arange(len(w)), w.argmax(1)] += 65535 - w.sum(1)  # they still add up to one
                attributes[name] = add(w, accessors[i], 5123, True)

still = {}  # first and last time of a track -> accessor
for animation in gltf['animations']:
    for channel in animation['channels']:
        sampler = animation['samplers'][channel['sampler']]
        i, t = sampler['output'], sampler['input']
        x = arrays[i]
        if len(x) > 2 and (x == x[0]).all() and sampler.get('interpolation', 'LINEAR') == 'LINEAR':
            ends = arrays[t][[0, -1]]
            key = ends.tobytes()
            if key not in still:
                still[key] = add(ends, accessors[t], 5126, False)
                accessors[still[key]].update(min=[float(ends[0, 0])], max=[float(ends[1, 0])])
            sampler['input'] = still[key]
            sampler['output'] = i = add(x[:2], accessors[i], accessors[i]['componentType'], accessors[i].get('normalized', False))
        if channel['target']['path'] == 'rotation' and accessors[i]['componentType'] == 5126:
            sampler['output'] = add(np.round(arrays[i].astype(np.float64) * 32767), accessors[i], 5122, True)

# Rebuild the buffer with only what is still referenced.
out, kept_views, kept, renamed = bytearray(), [], [], {}

def store(raw, **extra):
    out.extend(b'\0' * (-len(out) % 4))
    kept_views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw), **extra})
    out.extend(raw)
    return len(kept_views) - 1

def keep(i, target=None):
    if i not in renamed:
        a, x = dict(accessors[i]), arrays[i]
        row = x.shape[1] * x.itemsize
        extra = {'target': target} if target else {}
        if target == 34962 and row % 4:  # vertex attributes must be aligned to 4 bytes
            x = np.pad(x, ((0, 0), (0, (-row % 4) // x.itemsize)))
            extra['byteStride'] = x.shape[1] * x.itemsize
        a['bufferView'] = store(x.tobytes(), **extra)
        a.pop('byteOffset', None)
        renamed[i] = len(kept)
        kept.append(a)
    return renamed[i]

for mesh in gltf['meshes']:
    for p in mesh['primitives']:
        p['attributes'] = {name: keep(i, 34962) for name, i in p['attributes'].items()}
        p['indices'] = keep(p['indices'], 34963)
for skin in gltf['skins']:
    skin['inverseBindMatrices'] = keep(skin['inverseBindMatrices'])
for animation in gltf['animations']:
    for sampler in animation['samplers']:
        sampler['input'], sampler['output'] = keep(sampler['input']), keep(sampler['output'])

for image in gltf['images']:
    raw = view_bytes(image['bufferView'])
    picture = Image.open(io.BytesIO(raw))
    if picture.width > WIDTH:  # a box filter, like the mipmap the shader used to read
        assert picture.width == 2 * WIDTH and picture.height % 2 == 0
        small = io.BytesIO()
        picture.reduce(2).save(small, 'JPEG', quality=92, subsampling=0, optimize=True)
        raw = small.getvalue()
    image['bufferView'] = store(raw)

gltf['accessors'], gltf['bufferViews'] = kept, kept_views
gltf['buffers'] = [{'byteLength': len(out) + (-len(out) % 4)}]
for key in ('extensionsUsed', 'extensionsRequired'):
    gltf[key] = sorted(set(gltf.get(key, [])) | {'KHR_mesh_quantization'})
text = json.dumps(gltf, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
out.extend(b'\0' * (-len(out) % 4))
with open(path, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(out)))
    f.write(struct.pack('<II', len(text), 0x4E4F534A) + text + struct.pack('<II', len(out), 0x004E4942) + out)
print(f'{len(data)} -> {28 + len(text) + len(out)} bytes')
