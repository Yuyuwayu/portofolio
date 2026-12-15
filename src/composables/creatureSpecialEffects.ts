import type { CreatureKind } from '../data/themes';

export type SpecialState =
  | 'beam_windup'
  | 'beam_fire'
  | 'lunge_windup'
  | 'lunge_dash'
  | 'ram_windup'
  | 'ram_dash'
  | 'quake_windup'
  | 'quake_slam'
  | 'enrage_roar'
  | 'taunt'
  | 'knockback_stun'
  | 'resting';

export interface SpecialActor {
  kind: CreatureKind;
  x: number;
  y: number;
  angle: number;
  effScale: number;
  stationCount: number;
  worldX: Float32Array;
  worldY: Float32Array;
  worldRadius: Float32Array;
  applyClashRecoil(vx: number, vy: number): void;
  applySpineImpulse(centerIndex: number, vx: number, vy: number, spread?: number): void;
}

export interface FxPalette {
  primary: string;
  bright: string;
  core: string;
  steam: string;
}

export const getActorFxColors = (kind: CreatureKind): FxPalette => {
  switch (kind) {
    case 'behemoth':
      return { primary: '#fb923c', bright: '#fde68a', core: '#fff7ed', steam: 'rgba(253, 186, 116, 0.48)' };
    case 'shenlong_yang':
      return { primary: '#e2e8f0', bright: '#fde68a', core: '#ffffff', steam: 'rgba(226, 232, 240, 0.48)' };
    case 'shenlong_yin':
      return { primary: '#2dd4bf', bright: '#99f6e4', core: '#f0fdfa', steam: 'rgba(153, 246, 228, 0.48)' };
    case 'fenghuang':
      return { primary: '#f59e0b', bright: '#ef4444', core: '#fef3c7', steam: 'rgba(253, 224, 71, 0.48)' };
    case 'kyuubi':
      return { primary: '#c084fc', bright: '#e879f9', core: '#fdf4ff', steam: 'rgba(233, 213, 255, 0.48)' };
    default:
      return { primary: '#38bdf8', bright: '#7dd3fc', core: '#f0f9ff', steam: 'rgba(186, 230, 253, 0.45)' };
  }
};

interface PhantomEcho {
  x: number;
  y: number;
  angle: number;
  ptsX: Float32Array;
  ptsY: Float32Array;
  count: number;
  effScale: number;
  age: number;
  duration: number;
  color: string;
  brightColor: string;
}

interface SeismicWave {
  x: number;
  y: number;
  maxRadius: number;
  age: number;
  duration: number;
  seed: number;
  color: string;
  brightColor: string;
  coreColor: string;
}

interface EmberTrail {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  color: string;
}

interface RoarWave {
  x: number;
  y: number;
  maxRadius: number;
  age: number;
  duration: number;
  color: string;
  seed: number;
}

interface SteamWisp {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  duration: number;
  color: string;
}

interface BeamHitResult {
  hit: boolean;
  hitDist: number;
  hitSeg: number;
  hitX: number;
  hitY: number;
}

const ECHO_SAMPLE_COUNT = 16;

export class SpecialEffectsManager {
  private readonly echoes: PhantomEcho[] = [];
  private readonly seismicWaves: SeismicWave[] = [];
  private readonly emberTrails: EmberTrail[] = [];
  private readonly roarWaves: RoarWave[] = [];
  private readonly steamWisps: SteamWisp[] = [];

  clear() {
    this.echoes.length = 0;
    this.seismicWaves.length = 0;
    this.emberTrails.length = 0;
    this.roarWaves.length = 0;
    this.steamWisps.length = 0;
  }

  spawnEclipseNova(x: number, y: number, effScale: number) {
    this.roarWaves.push({
      x,
      y,
      maxRadius: 175 * effScale,
      age: 0,
      duration: 0.65,
      color: '#fde68a',
      seed: Math.random() * Math.PI * 2,
    });
    this.roarWaves.push({
      x,
      y,
      maxRadius: 135 * effScale,
      age: 0,
      duration: 0.52,
      color: '#2dd4bf',
      seed: Math.random() * Math.PI * 2,
    });
  }

