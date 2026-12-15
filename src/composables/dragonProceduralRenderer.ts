import { BehemothProceduralRenderer, type BehemothCanvasRenderState } from './behemothProceduralRenderer';

export type DragonCanvasRenderState = {
  x: number;
  y: number;
  heading: number;
  scale: number;
  viewportWidth: number;
  bodyX: Float32Array;
  bodyY: Float32Array;
  stationCount: number;
  motionAmount: number;
  wingPhase: number;
  travelPhase?: number;
  breathPhase?: number;
  chargeAmount?: number;
  energyScale?: number;
  jawOpen?: number;
  isDark: boolean;
};

type Point = { x: number; y: number };

type SpineStation = Point & {
  angle: number;
  tangentX: number;
  tangentY: number;
  normalX: number;
  normalY: number;
  width: number;
  t: number;
};

type Palette = {
  boneDark: string;
  boneMid: string;
  boneLight: string;
  boneEdge: string;
  bladeFill: string;
  coreGlow: string;
  coreLine: string;
  jointNode: string;
  eyeGlow: string;
  eyeCore: string;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const smoothstep = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

const wrapAngle = (angle: number) => {
  let result = angle;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
};

const RIB_STATIONS: number[] = [];
for (let t = 0.055; t <= 0.7301; t += 0.025) {
  RIB_STATIONS.push(Number(t.toFixed(3)));
}

const CAUDAL_SPURS = [0.75, 0.772, 0.794, 0.816, 0.838, 0.86, 0.882, 0.904, 0.926, 0.948];

const VERTEBRA_COUNT = 48;

/**
 * Canvas-only visual layer for the Apex Astral / Mecha-Leviathan skeleton.
 * Renders 28 pairs of hollow scythe-ribs with costal barbs, 4 articulated
 * 3-joint raptorial scythe-limbs, swept dorsal shoulder blades, 48 interlocking
 * vertebrae, dual-pulse spinal conduit, 5-blade executioner halberd tail,
 * and a dominant 4-horned dual-jaw predator skull.
 */
export class DragonProceduralRenderer {
  private stations: SpineStation[] = [];

  draw(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState) {
    this.stations = this.buildStations(state);
    if (this.stations.length < 4) return;

    const palette = this.palette(state.isDark);
    const origin = this.stations[0];
    const renderScale = state.viewportWidth >= 1024 ? 1.27 : 1;

    ctx.save();
    if (renderScale !== 1) {
      ctx.translate(origin.x, origin.y);
      ctx.scale(renderScale, renderScale);
      ctx.translate(-origin.x, -origin.y);
    }
    if (!state.isDark) ctx.globalAlpha = 0.88;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    this.drawArticulatedLimbs(ctx, state, palette);
    this.drawDorsalShoulderBlades(ctx, state, palette);
    this.drawRibcage(ctx, state, palette);
    this.drawCaudalSpurs(ctx, state.scale, palette);
    this.drawSpinalConduit(ctx, state, palette);
    this.drawTailHalberd(ctx, state.scale, palette);
    this.drawVertebrae(ctx, state, palette);
    this.drawHead(ctx, state, palette);
    ctx.restore();
  }

  private palette(isDark: boolean): Palette {
    return isDark
      ? {
        boneDark: 'rgba(10, 23, 44, 0.95)',
        boneMid: 'rgba(24, 52, 92, 0.92)',
        boneLight: 'rgba(156, 214, 255, 0.92)',
        boneEdge: 'rgba(88, 162, 228, 0.82)',
        bladeFill: 'rgba(15, 36, 68, 0.88)',
        coreGlow: 'rgba(56, 189, 248, 0.28)',
        coreLine: 'rgba(196, 238, 255, 0.96)',
        jointNode: '#7dd3fc',
        eyeGlow: 'rgba(56, 189, 248, 0.55)',
        eyeCore: '#f0f9ff',
      }
      : {
        boneDark: 'rgba(24, 47, 74, 0.78)',
        boneMid: 'rgba(46, 80, 116, 0.68)',
        boneLight: 'rgba(22, 74, 124, 0.88)',
        boneEdge: 'rgba(42, 96, 146, 0.76)',
        bladeFill: 'rgba(36, 70, 106, 0.58)',
        coreGlow: 'rgba(14, 165, 233, 0.22)',
        coreLine: 'rgba(2, 132, 199, 0.9)',
        jointNode: '#0284c7',
        eyeGlow: 'rgba(14, 165, 233, 0.35)',
        eyeCore: '#f0f9ff',
      };
  }

  private buildStations(state: DragonCanvasRenderState) {
    const visualCount = state.viewportWidth < 1024 ? 68 : 92;
    const stations: SpineStation[] = [];
    const sourceLast = Math.max(1, state.stationCount - 1);
    const maxWidth = 28 * state.scale;
    const neckEndT = 0.11;
    const headSize = 1.48 * state.scale;
    const breathPhase = state.breathPhase ?? 0;

    const headBaseX = state.x - 12.2 * headSize * Math.cos(state.heading);
    const headBaseY = state.y - 12.2 * headSize * Math.sin(state.heading);
    const headTangentX = Math.cos(state.heading);
    const headTangentY = Math.sin(state.heading);

    const shoulderPosition = neckEndT * sourceLast;
    const shoulderX = this.sampleCatmull(state.bodyX, state.stationCount, shoulderPosition);
    const shoulderY = this.sampleCatmull(state.bodyY, state.stationCount, shoulderPosition);
    const shoulderDx = this.sampleCatmullDerivative(state.bodyX, state.stationCount, shoulderPosition);
    const shoulderDy = this.sampleCatmullDerivative(state.bodyY, state.stationCount, shoulderPosition);
    const shoulderMag = Math.hypot(shoulderDx, shoulderDy) || 1;
    const shoulderTangentX = -shoulderDx / shoulderMag;
    const shoulderTangentY = -shoulderDy / shoulderMag;

    const neckSpan = Math.hypot(shoulderX - headBaseX, shoulderY - headBaseY) || 1;
    const v0x = -headTangentX * neckSpan;
    const v0y = -headTangentY * neckSpan;
    const v1x = -shoulderTangentX * neckSpan;
    const v1y = -shoulderTangentY * neckSpan;

    for (let index = 0; index < visualCount; index += 1) {
      const t = index / (visualCount - 1);
      let x: number;
      let y: number;
      let tangentX: number;
      let tangentY: number;

      if (t < neckEndT) {
        const u = t / neckEndT;
        const u2 = u * u;
        const u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1;
        const h10 = u3 - 2 * u2 + u;
        const h01 = -2 * u3 + 3 * u2;
        const h11 = u3 - u2;

        x = h00 * headBaseX + h10 * v0x + h01 * shoulderX + h11 * v1x;
        y = h00 * headBaseY + h10 * v0y + h01 * shoulderY + h11 * v1y;

        const dh00 = 6 * u2 - 6 * u;
        const dh10 = 3 * u2 - 4 * u + 1;
        const dh01 = -6 * u2 + 6 * u;
        const dh11 = 3 * u2 - 2 * u;

        const dx = dh00 * headBaseX + dh10 * v0x + dh01 * shoulderX + dh11 * v1x;
        const dy = dh00 * headBaseY + dh10 * v0y + dh01 * shoulderY + dh11 * v1y;
        const magnitude = Math.hypot(dx, dy) || 1;
        tangentX = -dx / magnitude;
        tangentY = -dy / magnitude;
      } else {
        const sourcePosition = t * sourceLast;
        x = this.sampleCatmull(state.bodyX, state.stationCount, sourcePosition);
        y = this.sampleCatmull(state.bodyY, state.stationCount, sourcePosition);
        const dx = this.sampleCatmullDerivative(state.bodyX, state.stationCount, sourcePosition);
        const dy = this.sampleCatmullDerivative(state.bodyY, state.stationCount, sourcePosition);
        const magnitude = Math.hypot(dx, dy) || 1;
        tangentX = -dx / magnitude;
        tangentY = -dy / magnitude;
      }

      stations.push({
        x,
        y,
        angle: Math.atan2(tangentY, tangentX),
        tangentX,
        tangentY,
        normalX: -tangentY,
        normalY: tangentX,
        width: this.widthAt(t, maxWidth, breathPhase),
        t,
      });
    }

    return stations;
  }

  private sampleCatmull(values: Float32Array, count: number, position: number) {
    const base = Math.floor(clamp(position, 0, count - 1));
    const t = clamp(position - base, 0, 1);
    const at = (index: number) => values[clamp(index, 0, count - 1)];
    const p0 = at(base - 1);
    const p1 = at(base);
    const p2 = at(base + 1);
    const p3 = at(base + 2);
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      2 * p1
      + (-p0 + p2) * t
      + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }

  private sampleCatmullDerivative(values: Float32Array, count: number, position: number) {
    const base = Math.floor(clamp(position, 0, count - 1));
    const t = clamp(position - base, 0, 1);
    const at = (index: number) => values[clamp(index, 0, count - 1)];
    const p0 = at(base - 1);
    const p1 = at(base);
    const p2 = at(base + 1);
    const p3 = at(base + 2);
    return 0.5 * (
      (-p0 + p2)
      + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t
      + 3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t * t
    );
  }

  private widthAt(t: number, maximum: number, breathPhase: number) {
    const profile: Array<[number, number]> = [
      [0, 0.21],
      [0.06, 0.27],
      [0.12, 0.74],
      [0.19, 1.0],
      [0.31, 0.88],
      [0.46, 0.58],
      [0.62, 0.34],
      [0.78, 0.18],
      [0.92, 0.08],
      [1, 0.03],
    ];

    let baseWidth = profile[profile.length - 1][1] * maximum;
    for (let index = 1; index < profile.length; index += 1) {
      const [endT, endWidth] = profile[index];
      if (t <= endT) {
        const [startT, startWidth] = profile[index - 1];
        const blend = smoothstep((t - startT) / (endT - startT));
        baseWidth = (startWidth + (endWidth - startWidth) * blend) * maximum;
        break;
      }
    }

    const breathScale = 1 + Math.sin(breathPhase) * (t > 0.10 && t < 0.55 ? 0.048 : 0);
    return baseWidth * breathScale;
  }

  private sampleStationAt(t: number): SpineStation {
    const last = this.stations.length - 1;
    const pos = clamp(t, 0, 1) * last;
    const i0 = Math.floor(pos);
    const i1 = Math.min(last, i0 + 1);
    const blend = pos - i0;
    const a = this.stations[i0];
    const b = this.stations[i1];
    const tx = a.tangentX + (b.tangentX - a.tangentX) * blend;
    const ty = a.tangentY + (b.tangentY - a.tangentY) * blend;
    const mag = Math.hypot(tx, ty) || 1;
    const tangentX = tx / mag;
    const tangentY = ty / mag;
    return {
      x: a.x + (b.x - a.x) * blend,
      y: a.y + (b.y - a.y) * blend,
      angle: Math.atan2(tangentY, tangentX),
      tangentX,
      tangentY,
      normalX: -tangentY,
      normalY: tangentX,
      width: a.width + (b.width - a.width) * blend,
      t: clamp(t, 0, 1),
    };
  }

  private localSignedCurvature(t: number) {
    const ahead = this.sampleStationAt(Math.max(0, t - 0.035));
    const behind = this.sampleStationAt(Math.min(1, t + 0.035));
    return wrapAngle(ahead.angle - behind.angle);
  }

  private pointOnStation(station: SpineStation, forward: number, sideways: number): Point {
    return {
      x: station.x + station.tangentX * forward + station.normalX * sideways,
      y: station.y + station.tangentY * forward + station.normalY * sideways,
    };
  }

  private traceOpenSpline(ctx: CanvasRenderingContext2D, points: Point[]) {
    if (points.length < 2) return;
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 0; index < points.length - 1; index += 1) {
      const p0 = points[Math.max(0, index - 1)];
      const p1 = points[index];
      const p2 = points[index + 1];
      const p3 = points[Math.min(points.length - 1, index + 2)];
      ctx.bezierCurveTo(
        p1.x + (p2.x - p0.x) / 6,
        p1.y + (p2.y - p0.y) / 6,
        p2.x - (p3.x - p1.x) / 6,
        p2.y - (p3.y - p1.y) / 6,
        p2.x,
        p2.y,
      );
    }
  }

  private drawArticulatedLimbs(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const travel = state.travelPhase ?? 0;
    const breathPhase = state.breathPhase ?? 0;
    const pairs: Array<{ t: number; limbScale: number; isFront: boolean }> = [
      { t: 0.155, limbScale: 1.05 * s, isFront: true },
      { t: 0.52, limbScale: 0.72 * s, isFront: false },
    ];

    for (const { t, limbScale, isFront } of pairs) {
      const station = this.sampleStationAt(t);
      const curvature = this.localSignedCurvature(t);

      for (const side of [-1, 1]) {
        const stride = Math.sin(travel * 0.82 + (isFront ? 0 : Math.PI) + (side === 1 ? 1.3 : 0)) * state.motionAmount;
        const bank = clamp(-curvature * side * 1.6, -0.35, 0.45);
        const breath = Math.sin(breathPhase + (isFront ? 0 : 1.2)) * 0.07;

        const shoulder = this.pointOnStation(station, 1.5 * limbScale, side * station.width * 0.34);
        const elbow = this.pointOnStation(
          station,
          (4 + stride * 7 + bank * 8) * limbScale,
          side * (station.width * 0.52 + 18 * limbScale),
        );
        const elbowSpike = this.pointOnStation(
          station,
          (-9 + stride * 4 + bank * 6) * limbScale,
          side * (station.width * 0.55 + 23 * limbScale),
        );
        const wrist = this.pointOnStation(
          station,
          (15 + stride * 7 + bank * 8) * limbScale,
          side * (station.width * 0.52 + (31 + bank * 6 + breath * 14) * limbScale),
        );

        // Segment 1: Shoulder -> Elbow heavy humerus strut
        this.drawBoneStrut(ctx, shoulder, elbow, 2.5 * limbScale, 1.8 * limbScale, palette);

        // Rear-pointing elbow spike
        const elbowDx = elbow.x - shoulder.x;
        const elbowDy = elbow.y - shoulder.y;
        const elbowLen = Math.hypot(elbowDx, elbowDy) || 1;
        const enX = -elbowDy / elbowLen;
        const enY = elbowDx / elbowLen;
        ctx.beginPath();
        ctx.moveTo(elbow.x + enX * 1.8 * limbScale, elbow.y + enY * 1.8 * limbScale);
        ctx.lineTo(elbowSpike.x, elbowSpike.y);
        ctx.lineTo(elbow.x - enX * 1.8 * limbScale, elbow.y - enY * 1.8 * limbScale);
        ctx.closePath();
        ctx.fillStyle = palette.boneDark;
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 0.8 * limbScale;
        ctx.fill();
        ctx.stroke();

        // Segment 2: Elbow -> Wrist dual-bone forearm
        this.drawBoneStrut(ctx, elbow, wrist, 1.95 * limbScale, 1.35 * limbScale, palette);

        // Segment 3: Giant primary curved raptorial scythe-blade + 2 inner hooking talons
        const bladeLength = (isFront ? 30 : 23) * limbScale;
        const mainCtrl = this.pointOnStation(
          station,
          (4 + stride * 5) * limbScale,
          side * (station.width * 0.52 + (43 + bank * 6 + breath * 14) * limbScale),
        );
        const mainTip = this.pointOnStation(
          station,
          (15 + stride * 7 + bank * 8 - bladeLength) * limbScale,
          side * (station.width * 0.52 + (34 + bank * 6 + breath * 14) * limbScale),
        );
        const mainInner = this.pointOnStation(
          station,
          (8 + stride * 5 - bladeLength * 0.45) * limbScale,
          side * (station.width * 0.52 + (35 + bank * 6 + breath * 14) * limbScale),
        );

        ctx.beginPath();
        ctx.moveTo(wrist.x, wrist.y);
        ctx.quadraticCurveTo(mainCtrl.x, mainCtrl.y, mainTip.x, mainTip.y);
        ctx.quadraticCurveTo(mainInner.x, mainInner.y, wrist.x, wrist.y);
        ctx.closePath();
        ctx.fillStyle = palette.bladeFill;
        ctx.strokeStyle = palette.boneEdge;
        ctx.lineWidth = 0.9 * limbScale;
        ctx.fill();
        ctx.stroke();

        // Bright cutting outer scythe edge
        ctx.beginPath();
        ctx.moveTo(wrist.x, wrist.y);
        ctx.quadraticCurveTo(mainCtrl.x, mainCtrl.y, mainTip.x, mainTip.y);
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 1.25 * limbScale;
        ctx.stroke();

        // Two secondary inner hooking talons
        const talons = [
          { back: 16 * limbScale, out: 6.5 * limbScale },
          { back: 10 * limbScale, out: 2.5 * limbScale },
        ];
        for (const talon of talons) {
          const tTip = this.pointOnStation(
            station,
            (15 + stride * 7 + bank * 8 - talon.back) * limbScale,
            side * (station.width * 0.52 + (31 + bank * 6 + breath * 14) * limbScale + talon.out),
          );
          const tCtrl = this.pointOnStation(
            station,
            (15 + stride * 7 + bank * 8 - talon.back * 0.45) * limbScale,
            side * (station.width * 0.52 + (31 + bank * 6 + breath * 14) * limbScale + talon.out * 1.45),
          );
          ctx.beginPath();
          ctx.moveTo(wrist.x, wrist.y);
          ctx.quadraticCurveTo(tCtrl.x, tCtrl.y, tTip.x, tTip.y);
          ctx.strokeStyle = palette.boneLight;
          ctx.lineWidth = 0.9 * limbScale;
          ctx.stroke();
        }

        // Glowing mechanical joint sockets (shoulder, elbow, wrist)
        for (const joint of [shoulder, elbow, wrist]) {
          ctx.beginPath();
          ctx.arc(joint.x, joint.y, 1.45 * limbScale, 0, Math.PI * 2);
          ctx.fillStyle = palette.jointNode;
          ctx.fill();
        }
      }
    }
  }

  private drawBoneStrut(
    ctx: CanvasRenderingContext2D,
    start: Point,
    end: Point,
    startWidth: number,
    endWidth: number,
    palette: Palette,
  ) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    ctx.beginPath();
    ctx.moveTo(start.x + nx * startWidth, start.y + ny * startWidth);
    ctx.lineTo(end.x + nx * endWidth, end.y + ny * endWidth);
    ctx.lineTo(end.x - nx * endWidth, end.y - ny * endWidth);
    ctx.lineTo(start.x - nx * startWidth, start.y - ny * startWidth);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 0.85;
    ctx.fill();
    ctx.stroke();
  }

  private drawDorsalShoulderBlades(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const shoulder = this.sampleStationAt(0.195);
    const bend = wrapAngle(this.stations[0].angle - shoulder.angle);
    const outerSide = bend >= 0 ? -1 : 1;
    const turnAmount = clamp(Math.abs(bend) / 1.15, 0, 1);
    const wave = Math.sin(state.wingPhase * 0.95) * state.motionAmount * 2.0 * state.scale;

    for (const side of [-1, 1]) {
      const flare = 1 + (side === outerSide ? 0.14 : -0.05) * turnAmount;
      const span = 28 * state.scale * flare;
      const sweepBack = 36 * state.scale + wave * 0.5;
      const rootFront = this.pointOnStation(shoulder, 2.8 * state.scale, side * shoulder.width * 0.36);
      const shoulderElbow = this.pointOnStation(shoulder, -3.0 * state.scale, side * (shoulder.width * 0.56 + span * 0.35));
      const tip = this.pointOnStation(shoulder, -sweepBack, side * (shoulder.width * 0.54 + span));
      const notchOuter = this.pointOnStation(shoulder, -sweepBack * 0.72, side * (shoulder.width * 0.54 + span * 0.62));
      const notchInner = this.pointOnStation(shoulder, -sweepBack * 0.45, side * (shoulder.width * 0.56 + span * 0.55));
      const rootBack = this.pointOnStation(shoulder, -10.5 * state.scale, side * shoulder.width * 0.3);

      ctx.beginPath();
      ctx.moveTo(rootFront.x, rootFront.y);
      ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
      ctx.lineTo(notchOuter.x, notchOuter.y);
      ctx.lineTo(notchInner.x, notchInner.y);
      ctx.lineTo(rootBack.x, rootBack.y);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 1.05 * state.scale;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rootFront.x, rootFront.y);
      ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.35 * state.scale;
      ctx.stroke();
    }
  }

  private drawRibcage(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    for (const t of RIB_STATIONS) {
      const station = this.sampleStationAt(t);
      const bend = this.localSignedCurvature(t);
      const thoracicFactor = 1 - Math.abs(t - 0.23) * 0.6;
      const rootHalf = (1.35 + 1.15 * clamp(thoracicFactor, 0, 1)) * s;

      for (const side of [-1, 1]) {
        const isOuter = side * bend < 0;
        const bendScale = clamp(1 + (isOuter ? 0.24 : -0.18) * Math.min(1, Math.abs(bend) * 2.2), 0.72, 1.26);
        const reach = station.width * 1.12 * bendScale;
        const sweep = (8.5 + station.width * 0.68) * s;

        const rootFront = this.pointOnStation(station, rootHalf, side * 1.9 * s);
        const archOuter = this.pointOnStation(station, 1.8 * s, side * (reach * 0.72));
        const tip = this.pointOnStation(station, -sweep, side * reach);
        const archInner = this.pointOnStation(station, -sweep * 0.44, side * (reach * 0.62));
        const rootBack = this.pointOnStation(station, -rootHalf, side * 1.9 * s);

        ctx.beginPath();
        ctx.moveTo(rootFront.x, rootFront.y);
        ctx.quadraticCurveTo(archOuter.x, archOuter.y, tip.x, tip.y);
        ctx.quadraticCurveTo(archInner.x, archInner.y, rootBack.x, rootBack.y);
        ctx.closePath();

        ctx.fillStyle = palette.boneMid;
        ctx.strokeStyle = palette.boneEdge;
        ctx.lineWidth = 0.85 * s;
        ctx.fill();
        ctx.stroke();

        if (t >= 0.10 && t <= 0.56) {
          ctx.beginPath();
          ctx.moveTo(rootFront.x, rootFront.y);
          ctx.quadraticCurveTo(archOuter.x, archOuter.y, tip.x, tip.y);
          ctx.strokeStyle = palette.boneLight;
          ctx.lineWidth = 0.85 * s;
          ctx.stroke();
        }

        // Backward-pointing costal barb / spur on major thoracic ribs
        if (t >= 0.13 && t <= 0.43) {
          const barbBase = this.pointOnStation(station, -sweep * 0.26, side * (reach * 0.58));
          const barbTip = this.pointOnStation(station, -sweep * 0.68, side * (reach * 0.74));
          ctx.beginPath();
          ctx.moveTo(barbBase.x, barbBase.y);
          ctx.lineTo(barbTip.x, barbTip.y);
          ctx.strokeStyle = palette.boneLight;
          ctx.lineWidth = 0.75 * s;
          ctx.stroke();
        }
      }
    }
  }

  private drawCaudalSpurs(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    for (const t of CAUDAL_SPURS) {
      const station = this.sampleStationAt(t);
      const reach = Math.max(4.0 * scale, station.width * 1.45 + 2.6 * scale);
      const sweep = reach * 1.55;
      for (const side of [-1, 1]) {
        const rootFront = this.pointOnStation(station, 1.5 * scale, side * 1.0 * scale);
        const tip = this.pointOnStation(station, -sweep, side * reach);
        const rootBack = this.pointOnStation(station, -2.2 * scale, side * 0.8 * scale);
        ctx.beginPath();
        ctx.moveTo(rootFront.x, rootFront.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(rootBack.x, rootBack.y);
        ctx.closePath();
        ctx.fillStyle = palette.boneDark;
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 0.8 * scale;
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  private drawSpinalConduit(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const energy = clamp(state.energyScale ?? 1, 0.35, 1.35);
    const centers = this.stations.map((station) => ({ x: station.x, y: station.y }));

    ctx.save();
    if (energy < 0.9) ctx.globalAlpha *= clamp(energy + 0.15, 0.4, 1);

    ctx.beginPath();
    this.traceOpenSpline(ctx, centers);
    ctx.strokeStyle = palette.coreGlow;
    ctx.lineWidth = (4.5 + charge * 3.4) * s * energy;
    ctx.stroke();

    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = (1.25 + charge * 0.55) * s * Math.max(0.65, energy);
    ctx.stroke();

    // Dual travelling plasma pulses along the spine
    for (const offset of [0, 0.5]) {
      const pulseT = (state.wingPhase * 0.24 + offset) % 1;
      const windowPoints = this.stations
        .filter((station) => Math.abs(station.t - pulseT) <= 0.10)
        .map((station) => ({ x: station.x, y: station.y }));
      if (windowPoints.length >= 2) {
        ctx.save();
        ctx.globalAlpha *= (charge > 0.15 ? 1.0 : ((state.jawOpen ?? 0) > 0.2 || state.motionAmount > 0.15 ? 0.95 : 0.6)) * Math.min(1, energy);
        ctx.beginPath();
        this.traceOpenSpline(ctx, windowPoints);
        ctx.strokeStyle = palette.eyeCore;
        ctx.lineWidth = (2.1 + charge * 0.8) * s * Math.max(0.65, energy);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private drawVertebrae(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const pulseA = (state.wingPhase * 0.24) % 1;
    const pulseB = (state.wingPhase * 0.24 + 0.5) % 1;

    for (let index = VERTEBRA_COUNT - 1; index >= 0; index -= 1) {
      const ratio = index / (VERTEBRA_COUNT - 1);
      const t = 0.02 + ratio * 0.95;
      const station = this.sampleStationAt(t);
      const vScale = (1.16 - ratio * 0.74) * s;
      const halfW = (3.6 + (t > 0.10 && t < 0.48 ? 1.5 : 0)) * vScale;
      const frontLen = 4.4 * vScale;
      const backLen = 3.5 * vScale;

      const nose = this.pointOnStation(station, frontLen, 0);
      const wingL = this.pointOnStation(station, -0.4 * vScale, halfW);
      const rearL = this.pointOnStation(station, -backLen, halfW * 0.6);
      const notch = this.pointOnStation(station, -backLen * 0.45, 0);
      const rearR = this.pointOnStation(station, -backLen, -halfW * 0.6);
      const wingR = this.pointOnStation(station, -0.4 * vScale, -halfW);

      ctx.beginPath();
      ctx.moveTo(nose.x, nose.y);
      ctx.lineTo(wingL.x, wingL.y);
      ctx.lineTo(rearL.x, rearL.y);
      ctx.lineTo(notch.x, notch.y);
      ctx.lineTo(rearR.x, rearR.y);
      ctx.lineTo(wingR.x, wingR.y);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.85 * s;
      ctx.fill();
      ctx.stroke();

      // Lateral transverse process spikes on thoracic vertebrae
      if (t >= 0.10 && t <= 0.55 && index % 2 === 0) {
        for (const side of [-1, 1]) {
          const pBase = this.pointOnStation(station, -0.2 * vScale, side * halfW * 0.85);
          const pTip = this.pointOnStation(station, -3.2 * vScale, side * (halfW * 1.45));
          ctx.beginPath();
          ctx.moveTo(pBase.x, pBase.y);
          ctx.lineTo(pTip.x, pTip.y);
          ctx.strokeStyle = palette.boneEdge;
          ctx.lineWidth = 0.75 * s;
          ctx.stroke();
        }
      }

      // Tall serrated dorsal fin-spine ridge
      if (t >= 0.05 && t <= 0.86) {
        const spineFront = this.pointOnStation(station, frontLen * 0.82, 0);
        const spineLeft = this.pointOnStation(station, -0.8 * vScale, halfW * 0.28);
        const spineTail = this.pointOnStation(station, -backLen * 1.38, 0);
        const spineRight = this.pointOnStation(station, -0.8 * vScale, -halfW * 0.28);
        ctx.beginPath();
        ctx.moveTo(spineFront.x, spineFront.y);
        ctx.lineTo(spineLeft.x, spineLeft.y);
        ctx.lineTo(spineTail.x, spineTail.y);
        ctx.lineTo(spineRight.x, spineRight.y);
        ctx.closePath();
        ctx.fillStyle = palette.boneMid;
        ctx.strokeStyle = palette.coreLine;
        ctx.lineWidth = 0.55 * s;
        ctx.fill();
        ctx.stroke();
      }

      const nearPulse = Math.abs(t - pulseA) < 0.08 || Math.abs(t - pulseB) < 0.08;
      ctx.beginPath();
      ctx.arc(station.x, station.y, (nearPulse ? 1.55 : 1.0) * Math.max(0.6, vScale), 0, Math.PI * 2);
      ctx.fillStyle = nearPulse ? palette.eyeCore : palette.jointNode;
      ctx.fill();
    }
  }

  private drawTailHalberd(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    const tail = this.stations[this.stations.length - 1];
    const root = this.pointOnStation(tail, 2.0 * scale, 0);
    const spearTip = this.pointOnStation(tail, -25.0 * scale, 0);
    const baseLeft = this.pointOnStation(tail, -2.8 * scale, 2.6 * scale);
    const baseRight = this.pointOnStation(tail, -2.8 * scale, -2.6 * scale);

    // 2 outer forward-hooked crescent scythes + 2 swept rear barbs
    for (const side of [-1, 1]) {
      // Forward-hooked outer scythe
      const outerOrigin = this.pointOnStation(tail, 0.5 * scale, side * 1.5 * scale);
      const outerFlare = this.pointOnStation(tail, -3.5 * scale, side * 9.5 * scale);
      const outerTip = this.pointOnStation(tail, -11.5 * scale, side * 9.2 * scale);
      const outerInner = this.pointOnStation(tail, -7.2 * scale, side * 2.5 * scale);

      ctx.beginPath();
      ctx.moveTo(outerOrigin.x, outerOrigin.y);
      ctx.quadraticCurveTo(outerFlare.x, outerFlare.y, outerTip.x, outerTip.y);
      ctx.lineTo(outerInner.x, outerInner.y);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.95 * scale;
      ctx.fill();
      ctx.stroke();

      // Rear swept barb
      const rearOrigin = this.pointOnStation(tail, -5.5 * scale, side * 1.2 * scale);
      const rearFlare = this.pointOnStation(tail, -10.5 * scale, side * 6.0 * scale);
      const rearTip = this.pointOnStation(tail, -16.0 * scale, side * 5.8 * scale);
      const rearInner = this.pointOnStation(tail, -12.0 * scale, side * 1.5 * scale);

      ctx.beginPath();
      ctx.moveTo(rearOrigin.x, rearOrigin.y);
      ctx.quadraticCurveTo(rearFlare.x, rearFlare.y, rearTip.x, rearTip.y);
      ctx.lineTo(rearInner.x, rearInner.y);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.85 * scale;
      ctx.fill();
      ctx.stroke();
    }

    // Central armor-piercing executioner spear
    ctx.beginPath();
    ctx.moveTo(root.x, root.y);
    ctx.lineTo(baseLeft.x, baseLeft.y);
    ctx.lineTo(spearTip.x, spearTip.y);
    ctx.lineTo(baseRight.x, baseRight.y);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.05 * scale;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(root.x, root.y);
    ctx.lineTo(spearTip.x, spearTip.y);
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 0.9 * scale;
    ctx.stroke();
  }

  private drawHead(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const size = 1.48 * state.scale;
    const jaw = clamp(state.jawOpen ?? 0.12, 0, 1);
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    // 1. Throat plasma core glow when open maw is snarling/biting or lunging
    if (jaw > 0.18 || charge > 0.2) {
      const intensity = Math.max(jaw, charge);
      const glowAlpha = clamp((intensity - 0.15) / 0.85, 0, 1);
      ctx.save();
      ctx.globalAlpha *= glowAlpha * 0.78;
      ctx.beginPath();
      ctx.ellipse(9.5 * size, 0, 7.5 * size, 3.6 * size * jaw + 1.4 * size, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();
      ctx.restore();
    }

    // 2. Stage 2 Inner Maxilla Fang Jaws (articulated inside outer pincers)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(2.5 * size, side * 2.4 * size);
      ctx.rotate(side * (0.03 + jaw * 0.20));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(13.5 * size, side * 1.4 * size);
      ctx.lineTo(17.5 * size, -side * 0.9 * size);
      ctx.lineTo(12.2 * size, -side * 0.1 * size);
      ctx.lineTo(11.4 * size, -side * 1.2 * size);
      ctx.lineTo(7.5 * size, side * 0.1 * size);
      ctx.lineTo(6.6 * size, -side * 0.9 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.75 * size;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3. Stage 1 Outer Heavy Serrated Mandibles (4 hooked inner fangs + outer barb)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-2.0 * size, side * 4.5 * size);
      ctx.rotate(side * (0.07 + jaw * 0.40));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(6.0 * size, side * 3.4 * size);
      // Outer mandible barb
      ctx.lineTo(9.8 * size, side * 4.6 * size);
      ctx.lineTo(8.8 * size, side * 3.1 * size);
      ctx.quadraticCurveTo(16.2 * size, side * 3.4 * size, 23.5 * size, -side * 1.5 * size);
      // 4 inward-facing serrated fang teeth
      ctx.lineTo(18.0 * size, -side * 0.3 * size);
      ctx.lineTo(17.2 * size, -side * 1.7 * size);
      ctx.lineTo(14.0 * size, -side * 0.1 * size);
      ctx.lineTo(13.2 * size, -side * 1.5 * size);
      ctx.lineTo(9.8 * size, side * 0.1 * size);
      ctx.lineTo(9.0 * size, -side * 1.1 * size);
      ctx.lineTo(5.6 * size, side * 0.3 * size);
      ctx.lineTo(4.8 * size, -side * 0.7 * size);
      ctx.lineTo(1.5 * size, side * 0.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.05 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(6.0 * size, side * 3.4 * size);
      ctx.quadraticCurveTo(16.2 * size, side * 3.4 * size, 23.5 * size, -side * 1.5 * size);
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.85 * size;
      ctx.stroke();

      ctx.restore();
    }

    // 4. Crown of 4 Swept Horns & Sub-orbital Jugal Spikes
    for (const side of [-1, 1]) {
      // Sub-orbital jugal spike
      ctx.beginPath();
      ctx.moveTo(-1.0 * size, side * 5.6 * size);
      ctx.lineTo(-9.5 * size, side * 9.8 * size);
      ctx.lineTo(-6.2 * size, side * 4.8 * size);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.85 * size;
      ctx.fill();
      ctx.stroke();

      // Secondary wider temporal horn
      ctx.beginPath();
      ctx.moveTo(-3.8 * size, side * 5.2 * size);
      ctx.quadraticCurveTo(-11.2 * size, side * 11.4 * size, -17.5 * size, side * 13.6 * size);
      ctx.quadraticCurveTo(-12.5 * size, side * 9.0 * size, -7.2 * size, side * 4.4 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.9 * size;
      ctx.fill();
      ctx.stroke();

      // Primary long swept occipital horn
      ctx.beginPath();
      ctx.moveTo(-6.0 * size, side * 4.2 * size);
      ctx.bezierCurveTo(-12.5 * size, side * 8.6 * size, -20.5 * size, side * 12.2 * size, -28.0 * size, side * 12.8 * size);
      ctx.bezierCurveTo(-20.8 * size, side * 8.2 * size, -13.8 * size, side * 4.4 * size, -9.0 * size, side * 2.2 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.05 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-8.5 * size, side * 5.0 * size);
      ctx.quadraticCurveTo(-17.0 * size, side * 9.6 * size, -25.8 * size, side * 12.0 * size);
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.75 * size;
      ctx.stroke();
    }

    // 5. Angular Faceted Apex Predator Cranium
    ctx.beginPath();
    ctx.moveTo(21.5 * size, 0);
    ctx.lineTo(14.8 * size, -2.1 * size);
    ctx.lineTo(10.0 * size, -4.6 * size);
    ctx.lineTo(3.4 * size, -7.2 * size);
    ctx.lineTo(-4.6 * size, -6.5 * size);
    ctx.lineTo(-8.5 * size, -4.5 * size);
    ctx.lineTo(-12.8 * size, -5.2 * size);
    ctx.lineTo(-14.6 * size, 0);
    ctx.lineTo(-12.8 * size, 5.2 * size);
    ctx.lineTo(-8.5 * size, 4.5 * size);
    ctx.lineTo(-4.6 * size, 6.5 * size);
    ctx.lineTo(3.4 * size, 7.2 * size);
    ctx.lineTo(10.0 * size, 4.6 * size);
    ctx.lineTo(14.8 * size, 2.1 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.3 * size;
    ctx.fill();
    ctx.stroke();

    // Brow armor plates & dual-slit apex hunter eyes
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(13.5 * size, side * 1.4 * size);
      ctx.lineTo(4.0 * size, side * 6.2 * size);
      ctx.lineTo(-5.4 * size, side * 5.2 * size);
      ctx.lineTo(1.2 * size, side * 2.0 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.7 * size;
      ctx.fill();
      ctx.stroke();

      // Primary visor eye halo + core
      ctx.beginPath();
      ctx.moveTo(7.8 * size, side * 2.7 * size);
      ctx.lineTo(3.3 * size, side * 5.0 * size);
      ctx.lineTo(1.4 * size, side * 3.7 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(7.2 * size, side * 2.9 * size);
      ctx.lineTo(3.5 * size, side * 4.6 * size);
      ctx.lineTo(2.2 * size, side * 3.7 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeCore;
      ctx.fill();

      // Secondary rear tactical sensor slit
      ctx.beginPath();
      ctx.moveTo(0.8 * size, side * 3.6 * size);
      ctx.lineTo(-2.2 * size, side * 4.8 * size);
      ctx.lineTo(-1.4 * size, side * 3.9 * size);
      ctx.closePath();
      ctx.fillStyle = palette.coreLine;
      ctx.fill();
    }

    // Nasal spear crest & sagittal plasma vent
    ctx.beginPath();
    ctx.moveTo(18.2 * size, 0);
    ctx.lineTo(10.5 * size, -1.3 * size);
    ctx.lineTo(3.2 * size, 0);
    ctx.lineTo(10.5 * size, 1.3 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneMid;
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 0.7 * size;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0.8 * size, 0);
    ctx.lineTo(-10.0 * size, 0);
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 1.35 * size;
    ctx.stroke();

    ctx.restore();

    // 6. Articulated cervical lock plate bridging cranium base into spine
    const s0 = this.stations[0];
    const s1 = this.stations[Math.min(2, this.stations.length - 1)];
    const scuteFront = this.pointOnStation(s0, 3.4 * size, 0);
    const scuteLeft = this.pointOnStation(s0, -1.6 * size, s0.width * 0.95);
    const scuteRight = this.pointOnStation(s0, -1.6 * size, -s0.width * 0.95);
    const scuteBack = this.pointOnStation(s1, -1.4 * size, 0);
    ctx.beginPath();
    ctx.moveTo(scuteFront.x, scuteFront.y);
    ctx.lineTo(scuteLeft.x, scuteLeft.y);
    ctx.lineTo(scuteBack.x, scuteBack.y);
    ctx.lineTo(scuteRight.x, scuteRight.y);
    ctx.closePath();
    ctx.fillStyle = palette.boneMid;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 0.75 * size;
    ctx.fill();
    ctx.stroke();
  }
}

type PreviewPose = 'straight' | 'shallow curve' | '45 degree turn' | '90 degree turn' | 'S curve' | 'circle' | 'figure eight';

/** Development helper used by dragon-geometry-preview.html. */
export function drawDragonGeometryPreview(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const TARGET_W = 1040;
  const TARGET_H = 720;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const rect = canvas.getBoundingClientRect();
  const cssWidth = rect.width > 4 ? rect.width : TARGET_W;
  const cssHeight = rect.height > 4 ? rect.height : TARGET_H;

  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = '#071d38';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const entries: Array<{ kind: 'leviathan' | 'behemoth'; pose: PreviewPose; label: string }> = [
    { kind: 'leviathan', pose: 'straight', label: 'LEVIATHAN — STRAIGHT' },
    { kind: 'leviathan', pose: '45 degree turn', label: 'LEVIATHAN — BITE TURN' },
    { kind: 'leviathan', pose: 'S curve', label: 'LEVIATHAN — S CURVE' },
    { kind: 'leviathan', pose: 'circle', label: 'LEVIATHAN — COIL' },
    { kind: 'behemoth', pose: 'straight', label: 'BEHEMOTH — STRAIGHT' },
    { kind: 'behemoth', pose: '45 degree turn', label: 'BEHEMOTH — BULL CHARGE' },
    { kind: 'behemoth', pose: 'S curve', label: 'BEHEMOTH — STALKING' },
  ];
  const columns = cssWidth < 760 ? 1 : cssWidth < 960 ? 2 : 3;
  const cellWidth = cssWidth / columns;
  const cellHeight = cssHeight / Math.ceil(entries.length / columns);
  const leviathan = new DragonProceduralRenderer();
  const behemoth = new BehemothProceduralRenderer();

  entries.forEach(({ kind, pose, label }, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const centerX = column * cellWidth + cellWidth * 0.56;
    const centerY = row * cellHeight + cellHeight * 0.5;
    const scale = Math.min(cellWidth, cellHeight) / 480;

    if (kind === 'behemoth') {
      const state = createBehemothPreviewState(pose, centerX, centerY, scale);
      behemoth.draw(ctx, state);
      ctx.fillStyle = '#fdba74';
    } else {
      const state = createPreviewState(pose, centerX, centerY, scale);
      leviathan.draw(ctx, state);
      ctx.fillStyle = '#9ec8ef';
    }
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(label, column * cellWidth + 16, row * cellHeight + 22);
  });
}

function createBehemothPreviewState(pose: PreviewPose, centerX: number, centerY: number, scale: number): BehemothCanvasRenderState {
  const count = 26;
  const spacing = 8.4 * scale;
  const bodyX = new Float32Array(count);
  const bodyY = new Float32Array(count);
  const length = (count - 1) * spacing;

  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    const local = previewPoint(pose, t, length);
    bodyX[index] = centerX + local.x;
    bodyY[index] = centerY + local.y;
  }
  const dx = bodyX[0] - bodyX[1];
  const dy = bodyY[0] - bodyY[1];
  const renderScale = 1.27;
  const originX = bodyX[0];
  const originY = bodyY[0];

  const legAt = (t: number, side: number, forward: number, lateral: number) => {
    const idx = Math.round(t * (count - 1));
    const prev = Math.max(0, idx - 1);
    const next = Math.min(count - 1, idx + 1);
    const tx = bodyX[prev] - bodyX[next];
    const ty = bodyY[prev] - bodyY[next];
    const mag = Math.hypot(tx, ty) || 1;
    const ux = tx / mag;
    const uy = ty / mag;
    const nx = -uy;
    const ny = ux;
    const sx = originX + (bodyX[idx] - originX) * renderScale;
    const sy = originY + (bodyY[idx] - originY) * renderScale;
    const eff = scale * renderScale;
    return {
      footX: sx + ux * forward * eff + nx * side * lateral * eff,
      footY: sy + uy * forward * eff + ny * side * lateral * eff,
      lift: 0,
    };
  };

  return {
    x: bodyX[0],
    y: bodyY[0],
    heading: Math.atan2(dy, dx),
    scale,
    viewportWidth: 1200,
    bodyX,
    bodyY,
    stationCount: count,
    motionAmount: 0.72,
    breathPhase: 0.8,
    chargeAmount: pose === '45 degree turn' ? 0.95 : 0.15,
    jawOpen: pose === '45 degree turn' ? 0.85 : 0.2,
    legs: [
      legAt(0.19, -1, 18, 54),
      legAt(0.19, 1, 24, 54),
      legAt(0.56, -1, 12, 46),
      legAt(0.56, 1, 2, 46),
    ],
    isDark: true,
  };
}

function createPreviewState(pose: PreviewPose, centerX: number, centerY: number, scale: number): DragonCanvasRenderState {
  const count = 58;
  const spacing = 8.8 * scale;
  const bodyX = new Float32Array(count);
  const bodyY = new Float32Array(count);
  const length = (count - 1) * spacing;

  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    const local = previewPoint(pose, t, length);
    bodyX[index] = centerX + local.x;
    bodyY[index] = centerY + local.y;
  }
  const dx = bodyX[0] - bodyX[1];
  const dy = bodyY[0] - bodyY[1];
  return {
    x: bodyX[0],
    y: bodyY[0],
    heading: Math.atan2(dy, dx),
    scale,
    viewportWidth: 1200,
    bodyX,
    bodyY,
    stationCount: count,
    motionAmount: 0.65,
    wingPhase: 1.1,
    travelPhase: 2.1,
    breathPhase: 0.9,
    jawOpen: pose === '45 degree turn' || pose === 'S curve' ? 0.9 : 0.18,
    isDark: true,
  };
}

function previewPoint(pose: PreviewPose, t: number, length: number): Point {
  const back = t * length;
  switch (pose) {
    case 'straight':
      return { x: length * 0.46 - back, y: 0 };
    case 'shallow curve':
      return { x: length * 0.42 - back, y: Math.sin(t * Math.PI) * length * 0.16 };
    case '45 degree turn': {
      const angle = t * Math.PI * 0.27;
      const radius = length / (Math.PI * 0.27);
      return { x: length * 0.43 - Math.sin(angle) * radius, y: -radius + Math.cos(angle) * radius };
    }
    case '90 degree turn': {
      const angle = t * Math.PI * 0.52;
      const radius = length / (Math.PI * 0.52);
      return { x: length * 0.4 - Math.sin(angle) * radius, y: -radius + Math.cos(angle) * radius };
    }
    case 'S curve':
      return { x: length * 0.46 - back, y: Math.sin(t * Math.PI * 2) * length * 0.18 };
    case 'circle': {
      const angle = -Math.PI * 0.12 + t * Math.PI * 1.66;
      const radius = length / (Math.PI * 1.66);
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    }
    case 'figure eight': {
      const angle = -Math.PI * 0.22 + t * Math.PI * 2.12;
      const radius = length / 4.5;
      return { x: Math.sin(angle) * radius, y: Math.sin(angle * 2) * radius * 0.58 };
    }
  }
}
