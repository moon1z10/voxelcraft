# Voxelcraft

브라우저에서 돌아가는 마인크래프트 스타일 복셀 샌드박스 프로토타입.
순수 웹 기술(TypeScript + Three.js), 백엔드 없음, 정적 파일 배포.

![Voxelcraft — 시드 기반 무한 지형(평원·설산)](docs/screenshots/final.png)

## 스크린샷

10분 주기 낮/밤 사이클이 하늘·조명·안개를 실시간으로 동기화합니다 (동일 지점, 시간대만 다름):

| 정오 | 황혼 | 자정 |
|:---:|:---:|:---:|
| ![정오](docs/screenshots/noon.png) | ![황혼](docs/screenshots/dusk.png) | ![자정](docs/screenshots/midnight.png) |

## 실행

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # 정적 산출물 → dist/ (아무 정적 서버·GH Pages 에 배포 가능)
npm run preview    # 빌드 산출물 로컬 서빙
```

## 조작

| 입력 | 동작 |
|---|---|
| WASD / 마우스 | 이동 / 시점 |
| W 더블탭 | 달리기 |
| Space · Space 더블탭 | 점프 · 비행 토글 (비행 중 Space/Shift 상승·하강) |
| 좌클릭(홀드) / 우클릭(홀드) | 블록 파괴(연속) / 설치(반복) |
| 휠클릭 | 블록 픽 |
| 1–9 · 휠 | 핫바 선택 |
| E / Esc | 인벤토리(전체 팔레트) / 일시정지 메뉴 |
| T / R / F3 | 시간 스킵 / 리스폰 / 디버그 오버레이 |

물은 핫바에서 **물을 선택 중일 때만** 조준·제거할 수 있다 (좌클릭 = 제거, 우클릭 = 설치).
일시정지 메뉴에서 월드 내보내기/가져오기(`.vcworld`)·새 월드(시드)·시간 프리셋 사용 가능.

## 기능

- 시드 기반 무한 지형 — 바이옴 3종(평원·사막·설산), 동굴, 광석 4종, 나무·식물, 물, 청크 스트리밍(생성 반경 9 / 메시 8 / 언로드 10)
- 블록 21종, 절차적 픽셀 텍스처(외부 에셋 0), 정점 AO + 면 셰이딩(언릿 베이크)
- 1인칭 물리(AABB 충돌·수영·비행), 레이캐스트 편집(연쇄 식물 파괴·치환 설치 규칙)
- 낮/밤 10분 주기(하늘 그라데이션·태양·달·별·조명 스칼라·안개 동기화)
- IndexedDB 자동저장(수정 청크만, RLE) + 파일 내보내기/가져오기
- `?test=1` 결정적 테스트 모드(`window.__voxel` API), `?seed=`, `?fresh=1`

## 검증

```bash
npm test                     # 단위 62개 (노이즈·메셔·물리·DDA·RLE·저장 …)
npm run build                # typecheck + 모듈 경계·초월함수 금지 검사 + 빌드
node scripts/playtest.mjs    # 브라우저 자동 플레이테스트 20개 (dev 서버 필요)
```

## 아키텍처 (PLAN.md §2)

```
src/
  core/      상수·PRNG (의존성 0)
  voxel/     블록 레지스트리·Chunk·World      ┐
  worldgen/  노이즈·바이옴·지형 (워커 실행)     │ three·DOM 금지
  meshing/   면 컬링 메셔·AO (순수 함수)        │ (scripts/check-boundaries.sh 로 강제)
  textures/  절차적 아틀라스 (순수 픽셀 함수)   │
  persist/   IndexedDB·RLE·export/import      ┘
  render/    three 렌더러·청크 매니저·하늘
  player/    물리·레이캐스트·상호작용
  ui/        HUD·인벤토리·메뉴·입력(포인터락)
  workers/   청크 워커 (생성+메싱)
  app.ts     조립 루트 + 고정 60Hz 루프
```

설계 근거·리뷰 이력은 `PLAN.md`, 단계별 구현 기록·스펙 차이는 `DEVLOG.md`.

## 알려진 한계

- worldgen 은 초월함수 금지로 크로스 엔진 결정적이지만, 자동 검증은 Chromium 만 수행 (Firefox/Safari 는 수동)
- 실기기 fps 벤치(`?bench=1`) 미구현 — F3 오버레이로 수동 측정
- 횃불류 광원 전파·물 흐름·서바이벌 요소 없음 (PLAN.md §7 백로그)
- 플레이 가능 범위 |x|,|z| ≤ 30,000 (float 정밀도)
