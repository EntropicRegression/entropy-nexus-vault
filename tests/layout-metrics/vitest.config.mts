import { defineConfig } from 'vitest/config';

/** Layout baseline (docs/星圖排版量測.md): npx vitest run --config tests/layout-metrics/vitest.config.mts */
export default defineConfig({
  test: { include: ['tests/layout-metrics/baseline.run.ts'], silent: false, environment: 'node', testTimeout: 120_000 },
});
