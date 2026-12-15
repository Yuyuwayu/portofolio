export interface BehemothLegPose {
  footX: number;
  footY: number;
  lift: number;
}

export interface BehemothCanvasRenderState {
  x: number;
  y: number;
  heading: number;
  scale: number;
  viewportWidth: number;
  bodyX: Float32Array;
  bodyY: Float32Array;
  stationCount: number;
  motionAmount: number;
  breathPhase: number;
  chargeAmount: number;
  energyScale?: number;
  jawOpen: number;
  legs: readonly [BehemothLegPose, BehemothLegPose, BehemothLegPose, BehemothLegPose];
  isDark: boolean;
}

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
  ironDark: string;
  ironMid: string;
  copperEdge: string;
  copperBright: string;
  plateFill: string;
  magmaGlow: string;
  magmaCore: string;
  jointEmber: string;
  eyeGlow: string;
  eyeCore: string;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const smoothstep = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

const RIB_STATIONS: number[] = [];
for (let i = 0; i < 12; i += 1) {
  RIB_STATIONS.push(0.11 + (i / 11) * 0.46);
}

const VERTEBRA_COUNT = 18;

/**
 * Canvas-only procedural renderer for the Iron Mecha-Behemoth skeleton.
 * Engineered as an armored, broad-shouldered volcanic copper-and-iron quadruped
 * with 4 analytical-IK stepping legs, thick forged girder ribs, molten furnace
 * core, spiked morningstar mace tail, and siege-ram horns.
 */
export class BehemothProceduralRenderer {
  private stations: SpineStation[] = [];

  draw(ctx: CanvasRenderingContext2D, state: BehemothCanvasRenderState) {
    this.stations = this.buildStations(state);
    if (this.stations.length < 4) return;

    const palette = this.palette(state.isDark, state.chargeAmount);
    const origin = this.stations[0];
    const renderScale = state.viewportWidth >= 1024 ? 1.27 : 1;

    ctx.save();
    if (renderScale !== 1) {
      ctx.translate(origin.x, origin.y);
      ctx.scale(renderScale, renderScale);
      ctx.translate(-origin.x, -origin.y);
    }
    if (!state.isDark) ctx.globalAlpha = 0.9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    this.drawSteppingLimbs(ctx, state, palette, origin, renderScale);
    this.drawGirderRibcage(ctx, state.scale, palette);
    this.drawFurnaceConduit(ctx, state, palette);
    this.drawMaceTail(ctx, state.scale, palette);
    this.drawArmorVertebrae(ctx, state, palette);
    this.drawHead(ctx, state, palette);
    ctx.restore();
  }

  private palette(isDark: boolean, chargeAmount: number): Palette {
    return isDark
      ? {
        ironDark: 'rgba(22, 11, 12, 0.96)',
        ironMid: 'rgba(56, 24, 19, 0.93)',
        copperEdge: 'rgba(226, 128, 78, 0.88)',
        copperBright: 'rgba(255, 198, 148, 0.95)',
        plateFill: 'rgba(38, 17, 15, 0.91)',
        magmaGlow: chargeAmount > 0.1 ? 'rgba(249, 115, 22, 0.52)' : 'rgba(249, 115, 22, 0.30)',
        magmaCore: 'rgba(255, 232, 192, 0.97)',
        jointEmber: '#fb923c',
        eyeGlow: 'rgba(239, 68, 68, 0.68)',
        eyeCore: '#fff1f2',
      }
      : {
        ironDark: 'rgba(54, 28, 22, 0.84)',
        ironMid: 'rgba(92, 46, 34, 0.76)',
        copperEdge: 'rgba(168, 74, 36, 0.86)',
        copperBright: 'rgba(194, 65, 12, 0.92)',
        plateFill: 'rgba(74, 37, 28, 0.68)',
        magmaGlow: 'rgba(234, 88, 12, 0.26)',
        magmaCore: 'rgba(234, 88, 12, 0.94)',
        jointEmber: '#ea580c',
        eyeGlow: 'rgba(220, 38, 38, 0.42)',
        eyeCore: '#fff1f2',
      };
  }

