/**
 * TreasureSpecials —— 法宝特效的实际落地（GameScene 拆分第 8 步）。
 *
 * 原先这段是 GameScene.runTreasureSpecial 里的一个 248 行 switch，八种特效各自
 * 直接摸场景的实体组、相机、补间与死亡回调。迁到这里后：
 *   · 特效「怎么打、打谁、按什么顺序」在本模块；
 *   · 受击反馈 / 死亡分派 / 掉落 / 天劫推进仍由 GameScene 提供，经 host 注入。
 * 与 ThunderMarkSystem / SpellEffectSystem 同一套口径。
 *
 * 调用方（GameScene.triggerTreasureSpecial）已在调用前把伤害来源标签设为 `treasure`，
 * 本模块不再重复设置，只在「绕过 takeDamage 的直伤」处按实际血量变化补记。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { Enemy } from '../entities/Enemy';
import { Disciple } from '../entities/Disciple';
import { Ancestor } from '../entities/Ancestor';
import { Envoy } from '../entities/Envoy';
import { GodHand } from '../entities/GodHand';
import { WoodDragon } from '../entities/WoodDragon';
import { Player } from '../entities/Player';
import { SpellProjectile } from '../entities/SpellProjectile';
import { CombatResolver, SpiritTarget } from './CombatResolver';
import { Element } from './ElementSystem';
import { Treasure, GREEN_TIME_FIXED_SPEED } from './TreasureSystem';
import { damageStats } from './DamageStats';
import { playTreasureFx } from '../entities/TreasureFX';
import { envoyTrace } from '../utils/envoyTrace';

/**
 * 灭世雷劫对首领 / 神使 / 神之手的最大生命百分比（三处统一，避免再次分叉）。
 * 0.2 → **0.12**（2026-11-21）：一发 20% 让「打 Boss」变成一个纯计时问题，
 * 玩家构筑的价值被这件法宝吞掉。12% 仍明显强于常规输出，但需要配合；
 * 0.12 → **0.18**（2026-12-25）：上调对首领及天劫强敌的斩杀压力。
 */
export const ARMAGEDDON_MAX_HP_RATIO = 0.18;
/**
 * 绿日光阴（天品法宝）的加速持续秒数。
 * 固定移速值本身在 `TreasureSystem.GREEN_TIME_FIXED_SPEED`（法宝数据所在处），
 * 这里不另存一份 —— 否则主线与竞技场会各改各的。
 */
export const GREEN_TIME_BUFF_SECONDS = 3;

export interface TreasureSpecialsHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  cameras: Phaser.Cameras.Scene2D.CameraManager;
  combat: CombatResolver;
  readonly enemies: Phaser.GameObjects.Group;
  readonly disciples: Phaser.GameObjects.Group;
  readonly ancestors: Phaser.GameObjects.Group;
  readonly envoys: Phaser.GameObjects.Group;
  readonly spells: Phaser.GameObjects.Group;
  getPlayer(): Player;
  getStats(): { damage: number; maxHp: number };
  getGodHand(): GodHand | null;
  getWoodDragons(): WoodDragon[];
  drawLightningArc(
    x1: number, y1: number, x2: number, y2: number,
    color: number, alpha: number, duration: number,
  ): void;
  onEnemyHit(e: unknown, color?: number, mul?: number, element?: Element): void;
  onEnemyDeath(e: Enemy): void;
  onEnvoyDeath(): void;
  onGodHandDeath(): void;
  dispatchDeath(e: unknown): void;
  showHealFloat(x: number, y: number, amount: number, big?: boolean): void;
  playHealBurst(x: number, y: number): void;
}

export class TreasureSpecials {
  constructor(private readonly h: TreasureSpecialsHost) {}

