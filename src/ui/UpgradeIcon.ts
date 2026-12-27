/**
 * 升级 / 商品图标入口（兼容旧签名）
 *
 * v1.2.56 起内部统一走 `ArtifactIcons` 墨金法器图标库：
 * - 法术按 `unlockSpell.id` 出专属法器，通用强化按升级 id 出法器；
 * - 纹理本身已带墨线与配色，调用方不应再 `setTint`（本接口不再返回 `tint`）。
 */
import Phaser from 'phaser';
import { Element } from '../systems/ElementSystem';
import { artifactTexture, kindForUpgrade } from './ArtifactIcons';

export interface UpgradeIconRef {
  tex: string;
  /** 墨金图标自带配色，恒为 undefined（保留字段兼容旧类型） */
  tint?: number;
}

export function upgradeIcon(
  scene: Phaser.Scene,
  upg: { id: string; effect?: { unlockSpell?: { element: Element; id?: string } } },
): UpgradeIconRef {
  const ref = kindForUpgrade({
    id: upg.id,
    effect: upg.effect?.unlockSpell
      ? { unlockSpell: { id: upg.effect.unlockSpell.id ?? '' } }
      : undefined,
  });
  return { tex: artifactTexture(scene, ref) };
}
