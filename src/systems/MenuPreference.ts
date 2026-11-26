/**
 * 主菜单套系偏好。
 *
 * 与战斗存档分离：清空修行存档不会顺带重置界面选择；小游戏适配时也只替换这一处存储介质。
 */
import type Phaser from 'phaser';

export const CLASSIC_MENU_SCENE = 'Menu';
export const CINEMATIC_MENU_SCENE = 'MenuCinematic';

export type MenuSceneKey = typeof CLASSIC_MENU_SCENE | typeof CINEMATIC_MENU_SCENE;

const STORAGE_KEY = 'lao_lei_menu_scene_v1';

export function getPreferredMenuScene(): MenuSceneKey {
  try {
    return localStorage.getItem(STORAGE_KEY) === CINEMATIC_MENU_SCENE
      ? CINEMATIC_MENU_SCENE
      : CLASSIC_MENU_SCENE;
  } catch {
    return CLASSIC_MENU_SCENE;
  }
}

export function setPreferredMenuScene(sceneKey: MenuSceneKey): void {
  try {
    localStorage.setItem(STORAGE_KEY, sceneKey);
  } catch {
    // 隐私模式或存储不可用时，本次场景切换仍然有效，只是不持久化。
  }
}

/** 图鉴、结算等公共返回点统一走这里，避免硬编码把玩家送回另一套菜单。 */
export function returnToPreferredMenu(scene: Phaser.Scene): void {
  scene.scene.start(getPreferredMenuScene());
}
