import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGlbMetrics } from './glbMetrics.js'

function createGlb(document) {
  const json = JSON.stringify(document)
  const paddedJson = json + ' '.repeat((4 - json.length % 4) % 4)
  const chunk = new TextEncoder().encode(paddedJson)
  const buffer = new ArrayBuffer(20 + chunk.length)
  const view = new DataView(buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, buffer.byteLength, true)
  view.setUint32(12, chunk.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  new Uint8Array(buffer, 20).set(chunk)
  return buffer
}

test('counts indexed triangles and vertices in a GLB mesh', () => {
  const buffer = createGlb({
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ count: 4 }, { count: 6 }],
  })

  assert.deepEqual(parseGlbMetrics(buffer), { vertices: 4, polygons: 2 })
})

test('counts triangle-strip primitives and rejects an invalid GLB header', () => {
  const buffer = createGlb({
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 5 }] }],
    accessors: [{ count: 5 }],
  })

  assert.deepEqual(parseGlbMetrics(buffer), { vertices: 5, polygons: 3 })
  assert.throws(() => parseGlbMetrics(new ArrayBuffer(24)), /неверный заголовок/)
})