  update(dt: number) {
    for (let i = this.echoes.length - 1; i >= 0; i -= 1) {
      this.echoes[i].age += dt;
      if (this.echoes[i].age >= this.echoes[i].duration) {
        this.echoes.splice(i, 1);
      }
    }
    for (let i = this.seismicWaves.length - 1; i >= 0; i -= 1) {
      this.seismicWaves[i].age += dt;
      if (this.seismicWaves[i].age >= this.seismicWaves[i].duration) {
        this.seismicWaves.splice(i, 1);
      }
    }
    for (let i = this.emberTrails.length - 1; i >= 0; i -= 1) {
      const ember = this.emberTrails[i];
      ember.age += dt;
      ember.x += ember.vx * dt;
      ember.y += ember.vy * dt;
      ember.vx *= Math.exp(-dt * 4);
      ember.vy *= Math.exp(-dt * 4);
      if (ember.age >= ember.duration) {
        this.emberTrails.splice(i, 1);
      }
    }
    for (let i = this.roarWaves.length - 1; i >= 0; i -= 1) {
      this.roarWaves[i].age += dt;
      if (this.roarWaves[i].age >= this.roarWaves[i].duration) {
        this.roarWaves.splice(i, 1);
      }
    }
    for (let i = this.steamWisps.length - 1; i >= 0; i -= 1) {
      const wisp = this.steamWisps[i];
      wisp.age += dt;
      wisp.x += wisp.vx * dt;
      wisp.y += wisp.vy * dt;
      wisp.radius += 12 * dt;
      if (wisp.age >= wisp.duration) {
        this.steamWisps.splice(i, 1);
      }
    }
  }

  recordLungeEcho(actor: SpecialActor) {
    const ptsX = new Float32Array(ECHO_SAMPLE_COUNT);
    const ptsY = new Float32Array(ECHO_SAMPLE_COUNT);
    const last = Math.max(1, actor.stationCount - 1);
    for (let i = 0; i < ECHO_SAMPLE_COUNT; i += 1) {
      const idx = Math.round((i / (ECHO_SAMPLE_COUNT - 1)) * last);
      ptsX[i] = actor.worldX[idx];
      ptsY[i] = actor.worldY[idx];
    }
    const fx = getActorFxColors(actor.kind);
    this.echoes.push({
      x: actor.x,
      y: actor.y,
      angle: actor.angle,
      ptsX,
      ptsY,
      count: ECHO_SAMPLE_COUNT,
      effScale: actor.effScale,
      age: 0,
      duration: 0.28,
      color: fx.primary,
      brightColor: fx.bright,
    });
  }

  spawnEmberVent(actor: SpecialActor, isWindup: boolean) {
    const eff = actor.effScale;
    const fx = getActorFxColors(actor.kind);
    const bx = Math.cos(actor.angle);
    const by = Math.sin(actor.angle);
    const nx = -by;
    const ny = bx;
    const sIdx = Math.min(actor.stationCount - 1, Math.round(actor.stationCount * (isWindup ? 0.22 : 0.45)));
    const sx = actor.worldX[sIdx];
    const sy = actor.worldY[sIdx];

    for (const side of [-1, 1]) {
      const jitter = (Math.random() - 0.5) * 35 * eff;
      const spread = isWindup ? 105 : 75;
      this.emberTrails.push({
        x: sx + nx * side * (isWindup ? 26 : 38) * eff,
        y: sy + ny * side * (isWindup ? 26 : 38) * eff,
        vx: -bx * (isWindup ? 140 : 110) * eff + nx * side * spread * eff + jitter,
        vy: -by * (isWindup ? 140 : 110) * eff + ny * side * spread * eff + jitter,
        age: 0,
        duration: 0.28,
        color: Math.random() < 0.5 ? fx.primary : fx.bright,
      });
    }
  }

