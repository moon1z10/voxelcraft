// 청크 메시 → THREE 지오메트리 관리 (PLAN.md §2.5)
// 재질 3버킷 공유 · 수동 boundingSphere · matrixAutoUpdate=false · 낮/밤 = material.color 스칼라

import * as THREE from 'three'
import { CHUNK_X, CHUNK_Z } from '../core/config'
import type { Atlas } from '../textures/atlas'
import type { ChunkMeshData, MeshBuffers } from '../meshing/mesher'
import { packChunkKey } from '../voxel/world'

interface ColumnMeshes {
  opaque: THREE.Mesh | null
  cutout: THREE.Mesh | null
  water: THREE.Mesh | null
}

export class ChunkRenderer {
  private readonly scene: THREE.Scene
  private readonly materials: { opaque: THREE.MeshBasicMaterial; cutout: THREE.MeshBasicMaterial; water: THREE.MeshBasicMaterial }
  private readonly columns = new Map<number, ColumnMeshes>()

  constructor(scene: THREE.Scene, atlas: Atlas) {
    this.scene = scene
    const tex = new THREE.DataTexture(atlas.data, atlas.width, atlas.height, THREE.RGBAFormat)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.generateMipmaps = false
    tex.needsUpdate = true

    this.materials = {
      opaque: new THREE.MeshBasicMaterial({ map: tex, vertexColors: true }),
      cutout: new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }),
      water: new THREE.MeshBasicMaterial({
        map: tex, vertexColors: true, transparent: true, opacity: 0.85,
        depthWrite: false, side: THREE.DoubleSide, // 수중에서 수면 보임 (§2.5)
      }),
    }
  }

  /** 낮/밤 전역 조명 스칼라 (§2.10) */
  setLight(scalar: number): void {
    for (const m of Object.values(this.materials)) m.color.setScalar(scalar)
  }

  setChunkMesh(cx: number, cz: number, data: ChunkMeshData): void {
    const key = packChunkKey(cx, cz)
    this.removeChunkMesh(cx, cz)
    const col: ColumnMeshes = { opaque: null, cutout: null, water: null }
    col.opaque = this.buildMesh(cx, cz, data.opaque, this.materials.opaque, data.yMin, data.yMax, 0)
    col.cutout = this.buildMesh(cx, cz, data.cutout, this.materials.cutout, data.yMin, data.yMax, 0)
    col.water = this.buildMesh(cx, cz, data.water, this.materials.water, data.yMin, data.yMax, 1)
    this.columns.set(key, col)
  }

  private buildMesh(
    cx: number, cz: number, buffers: MeshBuffers, material: THREE.Material,
    yMin: number, yMax: number, renderOrder: number,
  ): THREE.Mesh | null {
    if (buffers.indices.length === 0) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2))
    geo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3, true))
    geo.setIndex(new THREE.BufferAttribute(buffers.indices, 1))
    // 수동 boundingSphere (§2.5) — Three 는 sphere 기반 컬링, 자동 계산은 전체 정점 순회
    const dy = yMax - yMin
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(CHUNK_X / 2, (yMin + yMax) / 2, CHUNK_Z / 2),
      0.5 * Math.sqrt(CHUNK_X * CHUNK_X + CHUNK_Z * CHUNK_Z + dy * dy) + 1,
    )
    const mesh = new THREE.Mesh(geo, material)
    mesh.position.set(cx * CHUNK_X, 0, cz * CHUNK_Z)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    mesh.renderOrder = renderOrder
    this.scene.add(mesh)
    return mesh
  }

  removeChunkMesh(cx: number, cz: number): void {
    const key = packChunkKey(cx, cz)
    const col = this.columns.get(key)
    if (!col) return
    for (const mesh of [col.opaque, col.cutout, col.water]) {
      if (mesh) {
        this.scene.remove(mesh)
        mesh.geometry.dispose()
      }
    }
    this.columns.delete(key)
  }

  hasMesh(cx: number, cz: number): boolean {
    return this.columns.has(packChunkKey(cx, cz))
  }

  get meshedCount(): number {
    return this.columns.size
  }
}
