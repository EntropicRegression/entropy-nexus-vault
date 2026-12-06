/**
 * The user's real galaxy overview, rebuilt read-only the way ipc-handlers.ts galaxyMap() does: VaultReader →
 * galaxyInput(promoted, retired) → assignGalaxies → stored positions (galaxy-layout.json) with placeGalaxies for groups
 * not placed yet. Unlike the app, nothing is written back (no GalaxyLayoutStore). See docs/星圖排版量測.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VaultReader } from '../../src/main/vault/index';
import { opaqueKey } from '../../src/main/vault/privacy';
import { assignGalaxies } from '../../src/shared/galaxies';
import { placeGalaxies } from '../../src/shared/galaxy-layout';
import type { Point2 } from '../../src/shared/galaxy-layout';
import type { EnabledMap } from './overview';

/** Defaults on this machine: the installed app's vault and userData folders (override with LAYOUT_VAULT / LAYOUT_USERDATA). */
export function realPaths(env: NodeJS.ProcessEnv = process.env) {
  const appData = env.APPDATA ?? '';
  return {
    vault: env.LAYOUT_VAULT ?? join(appData, 'entropy-nexus', 'memory-vault'),
    userData: env.LAYOUT_USERDATA ?? join(appData, 'entropy-nexus-vault'),
  };
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function perVault(file: string, key: string): Record<string, unknown> {
  const vaults = readJson(file)?.記憶庫;
  const entry = vaults && typeof vaults === 'object' ? (vaults as Record<string, unknown>)[key] : undefined;
  return entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
}

const keyList = (value: unknown) => new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

export interface RealOverview { map: EnabledMap; storedPositions: number; newPositions: number }

/** null when the vault has no 專案表 (the flat star map is shown instead). */
export async function realOverview(vault: string, userData: string): Promise<RealOverview | null> {
  const snapshot = await new VaultReader(vault).read();
  const key = opaqueKey('v', vault);
  const promoted = keyList(perVault(join(userData, 'galaxy-settings.json'), key).升格);
  const retired = keyList(perVault(join(userData, 'galaxy-retired.json'), key).退役);
  const input = snapshot.galaxyInput(promoted, retired);
  if (!input) return null;
  const { groups, hub, outer, membership, bridges } = assignGalaxies(input);
  const stored = perVault(join(userData, 'galaxy-layout.json'), key);
  const existing = new Map<string, Point2>();
  for (const [group, entry] of Object.entries(stored)) {
    const point = entry && typeof entry === 'object' ? (entry as { 座標?: unknown }).座標 : undefined;
    if (Array.isArray(point) && point.length === 2 && point.every((value) => typeof value === 'number')) existing.set(group, [point[0], point[1]]);
  }
  // As ipc-handlers.ts: the chief's project is pinned at the origin and never placed or stored.
  const center = groups.find((group) => group.chiefs?.length)?.key;
  const keys = groups.map((group) => group.key).filter((group) => group !== center);
  const positions = placeGalaxies(existing, keys, bridges);
  if (center) positions.set(center, [0, 0]);
  return {
    map: { enabled: true, groups: groups.map((group) => ({ ...group, position: positions.get(group.key)! })), hub, outer,
      membership: Object.fromEntries(membership), bridges },
    storedPositions: keys.filter((group) => existing.has(group)).length,
    newPositions: keys.filter((group) => !existing.has(group)).length,
  };
}
