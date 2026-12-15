import type { BehemothLegPose } from './behemothProceduralRenderer';

export type KyuubiCanvasRenderState = {
  x: number;
  y: number;
  heading: number;
  scale: number;
  viewportWidth: number;
  bodyX: Float32Array;
  bodyY: Float32Array;
  stationCount: number;
  motionAmount: number;
  travelPhase?: number;
  breathPhase?: number;
  chargeAmount?: number;
  energyScale?: number;
  jawOpen?: number;
  legs: readonly [BehemothLegPose, BehemothLegPose, BehemothLegPose, BehemothLegPose];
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
  foxfire: string;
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
for (let i = 0; i < 14; i += 1) {
  RIB_STATIONS.push(Number((0.08 + (i / 13) * 0.41).toFixed(3)));
}

const VERTEBRA_COUNT = 26;

/**
 * Apex Phantom Mecha-Kyuubi procedural renderer.
 * Built with full multi-layered bone armor density: 4 analytical-IK digitigrade
 * stepping limbs with tapered bone struts + paw scythe-blades, swept scapular
 * shoulder plates, 14 hollow razor-ribs with costal barbs, 26 winged vertebrae,
 * 9 fanning segmented bone-tails tipped with 3-blade Kitsunebi foxfire scythes,
 * and a long-eared dual-jaw lupine predator skull.
 */
export class KyuubiProceduralRenderer {
  private stations: SpineStation[] = [];

  draw(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState) {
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
    if (!state.isDark) ctx.globalAlpha = 0.90;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    this.drawSteppingLimbs(ctx, state, palette, origin, renderScale);
    this.drawDorsalShoulderBlades(ctx, state, palette);
    this.drawNineSegmentedTails(ctx, state, palette);
    this.drawRibcage(ctx, state, palette);
    this.drawSpinalConduit(ctx, state, palette);
    this.drawVertebrae(ctx, state, palette);
    this.drawHead(ctx, state, palette);
    ctx.restore();
  }

  private palette(isDark: boolean): Palette {
    return isDark
      ? {
        boneDark: 'rgba(18, 9, 32, 0.96)',
        boneMid: 'rgba(44, 20, 72, 0.92)',
        boneLight: 'rgba(233, 213, 255, 0.95)',
        boneEdge: 'rgba(192, 132, 252, 0.84)',
        bladeFill: 'rgba(28, 13, 48, 0.90)',
        coreGlow: 'rgba(192, 132, 252, 0.34)',
        coreLine: '#fdf4ff',
        jointNode: '#e879f9',
        foxfire: '#e879f9',
        eyeGlow: 'rgba(232, 121, 249, 0.62)',
        eyeCore: '#ffffff',
      }
      : {
        boneDark: 'rgba(46, 20, 76, 0.86)',
        boneMid: 'rgba(78, 36, 118, 0.78)',
        boneLight: 'rgba(126, 34, 206, 0.92)',
        boneEdge: 'rgba(147, 51, 234, 0.82)',
        bladeFill: 'rgba(60, 28, 96, 0.72)',
        coreGlow: 'rgba(147, 51, 234, 0.24)',
        coreLine: '#9333ea',
        jointNode: '#a855f7',
        foxfire: '#c026d3',
        eyeGlow: 'rgba(192, 38, 211, 0.40)',
        eyeCore: '#fdf4ff',
      };
  }

  private buildStations(state: KyuubiCanvasRenderState) {
    const visualCount = 58;
    const stations: SpineStation[] = [];
    const sourceLast = Math.max(1, state.stationCount - 1);
    const maxWidth = 25 * state.scale;
    const neckEndT = 0.13;
    const headSize = 1.46 * state.scale;
    const breathPhase = state.breathPhase ?? 0;

    const headBaseX = state.x - 11.4 * headSize * Math.cos(state.heading);
    const headBaseY = state.y - 11.4 * headSize * Math.sin(state.heading);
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
        const mag = Math.hypot(dx, dy) || 1;
        tangentX = -dx / mag;
        tangentY = -dy / mag;
      } else {
        const sourcePosition = t * sourceLast;
        x = this.sampleCatmull(state.bodyX, state.stationCount, sourcePosition);
        y = this.sampleCatmull(state.bodyY, state.stationCount, sourcePosition);
        const dx = this.sampleCatmullDerivative(state.bodyX, state.stationCount, sourcePosition);
        const dy = this.sampleCatmullDerivative(state.bodyY, state.stationCount, sourcePosition);
        const mag = Math.hypot(dx, dy) || 1;
        tangentX = -dx / mag;
        tangentY = -dy / mag;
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
      [0, 0.25],
      [0.09, 0.56],
      [0.20, 1.0],
      [0.37, 0.80],
      [0.53, 0.54],
      [0.70, 0.22],
      [1, 0.10],
    ];
    let w = profile[profile.length - 1][1] * maximum;
    for (let i = 1; i < profile.length; i += 1) {
      const [endT, endW] = profile[i];
      if (t <= endT) {
        const [startT, startW] = profile[i - 1];
        const blend = smoothstep((t - startT) / (endT - startT));
        w = (startW + (endW - startW) * blend) * maximum;
        break;
      }
    }
    return w * (1 + Math.sin(breathPhase) * (t > 0.08 && t < 0.50 ? 0.045 : 0));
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

  private drawBoneStrut(
    ctx: CanvasRenderingContext2D,
    start: Point,
    end: Point,
    startWidth: number,
    endWidth: number,
    palette: Palette,
    edgeColor = palette.boneLight,
    lineW = 0.85,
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
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = lineW;
    ctx.fill();
    ctx.stroke();
  }

  private drawSteppingLimbs(
    ctx: CanvasRenderingContext2D,
    state: KyuubiCanvasRenderState,
    palette: Palette,
    origin: SpineStation,
    renderScale: number,
  ) {
    const s = state.scale;
    const frontSt = this.sampleStationAt(0.17);
    const rearSt = this.sampleStationAt(0.50);

    const configs = [
      { station: frontSt, side: -1, isFront: true, leg: state.legs[0] },
      { station: frontSt, side: 1, isFront: true, leg: state.legs[1] },
      { station: rearSt, side: -1, isFront: false, leg: state.legs[2] },
      { station: rearSt, side: 1, isFront: false, leg: state.legs[3] },
    ];

    for (const { station, side, isFront, leg } of configs) {
      const socket = this.pointOnStation(station, 0, side * station.width * 0.44);
      const footX = origin.x + (leg.footX - origin.x) / renderScale;
      const footY = origin.y + (leg.footY - origin.y) / renderScale;

      const l1 = (isFront ? 22 : 20) * s;
      const l2 = (isFront ? 22 : 21) * s;
      const dx = footX - socket.x;
      const dy = footY - socket.y;
      const rawDist = Math.hypot(dx, dy) || 1;
      const maxReach = (l1 + l2) * 0.96;
      const dist = clamp(rawDist, 8 * s, maxReach);
      const clampedFoot: Point = rawDist > maxReach
        ? { x: socket.x + (dx / rawDist) * maxReach, y: socket.y + (dy / rawDist) * maxReach }
        : { x: footX, y: footY };

      const cosAngle = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
      const bendDir = isFront ? -side : side;
      const baseAngle = Math.atan2(clampedFoot.y - socket.y, clampedFoot.x - socket.x);
      const elbowAngle = baseAngle + bendDir * Math.acos(cosAngle);
      const elbow: Point = {
        x: socket.x + Math.cos(elbowAngle) * l1,
        y: socket.y + Math.sin(elbowAngle) * l1,
      };

      if (leg.lift > 0.08) {
        ctx.save();
        ctx.strokeStyle = palette.coreGlow;
        ctx.lineWidth = 1.4 * s;
        ctx.beginPath();
        ctx.arc(clampedFoot.x, clampedFoot.y, (5 + leg.lift * 4) * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Tapered humerus & forearm bone struts
      this.drawBoneStrut(ctx, socket, elbow, 2.5 * s, 1.8 * s, palette);
      this.drawBoneStrut(ctx, elbow, clampedFoot, 1.9 * s, 1.35 * s, palette);

      // Filled elbow/hock dagger spur blade
      const spurTip = {
        x: elbow.x - station.tangentX * 10 * s + station.normalX * side * 4.5 * s,
        y: elbow.y - station.tangentY * 10 * s + station.normalY * side * 4.5 * s,
      };
      const elDx = elbow.x - socket.x;
      const elDy = elbow.y - socket.y;
      const elMag = Math.hypot(elDx, elDy) || 1;
      const enX = -elDy / elMag;
      const enY = elDx / elMag;
      ctx.beginPath();
      ctx.moveTo(elbow.x + enX * 1.7 * s, elbow.y + enY * 1.7 * s);
      ctx.lineTo(spurTip.x, spurTip.y);
      ctx.lineTo(elbow.x - enX * 1.7 * s, elbow.y - enY * 1.7 * s);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.8 * s;
      ctx.fill();
      ctx.stroke();

      // Primary curved scythe paw-blade + 2 inner razor claws
      const pawFwdAngle = station.angle + side * 0.16;
      const pfx = Math.cos(pawFwdAngle);
      const pfy = Math.sin(pawFwdAngle);
      const pnx = -pfy * side;
      const pny = pfx * side;
      const clawLen = 13.5 * s;
      ctx.beginPath();
      ctx.moveTo(clampedFoot.x, clampedFoot.y);
      ctx.quadraticCurveTo(
        clampedFoot.x + pfx * clawLen * 0.5 + pnx * 4.5 * s,
        clampedFoot.y + pfy * clawLen * 0.5 + pny * 4.5 * s,
        clampedFoot.x + pfx * clawLen,
        clampedFoot.y + pfy * clawLen,
      );
      ctx.quadraticCurveTo(
        clampedFoot.x + pfx * clawLen * 0.45,
        clampedFoot.y + pfy * clawLen * 0.45,
        clampedFoot.x,
        clampedFoot.y,
      );
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.9 * s;
      ctx.fill();
      ctx.stroke();

      for (const offset of [-0.36, 0.36]) {
        const ca = pawFwdAngle + offset;
        ctx.beginPath();
        ctx.moveTo(clampedFoot.x, clampedFoot.y);
        ctx.lineTo(clampedFoot.x + Math.cos(ca) * 8.5 * s, clampedFoot.y + Math.sin(ca) * 8.5 * s);
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 0.95 * s;
        ctx.stroke();
      }

      for (const j of [socket, elbow, clampedFoot]) {
        ctx.beginPath();
        ctx.arc(j.x, j.y, 1.45 * s, 0, Math.PI * 2);
        ctx.fillStyle = palette.jointNode;
        ctx.fill();
      }
    }
  }

  private drawDorsalShoulderBlades(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const shoulder = this.sampleStationAt(0.18);
    const bend = wrapAngle(this.stations[0].angle - shoulder.angle);
    const outerSide = bend >= 0 ? -1 : 1;
    const turnAmount = clamp(Math.abs(bend) / 1.15, 0, 1);

    for (const side of [-1, 1]) {
      const flare = 1 + (side === outerSide ? 0.14 : -0.05) * turnAmount;
      const span = 22 * state.scale * flare;
      const sweepBack = 28 * state.scale;
      const rootFront = this.pointOnStation(shoulder, 2.4 * state.scale, side * shoulder.width * 0.36);
      const shoulderElbow = this.pointOnStation(shoulder, -2.5 * state.scale, side * (shoulder.width * 0.56 + span * 0.35));
      const tip = this.pointOnStation(shoulder, -sweepBack, side * (shoulder.width * 0.54 + span));
      const notchOuter = this.pointOnStation(shoulder, -sweepBack * 0.72, side * (shoulder.width * 0.54 + span * 0.62));
      const notchInner = this.pointOnStation(shoulder, -sweepBack * 0.45, side * (shoulder.width * 0.56 + span * 0.55));
      const rootBack = this.pointOnStation(shoulder, -9.0 * state.scale, side * shoulder.width * 0.3);

      ctx.beginPath();
      ctx.moveTo(rootFront.x, rootFront.y);
      ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
      ctx.lineTo(notchOuter.x, notchOuter.y);
      ctx.lineTo(notchInner.x, notchInner.y);
      ctx.lineTo(rootBack.x, rootBack.y);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.95 * state.scale;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rootFront.x, rootFront.y);
      ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.2 * state.scale;
      ctx.stroke();
    }
  }

  private drawNineSegmentedTails(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const travel = state.travelPhase ?? 0;
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const energy = clamp(state.energyScale ?? 1, 0.35, 1.35);
    const rootSt = this.sampleStationAt(0.53);
    const tailTipSt = this.sampleStationAt(0.98);

    const inertiaAngle = Math.atan2(tailTipSt.y - rootSt.y, tailTipSt.x - rootSt.x);
    const diff = wrapAngle(inertiaAngle - (rootSt.angle + Math.PI));
    const baseTailAngle = rootSt.angle + Math.PI + diff * 0.68;
    const halfFan = 0.96 + charge * 0.42;

    for (let k = -4; k <= 4; k += 1) {
      const norm = k / 4;
      const tailLen = (76 - Math.abs(norm) * 14) * s * (0.95 + energy * 0.08);
      const fanAngle = baseTailAngle + norm * halfFan;
      const segs = 6;

      const ptsX: number[] = [rootSt.x];
      const ptsY: number[] = [rootSt.y];
      let curX = rootSt.x;
      let curY = rootSt.y;
      let curA = fanAngle;

      for (let seg = 1; seg <= segs; seg += 1) {
        const u = seg / segs;
        const sway = Math.sin(travel * 0.68 - u * 2.6 + k * 0.72) * (0.20 + 0.18 * state.motionAmount) * (1 + u * 0.4);
        curA = fanAngle + sway + Math.sin(diff) * u * 0.25;
        const stepLen = (tailLen / segs) * (1.06 - u * 0.12);
        curX += Math.cos(curA) * stepLen;
        curY += Math.sin(curA) * stepLen;
        ptsX.push(curX);
        ptsY.push(curY);
      }

      // Tapered caudal bone segments (`drawBoneStrut`) + barbed joint chevrons
      for (let seg = 0; seg < segs; seg += 1) {
        const u = seg / segs;
        const wStart = (2.1 - u * 1.15 - Math.abs(norm) * 0.35) * s;
        const wEnd = (1.85 - (seg + 1) / segs * 1.15 - Math.abs(norm) * 0.35) * s;
        this.drawBoneStrut(
          ctx,
          { x: ptsX[seg], y: ptsY[seg] },
          { x: ptsX[seg + 1], y: ptsY[seg + 1] },
          Math.max(0.65 * s, wStart),
          Math.max(0.50 * s, wEnd),
          palette,
          k % 2 === 0 ? palette.boneLight : palette.boneEdge,
          0.78 * s,
        );

        if (seg === 2 || seg === 4) {
          const sx = ptsX[seg];
          const sy = ptsY[seg];
          const sdx = ptsX[seg] - ptsX[seg - 1];
          const sdy = ptsY[seg] - ptsY[seg - 1];
          const m = Math.hypot(sdx, sdy) || 1;
          const tx = sdx / m;
          const ty = sdy / m;
          const nx = -ty;
          const ny = tx;
          const bw = (5.0 - seg * 0.55) * s;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(sx + tx * 1.2 * s, sy + ty * 1.2 * s);
            ctx.lineTo(sx - tx * 3.8 * s + nx * side * bw, sy - ty * 3.8 * s + ny * side * bw);
            ctx.lineTo(sx - tx * 1.6 * s, sy - ty * 1.6 * s);
            ctx.closePath();
            ctx.fillStyle = palette.bladeFill;
            ctx.strokeStyle = palette.boneLight;
            ctx.lineWidth = 0.65 * s;
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // 3-blade Curved Kitsunebi Scythe-Flame Finial at tail tip
      const tx = Math.cos(curA);
      const ty = Math.sin(curA);
      const nx = -ty;
      const ny = tx;
      const flameLen = (11.5 + charge * 4) * s * energy;
      const flameW = (4.2 + charge * 1.3) * s * energy;

      ctx.fillStyle = palette.eyeGlow;
      ctx.beginPath();
      ctx.arc(curX + tx * flameLen * 0.35, curY + ty * flameLen * 0.35, flameW * 1.5, 0, Math.PI * 2);
      ctx.fill();

      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(curX, curY);
        ctx.quadraticCurveTo(
          curX + tx * flameLen * 0.45 + nx * side * flameW * 1.15,
          curY + ty * flameLen * 0.45 + ny * side * flameW * 1.15,
          curX + tx * flameLen * 0.72 + nx * side * flameW * 0.65,
          curY + ty * flameLen * 0.72 + ny * side * flameW * 0.65,
        );
        ctx.lineTo(curX + tx * flameLen * 0.35, curY + ty * flameLen * 0.35);
        ctx.closePath();
        ctx.fillStyle = palette.bladeFill;
        ctx.strokeStyle = palette.foxfire;
        ctx.lineWidth = 0.75 * s;
        ctx.fill();
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(curX - tx * 1.8 * s, curY - ty * 1.8 * s);
      ctx.lineTo(curX + tx * flameLen * 0.45 + nx * flameW * 0.55, curY + ty * flameLen * 0.45 + ny * flameW * 0.55);
      ctx.lineTo(curX + tx * flameLen, curY + ty * flameLen);
      ctx.lineTo(curX + tx * flameLen * 0.45 - nx * flameW * 0.55, curY + ty * flameLen * 0.45 - ny * flameW * 0.55);
      ctx.closePath();
      ctx.fillStyle = palette.coreLine;
      ctx.strokeStyle = palette.foxfire;
      ctx.lineWidth = 0.85 * s;
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawRibcage(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const s = state.scale;
    for (const t of RIB_STATIONS) {
      const station = this.sampleStationAt(t);
      const bend = this.localSignedCurvature(t);
      const thoracicFactor = 1 - Math.abs(t - 0.22) * 0.6;
      const rootHalf = (1.35 + 1.1 * clamp(thoracicFactor, 0, 1)) * s;

      for (const side of [-1, 1]) {
        const isOuter = side * bend < 0;
        const bendScale = clamp(1 + (isOuter ? 0.24 : -0.18) * Math.min(1, Math.abs(bend) * 2.2), 0.72, 1.26);
        const reach = station.width * 1.12 * bendScale;
        const sweep = (8.0 + station.width * 0.65) * s;

        const rootFront = this.pointOnStation(station, rootHalf, side * 1.8 * s);
        const archOuter = this.pointOnStation(station, 1.6 * s, side * (reach * 0.72));
        const tip = this.pointOnStation(station, -sweep, side * reach);
        const archInner = this.pointOnStation(station, -sweep * 0.44, side * (reach * 0.62));
        const rootBack = this.pointOnStation(station, -rootHalf, side * 1.8 * s);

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

        ctx.beginPath();
        ctx.moveTo(rootFront.x, rootFront.y);
        ctx.quadraticCurveTo(archOuter.x, archOuter.y, tip.x, tip.y);
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 0.85 * s;
        ctx.stroke();

        if (t >= 0.11 && t <= 0.39) {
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

  private drawSpinalConduit(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const energy = clamp(state.energyScale ?? 1, 0.35, 1.35);
    const torsoStations = this.stations.filter((st) => st.t <= 0.56);
    const centers = torsoStations.map((st) => ({ x: st.x, y: st.y }));

    ctx.save();
    if (energy < 0.9) ctx.globalAlpha *= clamp(energy + 0.15, 0.4, 1);

    ctx.beginPath();
    this.traceOpenSpline(ctx, centers);
    ctx.strokeStyle = palette.coreGlow;
    ctx.lineWidth = (4.6 + charge * 3.4) * s * energy;
    ctx.stroke();

    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = (1.25 + charge * 0.55) * s * Math.max(0.65, energy);
    ctx.stroke();

    // Diamond Foxfire Soul Core at sternum t = 0.21
    const coreSt = this.sampleStationAt(0.21);
    const r = (6.6 + charge * 2.4) * s * energy;
    ctx.fillStyle = palette.eyeGlow;
    ctx.beginPath();
    ctx.arc(coreSt.x, coreSt.y, r * 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.coreLine;
    ctx.strokeStyle = palette.foxfire;
    ctx.lineWidth = 1.1 * s;
    ctx.beginPath();
    ctx.moveTo(coreSt.x + coreSt.tangentX * r * 1.3, coreSt.y + coreSt.tangentY * r * 1.3);
    ctx.lineTo(coreSt.x + coreSt.normalX * r * 0.85, coreSt.y + coreSt.normalY * r * 0.85);
    ctx.lineTo(coreSt.x - coreSt.tangentX * r * 1.3, coreSt.y - coreSt.tangentY * r * 1.3);
    ctx.lineTo(coreSt.x - coreSt.normalX * r * 0.85, coreSt.y - coreSt.normalY * r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawVertebrae(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const travel = state.travelPhase ?? 0;
    const pulse = (travel * 0.08) % 0.56;

    for (let index = VERTEBRA_COUNT - 1; index >= 0; index -= 1) {
      const ratio = index / (VERTEBRA_COUNT - 1);
      const t = 0.02 + ratio * 0.54;
      const station = this.sampleStationAt(t);
      const vScale = (1.14 - ratio * 0.45) * s;
      const halfW = (3.4 + (t > 0.10 && t < 0.46 ? 1.4 : 0)) * vScale;
      const frontLen = 4.2 * vScale;
      const backLen = 3.4 * vScale;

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

      const spineFront = this.pointOnStation(station, frontLen * 0.82, 0);
      const spineLeft = this.pointOnStation(station, -0.8 * vScale, halfW * 0.28);
      const spineTail = this.pointOnStation(station, -backLen * 1.42, 0);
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

      const nearPulse = Math.abs(t - pulse) < 0.08;
      ctx.beginPath();
      ctx.arc(station.x, station.y, (nearPulse ? 1.55 : 0.95) * Math.max(0.6, vScale), 0, Math.PI * 2);
      ctx.fillStyle = nearPulse ? palette.eyeCore : palette.jointNode;
      ctx.fill();
    }
  }

  private drawHead(ctx: CanvasRenderingContext2D, state: KyuubiCanvasRenderState, palette: Palette) {
    const size = 1.46 * state.scale;
    const jaw = clamp(state.jawOpen ?? 0.12, 0, 1);
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const pinBack = state.motionAmount * 0.14 + charge * 0.20;

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    if (jaw > 0.18 || charge > 0.2) {
      const intensity = Math.max(jaw, charge);
      ctx.save();
      ctx.globalAlpha *= clamp((intensity - 0.15) / 0.85, 0, 1) * 0.78;
      ctx.beginPath();
      ctx.ellipse(9.5 * size, 0, 7.5 * size, 3.6 * size * jaw + 1.4 * size, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();
      ctx.restore();
    }

    // Inner Maxilla Fang Jaws
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(2.5 * size, side * 2.3 * size);
      ctx.rotate(side * (0.03 + jaw * 0.20));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(13.2 * size, side * 1.3 * size);
      ctx.lineTo(17.2 * size, -side * 0.8 * size);
      ctx.lineTo(12.0 * size, -side * 0.1 * size);
      ctx.lineTo(11.2 * size, -side * 1.1 * size);
      ctx.lineTo(7.4 * size, side * 0.1 * size);
      ctx.lineTo(6.4 * size, -side * 0.8 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.75 * size;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Heavy Serrated Outer Lupine Mandibles
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-2.0 * size, side * 4.4 * size);
      ctx.rotate(side * (0.07 + jaw * 0.40));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(5.8 * size, side * 3.2 * size);
      ctx.lineTo(9.4 * size, side * 4.4 * size);
      ctx.lineTo(8.4 * size, side * 2.9 * size);
      ctx.quadraticCurveTo(16.0 * size, side * 3.1 * size, 23.0 * size, -side * 1.4 * size);
      ctx.lineTo(17.6 * size, -side * 0.2 * size);
      ctx.lineTo(16.8 * size, -side * 1.6 * size);
      ctx.lineTo(13.6 * size, -side * 0.1 * size);
      ctx.lineTo(12.8 * size, -side * 1.4 * size);
      ctx.lineTo(9.4 * size, side * 0.1 * size);
      ctx.lineTo(8.6 * size, -side * 1.0 * size);
      ctx.lineTo(5.4 * size, side * 0.3 * size);
      ctx.lineTo(4.6 * size, -side * 0.6 * size);
      ctx.lineTo(1.5 * size, side * 0.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.05 * size;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Sub-orbital Jugal Cheek Spikes + Armored Swept Fox-Ear Sabers
    for (const side of [-1, 1]) {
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

      // Long curved armored fox-ear saber
      const earTipX = (-24.5 - pinBack * 7) * size;
      const earTipY = side * (16.2 - pinBack * 4) * size;
      ctx.beginPath();
      ctx.moveTo(-2.5 * size, side * 4.6 * size);
      ctx.bezierCurveTo(-10.0 * size, side * 9.5 * size, -17.5 * size, side * 14.0 * size, earTipX, earTipY);
      ctx.bezierCurveTo(-18.5 * size, side * 9.8 * size, -12.5 * size, side * 6.5 * size, -8.5 * size, side * 3.8 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.0 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-6.2 * size, side * 5.6 * size);
      ctx.quadraticCurveTo(-15.0 * size, side * 11.2 * size, earTipX * 0.90, earTipY * 0.90);
      ctx.strokeStyle = palette.foxfire;
      ctx.lineWidth = 0.85 * size;
      ctx.stroke();
    }

    // Faceted Narrow Lupine Predator Cranium
    ctx.beginPath();
    ctx.moveTo(22.0 * size, 0);
    ctx.lineTo(14.8 * size, -2.0 * size);
    ctx.lineTo(9.8 * size, -4.2 * size);
    ctx.lineTo(3.0 * size, -6.8 * size);
    ctx.lineTo(-4.8 * size, -6.4 * size);
    ctx.lineTo(-8.8 * size, -4.6 * size);
    ctx.lineTo(-12.8 * size, -5.2 * size);
    ctx.lineTo(-14.2 * size, 0);
    ctx.lineTo(-12.8 * size, 5.2 * size);
    ctx.lineTo(-8.8 * size, 4.6 * size);
    ctx.lineTo(-4.8 * size, 6.4 * size);
    ctx.lineTo(3.0 * size, 6.8 * size);
    ctx.lineTo(9.8 * size, 4.2 * size);
    ctx.lineTo(14.8 * size, 2.0 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.3 * size;
    ctx.fill();
    ctx.stroke();

    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(13.5 * size, side * 1.3 * size);
      ctx.lineTo(3.8 * size, side * 6.0 * size);
      ctx.lineTo(-5.2 * size, side * 5.0 * size);
      ctx.lineTo(1.2 * size, side * 1.9 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.7 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(7.8 * size, side * 2.6 * size);
      ctx.lineTo(3.3 * size, side * 4.9 * size);
      ctx.lineTo(1.4 * size, side * 3.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(7.2 * size, side * 2.8 * size);
      ctx.lineTo(3.5 * size, side * 4.5 * size);
      ctx.lineTo(2.2 * size, side * 3.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeCore;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0.8 * size, side * 3.5 * size);
      ctx.lineTo(-2.2 * size, side * 4.7 * size);
      ctx.lineTo(-1.4 * size, side * 3.8 * size);
      ctx.closePath();
      ctx.fillStyle = palette.foxfire;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(18.5 * size, 0);
    ctx.lineTo(10.5 * size, -1.2 * size);
    ctx.lineTo(3.2 * size, 0);
    ctx.lineTo(10.5 * size, 1.2 * size);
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
    ctx.lineWidth = 1.3 * size;
    ctx.stroke();

    ctx.restore();

    const s0 = this.stations[0];
    const s1 = this.stations[Math.min(2, this.stations.length - 1)];
    const scuteFront = this.pointOnStation(s0, 3.4 * size, 0);
    const scuteLeft = this.pointOnStation(s0, -1.6 * size, s0.width * 0.92);
    const scuteRight = this.pointOnStation(s0, -1.6 * size, -s0.width * 0.92);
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
