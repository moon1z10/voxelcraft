// 청크 RLE 코덱 (PLAN.md §2.11) — [run(1..255), value] 페어. RLE 가 원본보다 크면 raw 폴백.

export interface Encoded {
  raw: boolean
  data: Uint8Array
}

export function encodeChunk(voxels: Uint8Array): Encoded {
  const out: number[] = []
  let i = 0
  while (i < voxels.length) {
    const v = voxels[i]
    let run = 1
    while (run < 255 && i + run < voxels.length && voxels[i + run] === v) run++
    out.push(run, v)
    i += run
    if (out.length >= voxels.length) {
      return { raw: true, data: new Uint8Array(voxels) } // 폴백
    }
  }
  return { raw: false, data: new Uint8Array(out) }
}

export function decodeChunk(enc: Encoded, expectedLength: number): Uint8Array {
  if (enc.raw) {
    if (enc.data.length !== expectedLength) throw new Error('raw 청크 길이 불일치')
    return new Uint8Array(enc.data)
  }
  const out = new Uint8Array(expectedLength)
  let o = 0
  for (let i = 0; i + 1 < enc.data.length; i += 2) {
    const run = enc.data[i]
    const v = enc.data[i + 1]
    if (o + run > expectedLength) throw new Error('RLE 오버런')
    out.fill(v, o, o + run)
    o += run
  }
  if (o !== expectedLength) throw new Error('RLE 길이 불일치')
  return out
}