  spawnRoarWave(actor: SpecialActor) {
    const eff = actor.effScale;
    const fx = getActorFxColors(actor.kind);
    this.roarWaves.push({
      x: actor.x + Math.cos(actor.angle) * 20 * eff,
      y: actor.y + Math.sin(actor.angle) * 20 * eff,
      maxRadius: 155 * eff,
      age: 0,
      duration: 0.62,
      color: fx.primary,
      seed: Math.random() * Math.PI * 2,
    });
  }

  spawnExhaustionSteam(actor: SpecialActor) {
    const eff = actor.effScale;
    const fx = getActorFxColors(actor.kind);
    for (const ratio of [0.20, 0.34]) {
      const idx = Math.min(actor.stationCount - 1, Math.round(actor.stationCount * ratio));
      this.steamWisps.push({
        x: actor.worldX[idx] + (Math.random() - 0.5) * 22 * eff,
        y: actor.worldY[idx] + (Math.random() - 0.5) * 14 * eff,
        vx: (Math.random() - 0.5) * 18 * eff,
        vy: -38 * eff,
        radius: 6 * eff,
        age: 0,
        duration: 0.85,
        color: fx.steam,
      });
    }
  }

  spawnSkidSparks(actor: SpecialActor, vx: number, vy: number) {
    const speed = Math.hypot(vx, vy) || 1;
    const eff = actor.effScale;
    const fx = getActorFxColors(actor.kind);
    for (let k = 0; k < 2; k += 1) {
      const idx = k === 0 ? Math.round(actor.stationCount * 0.2) : Math.round(actor.stationCount * 0.55);
      const safeIdx = Math.min(actor.stationCount - 1, idx);
      this.emberTrails.push({
        x: actor.worldX[safeIdx] + (Math.random() - 0.5) * 16 * eff,
        y: actor.worldY[safeIdx] + (Math.random() - 0.5) * 16 * eff,
        vx: (-vx / speed) * 90 * eff + (Math.random() - 0.5) * 70 * eff,
        vy: (-vy / speed) * 90 * eff + (Math.random() - 0.5) * 70 * eff,
        age: 0,
        duration: 0.24,
        color: fx.bright,
      });
    }
  }

  detonateTectonicQuake(
    attacker: SpecialActor,
    defender: SpecialActor | null,
    scale: number,
  ): { hit: boolean; hitX: number; hitY: number; angle: number } {
    const eff = attacker.effScale;
    const fx = getActorFxColors(attacker.kind);
    this.seismicWaves.push({
      x: attacker.x,
      y: attacker.y,
      maxRadius: 185 * eff,
      age: 0,
      duration: 0.55,
      seed: Math.random() * Math.PI * 2,
      color: fx.primary,
      brightColor: fx.bright,
      coreColor: fx.core,
    });

    if (!defender) return { hit: false, hitX: 0, hitY: 0, angle: 0 };

    const reach = 195 * eff;
    let hit = false;
    let closestDist = Number.POSITIVE_INFINITY;
    let hitX = defender.x;
    let hitY = defender.y;
    let hitAngle = 0;

    // Head radial knockback
    const hdx = defender.x - attacker.x;
    const hdy = defender.y - attacker.y;
    const hDist = Math.hypot(hdx, hdy) || 0.001;
    if (hDist < reach) {
      const falloff = 1 - hDist / reach;
      const rx = hdx / hDist;
      const ry = hdy / hDist;
      defender.applyClashRecoil(rx * (210 + 140 * falloff) * scale, ry * (210 + 140 * falloff) * scale);
      hit = true;
      closestDist = hDist;
      hitX = defender.x;
      hitY = defender.y;
      hitAngle = Math.atan2(ry, rx);
    }

    // Spine radial blast
    for (let j = 0; j < defender.stationCount; j += 1) {
      const dx = defender.worldX[j] - attacker.x;
      const dy = defender.worldY[j] - attacker.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      if (dist < reach) {
        const falloff = Math.max(0.25, 1 - dist / reach);
        const rx = dx / dist;
        const ry = dy / dist;
        defender.applySpineImpulse(j, rx * 280 * falloff * scale, ry * 280 * falloff * scale, 2);
        if (dist < closestDist) {
          closestDist = dist;
          hitX = defender.worldX[j];
          hitY = defender.worldY[j];
          hitAngle = Math.atan2(ry, rx);
        }
        hit = true;
      }
    }

    return { hit, hitX, hitY, angle: hitAngle };
  }

