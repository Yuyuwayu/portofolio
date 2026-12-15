import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import type { Container, Particle } from '@tsparticles/engine';
import type { CreatureKind } from '../data/themes';
import { DragonParticleInteraction, type DragonInteractionFrame } from './useDragonParticleInteraction';
import { DragonProceduralRenderer } from './dragonProceduralRenderer';
import { BehemothProceduralRenderer, type BehemothLegPose } from './behemothProceduralRenderer';
import { ShenlongProceduralRenderer } from './shenlongProceduralRenderer';
import { FenghuangProceduralRenderer } from './fenghuangProceduralRenderer';
import { KyuubiProceduralRenderer } from './kyuubiProceduralRenderer';
import {
  SpecialEffectsManager,
  getActorFxColors,
  type SpecialActor,
  type SpecialState,
} from './creatureSpecialEffects';

type Rect = { left: number; top: number; right: number; bottom: number };

type QueryContainer = Container & {
  particles: Container['particles'] & {
    quadTree?: {
      queryRectangle(position: { x: number; y: number }, size: { width: number; height: number }): Particle[];
    };
  };
};

interface LegState {
  footX: number;
  footY: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  lift: number;
}

interface WeaponNode {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  power: number;
  color: string;
  isHead: boolean;
}

interface ClashBurst {
  x: number;
  y: number;
  angle: number;
  age: number;
  duration: number;
  tier: 'clash' | 'strike' | 'scrape';
  primaryColor: string;
  secondaryColor?: string;
}

interface LureRipple {
  x: number;
  y: number;
  age: number;
  duration: number;
  color: string;
}

type BrainState =
  | 'roam'
  | 'lure'
  | 'stalk'
  | 'recover'
  | 'retreating'
  | 'retreat_tired'
  | SpecialState;

interface CreatureBrain {
  state: BrainState;
  stateTimer: number;
  stateDuration: number;
  chargeCooldown: number;
  orbitDir: 1 | -1;
  clock: number;
  lureX: number;
  lureY: number;
  echoTimer: number;
  quakeDetonated: boolean;
  spinDir: 1 | -1;
  dashTargetX: number;
  dashTargetY: number;
  stamina: number;
  rage: number;
  enraged: boolean;
  enrageTimer: number;
  tauntCooldown: number;
  roarWaveTimer: number;
  pendingEntryTaunt: boolean;
  sanctuaryX: number;
  sanctuaryY: number;
}

const isShenlongKind = (kind: CreatureKind) => kind === 'shenlong_yang' || kind === 'shenlong_yin';
const usesSteppingLegs = (kind: CreatureKind) => kind === 'behemoth' || kind === 'kyuubi';

const MAX_BODY_POINTS = 64;
const MAX_WEAPON_NODES = 7;
const SPARK_DIRECTIONS = [-2.4, -1.7, -1.1, -0.5, 0.2, 0.7, 1.3, 1.9, 2.6, 3.0];

const isSpecialOverlayState = (state: BrainState): state is SpecialState =>
  state === 'beam_windup'
  || state === 'beam_fire'
  || state === 'lunge_windup'
  || state === 'lunge_dash'
  || state === 'ram_windup'
  || state === 'ram_dash'
  || state === 'quake_windup'
  || state === 'quake_slam'
  || state === 'enrage_roar'
  || state === 'taunt';

const isAttackOrMotionLocked = (state: BrainState) =>
  isSpecialOverlayState(state)
  || state === 'knockback_stun'
  || state === 'retreat_tired'
  || state === 'resting';

const createBrain = (orbitDir: 1 | -1 = 1): CreatureBrain => ({
  state: 'roam',
  stateTimer: 0.15,
  stateDuration: 0.15,
  chargeCooldown: 2.0,
  orbitDir,
  clock: Math.random() * 6.28,
  lureX: 0,
  lureY: 0,
  echoTimer: 0,
  quakeDetonated: false,
  spinDir: 1,
  dashTargetX: 0,
  dashTargetY: 0,
  stamina: 1.0,
  rage: 0,
  enraged: false,
  enrageTimer: 0,
  tauntCooldown: 4.5,
  roarWaveTimer: 0,
  pendingEntryTaunt: false,
  sanctuaryX: 0,
  sanctuaryY: 0,
});

const createWeaponPool = (): WeaponNode[] =>
  Array.from({ length: MAX_WEAPON_NODES }, () => ({
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    radius: 12,
    power: 1,
    color: '#38bdf8',
    isHead: false,
  }));

class CreatureController implements SpecialActor {
  private readonly rawX = new Float32Array(MAX_BODY_POINTS);
  private readonly rawY = new Float32Array(MAX_BODY_POINTS);
  private readonly rawAngle = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyX = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyY = new Float32Array(MAX_BODY_POINTS);
  private readonly viewportBodyY = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyAngle = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyRadius = new Float32Array(MAX_BODY_POINTS);
  private readonly segVelX = new Float32Array(MAX_BODY_POINTS);
  private readonly segVelY = new Float32Array(MAX_BODY_POINTS);

  readonly worldX = new Float32Array(MAX_BODY_POINTS);
  readonly worldY = new Float32Array(MAX_BODY_POINTS);
  readonly worldRadius = new Float32Array(MAX_BODY_POINTS);
  readonly prevWorldX = new Float32Array(MAX_BODY_POINTS);
  readonly prevWorldY = new Float32Array(MAX_BODY_POINTS);
  readonly weapons = createWeaponPool();
  weaponCount = 0;

  private readonly interactionFrame: DragonInteractionFrame = {
    x: 0,
    y: 0,
    heading: 0,
    scale: 1,
    renderScale: 1,
    bodyAngle: this.bodyAngle,
    bodyX: this.bodyX,
    bodyY: this.viewportBodyY,
    bodyRadius: this.bodyRadius,
    stationCount: 0,
    frontCount: 0,
    bodySpacing: 1,
    hasMoved: false,
  };
  private readonly routeX = new Float32Array(3);
  private readonly routeY = new Float32Array(3);
  private readonly legs: [LegState, LegState, LegState, LegState] = [
    { footX: 0, footY: 0, startX: 0, startY: 0, targetX: 0, targetY: 0, progress: 1, lift: 0 },
    { footX: 0, footY: 0, startX: 0, startY: 0, targetX: 0, targetY: 0, progress: 1, lift: 0 },
    { footX: 0, footY: 0, startX: 0, startY: 0, targetX: 0, targetY: 0, progress: 1, lift: 0 },
    { footX: 0, footY: 0, startX: 0, startY: 0, targetX: 0, targetY: 0, progress: 1, lift: 0 },
  ];
  private readonly legPoseOut: [BehemothLegPose, BehemothLegPose, BehemothLegPose, BehemothLegPose] = [
    { footX: 0, footY: 0, lift: 0 },
    { footX: 0, footY: 0, lift: 0 },
    { footX: 0, footY: 0, lift: 0 },
    { footX: 0, footY: 0, lift: 0 },
  ];

  private routeCount = 0;
  private routeIndex = 0;
  private targetX = 0;
  private targetY = 0;
  private safeRect: Rect | null = null;
  private safePositionInitialized = false;
  private width: number;
  private height: number;
  private viewportWidth: number;
  private scale: number;
  private renderScale: number;
  private bodySpacing: number;
  stationCount: number;
  private maxSpeed: number;
  private baseTurnRate: number;
  private speed = 0;
  private recoilVx = 0;
  private recoilVy = 0;
  private travelPhase = 0;
  private breathPhase = 0;
  private idleClock = 0;
  private motionAmount = 0;
  private wingPhase = 0;
  private jawOpen = 0.12;
  private externalJawTarget = 0;
  private turnIntensity = 0;
  private hasMoved = false;
  private isTracking = false;
  private isDark: boolean;
  private worldSeeded = false;

  kind: CreatureKind;
  chargeAmount = 0;
  energyScale = 1.0;
  coilBoost = 1.0;
  breathRateMultiplier = 1.0;
  recoilDrag = 5.5;
  jawOverride = -1;
  isDashActive = false;
  x: number;
  y: number;
  angle: number;

  private readonly leviathanRenderer = new DragonProceduralRenderer();
  private readonly behemothRenderer = new BehemothProceduralRenderer();
  private readonly shenlongRenderer = new ShenlongProceduralRenderer();
  private readonly fenghuangRenderer = new FenghuangProceduralRenderer();
  private readonly kyuubiRenderer = new KyuubiProceduralRenderer();

  constructor(
    worldWidth: number,
    worldHeight: number,
    viewportWidth: number,
    isDark: boolean,
    kind: CreatureKind,
    initialPose?: { x: number; y: number; angle: number },
  ) {
    this.width = worldWidth;
    this.height = worldHeight;
    this.viewportWidth = viewportWidth;
    this.scale = viewportWidth < 1024 ? 0.74 : 1;
    this.renderScale = viewportWidth >= 1024 ? 1.27 : 1;
    this.isDark = isDark;
    this.kind = kind;

    this.x = initialPose?.x ?? Math.min(worldWidth - 48 * this.scale, Math.max(worldWidth * 0.78, worldWidth - 420 * this.scale));
    this.y = initialPose?.y ?? Math.min(worldHeight * 0.45, 360);
    this.angle = initialPose?.angle ?? -Math.PI * 0.56;

    this.bodySpacing = 8.8 * this.scale;
    this.stationCount = 58;
    this.maxSpeed = 290 * this.scale;
    this.baseTurnRate = 4.3;
    this.applyKindProfile(kind);
    this.seedChain();
  }

  get mass() {
    if (this.kind === 'behemoth') return 1.85;
    if (this.kind === 'fenghuang') return 0.95;
    if (this.kind === 'kyuubi' || isShenlongKind(this.kind)) return 1.05;
    return 1.0;
  }

  get effScale() {
    return this.scale * this.renderScale;
  }

  getRecoilSpeed() {
    return Math.hypot(this.recoilVx, this.recoilVy);
  }

  getRecoilVelocity() {
    return { vx: this.recoilVx, vy: this.recoilVy };
  }

  setWorldBounds(worldWidth: number, worldHeight: number, viewportWidth: number) {
    this.width = worldWidth;
    this.height = worldHeight;
    this.viewportWidth = viewportWidth;
    this.scale = viewportWidth < 1024 ? 0.74 : 1;
    this.renderScale = viewportWidth >= 1024 ? 1.27 : 1;
    this.applyKindProfile(this.kind);
  }

  private applyKindProfile(kind: CreatureKind) {
    this.kind = kind;
    if (kind === 'behemoth') {
      this.bodySpacing = (this.viewportWidth < 1024 ? 7.0 : 8.4) * this.scale;
      this.stationCount = this.viewportWidth < 1024 ? 22 : 26;
      this.maxSpeed = (this.viewportWidth < 1024 ? 175 : 240) * this.scale;
      this.baseTurnRate = 3.2;
    } else if (isShenlongKind(kind)) {
      this.bodySpacing = (this.viewportWidth < 1024 ? 7.0 : 8.4) * this.scale;
      this.stationCount = this.viewportWidth < 1024 ? 40 : 52;
      this.maxSpeed = (this.viewportWidth < 1024 ? 205 : 285) * this.scale;
      this.baseTurnRate = 4.4;
    } else if (kind === 'fenghuang') {
      this.bodySpacing = (this.viewportWidth < 1024 ? 6.2 : 7.4) * this.scale;
      this.stationCount = this.viewportWidth < 1024 ? 22 : 26;
      this.maxSpeed = (this.viewportWidth < 1024 ? 215 : 295) * this.scale;
      this.baseTurnRate = 4.5;
    } else if (kind === 'kyuubi') {
      this.bodySpacing = (this.viewportWidth < 1024 ? 6.4 : 7.6) * this.scale;
      this.stationCount = this.viewportWidth < 1024 ? 20 : 24;
      this.maxSpeed = (this.viewportWidth < 1024 ? 210 : 285) * this.scale;
      this.baseTurnRate = 4.4;
    } else {
      this.bodySpacing = (this.viewportWidth < 1024 ? 7.2 : 8.8) * this.scale;
      this.stationCount = this.viewportWidth < 1024 ? 44 : 58;
      this.maxSpeed = (this.viewportWidth < 1024 ? 205 : 290) * this.scale;
      this.baseTurnRate = 4.3;
    }
  }

  morphKind(nextKind: CreatureKind) {
    if (this.kind === nextKind) return;
    this.applyKindProfile(nextKind);
    this.chargeAmount = 0;
    this.energyScale = 1.0;
    this.coilBoost = 1.0;
    this.breathRateMultiplier = 1.0;
    this.recoilDrag = 5.5;
    this.segVelX.fill(0);
    this.segVelY.fill(0);
    this.worldSeeded = false;
    this.seedChain();
  }

  setDarkMode(isDark: boolean) {
    this.isDark = isDark;
  }

  setExternalJawTarget(target: number) {
    this.externalJawTarget = target;
  }

  applyClashRecoil(vx: number, vy: number) {
    this.recoilVx = vx;
    this.recoilVy = vy;
    this.jawOpen = Math.max(this.jawOpen, 0.95);
  }

  setBurstSpeed(multiplier: number) {
    this.speed = Math.max(this.speed, this.maxSpeed * multiplier);
  }

  spinHeading(angularVel: number, dt: number) {
    this.angle = this.wrapAngle(this.angle + angularVel * dt);
  }

  displaceHead(dx: number, dy: number, tangentSteerSign: number, steerStrength: number) {
    this.x += dx;
    this.y += dy;
    if (steerStrength > 0) {
      this.angle = this.wrapAngle(this.angle + tangentSteerSign * steerStrength);
    }
  }

  displaceSegment(index: number, worldDx: number, worldDy: number) {
    const inv = 1 / this.renderScale;
    const ldx = worldDx * inv;
    const ldy = worldDy * inv;
    const start = Math.max(0, index - 1);
    const end = Math.min(this.stationCount - 1, index + 1);
    const ox = this.rawX[0];
    const oy = this.rawY[0];

    for (let k = start; k <= end; k += 1) {
      const w = k === index ? 1.0 : 0.45;
      this.rawX[k] += ldx * w;
      this.rawY[k] += ldy * w;
      this.worldX[k] = ox + (this.rawX[k] - ox) * this.renderScale;
      this.worldY[k] = oy + (this.rawY[k] - oy) * this.renderScale;
    }
  }

  applySpineImpulse(centerIndex: number, vx: number, vy: number, spread = 4) {
    const inv = 1 / this.renderScale;
    const lvX = vx * inv;
    const lvY = vy * inv;
    const start = Math.max(1, centerIndex - spread);
    const end = Math.min(this.stationCount - 1, centerIndex + spread);
    const denom = spread * spread * 0.5 || 1;
    for (let k = start; k <= end; k += 1) {
      const d = k - centerIndex;
      const weight = Math.exp(-(d * d) / denom);
      this.segVelX[k] += lvX * weight;
      this.segVelY[k] += lvY * weight;
    }
  }

