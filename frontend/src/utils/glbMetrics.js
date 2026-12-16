export function parseGlbMetrics(arrayBuffer) {
  const view = new DataView(arrayBuffer)
  if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('Файл GLB имеет неверный заголовок.')
  }

  const declaredLength = view.getUint32(8, true)
  if (declaredLength > view.byteLength) throw new Error('Файл GLB загружен не полностью.')

  let offset = 12
  let document
  while (offset + 8 <= declaredLength) {
    const chunkLength = view.getUint32(offset, true)
    const chunkType = view.getUint32(offset + 4, true)
    const chunkStart = offset + 8
    const chunkEnd = chunkStart + chunkLength
    if (chunkEnd > declaredLength) throw new Error('Файл GLB содержит некорректный блок.')
    if (chunkType === 0x4e4f534a) {
      document = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, chunkStart, chunkLength)))
      break
    }
    offset = chunkEnd
  }
  if (!document || !Array.isArray(document.meshes)) throw new Error('В GLB не найдены данные сцены.')

  let vertices = 0
  let polygons = 0
  for (const mesh of document.meshes) {
    for (const primitive of mesh.primitives || []) {
      const positionAccessor = document.accessors?.[primitive.attributes?.POSITION]
      if (!positionAccessor) continue
      vertices += positionAccessor.count || 0
      const elementCount = primitive.indices === undefined
        ? positionAccessor.count || 0
        : document.accessors?.[primitive.indices]?.count || 0
      const mode = primitive.mode ?? 4
      if (mode === 4) polygons += Math.floor(elementCount / 3)
      else if (mode === 5 || mode === 6) polygons += Math.max(0, elementCount - 2)
    }
  }
  return { vertices, polygons }
}