  raycastPlasmaBeam(attacker: SpecialActor, defender: SpecialActor | null): BeamHitResult {
    const eff = attacker.effScale;
    const dx = Math.cos(attacker.angle);
    const dy = Math.sin(attacker.angle);
    const mx = attacker.x + dx * 24 * eff;
    const my = attacker.y + dy * 24 * eff;
    const maxLen = 560 * eff;

    let bestDist = maxLen;
    let bestSeg = -1;

    if (defender) {
      const checkSphere = (cx: number, cy: number, rad: number, segIdx: number) => {
        const fx = cx - mx;
        const fy = cy - my;
        const proj = fx * dx + fy * dy;
        if (proj <= 0 || proj >= bestDist) return;
        const perpSq = fx * fx + fy * fy - proj * proj;
        if (perpSq <= rad * rad) {
          const hitD = Math.max(12 * eff, proj - Math.sqrt(Math.max(0, rad * rad - perpSq)));
          if (hitD < bestDist) {
            bestDist = hitD;
            bestSeg = segIdx;
          }
        }
      };

      checkSphere(defender.x, defender.y, 22 * defender.effScale, 0);
      for (let j = 0; j < defender.stationCount; j += 1) {
        checkSphere(defender.worldX[j], defender.worldY[j], defender.worldRadius[j] + 6 * eff, j);
      }
    }

    return {
      hit: bestSeg >= 0,
      hitDist: bestDist,
      hitSeg: bestSeg,
      hitX: mx + dx * bestDist,
      hitY: my + dy * bestDist,
    };
  }

  applyPlasmaBeamPhysics(
    attacker: SpecialActor,
    defender: SpecialActor | null,
    dt: number,
    scale: number,
  ): BeamHitResult {
    const result = this.raycastPlasmaBeam(attacker, defender);
    if (!result.hit || !defender) return result;

    const dx = Math.cos(attacker.angle);
    const dy = Math.sin(attacker.angle);
    if (result.hitSeg === 0) {
      defender.applyClashRecoil(dx * 155 * scale, dy * 155 * scale);
    } else {
      defender.applySpineImpulse(result.hitSeg, dx * 2400 * dt * scale, dy * 2400 * dt * scale, 4);
      defender.applyClashRecoil(dx * 95 * scale, dy * 95 * scale);
    }
    return result;
  }

