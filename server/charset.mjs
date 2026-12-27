import { deflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'latin1')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0)
  return Buffer.concat([length, name, data, crc])
}

/** Blank sheet: frames x 4 directions for a new charset layer. */
export function blankCharacterSheet(frameWidth, frameHeight, animationFrames = 3) {
  const width = frameWidth * animationFrames
  const height = frameHeight * 4
  const row = Buffer.alloc(1 + width * 4)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Builds the charset.json content for a new charset. */
export function charsetDefinition(input) {
  const frameWidth = input.frameWidth
  const frameHeight = input.frameHeight
  const animationFrames = input.animationFrames
  const axis = (size) => Array.from({ length: size }, (_, index) => index)
  return {
    format: 'codefun-charset@2',
    id: input.id,
    name: input.name,
    frameWidth,
    frameHeight,
    geometry: {
      from: [frameWidth, frameHeight],
      to: [frameWidth, frameHeight],
      x: axis(frameWidth),
      y: axis(frameHeight),
    },
    variants: animationFrames > 1
      ? {
          'walk-south': { row: 0, frames: animationFrames, fps: 6, loop: true },
          'walk-west': { row: 1, frames: animationFrames, fps: 6, loop: true },
          'walk-east': { row: 2, frames: animationFrames, fps: 6, loop: true },
          'walk-north': { row: 3, frames: animationFrames, fps: 6, loop: true },
        }
      : {},
  }
}
