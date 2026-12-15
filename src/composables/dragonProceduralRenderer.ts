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

const RIB_STATIONS = [
  0.065, 0.102, 0.140, 0.180, 0.220, 0.262, 0.305, 0.348,
  0.392, 0.436, 0.480, 0.525, 0.570, 0.614, 0.656, 0.698, 0.728,
];

const CAUDAL_SPURS = [0.755, 0.790, 0.825, 0.860, 0.895, 0.930];

const VERTEBRA_COUNT = 26;

/**
 * Canvas-only visual layer for the Astral / Mecha Leviathan skeleton.
 * Renders an open ribcage, katana stabilizer fin-blades, interlocking vertebrae,
 * glowing spinal conduit, halberd tail, and dynamic split-mandible skull.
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

    this.drawFinBlades(ctx, state, palette);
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

  /**
   * Resample the simulation trail into an unbroken anatomical centerline.
   * A cubic Hermite spline bridges the head cranium base into the cervical
   * column with continuous C1 tangent matching.
   */
  private buildStations(state: DragonCanvasRenderState) {
    const visualCount = state.viewportWidth < 1024 ? 52 : 72;
    const stations: SpineStation[] = [];
    const sourceLast = Math.max(1, state.stationCount - 1);
    const maxWidth = 23 * state.scale;
    const neckEndT = 0.14;
    const size = 1.26 * state.scale;

    const headBaseX = state.x - 13.5 * size * Math.cos(state.heading);
    const headBaseY = state.y - 13.5 * size * Math.sin(state.heading);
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
        width: this.widthAt(t, maxWidth),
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

  private widthAt(t: number, maximum: number) {
    const profile: Array<[number, number]> = [
      [0, 0.22],
      [0.07, 0.28],
      [0.14, 0.72],
      [0.21, 1.0],
      [0.34, 0.84],
      [0.50, 0.56],
      [0.66, 0.34],
      [0.82, 0.17],
      [0.94, 0.07],
      [1, 0.03],
    ];

    for (let index = 1; index < profile.length; index += 1) {
      const [endT, endWidth] = profile[index];
      if (t <= endT) {
        const [startT, startWidth] = profile[index - 1];
        const blend = smoothstep((t - startT) / (endT - startT));
        return (startWidth + (endWidth - startWidth) * blend) * maximum;
      }
    }
    return profile[profile.length - 1][1] * maximum;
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

  private drawFinBlades(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const pectoralPrimary = this.sampleStationAt(0.165);
    const pectoralSecondary = this.sampleStationAt(0.21);
    const pelvic = this.sampleStationAt(0.55);

    const bend = wrapAngle(this.stations[0].angle - pectoralPrimary.angle);
    const outerSide = bend >= 0 ? -1 : 1;
    const turnAmount = clamp(Math.abs(bend) / 1.15, 0, 1);
    const wave = Math.sin(state.wingPhase * 0.9) * state.motionAmount * 2.2 * state.scale;

    for (const side of [-1, 1]) {
      const flare = 1 + (side === outerSide ? 0.15 : -0.06) * turnAmount;
      this.drawKatanaBlade(
        ctx,
        pectoralPrimary,
        side,
        36 * state.scale * flare,
        38 * state.scale + wave * 0.6,
        state.scale,
        palette,
        true,
      );
      this.drawKatanaBlade(
        ctx,
        pectoralSecondary,
        side,
        21 * state.scale * flare,
        25 * state.scale + wave * 0.35,
        state.scale * 0.85,
        palette,
        false,
      );
      this.drawKatanaBlade(
        ctx,
        pelvic,
        side,
        17.5 * state.scale,
        21 * state.scale,
        state.scale * 0.8,
        palette,
        false,
      );
    }
  }

  private drawKatanaBlade(
    ctx: CanvasRenderingContext2D,
    station: SpineStation,
    side: number,
    span: number,
    sweepBack: number,
    scale: number,
    palette: Palette,
    isPrimary: boolean,
  ) {
    const rootFront = this.pointOnStation(station, 3.2 * scale, side * station.width * 0.42);
    const shoulderElbow = this.pointOnStation(station, -2.5 * scale, side * (station.width * 0.65 + span * 0.34));
    const tip = this.pointOnStation(station, -sweepBack, side * (station.width * 0.6 + span));
    const notchOuter = this.pointOnStation(station, -sweepBack * 0.72, side * (station.width * 0.6 + span * 0.62));
    const notchInner = this.pointOnStation(station, -sweepBack * 0.46, side * (station.width * 0.62 + span * 0.56));
    const rootBack = this.pointOnStation(station, -11.5 * scale, side * station.width * 0.35);

    ctx.beginPath();
    ctx.moveTo(rootFront.x, rootFront.y);
    ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
    ctx.lineTo(notchOuter.x, notchOuter.y);
    ctx.lineTo(notchInner.x, notchInner.y);
    ctx.lineTo(rootBack.x, rootBack.y);
    ctx.closePath();
    ctx.fillStyle = palette.bladeFill;
    ctx.strokeStyle = palette.boneEdge;
    ctx.lineWidth = (isPrimary ? 1.15 : 0.9) * scale;
    ctx.fill();
    ctx.stroke();

    // Bright razor leading edge
    ctx.beginPath();
    ctx.moveTo(rootFront.x, rootFront.y);
    ctx.quadraticCurveTo(shoulderElbow.x, shoulderElbow.y, tip.x, tip.y);
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = (isPrimary ? 1.5 : 1.1) * scale;
    ctx.stroke();

    if (isPrimary) {
      const innerStart = this.pointOnStation(station, -1.2 * scale, side * (station.width * 0.52 + span * 0.14));
      const innerMid = this.pointOnStation(station, -sweepBack * 0.48, side * (station.width * 0.58 + span * 0.46));
      ctx.beginPath();
      ctx.moveTo(innerStart.x, innerStart.y);
      ctx.lineTo(innerMid.x, innerMid.y);
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.75 * scale;
      ctx.stroke();
    }
  }

  private drawRibcage(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    for (const t of RIB_STATIONS) {
      const station = this.sampleStationAt(t);
      const bend = this.localSignedCurvature(t);
      const thoracicFactor = 1 - Math.abs(t - 0.25) * 0.6;
      const rootHalf = (1.35 + 1.1 * clamp(thoracicFactor, 0, 1)) * s;

      for (const side of [-1, 1]) {
        const isOuter = side * bend < 0;
        const bendScale = clamp(1 + (isOuter ? 0.22 : -0.18) * Math.min(1, Math.abs(bend) * 2.2), 0.72, 1.24);
        const reach = station.width * 1.04 * bendScale;
        const sweep = (6.2 + station.width * 0.56) * s;

        const rootFront = this.pointOnStation(station, rootHalf, side * 1.8 * s);
        const archOuter = this.pointOnStation(station, 1.5 * s, side * (reach * 0.72));
        const tip = this.pointOnStation(station, -sweep, side * reach);
        const archInner = this.pointOnStation(station, -sweep * 0.42, side * (reach * 0.62));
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

        if (t >= 0.12 && t <= 0.52) {
          ctx.beginPath();
          ctx.moveTo(rootFront.x, rootFront.y);
          ctx.quadraticCurveTo(archOuter.x, archOuter.y, tip.x, tip.y);
          ctx.strokeStyle = palette.boneLight;
          ctx.lineWidth = 0.8 * s;
          ctx.stroke();
        }
      }
    }
  }

  private drawCaudalSpurs(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    for (const t of CAUDAL_SPURS) {
      const station = this.sampleStationAt(t);
      const reach = Math.max(3.6 * scale, station.width * 1.35 + 2.4 * scale);
      const sweep = reach * 1.45;
      for (const side of [-1, 1]) {
        const rootFront = this.pointOnStation(station, 1.4 * scale, side * 1.0 * scale);
        const tip = this.pointOnStation(station, -sweep, side * reach);
        const rootBack = this.pointOnStation(station, -2.1 * scale, side * 0.8 * scale);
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
    const centers = this.stations.map((station) => ({ x: station.x, y: station.y }));

    ctx.beginPath();
    this.traceOpenSpline(ctx, centers);
    ctx.strokeStyle = palette.coreGlow;
    ctx.lineWidth = 4.0 * s;
    ctx.stroke();

    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 1.15 * s;
    ctx.stroke();

    // Travelling plasma pulse window along the spine
    const pulseT = (state.wingPhase * 0.22) % 1;
    const windowPoints = this.stations
      .filter((station) => Math.abs(station.t - pulseT) <= 0.11)
      .map((station) => ({ x: station.x, y: station.y }));
    if (windowPoints.length >= 2) {
      ctx.save();
      ctx.globalAlpha *= (state.jawOpen ?? 0) > 0.15 || state.motionAmount > 0.15 ? 0.95 : 0.55;
      ctx.beginPath();
      this.traceOpenSpline(ctx, windowPoints);
      ctx.strokeStyle = palette.eyeCore;
      ctx.lineWidth = 2.0 * s;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawVertebrae(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const pulseT = (state.wingPhase * 0.22) % 1;

    for (let index = VERTEBRA_COUNT - 1; index >= 0; index -= 1) {
      const ratio = index / (VERTEBRA_COUNT - 1);
      const t = 0.025 + ratio * 0.94;
      const station = this.sampleStationAt(t);
      const vScale = (1.12 - ratio * 0.72) * s;
      const halfW = (3.4 + (t > 0.12 && t < 0.45 ? 1.3 : 0)) * vScale;
      const frontLen = 4.6 * vScale;
      const backLen = 3.6 * vScale;

      const nose = this.pointOnStation(station, frontLen, 0);
      const wingL = this.pointOnStation(station, -0.4 * vScale, halfW);
      const rearL = this.pointOnStation(station, -backLen, halfW * 0.62);
      const notch = this.pointOnStation(station, -backLen * 0.48, 0);
      const rearR = this.pointOnStation(station, -backLen, -halfW * 0.62);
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

      // Dorsal fin-spine ridge on thoracic/cervical vertebrae
      if (t >= 0.06 && t <= 0.82) {
        const spineFront = this.pointOnStation(station, frontLen * 0.75, 0);
        const spineLeft = this.pointOnStation(station, -0.8 * vScale, halfW * 0.28);
        const spineTail = this.pointOnStation(station, -backLen * 1.15, 0);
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

      // Glowing neural joint pivot
      const nearPulse = Math.abs(t - pulseT) < 0.09;
      ctx.beginPath();
      ctx.arc(station.x, station.y, (nearPulse ? 1.55 : 1.05) * Math.max(0.65, vScale), 0, Math.PI * 2);
      ctx.fillStyle = nearPulse ? palette.eyeCore : palette.jointNode;
      ctx.fill();
    }
  }

  private drawTailHalberd(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    const tail = this.stations[this.stations.length - 1];
    const root = this.pointOnStation(tail, 1.5 * scale, 0);
    const spearTip = this.pointOnStation(tail, -19.5 * scale, 0);
    const baseLeft = this.pointOnStation(tail, -2.5 * scale, 2.1 * scale);
    const baseRight = this.pointOnStation(tail, -2.5 * scale, -2.1 * scale);

    // Swept lateral crescent barbs
    for (const side of [-1, 1]) {
      const wingOrigin = this.pointOnStation(tail, -1.2 * scale, side * 1.1 * scale);
      const wingFlare = this.pointOnStation(tail, -6.4 * scale, side * 6.8 * scale);
      const wingTip = this.pointOnStation(tail, -12.5 * scale, side * 5.6 * scale);
      const wingInner = this.pointOnStation(tail, -7.8 * scale, side * 1.6 * scale);

      ctx.beginPath();
      ctx.moveTo(wingOrigin.x, wingOrigin.y);
      ctx.quadraticCurveTo(wingFlare.x, wingFlare.y, wingTip.x, wingTip.y);
      ctx.lineTo(wingInner.x, wingInner.y);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.9 * scale;
      ctx.fill();
      ctx.stroke();
    }

    // Central halberd spear blade
    ctx.beginPath();
    ctx.moveTo(root.x, root.y);
    ctx.lineTo(baseLeft.x, baseLeft.y);
    ctx.lineTo(spearTip.x, spearTip.y);
    ctx.lineTo(baseRight.x, baseRight.y);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.0 * scale;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(root.x, root.y);
    ctx.lineTo(spearTip.x, spearTip.y);
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 0.85 * scale;
    ctx.stroke();
  }

  private drawHead(ctx: CanvasRenderingContext2D, state: DragonCanvasRenderState, palette: Palette) {
    const size = 1.26 * state.scale;
    const jaw = clamp(state.jawOpen ?? 0, 0, 1);

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    // 1. Dynamic split serrated mandibles (flare open when hunting/biting)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-1.5 * size, side * 4.2 * size);
      ctx.rotate(side * (0.05 + jaw * 0.34));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(5.5 * size, side * 3.1 * size);
      ctx.quadraticCurveTo(14.5 * size, side * 3.4 * size, 21.5 * size, -side * 1.3 * size);
      // 3 inward-facing serrated fang teeth along the inner mandible edge
      ctx.lineTo(15.5 * size, -side * 0.3 * size);
      ctx.lineTo(14.8 * size, -side * 1.6 * size);
      ctx.lineTo(11.6 * size, -side * 0.1 * size);
      ctx.lineTo(10.8 * size, -side * 1.3 * size);
      ctx.lineTo(7.4 * size, side * 0.2 * size);
      ctx.lineTo(6.5 * size, -side * 0.8 * size);
      ctx.lineTo(2.0 * size, side * 0.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.0 * size;
      ctx.fill();
      ctx.stroke();

      // Razor mandible outer edge highlight
      ctx.beginPath();
      ctx.moveTo(5.5 * size, side * 3.1 * size);
      ctx.quadraticCurveTo(14.5 * size, side * 3.4 * size, 21.5 * size, -side * 1.3 * size);
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.85 * size;
      ctx.stroke();

      ctx.restore();
    }

    // 2. Swept cheek blades & long faceted occipital horns (behind cranium)
    for (const side of [-1, 1]) {
      // Cheek blade
      ctx.beginPath();
      ctx.moveTo(-2.5 * size, side * 5.2 * size);
      ctx.lineTo(-10.5 * size, side * 9.6 * size);
      ctx.lineTo(-7.2 * size, side * 4.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.bladeFill;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.85 * size;
      ctx.fill();
      ctx.stroke();

      // Long swept occipital horn
      ctx.beginPath();
      ctx.moveTo(-5.8 * size, side * 4.4 * size);
      ctx.bezierCurveTo(-11.0 * size, side * 8.2 * size, -17.5 * size, side * 10.6 * size, -23.5 * size, side * 11.0 * size);
      ctx.bezierCurveTo(-17.8 * size, side * 7.4 * size, -12.2 * size, side * 4.2 * size, -8.5 * size, side * 2.4 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.0 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-8.2 * size, side * 5.2 * size);
      ctx.quadraticCurveTo(-15.0 * size, side * 8.6 * size, -21.8 * size, side * 10.4 * size);
      ctx.strokeStyle = palette.coreLine;
      ctx.lineWidth = 0.7 * size;
      ctx.stroke();
    }

    // 3. Angular faceted predator cranium & split spear rostrum
    ctx.beginPath();
    ctx.moveTo(21.0 * size, 0);
    ctx.lineTo(14.5 * size, -2.0 * size);
    ctx.lineTo(9.8 * size, -4.4 * size);
    ctx.lineTo(3.5 * size, -6.8 * size);
    ctx.lineTo(-4.2 * size, -6.2 * size);
    ctx.lineTo(-8.2 * size, -4.4 * size);
    ctx.lineTo(-12.2 * size, -5.0 * size);
    ctx.lineTo(-14.0 * size, 0);
    ctx.lineTo(-12.2 * size, 5.0 * size);
    ctx.lineTo(-8.2 * size, 4.4 * size);
    ctx.lineTo(-4.2 * size, 6.2 * size);
    ctx.lineTo(3.5 * size, 6.8 * size);
    ctx.lineTo(9.8 * size, 4.4 * size);
    ctx.lineTo(14.5 * size, 2.0 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.25 * size;
    ctx.fill();
    ctx.stroke();

    // Brow armor plates & fierce glowing visor-slit eyes
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(13.2 * size, side * 1.4 * size);
      ctx.lineTo(4.2 * size, side * 5.8 * size);
      ctx.lineTo(-5.0 * size, side * 5.0 * size);
      ctx.lineTo(1.2 * size, side * 2.0 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.7 * size;
      ctx.fill();
      ctx.stroke();

      // Visor eye glow + sharp slit core
      ctx.beginPath();
      ctx.moveTo(7.4 * size, side * 2.7 * size);
      ctx.lineTo(3.4 * size, side * 4.7 * size);
      ctx.lineTo(1.6 * size, side * 3.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(6.9 * size, side * 2.9 * size);
      ctx.lineTo(3.5 * size, side * 4.4 * size);
      ctx.lineTo(2.4 * size, side * 3.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeCore;
      ctx.fill();
    }

    // Central sagittal energy vent & nasal spear crest
    ctx.beginPath();
    ctx.moveTo(17.8 * size, 0);
    ctx.lineTo(10.2 * size, -1.2 * size);
    ctx.lineTo(3.2 * size, 0);
    ctx.lineTo(10.2 * size, 1.2 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneMid;
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 0.7 * size;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0.8 * size, 0);
    ctx.lineTo(-9.5 * size, 0);
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 1.25 * size;
    ctx.stroke();

    ctx.restore();

    // 4. Articulated cervical lock plate bridging cranium base into spine
    const s0 = this.stations[0];
    const s1 = this.stations[Math.min(2, this.stations.length - 1)];
    const scuteFront = this.pointOnStation(s0, 3.2 * size, 0);
    const scuteLeft = this.pointOnStation(s0, -1.5 * size, s0.width * 0.95);
    const scuteRight = this.pointOnStation(s0, -1.5 * size, -s0.width * 0.95);
    const scuteBack = this.pointOnStation(s1, -1.2 * size, 0);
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

  const names: PreviewPose[] = ['straight', 'shallow curve', '45 degree turn', '90 degree turn', 'S curve', 'circle', 'figure eight'];
  const columns = cssWidth < 760 ? 1 : cssWidth < 960 ? 2 : 3;
  const cellWidth = cssWidth / columns;
  const cellHeight = cssHeight / Math.ceil(names.length / columns);
  const renderer = new DragonProceduralRenderer();

  names.forEach((name, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const centerX = column * cellWidth + cellWidth * 0.56;
    const centerY = row * cellHeight + cellHeight * 0.5;
    const state = createPreviewState(name, centerX, centerY, Math.min(cellWidth, cellHeight) / 360);
    renderer.draw(ctx, state);
    ctx.fillStyle = '#9ec8ef';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(name.toUpperCase(), column * cellWidth + 16, row * cellHeight + 22);
  });
}

function createPreviewState(pose: PreviewPose, centerX: number, centerY: number, scale: number): DragonCanvasRenderState {
  const count = 40;
  const spacing = 8.2 * scale;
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
    motionAmount: 0.46,
    wingPhase: 0.8,
    jawOpen: pose === '45 degree turn' || pose === 'S curve' ? 0.82 : 0.08,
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
