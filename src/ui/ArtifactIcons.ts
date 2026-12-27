/**
 * 墨金法器图标 · Phaser 烘焙与查询层
 *
 * 与旧 `UpgradeIcon` 的区别：
 *   - 22 个法术各自有法器剪影（剑气 / 灵葫 / 冰晶 / 火珠 / 雷令 / 荆环……），
 *     不再「同五行共用一片叶子 / 一滴水再整图 tint」；
 *   - 整图自带墨线 + 鎏金 + 局部元素色，**返回不带 tint**，避免多色细节被单色染平；
 *   - 纯绘制在 `ArtifactIconArt.ts`（Canvas2D），本文件只做 key 映射与 `bakeCanvasTexture`。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { ArtifactKind, drawArtifactIcon } from './ArtifactIconArt';

const TEX_VERSION = 'v1';
const BAKE_SIZE = 128;
const LOGICAL = 64;

const SPELL_KINDS = new Set<string>([
  'metal', 'wood', 'water', 'fire', 'thunder', 'vine', 'earth',
  'shop_metal', 'shop_wood', 'shop_water', 'shop_fire', 'shop_metal2',
  'shop_earth', 'shop_earth2', 'shop_metal3', 'shop_earth3', 'shop_fire3',
  'shop_metal4', 'shop_water3', 'shop_metal5', 'shop_metal6', 'shop_water4',
]);

/** 取某法术 id 对应的图标纹理（不带 tint，直接 `add.image` 显示） */
export function spellIconTexture(scene: Phaser.Scene, spellId: string): string {
  if (SPELL_KINDS.has(spellId)) return artifactTexture(scene, spellId as ArtifactKind);
  return artifactTexture(scene, 'u_elem');
}

/** 按升级项 id 解析法器图标 kind（供升级卡 / 坊市货牌 / 图鉴共用） */
export function kindForUpgrade(upg: { id: string; effect?: { unlockSpell?: { id: string } } }): ArtifactKind {
  const sid = upg.effect?.unlockSpell?.id;
  if (sid && SPELL_KINDS.has(sid)) return sid as ArtifactKind;
  if (SPELL_KINDS.has(upg.id)) return upg.id as ArtifactKind;

  switch (upg.id) {
    case 'elem_reduction': return 'u_elem';
    case 'unlock_chain': return 'u_chain';
    case 'unlock_shield': return 'u_shield';
    case 'unlock_storm': return 'u_aura';
    default: break;
  }
  const prefixes: [string, ArtifactKind][] = [
    ['dmg', 'u_dmg'], ['spd', 'u_spd'], ['proj', 'u_proj'], ['pierce', 'u_proj'],
    ['aura', 'u_aura'], ['hp', 'u_hp'], ['regen', 'u_regen'], ['move', 'u_move'],
    ['pickup', 'u_pickup'], ['xp', 'u_xp'], ['def', 'u_def'], ['resist', 'u_resist'],
    ['fist', 'u_fist'], ['last', 'u_last'],
  ];
  for (const [p, k] of prefixes) {
    if (upg.id.startsWith(p)) return k;
  }
  return 'u_elem';
}

export function artifactTexture(scene: Phaser.Scene, kind: ArtifactKind): string {
  return bakeCanvasTexture(scene, `artifact-icons/${TEX_VERSION}/${kind}`, BAKE_SIZE, BAKE_SIZE, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.scale(w / LOGICAL, h / LOGICAL);
    drawArtifactIcon(ctx, kind, LOGICAL, LOGICAL);
  });
}