  /** 法宝特效的实际落地；调用方已把来源标签设为 `treasure`。 */
  run(t: Treasure, x: number, y: number): void {
    const h = this.h;
    switch (t.effect.special) {
      case 'kill_minions': {
        // 斩妖符：秒杀600范围内小怪
        const range = t.effect.specialValue ?? 600;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 CombatResolver.snapshotOf 注释）
        for (const e of h.combat.snapshotOf(h.enemies.getChildren() as Enemy[])) {
          // 类型兜底：列表万一被外部改写混进非妖兽（神使等），这里绝不当小怪秒
          if (!(e instanceof Enemy)) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range && e.kind !== 'boss') {
            // 秒杀没有数值伤害：按**剩余血量**折算成法宝输出（口径 5）。
            // 必须在置 isDead 之前取 —— 之后实体可能被 destroy，hp 不再可信。
            damageStats.recordDealt(e.hp, e.damageTargetClass, 'treasure', t.id, t.name);
            e.isDead = true;
            h.onEnemyDeath(e);
          }
        }
        playTreasureFx(h.scene, 'slay', x, y, range);
        break;
      }
      case 'thunder_tribulation': {
        // 召雷符：秒杀700范围内小怪+对弟子老祖造成40%最大生命伤害，蓝色闪电特效
        const range = t.effect.specialValue ?? 700;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 CombatResolver.snapshotOf 注释）
        for (const e of h.combat.snapshotOf(h.enemies.getChildren() as Enemy[])) {
          // 类型兜底：列表万一被外部改写混进非妖兽（神使等），这里绝不当小怪秒
          if (!(e instanceof Enemy)) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range && e.kind !== 'boss') {
            // 蓝色闪电特效
            h.drawLightningArc(x, y - 200, e.x, e.y, COLORS.INFO, 0.9, 200);
            // 秒杀按剩余血量折算（口径 5），取值必须在 isDead / destroy 之前
            damageStats.recordDealt(e.hp, e.damageTargetClass, 'treasure', t.id, t.name);
            e.isDead = true;
            h.onEnemyDeath(e);
          }
        }
        // 对弟子老祖造成40%最大生命伤害
        // 有意不含神使：按最大生命百分比的伤害不打天劫 BOSS（2026-11-27 核查确认）
        const elites = [
          ...h.disciples.getChildren() as Disciple[],
          ...h.ancestors.getChildren() as Ancestor[],
        ];
        for (const e of elites) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            h.drawLightningArc(x, y - 200, e.x, e.y, COLORS.INFO, 0.9, 200);
            // 40% 最大生命是描述里写死的，穿透末法魔化（否则末法时代只剩 2%）
            const dead = e.takeDamage(e.maxHp * 0.4, false, true);
            h.onEnemyHit(e, COLORS.INFO);
            if (dead) h.dispatchDeath(e);
          }
        }
        playTreasureFx(h.scene, 'thunder', x, y, range);
        h.cameras.main.shake(200, 0.01);
        break;
      }      case 'armageddon': {
        // 灭世雷劫：范围+50%（1500→2250），秒杀小怪+对弟子老祖80%最大生命伤害+对游龙80%最大生命伤害
        const range = (t.effect.specialValue ?? 1500) * 1.5;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 CombatResolver.snapshotOf 注释）
        for (const e of h.combat.snapshotOf(h.enemies.getChildren() as Enemy[])) {
          // 类型兜底：列表万一被外部改写混进非妖兽（神使等），这里绝不当小怪秒
          if (!(e instanceof Enemy)) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d >= range) continue;
          h.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
          if (e.kind === 'boss') {
            // 描述里的「对BOSS造成18%HP伤害」此前根本没实现 —— BOSS 一个字都不掉
            const dead = e.takeDamage(e.maxHp * ARMAGEDDON_MAX_HP_RATIO, false, true);
            h.onEnemyHit(e, COLORS.DANGER);
            if (dead) h.onEnemyDeath(e);
            continue;
          }
          // 秒杀按剩余血量折算（口径 5）
          damageStats.recordDealt(e.hp, e.damageTargetClass, 'treasure', t.id, t.name);
          e.isDead = true;
          h.onEnemyDeath(e);
        }
        // 有意不含神使：按最大生命百分比的伤害不打天劫 BOSS（2026-11-27 核查确认）
        const elites = [
          ...h.disciples.getChildren() as Disciple[],
          ...h.ancestors.getChildren() as Ancestor[],
        ];
        for (const e of elites) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            h.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
            // 80% 最大生命同上：穿透末法魔化，否则观感等于没伤害
            const dead = e.takeDamage(e.maxHp * 0.8, false, true);
            h.onEnemyHit(e, COLORS.DANGER);
            if (dead) h.dispatchDeath(e);
          }
        }
        // 对木行游龙造成80%最大生命伤害
        const dragons = h.getWoodDragons();
        if (dragons.length > 0) {
          for (const d of dragons) {
            const dd = Phaser.Math.Distance.Between(x, y, d.x, d.y);
            if (dd < range) {
              h.drawLightningArc(x, y - 300, d.x, d.y, COLORS.DANGER, 1, 250);
              d.takeDamage(d.maxHp * 0.8, 'none');
            }
          }
        }
        // 对神使造成18%最大生命伤害（绕过末法魔化减伤）
        for (const e of h.envoys.getChildren() as Envoy[]) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            h.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
            // 直接扣血，绕过减伤
            const hpBefore = e.hp;
            e.hp -= e.maxHp * ARMAGEDDON_MAX_HP_RATIO;
            (e as any).hitFlash = 0.08;
            if (e.hp <= 0) {
              e.hp = 0;
              // 直伤不经 takeDamage：按实际血量变化折算（口径 5）。
              // 紧随其后的 enterSharedFate() 只接管死亡流程，不会放大这一段。
              damageStats.recordDealt(hpBefore, e.damageTargetClass, 'treasure', t.id, t.name);
              // 最终战的神使即使被绕过减伤的直伤打空，也只转入同生共死
              if (!e.enterSharedFate()) { e.isDead = true; h.onEnvoyDeath(); }
            } else {
              damageStats.recordDealt(hpBefore - e.hp, e.damageTargetClass, 'treasure', t.id, t.name);
            }
          }
        }
        // 对神之手造成18%最大生命伤害（绕过不屈和末法魔化减伤）
        const gh = h.getGodHand();
        if (gh && !gh.isDead) {
          const d = Phaser.Math.Distance.Between(x, y, gh.x, gh.y);
          if (d < range) {
            h.drawLightningArc(x, y - 300, gh.x, gh.y, COLORS.DANGER, 1, 250);
            // 直接扣血，绕过不屈限制
            const hpBefore = gh.hp;
            gh.hp -= gh.maxHp * ARMAGEDDON_MAX_HP_RATIO;
            (gh as any).hitFlash = 0.08;
            if (gh.hp <= 0) gh.hp = 0;
            // 同神使：直伤按实际血量变化折算（口径 5）
            damageStats.recordDealt(hpBefore - gh.hp, gh.damageTargetClass, 'treasure', t.id, t.name);
            // 诊断：这条直伤绕过 takeDamage，不补一行日志的话神之手的血条会出现「凭空少一截」
            envoyTrace('godhand-direct', {
              src: `treasure:${t.id}`, net: Math.round(hpBefore - gh.hp),
              hpBefore: Math.round(hpBefore), hpAfter: Math.round(gh.hp),
            });
            if (gh.hp <= 0) { gh.isDead = true; h.onGodHandDeath(); }
          }
        }
        // 只保留震屏效果，去掉火焰爆炸
        h.cameras.main.shake(300, 0.015);
        break;
      }      case 'freeze_area': {
        const range = 1000;  // 停云风波锁范围1000
        const all = h.combat.collectTargets();
        for (const e of all) {
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) e.applySlow(0.01, 3);
        }
        // 神之手不在 collectTargets 里，得单独补一次：它会把移动夹到 0.5，
        // 但会记下 rootedTimer —— 于是「定身寒针追伤」在锁住的这 3 秒里对它生效。
        const ghFreeze = h.getGodHand();
        if (ghFreeze && !ghFreeze.isDead) {
          const gd = Phaser.Math.Distance.Between(x, y, ghFreeze.x, ghFreeze.y);
          if (gd < range) ghFreeze.applySlow(0.01, 3);
        }
        playTreasureFx(h.scene, 'freeze', x, y, range);
        break;
      }
      case 'heal_burst': {
        const player = h.getPlayer();
        player.heal(h.getStats().maxHp * 0.3);
        playTreasureFx(h.scene, 'heal', x, y, 160);
        break;
      }
      case 'lightning_storm': {
        const range = 300;
        const all = h.combat.collectTargets();
        for (const e of h.combat.snapshotOf(all)) {
          if (!e.active) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            const dead = e.takeDamage(h.getStats().damage * 3);
            h.onEnemyHit(e, COLORS.LIGHTNING);
            if (dead) h.dispatchDeath(e);
          }
        }
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const tx = x + Math.cos(a) * range;
          const ty = y + Math.sin(a) * range;
          h.drawLightningArc(x, y, tx, ty, COLORS.LIGHTNING, 0.8, 300);
        }
        h.cameras.main.shake(200, 0.01);
        break;
      }
      case 'sword_circle': {
        // 万剑游匣：对全屏敌人（含神使/游龙/神之手）发射彩色飞剑。
        // v1.2.42：伤害系数 = 玩家等级 / 2（跟等级成长，不再使用固定 specialValue）。
        const level = Math.max(1, h.getPlayer().level);
        const dmgMul = level / 2;
        const dmg = h.getStats().damage * dmgMul;
        const colors = [COLORS.DANGER, COLORS.LIGHTNING, COLORS.GREEN, COLORS.INFO, COLORS.MAGNETIC_GLOW, 0xff80ab, COLORS.PLAYER, COLORS.TEXT_GOLD];
        const allTargets = h.combat.collectTargets();
        const gh = h.getGodHand();
        if (gh) allTargets.push(gh as any);
        allTargets.push(...h.getWoodDragons() as any[]);
        // 按距离排序，最多发射20把飞剑（防止性能问题）
        const sorted = allTargets
          .filter(t => t.active && !(t as any).isDead)
          .map(t => ({ t, d: Phaser.Math.Distance.Between(x, y, t.x, t.y) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 100);
        for (const { t: target } of sorted) {
          const angle = Phaser.Math.Angle.Between(x, y, target.x, target.y);
          const speed = 500;
          const proj = new SpellProjectile(h.scene, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'metal', 0, 0);
          (proj as any).swordColor = colors[Math.floor(Math.random() * colors.length)];
          // 飞剑要飞若干帧才命中，那时早已离开 triggerTreasureSpecial 的调用栈 ——
          // 来源随弹体携带，否则这 50 倍伤害会被误记成五行法术。
          proj.sourceTag = 'treasure';
          proj.sourceKey = t.id;
          proj.sourceLabel = t.name;
          h.spells.add(proj);
        }
        break;
      }
      case 'stun_all': {
        // 绿日光阴：每6秒眩晕3000范围内所有敌人2秒（神之手除外）
        // + 恢复「100 + 5% 生命上限」+ 3 秒固定移速（值见 GREEN_TIME_FIXED_SPEED）
        const range = 3000;
        const stunDuration = t.effect.specialValue ?? 2;
        playTreasureFx(h.scene, 'chrono', x, y, range);
        // 恢复量随生命上限成长：固定值在后期会变得可有可无，5% 才能跟上血量曲线
        // 先记血量再结算，飘字只报**实际**回复量（满血 / 禁疗时不会虚报）
        const player = h.getPlayer();
        const hpBefore = player.hp;
        player.heal(100 + h.getStats().maxHp * 0.05);
        h.showHealFloat(player.x, player.y, player.hp - hpBefore, true);
        h.playHealBurst(player.x, player.y);
        // 3 秒固定移速：覆盖减速/加速（旧版是 ×1.9 倍率，被减速乘掉就没了）
        player.applyFixedSpeed(GREEN_TIME_FIXED_SPEED, GREEN_TIME_BUFF_SECONDS);
        const allTargets = h.combat.collectTargets();
        allTargets.push(...h.getWoodDragons() as any[]);
        // 神之手也吃这一手「眩晕」（它本来就能被强控减速，只是移动被夹到 0.5）：
        // 走 applySlow 而不是直接写 slowMul，一是让 Boss 也能记下 rootedTimer
        // （定身寒针追伤在眩晕窗口内对它生效），二是 applySlow 只取更强，
        // 不会把已经定身 0 的目标反向削成 0.01。
        const gh2 = h.getGodHand();
        if (gh2 && !gh2.isDead) allTargets.push(gh2 as any);
        for (const e of allTargets) {
          if ((e as any).active === false || (e as any).isDead) continue;
          if (typeof (e as any).applySlow !== 'function') continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) (e as any).applySlow(0.01, stunDuration);  // 眩晕=极慢
        }
        h.cameras.main.shake(200, 0.01);
        break;
      }
    }
  }
}