  reconcileIKConstraints() {
    const isBehemoth = this.kind === 'behemoth';
    const headAnchorDist = (isBehemoth ? 16.5 : 17.5) * this.scale;
    this.rawX[0] = this.x - Math.cos(this.angle) * headAnchorDist;
    this.rawY[0] = this.y - Math.sin(this.angle) * headAnchorDist;
    this.rawAngle[0] = this.angle;

    const maxBend = (isBehemoth ? 0.125 : 0.175) * 1.35;
    for (let i = 1; i < this.stationCount; i += 1) {
      const dx = this.rawX[i - 1] - this.rawX[i];
      const dy = this.rawY[i - 1] - this.rawY[i];
      let segAngle = Math.atan2(dy, dx);
      const bendDiff = Math.max(-maxBend, Math.min(maxBend, this.wrapAngle(segAngle - this.rawAngle[i - 1])));
      segAngle = this.wrapAngle(this.rawAngle[i - 1] + bendDiff);
      this.rawX[i] = this.rawX[i - 1] - Math.cos(segAngle) * this.bodySpacing;
      this.rawY[i] = this.rawY[i - 1] - Math.sin(segAngle) * this.bodySpacing;
      this.rawAngle[i] = segAngle;
    }

    const last = Math.max(1, this.stationCount - 1);
    for (let i = 0; i < this.stationCount; i += 1) {
      this.bodyX[i] = this.rawX[i];
      this.bodyY[i] = this.rawY[i];
      this.bodyAngle[i] = this.rawAngle[i];
      this.bodyRadius[i] = this.radiusAt(i / last);
    }

    this.refreshWorldSpinePositions();
  }

  getBodyPoint(normalizedT: number) {
    const idx = Math.max(0, Math.min(this.stationCount - 1, Math.round(normalizedT * (this.stationCount - 1))));
    return { x: this.worldX[idx], y: this.worldY[idx] };
  }

  setSafeRect(rect: Rect | null) {
    this.safeRect = rect;
    const firstSafeRect = Boolean(rect && !this.safePositionInitialized);
    if (firstSafeRect) this.safePositionInitialized = true;
    if (rect && firstSafeRect && !this.hasMoved && !this.isTracking) {
      const openSideX = Math.min(this.width - 48 * this.scale, rect.right + 30 * this.scale);
      if (openSideX > this.x) {
        this.x = openSideX;
        this.seedChain();
      }
    }
  }

  setTarget(x: number, y: number, allowInsideSafeRect = false) {
    const safe = allowInsideSafeRect ? null : this.safeRect;
    if (safe && x >= safe.left && x <= safe.right && y >= safe.top && y <= safe.bottom) {
      x = Math.min(this.width - 12 * this.scale, safe.right + 16 * this.scale);
      y = Math.max(safe.top, Math.min(safe.bottom, y));
    }

    this.routeIndex = 0;
    if (safe && this.intersectsRect(this.x, this.y, x, y, safe)) {
      const pad = 14 * this.scale;
      const topY = Math.max(8 * this.scale, safe.top - pad);
      const bottomY = Math.min(this.height - 8 * this.scale, safe.bottom + pad);
      const rightX = Math.min(this.width - 8 * this.scale, safe.right + pad);
      const leftX = Math.max(8 * this.scale, safe.left - pad);

      const topLength = this.distance(this.x, this.y, rightX, topY)
        + rightX - leftX
        + this.distance(leftX, topY, x, y);
      const bottomLength = this.distance(this.x, this.y, rightX, bottomY)
        + rightX - leftX
        + this.distance(leftX, bottomY, x, y);

      if (topLength <= bottomLength) {
        this.routeX[0] = rightX;
        this.routeY[0] = topY;
        this.routeX[1] = leftX;
        this.routeY[1] = topY;
      } else {
        this.routeX[0] = rightX;
        this.routeY[0] = bottomY;
        this.routeX[1] = leftX;
        this.routeY[1] = bottomY;
      }
      this.routeX[2] = x;
      this.routeY[2] = y;
      this.routeCount = 3;
    } else {
      this.routeX[0] = x;
      this.routeY[0] = y;
      this.routeCount = 1;
    }

    this.isTracking = true;
  }

  getTargetDistance() {
    if (!this.isTracking || this.routeCount === 0) return Number.POSITIVE_INFINITY;
    return this.distance(this.x, this.y, this.routeX[this.routeCount - 1], this.routeY[this.routeCount - 1]);
  }

  getFinalTarget(): { x: number; y: number } | null {
    if (!this.isTracking || this.routeCount === 0) return null;
    return {
      x: this.routeX[this.routeCount - 1],
      y: this.routeY[this.routeCount - 1],
    };
  }

  steerAwayFrom(ox: number, oy: number, strength: number, dt: number) {
    const awayAngle = Math.atan2(this.y - oy, this.x - ox);
    const diff = this.wrapAngle(awayAngle - this.angle);
    const maxStep = strength * dt;
    this.angle = this.wrapAngle(this.angle + Math.max(-maxStep, Math.min(maxStep, diff)));
  }

  getViewportInteractionFrame(scrollOffsetY: number, viewH: number): { frame: DragonInteractionFrame; visible: boolean } {
    const visible = this.y > scrollOffsetY - 420 && this.y < scrollOffsetY + viewH + 420;
    const frame = this.interactionFrame;
    frame.x = this.x;
    frame.y = this.y - scrollOffsetY;
    frame.heading = this.angle;
    frame.scale = this.scale;
    frame.renderScale = this.renderScale;
    frame.stationCount = this.stationCount;
    frame.frontCount = Math.min(this.stationCount, Math.ceil(160 * this.scale / this.bodySpacing) + 1);
    frame.bodySpacing = this.bodySpacing;
    frame.hasMoved = this.hasMoved;
    if (visible) {
      for (let i = 0; i < this.stationCount; i += 1) {
        this.viewportBodyY[i] = this.bodyY[i] - scrollOffsetY;
      }
    }
    return { frame, visible };
  }

  update(dt: number, speedMultiplier = 1, turnBoost = 1) {
    const acceleration = (this.kind === 'behemoth' ? 320 : 370) * this.scale * Math.max(0.4, speedMultiplier);
    const deceleration = 420 * this.scale;
    const topSpeed = this.maxSpeed * speedMultiplier;
    let desiredSpeed = 0;
    let headingError = 0;

    if (this.isTracking && this.routeCount > 0) {
      while (this.routeIndex < this.routeCount - 1) {
        const routeDistance = this.distance(this.x, this.y, this.routeX[this.routeIndex], this.routeY[this.routeIndex]);
        if (routeDistance > 22 * this.scale) break;
        this.routeIndex += 1;
      }

      this.targetX = this.routeX[this.routeIndex];
      this.targetY = this.routeY[this.routeIndex];
      const dx = this.targetX - this.x;
      const dy = this.targetY - this.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > 0.5) {
        const desiredAngle = Math.atan2(dy, dx);
        headingError = this.wrapAngle(desiredAngle - this.angle);
        const lungeBoost = distance > 130 * this.scale ? 1.28 : 1.0;
        const turnLimit = this.baseTurnRate * lungeBoost * turnBoost * dt;
        this.angle = this.wrapAngle(this.angle + Math.max(-turnLimit, Math.min(turnLimit, headingError)));
        const turnFactor = 0.45 + 0.55 * (1 - Math.min(Math.abs(headingError) / Math.PI, 1));
        desiredSpeed = topSpeed * turnFactor;
      }
    }

    const rate = desiredSpeed > this.speed ? acceleration : deceleration;
    this.speed += Math.max(-rate * dt, Math.min(rate * dt, desiredSpeed - this.speed));
    if (this.speed < 0.04) this.speed = 0;

    const recoilDecay = Math.exp(-dt * this.recoilDrag);
    this.recoilVx *= recoilDecay;
    this.recoilVy *= recoilDecay;

    const moveX = (Math.cos(this.angle) * this.speed + this.recoilVx) * dt;
    const moveY = (Math.sin(this.angle) * this.speed + this.recoilVy) * dt;
    const moveDistance = Math.sqrt(moveX * moveX + moveY * moveY);
    if (moveDistance > 0.01) {
      this.x += moveX;
      this.y += moveY;
      this.hasMoved = true;
      this.travelPhase += moveDistance * 0.052;
    }

    this.idleClock += dt;
    this.breathPhase += dt * (1.75 + this.motionAmount * 1.9) * this.breathRateMultiplier;

    const desiredMotion = Math.min(1, this.speed / (68 * this.scale));
    this.motionAmount += (desiredMotion - this.motionAmount) * (1 - Math.exp(-dt * 4.8));
    this.wingPhase += dt * (0.7 + this.motionAmount * 3.4) * Math.max(0.5, this.energyScale);

    const targetTurn = Math.min(1, Math.abs(headingError) / 0.95) * this.motionAmount;
    this.turnIntensity += (targetTurn - this.turnIntensity) * (1 - Math.exp(-dt * 6.5));
    const idleSnarl = 0.10 + 0.05 * Math.sin(this.breathPhase * 0.85);
    const lungeSnarl = this.motionAmount * 0.22 + this.turnIntensity * 0.26 + this.chargeAmount * 0.48;
    let desiredJaw = Math.min(1, Math.max(this.externalJawTarget, idleSnarl + lungeSnarl));
    if (this.jawOverride >= 0) {
      desiredJaw = this.jawOverride;
    }
    const jawRate = desiredJaw > this.jawOpen ? 18 : 13;
    this.jawOpen += (desiredJaw - this.jawOpen) * (1 - Math.exp(-dt * jawRate));

