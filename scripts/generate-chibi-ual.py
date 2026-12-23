"""Génère un chibi low-poly skinné sur l'armature UAL de base.

Usage:
  blender -b --python scripts/generate-chibi-ual.py -- public/models/characters/chibi-ual.glb
"""
import bpy
import bmesh
import os
import sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '//export/chibi-ual.glb'
OUT = bpy.path.abspath(OUT)
os.makedirs(os.path.dirname(OUT), exist_ok=True)

BASE_GLTF = '/home/pascal2/code/codefun/public/models/characters/base-male/model.gltf'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BASE_GLTF)
arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
if arm is None:
    raise RuntimeError('Armature importée introuvable')
for obj in list(bpy.data.objects):
    if obj.type == 'MESH':
        bpy.data.objects.remove(obj, do_unlink=True)
arm.select_set(False)
print('Armature', arm.name, [b.name for b in arm.data.bones][:20])

# Matériaux plats.
def material(name, rgb):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    mat.diffuse_color = (*rgb, 1)
    return mat

M_SKIN = material('Skin', (0.88, 0.62, 0.48))
M_HAIR = material('Hair', (0.22, 0.12, 0.08))
M_TOP = material('Top', (0.18, 0.34, 0.62))
M_BOTTOM = material('Bottom', (0.22, 0.22, 0.25))
M_SHOES = material('Shoes', (0.16, 0.10, 0.08))
M_HAT = material('Hat', (0.58, 0.16, 0.12))
M_METAL = material('Metal', (0.55, 0.56, 0.60))
M_HAIR2 = material('Hair2', (0.52, 0.36, 0.14))
M_TOP2 = material('Top2', (0.66, 0.18, 0.14))
M_BOTTOM2 = material('Bottom2', (0.20, 0.22, 0.42))
M_SHOES2 = material('Shoes2', (0.10, 0.10, 0.12))
M_HAT2 = material('Hat2', (0.16, 0.24, 0.56))

# Helpers de création.
def new_mesh(name, material):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj

def add_box(obj, center, size, rot=None, group=None):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    created_verts = bmesh.ops.create_cube(bm, size=1.0)['verts']
    mat = Matrix.Translation(Vector(center))
    if rot is not None:
        mat = mat @ rot.to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=created_verts)
    start = len(obj.data.vertices)
    bm.to_mesh(obj.data)
    bm.free()
    if group:
        vg = obj.vertex_groups.get(group) or obj.vertex_groups.new(name=group)
        vg.add(list(range(start, len(obj.data.vertices))), 1.0, 'REPLACE')
    return obj

