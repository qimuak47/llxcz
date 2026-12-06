/**
 * 版本号单一来源。
 *
 * 主菜单展示与「打包单文件」的产物命名都读这里，避免两处各写一份版本号而不同步。
 * 打包脚本 scripts/pack-single-file.mjs 会按行首的 `export const GAME_VERSION`
 * 声明解析版本号，因此请保持该声明独立成行、值写在单引号内。
 */

/** 版本号（打包产物命名使用，纯版本号不加后缀） */
export const GAME_VERSION = 'v1.1.12';

/** 主菜单展示用的版本标签 */
export const GAME_VERSION_LABEL = `${GAME_VERSION}测试版`;
