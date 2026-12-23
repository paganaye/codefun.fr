import * as THREE from 'three'
import { CORPSE_OFFSET, DEBUG, FLOOR_HEIGHT, PIXEL_ART, TILE, VIEW_H, VIEW_W, WALL_WIDTH } from '@/AppConsts'
import type { DzCorners, GameMap } from '@/game/GameMap'
import { collisionAt, collisionBoxes, type CodefunTileMeta } from '@/game/codefunPng'
import type { AssetAnchor, Orientation } from '@/game/anchor'
import type { Facing } from '@/game/pipoya'
import type { IdeLayerVisibility } from '@/game/ideVisibility'
import type { PlayerFrames } from './player3d'
import { GAME_ZOOM_Y } from '@/AppConsts'

/**
 * Rendu 3D « fausse 2D » d'une carte.
 *
 * La carte est une grille de cases, chacune portant une pile d'éléments de bas
 * en haut. Chaque élément est dessiné à sa hauteur `z` : faces horizontales
 * pour les sols, verticales pour les murs/décors/toits.
 *
 * Caméra orthographique, élévation 45°, azimut 0, échelle verticale √2 :
 * `screen_x = x`, `screen_y = y + z`.
 *
 * Hors IDE : tous les étages sont dessinés, opaques ; à l'intérieur (flag
 * `indoor` de la case), les étages au-dessus, les murs sud de l’étage courant,
 * leur toit et les portes posées sur ces murs sont masqués.
 * En IDE : l'étage édité est opaque, les étages en dessous sont
 * semi-transparents (repère), les étages au-dessus sont masqués.
 * En jeu, tout ce qui est sous l'étage du joueur est assombri (opaque) : sans
 * ce repère, le sol d'un étage inférieur se lit comme la suite du sol courant,
 * la projection orthographique ne distinguant pas une hauteur d'un décalage.
 * L'étage actif donne aussi la cible de la caméra.
 */

export interface Tile3D {
  meta: CodefunTileMeta
  /** Une texture par variante, animée par `offset` si `anim > 1`. */
  textures: THREE.Texture[]
  /** Precomputed placement offset in tile pixels. */
  anchor: AssetAnchor
  orientation: Orientation
  /** Hand-drawn ground shadow loaded from `<id>.shadow.png`. */
  shadow?: { texture: THREE.Texture; width: number; height: number }
}

export type Tile3DMap = Map<string, Tile3D>

export interface GameEffectSpriteOptions {
  image: HTMLImageElement
  frames: number
  frameWidth: number
  frameHeight: number
  frameRows?: number
  frameRow?: number
  duration: number
  fps?: number
  loop?: boolean
  x: number
  y: number
  floor: number
  /** Position vivante en coordonnées de case (fractionnaires autorisées). */
  follow?: () => { x: number; y: number; floor: number } | null
  scale?: number
}

export interface Game3D {
  readonly scene: THREE.Scene
  readonly camera: THREE.OrthographicCamera
  readonly renderer: THREE.WebGLRenderer
  /** Centre de la vue, dans le repère 2D de la carte (y vers le bas). */
  setCenter(x: number, y: number, z?: number): void
  /**
   * Mode jeu, à l'intérieur : masque les éléments au-dessus de `floor`, les
   * murs de l'étage courant situés au sud de `wallRow`, leur toit et les portes
   * posées sur ces murs.
   * `floor = null` = tout afficher. Sans effet en mode IDE.
   */
  setIndoorCut(floor: number | null, wallRow: number | null): void
  /**
   * Mode IDE : affiche ou masque les murs de l'étage édité. La découpe
   * intérieur/extérieur du jeu ne s'applique pas dans l'IDE.
   */
  setIdeWallsVisible(visible: boolean): void
  /** Mode IDE : affiche ou masque chaque famille de calques. */
  setIdeLayersVisible(layers: IdeLayerVisibility): void
  /** Mode IDE : fond transparent en damier 8x8 derrière la carte. */
  setCheckerboardBackground(enabled: boolean): void
  /** Rotation de la caméra autour de la verticale (radians), pour inspecter. */
  setCameraYaw(angle: number): void
  /** Résolution logique, alignée sur le viewport de l'surface 2D. */
  setViewport(width: number, height: number): void
  /** Zoom d'affichage du monde, sans changer la résolution du canvas. */
  setZoom(zoom: number): void
  /** Recalcule la résolution logique pour remplir l'hôte sans déformer. */
  resize(hostWidth: number, hostHeight: number): void
  /** Remplace les textures de tuiles et reconstruit la carte. */
  setTiles(tiles: Tile3DMap): void
  /** La carte a changé dans l'Map : reconstruit au prochain rendu. */
  markDirty(): void
  /** Masque le décor d'une case (script « walk »), sans toucher à l'Map. */
  removeAt(x: number, y: number): void
  /** Masque temporairement une couche d'une case pour l'aperçu de remplacement. */
  setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void
  /** Affiche un fantôme de sol/revêtement à sa profondeur réelle. */
  setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void
  addPlayer(frames: PlayerFrames, scaleX: number, scaleY: number): void
  /** Masque le joueur local sans arrêter le rendu (mode spectateur). */
  setLocalPlayerVisible(visible: boolean): void
  setPlayer(
    x: number,
    y: number,
    floor: number,
    dz: number,
    facing: Facing,
    frame: number,
  ): void
  /** Rotation du sprite joueur dans son plan, en degres horaires. */
  setPlayerTilt(degrees: number): void
  /** Ajoute un effet billboard éphémère dans la scène, avec tri de profondeur. */
  addGameEffect(options: GameEffectSpriteOptions): string
  removeGameEffect(id: string): void
  /** Taille des pixels du rendu final ; 1 = normal. */
  setPixelation(size: number): void
  /**
   * Projette un point du jeu en coordonnées normalisées écran
   * (`-1..1`) pour positionner les surfaces HTML.
   */
  projectToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean }
  /** Ajoute ou remplace un personnage distant. */
  addRemotePlayer(id: string, frames: PlayerFrames, scaleX: number, scaleY: number): void
  /** Met à jour la position d'un personnage distant. */
  setRemotePlayer(
    id: string,
    x: number,
    y: number,
    floor: number,
    dz: number,
    facing: Facing,
    frame: number,
  ): void
  /** Rotation du sprite distant dans son plan, en degres horaires. */
  setRemotePlayerTilt(id: string, degrees: number): void
  /** Marks a remote actor as dead, which applies CORPSE_OFFSET. */
  setRemotePlayerDead(id: string, dead: boolean): void
  setPlayerOpacity(opacity: number): void
  setRemotePlayerOpacity(id: string, opacity: number): void
  removeRemotePlayer(id: string): void
  render(): void
  setWireframe(on: boolean): void
  destroy(): void
}

// Epsilons de profondeur : ordre des couches à une même hauteur.
const Z_SURFACE = 0.05
const Z_WALL = 0
const Z_WALL_N = 0.02
const Z_DECOR = 0.1
const Z_ROOF = 0.2
/** Décalage vers la caméra des décors muraux, pour passer devant le mur. */
const WALL_MOUNT_Y_OFFSET = 0.05
/** Hauteur du linteau conservé derrière une porte ouverte, en pixels jeu. */
const OPEN_DOOR_LINTEL = 8
/** Teinte des étages inférieurs en mode IDE : assombris, mais opaques. */
const EDITOR_BELOW_TINT = 0.45
const EDITOR_BELOW_COLOR = new THREE.Color().setRGB(
  EDITOR_BELOW_TINT,
  EDITOR_BELOW_TINT,
  EDITOR_BELOW_TINT,
  THREE.SRGBColorSpace,
)
/**
 * Teinte des étages sous le joueur en jeu (×0,75 perçu), en sRGB : la couleur
 * est convertie en espace linéaire, celui des couleurs par sommet.
 */
const BELOW_FLOOR_TINT = 0.25
const BELOW_FLOOR_COLOR = new THREE.Color().setRGB(
  BELOW_FLOOR_TINT,
  BELOW_FLOOR_TINT,
  BELOW_FLOOR_TINT,
  THREE.SRGBColorSpace,
)
const PLAIN_COLOR = new THREE.Color(1, 1, 1)
/** Teinte des flancs de relief, pour distinguer une falaise d'un sol plat. */
const CLIFF_TINT = new THREE.Color(0.58, 0.58, 0.58)
/** Contour du perso : teinte + 8 % plus grand que le sprite. */
const OUTLINE_COLOR = 0xffd24a
const OUTLINE_OPACITY = 0.6
const OUTLINE_SCALE = 1.08
const OUTLINE_RENDER_ORDER = 30
const PLAYER_RENDER_ORDER = 20
const REMOTE_PLAYER_RENDER_ORDER = 10
const SHADOW_RENDER_ORDER = 5
const SHADOW_OPACITY = 0.4
const SHADOW_Z = 0.04
/** Côté d'une case du damier de transparence, en pixels écran. */
const CHECKERBOARD_CELL = 8
const BACKGROUND_COLOR = 0x07070d

interface Batch {
  positions: number[]
  uvs: number[]
  /** Une teinte RGB par sommet : assombrit un étage sans transparence. */
  colors: number[]
  indices: number[]
}

interface DecalBatch {
  positions: number[]
  uvs: number[]
  indices: number[]
}

