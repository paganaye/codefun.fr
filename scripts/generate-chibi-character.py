"""Génère un personnage chibi low-poly compatible UAL.

Usage:
  blender -b "Universal Animation Library 2[Standard]/Female Mannequin/Mannequin_F.blend" \
    --python scripts/generate-chibi-character.py -- exports/chibi-test.glb
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Matrix, Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '//export/chibi-test.glb'
OUT = bpy.path.abspath(OUT)
os.makedirs(os.path.dirname(OUT), exist_ok=True)

SRC_ARM = bpy.data.objects.get('Armature')
if SRC_ARM is None:
    raise RuntimeError('Armature source UAL introuvable')

# Noms de bones UAL utiles, avec leur parent.
BONES = [
    ('root', None),
    ('pelvis', 'root'),
    ('spine_01', 'pelvis'),
    ('spine_02', 'spine_01'),
    ('spine_03', 'spine_02'),
    ('neck_01', 'spine_03'),
    ('Head', 'neck_01'),
    ('clavicle_l', 'spine_03'),
    ('upperarm_l', 'clavicle_l'),
    ('lowerarm_l', 'upperarm_l'),
    ('hand_l', 'lowerarm_l'),
    ('clavicle_r', 'spine_03'),
    ('upperarm_r', 'clavicle_r'),
    ('lowerarm_r', 'upperarm_r'),
    ('hand_r', 'lowerarm_r'),
    ('thigh_l', 'pelvis'),
    ('calf_l', 'thigh_l'),
    ('foot_l', 'calf_l'),
    ('ball_l', 'foot_l'),
    ('thigh_r', 'pelvis'),
    ('calf_r', 'thigh_r'),
    ('foot_r', 'calf_r'),
    ('ball_r', 'foot_r'),
]

# Nettoyage : on garde seulement les infos de l'armature source.
for obj in list(bpy.data.objects):
    if obj.type == 'MESH':
        bpy.data.objects.remove(obj, do_unlink=True)

# Proportions chibi : on compresse un peu les os existants.
SX, SY, SZ = 0.90, 0.90, 0.78
arm_data = bpy.data.armatures.new('ChibiArmature')
arm = bpy.data.objects.new('ChibiArmature', arm_data)
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
ebones = arm_data.edit_bones
created = {}
for name, parent in BONES:
    src = SRC_ARM.data.bones.get(name)
    if src is None:
        continue
    eb = ebones.new(name)
    eb.head = Vector((src.head_local.x * SX, src.head_local.y * SY, src.head_local.z * SZ))
    eb.tail = Vector((src.tail_local.x * SX, src.tail_local.y * SY, src.tail_local.z * SZ))
    try:
        eb.align_roll(src.matrix_local.to_3x3().col[2])
    except Exception:
        pass
    eb.use_deform = True
    created[name] = eb
for name, parent in BONES:
    if name in created and parent in created:
        created[name].parent = created[parent]
        created[name].use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')
arm.update_tag()
bpy.context.view_layer.update()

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

# Corps.
body = new_mesh('Body', M_SKIN)
# Torse : plusieurs boîtes pour suivre la colonne.
box_between(body, bone_point('pelvis'), bone_point('spine_01'), 0.30, 'pelvis')
box_between(body, bone_point('spine_01'), bone_point('spine_02'), 0.32, 'spine_01')
box_between(body, bone_point('spine_02'), bone_point('spine_03'), 0.34, 'spine_02')
# Tête chibi.
head_center = (bone_point('Head') + bone_point('Head', True)) * 0.5
add_ico(body, head_center, 0.26, scale=(1.05, 0.95, 1.0), group='Head', subdiv=2)
# Cou.
box_between(body, bone_point('neck_01'), bone_point('Head'), 0.12, 'neck_01')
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
add_ico(hair, head_center + Vector((0, -0.01, 0.07)), 0.285, scale=(1.02, 1.0, 0.8), group='Head', subdiv=2)
add_box(hair, head_center + Vector((0, -0.24, 0.02)), (0.38, 0.10, 0.16), group='Head')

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

# Objet main droite simple.
item_r = new_mesh('Item_R', M_METAL)
hand_r = bone_point('hand_r')
add_box(item_r, hand_r + Vector((0.12, -0.04, 0)), (0.06, 0.06, 0.34), group='hand_r')

# Shape keys coordonnées : gras / muscle.
def add_morphs(obj):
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

for obj in (body, hair, top, bottom, shoes, hat, item_r):
    add_morphs(obj)
    # Armature modifier + parent.
    obj.parent = arm
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    obj.data.update()

# Garde-fous visuels.
bpy.ops.object.select_all(action='DESELECT')
for obj in (body, hair, top, bottom, shoes, hat, item_r):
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