  drawUnderCreatures(ctx: CanvasRenderingContext2D) {
    // 1. Phantom Warp-Lunge cyan afterimages
    for (let i = 0; i < this.echoes.length; i += 1) {
      const echo = this.echoes[i];
      const p = echo.age / echo.duration;
      const alpha = Math.max(0, 1 - p) * 0.42;
      const eff = echo.effScale;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = echo.color;
      ctx.lineWidth = 2.0 * eff;
      ctx.beginPath();
      ctx.moveTo(echo.ptsX[0], echo.ptsY[0]);
      for (let k = 1; k < echo.count; k += 1) {
        ctx.lineTo(echo.ptsX[k], echo.ptsY[k]);
      }
      ctx.stroke();

      // Ghost rib chevrons
      ctx.lineWidth = 1.2 * eff;
      for (let k = 1; k < echo.count - 3; k += 2) {
        const dx = echo.ptsX[k - 1] - echo.ptsX[k];
        const dy = echo.ptsY[k - 1] - echo.ptsY[k];
        const len = Math.hypot(dx, dy) || 1;
        const tx = dx / len;
        const ty = dy / len;
        const nx = -ty;
        const ny = tx;
        const w = (22 - k * 1.1) * eff;
        ctx.beginPath();
        ctx.moveTo(echo.ptsX[k] - tx * 7 * eff + nx * w, echo.ptsY[k] - ty * 7 * eff + ny * w);
        ctx.lineTo(echo.ptsX[k], echo.ptsY[k]);
        ctx.lineTo(echo.ptsX[k] - tx * 7 * eff - nx * w, echo.ptsY[k] - ty * 7 * eff - ny * w);
        ctx.stroke();
      }

      // Ghost skull chevron
      ctx.translate(echo.x, echo.y);
      ctx.rotate(echo.angle);
      ctx.strokeStyle = echo.brightColor;
      ctx.lineWidth = 1.6 * eff;
      ctx.beginPath();
      ctx.moveTo(20 * eff, 0);
      ctx.lineTo(-8 * eff, -10 * eff);
      ctx.moveTo(20 * eff, 0);
      ctx.lineTo(-8 * eff, 10 * eff);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Tectonic Mace Quake jagged magma seismic rings & shards
    for (let i = 0; i < this.seismicWaves.length; i += 1) {
      const wave = this.seismicWaves[i];
      const p = wave.age / wave.duration;
      const eased = 1 - Math.pow(1 - p, 2);
      const fade = Math.max(0, 1 - p);
      const r = 18 + wave.maxRadius * eased;

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Outer jagged 12-vertex fracture ring
      ctx.globalAlpha = fade * 0.85;
      ctx.strokeStyle = wave.color;
      ctx.lineWidth = 3.2 * (1 - p * 0.55);
      ctx.beginPath();
      const verts = 12;
      for (let v = 0; v <= verts; v += 1) {
        const a = wave.seed + (v / verts) * Math.PI * 2;
        const jag = (v % 2 === 0 ? 1.07 : 0.91) * r;
        const px = wave.x + Math.cos(a) * jag;
        const py = wave.y + Math.sin(a) * jag;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      // Inner bright core ring
      ctx.globalAlpha = fade * 0.65;
      ctx.strokeStyle = wave.brightColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      // 12 radial shards
      ctx.globalAlpha = fade;
      for (let s = 0; s < 12; s += 1) {
        const a = wave.seed + (s / 12) * Math.PI * 2 + 0.14;
        const inner = r * 0.78;
        const outer = inner + 16 * fade;
        ctx.strokeStyle = s % 2 === 0 ? wave.color : wave.coreColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(wave.x + Math.cos(a) * inner, wave.y + Math.sin(a) * inner);
        ctx.lineTo(wave.x + Math.cos(a) * outer, wave.y + Math.sin(a) * outer);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Molten ember vents & hoof trails
    for (let i = 0; i < this.emberTrails.length; i += 1) {
      const ember = this.emberTrails[i];
      const p = ember.age / ember.duration;
      const fade = Math.max(0, 1 - p);
      ctx.save();
      ctx.globalAlpha = fade * 0.85;
      ctx.strokeStyle = ember.color;
      ctx.lineWidth = 1.8 * fade + 0.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ember.x, ember.y);
      ctx.lineTo(ember.x - ember.vx * 0.045, ember.y - ember.vy * 0.045);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Serrated acoustic roar shock-rings
    for (let i = 0; i < this.roarWaves.length; i += 1) {
      const rw = this.roarWaves[i];
      const p = rw.age / rw.duration;
      const fade = Math.max(0, 1 - p);
      const r = 16 + rw.maxRadius * (1 - Math.pow(1 - p, 2));
      ctx.save();
      ctx.globalAlpha = fade * 0.72;
      ctx.strokeStyle = rw.color;
      ctx.lineWidth = 2.4 * (1 - p * 0.5);
      ctx.beginPath();
      const verts = 16;
      for (let v = 0; v <= verts; v += 1) {
        const a = rw.seed + (v / verts) * Math.PI * 2;
        const rad = r * (v % 2 === 0 ? 1.05 : 0.94);
        const px = rw.x + Math.cos(a) * rad;
        const py = rw.y + Math.sin(a) * rad;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Cooling steam wisps when resting/exhausted
    for (let i = 0; i < this.steamWisps.length; i += 1) {
      const wisp = this.steamWisps[i];
      const p = wisp.age / wisp.duration;
      const fade = Math.sin(Math.min(1, p) * Math.PI) * 0.55;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = wisp.color;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(wisp.x, wisp.y, wisp.radius, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawActorSpecialOverlay(
    ctx: CanvasRenderingContext2D,
    actor: SpecialActor,
    defender: SpecialActor | null,
    state: SpecialState,
    progress: number,
    clock: number,
  ) {
    const eff = actor.effScale;
    const fx = getActorFxColors(actor.kind);
    const dx = Math.cos(actor.angle);
    const dy = Math.sin(actor.angle);
    const mx = actor.x + dx * 24 * eff;
    const my = actor.y + dy * 24 * eff;

    if (state === 'beam_windup') {
      ctx.save();
      ctx.globalAlpha = 0.28 * progress;
      ctx.setLineDash([7 * eff, 6 * eff]);
      ctx.strokeStyle = fx.bright;
      ctx.lineWidth = 1.3 * eff;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + dx * 520 * eff, my + dy * 520 * eff);
      ctx.stroke();
      ctx.setLineDash([]);

      const moteCount = actor.kind === 'kyuubi' ? 9 : 8;
      ctx.globalAlpha = 0.85;
      for (let k = 0; k < moteCount; k += 1) {
        const a = clock * 5.2 + (k / moteCount) * Math.PI * 2;
        const dist = (1 - progress) * 34 * eff + 4 * eff;
        const px = mx + Math.cos(a) * dist;
        const py = my + Math.sin(a) * dist;
        ctx.strokeStyle = k % 2 === 0 ? fx.primary : fx.core;
        ctx.lineWidth = 1.5 * eff;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(mx + Math.cos(a) * (dist + 6 * eff), my + Math.sin(a) * (dist + 6 * eff));
        ctx.stroke();
      }

      const orbR = (3 + 9 * progress) * eff;
      ctx.globalAlpha = 0.45 + 0.45 * progress;
      ctx.fillStyle = fx.primary;
      ctx.beginPath();
      ctx.arc(mx, my, orbR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = fx.core;
      ctx.beginPath();
      ctx.arc(mx, my, orbR * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = fx.bright;
      ctx.lineWidth = 1.4 * eff;
      ctx.beginPath();
      ctx.arc(mx, my, orbR * 1.9, clock * 6, clock * 6 + Math.PI * 1.15);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (state === 'beam_fire') {
      const ray = this.raycastPlasmaBeam(actor, defender);
      const envelope = progress < 0.14 ? progress / 0.14 : (progress > 0.75 ? Math.max(0, (1 - progress) / 0.25) : 1);
      const nx = -dy;
      const ny = dx;

      ctx.save();
      ctx.lineCap = 'round';

      ctx.globalAlpha = 0.34 * envelope;
      ctx.strokeStyle = fx.primary;
      ctx.lineWidth = 18 * eff * envelope;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(ray.hitX, ray.hitY);
      ctx.stroke();

      ctx.globalAlpha = 0.78 * envelope;
      ctx.strokeStyle = fx.bright;
      ctx.lineWidth = 8.5 * eff * envelope;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(ray.hitX, ray.hitY);
      ctx.stroke();

      ctx.globalAlpha = 0.9 * envelope;
      ctx.strokeStyle = fx.bright;
      ctx.lineWidth = 1.7 * eff;
      const segs = 22;
      for (const phaseOffset of [0, Math.PI]) {
        ctx.beginPath();
        for (let s = 0; s <= segs; s += 1) {
          const u = s / segs;
          const dist = u * ray.hitDist;
          const wave = Math.sin(u * 18 - clock * 26 + phaseOffset) * 6.5 * eff * envelope;
          const px = mx + dx * dist + nx * wave;
          const py = my + dy * dist + ny * wave;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      ctx.globalAlpha = 0.98 * envelope;
      ctx.strokeStyle = fx.core;
      ctx.lineWidth = 3.2 * eff * envelope;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(ray.hitX, ray.hitY);
      ctx.stroke();

      ctx.fillStyle = fx.core;
      ctx.beginPath();
      ctx.arc(mx, my, 7.5 * eff * envelope, 0, Math.PI * 2);
      ctx.fill();

      if (ray.hit) {
        ctx.globalAlpha = 0.95 * envelope;
        ctx.fillStyle = fx.primary;
        ctx.beginPath();
        ctx.arc(ray.hitX, ray.hitY, 15 * eff * envelope, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ray.hitX, ray.hitY, 7.5 * eff * envelope, 0, Math.PI * 2);
        ctx.fill();

        for (let s = 0; s < 6; s += 1) {
          const a = actor.angle + Math.PI + (s - 2.5) * 0.45 + Math.sin(clock * 20 + s) * 0.2;
          const len = (10 + (s % 2) * 8) * eff;
          ctx.strokeStyle = s % 2 === 0 ? fx.bright : '#ffffff';
          ctx.lineWidth = 1.6 * eff;
          ctx.beginPath();
          ctx.moveTo(ray.hitX, ray.hitY);
          ctx.lineTo(ray.hitX + Math.cos(a) * len, ray.hitY + Math.sin(a) * len);
          ctx.stroke();
        }
      }

      ctx.restore();
      return;
    }

    if (state === 'lunge_windup') {
      const glint = Math.sin(progress * Math.PI);
      const nx = -dy;
      const ny = dx;
      ctx.save();
      ctx.globalAlpha = 0.95 * glint;
      for (const side of [-1, 1]) {
        const ex = actor.x + dx * 6.5 * eff + nx * side * 5.2 * eff;
        const ey = actor.y + dy * 6.5 * eff + ny * side * 5.2 * eff;
        const rMain = (9 + 11 * glint) * eff;
        const rCross = rMain * 0.48;
        ctx.strokeStyle = fx.core;
        ctx.lineWidth = 1.7 * eff;
        ctx.beginPath();
        ctx.moveTo(ex - rMain, ey);
        ctx.lineTo(ex + rMain, ey);
        ctx.moveTo(ex, ey - rCross);
        ctx.lineTo(ex, ey + rCross);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (state === 'lunge_dash') {
      const fade = Math.max(0, 1 - progress * 0.75);
      const nx = -dy;
      const ny = dx;
      ctx.save();
      ctx.globalAlpha = 0.65 * fade;
      ctx.strokeStyle = fx.bright;
      ctx.lineWidth = 1.6 * eff;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(actor.x + dx * 22 * eff, actor.y + dy * 22 * eff);
        ctx.lineTo(actor.x - dx * 24 * eff + nx * side * 22 * eff, actor.y - dy * 24 * eff + ny * side * 22 * eff);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (state === 'ram_windup') {
      ctx.save();
      ctx.globalAlpha = 0.75 * progress;
      ctx.strokeStyle = fx.primary;
      ctx.lineWidth = (2.0 + progress * 1.5) * eff;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(actor.x + dx * 6 * eff, actor.y + dy * 6 * eff, 28 * eff, actor.angle - 0.85, actor.angle + 0.85);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (state === 'ram_dash') {
      const envelope = Math.max(0.25, 1 - progress * 0.65);
      const nx = -dy;
      const ny = dx;
      const isPhoenix = actor.kind === 'fenghuang';
      const spreadX = isPhoenix ? 26 : 8;
      const spreadY = isPhoenix ? 54 : 30;
      const noseX = actor.x + dx * (isPhoenix ? 40 : 36) * eff;
      const noseY = actor.y + dy * (isPhoenix ? 40 : 36) * eff;
      const wingLX = actor.x - dx * spreadX * eff + nx * spreadY * eff;
      const wingLY = actor.y - dy * spreadX * eff + ny * spreadY * eff;
      const wingRX = actor.x - dx * spreadX * eff - nx * spreadY * eff;
      const wingRY = actor.y - dy * spreadX * eff - ny * spreadY * eff;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.globalAlpha = 0.78 * envelope;
      ctx.strokeStyle = isPhoenix ? fx.bright : fx.primary;
      ctx.lineWidth = (isPhoenix ? 6.5 : 5.5) * eff;
      ctx.beginPath();
      ctx.moveTo(wingLX, wingLY);
      ctx.lineTo(noseX, noseY);
      ctx.lineTo(wingRX, wingRY);
      ctx.stroke();

      ctx.globalAlpha = 0.95 * envelope;
      ctx.strokeStyle = fx.core;
      ctx.lineWidth = 2.1 * eff;
      ctx.beginPath();
      ctx.moveTo(wingLX, wingLY);
      ctx.lineTo(noseX, noseY);
      ctx.lineTo(wingRX, wingRY);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (state === 'quake_windup') {
      ctx.save();
      ctx.globalAlpha = 0.55 * progress;
      ctx.setLineDash([8 * eff, 6 * eff]);
      ctx.strokeStyle = fx.primary;
      ctx.lineWidth = 1.8 * eff;
      ctx.beginPath();
      ctx.arc(actor.x, actor.y, 165 * eff * (0.6 + 0.4 * progress), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (state === 'quake_slam') {
      const last = Math.max(1, actor.stationCount - 1);
      const tailDist = Math.hypot(actor.worldX[last] - actor.x, actor.worldY[last] - actor.y) + 18 * eff;
      const tailAngle = Math.atan2(actor.worldY[last] - actor.y, actor.worldX[last] - actor.x);
      const fade = Math.max(0, 1 - progress * 0.8);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.72 * fade;
      ctx.strokeStyle = fx.primary;
      ctx.lineWidth = 7.5 * eff;
      ctx.beginPath();
      ctx.arc(actor.x, actor.y, tailDist, tailAngle - 1.5, tailAngle + 0.35);
      ctx.stroke();

      ctx.globalAlpha = 0.95 * fade;
      ctx.strokeStyle = fx.core;
      ctx.lineWidth = 2.4 * eff;
      ctx.beginPath();
      ctx.arc(actor.x, actor.y, tailDist, tailAngle - 1.2, tailAngle + 0.35);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (state === 'enrage_roar') {
      const pulse = 0.7 + 0.3 * Math.sin(clock * 28);
      ctx.save();
      ctx.globalAlpha = 0.72 * pulse;
      ctx.strokeStyle = actor.kind === 'behemoth' ? '#ef4444' : fx.primary;
      ctx.lineWidth = 2.2 * eff;
      ctx.beginPath();
      ctx.arc(actor.x, actor.y, 26 * eff, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = fx.core;
      ctx.lineWidth = 1.4 * eff;
      ctx.lineCap = 'round';
      for (let s = 0; s < 6; s += 1) {
        const a = actor.angle + (s - 2.5) * 0.36;
        const r1 = 22 * eff;
        const r2 = (30 + 6 * pulse) * eff;
        ctx.beginPath();
        ctx.moveTo(actor.x + Math.cos(a) * r1, actor.y + Math.sin(a) * r1);
        ctx.lineTo(actor.x + Math.cos(a) * r2, actor.y + Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (state === 'taunt') {
      ctx.save();
      ctx.lineCap = 'round';
      if (actor.kind === 'behemoth') {
        const pulse = 0.5 + 0.5 * Math.sin(clock * 14);
        ctx.globalAlpha = 0.75 * pulse;
        ctx.strokeStyle = fx.primary;
        ctx.lineWidth = 2.0 * eff;
        ctx.beginPath();
        ctx.arc(actor.x + dx * 10 * eff, actor.y + dy * 10 * eff, 28 * eff, actor.angle - 0.75, actor.angle + 0.75);
        ctx.stroke();
      } else {
        const clack = Math.sin(clock * 16);
        if (clack <= 0) {
          ctx.globalAlpha = 0.92;
          ctx.strokeStyle = fx.bright;
          ctx.lineWidth = 1.6 * eff;
          const fxPt = actor.x + dx * 28 * eff;
          const fyPt = actor.y + dy * 28 * eff;
          for (const side of [-1, 1]) {
            const a = actor.angle + side * 0.9;
            ctx.beginPath();
            ctx.moveTo(fxPt, fyPt);
            ctx.lineTo(fxPt + Math.cos(a) * 12 * eff, fyPt + Math.sin(a) * 12 * eff);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }
}