export function createGame3D(
  map: GameMap,
  tiles: Tile3DMap,
  canvas: HTMLCanvasElement,
  editorFloorOf: () => number | null = () => null,
): Game3D {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !PIXEL_ART, alpha: false })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(BACKGROUND_COLOR, 1)

  const scene = new THREE.Scene()
  const background = new THREE.Color(BACKGROUND_COLOR)
  scene.background = background

  // Damier classique des éditeurs graphiques, dessiné en espace écran.
  const checkerCanvas = document.createElement('canvas')
  checkerCanvas.width = CHECKERBOARD_CELL * 2
  checkerCanvas.height = CHECKERBOARD_CELL * 2
  const checkerContext = checkerCanvas.getContext('2d')
  if (checkerContext) {
    checkerContext.fillStyle = '#d8d8d8'
    checkerContext.fillRect(0, 0, CHECKERBOARD_CELL * 2, CHECKERBOARD_CELL * 2)
    checkerContext.fillStyle = '#b4b4b4'
    checkerContext.fillRect(0, 0, CHECKERBOARD_CELL, CHECKERBOARD_CELL)
    checkerContext.fillRect(CHECKERBOARD_CELL, CHECKERBOARD_CELL, CHECKERBOARD_CELL, CHECKERBOARD_CELL)
  }
  const checkerTexture = new THREE.CanvasTexture(checkerCanvas)
  checkerTexture.wrapS = THREE.RepeatWrapping
  checkerTexture.wrapT = THREE.RepeatWrapping
  checkerTexture.magFilter = THREE.NearestFilter
  checkerTexture.minFilter = THREE.NearestFilter
  checkerTexture.generateMipmaps = false
  checkerTexture.colorSpace = THREE.SRGBColorSpace
  const gameGroup = new THREE.Group()
  scene.add(gameGroup)
  // Tile shadows are projected onto the ground of the player's current floor.
  const tileShadowGroup = new THREE.Group()
  scene.add(tileShadowGroup)

  // Debug hardcodé : exclusion au sol en rouge, ligne de milieu de tuile en
  // jaune. Les géométries sont reconstruites à chaque rendu à partir des
  // assets de la carte et des acteurs mobiles.
  const makeDebugLines = (color: number): THREE.LineSegments => {
    const geometry = new THREE.BufferGeometry()
    const material = new THREE.LineBasicMaterial({
      color,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    })
    const lines = new THREE.LineSegments(geometry, material)
    lines.frustumCulled = false
    lines.renderOrder = 1000
    lines.visible = false
    scene.add(lines)
    return lines
  }
  const debugExclusion = makeDebugLines(0xff2a2a)
  const debugTileMiddle = makeDebugLines(0xffff00)
  let debugStaticExclusion: number[] = []
  let debugStaticMiddle: number[] = []

  interface DebugPrimitiveVisual {
    axes: THREE.AxesHelper
    box: THREE.BoxHelper
  }
  const debugPrimitives = new THREE.Group()
  debugPrimitives.name = 'debug-primitives'
  debugPrimitives.visible = DEBUG.PRIMITIVES
  scene.add(debugPrimitives)
  const debugPrimitiveVisuals = new Map<THREE.Object3D, DebugPrimitiveVisual>()

  function attachDebugPrimitives(object: THREE.Object3D): void {
    if (!DEBUG.PRIMITIVES || debugPrimitiveVisuals.has(object)) return
    const axes = new THREE.AxesHelper(TILE / 2)
    axes.name = `${object.name || object.uuid}:axes`
    axes.renderOrder = 1001
    const axesMaterial = axes.material as THREE.LineBasicMaterial
    axesMaterial.depthTest = false
    axesMaterial.transparent = true

    const box = new THREE.BoxHelper(object, 0x00ffff)
    box.name = `${object.name || object.uuid}:box`
    box.renderOrder = 1001
    const boxMaterial = box.material as THREE.LineBasicMaterial
    boxMaterial.depthTest = false
    boxMaterial.transparent = true
    boxMaterial.opacity = 0.9

    debugPrimitives.add(axes, box)
    debugPrimitiveVisuals.set(object, { axes, box })
  }

  function detachDebugPrimitives(object: THREE.Object3D): void {
    const helpers = debugPrimitiveVisuals.get(object)
    if (!helpers) return
    debugPrimitives.remove(helpers.axes, helpers.box)
    helpers.axes.geometry.dispose()
    ;(helpers.axes.material as THREE.Material).dispose()
    helpers.box.geometry.dispose()
    ;(helpers.box.material as THREE.Material).dispose()
    debugPrimitiveVisuals.delete(object)
  }

  function updateDebugPrimitives(): void {
    debugPrimitives.visible = DEBUG.PRIMITIVES
    if (!DEBUG.PRIMITIVES) return
    for (const [object, helpers] of debugPrimitiveVisuals) {
      object.updateWorldMatrix(true, false)
      const gamePosition = new THREE.Vector3()
      object.getWorldPosition(gamePosition)
      helpers.axes.position.copy(gamePosition)
      helpers.axes.visible = object.visible
      helpers.box.update()
      helpers.box.visible = object.visible
    }
  }

  function listPrimitives(): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = []
    scene.updateMatrixWorld(true)
    scene.traverse((object) => {
      if (!(object as THREE.Mesh).isMesh && !(object as THREE.Sprite).isSprite) return
      const box = new THREE.Box3().setFromObject(object)
      const gamePosition = new THREE.Vector3()
      object.getWorldPosition(gamePosition)
      rows.push({
        name: object.name || object.uuid,
        type: object.type,
        gamePosition: gamePosition.toArray(),
        position: object.position.toArray(),
        rotation: object.rotation.toArray().slice(0, 3),
        scale: object.scale.toArray(),
        min: box.isEmpty() ? null : box.min.toArray(),
        max: box.isEmpty() ? null : box.max.toArray(),
      })
    })
    console.table(rows)
    return rows
  }

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000)
  camera.up.set(0, 0, 1)

  let gameH = map.height * TILE
  const removed = new Set<string>()
  let hiddenPreviewCell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null = null
  let previewTileCell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null = null
  let currentTiles = tiles
  let dirty = false
  /** Rotation de la caméra autour de la verticale (0 = vue de face). */
  let cameraYaw = 0
  let cutFloor: number | null = null
  let cutWallRow: number | null = null
  /** Murs de l'étage édité visibles (bouton Murs de l'IDE). */
  let ideWallsVisible = true
  let checkerboardBackground = false
  let ideLayersVisible: IdeLayerVisibility = {
    roofs: true,
    walls: true,
    decorations: true,
    floors: true,
  }
  let geometries: THREE.BufferGeometry[] = []
  let materials: THREE.MeshBasicMaterial[] = []

  let playerMesh: THREE.Mesh | null = null
  let playerFrames: PlayerFrames | null = null
  let playerScaleX = 1
  let playerScaleY = 1
  let playerX = 0
  let playerY = 0
  let playerFloor = 0
  let playerDz = 0
  let playerOpacity = 1
  let playerOpacityBase = 1
  let localPlayerVisible = true
  let playerFacing: Facing = 'down'
  let playerFrame = 1
  let playerTilt = 0
  let playerGeometry: THREE.BufferGeometry | null = null
  let playerMaterial: THREE.MeshBasicMaterial | null = null
  let playerShadowMesh: THREE.Mesh | null = null
  let playerShadowMaterial: THREE.MeshBasicMaterial | null = null
  let outlineMesh: THREE.Mesh | null = null
  let outlineMaterial: THREE.MeshBasicMaterial | null = null
  interface RemotePlayerVisual {
    mesh: THREE.Mesh
    material: THREE.MeshBasicMaterial
    shadowMesh: THREE.Mesh
    shadowMaterial: THREE.MeshBasicMaterial
    geometry: THREE.PlaneGeometry
    frames: PlayerFrames
    scaleX: number
    scaleY: number
    x: number
    y: number
    floor: number
    dz: number
    facing: Facing
    frame: number
    tilt: number
    dead: boolean
    opacity: number
  }
  const remotePlayers = new Map<string, RemotePlayerVisual>()
  interface GameEffectVisual {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    texture: THREE.Texture
    frames: number
    frameRows: number
    frameRow: number
    duration: number
    fps: number
    loop: boolean
    startedAt: number
    follow?: () => { x: number; y: number; floor: number } | null
  }
  const gameEffects = new Map<string, GameEffectVisual>()
  let nextGameEffectId = 1
  let pixelation = 1
  const pixelTarget = new THREE.WebGLRenderTarget(VIEW_W, VIEW_H, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
  })
  pixelTarget.texture.colorSpace = THREE.SRGBColorSpace
  const postScene = new THREE.Scene()
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const postMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: pixelTarget.texture },
      resolution: { value: new THREE.Vector2(VIEW_W, VIEW_H) },
      pixelSize: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 resolution;
      uniform float pixelSize;
      varying vec2 vUv;
      void main() {
        vec2 cells = resolution / max(1.0, pixelSize);
        vec2 uv = floor(vUv * cells) / cells;
        gl_FragColor = texture2D(tDiffuse, uv);
        #include <colorspace_fragment>
      }
    `,
  })
  const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial)
  postScene.add(postQuad)

  let viewW = VIEW_W
  let viewH = VIEW_H
  let worldZoom = 1
  let centerX = (map.width * TILE) / 2
  let centerY = gameH / 2
  let centerZ = 0

  /**
   * Fait avancer les textures animées (mer, eau) : chaque texture contient
   * `anim` frames côte à côte et n'affiche que `1 / anim` de sa largeur.
   */
  function animateTiles(time: number): void {
    for (const tile of currentTiles.values()) {
      const anim = Math.max(1, tile.meta.anim || 1)
      if (anim <= 1) continue
      const fps = tile.meta.fps ?? 4
      const raw = Math.floor(time * fps)
      const frame = tile.meta.loop === false ? Math.min(raw, anim - 1) : raw % anim
      const offset = frame / anim
      for (const texture of tile.textures) {
        if (texture.offset.x !== offset) texture.offset.x = offset
      }
    }
  }

  function textureOf(tile: Tile3D, variant: number): THREE.Texture | null {
    if (tile.textures.length === 0) return null
    const index = variant >= 0 && variant < tile.textures.length ? variant : 0
    return tile.textures[index] ?? tile.textures[0] ?? null
  }

  function batchFor(
    texture: THREE.Texture,
    batches: Map<THREE.Texture, Batch>,
  ): Batch {
    let batch = batches.get(texture)
    if (!batch) {
      batch = { positions: [], uvs: [], colors: [], indices: [] }
      batches.set(texture, batch)
    }
    return batch
  }

  function addQuad(
    batches: Map<THREE.Texture, Batch>,
    texture: THREE.Texture,
    corners: Array<[number, number, number]>,
    uvs: Array<[number, number]>,
    tint: THREE.Color,
  ): void {
    const batch = batchFor(texture, batches)
    const base = batch.positions.length / 3
    for (const [x, y, z] of corners) {
      batch.positions.push(x, y, z)
      batch.colors.push(tint.r, tint.g, tint.b)
    }
    for (const [u, v] of uvs) batch.uvs.push(u, v)
    batch.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  function addDecalQuad(
    batch: DecalBatch,
    corners: Array<[number, number, number]>,
    uvs: Array<[number, number]>,
  ): void {
    const base = batch.positions.length / 3
    for (const [x, y, z] of corners) batch.positions.push(x, y, z)
    for (const [u, v] of uvs) batch.uvs.push(u, v)
    batch.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Teinte explicite de la case, ou null. */
  function tintOf(source?: string): THREE.Color | null {
    if (!source) return null
    try {
      return new THREE.Color(source)
    } catch {
      return null
    }
  }

  function tinted(base: THREE.Color, source?: string): THREE.Color {
    const tint = tintOf(source)
    return tint ? base.clone().multiply(tint) : base
  }

  /** UV du quad de base ; le miroir vient uniquement de la carte. */
  function quadUvs(flipX: boolean, flipY: boolean): Array<[number, number]> {
    return [
      [flipX ? 1 : 0, flipY ? 1 : 0],
      [flipX ? 0 : 1, flipY ? 1 : 0],
      [flipX ? 0 : 1, flipY ? 0 : 1],
      [flipX ? 1 : 0, flipY ? 0 : 1],
    ]
  }

  function pushDebugSegment(
    out: number[],
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): void {
    out.push(ax, ay, az, bx, by, bz)
  }

  function pushDebugRect(
    out: number[],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
  ): void {
    const x1 = x + w
    const y1 = y + h
    pushDebugSegment(out, x, y, z, x1, y, z)
    pushDebugSegment(out, x1, y, z, x1, y1, z)
    pushDebugSegment(out, x1, y1, z, x, y1, z)
    pushDebugSegment(out, x, y1, z, x, y, z)
  }

  function rebuild(): void {
    if (DEBUG.Z_ORDER) {
      console.log('[debug][z-order] rebuild', {
        cutFloor,
        playerFloor,
        editorFloor: editorFloorOf(),
      })
    }
    debugStaticExclusion = []
    debugStaticMiddle = []
    for (const geometry of geometries) geometry.dispose()
    for (const material of materials) material.dispose()
    geometries = []
    materials = []
    gameGroup.clear()
    tileShadowGroup.clear()

    // En IDE, l'étage édité est opaque et les étages en dessous sont opaques
    // mais assombris ; ceux au-dessus ne sont pas construits. Hors IDE, tout
    // est opaque.
    const opaque = new Map<THREE.Texture, Batch>()
    const previewTileBatches = new Map<THREE.Texture, Batch>()
    const shadows = new Map<THREE.Texture, DecalBatch>()
    const foam = new Map<THREE.Texture, DecalBatch>()
    const customTileShadows = new Map<THREE.Texture, DecalBatch>()
    const silhouetteTileShadows = new Map<THREE.Texture, DecalBatch>()

    function batchesFor(floor: number): Map<THREE.Texture, Batch> | null {
      const editorFloor = editorFloorOf()
      if (editorFloor === null) {
        if (cutFloor !== null && floor > cutFloor) return null
        return opaque
      }
      if (floor > editorFloor) return null
      return opaque
    }

    function addTileShadow(
      tile: Tile3D,
      layer: string,
      x: number,
      row: number,
      variant: number,
      offsetX: number,
      offsetY: number,
      northEdge: boolean,
      mountedYOffset: number,
    ): void {
      if (layer === 'ground' || layer === 'surface') return
      if (tile.shadow) {
        let batch = customTileShadows.get(tile.shadow.texture)
        if (!batch) {
          batch = { positions: [], uvs: [], indices: [] }
          customTileShadows.set(tile.shadow.texture, batch)
        }
        const x0 = x * TILE + tile.anchor.x + offsetX
        const y0 = row * TILE + tile.anchor.y + offsetY
        const w = tile.shadow.width
        const h = tile.shadow.height
        addDecalQuad(
          batch,
          [
            [x0, y0, SHADOW_Z],
            [x0 + w, y0, SHADOW_Z],
            [x0 + w, y0 + h, SHADOW_Z],
            [x0, y0 + h, SHADOW_Z],
          ],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        )
        return
      }
      // Walls and roofs use a hand-drawn `.shadow.png` only; decorative objects
      // fall back to their own rotated silhouette.
      if (layer !== 'decor' || tile.orientation !== 'vertical') return
      const texture = textureOf(tile, variant)
      if (!texture) return
      let batch = silhouetteTileShadows.get(texture)
      if (!batch) {
        batch = { positions: [], uvs: [], indices: [] }
        silhouetteTileShadows.set(texture, batch)
      }
      const baseY =
        row * TILE + (northEdge ? TILE - WALL_WIDTH : tile.anchor.y) - mountedYOffset + offsetY
      const width = tile.meta.w
      const height = tile.meta.h
      const centerX = x * TILE + tile.anchor.x + offsetX + width / 2
      // Lay the silhouette to the right of the base: sun on the left.
      const x0 = centerX
      const x1 = centerX + height
      const y0 = baseY - width / 2
      const y1 = baseY + width / 2
      addDecalQuad(
        batch,
        [
          [x0, y0, SHADOW_Z],
          [x1, y0, SHADOW_Z],
          [x1, y1, SHADOW_Z],
          [x0, y1, SHADOW_Z],
        ],
        [
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      )
    }

    function addGround(
      batches: Map<THREE.Texture, Batch>,
      tile: Tile3D,
      x: number,
      row: number,
      variant: number,
      z: number,
      tint: THREE.Color,
      corners: DzCorners = [0, 0, 0, 0],
      flipX = false,
      flipY = false,
      offsetX = 0,
      offsetY = 0,
      offsetZ = 0,
    ): void {
      const texture = textureOf(tile, variant)
      if (!texture) return
      const x0 = x * TILE + offsetX
      const x1 = x0 + TILE
      // Ligne 0 = fond (haut de l'écran), comme la carte 2D.
      const y0 = row * TILE + offsetY
      const y1 = y0 + TILE
      // Les coins sont NW, NE, SW, SE. Le quad est parcouru SO, SE, NE, NO.
      const [nw, ne, sw, se] = corners
      const zz = z + offsetZ
      addQuad(
        batches,
        texture,
        [
          [x0, y0, zz + sw],
          [x1, y0, zz + se],
          [x1, y1, zz + ne],
          [x0, y1, zz + nw],
        ],
        quadUvs(flipX, flipY),
        tint,
      )
    }

    /**
     * Décor plat (peint au sol), mais qui garde les dimensions réelles de
     * l'asset : un lit ou un rondin de 32×64 ne doit pas être écrasé en 32×32.
     */
    function addFlatDecor(
      batches: Map<THREE.Texture, Batch>,
      tile: Tile3D,
      x: number,
      row: number,
      variant: number,
      z: number,
      tint: THREE.Color,
      flipX = false,
      flipY = false,
      offsetX = 0,
      offsetY = 0,
      offsetZ = 0,
    ): void {
      const texture = textureOf(tile, variant)
      if (!texture) return
      const { meta, anchor } = tile
      const left = x * TILE + anchor.x + offsetX
      // Repère interne y-up : la base de la case est son bord sud.
      const y0 = row * TILE + anchor.y + offsetY
      const y1 = y0 + meta.h
      const zz = z + offsetZ
      addQuad(
        batches,
        texture,
        [
          [left, y0, zz],
          [left + meta.w, y0, zz],
          [left + meta.w, y1, zz],
          [left, y1, zz],
        ],
        quadUvs(flipX, flipY),
        tint,
      )
    }

    /** Flancs verticaux entre le sol d'une case et un voisin plus bas. */
    function addCliffSides(
      batches: Map<THREE.Texture, Batch>,
      tile: Tile3D,
      x: number,
      row: number,
      variant: number,
      floor: number,
      corners: DzCorners,
      tint: THREE.Color,
      offsetX = 0,
      offsetY = 0,
      offsetZ = 0,
    ): void {
      const texture = textureOf(tile, variant)
      if (!texture) return
      const baseZ = floor * FLOOR_HEIGHT + offsetZ
      const x0 = x * TILE + offsetX
      const x1 = x0 + TILE
      const y0 = row * TILE + offsetY
      const y1 = y0 + TILE
      const [nw, ne, sw, se] = corners

      const addSkirt = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        a0: number,
        b0: number,
        a1: number,
        b1: number,
      ): void => {
        if (a0 <= a1 && b0 <= b1) return
        addQuad(
          batches,
          texture,
          [
            [ax, ay, baseZ + a1],
            [bx, by, baseZ + b1],
            [bx, by, baseZ + b0],
            [ax, ay, baseZ + a0],
          ],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          tint,
        )
      }

      // Sud : notre arête SW/SE face au nord du voisin (row - 1).
      const south = map.cornersAt(x, row - 1, floor)
      addSkirt(x0, y0, x1, y0, sw, se, south[0], south[1])
      // Nord : notre arête NW/NE face au sud du voisin (row + 1).
      const north = map.cornersAt(x, row + 1, floor)
      addSkirt(x0, y1, x1, y1, nw, ne, north[2], north[3])
      // Ouest : notre arête NW/SW face à l'est du voisin (x - 1).
      const west = map.cornersAt(x - 1, row, floor)
      addSkirt(x0, y0, x0, y1, sw, nw, west[1], west[3])
      // Est : notre arête NE/SE face à l'ouest du voisin (x + 1).
      const east = map.cornersAt(x + 1, row, floor)
      addSkirt(x1, y0, x1, y1, se, ne, east[0], east[2])
    }

    function addFace(
      batches: Map<THREE.Texture, Batch>,
      tile: Tile3D,
      x: number,
      row: number,
      variant: number,
      zBase: number,
      tint: THREE.Color,
      northEdge = false,
      flipX = false,
      flipY = false,
      topPixels: number | null = null,
      yOffset = 0,
      offsetX = 0,
      offsetY = 0,
      offsetZ = 0,
    ): void {
      const texture = textureOf(tile, variant)
      if (!texture) return
      const { meta, anchor } = tile
      // L'anchor est pré-calculé pour l'asset : il place déjà les sprites
      // larges au centre et les sprites verticaux sur la ligne médiane.
      const x0 = x * TILE + anchor.x + offsetX
      const x1 = x0 + meta.w
      const bottom =
        row * TILE + (northEdge ? TILE - WALL_WIDTH : anchor.y) - yOffset + offsetY
      const zz = zBase + offsetZ
      const z1 = zz + meta.h
      let z0 = zz
      let uvs = quadUvs(flipX, flipY)
      if (topPixels !== null) {
        const ratio = Math.min(1, Math.max(0, topPixels / meta.h))
        z0 = z1 - meta.h * ratio
        const uLeft = flipX ? 1 : 0
        const uRight = flipX ? 0 : 1
        const vTop = flipY ? 0 : 1
        const vBottom = flipY ? 1 : 0
        const vStrip = vTop + (vBottom - vTop) * ratio
        uvs = [
          [uLeft, vStrip],
          [uRight, vStrip],
          [uRight, vTop],
          [uLeft, vTop],
        ]
      }
      addQuad(
        batches,
        texture,
        [
          [x0, bottom, z0],
          [x1, bottom, z0],
          [x1, bottom, z1],
          [x0, bottom, z1],
        ],
        uvs,
        tint,
      )
    }

    map.forEachItem((x, y, item, layer) => {
      const batches = batchesFor(item.floor)
      const itemZ = item.floor * FLOOR_HEIGHT
      const offsetX = item.offset?.x ?? 0
      const offsetY = item.offset?.y ?? 0
      const offsetZ = item.offset?.z ?? 0
      if (!batches) return
      if (layer === 'decor' && removed.has(`${x},${y}`)) return
      if (
        hiddenPreviewCell &&
        layer === hiddenPreviewCell.layer &&
        x === hiddenPreviewCell.x &&
        y === hiddenPreviewCell.y &&
        (editorFloorOf() === null || item.floor === editorFloorOf())
      ) {
        return
      }
      const tile = currentTiles.get(item.asset)
      if (!tile) return
      if (DEBUG.Z_ORDER) {
        console.log('[debug][z-order] item', {
          layer,
          x,
          y,
          floor: item.floor,
          itemZ,
          anchor: tile.anchor,
          orientation: tile.orientation,
          h: tile.meta.h,
        })
      }
      const variant = item.variant ?? 0
      const corners = map.cornersAt(x, y, item.floor)
      const dz = map.dzAt(x, y, item.floor)
      // Debug collision boxes before culling: a hidden door or wall must
      // remain inspectable while DEBUG.EXCLUSION_ZONES is active. Only show
      // the active floor and layers that actually block movement, so roofs
      // do not look like collision on the ground floor.
      const debugFloor = editorFloorOf() ?? playerFloor
      const blockingLayer =
        layer === 'wallExt' || layer === 'wallInt' || layer === 'decor'
      if (item.floor === debugFloor && blockingLayer) {
        for (const collision of collisionBoxes(collisionAt(tile.meta, variant))) {
          if (collision.w <= 0 || collision.h <= 0) continue
          pushDebugRect(
            debugStaticExclusion,
            x * TILE + tile.anchor.x + collision.x + offsetX,
            y * TILE + tile.anchor.y + collision.y + offsetY,
            itemZ + dz + 0.45 + offsetZ,
            collision.w,
            collision.h,
          )
        }
      }
      // Un toit n'est masqué que si un sol existe réellement à l'étage
      // supérieur au même endroit. Sinon il reste visible, même quand on édite
      // un étage plus haut. À l'intérieur, le toit du niveau courant est aussi
      // retiré pour laisser voir la pièce.
      if (
        layer === 'roof' &&
        (map.groundIdAt(x, y, item.floor + 1) !== null ||
          (cutFloor !== null && item.floor === cutFloor))
      ) {
        return
      }
      // À l'intérieur : les murs extérieurs de l’étage courant devant le joueur
      // (au sud) sont découpés ; il ne reste que leur empreinte au sol.
      if (
        layer === 'wallExt' &&
        cutFloor !== null &&
        item.floor === cutFloor &&
        cutWallRow !== null &&
        y <= cutWallRow
      ) {
        return
      }
      // En IDE, « Hide walls » masque tout ce qui dépasse du plancher de
      // l'étage édité : murs, toits et décors verticaux. Le sol, les
      // revêtements et les décors plats restent visibles.
      const editorFloor = editorFloorOf()
      if (!ideWallsVisible && editorFloor !== null) {
        const floorPlaneZ = editorFloor * FLOOR_HEIGHT
        const vertical =
          layer === 'wallExt' ||
          layer === 'wallInt' ||
          layer === 'roof' ||
          (layer === 'decor' && tile.orientation === 'vertical')
        const roofLift = layer === 'roof' ? FLOOR_HEIGHT : 0
        const itemTopZ = itemZ + roofLift + tile.meta.h + offsetZ
        if (vertical && itemTopZ > floorPlaneZ) return
      }
      const granularLayers =
        ideLayersVisible.ground !== undefined ||
        ideLayersVisible.surface !== undefined ||
        ideLayersVisible.decor !== undefined ||
        ideLayersVisible.wallExt !== undefined ||
        ideLayersVisible.wallInt !== undefined ||
        ideLayersVisible.roof !== undefined
      if (editorFloor !== null && (!granularLayers || item.floor === editorFloor)) {
        const groundVisible = ideLayersVisible.ground ?? ideLayersVisible.floors
        const surfaceVisible = ideLayersVisible.surface ?? ideLayersVisible.floors
        const decorVisible = ideLayersVisible.decor ?? ideLayersVisible.decorations
        const wallExtVisible = ideLayersVisible.wallExt ?? ideLayersVisible.walls
        const wallIntVisible = ideLayersVisible.wallInt ?? ideLayersVisible.walls
        const roofVisible = ideLayersVisible.roof ?? ideLayersVisible.roofs
        if (!groundVisible && layer === 'ground') return
        if (!surfaceVisible && layer === 'surface') return
        if (!roofVisible && layer === 'roof') return
        if (!wallExtVisible && layer === 'wallExt') return
        if (!wallIntVisible && layer === 'wallInt') return
        if (!decorVisible && layer === 'decor') return
      }
      if (
        tile.orientation === 'vertical' &&
        layer !== 'ground' &&
        layer !== 'surface'
      ) {
        const mounted =
          tile.meta.role === 'door' ||
          tile.meta.role === 'window' ||
          tile.meta.role === 'wall-deco'
        const northEdge = layer === 'wallInt'
        const yOffset = layer === 'decor' && mounted ? WALL_MOUNT_Y_OFFSET : 0
        const planeY =
          y * TILE + (northEdge ? TILE - WALL_WIDTH : tile.anchor.y) - yOffset + offsetY
        const zBase =
          itemZ +
          dz +
          offsetZ +
          (layer === 'decor' ? Z_DECOR : layer === 'wallInt' ? Z_WALL_N : Z_WALL)
        const middle = TILE / 2 - tile.anchor.y
        pushDebugSegment(
          debugStaticMiddle,
          x * TILE + tile.anchor.x + offsetX,
          planeY,
          zBase + middle,
          x * TILE + tile.anchor.x + tile.meta.w + offsetX,
          planeY,
          zBase + middle,
        )
      }

      // En jeu, tout ce qui est sous le joueur est assombri : le sol de
      // l'étage inférieur cesse de se lire comme la suite du sol courant.
      // En IDE, les étages sous l'étage édité sont assombris sans devenir
      // transparents, pour que les murs masquent correctement le sol derrière.
      const tint =
        editorFloor !== null
          ? item.floor < editorFloor
            ? EDITOR_BELOW_COLOR
            : PLAIN_COLOR
          : item.floor < playerFloor
            ? BELOW_FLOOR_COLOR
            : PLAIN_COLOR
      const themedTint = tinted(tint, item.tint)
      const shadowMounted =
        layer === 'decor' &&
        (tile.meta.role === 'door' ||
          tile.meta.role === 'window' ||
          tile.meta.role === 'wall-deco')
      if (DEBUG.SHADOW) {
        addTileShadow(
          tile,
          layer,
          x,
          y,
          variant,
          offsetX,
          offsetY,
          layer === 'wallInt',
          shadowMounted ? WALL_MOUNT_Y_OFFSET : 0,
        )
      }
      if (tile.meta.kind === 'ground') {
        addGround(
          batches,
          tile,
          x,
          y,
          variant,
          itemZ + (layer === 'surface' ? Z_SURFACE : 0),
          themedTint,
          corners,
          item.flip?.includes('x') === true,
          item.flip?.includes('y') === true,
          offsetX,
          offsetY,
          offsetZ,
        )
        if (layer === 'ground') {
          addCliffSides(
            batches,
            tile,
            x,
            y,
            variant,
            item.floor,
            corners,
            tinted(CLIFF_TINT, item.tint),
            offsetX,
            offsetY,
            offsetZ,
          )
        }
        // Écume : l'asset d'surface déclare lui-même l'asset animé à dessiner
        // sur ses bords, sans que le renderer connaisse son identifiant.
        if (layer === 'surface' && tile.meta.shoreFoam) {
          const foamTile = currentTiles.get(tile.meta.shoreFoam)
          const foamTexture = foamTile ? textureOf(foamTile, 0) : null
          if (foamTexture) {
            let batch = foam.get(foamTexture)
            if (!batch) {
              batch = { positions: [], uvs: [], indices: [] }
              foam.set(foamTexture, batch)
            }
            const sameSurface = (wx: number, wy: number): boolean =>
              map.surfaceAt(wx, wy, item.floor) === item.asset
            const x0 = x * TILE + offsetX
            const x1 = x0 + TILE
            const y0 = y * TILE + offsetY
            const y1 = y0 + TILE
            const fz = itemZ + dz + Z_SURFACE + 0.03 + offsetZ
            const foamUvs: Array<[number, number]> = [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]
            if (!sameSurface(x, y - 1)) {
              addDecalQuad(batch, [[x0, y0 + 1, fz], [x1, y0 + 1, fz], [x1, y0 + 4, fz], [x0, y0 + 4, fz]], foamUvs)
            }
            if (!sameSurface(x, y + 1)) {
              addDecalQuad(batch, [[x0, y1 - 1, fz], [x1, y1 - 1, fz], [x1, y1 - 4, fz], [x0, y1 - 4, fz]], foamUvs)
            }
            if (!sameSurface(x - 1, y)) {
              addDecalQuad(batch, [[x0 + 1, y0, fz], [x0 + 1, y1, fz], [x0 + 4, y1, fz], [x0 + 4, y0, fz]], foamUvs)
            }
            if (!sameSurface(x + 1, y)) {
              addDecalQuad(batch, [[x1 - 1, y0, fz], [x1 - 1, y1, fz], [x1 - 4, y1, fz], [x1 - 4, y0, fz]], foamUvs)
            }
          }
        }
        return
      }
      // Un toit est une surface horizontale posée au-dessus des murs de son
      // étage, pas une façade verticale.
      if (layer === 'roof') {
        addGround(
          batches,
          tile,
          x,
          y,
          variant,
          itemZ + dz + FLOOR_HEIGHT + Z_ROOF,
          themedTint,
          corners,
          item.flip?.includes('x') === true,
          item.flip?.includes('y') === true,
          offsetX,
          offsetY,
          offsetZ,
        )
        return
      }
      // Décor peint au sol (fleurs, touffes, flaques…) : à plat, pas en face.
      if (layer === 'decor' && tile.orientation === 'horizontal') {
        addFlatDecor(
          batches,
          tile,
          x,
          y,
          variant,
          itemZ + dz + Z_DECOR,
          themedTint,
          item.flip?.includes('x') === true,
          item.flip?.includes('y') === true,
          offsetX,
          offsetY,
          offsetZ,
        )
        return
      }
      if (layer === 'decor' && tile.meta.shadow) {
        const shadowTile = currentTiles.get(tile.meta.shadow.asset)
        const shadowTexture = shadowTile ? textureOf(shadowTile, 0) : null
        if (shadowTexture) {
          let batch = shadows.get(shadowTexture)
          if (!batch) {
            batch = { positions: [], uvs: [], indices: [] }
            shadows.set(shadowTexture, batch)
          }
          const shadowW = tile.meta.shadow.w ?? Math.min(tile.meta.w, TILE * 1.35)
          const shadowH = tile.meta.shadow.h ?? Math.max(7, Math.min(14, shadowW * 0.26))
          const cx = x * TILE + TILE / 2 + offsetX
          const cy = y * TILE + 3 + offsetY
          const sz = itemZ + dz + 0.035 + offsetZ
          addDecalQuad(
            batch,
            [
              [cx - shadowW / 2, cy - shadowH / 2, sz],
              [cx + shadowW / 2, cy - shadowH / 2, sz],
              [cx + shadowW / 2, cy + shadowH / 2, sz],
              [cx - shadowW / 2, cy + shadowH / 2, sz],
            ],
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
          )
        }
      }
      const offset =
        layer === 'decor'
          ? Z_DECOR
          : layer === 'wallInt'
            ? Z_WALL_N
            : Z_WALL
      const wallMounted =
        tile.meta.role === 'door' ||
        tile.meta.role === 'window' ||
        tile.meta.role === 'wall-deco'
      const openDoorWall = layer === 'wallExt' && map.openDoorAt(x, y, item.floor)
      addFace(
        batches,
        tile,
        x,
        y,
        variant,
        itemZ + dz + offset,
        themedTint,
        layer === 'wallInt',
        item.flip?.includes('x') === true,
        item.flip?.includes('y') === true,
        openDoorWall ? OPEN_DOOR_LINTEL : null,
        layer === 'decor' && wallMounted ? WALL_MOUNT_Y_OFFSET : 0,
        offsetX,
        offsetY,
        offsetZ,
      )
    })

    if (previewTileCell) {
      const tile = currentTiles.get(previewTileCell.tileId)
      if (tile && tile.meta.kind === 'ground') {
        const floor = editorFloorOf() ?? 0
        const z =
          floor * FLOOR_HEIGHT +
          (previewTileCell.layer === 'surface' ? Z_SURFACE : 0) +
          0.025
        addGround(
          previewTileBatches,
          tile,
          previewTileCell.x,
          previewTileCell.y,
          previewTileCell.variant,
          z,
          PLAIN_COLOR,
          map.cornersAt(previewTileCell.x, previewTileCell.y, floor),
        )
      }
    }

    // Traits gris des murs, à partir des côtés de collision `sides`.
    // Une seule bande par arête, en gris clair : en haut du mur quand il est
    // affiché (découpe extérieure, ou bouton Murs de l'IDE), au sol quand les
    // murs sont masqués. En haut, les flancs montrent l'épaisseur du mur.
    const stripFloor = cutFloor ?? editorFloorOf() ?? playerFloor
    const baseZ = stripFloor * FLOOR_HEIGHT
    const zFloor = baseZ + 0.06
    const zCeiling = baseZ + FLOOR_HEIGHT + 0.06
    const thickness = WALL_WIDTH
    // Trois modes : murs affichés, murs masqués, murs intérieurs seuls (le
    // joueur est à l'intérieur, les murs extérieurs sont découpés).
    const wallExtVisible = ideLayersVisible.wallExt ?? ideLayersVisible.walls
    const wallIntVisible = ideLayersVisible.wallInt ?? ideLayersVisible.walls
    const wallsVisible = wallExtVisible || wallIntVisible
    const editorWallMode: 'all' | 'none' | 'int' =
      !ideWallsVisible || !wallsVisible
        ? 'none'
        : wallIntVisible && !wallExtVisible
          ? 'int'
          : 'all'
    const wallMode: 'all' | 'none' | 'int' =
      editorFloorOf() !== null
        ? editorWallMode
        : cutFloor === null
          ? 'all'
          : 'int'
    const wallStripsVisible =
      editorFloorOf() === null ||
      (ideLayersVisible.ground ?? ideLayersVisible.floors)
    const band = { positions: [] as number[], indices: [] as number[] }
    const cut = { positions: [] as number[], indices: [] as number[] }
    /** Bandeau sud des cases avec porte fermée. */
    const doorBand = { positions: [] as number[], indices: [] as number[] }
    /** Quad vertical à y constant (plan x/z). */
    const verticalY = (
      batch: { positions: number[]; indices: number[] },
      x0: number,
      x1: number,
      y: number,
      z0: number,
      z1: number,
    ): void => {
      const base = batch.positions.length / 3
      batch.positions.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1)
      batch.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    const quad = (
      batch: { positions: number[]; indices: number[] },
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      z: number,
    ): void => {
      const base = batch.positions.length / 3
      batch.positions.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
      batch.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    type Face = { side: 'n' | 'e' | 's' | 'w'; rect: [number, number, number, number] }
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        const sides = map.sidesAt(col, row, stripFloor)
        if (!sides) continue
        const x0 = col * TILE
        const x1 = x0 + TILE
        const y0 = row * TILE
        const y1 = y0 + TILE
        // Un mur devant (arête sud) cache la tranche du mur de côté.
        const southWall = map.wallExtAt(col, row, stripFloor) !== null
        const decorId = map.decorAt(col, row, stripFloor)
        const hasDoor = decorId !== null && currentTiles.get(decorId)?.meta.role === 'door'
        const doorOpen = hasDoor && map.openDoorAt(col, row, stripFloor)

        const faces: Face[] = []
        if (sides.n) faces.push({ side: 'n', rect: [x0, y1 - thickness, x1, y1] })
        if (sides.s) faces.push({ side: 's', rect: [x0, y0, x1, y0 + thickness] })
        if (sides.w) faces.push({ side: 'w', rect: [x0, y0, x0 + thickness, y1] })
        if (sides.e) faces.push({ side: 'e', rect: [x1 - thickness, y0, x1, y1] })
        for (const { side, rect } of faces) {
          // Murs complets : bandeau en haut, sauf le mur sud en mode intérieur.
          const topBand = wallMode === 'all' || (wallMode === 'int' && side !== 's')
          const zBand = topBand ? zCeiling : zFloor
          if (side === 's' && hasDoor) {
            // Une porte ouverte libère le passage : son bandeau disparaît.
            if (!doorOpen) quad(doorBand, ...rect, zBand)
          } else {
            quad(band, ...rect, zBand)
          }
          // Tranche grise 6 × 64 des murs de côté E/O. Elle suit le mur :
          // au nord le mur intérieur, au sud le mur extérieur qui la cache.
          if (wallMode !== 'none' && (side === 'e' || side === 'w')) {
            // Le mur de côté continue-t-il au sud ? Alors la tranche sud
            // n'est pas une extrémité : on ne la dessine pas.
            const sideContinuesSouth =
              map.sidesAt(col, row - 1, stripFloor)?.[side] === true
            if (!sideContinuesSouth && (!southWall || wallMode === 'int')) {
              verticalY(cut, rect[0], rect[0] + thickness, rect[1] - 0.3, zFloor, zCeiling)
            }
          }
        }
      }
    }
    // Wall side collisions come from `sides`, not from tile collision boxes.
    // Draw their thin edge footprints on the active floor so the debug view
    // matches what the collision engine actually blocks.
    if (DEBUG.EXCLUSION_ZONES) {
      const debugZ = baseZ + 0.45
      for (let row = 0; row < map.height; row++) {
        for (let col = 0; col < map.width; col++) {
          const sides = map.sidesAt(col, row, stripFloor)
          if (!sides) continue
          const collisionSides = { ...sides }
          if (map.openDoorAt(col, row, stripFloor)) delete collisionSides.s
          const x0 = col * TILE
          const x1 = x0 + TILE
          const y0 = row * TILE
          const y1 = y0 + TILE
          if (collisionSides.n) {
            pushDebugRect(debugStaticExclusion, x0, y1 - thickness, debugZ, TILE, thickness)
          }
          if (collisionSides.s) {
            pushDebugRect(debugStaticExclusion, x0, y0, debugZ, TILE, thickness)
          }
          if (collisionSides.w) {
            pushDebugRect(debugStaticExclusion, x0, y0, debugZ, thickness, TILE)
          }
          if (collisionSides.e) {
            pushDebugRect(debugStaticExclusion, x1 - thickness, y0, debugZ, thickness, TILE)
          }
        }
      }
    }
    const addStrips = (
      batch: { positions: number[]; indices: number[] },
      color: number,
    ): void => {
      if (!batch.positions.length) return
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3))
      geometry.setIndex(batch.indices)
      const material = new THREE.MeshBasicMaterial({
        color,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
      gameGroup.add(new THREE.Mesh(geometry, material))
      geometries.push(geometry)
      materials.push(material)
    }
    // Bandeau horizontal (dessus du mur) plus sombre, tranche verticale plus
    // claire : les deux gris se rapprochent pour que le mur de côté se lise
    // d'un seul tenant.
    if (wallStripsVisible) {
      addStrips(band, 0x8f8f96)
      addStrips(cut, 0x55555c)
      if (doorBand.positions.length) addStrips(doorBand, 0x55555c)
    }

    function addMesh(batches: Map<THREE.Texture, Batch>, opacity: number): void {
      for (const [texture, batch] of batches) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uvs, 2))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(batch.colors, 3))
        geometry.setIndex(batch.indices)
        const material = new THREE.MeshBasicMaterial({
          map: texture,
          vertexColors: true,
          // En fantôme, on n'utilise pas l'alphaTest : il est appliqué avant la
          // transparence et peut jeter les fragments semi-transparents.
          alphaTest: opacity < 1 ? 0 : 0.5,
          toneMapped: false,
          side: THREE.DoubleSide,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
        })
        materials.push(material)
        geometries.push(geometry)
        gameGroup.add(new THREE.Mesh(geometry, material))
      }
    }

    addMesh(opaque, 1)
    addMesh(previewTileBatches, 0.62)

    const addDecalMesh = (
      batch: DecalBatch,
      material: THREE.MeshBasicMaterial,
      renderOrder: number,
      group: THREE.Group = gameGroup,
    ): void => {
      if (!batch.positions.length) {
        material.dispose()
        return
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3))
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uvs, 2))
      geometry.setIndex(batch.indices)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.renderOrder = renderOrder
      group.add(mesh)
      geometries.push(geometry)
      materials.push(material)
    }

    for (const [texture, batch] of shadows) {
      addDecalMesh(
        batch,
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        }),
        4,
      )
    }
    for (const [texture, batch] of customTileShadows) {
      addDecalMesh(
        batch,
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          opacity: SHADOW_OPACITY,
          alphaTest: 0.04,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        }),
        SHADOW_RENDER_ORDER,
        tileShadowGroup,
      )
    }
    for (const [texture, batch] of silhouetteTileShadows) {
      addDecalMesh(
        batch,
        new THREE.MeshBasicMaterial({
          map: texture,
          color: 0x000000,
          transparent: true,
          opacity: SHADOW_OPACITY,
          alphaTest: 0.05,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        }),
        SHADOW_RENDER_ORDER,
        tileShadowGroup,
      )
    }
    for (const [texture, batch] of foam) {
      addDecalMesh(
        batch,
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          opacity: 0.82,
          alphaTest: 0.04,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        }),
        6,
      )
    }
    applyPlayer()
  }

  function applyFrustum(): void {
    camera.left = -viewW / (2 * worldZoom)
    camera.right = viewW / (2 * worldZoom)
    // L'axe vertical caméra vaut sin45·(y + z) : on compense pour que la
    // projection 2D effective reste (x, y + z), puis on applique le zoom
    // vertical (ZOOM_Y) sans toucher à l'échelle horizontale.
    camera.top = (viewH * Math.SQRT1_2) / (2 * GAME_ZOOM_Y * worldZoom)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
  }

  function applyCamera(): void {
    const dist = 500
    camera.position.set(
      centerX + Math.sin(cameraYaw) * dist,
      centerY - Math.cos(cameraYaw) * dist,
      centerZ + 500,
    )
    camera.lookAt(centerX, centerY, centerZ)
  }

  function applyPlayer(): void {
    if (!playerMesh || !playerMaterial || !playerFrames) return
    const frames = playerFrames.directions[playerFacing] ?? playerFrames.directions.down
    const texture = frames[playerFrame] ?? frames[1] ?? frames[0]
    if (texture) playerMaterial.map = texture
    playerMesh.rotation.z = -(playerTilt * Math.PI) / 180
    const height = playerFrames.frameHeight * playerScaleY
    // L'anchor est pré-calculé dans la frame : on place le bitmap à partir de
    // ce même vecteur dans toutes les directions.
    const anchorX =
      playerX - TILE / 2 + playerFrames.anchor.x + (playerFrames.frameWidth * playerScaleX) / 2
    const anchorY = playerFrames.anchor.y
    playerMesh.position.set(
      anchorX,
      gameH - playerY + anchorY,
      playerFloor * FLOOR_HEIGHT + playerDz + height / 2,
    )
    if (DEBUG.Z_ORDER) {
      console.log('[debug][z-order] local player', {
        cell: { x: Math.floor(playerX / TILE), y: playerFloor },
        mesh: playerMesh.position.toArray(),
        anchor: playerFrames.anchor,
      })
    }

    if (outlineMesh && outlineMaterial) {
      if (texture) outlineMaterial.map = texture
      outlineMesh.rotation.z = -(playerTilt * Math.PI) / 180
      const outlineScaleX = playerScaleX * OUTLINE_SCALE
      const outlineScaleY = playerScaleY * OUTLINE_SCALE
      const outlineHeight = playerFrames.frameHeight * outlineScaleY
      outlineMesh.position.set(
        anchorX,
        gameH - playerY + anchorY,
        playerFloor * FLOOR_HEIGHT + playerDz + outlineHeight / 2,
      )
      outlineMesh.scale.set(outlineScaleX, outlineScaleY, 1)
      // Pas de contour dans l'IDE.
      outlineMesh.visible = localPlayerVisible && editorFloorOf() === null
    }
    const opacity =
      editorFloorOf() !== null && playerFloor !== editorFloorOf() ? 0 : playerOpacityBase
    playerMesh.visible = localPlayerVisible && opacity > 0
    if (playerShadowMesh && playerShadowMaterial) {
      if (texture) playerShadowMaterial.map = texture
      playerShadowMesh.scale.set(playerScaleX, playerScaleY, 1)
      playerShadowMesh.position.set(
        anchorX + height / 2,
        gameH - playerY + anchorY,
        playerFloor * FLOOR_HEIGHT + playerDz + SHADOW_Z,
      )
      playerShadowMaterial.opacity = SHADOW_OPACITY * opacity
      playerShadowMesh.visible = localPlayerVisible && opacity > 0
    }
    if (outlineMesh) outlineMesh.visible = localPlayerVisible && opacity > 0 && outlineMesh.visible
    if (opacity !== playerOpacity) {
      playerOpacity = opacity
      playerMaterial.transparent = opacity < 1
      playerMaterial.opacity = opacity
      playerMaterial.depthWrite = opacity >= 1
      playerMaterial.alphaTest = opacity < 1 ? 0 : 0.5
      playerMaterial.needsUpdate = true
    }
  }

  /** Contours debug : exclusions en rouge, lignes de milieu en jaune. */
  function updateDebugLines(): void {
    if (!DEBUG.EXCLUSION_ZONES) {
      debugExclusion.visible = false
      debugTileMiddle.visible = false
      return
    }
    const red = [...debugStaticExclusion]
    const yellow = [...debugStaticMiddle]

    const addActor = (
      x: number,
      y: number,
      floor: number,
      dz: number,
      frames: PlayerFrames,
      scaleX: number,
      scaleY: number,
    ): void => {
      const footprint = frames.footprint
      if (footprint) {
        pushDebugRect(
          red,
          x - TILE / 2 + footprint.x,
          gameH - y + footprint.y,
          floor * FLOOR_HEIGHT + dz + 0.5,
          footprint.w,
          footprint.h,
        )
      }
      // Ligne horizontale du tileMiddle dans le plan du sprite.
      const middle = TILE / 2 - frames.anchor.y
      const left = x - TILE / 2 + frames.anchor.x
      pushDebugSegment(
        yellow,
        left,
        gameH - y + frames.anchor.y,
        floor * FLOOR_HEIGHT + dz + middle * scaleY,
        left + frames.frameWidth * scaleX,
        gameH - y + frames.anchor.y,
        floor * FLOOR_HEIGHT + dz + middle * scaleY,
      )
    }

    if (playerFrames) {
      addActor(playerX, playerY, playerFloor, playerDz, playerFrames, playerScaleX, playerScaleY)
    }
    for (const remote of remotePlayers.values()) {
      addActor(remote.x, remote.y, remote.floor, remote.dz, remote.frames, remote.scaleX, remote.scaleY)
    }

    const setLines = (lines: THREE.LineSegments, points: number[]): void => {
      if (!points.length) {
        lines.visible = false
        return
      }
      lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      lines.visible = true
    }
    setLines(debugExclusion, red)
    setLines(debugTileMiddle, yellow)
  }

  function applyRemotePlayer(remote: RemotePlayerVisual): void {
    const frames = remote.frames.directions[remote.facing] ?? remote.frames.directions.down
    const texture = frames[remote.frame] ?? frames[1] ?? frames[0]
    if (texture) remote.material.map = texture
    const opacity = remote.opacity
    const transparent = opacity < 1
    if (
      remote.material.transparent !== transparent ||
      remote.material.opacity !== opacity ||
      remote.material.depthWrite !== !transparent ||
      remote.material.alphaTest !== (transparent ? 0 : 0.5)
    ) {
      remote.material.transparent = transparent
      remote.material.opacity = opacity
      remote.material.depthWrite = !transparent
      remote.material.alphaTest = transparent ? 0 : 0.5
      remote.material.needsUpdate = true
    }
    remote.shadowMaterial.opacity = SHADOW_OPACITY * opacity
    const tiltRadians = -(remote.tilt * Math.PI) / 180
    remote.mesh.rotation.z = tiltRadians
    const halfWidth = (remote.frames.frameWidth * remote.scaleX) / 2
    const halfHeight = (remote.frames.frameHeight * remote.scaleY) / 2
    // A rotated billboard extends by its width instead of its height in Z.
    const zExtent =
      Math.abs(Math.sin(tiltRadians)) * halfWidth +
      Math.abs(Math.cos(tiltRadians)) * halfHeight
    const anchorX =
      remote.x - TILE / 2 + remote.frames.anchor.x + (remote.frames.frameWidth * remote.scaleX) / 2
    const anchorY = remote.frames.anchor.y
    const offset = remote.dead ? CORPSE_OFFSET : null
    if (texture) remote.shadowMaterial.map = texture
    remote.shadowMesh.scale.set(remote.scaleX, remote.scaleY, 1)
    remote.shadowMesh.position.set(
      anchorX + (offset?.x ?? 0) + halfHeight,
      gameH - remote.y + anchorY + (offset?.y ?? 0),
      remote.floor * FLOOR_HEIGHT + remote.dz + SHADOW_Z,
    )
    remote.mesh.position.set(
      anchorX + (offset?.x ?? 0),
      gameH - remote.y + anchorY + (offset?.y ?? 0),
      remote.floor * FLOOR_HEIGHT + remote.dz + zExtent + (offset?.z ?? 0),
    )
    if (DEBUG.Z_ORDER) {
      console.log('[debug][z-order] remote', {
        id: remote.mesh.uuid,
        mesh: remote.mesh.position.toArray(),
        anchor: remote.frames.anchor,
      })
    }
  }

  function setViewport(width: number, height: number): void {
    viewW = Math.max(1, Math.round(width))
    viewH = Math.max(1, Math.round(height))
    renderer.setSize(viewW, viewH, false)
    pixelTarget.setSize(viewW, viewH)
    postMaterial.uniforms.resolution!.value.set(viewW, viewH)
    checkerTexture.repeat.set(viewW / (CHECKERBOARD_CELL * 2), viewH / (CHECKERBOARD_CELL * 2))
    applyFrustum()
    applyCamera()
  }

  function resize(hostWidth: number, hostHeight: number): void {
    const hostW = Math.max(1, hostWidth)
    const hostH = Math.max(1, hostHeight)
    const scaleByWidth = hostW / VIEW_W
    const scaleByHeight = hostH / VIEW_H
    if (scaleByWidth <= scaleByHeight) {
      setViewport(VIEW_W, Math.max(VIEW_H, Math.round(hostH / scaleByWidth)))
    } else {
      setViewport(Math.max(VIEW_W, Math.round(hostW / scaleByHeight)), VIEW_H)
    }
  }

  rebuild()
  applyFrustum()
  applyCamera()

  const game3d: Game3D = {
    scene,
    camera,
    renderer,
    setCenter(x: number, y: number, z = 0): void {
      // Repère 2D de la carte (y vers le bas), comme la caméra du jeu.
      centerX = x
      centerY = gameH - y
      centerZ = z
      applyCamera()
    },
    setIndoorCut(floor: number | null, wallRow: number | null): void {
      if (cutFloor === floor && cutWallRow === wallRow) return
      cutFloor = floor
      cutWallRow = wallRow
      dirty = true
    },
    setIdeWallsVisible(visible: boolean): void {
      if (ideWallsVisible === visible) return
      ideWallsVisible = visible
      dirty = true
    },
    setIdeLayersVisible(layers: IdeLayerVisibility): void {
      if (
        ideLayersVisible.roofs === layers.roofs &&
        ideLayersVisible.walls === layers.walls &&
        ideLayersVisible.decorations === layers.decorations &&
        ideLayersVisible.floors === layers.floors &&
        ideLayersVisible.ground === layers.ground &&
        ideLayersVisible.surface === layers.surface &&
        ideLayersVisible.decor === layers.decor &&
        ideLayersVisible.wallExt === layers.wallExt &&
        ideLayersVisible.wallInt === layers.wallInt &&
        ideLayersVisible.roof === layers.roof
      ) {
        return
      }
      ideLayersVisible = { ...layers }
      dirty = true
    },
    setCheckerboardBackground(enabled: boolean): void {
      if (checkerboardBackground === enabled) return
      checkerboardBackground = enabled
      scene.background = enabled ? checkerTexture : background
    },
    setCameraYaw(angle: number): void {
      if (cameraYaw === angle) return
      cameraYaw = angle
      applyCamera()
    },
    setViewport,
    setZoom(zoom: number): void {
      const next = Number.isFinite(zoom) ? Math.max(0.5, Math.min(2, zoom)) : 1
      if (next === worldZoom) return
      worldZoom = next
      applyFrustum()
      applyCamera()
    },
    resize,
    setTiles(next: Tile3DMap): void {
      currentTiles = next
      gameH = map.height * TILE
      removed.clear()
      rebuild()
    },
    markDirty(): void {
      dirty = true
    },
    removeAt(x: number, y: number): void {
      removed.add(`${x},${y}`)
      dirty = true
    },
    setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void {
      const same =
        cell === hiddenPreviewCell ||
        (cell !== null &&
          hiddenPreviewCell !== null &&
          cell.x === hiddenPreviewCell.x &&
          cell.y === hiddenPreviewCell.y &&
          cell.layer === hiddenPreviewCell.layer)
      if (same) return
      hiddenPreviewCell = cell
      dirty = true
    },
    setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void {
      const same =
        cell === previewTileCell ||
        (cell !== null &&
          previewTileCell !== null &&
          cell.x === previewTileCell.x &&
          cell.y === previewTileCell.y &&
          cell.tileId === previewTileCell.tileId &&
          cell.variant === previewTileCell.variant &&
          cell.layer === previewTileCell.layer)
      if (same) return
      previewTileCell = cell
      dirty = true
    },
    projectToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
      const point = new THREE.Vector3(x, gameH - y - 0.5, z).project(camera)
      return {
        x: point.x,
        y: point.y,
        visible: point.z >= -1 && point.z <= 1,
      }
    },
    addPlayer(frames: PlayerFrames, scaleX: number, scaleY: number): void {
      playerFrames = frames
      playerScaleX = scaleX
      playerScaleY = scaleY
      if (outlineMesh) scene.remove(outlineMesh)
      outlineMaterial?.dispose()
      outlineMesh = null
      outlineMaterial = null
      if (playerMesh) {
        detachDebugPrimitives(playerMesh)
        scene.remove(playerMesh)
        playerGeometry?.dispose()
        playerMaterial?.dispose()
      }
      if (playerShadowMesh) {
        scene.remove(playerShadowMesh)
        playerShadowMaterial?.dispose()
        playerShadowMesh = null
        playerShadowMaterial = null
      }
      playerGeometry = new THREE.PlaneGeometry(frames.frameWidth, frames.frameHeight)
      playerMaterial = new THREE.MeshBasicMaterial({
        map: frames.directions.down[1] ?? frames.directions.down[0] ?? null,
        alphaTest: 0.5,
        toneMapped: false,
      })
      playerMesh = new THREE.Mesh(playerGeometry, playerMaterial)
      playerMesh.name = 'player'
      playerMesh.rotation.x = Math.PI / 2
      playerMesh.scale.set(scaleX, scaleY, 1)
      playerMesh.renderOrder = PLAYER_RENDER_ORDER
      scene.add(playerMesh)
      attachDebugPrimitives(playerMesh)

      if (DEBUG.SHADOW) {
        // Ground shadow: the same frame silhouette laid horizontally to the right
        // (the sun is on the left), at the character's feet.
        playerShadowMaterial = new THREE.MeshBasicMaterial({
          map: playerMaterial.map,
          color: 0x000000,
          transparent: true,
          opacity: SHADOW_OPACITY,
          alphaTest: 0.05,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        })
        playerShadowMesh = new THREE.Mesh(playerGeometry, playerShadowMaterial)
        playerShadowMesh.rotation.z = -Math.PI / 2
        playerShadowMesh.renderOrder = SHADOW_RENDER_ORDER
        scene.add(playerShadowMesh)
      }

      // Silhouette du perso, dessinée seulement là où un obstacle est plus
      // proche (GreaterDepth) : derrière un arbre/mur, pas dans le vide.
      // Rendue après le perso pour que le depth buffer contienne son sprite.
      outlineMaterial = new THREE.MeshBasicMaterial({
        map: frames.directions.down[1] ?? frames.directions.down[0] ?? null,
        color: OUTLINE_COLOR,
        alphaTest: 0.5,
        transparent: true,
        opacity: OUTLINE_OPACITY,
        depthTest: true,
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
        toneMapped: false,
        // Léger biais vers la caméra : à profondeur égale avec le sprite du
        // perso (même plan), la silhouette échoue toujours le test et ne
        // clignote pas ; un vrai obstacle reste bien plus proche.
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      })
      outlineMesh = new THREE.Mesh(playerGeometry, outlineMaterial)
      outlineMesh.rotation.x = Math.PI / 2
      outlineMesh.renderOrder = OUTLINE_RENDER_ORDER
      scene.add(outlineMesh)
      applyPlayer()
    },
    setPlayerOpacity(opacity: number): void {
      playerOpacityBase = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1
      applyPlayer()
    },
    setPlayer(
    x: number,
    y: number,
    floor: number,
    dz: number,
    facing: Facing,
    frame: number,
  ): void {
      const floorChanged = floor !== playerFloor
      playerX = x
      playerY = y
      playerFloor = floor
      tileShadowGroup.position.z = floor * FLOOR_HEIGHT
      playerDz = dz
      playerFacing = facing
      playerFrame = frame
      // Dehors, les traits de plafond dépendent de l'étage du joueur.
      if (floorChanged && cutFloor === null) dirty = true
      applyPlayer()
    },
    setPlayerTilt(degrees: number): void {
      playerTilt = Number.isFinite(degrees) ? degrees : 0
      applyPlayer()
    },
    addRemotePlayer(id: string, frames: PlayerFrames, scaleX: number, scaleY: number): void {
      const previous = remotePlayers.get(id)
      if (previous) {
        detachDebugPrimitives(previous.mesh)
        scene.remove(previous.mesh)
        scene.remove(previous.shadowMesh)
        previous.material.dispose()
        previous.shadowMaterial.dispose()
        previous.geometry.dispose()
      }
      const geometry = new THREE.PlaneGeometry(frames.frameWidth, frames.frameHeight)
      const material = new THREE.MeshBasicMaterial({
        map: frames.directions.down[1] ?? frames.directions.down[0] ?? null,
        alphaTest: 0.5,
        toneMapped: false,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = `npc:${id}`
      mesh.rotation.x = Math.PI / 2
      mesh.scale.set(scaleX, scaleY, 1)
    mesh.renderOrder = REMOTE_PLAYER_RENDER_ORDER
      scene.add(mesh)
      attachDebugPrimitives(mesh)
      const shadowMaterial = new THREE.MeshBasicMaterial({
        map: material.map,
        color: 0x000000,
        transparent: true,
        opacity: SHADOW_OPACITY,
        alphaTest: 0.05,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
      const shadowMesh = new THREE.Mesh(geometry, shadowMaterial)
      shadowMesh.rotation.z = -Math.PI / 2
      shadowMesh.renderOrder = SHADOW_RENDER_ORDER
      shadowMesh.visible = DEBUG.SHADOW
      scene.add(shadowMesh)
      const remote: RemotePlayerVisual = {
        mesh,
        material,
        shadowMesh,
        shadowMaterial,
        geometry,
        frames,
        scaleX,
        scaleY,
        x: 0,
        y: 0,
        floor: 0,
        dz: 0,
        facing: 'down',
        frame: 1,
        tilt: 0,
        dead: false,
        opacity: 1,
      }
      remotePlayers.set(id, remote)
      applyRemotePlayer(remote)
    },
    setRemotePlayer(
      id: string,
      x: number,
      y: number,
      floor: number,
      dz: number,
      facing: Facing,
      frame: number,
    ): void {
      const remote = remotePlayers.get(id)
      if (!remote) return
      remote.x = x
      remote.y = y
      remote.floor = floor
      remote.dz = dz
      remote.facing = facing
      remote.frame = frame
      applyRemotePlayer(remote)
    },
    setRemotePlayerTilt(id: string, degrees: number): void {
      const remote = remotePlayers.get(id)
      if (!remote) return
      remote.tilt = Number.isFinite(degrees) ? degrees : 0
      applyRemotePlayer(remote)
    },
    setRemotePlayerDead(id: string, dead: boolean): void {
      const remote = remotePlayers.get(id)
      if (!remote) return
      remote.dead = dead
      applyRemotePlayer(remote)
    },
    setRemotePlayerOpacity(id: string, opacity: number): void {
      const remote = remotePlayers.get(id)
      if (!remote) return
      remote.opacity = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1
      applyRemotePlayer(remote)
    },
    removeRemotePlayer(id: string): void {
      const remote = remotePlayers.get(id)
      if (!remote) return
      detachDebugPrimitives(remote.mesh)
      scene.remove(remote.mesh)
      scene.remove(remote.shadowMesh)
      remote.material.dispose()
      remote.shadowMaterial.dispose()
      remote.geometry.dispose()
      remotePlayers.delete(id)
    },
    addGameEffect(options: GameEffectSpriteOptions): string {
      const texture = new THREE.Texture(options.image)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.magFilter = THREE.NearestFilter
      texture.minFilter = THREE.NearestFilter
      texture.generateMipmaps = false
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      const frameRows = Math.max(1, options.frameRows ?? 1)
      const frameRow = Math.max(0, Math.min(frameRows - 1, options.frameRow ?? 0))
      texture.repeat.set(1 / Math.max(1, options.frames), 1 / frameRows)
      texture.needsUpdate = true
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        alphaTest: 0.01,
      })
      const sprite = new THREE.Sprite(material)
      const size = 64 * Math.max(0.05, options.scale ?? 1)
      sprite.scale.set(size, size, 1)
      const setPosition = (x: number, y: number, floor: number): void => {
        sprite.position.set(
          (x + 0.5) * TILE,
          gameH - (y + 0.5) * TILE,
          floor * FLOOR_HEIGHT + size / 2,
        )
      }
      setPosition(options.x, options.y, options.floor)
      scene.add(sprite)
      const id = `effect-${nextGameEffectId++}`
      gameEffects.set(id, {
        sprite,
        material,
        texture,
        frames: Math.max(1, options.frames),
        frameRows,
        frameRow,
        duration: Math.max(0.01, options.duration),
        fps: Math.max(0.01, options.fps ?? options.frames / Math.max(0.01, options.duration)),
        loop: options.loop ?? false,
        startedAt: performance.now(),
        follow: options.follow,
      })
      return id
    },
    removeGameEffect(id: string): void {
      const effect = gameEffects.get(id)
      if (!effect) return
      scene.remove(effect.sprite)
      effect.texture.dispose()
      effect.material.dispose()
      gameEffects.delete(id)
    },
    setPixelation(size: number): void {
      pixelation = Math.max(1, size)
    },
    render(): void {
      if (dirty) {
        dirty = false
        rebuild()
      }
      const now = performance.now()
      animateTiles(now / 1000)
      for (const [id, effect] of [...gameEffects]) {
        if (effect.follow) {
          const target = effect.follow()
          if (!target) {
            scene.remove(effect.sprite)
            effect.texture.dispose()
            effect.material.dispose()
            gameEffects.delete(id)
            continue
          }
          effect.sprite.position.set(
            (target.x + 0.5) * TILE,
            gameH - (target.y + 0.5) * TILE,
            target.floor * FLOOR_HEIGHT + effect.sprite.scale.y / 2,
          )
        }
        const elapsed = (now - effect.startedAt) / 1000
        if (!effect.loop && elapsed >= effect.duration) {
          scene.remove(effect.sprite)
          effect.texture.dispose()
          effect.material.dispose()
          gameEffects.delete(id)
          continue
        }
        const rawFrame = Math.floor(elapsed * effect.fps)
        const frame = effect.loop ? rawFrame % effect.frames : Math.min(rawFrame, effect.frames - 1)
        effect.texture.offset.set(frame / effect.frames, effect.frameRow / effect.frameRows)
      }
      updateDebugLines()
      updateDebugPrimitives()
      if (pixelation > 1.001) {
        renderer.setRenderTarget(pixelTarget)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)
        postMaterial.uniforms.pixelSize!.value = Math.floor(pixelation)
        renderer.render(postScene, postCamera)
      } else {
        renderer.setRenderTarget(null)
        renderer.render(scene, camera)
      }
    },
    setLocalPlayerVisible(visible: boolean): void {
      localPlayerVisible = visible
      if (!visible) {
        if (playerMesh) playerMesh.visible = false
        if (playerShadowMesh) playerShadowMesh.visible = false
        if (outlineMesh) outlineMesh.visible = false
      }
    },
    setWireframe(on: boolean): void {
      for (const material of materials) material.wireframe = on
      if (playerMaterial) playerMaterial.wireframe = on
      if (outlineMaterial) outlineMaterial.wireframe = on
    },
    destroy(): void {
      checkerTexture.dispose()
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
      geometries = []
      materials = []
      if (outlineMesh) scene.remove(outlineMesh)
      outlineMaterial?.dispose()
      outlineMesh = null
      outlineMaterial = null
      if (playerMesh) scene.remove(playerMesh)
      if (playerShadowMesh) scene.remove(playerShadowMesh)
      playerGeometry?.dispose()
      playerMaterial?.dispose()
      playerShadowMaterial?.dispose()
      playerMesh = null
      playerShadowMesh = null
      playerShadowMaterial = null
      playerGeometry = null
      playerMaterial = null
      for (const object of [...debugPrimitiveVisuals.keys()]) detachDebugPrimitives(object)
      debugPrimitives.clear()
      scene.remove(debugPrimitives)
      for (const remote of remotePlayers.values()) {
        scene.remove(remote.mesh)
        scene.remove(remote.shadowMesh)
        remote.material.dispose()
        remote.shadowMaterial.dispose()
        remote.geometry.dispose()
      }
      remotePlayers.clear()
      for (const effect of gameEffects.values()) {
        scene.remove(effect.sprite)
        effect.texture.dispose()
        effect.material.dispose()
      }
      gameEffects.clear()
      debugExclusion.geometry.dispose()
      ;(debugExclusion.material as THREE.Material).dispose()
      debugTileMiddle.geometry.dispose()
      ;(debugTileMiddle.material as THREE.Material).dispose()
      pixelTarget.dispose()
      postMaterial.dispose()
      postQuad.geometry.dispose()
      gameGroup.clear()
      scene.clear()
      renderer.dispose()
    },
  }

  if (DEBUG.PRIMITIVES) {
    ;(window as unknown as Record<string, unknown>).__codefunDebug = {
      scene,
      camera,
      renderer,
      debug: DEBUG,
      listPrimitives,
      updateDebugPrimitives,
    }
  }

  return game3d
}
