export interface UploadImage {
  mediaType: 'image/jpeg'
  /** base64 without the data: prefix */
  data: string
}

/** Label photos stay large enough to read small print. */
export const LABEL_PHOTO = { maxDim: 2000, quality: 0.85 }

/** Well under the AI's limit for one picture, counted in base64 characters. */
const MOST_CHARACTERS = 4_500_000

/** Downscale so the longest side is at most maxDim, re-encoded as JPEG. A very busy picture gets a lower quality to stay under the limit. */
export async function downscaleImage(file: Blob, maxDim = 1024, quality = 0.8): Promise<UploadImage> {
  const bitmap = await createImageBitmap(file)
  const ratio = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * ratio)
  canvas.height = Math.round(bitmap.height * ratio)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (let q = quality; ; q -= 0.15) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', q))
    if (!blob) throw new Error('Could not encode image')
    const buf = new Uint8Array(await blob.arrayBuffer())
    let bin = ''
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    const data = btoa(bin)
    if (data.length <= MOST_CHARACTERS || q < 0.4) return { mediaType: 'image/jpeg', data }
  }
}