  private buildStations(state: BehemothCanvasRenderState) {
    const visualCount = 46;
    const stations: SpineStation[] = [];
    const sourceLast = Math.max(1, state.stationCount - 1);
    const maxWidth = 37 * state.scale;
    const neckEndT = 0.13;
    const headSize = 1.52 * state.scale;

    const headBaseX = state.x - 11.5 * headSize * Math.cos(state.heading);
    const headBaseY = state.y - 11.5 * headSize * Math.sin(state.heading);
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
        width: this.widthAt(t, maxWidth, state.breathPhase),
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
      [0, 0.34],
      [0.08, 0.52],
      [0.16, 0.94],
      [0.25, 1.0],
      [0.38, 0.88],
      [0.52, 0.68],
      [0.64, 0.44],
      [0.80, 0.24],
      [0.94, 0.14],
      [1, 0.10],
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

    return baseWidth * (1 + Math.sin(breathPhase) * 0.04);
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

  private drawSteppingLimbs(
    ctx: CanvasRenderingContext2D,
    state: BehemothCanvasRenderState,
    palette: Palette,
    origin: SpineStation,
    renderScale: number,
  ) {
    const s = state.scale;
    const frontStation = this.sampleStationAt(0.19);
    const rearStation = this.sampleStationAt(0.56);

    const configs: Array<{ station: SpineStation; side: number; isFront: boolean; leg: BehemothLegPose }> = [
      { station: frontStation, side: -1, isFront: true, leg: state.legs[0] },
      { station: frontStation, side: 1, isFront: true, leg: state.legs[1] },
      { station: rearStation, side: -1, isFront: false, leg: state.legs[2] },
      { station: rearStation, side: 1, isFront: false, leg: state.legs[3] },
    ];

    for (const { station, side, isFront, leg } of configs) {
      const socket = this.pointOnStation(station, 0, side * station.width * 0.58);
      // Transform world CSS foot target into local pre-renderScale canvas space
      const footX = origin.x + (leg.footX - origin.x) / renderScale;
      const footY = origin.y + (leg.footY - origin.y) / renderScale;

      const l1 = (isFront ? 24 : 21) * s;
      const l2 = (isFront ? 23 : 20) * s;
      const dx = footX - socket.x;
      const dy = footY - socket.y;
      const rawDist = Math.hypot(dx, dy) || 1;
      const maxReach = (l1 + l2) * 0.96;
      const dist = clamp(rawDist, 8 * s, maxReach);
      const clampedFoot: Point = rawDist > maxReach
        ? { x: socket.x + (dx / rawDist) * maxReach, y: socket.y + (dy / rawDist) * maxReach }
        : { x: footX, y: footY };

      const cosAngle = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
      const bendAngle = Math.acos(cosAngle);
      const baseAngle = Math.atan2(dy, dx);

      // Pick knee/elbow bend direction oriented outward away from the spine
      const candA = {
        x: socket.x + Math.cos(baseAngle + bendAngle) * l1,
        y: socket.y + Math.sin(baseAngle + bendAngle) * l1,
      };
      const candB = {
        x: socket.x + Math.cos(baseAngle - bendAngle) * l1,
        y: socket.y + Math.sin(baseAngle - bendAngle) * l1,
      };
      const sideScore = (pt: Point) =>
        (pt.x - station.x) * (station.normalX * side) + (pt.y - station.y) * (station.normalY * side)
        + (isFront ? -0.25 : 0.2) * ((pt.x - station.x) * station.tangentX + (pt.y - station.y) * station.tangentY);
      const elbow = sideScore(candA) >= sideScore(candB) ? candA : candB;

      // 1. Heavy 3-toed iron claw/hoof at planted/lifted foot
      const clawScale = (1 + 0.14 * leg.lift) * s;
      const footDirX = (clampedFoot.x - elbow.x) / (Math.hypot(clampedFoot.x - elbow.x, clampedFoot.y - elbow.y) || 1);
      const footDirY = (clampedFoot.y - elbow.y) / (Math.hypot(clampedFoot.x - elbow.x, clampedFoot.y - elbow.y) || 1);
      const footAngle = Math.atan2(
        footDirY * 0.55 + station.tangentY * 0.45,
        footDirX * 0.55 + station.tangentX * 0.45,
      );

      for (const toeOffset of [-0.42, 0, 0.42]) {
        const a = footAngle + toeOffset;
        const toeLen = (toeOffset === 0 ? 11.5 : 8.5) * clawScale;
        const tipX = clampedFoot.x + Math.cos(a) * toeLen;
        const tipY = clampedFoot.y + Math.sin(a) * toeLen;
        const perpX = -Math.sin(a) * 2.1 * clawScale;
        const perpY = Math.cos(a) * 2.1 * clawScale;
        ctx.beginPath();
        ctx.moveTo(clampedFoot.x + perpX, clampedFoot.y + perpY);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(clampedFoot.x - perpX, clampedFoot.y - perpY);
        ctx.closePath();
        ctx.fillStyle = palette.ironDark;
        ctx.strokeStyle = palette.copperBright;
        ctx.lineWidth = 0.85 * s;
        ctx.fill();
        ctx.stroke();
      }

      // 2. Twin parallel copper-iron tibia piston struts (elbow -> foot)
      const tibDx = clampedFoot.x - elbow.x;
      const tibDy = clampedFoot.y - elbow.y;
      const tibLen = Math.hypot(tibDx, tibDy) || 1;
      const tibNx = -tibDy / tibLen;
      const tibNy = tibDx / tibLen;
      for (const offset of [-1.8 * s, 1.8 * s]) {
        ctx.beginPath();
        ctx.moveTo(elbow.x + tibNx * offset, elbow.y + tibNy * offset);
        ctx.lineTo(clampedFoot.x + tibNx * offset * 0.7, clampedFoot.y + tibNy * offset * 0.7);
        ctx.strokeStyle = palette.copperEdge;
        ctx.lineWidth = 2.0 * s;
        ctx.stroke();
      }

      // 3. Heavy armored femur/humerus trapezoid (socket -> elbow)
      const femDx = elbow.x - socket.x;
      const femDy = elbow.y - socket.y;
      const femLen = Math.hypot(femDx, femDy) || 1;
      const femNx = -femDy / femLen;
      const femNy = femDx / femLen;
      ctx.beginPath();
      ctx.moveTo(socket.x + femNx * 4.4 * s, socket.y + femNy * 4.4 * s);
      ctx.lineTo(elbow.x + femNx * 3.4 * s, elbow.y + femNy * 3.4 * s);
      ctx.lineTo(elbow.x - femNx * 3.4 * s, elbow.y - femNy * 3.4 * s);
      ctx.lineTo(socket.x - femNx * 4.4 * s, socket.y - femNy * 4.4 * s);
      ctx.closePath();
      ctx.fillStyle = palette.ironDark;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 1.0 * s;
      ctx.fill();
      ctx.stroke();

      // Outward elbow/knee armor spike
      const spikeX = elbow.x + (station.normalX * side * 0.7 - station.tangentX * 0.7) * 9.5 * s;
      const spikeY = elbow.y + (station.normalY * side * 0.7 - station.tangentY * 0.7) * 9.5 * s;
      ctx.beginPath();
      ctx.moveTo(elbow.x + femNx * 2.6 * s, elbow.y + femNy * 2.6 * s);
      ctx.lineTo(spikeX, spikeY);
      ctx.lineTo(elbow.x - femNx * 2.6 * s, elbow.y - femNy * 2.6 * s);
      ctx.closePath();
      ctx.fillStyle = palette.ironMid;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 0.9 * s;
      ctx.fill();
      ctx.stroke();

      // Glowing ember pivot rivets
      for (const joint of [socket, elbow, clampedFoot]) {
        ctx.beginPath();
        ctx.arc(joint.x, joint.y, 1.85 * s, 0, Math.PI * 2);
        ctx.fillStyle = palette.jointEmber;
        ctx.fill();
      }
    }
  }

  private drawGirderRibcage(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    for (const t of RIB_STATIONS) {
      const station = this.sampleStationAt(t);
      const reach = station.width * 1.05;
      const sweep = (7.5 + station.width * 0.38) * scale;
      const rootHalf = 2.5 * scale;
      const tipHalf = 1.3 * scale;

      for (const side of [-1, 1]) {
        const rootFront = this.pointOnStation(station, rootHalf, side * 3.2 * scale);
        const elbowOut = this.pointOnStation(station, 1.2 * scale, side * (reach * 0.78));
        const tipFront = this.pointOnStation(station, -sweep + tipHalf, side * reach);
        const tipBack = this.pointOnStation(station, -sweep - tipHalf, side * (reach * 0.94));
        const elbowIn = this.pointOnStation(station, -sweep * 0.48, side * (reach * 0.65));
        const rootBack = this.pointOnStation(station, -rootHalf, side * 3.2 * scale);

        ctx.beginPath();
        ctx.moveTo(rootFront.x, rootFront.y);
        ctx.quadraticCurveTo(elbowOut.x, elbowOut.y, tipFront.x, tipFront.y);
        ctx.lineTo(tipBack.x, tipBack.y);
        ctx.quadraticCurveTo(elbowIn.x, elbowIn.y, rootBack.x, rootBack.y);
        ctx.closePath();
        ctx.fillStyle = palette.ironMid;
        ctx.strokeStyle = palette.copperEdge;
        ctx.lineWidth = 1.05 * scale;
        ctx.fill();
        ctx.stroke();

        // Bright beveled leading girder rim
        ctx.beginPath();
        ctx.moveTo(rootFront.x, rootFront.y);
        ctx.quadraticCurveTo(elbowOut.x, elbowOut.y, tipFront.x, tipFront.y);
        ctx.strokeStyle = palette.copperBright;
        ctx.lineWidth = 1.0 * scale;
        ctx.stroke();
      }
    }
  }

  private drawFurnaceConduit(ctx: CanvasRenderingContext2D, state: BehemothCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const energy = clamp(state.energyScale ?? 1, 0.35, 1.35);
    const centers = this.stations.map((station) => ({ x: station.x, y: station.y }));

    ctx.save();
    if (energy < 0.9) ctx.globalAlpha *= clamp(energy + 0.15, 0.4, 1);

    ctx.beginPath();
    this.traceOpenSpline(ctx, centers);
    ctx.strokeStyle = palette.magmaGlow;
    ctx.lineWidth = (5.6 + state.chargeAmount * 3.8) * s * energy;
    ctx.stroke();

    ctx.strokeStyle = palette.magmaCore;
    ctx.lineWidth = 1.6 * s * Math.max(0.65, energy);
    ctx.stroke();

    // Octagonal chest magma furnace core
    const chest = this.sampleStationAt(0.24);
    const pulse = (1 + Math.sin(state.breathPhase * 1.6) * 0.12 + state.chargeAmount * 0.35) * (0.72 + 0.28 * energy);
    const rx = 10.5 * s * pulse;
    const ry = 8.0 * s * pulse;
    const pts: Point[] = [
      this.pointOnStation(chest, rx, 0),
      this.pointOnStation(chest, rx * 0.55, ry),
      this.pointOnStation(chest, -rx * 0.55, ry),
      this.pointOnStation(chest, -rx, 0),
      this.pointOnStation(chest, -rx * 0.55, -ry),
      this.pointOnStation(chest, rx * 0.55, -ry),
    ];
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = palette.magmaGlow;
    ctx.strokeStyle = palette.magmaCore;
    ctx.lineWidth = 1.1 * s;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawMaceTail(ctx: CanvasRenderingContext2D, scale: number, palette: Palette) {
    const tail = this.stations[this.stations.length - 1];
    const center = this.pointOnStation(tail, -11.0 * scale, 0);
    const bodyRadius = 8.2 * scale;

    // 7 radiating iron spikes
    const spikeAngles = [
      Math.PI,
      Math.PI - 0.52, Math.PI + 0.52,
      Math.PI - 1.05, Math.PI + 1.05,
      Math.PI - 1.62, Math.PI + 1.62,
    ];
    for (let i = 0; i < spikeAngles.length; i += 1) {
      const a = tail.angle + spikeAngles[i];
      const len = (i === 0 ? 15.0 : 10.5) * scale;
      const baseHalf = (i === 0 ? 2.6 : 2.1) * scale;
      const baseX = center.x + Math.cos(a) * (bodyRadius * 0.65);
      const baseY = center.y + Math.sin(a) * (bodyRadius * 0.65);
      const tipX = center.x + Math.cos(a) * (bodyRadius + len);
      const tipY = center.y + Math.sin(a) * (bodyRadius + len);
      const nx = -Math.sin(a) * baseHalf;
      const ny = Math.cos(a) * baseHalf;

      ctx.beginPath();
      ctx.moveTo(baseX + nx, baseY + ny);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(baseX - nx, baseY - ny);
      ctx.closePath();
      ctx.fillStyle = palette.ironDark;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 0.9 * scale;
      ctx.fill();
      ctx.stroke();
    }

    // Octagonal wrecking-mace body
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = tail.angle + (i / 8) * Math.PI * 2;
      const px = center.x + Math.cos(a) * bodyRadius;
      const py = center.y + Math.sin(a) * bodyRadius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = palette.plateFill;
    ctx.strokeStyle = palette.copperBright;
    ctx.lineWidth = 1.2 * scale;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(center.x, center.y, 2.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = palette.magmaCore;
    ctx.fill();
  }

  private drawArmorVertebrae(ctx: CanvasRenderingContext2D, state: BehemothCanvasRenderState, palette: Palette) {
    const s = state.scale;
    for (let index = VERTEBRA_COUNT - 1; index >= 0; index -= 1) {
      const ratio = index / (VERTEBRA_COUNT - 1);
      const t = 0.04 + ratio * 0.90;
      const station = this.sampleStationAt(t);
      const isShoulder = t >= 0.14 && t <= 0.34;
      const vScale = (1.28 - ratio * 0.56) * s;
      const halfW = (isShoulder ? 11.5 : 6.4) * vScale;
      const frontLen = 6.2 * vScale;
      const backLen = 5.4 * vScale;

      const nose = this.pointOnStation(station, frontLen, 0);
      const wingL = this.pointOnStation(station, 0.5 * vScale, halfW);
      const rearL = this.pointOnStation(station, -backLen, halfW * 0.72);
      const notch = this.pointOnStation(station, -backLen * 0.45, 0);
      const rearR = this.pointOnStation(station, -backLen, -halfW * 0.72);
      const wingR = this.pointOnStation(station, 0.5 * vScale, -halfW);

      ctx.beginPath();
      ctx.moveTo(nose.x, nose.y);
      ctx.lineTo(wingL.x, wingL.y);
      ctx.lineTo(rearL.x, rearL.y);
      ctx.lineTo(notch.x, notch.y);
      ctx.lineTo(rearR.x, rearR.y);
      ctx.lineTo(wingR.x, wingR.y);
      ctx.closePath();
      ctx.fillStyle = palette.ironDark;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 1.0 * s;
      ctx.fill();
      ctx.stroke();

      if (isShoulder) {
        for (const side of [-1, 1]) {
          const spBase = this.pointOnStation(station, -0.5 * vScale, side * halfW * 0.9);
          const spTip = this.pointOnStation(station, -5.5 * vScale, side * (halfW * 1.42));
          ctx.beginPath();
          ctx.moveTo(spBase.x, spBase.y);
          ctx.lineTo(spTip.x, spTip.y);
          ctx.strokeStyle = palette.copperBright;
          ctx.lineWidth = 1.25 * s;
          ctx.stroke();
        }
      }

      // Molten central vent slot
      const ventFront = this.pointOnStation(station, frontLen * 0.45, 0);
      const ventBack = this.pointOnStation(station, -backLen * 0.35, 0);
      ctx.beginPath();
      ctx.moveTo(ventFront.x, ventFront.y);
      ctx.lineTo(ventBack.x, ventBack.y);
      ctx.strokeStyle = palette.magmaCore;
      ctx.lineWidth = 1.15 * s;
      ctx.stroke();
    }
  }

  private drawHead(ctx: CanvasRenderingContext2D, state: BehemothCanvasRenderState, palette: Palette) {
    const size = 1.52 * state.scale;
    const jaw = clamp(state.jawOpen, 0, 1);

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    // 1. Molten maw glow during roar/charge
    if (jaw > 0.15 || state.chargeAmount > 0.2) {
      const intensity = Math.max(jaw, state.chargeAmount);
      ctx.save();
      ctx.globalAlpha *= clamp(intensity * 0.8, 0, 0.85);
      ctx.beginPath();
      ctx.ellipse(9.0 * size, 0, 7.0 * size, (3.2 + 2.8 * jaw) * size, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette.magmaGlow;
      ctx.fill();
      ctx.restore();
    }

    // 2. Crushing serrated lower jaws + twin forward copper tusks
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(0, side * 4.8 * size);
      ctx.rotate(side * (0.06 + jaw * 0.32));

      // Heavy crushing jaw plate
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(8.5 * size, side * 3.8 * size);
      ctx.lineTo(17.5 * size, side * 1.4 * size);
      ctx.lineTo(15.2 * size, -side * 0.8 * size);
      ctx.lineTo(11.5 * size, side * 0.5 * size);
      ctx.lineTo(9.0 * size, -side * 0.8 * size);
      ctx.lineTo(5.0 * size, side * 0.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.ironDark;
      ctx.strokeStyle = palette.copperEdge;
      ctx.lineWidth = 1.0 * size;
      ctx.fill();
      ctx.stroke();

      // Forward-jutting boar/mastodon copper tusk
      ctx.beginPath();
      ctx.moveTo(5.5 * size, side * 2.8 * size);
      ctx.quadraticCurveTo(13.5 * size, side * 5.8 * size, 19.5 * size, side * 3.0 * size);
      ctx.quadraticCurveTo(13.5 * size, side * 3.4 * size, 7.5 * size, side * 1.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.ironMid;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 0.95 * size;
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    // 3. Massive forward-curving siege-ram bull horns
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-3.0 * size, side * 5.8 * size);
      ctx.bezierCurveTo(
        -1.0 * size, side * 16.5 * size,
        12.0 * size, side * 19.2 * size,
        24.5 * size, side * 8.8 * size,
      );
      ctx.bezierCurveTo(
        13.0 * size, side * 14.8 * size,
        4.0 * size, side * 12.6 * size,
        1.5 * size, side * 5.4 * size,
      );
      ctx.closePath();
      ctx.fillStyle = palette.ironDark;
      ctx.strokeStyle = palette.copperBright;
      ctx.lineWidth = 1.2 * size;
      ctx.fill();
      ctx.stroke();

      // Glowing ramming edge along outer horn curve
      ctx.beginPath();
      ctx.moveTo(-1.2 * size, side * 8.5 * size);
      ctx.quadraticCurveTo(9.0 * size, side * 17.5 * size, 23.2 * size, side * 9.0 * size);
      ctx.strokeStyle = palette.magmaCore;
      ctx.lineWidth = 0.9 * size;
      ctx.stroke();
    }

    // 4. Broad armored siege-shield cranium
    ctx.beginPath();
    ctx.moveTo(17.5 * size, -2.5 * size);
    ctx.lineTo(17.5 * size, 2.5 * size);
    ctx.lineTo(11.5 * size, 6.2 * size);
    ctx.lineTo(2.0 * size, 8.6 * size);
    ctx.lineTo(-8.5 * size, 7.6 * size);
    ctx.lineTo(-13.0 * size, 3.8 * size);
    ctx.lineTo(-13.0 * size, -3.8 * size);
    ctx.lineTo(-8.5 * size, -7.6 * size);
    ctx.lineTo(2.0 * size, -8.6 * size);
    ctx.lineTo(11.5 * size, -6.2 * size);
    ctx.closePath();
    ctx.fillStyle = palette.ironDark;
    ctx.strokeStyle = palette.copperBright;
    ctx.lineWidth = 1.35 * size;
    ctx.fill();
    ctx.stroke();

    // Heavy V-shaped armored brow battering plate
    ctx.beginPath();
    ctx.moveTo(16.0 * size, 0);
    ctx.lineTo(7.5 * size, -5.2 * size);
    ctx.lineTo(-6.5 * size, -4.8 * size);
    ctx.lineTo(-2.5 * size, 0);
    ctx.lineTo(-6.5 * size, 4.8 * size);
    ctx.lineTo(7.5 * size, 5.2 * size);
    ctx.closePath();
    ctx.fillStyle = palette.plateFill;
    ctx.strokeStyle = palette.copperEdge;
    ctx.lineWidth = 0.85 * size;
    ctx.fill();
    ctx.stroke();

    // Blazing crimson-white furnace slit eyes
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(8.5 * size, side * 3.4 * size);
      ctx.lineTo(3.2 * size, side * 6.0 * size);
      ctx.lineTo(1.2 * size, side * 4.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(7.8 * size, side * 3.6 * size);
      ctx.lineTo(3.5 * size, side * 5.6 * size);
      ctx.lineTo(2.1 * size, side * 4.6 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeCore;
      ctx.fill();
    }

    ctx.restore();

    // Heavy cervical neck collar plate
    const s0 = this.stations[0];
    const s1 = this.stations[Math.min(2, this.stations.length - 1)];
    const cFront = this.pointOnStation(s0, 3.0 * size, 0);
    const cLeft = this.pointOnStation(s0, -2.2 * size, s0.width * 0.92);
    const cRight = this.pointOnStation(s0, -2.2 * size, -s0.width * 0.92);
    const cBack = this.pointOnStation(s1, -1.8 * size, 0);
    ctx.beginPath();
    ctx.moveTo(cFront.x, cFront.y);
    ctx.lineTo(cLeft.x, cLeft.y);
    ctx.lineTo(cBack.x, cBack.y);
    ctx.lineTo(cRight.x, cRight.y);
    ctx.closePath();
    ctx.fillStyle = palette.ironMid;
    ctx.strokeStyle = palette.copperBright;
    ctx.lineWidth = 0.85 * size;
    ctx.fill();
    ctx.stroke();
  }
}
