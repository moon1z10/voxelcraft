// 하늘 — 그라데이션 돔 + 태양·달 + 별 (연출 전용, 지형 밝기는 스칼라 곡선, PLAN.md §2.10)

import * as THREE from 'three'
import { DAY_TICKS } from '../core/config'
import { mulberry32 } from '../core/rng'
import { extractTile, type Atlas } from '../textures/atlas'
import { TILE_INDEX, TILE_SIZE } from '../textures/tiles'

const NIGHT_TOP = new THREE.Color(0.012, 0.02, 0.07)
const NIGHT_HOR = new THREE.Color(0.03, 0.05, 0.11)
const DAY_TOP = new THREE.Color(0.25, 0.45, 0.92)
const DAY_HOR = new THREE.Color(0.65, 0.8, 0.97)
const DUSK_HOR = new THREE.Color(0.95, 0.45, 0.18)

export interface SkyState {
  light: number
  fogColor: THREE.Color
}

function spriteTexture(atlas: Atlas, tile: number): THREE.DataTexture {
  const px = extractTile(atlas, tile)
  // extractTile 은 y=0 이 시각적 위 — GL 텍스처는 하단부터라 뒤집기
  const flipped = new Uint8ClampedArray(px.length)
  for (let y = 0; y < TILE_SIZE; y++) {
    flipped.set(px.subarray(y * TILE_SIZE * 4, (y + 1) * TILE_SIZE * 4), (TILE_SIZE - 1 - y) * TILE_SIZE * 4)
  }
  const tex = new THREE.DataTexture(flipped, TILE_SIZE, TILE_SIZE, THREE.RGBAFormat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.needsUpdate = true
  return tex
}

export class Sky {
  private readonly group = new THREE.Group()
  private readonly domeMat: THREE.ShaderMaterial
  private readonly sun: THREE.Sprite
  private readonly moon: THREE.Sprite
  private readonly starsMat: THREE.PointsMaterial
  private readonly state: SkyState = { light: 1, fogColor: new THREE.Color() }

  constructor(scene: THREE.Scene, atlas: Atlas) {
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() } },
      vertexShader: `
        varying vec3 vPos;
        void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; varying vec3 vPos;
        void main() {
          float h = normalize(vPos).y;
          float t = smoothstep(-0.02, 0.42, h);
          gl_FragColor = vec4(mix(uHorizon, uTop, t), 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), this.domeMat)
    dome.renderOrder = -3
    dome.frustumCulled = false
    this.group.add(dome)

    // 별 — 시드 결정적 배치
    const rng = mulberry32(777)
    const starPos = new Float32Array(350 * 3)
    for (let i = 0; i < 350; i++) {
      // 구면 균등 분포 (상반구 위주)
      const z = rng() * 2 - 1
      const a = rng() * Math.PI * 2
      const r = Math.sqrt(1 - z * z)
      starPos[i * 3] = Math.cos(a) * r * 800
      starPos[i * 3 + 1] = Math.abs(z) * 800 + 30
      starPos[i * 3 + 2] = Math.sin(a) * r * 800
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    this.starsMat = new THREE.PointsMaterial({
      color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false,
    })
    const stars = new THREE.Points(starGeo, this.starsMat)
    stars.renderOrder = -2
    stars.frustumCulled = false
    this.group.add(stars)

    // depthTest true — 지형이 태양/달을 자연 차폐 (지평선·지하에서 뚫고 보이는 것 방지)
    const sunMat = new THREE.SpriteMaterial({ map: spriteTexture(atlas, TILE_INDEX.sun), transparent: true, fog: false, depthTest: true, depthWrite: false })
    this.sun = new THREE.Sprite(sunMat)
    this.sun.scale.set(90, 90, 1)
    this.sun.renderOrder = -1
    const moonMat = new THREE.SpriteMaterial({ map: spriteTexture(atlas, TILE_INDEX.moon), transparent: true, fog: false, depthTest: true, depthWrite: false })
    this.moon = new THREE.Sprite(moonMat)
    this.moon.scale.set(60, 60, 1)
    this.moon.renderOrder = -1
    this.group.add(this.sun, this.moon)

    scene.add(this.group)
  }

  /** timeTicks → 조명·하늘 갱신. 반환: 전역 조명 스칼라 + 안개색 */
  update(timeTicks: number, cameraPos: THREE.Vector3): SkyState {
    const tod = (timeTicks % DAY_TICKS) / DAY_TICKS // 0 = 자정
    // 낮 계수: 0.2~0.3 램프업, 0.7~0.8 램프다운 (구간 단조, §2.10)
    const f = smooth01((tod - 0.2) / 0.1) * (1 - smooth01((tod - 0.7) / 0.1))
    // 새벽/황혼 지평선 오렌지
    const dusk = Math.max(bell(tod, 0.25, 0.07), bell(tod, 0.75, 0.07))

    const top = NIGHT_TOP.clone().lerp(DAY_TOP, f)
    const hor = NIGHT_HOR.clone().lerp(DAY_HOR, f).lerp(DUSK_HOR, dusk * 0.7)
    ;(this.domeMat.uniforms.uTop.value as THREE.Color).copy(top)
    ;(this.domeMat.uniforms.uHorizon.value as THREE.Color).copy(hor)
    this.starsMat.opacity = (1 - f) * 0.9

    // 태양·달 궤도: tod 0.25 = 동쪽 지평선, 0.5 = 천정
    const theta = (tod - 0.25) * Math.PI * 2
    const sd = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0.18).normalize()
    this.sun.position.copy(sd.clone().multiplyScalar(700))
    this.moon.position.copy(sd.clone().multiplyScalar(-700))

    this.group.position.copy(cameraPos)

    this.state.light = 0.25 + 0.75 * f
    this.state.fogColor.copy(hor)
    return this.state
  }
}

function smooth01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}
function bell(x: number, center: number, width: number): number {
  const d = Math.abs(x - center) / width
  return d >= 1 ? 0 : 1 - d * d
}
