/**
 * 存档系统 - 基于 localStorage
 * 肉鸽元进度：累计击杀、最高等级、解锁内容、最佳存活时间
 * 单次 run 数据不持久化（死亡即清空，符合肉鸽特性）
 */

import { DEATH_LOG_LIMIT, DeathRecord, sanitizeDeathLog } from './DeathRecord';
import { VICTORY_LOG_LIMIT, VictoryRecord, sanitizeVictoryLog } from './VictoryRecord';
import { diagnostics } from './Diagnostics';

const SAVE_KEY = 'lao_lei_save_v1';

export interface SaveData {
  /** 累计击杀妖兽数 */
  totalKills: number;
  /** 累计游玩次数 */
  totalRuns: number;
  /** 历史最高等级 */
  bestLevel: number;
  /** 历史最长存活时间（秒） */
  bestTime: number;
  /** 累计获得灵石 */
  totalGems: number;
  /** 论星武会：最远通过的波次（0 表示未参与） */
  arenaBestWave: number;
  /** 论星武会：累计参赛次数 */
  arenaRuns: number;
  /** 论星武会：通关次数 */
  arenaWins: number;
  /** 论星武会：累计击杀 */
  arenaKills: number;
  /** 最近被击杀记录（最新在前，上限 DEATH_LOG_LIMIT 条） */
  deathLog: DeathRecord[];
  /** 通关记录（击败最终决战神之手；最新在前，上限 VICTORY_LOG_LIMIT 条） */
  victoryLog: VictoryRecord[];
  /** 法宝自动合成开关（默认开启；关闭后需在法宝栏手动合成） */
  autoSynthesis: boolean;
  /** 上次存档时间戳 */
  lastSaved: number;
}

const DEFAULT_SAVE: SaveData = {
  totalKills: 0,
  totalRuns: 0,
  bestLevel: 0,
  bestTime: 0,
  totalGems: 0,
  arenaBestWave: 0,
  arenaRuns: 0,
  arenaWins: 0,
  arenaKills: 0,
  deathLog: [],
  victoryLog: [],
  autoSynthesis: true,
  lastSaved: 0,
};

export class SaveSystem {
  private static cache: SaveData | null = null;

  /** 读取存档（带缓存） */
  static load(): SaveData {
    if (this.cache) return this.cache;
    let data: SaveData = { ...DEFAULT_SAVE };
    const t0 = diagnostics.now();
    let bytes = 0;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        bytes = raw.length;
        const parsed = JSON.parse(raw);
        // 合并默认值，防止旧存档字段缺失
        data = { ...DEFAULT_SAVE, ...parsed };
      }
      diagnostics.recordStorage('load', bytes, diagnostics.now() - t0, true);
    } catch (e) {
      diagnostics.recordStorage('load', bytes, diagnostics.now() - t0, false, String(e));
      console.warn('[SaveSystem] 读取存档失败，使用默认值', e);
    }
    this.cache = data;
    return this.cache;
  }

  /** 法宝自动合成开关（默认开） */
  static getAutoSynthesis(): boolean {
    return this.load().autoSynthesis !== false;
  }

  /** 设置法宝自动合成开关 */
  static setAutoSynthesis(on: boolean): void {
    this.save({ autoSynthesis: on });
  }

  /** 写入存档 */
  static save(data: Partial<SaveData>): void {
    const current = this.load();
    this.cache = { ...current, ...data, lastSaved: Date.now() };
    const t0 = diagnostics.now();
    let json = '';
    try {
      json = JSON.stringify(this.cache);
      localStorage.setItem(SAVE_KEY, json);
      diagnostics.recordStorage('save', json.length, diagnostics.now() - t0, true);
    } catch (e) {
      diagnostics.recordStorage('save', json.length, diagnostics.now() - t0, false, String(e));
      console.warn('[SaveSystem] 写入存档失败', e);
    }
  }

  /** 累加统计字段 */
  static addStats(stats: Partial<Pick<SaveData, 'totalKills' | 'totalRuns' | 'totalGems'>>): void {
    const cur = this.load();
    this.save({
      totalKills: cur.totalKills + (stats.totalKills ?? 0),
      totalRuns: cur.totalRuns + (stats.totalRuns ?? 0),
      totalGems: cur.totalGems + (stats.totalGems ?? 0),
    });
  }

  /** 更新最佳记录（取较大值） */
  static updateBest(level: number, time: number): void {
    const cur = this.load();
    this.save({
      bestLevel: Math.max(cur.bestLevel, level),
      bestTime: Math.max(cur.bestTime, time),
    });
  }

  /**
   * 记录一局论星武会的战绩。
   * @param waveCleared 已通过的波次数
   * @param kills 本局击杀数
   * @param won 是否通关（通过全部波次）
   */
  static recordArenaRun(waveCleared: number, kills: number, won: boolean): void {
    const cur = this.load();
    this.save({
      arenaBestWave: Math.max(cur.arenaBestWave, waveCleared),
      arenaRuns: cur.arenaRuns + 1,
      arenaWins: cur.arenaWins + (won ? 1 : 0),
      arenaKills: cur.arenaKills + kills,
    });
  }

  /** 读取论星武会战绩（供选角页展示） */
  static getArenaRecord(): Pick<SaveData, 'arenaBestWave' | 'arenaRuns' | 'arenaWins' | 'arenaKills'> {
    const cur = this.load();
    return {
      arenaBestWave: cur.arenaBestWave,
      arenaRuns: cur.arenaRuns,
      arenaWins: cur.arenaWins,
      arenaKills: cur.arenaKills,
    };
  }

  /**
   * 记录一次被击杀（最新在前，超出上限丢最旧的）。
   *
   * 旧存档没有 `deathLog` 字段或内容被改坏时走 `sanitizeDeathLog` 清洗，
   * 一条非法记录不会让整个列表读不出来。
   */
  static recordDeath(record: DeathRecord): void {
    const cur = this.load();
    const log = [record, ...sanitizeDeathLog(cur.deathLog)].slice(0, DEATH_LOG_LIMIT);
    this.save({ deathLog: log });
  }

  /** 读取被击杀记录（最新在前；存档损坏时返回空数组） */
  static getDeathLog(): DeathRecord[] {
    return sanitizeDeathLog(this.load().deathLog);
  }

  /** 记录一次通关（击败最终决战的神之手）：完整构建 + 伤害统计，最新在前 */
  static recordVictory(record: VictoryRecord): void {
    const cur = this.load();
    const log = [record, ...sanitizeVictoryLog(cur.victoryLog)].slice(0, VICTORY_LOG_LIMIT);
    this.save({ victoryLog: log });
  }

  /** 读取通关记录（最新在前；存档损坏时返回空数组） */
  static getVictoryLog(): VictoryRecord[] {
    return sanitizeVictoryLog(this.load().victoryLog);
  }

  /** 清空存档（调试用） */
  static reset(): void {
    this.cache = { ...DEFAULT_SAVE };
    const t0 = diagnostics.now();
    try {
      localStorage.removeItem(SAVE_KEY);
      diagnostics.recordStorage('remove', 0, diagnostics.now() - t0, true);
    } catch (e) {
      diagnostics.recordStorage('remove', 0, diagnostics.now() - t0, false, String(e));
    }
  }
}