    this.updateIKChain(dt);
    if (usesSteppingLegs(this.kind)) {
      this.updateSteppingGait(dt);
    }
    this.syncWorldColliders(dt);
  }

  draw(ctx: CanvasRenderingContext2D) {
    if (this.kind === 'behemoth') {
      for (let i = 0; i < 4; i += 1) {
        this.legPoseOut[i].footX = this.legs[i].footX;
        this.legPoseOut[i].footY = this.legs[i].footY;
        this.legPoseOut[i].lift = this.legs[i].lift;
      }
      this.behemothRenderer.draw(ctx, {
        x: this.x,
        y: this.y,
        heading: this.angle,
        scale: this.scale,
        viewportWidth: this.viewportWidth,
        bodyX: this.bodyX,
        bodyY: this.bodyY,
        stationCount: this.stationCount,
        motionAmount: this.motionAmount,
        breathPhase: this.breathPhase,
        chargeAmount: this.chargeAmount,
        energyScale: this.energyScale,
        jawOpen: this.jawOpen,
        legs: this.legPoseOut,
        isDark: this.isDark,
      });
      return;
    }

    if (this.kind === 'kyuubi') {
      for (let i = 0; i < 4; i += 1) {
        this.legPoseOut[i].footX = this.legs[i].footX;
        this.legPoseOut[i].footY = this.legs[i].footY;
        this.legPoseOut[i].lift = this.legs[i].lift;
      }
      this.kyuubiRenderer.draw(ctx, {
        x: this.x,
        y: this.y,
        heading: this.angle,
        scale: this.scale,
        viewportWidth: this.viewportWidth,
        bodyX: this.bodyX,
        bodyY: this.bodyY,
        stationCount: this.stationCount,
        motionAmount: this.motionAmount,
        travelPhase: this.travelPhase,
        breathPhase: this.breathPhase,
        chargeAmount: this.chargeAmount,
        energyScale: this.energyScale,
        jawOpen: this.jawOpen,
        legs: this.legPoseOut,
        isDark: this.isDark,
      });
      return;
    }

    if (this.kind === 'fenghuang') {
      this.fenghuangRenderer.draw(ctx, {
        x: this.x,
        y: this.y,
        heading: this.angle,
        scale: this.scale,
        viewportWidth: this.viewportWidth,
        bodyX: this.bodyX,
        bodyY: this.bodyY,
        stationCount: this.stationCount,
        motionAmount: this.motionAmount,
        wingPhase: this.wingPhase,
        travelPhase: this.travelPhase,
        breathPhase: this.breathPhase,
        chargeAmount: this.chargeAmount,
        energyScale: this.energyScale,
        jawOpen: this.jawOpen,
        isDark: this.isDark,
      });
      return;
    }

    if (isShenlongKind(this.kind)) {
      this.shenlongRenderer.draw(ctx, {
        x: this.x,
        y: this.y,
        heading: this.angle,
        scale: this.scale,
        viewportWidth: this.viewportWidth,
        bodyX: this.bodyX,
        bodyY: this.bodyY,
        stationCount: this.stationCount,
        motionAmount: this.motionAmount,
        wingPhase: this.wingPhase,
        travelPhase: this.travelPhase,
        breathPhase: this.breathPhase,
        chargeAmount: this.chargeAmount,
        energyScale: this.energyScale,
        jawOpen: this.jawOpen,
        isDark: this.isDark,
        polarity: this.kind === 'shenlong_yin' ? 'yin' : 'yang',
      });
      return;
    }

    this.leviathanRenderer.draw(ctx, {
      x: this.x,
      y: this.y,
      heading: this.angle,
      scale: this.scale,
      viewportWidth: this.viewportWidth,
      bodyX: this.bodyX,
      bodyY: this.bodyY,
      stationCount: this.stationCount,
      motionAmount: this.motionAmount,
      wingPhase: this.wingPhase,
      travelPhase: this.travelPhase,
      breathPhase: this.breathPhase,
      chargeAmount: this.chargeAmount,
      energyScale: this.energyScale,
      jawOpen: this.jawOpen,
      isDark: this.isDark,
    });
  }

  private seedChain() {
    const headAnchorDist = (this.kind === 'behemoth' ? 16.5 : 17.5) * this.scale;
    this.rawX[0] = this.x - Math.cos(this.angle) * headAnchorDist;
    this.rawY[0] = this.y - Math.sin(this.angle) * headAnchorDist;
    this.rawAngle[0] = this.angle;

    const last = Math.max(1, this.stationCount - 1);
    const coilAmp = this.kind === 'behemoth' ? 0.14 : (this.kind === 'fenghuang' || this.kind === 'kyuubi' ? 0.24 : 0.42);
    for (let i = 1; i < this.stationCount; i += 1) {
      const coilAngle = this.wrapAngle(this.angle + Math.sin(i * 0.16) * coilAmp);
      this.rawX[i] = this.rawX[i - 1] - Math.cos(coilAngle) * this.bodySpacing;
      this.rawY[i] = this.rawY[i - 1] - Math.sin(coilAngle) * this.bodySpacing;
      this.rawAngle[i] = coilAngle;
    }

    for (let i = 0; i < this.stationCount; i += 1) {
      this.bodyX[i] = this.rawX[i];
      this.bodyY[i] = this.rawY[i];
      this.bodyAngle[i] = this.rawAngle[i];
      this.bodyRadius[i] = this.radiusAt(i / last);
    }

    if (usesSteppingLegs(this.kind)) {
      this.seedSteppingLegs();
    }
    this.syncWorldColliders(1 / 60);
  }

  private updateIKChain(dt: number) {
    const isQuad = usesSteppingLegs(this.kind);
    const isCompactFlyer = this.kind === 'fenghuang';
    const headAnchorDist = (this.kind === 'behemoth' ? 16.5 : 17.5) * this.scale;
    this.rawX[0] = this.x - Math.cos(this.angle) * headAnchorDist;
    this.rawY[0] = this.y - Math.sin(this.angle) * headAnchorDist;
    this.rawAngle[0] = this.angle;

    const last = Math.max(1, this.stationCount - 1);
    const swimAmp = (this.kind === 'behemoth' ? 9.5 : (isCompactFlyer || this.kind === 'kyuubi' ? 22 : 42)) * this.coilBoost;
    const idleTailAmp = (this.kind === 'behemoth' ? 10.0 : 13.5) * (0.7 + 0.3 * this.coilBoost);
    const impulseDecay = Math.exp(-dt * 7.2);

    for (let i = 1; i < this.stationCount; i += 1) {
      this.segVelX[i] *= impulseDecay;
      this.segVelY[i] *= impulseDecay;

      const ratio = i / last;
      const swim = Math.sin(this.travelPhase - i * 0.23) * (0.16 + 0.84 * ratio) * this.motionAmount * swimAmp * this.scale * dt;
      const idleTail = Math.sin(this.idleClock * 1.7 - i * 0.18) * Math.pow(ratio, 1.45) * (1 - this.motionAmount * 0.6) * idleTailAmp * this.scale * dt;
      const lateral = swim + idleTail;

      const nx = -Math.sin(this.rawAngle[i]);
      const ny = Math.cos(this.rawAngle[i]);
      const px = this.rawX[i] + nx * lateral + this.segVelX[i] * dt;
      const py = this.rawY[i] + ny * lateral + this.segVelY[i] * dt;

      const dx = this.rawX[i - 1] - px;
      const dy = this.rawY[i - 1] - py;
      let segAngle = Math.atan2(dy, dx);

      if (i <= 5) {
        const align = (1 - (i - 1) / 5) * 3.2 * dt;
        segAngle = this.wrapAngle(segAngle + this.wrapAngle(this.rawAngle[i - 1] - segAngle) * Math.min(0.45, align));
      }

      const maxBend = this.kind === 'behemoth'
        ? (i <= 5 ? 0.08 : 0.125)
        : isQuad || isCompactFlyer
          ? (i <= 5 ? 0.10 : 0.155)
          : (i <= 5 ? 0.115 : 0.175);
      const bendDiff = Math.max(-maxBend, Math.min(maxBend, this.wrapAngle(segAngle - this.rawAngle[i - 1])));
      segAngle = this.wrapAngle(this.rawAngle[i - 1] + bendDiff);

      this.rawX[i] = this.rawX[i - 1] - Math.cos(segAngle) * this.bodySpacing;
      this.rawY[i] = this.rawY[i - 1] - Math.sin(segAngle) * this.bodySpacing;
      this.rawAngle[i] = segAngle;
    }

    for (let i = 0; i < this.stationCount; i += 1) {
      this.bodyX[i] = this.rawX[i];
      this.bodyY[i] = this.rawY[i];
      this.bodyAngle[i] = this.rawAngle[i];
      this.bodyRadius[i] = this.radiusAt(i / last);
    }
  }

  private refreshWorldSpinePositions() {
    const ox = this.rawX[0];
    const oy = this.rawY[0];
    const last = Math.max(1, this.stationCount - 1);
    for (let i = 0; i < this.stationCount; i += 1) {
      this.worldX[i] = ox + (this.rawX[i] - ox) * this.renderScale;
      this.worldY[i] = oy + (this.rawY[i] - oy) * this.renderScale;
      this.worldRadius[i] = this.collisionRadiusAt(i / last) * this.renderScale;
    }
  }

  private syncWorldColliders(dt: number) {
    if (this.worldSeeded) {
      for (let i = 0; i < this.stationCount; i += 1) {
        this.prevWorldX[i] = this.worldX[i];
        this.prevWorldY[i] = this.worldY[i];
      }
      for (let w = 0; w < this.weaponCount; w += 1) {
        this.weapons[w].prevX = this.weapons[w].x;
        this.weapons[w].prevY = this.weapons[w].y;
      }
    }

    this.refreshWorldSpinePositions();

    const eff = this.effScale;
    const invDt = dt > 0.0005 ? 1 / dt : 60;
    const hx = Math.cos(this.angle);
    const hy = Math.sin(this.angle);
    const hnx = -hy;
    const hny = hx;
    const last = Math.max(1, this.stationCount - 1);
    const tailX = this.worldX[last];
    const tailY = this.worldY[last];
    const tailAngle = this.bodyAngle[last];
    const fx = getActorFxColors(this.kind);

    if (this.kind === 'behemoth') {
      this.weaponCount = 7;
      for (let k = 0; k < 2; k += 1) {
        const side = k === 0 ? -1 : 1;
        const w = this.weapons[k];
        w.x = this.x + hx * 24 * eff + hnx * side * 13 * eff;
        w.y = this.y + hy * 24 * eff + hny * side * 13 * eff;
        w.radius = 13 * eff;
        w.power = 1.25;
        w.color = fx.primary;
        w.isHead = true;
      }
      const frontIdx = Math.round(0.19 * last);
      const rearIdx = Math.round(0.56 * last);
      for (let legIdx = 0; legIdx < 4; legIdx += 1) {
        const sIdx = legIdx < 2 ? frontIdx : rearIdx;
        const w = this.weapons[2 + legIdx];
        w.x = this.legs[legIdx].footX * 0.65 + this.worldX[sIdx] * 0.35;
        w.y = this.legs[legIdx].footY * 0.65 + this.worldY[sIdx] * 0.35;
        w.radius = 13.5 * eff;
        w.power = 0.85;
        w.color = fx.bright;
        w.isHead = false;
      }
      const mace = this.weapons[6];
      mace.x = tailX - Math.cos(tailAngle) * 14 * eff;
      mace.y = tailY - Math.sin(tailAngle) * 14 * eff;
      mace.radius = 18.5 * eff;
      mace.power = 1.45;
      mace.color = fx.primary;
      mace.isHead = false;
    } else if (this.kind === 'fenghuang') {
      this.weaponCount = 6;
      const beak = this.weapons[0];
      beak.x = this.x + hx * 20 * eff;
      beak.y = this.y + hy * 20 * eff;
      beak.radius = 13 * eff;
      beak.power = 1.15;
      beak.color = fx.primary;
      beak.isHead = true;

      const sIdx = Math.round(0.15 * last);
      const sa = this.bodyAngle[sIdx];
      const stx = Math.cos(sa);
      const sty = Math.sin(sa);
      const snx = -sty;
      const sny = stx;
      for (let k = 0; k < 2; k += 1) {
        const side = k === 0 ? -1 : 1;
        const outer = this.weapons[1 + k];
        outer.x = this.worldX[sIdx] - stx * 26 * eff + snx * side * 66 * eff;
        outer.y = this.worldY[sIdx] - sty * 26 * eff + sny * side * 66 * eff;
        outer.radius = 17 * eff;
        outer.power = 1.25;
        outer.color = fx.bright;
        outer.isHead = false;

        const wrist = this.weapons[3 + k];
        wrist.x = this.worldX[sIdx] + snx * side * 36 * eff;
        wrist.y = this.worldY[sIdx] + sny * side * 36 * eff;
        wrist.radius = 14 * eff;
        wrist.power = 0.95;
        wrist.color = fx.primary;
        wrist.isHead = false;
      }

      const plumeTip = this.weapons[5];
      plumeTip.x = tailX - Math.cos(tailAngle) * 10 * eff;
      plumeTip.y = tailY - Math.sin(tailAngle) * 10 * eff;
      plumeTip.radius = 14 * eff;
      plumeTip.power = 1.15;
      plumeTip.color = fx.primary;
      plumeTip.isHead = false;
    } else if (this.kind === 'kyuubi') {
      this.weaponCount = 7;
      const snout = this.weapons[0];
      snout.x = this.x + hx * 20 * eff;
      snout.y = this.y + hy * 20 * eff;
      snout.radius = 13 * eff;
      snout.power = 1.15;
      snout.color = fx.primary;
      snout.isHead = true;

      const frontIdx = Math.round(0.17 * last);
      for (let legIdx = 0; legIdx < 2; legIdx += 1) {
        const w = this.weapons[1 + legIdx];
        w.x = this.legs[legIdx].footX * 0.65 + this.worldX[frontIdx] * 0.35;
        w.y = this.legs[legIdx].footY * 0.65 + this.worldY[frontIdx] * 0.35;
        w.radius = 13 * eff;
        w.power = 1.0;
        w.color = fx.bright;
        w.isHead = false;
      }

      const sacIdx = Math.round(0.54 * last);
      const sx = this.worldX[sacIdx];
      const sy = this.worldY[sacIdx];
      const baseTailAngle = this.bodyAngle[sacIdx] + Math.PI;
      const fanAngles = [-0.85, -0.32, 0.32, 0.85];
      for (let tIdx = 0; tIdx < 4; tIdx += 1) {
        const a = baseTailAngle + fanAngles[tIdx];
        const w = this.weapons[3 + tIdx];
        w.x = sx + Math.cos(a) * 58 * eff;
        w.y = sy + Math.sin(a) * 58 * eff;
        w.radius = 14.5 * eff;
        w.power = 1.25;
        w.color = fx.bright;
        w.isHead = false;
      }
    } else {
      this.weaponCount = 6;
      const snout = this.weapons[0];
      snout.x = this.x + hx * 20 * eff;
      snout.y = this.y + hy * 20 * eff;
      snout.radius = 14 * eff;
      snout.power = 1.15;
      snout.color = fx.primary;
      snout.isHead = true;

      const fIdx = Math.round((isShenlongKind(this.kind) ? 0.20 : 0.155) * last);
      const fa = this.bodyAngle[fIdx];
      const fnx = -Math.sin(fa);
      const fny = Math.cos(fa);
      for (let k = 0; k < 2; k += 1) {
        const side = k === 0 ? -1 : 1;
        const w = this.weapons[1 + k];
        w.x = this.worldX[fIdx] + fnx * side * (isShenlongKind(this.kind) ? 30 : 44) * eff;
        w.y = this.worldY[fIdx] + fny * side * (isShenlongKind(this.kind) ? 30 : 44) * eff;
        w.radius = 15 * eff;
        w.power = 1.1;
        w.color = fx.bright;
        w.isHead = false;
      }

      const rIdx = Math.round((isShenlongKind(this.kind) ? 0.58 : 0.52) * last);
      const ra = this.bodyAngle[rIdx];
      const rnx = -Math.sin(ra);
      const rny = Math.cos(ra);
      for (let k = 0; k < 2; k += 1) {
        const side = k === 0 ? -1 : 1;
        const w = this.weapons[3 + k];
        w.x = this.worldX[rIdx] + rnx * side * 27 * eff;
        w.y = this.worldY[rIdx] + rny * side * 27 * eff;
        w.radius = 11 * eff;
        w.power = 0.85;
        w.color = fx.bright;
        w.isHead = false;
      }

      const tailNode = this.weapons[5];
      tailNode.x = tailX - Math.cos(tailAngle) * 17 * eff;
      tailNode.y = tailY - Math.sin(tailAngle) * 17 * eff;
      tailNode.radius = 15.5 * eff;
      tailNode.power = 1.35;
      tailNode.color = fx.primary;
      tailNode.isHead = false;
    }

    if (!this.worldSeeded) {
      for (let i = 0; i < this.stationCount; i += 1) {
        this.prevWorldX[i] = this.worldX[i];
        this.prevWorldY[i] = this.worldY[i];
      }
      for (let w = 0; w < this.weaponCount; w += 1) {
        const node = this.weapons[w];
        node.prevX = node.x;
        node.prevY = node.y;
        node.vx = 0;
        node.vy = 0;
      }
      this.worldSeeded = true;
    } else {
      for (let w = 0; w < this.weaponCount; w += 1) {
        const node = this.weapons[w];
        node.vx = (node.x - node.prevX) * invDt;
        node.vy = (node.y - node.prevY) * invDt;
      }
    }
  }

  private idealSteppingFoot(index: number) {
    const isFront = index < 2;
    const isKyuubi = this.kind === 'kyuubi';
    const side = index % 2 === 0 ? -1 : 1;
    const last = Math.max(1, this.stationCount - 1);
    const stationIdx = Math.round((isKyuubi ? (isFront ? 0.17 : 0.50) : (isFront ? 0.19 : 0.56)) * last);
    const originX = this.bodyX[0];
    const originY = this.bodyY[0];

    const sx = originX + (this.bodyX[stationIdx] - originX) * this.renderScale;
    const sy = originY + (this.bodyY[stationIdx] - originY) * this.renderScale;
    const angle = this.bodyAngle[stationIdx];
    const tx = Math.cos(angle);
    const ty = Math.sin(angle);
    const nx = -ty;
    const ny = tx;

    const effScale = this.scale * this.renderScale;
    const lateral = side * (isKyuubi ? (isFront ? 38 : 34) : (isFront ? 54 : 46)) * effScale;
    const forwardLead = (isKyuubi ? (isFront ? 16 : 8) : (isFront ? 18 : 6)) * effScale
      + Math.min(1, this.speed / (220 * this.scale)) * 16 * effScale;

    return {
      x: sx + tx * forwardLead + nx * lateral,
      y: sy + ty * forwardLead + ny * lateral,
      tx,
      ty,
      effScale,
      isFront,
    };
  }

  private seedSteppingLegs() {
    for (let i = 0; i < 4; i += 1) {
      const ideal = this.idealSteppingFoot(i);
      const leg = this.legs[i];
      leg.footX = ideal.x;
      leg.footY = ideal.y;
      leg.startX = ideal.x;
      leg.startY = ideal.y;
      leg.targetX = ideal.x;
      leg.targetY = ideal.y;
      leg.progress = 1;
      leg.lift = 0;
    }
  }

  private updateSteppingGait(dt: number) {
    const diagonalPairs = [3, 2, 1, 0];
    const baseRate = this.kind === 'kyuubi' ? 6.8 : 5.5;
    const stepRate = baseRate + Math.min(1, this.speed / Math.max(1, this.maxSpeed)) * 5.2;

    for (let i = 0; i < 4; i += 1) {
      const leg = this.legs[i];
      const ideal = this.idealSteppingFoot(i);
      const threshold = (ideal.isFront ? 30 : 26) * ideal.effScale;

      if (leg.progress >= 1) {
        const dist = this.distance(leg.footX, leg.footY, ideal.x, ideal.y);
        const oppositeStepping = this.legs[diagonalPairs[i]].progress < 1;
        if (dist > threshold && (!oppositeStepping || dist > threshold * 1.65)) {
          const strideLead = Math.min(1, this.speed / Math.max(1, this.maxSpeed)) * 18 * ideal.effScale;
          leg.startX = leg.footX;
          leg.startY = leg.footY;
          leg.targetX = ideal.x + ideal.tx * strideLead;
          leg.targetY = ideal.y + ideal.ty * strideLead;
          leg.progress = 0;
          leg.lift = 0;
        }
      } else {
        leg.progress = Math.min(1, leg.progress + dt * stepRate);
        const u = leg.progress;
        const smooth = u * u * (3 - 2 * u);
        leg.footX = leg.startX + (leg.targetX - leg.startX) * smooth;
        leg.footY = leg.startY + (leg.targetY - leg.startY) * smooth;
        leg.lift = Math.sin(u * Math.PI);
      }
    }
  }

  private collisionRadiusAt(t: number) {
    if (this.kind === 'behemoth') {
      if (t < 0.22) {
        const u = t / 0.22;
        return (14 + 17 * u) * this.scale;
      }
      if (t < 0.65) {
        const u = (t - 0.22) / 0.43;
        return (31 - 12 * u) * this.scale;
      }
      const u = Math.min(1, (t - 0.65) / 0.35);
      return (19 - 11 * u) * this.scale;
    }

    if (t < 0.19) {
      const u = t / 0.19;
      return (10 + 13 * u) * this.scale;
    }
    if (t < 0.58) {
      const u = (t - 0.19) / 0.39;
      return (23 - 9 * u) * this.scale;
    }
    const u = Math.min(1, (t - 0.58) / 0.42);
    return (14 - 9.5 * u) * this.scale;
  }

  private radiusAt(t: number) {
    if (this.kind === 'behemoth') {
      if (t < 0.20) {
        const u = t / 0.20;
        const eased = u * u * (3 - 2 * u);
        return (12 + 24 * eased) * this.scale;
      }
      if (t < 0.64) {
        const u = (t - 0.20) / 0.44;
        const eased = u * u * (3 - 2 * u);
        return (36 - 21 * eased) * this.scale;
      }
      const u = Math.min(1, (t - 0.64) / 0.36);
      return Math.max(3, 15 * (1 - u)) * this.scale;
    }

    if (t < 0.11) {
      const u = t / 0.11;
      const eased = u * u * (3 - 2 * u);
      return (5.8 + 11.2 * eased) * this.scale;
    }
    if (t < 0.22) {
      const u = (t - 0.11) / 0.11;
      const eased = u * u * (3 - 2 * u);
      return (17.0 + 10.0 * eased) * this.scale;
    }
    if (t < 0.62) {
      const u = (t - 0.22) / 0.40;
      const eased = u * u * (3 - 2 * u);
      return (27.0 - 17.5 * eased) * this.scale;
    }
    const u = Math.min(1, (t - 0.62) / 0.38);
    return Math.max(0.8, 9.5 * Math.pow(1 - u, 1.15)) * this.scale;
  }

  private intersectsRect(x1: number, y1: number, x2: number, y2: number, rect: Rect) {
    let start = 0;
    let end = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;

    const clip = (p: number, q: number) => {
      if (p === 0) return q >= 0;
      const ratio = q / p;
      if (p < 0) {
        if (ratio > end) return false;
        if (ratio > start) start = ratio;
      } else {
        if (ratio < start) return false;
        if (ratio < end) end = ratio;
      }
      return true;
    };

    return clip(-dx, x1 - rect.left)
      && clip(dx, rect.right - x1)
      && clip(-dy, y1 - rect.top)
      && clip(dy, rect.bottom - y1)
      && end >= start;
  }

  private distance(x1: number, y1: number, x2: number, y2: number) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private wrapAngle(angle: number) {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  }
}

