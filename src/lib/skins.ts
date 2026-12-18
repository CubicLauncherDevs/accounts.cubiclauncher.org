export const MAX_SKIN_BYTES = 128 * 1024
/** HD capes carry more detail than a skin; CubAuth accepts up to 1 MiB. */
export const MAX_CAPE_BYTES = 1024 * 1024
export const MAX_CAPES = 10
/** Capes may be any whole multiple of 64 × 32 up to 1024 × 512. */
const MAX_CAPE_SCALE = 16

function bytesLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${bytes / (1024 * 1024)} MiB` : `${bytes / 1024} KiB`
}

/** Read dimensions before the browser/3D viewer decodes the PNG. Server validation remains authoritative. */
async function pngSize(
  file: File,
  kind: string,
  maxBytes = MAX_SKIN_BYTES,
): Promise<{ width: number; height: number }> {
  if (file.size > maxBytes) throw new Error(`La ${kind} supera los ${bytesLabel(maxBytes)} permitidos.`)
  const header = new Uint8Array(await file.slice(0, 33).arrayBuffer())
  if (
    header.length < 33 ||
    ![137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => header[i] === value) ||
    String.fromCharCode(...header.slice(12, 16)) !== 'IHDR'
  )
    throw new Error('Elegí una imagen PNG válida.')
  const view = new DataView(header.buffer)
  if (header[28] !== 0 || (header[24] ?? 16) > 8)
    throw new Error('Usá un PNG no entrelazado de hasta 8 bits por canal.')
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

export async function validateSkinFile(file: File): Promise<{ width: number; height: number }> {
  const size = await pngSize(file, 'skin')
  if (size.width !== 64 || ![32, 64].includes(size.height))
    throw new Error('La skin debe medir 64 × 64 o 64 × 32 píxeles.')
  return size
}

export async function validateCapeFile(file: File): Promise<{ width: number; height: number }> {
  const size = await pngSize(file, 'capa', MAX_CAPE_BYTES)
  const fits =
    size.width % 64 === 0 &&
    size.width >= 64 &&
    size.width <= 64 * MAX_CAPE_SCALE &&
    size.height * 2 === size.width
  if (!fits) throw new Error('La capa debe medir 64 × 32 píxeles o un múltiplo, hasta 1024 × 512.')
  return size
}

export function referenceSkin(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#b8bac1'
  ctx.fillRect(0, 0, 32, 16)
  ctx.fillStyle = '#666971'
  ctx.fillRect(16, 16, 24, 16)
  ctx.fillStyle = '#93959e'
  ctx.fillRect(40, 16, 16, 16)
  ctx.fillRect(32, 48, 16, 16)
  ctx.fillStyle = '#3f4149'
  ctx.fillRect(0, 16, 16, 16)
  ctx.fillRect(16, 48, 16, 16)
  ctx.fillStyle = '#2e3036'
  ctx.fillRect(10, 11, 2, 1)
  ctx.fillRect(14, 11, 2, 1)
  ctx.fillStyle = '#e9e9ed'
  ctx.fillRect(20, 21, 3, 3)
  return canvas
}
