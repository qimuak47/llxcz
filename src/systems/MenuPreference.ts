/**
 * 主菜单套系。
 *
 * 2026-12-15：**旧版经典主菜单已删除**，只保留电影风一套（`MenuCinematic`）。
 * 原先这里还带一个「上次用的是不是经典」的 localStorage 偏好，玩家能从电影风
 * 右下角切回经典 —— 两套菜单各维护一份按钮 / 背景 / 动效，改动要写两遍，
 * 而经典那套已经没人用了。现在入口固定；`getPreferredMenuScene` 保留下来
 * 只是为了让「图鉴 / 结算 / 说明」这些返回点不必各自硬编码场景 key。
 */
import type Phaser from 'phaser';

export const CINEMATIC_MENU_SCENE = 'MenuCinematic';

export type MenuSceneKey = typeof CINEMATIC_MENU_SCENE;

/** 主菜单场景 key（唯一一套） */
export function getPreferredMenuScene(): MenuSceneKey {
  return CINEMATIC_MENU_SCENE;
}

/** 图鉴、结算等公共返回点统一走这里，避免各处硬编码场景 key。 */
export function returnToPreferredMenu(scene: Phaser.Scene): void {
  scene.scene.start(CINEMATIC_MENU_SCENE);
}