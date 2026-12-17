// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeCrystalDetail } from '../../shared/types';
import { DetailPanel } from './DetailPanel';
import type { GalaxyHomeInfo } from './DetailPanel';

const detail: NodeCrystalDetail = {
  nodeId: 'n1', name: '稜鏡', role: null, status: '休眠', canWake: false, projectNames: [], profile: null, stats: null, archives: [],
  relatedEntries: [], confirmedCaseCount: 0, specialty: '', workflow: '', review: '', notRejectedRate: null, consoleAppendixCount: 0,
};

describe('履歷欄「所在星系」與手動移動(使用者 2026-12-17)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onMoveHome = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('vault', {});
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    onMoveHome.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const show = (home: GalaxyHomeInfo) => act(() => root.render(<DetailPanel detail={detail} loading={false} error={false}
    onDismiss={() => {}} home={home} onMoveHome={onMoveHome} />));
  const section = () => host.querySelector<HTMLElement>('[data-galaxy-home]')!;

  it('目前所在專案和所在星系不同時,可以一鍵移過去', () => {
    show({ name: '主控台', manual: false, latest: { key: 'p_a', name: 'agent lobby' }, saving: false, failed: false });
    expect(section().dataset.galaxyHome).toBe('auto');
    expect(section().textContent).toContain('主控台(自動判定)');
    const move = host.querySelector<HTMLButtonElement>('[data-move-home="p_a"]')!;
    expect(move.textContent).toBe('移到目前所在專案:agent lobby');
    expect(host.querySelector('[data-move-home="auto"]')).toBeNull();
    act(() => move.click());
    expect(onMoveHome).toHaveBeenCalledWith('p_a');
  });

  it('手動指定後顯示「恢復自動判定」;已在目前專案時不顯示移動按鈕', () => {
    show({ name: 'agent lobby', manual: true, saving: false, failed: false });
    expect(section().textContent).toContain('agent lobby(手動指定)');
    expect(host.querySelectorAll('[data-move-home]')).toHaveLength(1);
    act(() => host.querySelector<HTMLButtonElement>('[data-move-home="auto"]')!.click());
    expect(onMoveHome).toHaveBeenCalledWith(null);
  });

  it('自動判定且已在目前專案:只顯示所在星系;寫入失敗時提示重試', () => {
    show({ name: 'agent lobby', manual: false, saving: false, failed: true });
    expect(host.querySelector('[data-move-home]')).toBeNull();
    expect(host.querySelector('[data-move-home-failed]')!.textContent).toContain('請重試');
  });
});