def add_ico(obj, center, radius, scale=(1, 1, 1), group=None, subdiv=1):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    created_verts = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)['verts']
    mat = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((*scale, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=created_verts)
    start = len(obj.data.vertices)
    bm.to_mesh(obj.data)
    bm.free()
    if group:
        vg = obj.vertex_groups.get(group) or obj.vertex_groups.new(name=group)
        vg.add(list(range(start, len(obj.data.vertices))), 1.0, 'REPLACE')
    return obj

def bone_point(name, end=False):
    b = arm.data.bones[name]
    return b.tail_local.copy() if end else b.head_local.copy()

def box_between(obj, start, end, width, material_group, extra=1.0):
    d = Vector(end) - Vector(start)
    length = max(d.length, 0.01)
    mid = (Vector(start) + Vector(end)) * 0.5
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return add_box(obj, mid, (width, width * extra, length), rot=rot, group=material_group)

def textured_material(name, path):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get('Principled BSDF')
    image = bpy.data.images.load(path, check_existing=True)
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = image
    tex.interpolation = 'Closest'
    links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    mat.blend_method = 'CLIP'
    return mat

def add_head_plane(name, path, corners, uvs, flip=False):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    verts = [bm.verts.new(Vector(c)) for c in corners]
    face = bm.faces.new(verts)
    uv_layer = bm.loops.layers.uv.verify()
    ordered_uvs = [(1 - u, v) for u, v in uvs] if flip else uvs
    for loop, uv in zip(face.loops, ordered_uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj.data.materials.append(textured_material(name + '_Mat', path))
    vg = obj.vertex_groups.new(name='Head')
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    return obj

head_center = (bone_point('Head') + bone_point('Head', True)) * 0.5 + Vector((0, 0, -0.02))

def add_textured_head():
    name = 'Head3D'
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    verts = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.28)['verts']
    for v in verts:
        x, y, z = v.co.x, v.co.y * 0.92, v.co.z * 1.05
        if z < 0:
            jaw = 0.68 + 0.32 * ((z + 0.28) / 0.28)
            x *= jaw
            y *= 0.92
        v.co = Vector((head_center.x + x, head_center.y + y, head_center.z + z))
    mats = [
        textured_material('HeadFront', HEAD_DIR + '/front.png'),
        textured_material('HeadBack', HEAD_DIR + '/back.png'),
        textured_material('HeadLeft', HEAD_DIR + '/left.png'),
        textured_material('HeadRight', HEAD_DIR + '/right.png'),
        M_SKIN,
    ]
    for mat in mats:
        obj.data.materials.append(mat)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        if n.y < -0.55:
            idx = 0
        elif n.y > 0.55:
            idx = 1
        elif n.x < -0.55:
            idx = 2
        elif n.x > 0.55:
            idx = 3
        else:
            idx = 4
        face.material_index = idx
        for loop in face.loops:
            co = loop.vert.co
            if idx == 0:
                uv = ((co.x - head_center.x) / 0.56 + 0.5, (co.z - head_center.z) / 0.58 + 0.5)
            elif idx == 1:
                uv = (0.5 - (co.x - head_center.x) / 0.56, (co.z - head_center.z) / 0.58 + 0.5)
            elif idx == 2:
                uv = ((co.y - head_center.y) / 0.50 + 0.5, (co.z - head_center.z) / 0.58 + 0.5)
            elif idx == 3:
                uv = (0.5 - (co.y - head_center.y) / 0.50, (co.z - head_center.z) / 0.58 + 0.5)
            else:
                uv = (0.5, 0.5)
            loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    # Oreilles low-poly.
    for sx in (-1, 1):
        ear_bm = bmesh.new()
        ear_verts = bmesh.ops.create_icosphere(ear_bm, subdivisions=1, radius=0.075)['verts']
        for v in ear_verts:
            v.co = Vector((head_center.x + sx * 0.285, head_center.y + 0.01, head_center.z + v.co.z * 0.9))
        ear_mesh = bpy.data.meshes.new(f'Ear_{sx}')
        ear_bm.to_mesh(ear_mesh)
        ear_bm.free()
        ear = bpy.data.objects.new(f'Ear_{sx}', ear_mesh)
        bpy.context.collection.objects.link(ear)
        ear.data.materials.append(M_SKIN)
        vg = ear.vertex_groups.new(name='Head')
        vg.add(list(range(len(ear.data.vertices))), 1.0, 'REPLACE')
        ear.parent = arm
        mod = ear.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm
        all_extra_ears.append(ear)
    vg = obj.vertex_groups.new(name='Head')
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    return obj

all_extra_ears = []
HEAD_DIR = '/home/pascal2/code/codefun/public/models/characters/heads'
HW, HD, HH = 0.46, 0.40, 0.54
hx, hy, hz = head_center.x, head_center.y, head_center.z
head3d = add_textured_head()

# Corps.
body = new_mesh('Body', M_SKIN)
# Cou séparé, un peu plus fin que la tête.
neck = new_mesh('Neck', M_SKIN)
box_between(neck, bone_point('spine_03'), head_center + Vector((0, 0, -0.20)), 0.17, 'neck_01')
# Torse : plusieurs boîtes pour suivre la colonne.
box_between(body, bone_point('pelvis'), bone_point('spine_01'), 0.30, 'pelvis')
box_between(body, bone_point('spine_01'), bone_point('spine_02'), 0.32, 'spine_01')
box_between(body, bone_point('spine_02'), bone_point('spine_03'), 0.34, 'spine_02')
# Pas de boîte de cou : la tête recouvre déjà le haut du torse.
# Bras.
for side in ('l', 'r'):
    box_between(body, bone_point(f'upperarm_{side}'), bone_point(f'lowerarm_{side}'), 0.12, f'upperarm_{side}')
    box_between(body, bone_point(f'lowerarm_{side}'), bone_point(f'hand_{side}'), 0.105, f'lowerarm_{side}')
    box_between(body, bone_point(f'hand_{side}'), bone_point(f'hand_{side}', True), 0.12, f'hand_{side}', 1.15)
# Jambes.
for side in ('l', 'r'):
    box_between(body, bone_point(f'thigh_{side}'), bone_point(f'calf_{side}'), 0.15, f'thigh_{side}')
    box_between(body, bone_point(f'calf_{side}'), bone_point(f'foot_{side}'), 0.13, f'calf_{side}')

# Cheveux : calotte + mèches.
hair = new_mesh('Hair_1', M_HAIR)
add_ico(hair, head_center + Vector((0, 0.055, 0.085)), 0.270, scale=(1.02, 1.0, 0.85), group='Head', subdiv=2)
add_box(hair, head_center + Vector((0, -0.18, 0.16)), (0.36, 0.08, 0.08), group='Head')

# Haut.
top = new_mesh('Top_1', M_TOP)
box_between(top, bone_point('pelvis') + Vector((0, 0, 0.06)), bone_point('spine_01'), 0.36, 'pelvis', 1.15)
box_between(top, bone_point('spine_01'), bone_point('spine_02'), 0.38, 'spine_01', 1.15)
box_between(top, bone_point('spine_02'), bone_point('spine_03'), 0.40, 'spine_02', 1.15)
for side in ('l', 'r'):
    box_between(top, bone_point(f'upperarm_{side}'), bone_point(f'lowerarm_{side}'), 0.15, f'upperarm_{side}', 1.15)

# Bas.
bottom = new_mesh('Bottom_1', M_BOTTOM)
box_between(bottom, bone_point('pelvis') - Vector((0, 0, 0.02)), bone_point('spine_01'), 0.36, 'pelvis', 1.2)
for side in ('l', 'r'):
    box_between(bottom, bone_point(f'thigh_{side}'), bone_point(f'calf_{side}'), 0.18, f'thigh_{side}', 1.12)

# Chaussures.
shoes = new_mesh('Shoes_1', M_SHOES)
for side in ('l', 'r'):
    foot = bone_point(f'foot_{side}')
    add_box(shoes, foot + Vector((0, -0.06, -0.03)), (0.20, 0.34, 0.14), group=f'foot_{side}')

# Chapeau.
hat = new_mesh('Hat_1', M_HAT)
add_box(hat, head_center + Vector((0, 0, 0.25)), (0.34, 0.34, 0.10), group='Head')
add_box(hat, head_center + Vector((0, 0, 0.34)), (0.22, 0.22, 0.14), group='Head')

# Variante coiffure.
hair2 = new_mesh('Hair_2', M_HAIR2)
add_ico(hair2, head_center + Vector((0, 0.050, 0.105)), 0.268, scale=(1.0, 1.0, 0.95), group='Head', subdiv=1)
add_box(hair2, head_center + Vector((0.20, -0.02, 0.06)), (0.10, 0.24, 0.34), group='Head')
add_box(hair2, head_center + Vector((-0.20, -0.02, 0.06)), (0.10, 0.24, 0.34), group='Head')

# Variante haut : tunique longue.
top2 = new_mesh('Top_2', M_TOP2)
box_between(top2, bone_point('pelvis') + Vector((0, 0, 0.02)), bone_point('spine_01'), 0.38, 'pelvis', 1.18)
box_between(top2, bone_point('spine_01'), bone_point('spine_02'), 0.40, 'spine_01', 1.18)
box_between(top2, bone_point('spine_02'), bone_point('spine_03'), 0.42, 'spine_02', 1.18)
for side in ('l', 'r'):
    box_between(top2, bone_point(f'upperarm_{side}'), bone_point(f'lowerarm_{side}'), 0.16, f'upperarm_{side}', 1.16)

# Variante bas : jupe / robe.
bottom2 = new_mesh('Bottom_2', M_BOTTOM2)
box_between(bottom2, bone_point('pelvis') - Vector((0, 0, 0.08)), bone_point('spine_01'), 0.38, 'pelvis', 1.35)
for side in ('l', 'r'):
    box_between(bottom2, bone_point(f'thigh_{side}'), bone_point(f'calf_{side}'), 0.22, f'thigh_{side}', 1.4)

# Variante chaussures : bottes.
shoes2 = new_mesh('Shoes_2', M_SHOES2)
for side in ('l', 'r'):
    calf = bone_point(f'calf_{side}')
    foot = bone_point(f'foot_{side}')
    box_between(shoes2, calf, foot, 0.16, f'calf_{side}', 1.35)
    add_box(shoes2, foot + Vector((0, -0.07, -0.03)), (0.21, 0.36, 0.16), group=f'foot_{side}')

# Variante chapeau : chapeau haut.
hat2 = new_mesh('Hat_2', M_HAT2)
add_box(hat2, head_center + Vector((0, 0, 0.26)), (0.42, 0.42, 0.08), group='Head')
add_box(hat2, head_center + Vector((0, 0, 0.38)), (0.26, 0.26, 0.20), group='Head')
add_box(hat2, head_center + Vector((0, 0, 0.50)), (0.16, 0.16, 0.10), group='Head')

# Objets mains gauche / droite.
item_r = new_mesh('Item_R', M_METAL)
hand_r = bone_point('hand_r')
add_box(item_r, hand_r + Vector((0.12, -0.04, 0)), (0.06, 0.06, 0.34), group='hand_r')

item_l = new_mesh('Item_L', M_METAL)
hand_l = bone_point('hand_l')
add_box(item_l, hand_l + Vector((-0.12, -0.04, 0)), (0.06, 0.06, 0.30), group='hand_l')

# Shape keys coordonnées : gras / muscle.
def add_morphs(obj, with_jaw=False):
    basis = obj.shape_key_add(name='Basis')
    fat = obj.shape_key_add(name='Fat')
    muscle = obj.shape_key_add(name='Muscle')
    fat.slider_min = 0.0
    muscle.slider_min = 0.0
    for i, v in enumerate(obj.data.vertices):
        co = v.co
        # Gras : élargit surtout le ventre et les hanches.
        belly = max(0.0, 1.0 - abs(co.z - 1.0) / 0.55)
        fat.data[i].co = co + Vector((co.x * 0.18 * belly, co.y * 0.25 * belly, 0))
        # Muscle : épaules/bras plus larges.
        shoulder = max(0.0, 1.0 - abs(co.z - 1.35) / 0.35)
        muscle.data[i].co = co + Vector((co.x * 0.12 * shoulder, co.y * 0.10 * shoulder, 0))
    if with_jaw:
        jaw = obj.shape_key_add(name='Jaw')
        jaw.slider_min = 0.0
        jaw.slider_max = 1.0
        for i, v in enumerate(obj.data.vertices):
            co = v.co
            if co.z > head_center.z - 0.16 and co.z < head_center.z + 0.04 and co.y < head_center.y - 0.03:
                w = max(0.0, 1.0 - abs(co.z - (head_center.z - 0.07)) / 0.16)
                jaw.data[i].co = co + Vector((0, -0.075 * w, -0.025 * w))

ALL_PARTS = (body, neck, hair, top, bottom, shoes, hat, item_r, item_l, hair2, top2, bottom2, shoes2, hat2, head3d, *all_extra_ears)
for obj in ALL_PARTS:
    add_morphs(obj, with_jaw=(obj == body))
    # Armature modifier + parent.
    obj.parent = arm
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    obj.data.update()

# Garde-fous visuels.
bpy.ops.object.select_all(action='DESELECT')
for obj in ALL_PARTS:
    obj.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    use_selection=True,
    export_apply=False,
    export_morph=True,
    export_skins=True,
    export_animations=False,
    export_yup=True,
)
print('EXPORT', OUT)
