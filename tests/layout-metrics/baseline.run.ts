/**
 * Prints the galaxy-overview layout baseline (docs/星圖排版量測.md). Read-only.
 *   npx vitest run --config tests/layout-metrics/vitest.config.mts
 * Real data defaults to the installed app's folders; override with LAYOUT_VAULT and LAYOUT_USERDATA, or skip it with
 * LAYOUT_REAL=0. LAYOUT_SEEDS (default 5) sets how many synthetic seeds are averaged.
 */
import { existsSync } from 'node:fs';
import { it } from 'vitest';
import { measureLayout } from './metrics';
import type { LayoutMetrics } from './metrics';
import { overviewInputs, syntheticMap, withArrangedPositions } from './overview';
import type { EnabledMap, SyntheticForm } from './overview';
import { realOverview, realPaths } from './real';

const columns: [string, (m: LayoutMetrics) => string][] = [
  ['群組', (m) => String(m.groups)],
  ['星橋', (m) => String(m.edges)],
  ['交叉', (m) => num(m.edgeCrossings)],
  ['穿過節點', (m) => num(m.edgeThroughNodes)],
  ['最近中心距', (m) => num(m.minCenterDistance)],
  ['最小間隙', (m) => num(m.minClearance)],
  ['重疊', (m) => num(m.overlaps)],
  ['方向偏移', (m) => num(m.directionBias, 2)],
  ['最大空角°', (m) => num(m.largestGapDeg) + ' / ' + num(m.idealGapDeg)],
  ['象限(右下/左下/左上/右上)', (m) => m.quadrants.map((value) => num(value)).join('/')],
  ['半徑離散', (m) => num(m.radialSpread, 2)],
  ['群集比', (m) => num(m.clusterRatio, 2)],
];

function num(value: number | null, digits = 0): string {
  if (value === null) return '—';
  return Number.isInteger(value) && digits === 0 ? String(value) : value.toFixed(digits === 0 ? 1 : digits);
}

function average(list: LayoutMetrics[]): LayoutMetrics {
  const mean = (pick: (m: LayoutMetrics) => number | null) => {
    const values = list.map(pick).filter((value): value is number => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  return {
    groups: list[0].groups, edges: Math.round(mean((m) => m.edges) ?? 0),
    edgeCrossings: mean((m) => m.edgeCrossings)!, edgeThroughNodes: mean((m) => m.edgeThroughNodes)!,
    minCenterDistance: mean((m) => m.minCenterDistance), minClearance: mean((m) => m.minClearance), overlaps: mean((m) => m.overlaps)!,
    directionBias: mean((m) => m.directionBias), largestGapDeg: mean((m) => m.largestGapDeg), idealGapDeg: mean((m) => m.idealGapDeg),
    quadrants: [0, 1, 2, 3].map((index) => mean((m) => m.quadrants[index])!) as LayoutMetrics['quadrants'],
    radialSpread: mean((m) => m.radialSpread), clusterRatio: mean((m) => m.clusterRatio),
  };
}

function rows(label: string, map: EnabledMap): string[] {
  const { straight, drawn } = overviewInputs(map);
  return [line(label + '(直線)', measureLayout(straight)), line(label + '(實際弧線)', measureLayout(drawn))];
}

function line(label: string, metrics: LayoutMetrics): string {
  return '| ' + label + ' | ' + columns.map(([, value]) => value(metrics)).join(' | ') + ' |';
}

it('星圖總覽排版基準', async () => {
  const header = ['| 情境 | ' + columns.map(([name]) => name).join(' | ') + ' |', '|' + ' --- |'.repeat(columns.length + 1)];
  const out = [...header];
  const seeds = Number(process.env.LAYOUT_SEEDS ?? 5);
  for (const count of [20, 40]) {
    for (const form of ['random', 'clustered'] as SyntheticForm[]) {
      const maps = Array.from({ length: seeds }, (_, index) => syntheticMap(count, form, index + 1));
      const label = '合成 ' + count + ' · ' + (form === 'random' ? '隨機' : '聚集(排版演算法)') + ' · ' + seeds + ' 組平均';
      const inputs = maps.map(overviewInputs);
      out.push(line(label + '(直線)', average(inputs.map((input) => measureLayout(input.straight)))));
      out.push(line(label + '(實際弧線)', average(inputs.map((input) => measureLayout(input.drawn)))));
    }
  }
  const paths = realPaths();
  if (process.env.LAYOUT_REAL !== '0' && existsSync(paths.vault)) {
    const real = await realOverview(paths.vault, paths.userData);
    if (real) {
      out.push(...rows('真實 · 目前位置', real.map));
      out.push(...rows('真實 · 整理一次', withArrangedPositions(real.map)));
      const retired = real.map.groups.filter((group) => group.retired).length;
      out.push('', '真實資料:群組 ' + real.map.groups.length + '(退役 ' + retired + ',不計入距離/角度/半徑;已存位置 ' + real.storedPositions +
        '、未存而臨時放置 ' + real.newPositions + ')、星橋 ' + real.map.bridges.length + '、中樞 ' + real.map.hub.length +
        '、外環節點 ' + real.map.outer.length + '。');
    } else out.push('', '真實資料:沒有專案表,總覽未啟用。');
  } else out.push('', '真實資料:略過(LAYOUT_REAL=0 或找不到記憶庫)。');
  console.log('\n' + out.join('\n'));
});
