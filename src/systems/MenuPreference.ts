/**
 * 主菜单套系偏好。
 *
 * 与战斗存档分离：清空修行存档不会顺带重置界面选择；小游戏适配时也只替换这一处存储介质。
 */
import type Phaser from 'phaser';
import { getItem, setItem } from '../platform/miniTool';

export const CLASSIC_MENU_SCENE = 'Menu';
export const CINEMATIC_MENU_SCENE = 'MenuCinematic';

export type MenuSceneKey = typeof CLASSIC_MENU_SCENE | typeof CINEMATIC_MENU_SCENE;

/**
 * v2：默认改为电影式后**换 key**，让老存档里「上次用经典」的选择一并失效 ——
 * 否则改默配对所有老玩家都不生效，他们看到的仍是旧菜单。
 * 玩家在新版本里主动切回经典仍会持久化。
 */
const STORAGE_KEY = 'lao_lei_menu_scene_v2';

/**
 * 默认（没有存档偏好时）走电影式主菜单 —— v0.9.8 起它是主推样式。
 *
 * 只有玩家**主动**切回经典（`setPreferredMenuScene(CLASSIC_MENU_SCENE)`）才记成经典：
 * 判断的是「存的是不是经典」，而不是「存的是不是电影式」—— 后者会把
 * 旧版本留下的空 / 脏值继续当经典，等于这次改默配对老存档不生效。
 */
export function getPreferredMenuScene(): MenuSceneKey {
  try {
    return getItem(STORAGE_KEY) === CLASSIC_MENU_SCENE
      ? CLASSIC_MENU_SCENE
      : CINEMATIC_MENU_SCENE;
  } catch {
    return CINEMATIC_MENU_SCENE;
  }
}

export function setPreferredMenuScene(sceneKey: MenuSceneKey): void {
  try {
    setItem(STORAGE_KEY, sceneKey);
  } catch {
    // 隐私模式或存储不可用时，本次场景切换仍然有效，只是不持久化。
  }
}

/** 图鉴、结算等公共返回点统一走这里，避免硬编码把玩家送回另一套菜单。 */
export function returnToPreferredMenu(scene: Phaser.Scene): void {
  scene.scene.start(getPreferredMenuScene());
}