export function useDragonAnimation(
  canvasRef: Ref<HTMLCanvasElement | null>,
  getSafeZone: () => HTMLElement | null,
  getDarkMode: () => boolean,
  getParticleContainer: () => Container | null,
  getGuardianKind: () => CreatureKind,
  getRivalKind: () => CreatureKind,
  getDuelMode: () => boolean,
  getBgHex: () => string,
  getLineHex: () => string,
  getAmbientMode: () => boolean,
  getTaijiLocked: () => boolean,
) {
  const primaryInteraction = new DragonParticleInteraction();
  const rivalInteraction = new DragonParticleInteraction();
  const specialFx = new SpecialEffectsManager();
  const clashBursts: ClashBurst[] = [];
  const lureRipples: LureRipple[] = [];

  let primary: CreatureController | null = null;
  let rival: CreatureController | null = null;
  const primaryBrain = createBrain(1);
  const rivalBrain = createBrain(-1);

  let clashCooldown = 0;
  let strikeCooldown = 0;
  let scrapeCooldown = 0;
  let duelExchangeCooldown = 2.4;
  let nextAttackerIsPrimary = false;
  let taijiPhase = 0;
  let taijiSpinBoost = 1.0;
  let taijiLureBreakTimer = 0;
  let smoothTaijiCx = 0;
  let smoothTaijiCy = 0;
  let taijiCenterSeeded = false;
  let primaryPerimeterCorner = 0;
  let rivalPerimeterCorner = 2;

  let viewWidth = 0;
  let viewHeight = 0;
  let worldWidth = 0;
  let worldHeight = 0;
  let safeRect: Rect | null = null;
  let coreSafeRect: Rect | null = null;

  let context: CanvasRenderingContext2D | null = null;
  let frame = 0;
  let lastTime = 0;
  let enabled = false;
  let resizeObserver: ResizeObserver | null = null;
  let capabilityQuery: MediaQueryList | null = null;
  let onCapabilityChange: (() => void) | null = null;

  const isInsideSafe = (x: number, y: number, pad = 34) => {
    if (!safeRect) return false;
    return x >= safeRect.left - pad && x <= safeRect.right + pad
      && y >= safeRect.top - pad && y <= safeRect.bottom + pad;
  };

  const clampOutsideSafe = (x: number, y: number, margin = 72) => {
    const cx = Math.max(margin, Math.min(worldWidth - margin, x));
    const cy = Math.max(margin, Math.min(worldHeight - margin, y));
    if (!safeRect || !isInsideSafe(cx, cy, 32)) {
      return { x: cx, y: cy };
    }

    const candidates: Array<{ x: number; y: number }> = [
      { x: safeRect.right + 56, y: cy },
      { x: cx, y: safeRect.top - 48 },
      { x: cx, y: safeRect.bottom + 48 },
      { x: safeRect.left - 48, y: cy },
    ];

    let bestX = Math.min(worldWidth - margin, safeRect.right + 56);
    let bestY = cy;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      if (c.x < margin || c.x > worldWidth - margin || c.y < margin || c.y > worldHeight - margin) continue;
      if (isInsideSafe(c.x, c.y, 28)) continue;
      const d = Math.hypot(c.x - cx, c.y - cy);
      if (d < bestDist) {
        bestDist = d;
        bestX = c.x;
        bestY = c.y;
      }
    }
    return { x: bestX, y: bestY };
  };

  const segmentHitsRect = (x1: number, y1: number, x2: number, y2: number, rect: Rect | null) => {
    if (!rect) return false;
    let start = 0;
    let end = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const clip = (p: number, q: number) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > end) return false;
        if (r > start) start = r;
      } else {
        if (r < start) return false;
        if (r < end) end = r;
      }
      return true;
    };
    return clip(-dx, x1 - rect.left)
      && clip(dx, rect.right - x1)
      && clip(-dy, y1 - rect.top)
      && clip(dy, rect.bottom - y1)
      && end >= start;
  };

  const segmentHitsCoreSafe = (x1: number, y1: number, x2: number, y2: number) => segmentHitsRect(x1, y1, x2, y2, coreSafeRect);

  const pickRoamWaypoint = (
    self: CreatureController,
    opponent: CreatureController | null,
  ): { x: number; y: number } => {
    const marginX = Math.min(95, worldWidth * 0.11);
    const bandTop = Math.min(worldHeight * 0.25, 88);
    const bandBottom = Math.max(bandTop + 60, worldHeight - 76);
    const scale = viewWidth < 1024 ? 0.74 : 1;
    const hx = Math.cos(self.angle);
    const hy = Math.sin(self.angle);

    let bestX = 0;
    let bestY = 0;
    let bestScore = Number.NEGATIVE_INFINITY;

    const scoreCandidate = (cx: number, cy: number, starBonus: number) => {
      if (isInsideSafe(cx, cy, 38)) return;
      const dx = cx - self.x;
      const dy = cy - self.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 110 * scale || dist > 860 * scale) return;

      const forwardDot = (dx * hx + dy * hy) / dist;
      if (forwardDot < -0.35) return;

      let score = starBonus + forwardDot * 1.35 - Math.abs(dist - 360 * scale) / (360 * scale);
      if (opponent) {
        const oppDist = Math.hypot(cx - opponent.x, cy - opponent.y);
        if (oppDist < 290 * scale) score -= 4.5;
        else if (oppDist < 420 * scale) score -= 2.2 * (1 - (oppDist - 290 * scale) / (130 * scale));
        else if (oppDist <= 900 * scale) score += 1.25;

        const oppTarget = opponent.getFinalTarget();
        if (oppTarget) {
          const targetGap = Math.hypot(cx - oppTarget.x, cy - oppTarget.y);
          if (targetGap < 310 * scale) score -= 2.8 * (1 - targetGap / (310 * scale));
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    };

    const container = getParticleContainer() as QueryContainer | null;
    if (container && !container.destroyed && container.particles.quadTree && Math.random() > 0.25) {
      const pixelRatio = Math.max(1, container.retina.pixelRatio || 1);
      const stars = container.particles.quadTree.queryRectangle(
        { x: marginX * pixelRatio, y: 60 * pixelRatio },
        {
          width: Math.max(100, (viewWidth - marginX * 2) * pixelRatio),
          height: Math.max(100, (viewHeight - 120) * pixelRatio),
        },
      );
      const step = Math.max(1, Math.floor(stars.length / 22));
      for (let i = 0; i < stars.length; i += step) {
        const p = stars[i];
        if (p.destroyed || p.spawning || primaryInteraction.isConsuming(p.id) || rivalInteraction.isConsuming(p.id)) continue;
        const px = (p.position.x + p.offset.x) / pixelRatio;
        const py = (p.position.y + p.offset.y) / pixelRatio;
        if (px < marginX || px > worldWidth - marginX || py < bandTop || py > bandBottom) continue;
        scoreCandidate(px, py, 0.75);
      }
    }

    for (let attempt = 0; attempt < 18; attempt += 1) {
      const tx = marginX + Math.random() * Math.max(40, worldWidth - marginX * 2);
      const ty = bandTop + Math.random() * Math.max(60, bandBottom - bandTop);
      scoreCandidate(tx, ty, Math.random() * 0.45);
    }

    if (bestScore > Number.NEGATIVE_INFINITY) {
      return { x: bestX, y: bestY };
    }
    return clampOutsideSafe(worldWidth * 0.76, viewHeight * 0.5, 85);
  };

  const pickFarSanctuary = (self: CreatureController, opponent: CreatureController | null): { x: number; y: number } => {
    const marginX = Math.min(115, worldWidth * 0.14);
    const marginY = Math.min(105, worldHeight * 0.16);
    const goRight = opponent ? opponent.x < worldWidth * 0.5 : self.x < worldWidth * 0.5;
    const goLower = opponent ? opponent.y < worldHeight * 0.52 : self.y < worldHeight * 0.5;
    const targetX = goRight ? worldWidth - marginX : marginX;
    const targetY = goLower ? Math.max(marginY, worldHeight - marginY) : marginY;
    return clampOutsideSafe(targetX, targetY, 85);
  };

  const pickPerimeterWaypoint = (isPrimary: boolean, self: CreatureController, scale: number): { x: number; y: number } => {
    const padX = Math.min(92, worldWidth * 0.09);
    const topY = Math.min(78, worldHeight * 0.14);
    const botY = Math.max(topY + 80, worldHeight - 72);
    const corners = [
      { x: padX, y: topY },
      { x: Math.max(padX + 80, worldWidth - padX), y: topY },
      { x: Math.max(padX + 80, worldWidth - padX), y: botY },
      { x: padX, y: botY },
    ];
    let idx = isPrimary ? primaryPerimeterCorner : rivalPerimeterCorner;
    const cur = corners[idx];
    if (Math.hypot(cur.x - self.x, cur.y - self.y) < 105 * scale) {
      idx = (idx + 1) % 4;
      if (isPrimary) {
        primaryPerimeterCorner = idx;
      } else {
        rivalPerimeterCorner = idx === primaryPerimeterCorner ? (idx + 2) % 4 : idx;
      }
    }
    const target = corners[isPrimary ? primaryPerimeterCorner : rivalPerimeterCorner];
    return {
      x: Math.max(40, Math.min(worldWidth - 40, target.x + (Math.random() - 0.5) * 32 * scale)),
      y: Math.max(48, Math.min(worldHeight - 48, target.y + (Math.random() - 0.5) * 26 * scale)),
    };
  };

  const setBrainPhase = (brain: CreatureBrain, state: BrainState, duration: number) => {
    brain.state = state;
    brain.stateTimer = duration;
    brain.stateDuration = duration;
  };

  const triggerEnrageRoar = (brain: CreatureBrain) => {
    brain.roarWaveTimer = 0;
    setBrainPhase(brain, 'enrage_roar', 0.95);
  };

  const startSpecial = (
    brain: CreatureBrain,
    self: CreatureController,
    opponent: CreatureController | null,
    scale: number,
  ) => {
    brain.echoTimer = 0;
    brain.quakeDetonated = false;
    brain.spinDir = Math.random() < 0.5 ? 1 : -1;
    brain.stamina = Math.max(0, brain.stamina - 0.34);
    const dist = opponent ? Math.hypot(opponent.x - self.x, opponent.y - self.y) : 300 * scale;

    if (self.kind === 'behemoth') {
      if (opponent && dist < 190 * scale && Math.random() < 0.75) {
        setBrainPhase(brain, 'quake_windup', 0.46);
      } else {
        setBrainPhase(brain, 'ram_windup', 0.62);
      }
      return;
    }

    if (self.kind === 'fenghuang') {
      if (opponent && dist < 195 * scale && Math.random() < 0.55) {
        setBrainPhase(brain, 'quake_windup', 0.44);
      } else {
        setBrainPhase(brain, 'ram_windup', 0.54);
      }
      return;
    }

    if (self.kind === 'kyuubi') {
      if (opponent && ((dist > 205 * scale && Math.random() < 0.65) || Math.random() < 0.35)) {
        setBrainPhase(brain, 'beam_windup', 0.62);
      } else {
        setBrainPhase(brain, 'lunge_windup', 0.44);
      }
      return;
    }

    if (isShenlongKind(self.kind)) {
      if (opponent && dist > 235 * scale && Math.random() < 0.35) {
        setBrainPhase(brain, 'beam_windup', 0.62);
      } else {
        setBrainPhase(brain, 'lunge_windup', 0.45);
      }
      return;
    }

    if (opponent && ((dist > 220 * scale && Math.random() < 0.72) || Math.random() < 0.35)) {
      setBrainPhase(brain, 'beam_windup', 0.68);
    } else {
      setBrainPhase(brain, 'lunge_windup', 0.48);
    }
  };

  const applyTerritorialAvoidance = (
    brain: CreatureBrain,
    self: CreatureController,
    opponent: CreatureController,
    dt: number,
    scale: number,
  ) => {
    const mid = opponent.getBodyPoint(0.38);
    const dHead = Math.hypot(self.x - opponent.x, self.y - opponent.y);
    const dMid = Math.hypot(self.x - mid.x, self.y - mid.y);
    const nearX = dHead <= dMid ? opponent.x : mid.x;
    const nearY = dHead <= dMid ? opponent.y : mid.y;
    const dist = Math.min(dHead, dMid);
    const comfort = (brain.state === 'recover' ? 380 : 310) * scale;
    if (dist >= comfort) return;

    const urgency = 1 - dist / comfort;
    self.steerAwayFrom(nearX, nearY, (brain.state === 'recover' ? 3.1 : 2.2) * urgency, dt);
    if (brain.state === 'roam' && brain.stateTimer < 2.2 && (self.getTargetDistance() < 180 * scale || urgency > 0.45)) {
      const wp = pickRoamWaypoint(self, opponent);
      self.setTarget(wp.x, wp.y);
      brain.stateTimer = 2.6 + Math.random() * 1.2;
    }
  };

  const lockDashTarget = (
    brain: CreatureBrain,
    self: CreatureController,
    aimX: number,
    aimY: number,
    scale: number,
  ) => {
    const dx = aimX - self.x;
    const dy = aimY - self.y;
    const len = Math.hypot(dx, dy) || 1;
    const overshoot = 95 * scale;
    brain.dashTargetX = Math.max(45, Math.min(worldWidth - 45, aimX + (dx / len) * overshoot));
    brain.dashTargetY = Math.max(55, Math.min(worldHeight - 55, aimY + (dy / len) * overshoot));
  };

  const enterTiredRetreat = (brain: CreatureBrain, self: CreatureController, opponent: CreatureController | null) => {
    brain.enraged = false;
    brain.rage = 0;
    const sanc = pickFarSanctuary(self, opponent);
    brain.sanctuaryX = sanc.x;
    brain.sanctuaryY = sanc.y;
    self.setTarget(sanc.x, sanc.y);
    setBrainPhase(brain, 'retreat_tired', 3.0);
  };

  const updateBrain = (
    brain: CreatureBrain,
    isPrimary: boolean,
    self: CreatureController,
    opponent: CreatureController | null,
    opponentBrain: CreatureBrain | null,
    opponentActive: boolean,
    dt: number,
  ) => {
    const scale = viewWidth < 1024 ? 0.74 : 1;
    brain.clock += dt;
    brain.tauntCooldown = Math.max(0, brain.tauntCooldown - dt);

    // Enrage timer & stamina management
    if (brain.enraged) {
      brain.enrageTimer -= dt;
      brain.stamina = Math.max(0, brain.stamina - 0.045 * dt);
      if (brain.enrageTimer <= 0) {
        brain.enraged = false;
      }
    }

    // Default creature posture flags (overridden in specialized states below)
    self.jawOverride = -1;
    self.isDashActive = false;
    self.coilBoost = brain.enraged ? 1.35 : 1.0;
    self.breathRateMultiplier = brain.enraged ? 1.45 : 1.0;
    self.energyScale = brain.enraged ? 1.32 : 1.0;
    self.recoilDrag = 5.5;

    if (brain.state === 'retreating') {
      self.chargeAmount = Math.max(0, self.chargeAmount - dt * 2.2);
      self.update(dt, 1.3);
      return;
    }

    const activeOpponent = opponent && opponentActive ? opponent : null;
    const oppResting = Boolean(
      opponentBrain && (opponentBrain.state === 'retreat_tired' || opponentBrain.state === 'resting'),
    );
    const aimPoint = activeOpponent
      ? {
        x: Math.max(50, Math.min(worldWidth - 50, activeOpponent.x + Math.cos(activeOpponent.angle) * 28 * scale)),
        y: Math.max(55, Math.min(worldHeight - 55, activeOpponent.y + Math.sin(activeOpponent.angle) * 28 * scale)),
      }
      : { x: brain.lureX, y: brain.lureY };

    // Soft world boundary guard
    const edgePadX = 55 * scale;
    const edgePadY = 65 * scale;
    if (
      !isAttackOrMotionLocked(brain.state)
      && !brain.pendingEntryTaunt
      && (self.x < edgePadX || self.x > worldWidth - edgePadX || self.y < edgePadY || self.y > worldHeight - edgePadY)
    ) {
      const inward = clampOutsideSafe(worldWidth * 0.65, viewHeight * 0.5, 110);
      self.setTarget(inward.x, inward.y);
      brain.stateTimer = Math.max(brain.stateTimer, 1.2);
    }

    // --- Knockback Stun (launched flying after decisive hit) ---
    if (brain.state === 'knockback_stun') {
      brain.stateTimer -= dt;
      self.recoilDrag = 2.1;
      self.jawOverride = 0.85;
      self.chargeAmount = Math.max(0, self.chargeAmount - dt * 1.5);
      self.spinHeading(Math.sin(brain.clock * 26) * 4.5, dt);
      self.update(dt, 0.10, 0);

      brain.echoTimer -= dt;
      if (self.getRecoilSpeed() > 120 * scale && brain.echoTimer <= 0) {
        brain.echoTimer = 0.07;
        const rv = self.getRecoilVelocity();
        specialFx.spawnSkidSparks(self, rv.vx, rv.vy);
      }

      if (brain.stateTimer <= 0) {
        if (brain.stamina < 0.22) {
          enterTiredRetreat(brain, self, activeOpponent);
        } else if (brain.rage >= 0.75 && !brain.enraged) {
          triggerEnrageRoar(brain);
        } else {
          setBrainPhase(brain, 'recover', 2.5);
        }
      }
      return;
    }

    // --- Enrage Roar (furious reaction before counter-attack) ---
    if (brain.state === 'enrage_roar') {
      brain.stateTimer -= dt;
      self.jawOverride = 1.0;
      self.chargeAmount = 1.0;
      self.energyScale = 1.35;
      self.coilBoost = 1.8;
      self.spinHeading(Math.sin(brain.clock * 34) * 5.5, dt);
      self.update(dt, 0.05, 0);

      brain.roarWaveTimer -= dt;
      if (brain.roarWaveTimer <= 0) {
        brain.roarWaveTimer = 0.30;
        specialFx.spawnRoarWave(self);
      }

      if (brain.stateTimer <= 0) {
        brain.enraged = true;
        brain.enrageTimer = 9.0;
        brain.rage = 0;
        if (activeOpponent && !oppResting && !segmentHitsCoreSafe(self.x, self.y, activeOpponent.x, activeOpponent.y)) {
          startSpecial(brain, self, activeOpponent, scale);
        } else {
          setBrainPhase(brain, 'roam', 0.4);
        }
      }
      return;
    }

    // --- Provocation / Taunt ---
    if (brain.state === 'taunt') {
      brain.stateTimer -= dt;
      self.chargeAmount = 0.35;
      if (activeOpponent) {
        self.setTarget(activeOpponent.x, activeOpponent.y, true);
      }
      if (self.kind === 'behemoth') {
        self.jawOverride = 0.72;
        self.spinHeading(Math.sin(brain.clock * 11) * 3.2, dt);
        self.update(dt, 0.08, 0.9);
        brain.echoTimer -= dt;
        if (brain.echoTimer <= 0) {
          brain.echoTimer = 0.25;
          specialFx.spawnEmberVent(self, true);
        }
      } else {
        self.coilBoost = 2.3;
        self.jawOverride = Math.sin(brain.clock * 16) > 0 ? 0.98 : 0.08;
        self.update(dt, 0.12, 1.4);
      }

      if (brain.stateTimer <= 0) {
        brain.tauntCooldown = 11.0;
        if (opponentBrain && activeOpponent && !oppResting) {
          opponentBrain.rage = Math.min(1, opponentBrain.rage + 0.55);
          if (opponentBrain.rage >= 0.80 && !opponentBrain.enraged && opponentBrain.state === 'roam') {
            triggerEnrageRoar(opponentBrain);
          }
        }
        setBrainPhase(brain, 'roam', 0.5);
      }
      return;
    }

    // --- Exhausted Retreat across sections ---
    if (brain.state === 'retreat_tired') {
      brain.stateTimer -= dt;
      self.energyScale = 0.52;
      self.breathRateMultiplier = 2.2;
      self.chargeAmount = 0;
      self.setTarget(brain.sanctuaryX, brain.sanctuaryY);
      self.update(dt, 1.28);

      if (Math.hypot(brain.sanctuaryX - self.x, brain.sanctuaryY - self.y) < 110 * scale || brain.stateTimer <= 0) {
        brain.echoTimer = 0;
        setBrainPhase(brain, 'resting', 4.2);
      }
      return;
    }

    // --- Resting / Panting (cooling steam & dimmed core until stamina refills) ---
    if (brain.state === 'resting') {
      brain.stateTimer -= dt;
      brain.stamina = Math.min(1, brain.stamina + 0.24 * dt);
      self.energyScale = 0.40;
      self.breathRateMultiplier = 2.6;
      self.chargeAmount = 0;
      self.jawOverride = 0.30 + 0.18 * Math.sin(brain.clock * 5.6);
      self.update(dt, 0.20, 0.6);

      brain.echoTimer -= dt;
      if (brain.echoTimer <= 0) {
        brain.echoTimer = 0.22;
        specialFx.spawnExhaustionSteam(self);
      }

      if (brain.stateTimer <= 0 || brain.stamina >= 0.99) {
        brain.stamina = 1.0;
        setBrainPhase(brain, 'roam', 0.3);
      }
      return;
    }

    // --- Background Click Lure ---
    if (brain.state === 'lure') {
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(0.55, self.chargeAmount + dt * 2.2);
      self.setTarget(brain.lureX, brain.lureY);
      self.update(dt, 1.18);
      if (Math.hypot(brain.lureX - self.x, brain.lureY - self.y) < 60 * scale || brain.stateTimer <= 0) {
        setBrainPhase(brain, 'roam', 0.25);
      }
      return;
    }

    // --- Roam ---
    if (brain.state === 'roam') {
      brain.stamina = Math.min(1, brain.stamina + 0.025 * dt);
      self.chargeAmount = Math.max(0, self.chargeAmount - dt * 2.2);

      if (brain.stamina < 0.22) {
        enterTiredRetreat(brain, self, activeOpponent);
        return;
      }

      // Opening taunt right after rival ascends from below into the viewport
      if (brain.pendingEntryTaunt && self.y < viewHeight - 90 * scale) {
        brain.pendingEntryTaunt = false;
        if (getAmbientMode() || isShenlongKind(self.kind)) {
          setBrainPhase(brain, 'roam', 0.4);
          return;
        }
        brain.echoTimer = 0;
        setBrainPhase(brain, 'taunt', 1.4);
        return;
      }

      const isYinYangPair = Boolean(
        activeOpponent && isShenlongKind(self.kind) && isShenlongKind(activeOpponent.kind),
      );

      // Calm ambient perimeter mode for Projects / Skills / Contact tabs
      if (getAmbientMode() && !(isYinYangPair && getTaijiLocked() && taijiLureBreakTimer <= 0)) {
        self.chargeAmount = Math.max(0, self.chargeAmount - dt * 2.5);
        brain.stateTimer -= dt;
        if (brain.stateTimer <= 0 || self.getTargetDistance() < 95 * scale) {
          const wp = pickPerimeterWaypoint(isPrimary, self, scale);
          self.setTarget(wp.x, wp.y);
          brain.stateTimer = 3.2 + Math.random() * 1.4;
        }
        self.update(dt, 0.54);
        return;
      }

      if (isYinYangPair && activeOpponent && !brain.pendingEntryTaunt && !oppResting) {
        if (getTaijiLocked() && taijiLureBreakTimer <= 0) {
          const orbitAngle = taijiPhase + (isPrimary ? 0 : Math.PI);
          const orbitRadius = Math.max(118 * scale, Math.min(worldHeight * 0.24, 158 * scale));
          const orbitTarget = clampOutsideSafe(
            smoothTaijiCx + Math.cos(orbitAngle) * orbitRadius,
            smoothTaijiCy + Math.sin(orbitAngle) * orbitRadius,
            52,
          );
          self.setTarget(orbitTarget.x, orbitTarget.y);
          self.update(dt, 0.82 * taijiSpinBoost);
          return;
        }

        const orbitRadius = 215 * scale;
        const orbitAngle = taijiPhase + (isPrimary ? 0 : Math.PI);
        const orbitTarget = clampOutsideSafe(
          smoothTaijiCx + Math.cos(orbitAngle) * orbitRadius,
          smoothTaijiCy + Math.sin(orbitAngle) * orbitRadius,
          55,
        );
        self.setTarget(orbitTarget.x, orbitTarget.y);

        if (!getAmbientMode() && duelExchangeCooldown <= 0 && isPrimary === nextAttackerIsPrimary) {
          nextAttackerIsPrimary = !nextAttackerIsPrimary;
          duelExchangeCooldown = 5.4 + Math.random() * 2.0;
          if (!segmentHitsCoreSafe(self.x, self.y, activeOpponent.x, activeOpponent.y)) {
            startSpecial(brain, self, activeOpponent, scale);
            self.update(dt, 0.3);
            return;
          }
        }

        const speedBoost = brain.enraged ? 1.2 : 1.0;
        self.update(dt, 0.84 * speedBoost);
        return;
      }

      brain.stateTimer -= dt;
      if (brain.stateTimer <= 0 || (!brain.pendingEntryTaunt && self.getTargetDistance() < 85 * scale)) {
        const wp = pickRoamWaypoint(self, activeOpponent);
        self.setTarget(wp.x, wp.y);
        brain.stateTimer = 2.8 + Math.random() * 1.4;
      }

      if (activeOpponent && !brain.pendingEntryTaunt && !getAmbientMode()) {
        applyTerritorialAvoidance(brain, self, activeOpponent, dt, scale);
        const distToOpp = Math.hypot(activeOpponent.x - self.x, activeOpponent.y - self.y);

        if (oppResting) {
          // Respect tired opponent: optionally taunt proudly once, never attack
          if (brain.tauntCooldown <= 0 && distToOpp > 260 * scale && distToOpp < 760 * scale && Math.random() < 0.5) {
            brain.echoTimer = 0;
            setBrainPhase(brain, 'taunt', 1.45);
            return;
          }
        } else {
          // Occasional mid-range provocation while waiting for next exchange
          if (
            brain.tauntCooldown <= 0
            && duelExchangeCooldown > 1.2
            && duelExchangeCooldown < 4.2
            && distToOpp > 350 * scale
            && distToOpp < 720 * scale
            && !segmentHitsCoreSafe(self.x, self.y, activeOpponent.x, activeOpponent.y)
          ) {
            brain.echoTimer = 0;
            setBrainPhase(brain, 'taunt', 1.55);
            return;
          }

          if (duelExchangeCooldown <= 0 && isPrimary === nextAttackerIsPrimary) {
            nextAttackerIsPrimary = !nextAttackerIsPrimary;
            duelExchangeCooldown = (brain.enraged ? 4.2 : 5.8) + Math.random() * 2.2;
            brain.orbitDir = Math.random() < 0.5 ? 1 : -1;

            if (
              distToOpp >= 160 * scale
              && distToOpp <= 560 * scale
              && !segmentHitsCoreSafe(self.x, self.y, activeOpponent.x, activeOpponent.y)
            ) {
              startSpecial(brain, self, activeOpponent, scale);
              self.update(dt, 0.3);
              return;
            }
            setBrainPhase(brain, 'stalk', 1.3);
          }
        }
      }

      const speedBoost = brain.enraged ? 1.22 : 1.0;
      const rhythm = ((self.kind === 'behemoth' ? 0.64 : 0.70) + 0.14 * Math.sin(brain.clock * 0.75)) * speedBoost;
      self.update(dt, rhythm);
      return;
    }

    // --- Stalk ---
    if (brain.state === 'stalk') {
      if (!activeOpponent || oppResting) {
        setBrainPhase(brain, 'roam', 0.2);
        self.update(dt, 0.72);
        return;
      }
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(0.45, self.chargeAmount + dt * 1.8);
      const orbitAngle = Math.atan2(self.y - activeOpponent.y, self.x - activeOpponent.x) + brain.orbitDir * 0.9;
      const orbitPt = clampOutsideSafe(
        activeOpponent.x + Math.cos(orbitAngle) * 330 * scale,
        activeOpponent.y + Math.sin(orbitAngle) * 330 * scale,
        75,
      );
      self.setTarget(orbitPt.x, orbitPt.y);
      applyTerritorialAvoidance(brain, self, activeOpponent, dt, scale);
      self.update(dt, brain.enraged ? 1.08 : 0.90);

      if (brain.stateTimer <= 0) {
        if (!segmentHitsCoreSafe(self.x, self.y, activeOpponent.x, activeOpponent.y)) {
          startSpecial(brain, self, activeOpponent, scale);
        } else {
          setBrainPhase(brain, 'roam', 0.4);
          duelExchangeCooldown = Math.max(duelExchangeCooldown, 2.2);
        }
      }
      return;
    }

    // --- Leviathan Special 1: Astral Plasma Rail-Beam ---
    if (brain.state === 'beam_windup') {
      if (!activeOpponent) {
        setBrainPhase(brain, 'roam', 0.2);
        self.update(dt, 0.7);
        return;
      }
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(1, self.chargeAmount + dt * 2.5);
      self.jawOverride = 1.0;
      self.setTarget(activeOpponent.x, activeOpponent.y, true);
      self.update(dt, 0.20, 2.0);
      if (brain.stateTimer <= 0) {
        brain.echoTimer = 0;
        setBrainPhase(brain, 'beam_fire', 0.62);
      }
      return;
    }

    if (brain.state === 'beam_fire') {
      brain.stateTimer -= dt;
      self.chargeAmount = 1.0;
      self.jawOverride = 1.0;
      if (activeOpponent) {
        self.setTarget(activeOpponent.x, activeOpponent.y, true);
      }
      self.update(dt, 0.14, 0.52);

      const hitResult = specialFx.applyPlasmaBeamPhysics(self, activeOpponent, dt, scale);
      brain.echoTimer -= dt;
      if (hitResult.hit && brain.echoTimer <= 0) {
        brain.echoTimer = 0.11;
        if (opponentBrain) opponentBrain.rage = Math.min(1, opponentBrain.rage + 0.16);
        clashBursts.push({
          x: hitResult.hitX,
          y: hitResult.hitY,
          angle: self.angle + Math.PI,
          age: 0,
          duration: 0.26,
          tier: 'strike',
          primaryColor: getActorFxColors(self.kind).bright,
        });
      }

      if (brain.stateTimer <= 0) {
        if (brain.stamina < 0.22) enterTiredRetreat(brain, self, activeOpponent);
        else setBrainPhase(brain, 'recover', 2.5);
      }
      return;
    }

    // --- Leviathan Special 2: Phantom Warp-Lunge ---
    if (brain.state === 'lunge_windup') {
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(1, self.chargeAmount + dt * 3.0);
      self.jawOverride = 0.85;
      self.setTarget(aimPoint.x, aimPoint.y, true);
      self.update(dt, 0.18, 2.5);
      if (brain.stateTimer <= 0) {
        brain.echoTimer = 0;
        lockDashTarget(brain, self, aimPoint.x, aimPoint.y, scale);
        self.setBurstSpeed(2.65);
        specialFx.recordLungeEcho(self);
        if (isShenlongKind(self.kind) && activeOpponent && isShenlongKind(activeOpponent.kind)) {
          specialFx.spawnEclipseNova((self.x + activeOpponent.x) * 0.5, (self.y + activeOpponent.y) * 0.5, self.effScale);
        }
        setBrainPhase(brain, 'lunge_dash', 0.56);
      }
      return;
    }

    if (brain.state === 'lunge_dash') {
      brain.stateTimer -= dt;
      self.chargeAmount = 1.0;
      self.jawOverride = 1.0;
      self.isDashActive = true;
      self.setTarget(brain.dashTargetX, brain.dashTargetY, true);
      self.update(dt, 2.65, 0.35);

      brain.echoTimer -= dt;
      if (brain.echoTimer <= 0) {
        brain.echoTimer = 0.055;
        specialFx.recordLungeEcho(self);
      }

      const reachedTarget = Math.hypot(brain.dashTargetX - self.x, brain.dashTargetY - self.y) < 55 * scale;
      if (brain.stateTimer <= 0 || reachedTarget || self.x < 24 || self.x > worldWidth - 24 || self.y < 30 || self.y > worldHeight - 30) {
        if (brain.stamina < 0.22) enterTiredRetreat(brain, self, activeOpponent);
        else setBrainPhase(brain, 'recover', 2.5);
      }
      return;
    }

    // --- Behemoth Special 1: Molten Siege-Ram Charge ---
    if (brain.state === 'ram_windup') {
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(1, self.chargeAmount + dt * 2.5);
      self.jawOverride = 0.9;
      self.setTarget(aimPoint.x, aimPoint.y, true);
      self.update(dt, 0.12, 2.3);

      brain.echoTimer -= dt;
      if (brain.echoTimer <= 0) {
        brain.echoTimer = 0.09;
        specialFx.spawnEmberVent(self, true);
      }

      if (brain.stateTimer <= 0) {
        brain.echoTimer = 0;
        lockDashTarget(brain, self, aimPoint.x, aimPoint.y, scale);
        self.setBurstSpeed(2.6);
        setBrainPhase(brain, 'ram_dash', 0.72);
      }
      return;
    }

    if (brain.state === 'ram_dash') {
      brain.stateTimer -= dt;
      self.chargeAmount = 1.0;
      self.jawOverride = 0.95;
      self.isDashActive = true;
      self.setTarget(brain.dashTargetX, brain.dashTargetY, true);
      self.update(dt, 2.6, 0.35);

      brain.echoTimer -= dt;
      if (brain.echoTimer <= 0) {
        brain.echoTimer = 0.06;
        specialFx.spawnEmberVent(self, false);
      }

      const reachedTarget = Math.hypot(brain.dashTargetX - self.x, brain.dashTargetY - self.y) < 60 * scale;
      if (brain.stateTimer <= 0 || reachedTarget || self.x < 24 || self.x > worldWidth - 24 || self.y < 30 || self.y > worldHeight - 30) {
        if (brain.stamina < 0.22) enterTiredRetreat(brain, self, activeOpponent);
        else setBrainPhase(brain, 'recover', 2.5);
      }
      return;
    }

    // --- Behemoth Special 2: Tectonic Mace Quake ---
    if (brain.state === 'quake_windup') {
      brain.stateTimer -= dt;
      self.chargeAmount = Math.min(1, self.chargeAmount + dt * 3.0);
      self.jawOverride = 0.85;
      self.update(dt, 0.08, 0.2);
      if (brain.stateTimer <= 0) {
        brain.quakeDetonated = false;
        setBrainPhase(brain, 'quake_slam', 0.48);
      }
      return;
    }

    if (brain.state === 'quake_slam') {
      brain.stateTimer -= dt;
      self.chargeAmount = 1.0;
      self.jawOverride = 1.0;
      self.spinHeading(brain.spinDir * 12.2, dt);
      self.update(dt, 0.15, 0);

      const progress = 1 - Math.max(0, brain.stateTimer) / Math.max(0.01, brain.stateDuration);
      if (progress >= 0.35 && !brain.quakeDetonated) {
        brain.quakeDetonated = true;
        const quakeResult = specialFx.detonateTectonicQuake(self, activeOpponent, scale);
        if (quakeResult.hit && activeOpponent && opponentBrain) {
          const rx = Math.cos(quakeResult.angle);
          const ry = Math.sin(quakeResult.angle);
          activeOpponent.applyClashRecoil(rx * 560 * scale, ry * 560 * scale);
          opponentBrain.rage = Math.min(1, opponentBrain.rage + 0.58);
          opponentBrain.stamina = Math.max(0, opponentBrain.stamina - 0.18);
          opponentBrain.echoTimer = 0;
          setBrainPhase(opponentBrain, 'knockback_stun', 1.05);
          clashBursts.push({
            x: quakeResult.hitX,
            y: quakeResult.hitY,
            angle: quakeResult.angle,
            age: 0,
            duration: 0.45,
            tier: 'clash',
            primaryColor: getActorFxColors(self.kind).primary,
            secondaryColor: getActorFxColors(activeOpponent.kind).primary,
          });
        }
      }

      if (brain.stateTimer <= 0) {
        if (brain.stamina < 0.22) enterTiredRetreat(brain, self, activeOpponent);
        else setBrainPhase(brain, 'recover', 2.5);
      }
      return;
    }

    // 'recover': wide peel-off back to opposite arena side
    brain.stateTimer -= dt;
    self.chargeAmount = Math.max(0, self.chargeAmount - dt * 2.4);
    let tailWhipTurn = 1;
    if (activeOpponent) {
      const distToOpp = Math.hypot(activeOpponent.x - self.x, activeOpponent.y - self.y);
      if (brain.stateTimer > 2.05 && distToOpp < 155 * scale) {
        tailWhipTurn = 1.22;
      }
      if (brain.stateTimer > 2.2 || self.getTargetDistance() < 95 * scale) {
        const awayAngle = Math.atan2(self.y - activeOpponent.y, self.x - activeOpponent.x) + brain.orbitDir * 0.55;
        const peelPt = clampOutsideSafe(
          activeOpponent.x + Math.cos(awayAngle) * 430 * scale,
          activeOpponent.y + Math.sin(awayAngle) * 430 * scale,
          75,
        );
        self.setTarget(peelPt.x, peelPt.y);
      }
      applyTerritorialAvoidance(brain, self, activeOpponent, dt, scale);
    }
    self.update(dt, tailWhipTurn > 1 ? 1.15 : 1.12, tailWhipTurn);
    if (brain.stateTimer <= 0) {
      if (brain.stamina < 0.22) enterTiredRetreat(brain, self, activeOpponent);
      else setBrainPhase(brain, 'roam', 0.25);
    }
  };

  const spawnRival = () => {
    if (!primary || viewWidth <= 0 || viewHeight <= 0) return;

    const fromLeft = primary.x > worldWidth * 0.5;
    const spawnX = Math.max(120, Math.min(worldWidth - 120, worldWidth * (fromLeft ? 0.30 : 0.74)));
    const spawnY = viewHeight + 220;
    const entryAngle = -Math.PI * 0.5 + (fromLeft ? 0.16 : -0.16);

    rival = new CreatureController(worldWidth, worldHeight, viewWidth, getDarkMode(), getRivalKind(), {
      x: spawnX,
      y: spawnY,
      angle: entryAngle,
    });
    rival.setSafeRect(safeRect);

    rivalBrain.state = 'roam';
    rivalBrain.stateTimer = 2.0;
    rivalBrain.stateDuration = 2.0;
    rivalBrain.stamina = 1.0;
    rivalBrain.rage = 0;
    rivalBrain.enraged = false;
    rivalBrain.enrageTimer = 0;
    rivalBrain.tauntCooldown = 0.8;
    rivalBrain.pendingEntryTaunt = !isShenlongKind(getRivalKind());
    rivalBrain.orbitDir = -1;

    clashCooldown = 0.8;
    strikeCooldown = 0.3;
    scrapeCooldown = 0.2;
    duelExchangeCooldown = 2.8;
    nextAttackerIsPrimary = false;

    const entryY = Math.max(105, Math.min(viewHeight - 105, viewHeight * 0.60));
    rival.setTarget(spawnX, entryY);
  };

  const dismissRival = () => {
    if (!rival) return;
    rivalBrain.pendingEntryTaunt = false;
    rivalBrain.state = 'retreating';
    rival.chargeAmount = 0;
    const diveY = viewHeight + 340;
    rival.setTarget(rival.x, diveY, true);
  };

  const refreshWorldMetrics = () => {
    const canvas = canvasRef.value;
    if (!canvas) return;
    viewWidth = canvas.clientWidth || window.innerWidth;
    viewHeight = canvas.clientHeight || window.innerHeight;
    worldWidth = viewWidth;
    worldHeight = viewHeight;
    primary?.setWorldBounds(worldWidth, worldHeight, viewWidth);
    rival?.setWorldBounds(worldWidth, worldHeight, viewWidth);
  };

  const updateSafeZone = () => {
    const canvasRect = canvasRef.value?.getBoundingClientRect();
    const safeElement = getSafeZone();
    if (!canvasRect || !safeElement || canvasRect.width <= 0) {
      safeRect = null;
      coreSafeRect = null;
      primary?.setSafeRect(null);
      rival?.setSafeRect(null);
      return;
    }

    const safeBounds = safeElement.getBoundingClientRect();
    if (safeBounds.width <= 0 || safeBounds.height <= 0) {
      safeRect = null;
      coreSafeRect = null;
      primary?.setSafeRect(null);
      rival?.setSafeRect(null);
      return;
    }

    const left = safeBounds.left - canvasRect.left;
    const top = safeBounds.top - canvasRect.top;
    const right = safeBounds.right - canvasRect.left;
    const bottom = safeBounds.bottom - canvasRect.top;

    const padding = (canvasRect.width < 1024 ? 38 : 50) * (canvasRect.width < 1024 ? 0.74 : 1);
    safeRect = {
      left: Math.max(0, left - padding),
      top: Math.max(0, top - padding),
      right: Math.min(worldWidth, right + padding),
      bottom: Math.min(worldHeight, bottom + padding),
    };
    const corePadding = (canvasRect.width < 1024 ? 8 : 12) * (canvasRect.width < 1024 ? 0.74 : 1);
    coreSafeRect = {
      left: Math.max(0, left - corePadding),
      top: Math.max(0, top - corePadding),
      right: Math.min(worldWidth, right + corePadding),
      bottom: Math.min(worldHeight, bottom + corePadding),
    };
    primary?.setSafeRect(safeRect);
    rival?.setSafeRect(safeRect);
  };

  const resolveFullBodyCollision = (dt: number) => {
    if (!primary || !rival || rivalBrain.state === 'retreating') return;

    const a = primary;
    const b = rival;
    const scale = viewWidth < 1024 ? 0.74 : 1;
    const invDt = dt > 0.0005 ? 1 / dt : 60;
    const totalMass = a.mass + b.mass;
    const shareA = b.mass / totalMass;
    const shareB = 1 - shareA;

    const headRadA = (a.kind === 'behemoth' ? 20 : 18) * a.effScale;
    const headRadB = (b.kind === 'behemoth' ? 20 : 18) * b.effScale;

    let headClashed = false;
    let headClashX = 0;
    let headClashY = 0;
    let headClashNx = 1;
    let headClashNy = 0;

    let bestStrikeSpeed = 0;
    let bestStrikeAttacker: CreatureController | null = null;
    let bestStrikeDefender: CreatureController | null = null;
    let bestStrikeSeg = -1;
    let bestStrikeX = 0;
    let bestStrikeY = 0;
    let bestStrikeNx = 0;
    let bestStrikeNy = 0;
    let bestStrikePower = 1;
    let bestStrikeColor = '#38bdf8';
    let bestStrikeChargeHit = false;

    let bestScrapeSpeed = 0;
    let bestScrapeIdxA = 0;
    let bestScrapeIdxB = 0;
    let bestScrapeX = 0;
    let bestScrapeY = 0;
    let bestScrapeNx = 0;
    let bestScrapeNy = 0;

    for (let pass = 0; pass < 2; pass += 1) {
      // A. Head-to-Head
      {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = headRadA + headRadB;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const pen = (minDist - dist) * 0.65;
          a.displaceHead(-nx * pen * shareA, -ny * pen * shareA, 0, 0);
          b.displaceHead(nx * pen * shareB, ny * pen * shareB, 0, 0);
          if (pass === 0) {
            headClashed = true;
            headClashX = (a.x + b.x) * 0.5;
            headClashY = (a.y + b.y) * 0.5;
            headClashNx = nx;
            headClashNy = ny;
          }
        }
      }

      // B. Head-to-Spine
      {
        const ahx = Math.cos(a.angle);
        const ahy = Math.sin(a.angle);
        for (let j = 0; j < b.stationCount; j += 1) {
          const minDist = headRadA + b.worldRadius[j];
          const dx = b.worldX[j] - a.x;
          const dy = b.worldY[j] - a.y;
          if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const pen = (minDist - dist) * 0.65;
          const cross = ahx * ny - ahy * nx;
          const steerSign = cross >= 0 ? -1 : 1;
          const steer = Math.min(0.11, pen * 0.004);
          a.displaceHead(-nx * pen * shareA, -ny * pen * shareA, steerSign, steer);
          b.displaceSegment(j, nx * pen * shareB, ny * pen * shareB);
        }

        const bhx = Math.cos(b.angle);
        const bhy = Math.sin(b.angle);
        for (let i = 0; i < a.stationCount; i += 1) {
          const minDist = headRadB + a.worldRadius[i];
          const dx = a.worldX[i] - b.x;
          const dy = a.worldY[i] - b.y;
          if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const pen = (minDist - dist) * 0.65;
          const cross = bhx * ny - bhy * nx;
          const steerSign = cross >= 0 ? -1 : 1;
          const steer = Math.min(0.11, pen * 0.004);
          b.displaceHead(-nx * pen * shareB, -ny * pen * shareB, steerSign, steer);
          a.displaceSegment(i, nx * pen * shareA, ny * pen * shareA);
        }
      }

      // C. Spine-to-Spine
      for (let i = 0; i < a.stationCount; i += 1) {
        const ax = a.worldX[i];
        const ay = a.worldY[i];
        const ar = a.worldRadius[i];
        for (let j = 0; j < b.stationCount; j += 1) {
          const minDist = ar + b.worldRadius[j];
          const dx = b.worldX[j] - ax;
          const dy = b.worldY[j] - ay;
          if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const pen = (minDist - dist) * 0.52;
          a.displaceSegment(i, -nx * pen * shareA, -ny * pen * shareA);
          b.displaceSegment(j, nx * pen * shareB, ny * pen * shareB);

          if (pass === 0) {
            const avx = (a.worldX[i] - a.prevWorldX[i]) * invDt;
            const avy = (a.worldY[i] - a.prevWorldY[i]) * invDt;
            const bvx = (b.worldX[j] - b.prevWorldX[j]) * invDt;
            const bvy = (b.worldY[j] - b.prevWorldY[j]) * invDt;
            const relSpeed = Math.hypot(avx - bvx, avy - bvy);
            if (relSpeed > bestScrapeSpeed) {
              bestScrapeSpeed = relSpeed;
              bestScrapeIdxA = i;
              bestScrapeIdxB = j;
              bestScrapeX = (ax + b.worldX[j]) * 0.5;
              bestScrapeY = (ay + b.worldY[j]) * 0.5;
              bestScrapeNx = nx;
              bestScrapeNy = ny;
            }
          }
        }
      }

      // D. Weapon & Leg Extremities vs Opponent Head & Spine
      const checkWeapons = (
        attacker: CreatureController,
        defender: CreatureController,
        shareDef: number,
      ) => {
        for (let w = 0; w < attacker.weaponCount; w += 1) {
          const node = attacker.weapons[w];
          const wSpeed = Math.hypot(node.vx, node.vy);

          {
            const defHeadRad = (defender.kind === 'behemoth' ? 20 : 18) * defender.effScale;
            const minDist = node.radius + defHeadRad;
            const dx = defender.x - node.x;
            const dy = defender.y - node.y;
            if (Math.abs(dx) < minDist && Math.abs(dy) < minDist) {
              const distSq = dx * dx + dy * dy;
              if (distSq < minDist * minDist) {
                const dist = Math.sqrt(distSq) || 0.001;
                const nx = dx / dist;
                const ny = dy / dist;
                const pen = (minDist - dist) * 0.45;
                defender.displaceHead(nx * pen * shareDef, ny * pen * shareDef, 0, 0);

                if (pass === 0) {
                  const defVx = (defender.worldX[0] - defender.prevWorldX[0]) * invDt;
                  const defVy = (defender.worldY[0] - defender.prevWorldY[0]) * invDt;
                  const closing = (node.vx - defVx) * nx + (node.vy - defVy) * ny;
                  const relSpeed = Math.max(closing, Math.hypot(node.vx - defVx, node.vy - defVy) * 0.7);
                  if (relSpeed > bestStrikeSpeed) {
                    bestStrikeSpeed = relSpeed;
                    bestStrikeAttacker = attacker;
                    bestStrikeDefender = defender;
                    bestStrikeSeg = 0;
                    bestStrikeX = (node.x + defender.x) * 0.5;
                    bestStrikeY = (node.y + defender.y) * 0.5;
                    bestStrikeNx = nx;
                    bestStrikeNy = ny;
                    bestStrikePower = node.power;
                    bestStrikeColor = node.color;
                    bestStrikeChargeHit = attacker.isDashActive && node.isHead;
                  }
                }
              }
            }
          }

          for (let j = 0; j < defender.stationCount; j += 1) {
            const minDist = node.radius + defender.worldRadius[j];
            const dx = defender.worldX[j] - node.x;
            const dy = defender.worldY[j] - node.y;
            if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
            const distSq = dx * dx + dy * dy;
            if (distSq >= minDist * minDist) continue;

            const dist = Math.sqrt(distSq) || 0.001;
            const nx = dx / dist;
            const ny = dy / dist;
            const pen = (minDist - dist) * 0.45;
            defender.displaceSegment(j, nx * pen * shareDef, ny * pen * shareDef);

            if (pass === 0 && wSpeed > 40 * scale) {
              const defVx = (defender.worldX[j] - defender.prevWorldX[j]) * invDt;
              const defVy = (defender.worldY[j] - defender.prevWorldY[j]) * invDt;
              const relSpeed = Math.hypot(node.vx - defVx, node.vy - defVy);
              if (relSpeed > bestStrikeSpeed) {
                bestStrikeSpeed = relSpeed;
                bestStrikeAttacker = attacker;
                bestStrikeDefender = defender;
                bestStrikeSeg = j;
                bestStrikeX = (node.x + defender.worldX[j]) * 0.5;
                bestStrikeY = (node.y + defender.worldY[j]) * 0.5;
                bestStrikeNx = nx;
                bestStrikeNy = ny;
                bestStrikePower = node.power;
                bestStrikeColor = node.color;
                bestStrikeChargeHit = attacker.isDashActive && node.isHead && j < Math.round(defender.stationCount * 0.35);
              }
            }
          }
        }
      };

      checkWeapons(a, b, shareB);
      checkWeapons(b, a, shareA);
    }

    a.reconcileIKConstraints();
    b.reconcileIKConstraints();

    // Tier 1: Heavy Titan Clash -> huge knockback launch + knockback_stun -> enrage reaction
    if (clashCooldown <= 0 && (headClashed || (bestStrikeChargeHit && bestStrikeSpeed > 135 * scale))) {
      const cx = headClashed ? headClashX : bestStrikeX;
      const cy = headClashed ? headClashY : bestStrikeY;
      const nx = headClashed ? headClashNx : (bestStrikeAttacker === a ? bestStrikeNx : -bestStrikeNx);
      const ny = headClashed ? headClashNy : (bestStrikeAttacker === a ? bestStrikeNy : -bestStrikeNy);
      const tx = -ny;
      const ty = nx;

      const dashByA = a.isDashActive;
      const dashByB = b.isDashActive;
      const launchA = (dashByB ? 620 : 480) * scale;
      const launchB = (dashByA ? 640 : 500) * scale;

      a.applyClashRecoil((-nx * 0.84 + tx * 0.48) * launchA, (-ny * 0.84 + ty * 0.48) * launchA);
      b.applyClashRecoil((nx * 0.84 - tx * 0.48) * launchB, (ny * 0.84 - ty * 0.48) * launchB);
      if (bestStrikeSeg > 0 && bestStrikeDefender) {
        bestStrikeDefender.applySpineImpulse(bestStrikeSeg, nx * 280 * scale, ny * 280 * scale, 5);
      }

      clashBursts.push({
        x: cx,
        y: cy,
        angle: Math.atan2(ny, nx),
        age: 0,
        duration: 0.52,
        tier: 'clash',
        primaryColor: getActorFxColors(a.kind).primary,
        secondaryColor: getActorFxColors(b.kind).primary,
      });

      clashCooldown = 2.6;
      strikeCooldown = 0.9;
      scrapeCooldown = 0.7;
      a.isDashActive = false;
      b.isDashActive = false;
      primaryBrain.orbitDir = primaryBrain.orbitDir === 1 ? -1 : 1;
      rivalBrain.orbitDir = rivalBrain.orbitDir === 1 ? -1 : 1;

      if (dashByA && !dashByB) {
        rivalBrain.rage = Math.min(1, rivalBrain.rage + 0.65);
        rivalBrain.stamina = Math.max(0, rivalBrain.stamina - 0.22);
        rivalBrain.echoTimer = 0;
        setBrainPhase(rivalBrain, 'knockback_stun', 1.05);
        setBrainPhase(primaryBrain, 'recover', 2.5);
      } else if (dashByB && !dashByA) {
        primaryBrain.rage = Math.min(1, primaryBrain.rage + 0.65);
        primaryBrain.stamina = Math.max(0, primaryBrain.stamina - 0.22);
        primaryBrain.echoTimer = 0;
        setBrainPhase(primaryBrain, 'knockback_stun', 1.05);
        setBrainPhase(rivalBrain, 'recover', 2.5);
      } else {
        primaryBrain.rage = Math.min(1, primaryBrain.rage + 0.55);
        rivalBrain.rage = Math.min(1, rivalBrain.rage + 0.55);
        primaryBrain.stamina = Math.max(0, primaryBrain.stamina - 0.18);
        rivalBrain.stamina = Math.max(0, rivalBrain.stamina - 0.18);
        primaryBrain.echoTimer = 0;
        rivalBrain.echoTimer = 0;
        setBrainPhase(primaryBrain, 'knockback_stun', 0.95);
        setBrainPhase(rivalBrain, 'knockback_stun', 0.95);
      }
      return;
    }

    // Tier 2: Tail-Mace / Halberd / Claw / Horn Strike -> localized dent or stun launch on heavy dash hit
    if (strikeCooldown <= 0 && bestStrikeDefender && bestStrikeAttacker && bestStrikeSpeed > 130 * scale) {
      const shareDef = bestStrikeDefender === a ? shareA : shareB;
      const defBrain = bestStrikeDefender === a ? primaryBrain : rivalBrain;
      const attBrain = bestStrikeAttacker === a ? primaryBrain : rivalBrain;
      const impulseMag = Math.min(320, bestStrikeSpeed * 0.95) * bestStrikePower * shareDef;

      if (bestStrikeAttacker.isDashActive) {
        bestStrikeDefender.applyClashRecoil(bestStrikeNx * 540 * scale, bestStrikeNy * 540 * scale);
        bestStrikeDefender.applySpineImpulse(bestStrikeSeg, bestStrikeNx * impulseMag * 1.4, bestStrikeNy * impulseMag * 1.4, 5);
        defBrain.rage = Math.min(1, defBrain.rage + 0.6);
        defBrain.stamina = Math.max(0, defBrain.stamina - 0.2);
        defBrain.echoTimer = 0;
        setBrainPhase(defBrain, 'knockback_stun', 1.0);
        bestStrikeAttacker.isDashActive = false;
        setBrainPhase(attBrain, 'recover', 2.5);
      } else {
        if (bestStrikeSeg === 0) {
          bestStrikeDefender.applyClashRecoil(bestStrikeNx * impulseMag * 0.85, bestStrikeNy * impulseMag * 0.85);
        } else {
          bestStrikeDefender.applySpineImpulse(bestStrikeSeg, bestStrikeNx * impulseMag, bestStrikeNy * impulseMag, 5);
        }
        defBrain.rage = Math.min(1, defBrain.rage + 0.22);
      }

      clashBursts.push({
        x: bestStrikeX,
        y: bestStrikeY,
        angle: Math.atan2(bestStrikeNy, bestStrikeNx),
        age: 0,
        duration: 0.34,
        tier: 'strike',
        primaryColor: bestStrikeColor,
      });

      strikeCooldown = 0.75;
      return;
    }

    // Tier 3: Fast Rib-to-Rib Armor Scrape
    if (scrapeCooldown <= 0 && bestScrapeSpeed > 235 * scale) {
      a.applySpineImpulse(bestScrapeIdxA, -bestScrapeNx * 65 * shareA * scale, -bestScrapeNy * 65 * shareA * scale, 3);
      b.applySpineImpulse(bestScrapeIdxB, bestScrapeNx * 65 * shareB * scale, bestScrapeNy * 65 * shareB * scale, 3);

      clashBursts.push({
        x: bestScrapeX,
        y: bestScrapeY,
        angle: Math.atan2(bestScrapeNy, bestScrapeNx),
        age: 0,
        duration: 0.22,
        tier: 'scrape',
        primaryColor: '#e2e8f0',
      });

      scrapeCooldown = 0.60;
    }
  };

  const drawEffects = (ctx: CanvasRenderingContext2D) => {
    for (let i = 0; i < lureRipples.length; i += 1) {
      const ripple = lureRipples[i];
      const p = ripple.age / ripple.duration;
      const fade = Math.max(0, 1 - p);
      ctx.save();
      ctx.globalAlpha = fade * 0.55;
      ctx.strokeStyle = ripple.color;
      ctx.lineWidth = 1.4 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, 6 + p * 36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < clashBursts.length; i += 1) {
      const burst = clashBursts[i];
      const p = burst.age / burst.duration;
      const fade = Math.max(0, 1 - p);

      ctx.save();
      ctx.lineCap = 'round';

      if (burst.tier === 'clash') {
        const radius = 10 + p * 56;
        const colA = burst.primaryColor;
        const colB = burst.secondaryColor ?? '#fb923c';
        ctx.globalAlpha = fade * 0.85;
        ctx.strokeStyle = colA;
        ctx.lineWidth = 2.4 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.arc(burst.x, burst.y, radius, burst.angle + 0.55, burst.angle + Math.PI * 1.45);
        ctx.stroke();

        ctx.strokeStyle = colB;
        ctx.beginPath();
        ctx.arc(burst.x, burst.y, radius * 0.92, burst.angle - Math.PI * 0.45, burst.angle + 0.45);
        ctx.stroke();

        ctx.globalAlpha = fade;
        for (let s = 0; s < SPARK_DIRECTIONS.length; s += 1) {
          const a = burst.angle + SPARK_DIRECTIONS[s];
          const inner = 8 + p * 28;
          const outer = inner + 14 * (1 - p * 0.4);
          ctx.strokeStyle = s % 2 === 0 ? colA : colB;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(burst.x + Math.cos(a) * inner, burst.y + Math.sin(a) * inner);
          ctx.lineTo(burst.x + Math.cos(a) * outer, burst.y + Math.sin(a) * outer);
          ctx.stroke();
        }
      } else if (burst.tier === 'strike') {
        const radius = 6 + p * 30;
        ctx.globalAlpha = fade * 0.82;
        ctx.strokeStyle = burst.primaryColor;
        ctx.lineWidth = 1.8 * (1 - p * 0.45);
        ctx.beginPath();
        ctx.arc(burst.x, burst.y, radius, burst.angle - 0.85, burst.angle + 0.85);
        ctx.stroke();

        ctx.globalAlpha = fade;
        for (let s = 0; s < 7; s += 1) {
          const spread = (s - 3) * 0.34;
          const a = burst.angle + spread;
          const inner = 4 + p * 18;
          const outer = inner + 9 * (1 - p * 0.35);
          ctx.strokeStyle = s % 2 === 0 ? burst.primaryColor : '#f8fafc';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(burst.x + Math.cos(a) * inner, burst.y + Math.sin(a) * inner);
          ctx.lineTo(burst.x + Math.cos(a) * outer, burst.y + Math.sin(a) * outer);
          ctx.stroke();
        }
      } else {
        ctx.globalAlpha = fade * 0.8;
        for (let s = 0; s < 4; s += 1) {
          const a = burst.angle + Math.PI * 0.5 + (s - 1.5) * 0.55;
          const inner = 3 + p * 10;
          const outer = inner + 5 * (1 - p * 0.4);
          ctx.strokeStyle = s % 2 === 0 ? '#7dd3fc' : '#fdba74';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(burst.x + Math.cos(a) * inner, burst.y + Math.sin(a) * inner);
          ctx.lineTo(burst.x + Math.cos(a) * outer, burst.y + Math.sin(a) * outer);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  };

  const drawOnce = () => {
    if (!context || !canvasRef.value || !primary || viewWidth <= 0 || viewHeight <= 0) return;
    const dark = getDarkMode();
    const bgHex = getBgHex();
    const lineHex = getLineHex();

    context.clearRect(0, 0, viewWidth, viewHeight);
    primaryInteraction.draw(context, dark, bgHex, lineHex);
    if (rival) rivalInteraction.draw(context, dark, bgHex, lineHex);

    specialFx.drawUnderCreatures(context);
    if (rival) rival.draw(context);
    primary.draw(context);

    const rivalActive = rival && rivalBrain.state !== 'retreating' ? rival : null;
    if (rival && isSpecialOverlayState(rivalBrain.state)) {
      const p = 1 - Math.max(0, rivalBrain.stateTimer) / Math.max(0.01, rivalBrain.stateDuration);
      specialFx.drawActorSpecialOverlay(context, rival, primary, rivalBrain.state, p, rivalBrain.clock);
    }
    if (isSpecialOverlayState(primaryBrain.state)) {
      const p = 1 - Math.max(0, primaryBrain.stateTimer) / Math.max(0.01, primaryBrain.stateDuration);
      specialFx.drawActorSpecialOverlay(context, primary, rivalActive, primaryBrain.state, p, primaryBrain.clock);
    }

    drawEffects(context);
  };

  const stopFrame = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  };

  const animate = (time: number) => {
    frame = 0;
    if (!enabled || !primary || !context || !canvasRef.value || document.hidden) return;
    const dt = lastTime ? Math.min(0.032, (time - lastTime) / 1000) : 1 / 60;
    lastTime = time;

    const scale = viewWidth < 1024 ? 0.74 : 1;
    const ambient = getAmbientMode();
    const rivalActive = Boolean(rival && rivalBrain.state !== 'retreating');
    const isYinYangPair = Boolean(
      rivalActive && rival && isShenlongKind(primary.kind) && isShenlongKind(rival.kind),
    );

    if (ambient) {
      for (const b of [primaryBrain, rivalBrain]) {
        if (isSpecialOverlayState(b.state) || b.state === 'knockback_stun' || b.state === 'stalk') {
          b.state = 'roam';
          b.stateTimer = 0.4;
          b.stateDuration = 0.4;
        }
      }
      primary.chargeAmount = Math.max(0, primary.chargeAmount - dt * 2.5);
      if (rival) rival.chargeAmount = Math.max(0, rival.chargeAmount - dt * 2.5);
    }

    if (isYinYangPair && rival) {
      taijiLureBreakTimer = Math.max(0, taijiLureBreakTimer - dt);
      taijiSpinBoost += (1 - taijiSpinBoost) * (1 - Math.exp(-dt * 2.2));
      taijiPhase += dt * (getTaijiLocked() && taijiLureBreakTimer <= 0 ? 1.15 * taijiSpinBoost : 1.22);

      const driftX = Math.cos(taijiPhase * 0.27) * 26 * scale;
      const driftY = Math.sin(taijiPhase * 0.39) * 20 * scale;
      const targetCx = ambient
        ? worldWidth * 0.76 + driftX * 0.5
        : safeRect
          ? Math.min(worldWidth - 185 * scale, Math.max(safeRect.right + 180 * scale, worldWidth * 0.71)) + driftX
          : worldWidth * 0.50 + driftX;
      const targetCy = (ambient ? worldHeight * 0.52 : worldHeight * 0.50) + driftY;

      if (!taijiCenterSeeded) {
        smoothTaijiCx = targetCx;
        smoothTaijiCy = targetCy;
        taijiCenterSeeded = true;
      } else {
        const followCenter = 1 - Math.exp(-dt * 4.5);
        smoothTaijiCx += (targetCx - smoothTaijiCx) * followCenter;
        smoothTaijiCy += (targetCy - smoothTaijiCy) * followCenter;
      }
    }

    clashCooldown = Math.max(0, clashCooldown - dt);
    strikeCooldown = Math.max(0, strikeCooldown - dt);
    scrapeCooldown = Math.max(0, scrapeCooldown - dt);

    const anySpecial = isAttackOrMotionLocked(primaryBrain.state)
      || (rival ? isAttackOrMotionLocked(rivalBrain.state) : false);
    if (rivalActive && !anySpecial && !ambient) {
      duelExchangeCooldown = Math.max(0, duelExchangeCooldown - dt);
    }

    updateBrain(primaryBrain, true, primary, rival, rival ? rivalBrain : null, rivalActive, dt);

    if (rival) {
      updateBrain(rivalBrain, false, rival, primary, primaryBrain, true, dt);
      if (
        rivalBrain.state === 'retreating'
        && (rival.y > viewHeight + 280 || rival.x < -280 || rival.x > worldWidth + 280)
      ) {
        rival = null;
        rivalInteraction.clear();
      }
    }

    if (rival && rivalBrain.state !== 'retreating' && !ambient && !isYinYangPair) {
      resolveFullBodyCollision(dt);
    }

    const container = getParticleContainer();
    const pFrame = primary.getViewportInteractionFrame(0, viewHeight);
    primaryInteraction.update(
      container,
      pFrame.frame,
      time,
      enabled && pFrame.visible,
      rival ? rivalInteraction : null,
    );
    primary.setExternalJawTarget(primaryInteraction.jawTarget);

    if (rival) {
      const rFrame = rival.getViewportInteractionFrame(0, viewHeight);
      rivalInteraction.update(
        container,
        rFrame.frame,
        time,
        enabled && rFrame.visible,
        primaryInteraction,
      );
      rival.setExternalJawTarget(rivalInteraction.jawTarget);
    }

    for (let i = clashBursts.length - 1; i >= 0; i -= 1) {
      clashBursts[i].age += dt;
      if (clashBursts[i].age >= clashBursts[i].duration) {
        clashBursts.splice(i, 1);
      }
    }

    for (let i = lureRipples.length - 1; i >= 0; i -= 1) {
      lureRipples[i].age += dt;
      if (lureRipples[i].age >= lureRipples[i].duration) {
        lureRipples.splice(i, 1);
      }
    }

    specialFx.update(dt);

    drawOnce();
    frame = requestAnimationFrame(animate);
  };

  const wake = () => {
    if (!frame && enabled && !document.hidden) frame = requestAnimationFrame(animate);
  };

  const resize = () => {
    const canvas = canvasRef.value;
    if (!canvas || !enabled) return;
    refreshWorldMetrics();
    if (viewWidth <= 0 || viewHeight <= 0) return;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.4);
    const pixelWidth = Math.round(viewWidth * pixelRatio);
    const pixelHeight = Math.round(viewHeight * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight || !primary) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      if (!primary) {
        primary = new CreatureController(worldWidth, worldHeight, viewWidth, getDarkMode(), getGuardianKind());
        updateSafeZone();
        setBrainPhase(primaryBrain, 'roam', 3.0);
        const initialWp = pickRoamWaypoint(primary, null);
        primary.setTarget(initialWp.x, initialWp.y);
        if (getDuelMode()) spawnRival();
        else rival = null;
      } else {
        updateSafeZone();
      }
      drawOnce();
    } else if (primary) {
      primary.setDarkMode(getDarkMode());
      rival?.setDarkMode(getDarkMode());
      updateSafeZone();
      drawOnce();
    }
  };

  const triggerLure = (brain: CreatureBrain, creature: CreatureController, x: number, y: number) => {
    if (brain.state === 'retreating' || brain.state === 'knockback_stun' || brain.state === 'enrage_roar') return;
    brain.lureX = x;
    brain.lureY = y;
    setBrainPhase(brain, 'lure', 2.6);
    creature.setTarget(x, y);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!enabled || !primary || !canvasRef.value || event.button !== 0) return;
    const targetEl = event.target as Element | null;
    if (targetEl?.closest('a, button, nav, header, footer, input, textarea, select, [role="button"], [role="tab"]')) return;

    const bounds = canvasRef.value.getBoundingClientRect();
    const cx = event.clientX - bounds.left;
    const cy = event.clientY - bounds.top;
    if (cx < 0 || cy < 0 || cx > bounds.width || cy > bounds.height) return;

    if (isInsideSafe(cx, cy, 24)) return;

    lureRipples.push({
      x: cx,
      y: cy,
      age: 0,
      duration: 0.55,
      color: getActorFxColors(getGuardianKind()).primary,
    });

    const isYinYangPair = Boolean(
      rival && rivalBrain.state !== 'retreating'
      && isShenlongKind(primary.kind) && isShenlongKind(rival.kind),
    );

    if (isYinYangPair && rival && getTaijiLocked()) {
      const scale = viewWidth < 1024 ? 0.74 : 1;
      const orbitRadius = Math.max(118 * scale, Math.min(worldHeight * 0.24, 158 * scale));
      if (Math.hypot(cx - smoothTaijiCx, cy - smoothTaijiCy) < orbitRadius * 1.15) {
        specialFx.spawnEclipseNova(smoothTaijiCx, smoothTaijiCy, primary.effScale);
        taijiSpinBoost = 1.9;
      } else {
        taijiLureBreakTimer = 3.5;
        triggerLure(primaryBrain, primary, cx, cy);
        triggerLure(rivalBrain, rival, Math.max(40, cx - 36 * scale), Math.min(worldHeight - 40, cy + 36 * scale));
      }
      wake();
      return;
    }

    if (!rival && !getAmbientMode() && Math.hypot(cx - primary.x, cy - primary.y) > 185 && primaryBrain.state === 'roam') {
      primaryBrain.lureX = cx;
      primaryBrain.lureY = cy;
      primaryBrain.echoTimer = 0;
      if (primary.kind === 'behemoth' || primary.kind === 'fenghuang') setBrainPhase(primaryBrain, 'ram_windup', 0.52);
      else setBrainPhase(primaryBrain, 'lunge_windup', 0.42);
    } else {
      triggerLure(primaryBrain, primary, cx, cy);
      if (rival && rivalBrain.state !== 'retreating' && Math.hypot(cx - rival.x, cy - rival.y) < 420) {
        triggerLure(rivalBrain, rival, cx, cy);
      }
    }
    wake();
  };

  const onVisibilityChange = () => {
    if (document.hidden) stopFrame();
    else wake();
  };

  const setEnabled = (next: boolean) => {
    const canvas = canvasRef.value;
    if (!canvas) return;
    const display = next ? 'block' : 'none';
    if (enabled === next) {
      canvas.style.display = display;
      return;
    }
    enabled = next;
    canvas.style.display = display;
    if (enabled) {
      resize();
      window.addEventListener('pointerdown', onPointerDown, { passive: true });
      wake();
    } else {
      stopFrame();
      primaryInteraction.clear();
      rivalInteraction.clear();
      rival = null;
      clashBursts.length = 0;
      lureRipples.length = 0;
      specialFx.clear();
      window.removeEventListener('pointerdown', onPointerDown);
      context?.clearRect(0, 0, viewWidth || canvas.clientWidth, viewHeight || canvas.clientHeight);
    }
  };

  watch(getSafeZone, () => {
    void nextTick(() => {
      updateSafeZone();
    });
  });

  watch(getDarkMode, (isDark) => {
    primary?.setDarkMode(isDark);
    rival?.setDarkMode(isDark);
    drawOnce();
  });

  watch(getTaijiLocked, (locked) => {
    if (!locked) {
      taijiLureBreakTimer = 0;
    }
  });

  watch([getGuardianKind, getRivalKind], ([nextGuardian, nextRival]) => {
    taijiCenterSeeded = false;
    taijiLureBreakTimer = 0;
    primary?.morphKind(nextGuardian);
    if (primary) {
      primary.jawOverride = -1;
      primary.isDashActive = false;
      primaryBrain.stamina = 1.0;
      primaryBrain.rage = 0;
      primaryBrain.enraged = false;
      setBrainPhase(primaryBrain, 'roam', 0.25);
    }
    if (rival && getDuelMode()) {
      rival.morphKind(nextRival);
      rival.jawOverride = -1;
      rival.isDashActive = false;
      rivalBrain.stamina = 1.0;
      rivalBrain.rage = 0;
      rivalBrain.enraged = false;
      setBrainPhase(rivalBrain, 'roam', 0.25);
    }
    specialFx.clear();
    drawOnce();
  });

  watch(getDuelMode, (duelActive) => {
    if (!enabled) return;
    if (duelActive) {
      if (!rival || rivalBrain.state === 'retreating') spawnRival();
      wake();
    } else if (rival) {
      dismissRival();
      wake();
    }
  });

  onMounted(() => {
    const canvas = canvasRef.value;
    if (!canvas) return;
    context = canvas.getContext('2d', { alpha: true });
    if (!context) return;

    capabilityQuery = window.matchMedia('(min-width: 640px)');
    onCapabilityChange = () => {
      setEnabled(capabilityQuery!.matches);
      if (enabled) wake();
    };
    capabilityQuery.addEventListener('change', onCapabilityChange);

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    onCapabilityChange();
    resize();
  });

  onBeforeUnmount(() => {
    stopFrame();
    primaryInteraction.clear();
    rivalInteraction.clear();
    clashBursts.length = 0;
    lureRipples.length = 0;
    specialFx.clear();
    resizeObserver?.disconnect();
    if (onCapabilityChange) {
      capabilityQuery?.removeEventListener('change', onCapabilityChange);
    }
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pointerdown', onPointerDown);
  });
}
