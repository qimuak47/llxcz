/**
 * 真实施放升级的统一入口（批次 G）：复用唯一 `applyUpgrade` 改数值，
 * 随后对比升级前后 `PlayerStats` 检测法术进化 / 首次满层里程碑，
 * 通过 `game.events` 通知 UIScene 播放非阻塞天地异象并配专属上扬音效。
 *
 * 注意：`BuildPreview` 预览仍直接调用纯 `applyUpgrade`（只读克隆数值、不触发任何演出）。
 */

import type Phaser from 'phaser';
import { applyUpgrade, type PlayerStats, type Upgrade } from './UpgradeSystem';
import {
  snapshotSpellStacks, detectSpellMilestone, type SpellMilestoneKind,
} from './SpellMilestone';
import type { Element } from './ElementSystem';
import { playSpellMilestoneSound } from '../utils/SoundFx';

export interface SpellMilestoneEventPayload {
  element: Element;
  kind: SpellMilestoneKind;
  verdict: string;
  spellName: string;
}

export function applyUpgradeWithCelebration(scene: Phaser.Scene, stats: PlayerStats, upg: Upgrade): void {
  const spellId = upg.effect.unlockSpell?.id;
  if (!spellId) {
    applyUpgrade(stats, upg);
    return;
  }
  const before = snapshotSpellStacks(stats, spellId);
  applyUpgrade(stats, upg);
  const milestone = detectSpellMilestone(upg, before, stats);
  if (!milestone) return;

  playSpellMilestoneSound(milestone.kind === 'evolve');
  // 走 GameScene 场景事件总线（与 ui-update / boss-spawn 一致：UIScene 监听的是 GameScene.events，而非全局 game.events）
  scene.events.emit('spell-milestone', {
    element: milestone.spell.element,
    kind: milestone.kind,
    verdict: milestone.verdict,
    spellName: milestone.spell.name,
  } satisfies SpellMilestoneEventPayload);
}
