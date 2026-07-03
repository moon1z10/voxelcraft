#!/usr/bin/env bash
# 모듈 의존 규칙 (PLAN.md §2.2): voxel/worldgen/meshing/textures/persist 는 three·DOM 을 import 할 수 없다.
# worldgen 은 Math 초월함수 금지 (PLAN.md §2.7 — 크로스 엔진 결정성).
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0

if grep -rn "from 'three'" src/voxel src/worldgen src/meshing src/textures src/persist src/core 2>/dev/null; then
  echo "BOUNDARY VIOLATION: three import in pure layer"; fail=1
fi
if grep -rnE "\bdocument\.|\bwindow\.|HTMLElement" src/voxel src/worldgen src/meshing src/textures src/persist src/core 2>/dev/null | grep -v '^\s*//' ; then
  echo "BOUNDARY VIOLATION: DOM usage in pure layer"; fail=1
fi
if grep -rnE "Math\.(sin|cos|tan|pow|exp|log|log2|log10|atan|atan2|asin|acos|sinh|cosh|tanh|cbrt)\b" src/worldgen src/core 2>/dev/null; then
  echo "DETERMINISM VIOLATION: transcendental Math fn in worldgen/core"; fail=1
fi

if [ "$fail" -eq 0 ]; then echo "boundaries OK"; fi
exit $fail
