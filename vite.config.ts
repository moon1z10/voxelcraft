import { defineConfig } from 'vite'

export default defineConfig({
  // 상대 경로 base — 어떤 정적 서버 하위 경로에서도 동작 (GH Pages 포함)
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  worker: {
    format: 'es',
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
} as never)
