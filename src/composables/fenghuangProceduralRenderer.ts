export type FenghuangCanvasRenderState = {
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
  crimsonEdge: string;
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
for (let i = 0; i < 10; i += 1) {
  RIB_STATIONS.push(Number((0.09 + (i / 9) * 0.31).toFixed(3)));
}

const VERTEBRA_COUNT = 24;

/**
 * Apex War-Phoenix (Fenghuang) procedural renderer.
 * Built with full multi-layered bone armor density: 3-joint blade-wings
 * sporting 12 curved scythe-pinion feathers + 6 covert armor scutes per wing,
 * 10 pairs of hollow sternal scythe-ribs, folded 3-joint raptorial talons,
 * 24 winged vertebrae, 5 articulated blade-streamers with halberd-ocellus
 * finials, and a 3-crest crowned predator raptor skull.
 */
export class FenghuangProceduralRenderer {
  private stations: SpineStation[] = [];

  draw(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState) {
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

    this.drawTuckedTalons(ctx, state, palette);
    this.drawWarBladeWings(ctx, state, palette);
    this.drawRibcage(ctx, state, palette);
    this.drawSpinalConduit(ctx, state, palette);
    this.drawImperialStreamers(ctx, state, palette);
    this.drawVertebrae(ctx, state, palette);
    this.drawHead(ctx, state, palette);
    ctx.restore();
  }

  private palette(isDark: boolean): Palette {
    return isDark
      ? {
        boneDark: 'rgba(28, 12, 8, 0.96)',
        boneMid: 'rgba(64, 24, 14, 0.92)',
        boneLight: 'rgba(253, 230, 138, 0.95)',
        boneEdge: 'rgba(245, 158, 11, 0.84)',
        crimsonEdge: 'rgba(239, 68, 68, 0.88)',
        bladeFill: 'rgba(42, 16, 10, 0.90)',
        coreGlow: 'rgba(245, 158, 11, 0.34)',
        coreLine: '#fef3c7',
        jointNode: '#fbbf24',
        eyeGlow: 'rgba(249, 115, 22, 0.62)',
        eyeCore: '#fffbeb',
      }
      : {
        boneDark: 'rgba(64, 24, 12, 0.86)',
        boneMid: 'rgba(102, 42, 18, 0.78)',
        boneLight: 'rgba(180, 83, 9, 0.92)',
        boneEdge: 'rgba(217, 119, 6, 0.84)',
        crimsonEdge: 'rgba(220, 38, 38, 0.86)',
        bladeFill: 'rgba(84, 32, 14, 0.72)',
        coreGlow: 'rgba(217, 119, 6, 0.24)',
        coreLine: '#d97706',
        jointNode: '#b45309',
        eyeGlow: 'rgba(234, 88, 12, 0.42)',
        eyeCore: '#fef3c7',
      };
  }

  private buildStations(state: FenghuangCanvasRenderState) {
    const visualCount = 60;
    const stations: SpineStation[] = [];
    const sourceLast = Math.max(1, state.stationCount - 1);
    const maxWidth = 26 * state.scale;
    const neckEndT = 0.13;
    const headSize = 1.45 * state.scale;
    const breathPhase = state.breathPhase ?? 0;

    const headBaseX = state.x - 11.2 * headSize * Math.cos(state.heading);
    const headBaseY = state.y - 11.2 * headSize * Math.sin(state.heading);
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
      [0, 0.24],
      [0.09, 0.54],
      [0.19, 1.0],
      [0.34, 0.84],
      [0.46, 0.42],
      [0.65, 0.16],
      [1, 0.06],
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
    return w * (1 + Math.sin(breathPhase) * (t > 0.08 && t < 0.44 ? 0.045 : 0));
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

  private drawTuckedTalons(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const st = this.sampleStationAt(0.36);

    for (const side of [-1, 1]) {
      const hip = this.pointOnStation(st, 0, side * st.width * 0.56);
      const knee = this.pointOnStation(st, -13 * s, side * (st.width * 0.58 + 9 * s));
      const wrist = this.pointOnStation(st, -24 * s, side * (st.width * 0.52 + 5 * s));

      this.drawBoneStrut(ctx, hip, knee, 2.2 * s, 1.6 * s, palette);
      this.drawBoneStrut(ctx, knee, wrist, 1.6 * s, 1.15 * s, palette);

      for (const offset of [-0.32, 0, 0.32]) {
        const a = st.angle + Math.PI + offset * side;
        const tipX = wrist.x + Math.cos(a) * 11 * s;
        const tipY = wrist.y + Math.sin(a) * 11 * s;
        const ctrlX = wrist.x + Math.cos(a + side * 0.25) * 6 * s;
        const ctrlY = wrist.y + Math.sin(a + side * 0.25) * 6 * s;
        ctx.beginPath();
        ctx.moveTo(wrist.x, wrist.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 1.0 * s;
        ctx.stroke();
      }
    }
  }

  private drawWarBladeWings(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const shoulder = this.sampleStationAt(0.15);
    const curvature = this.localSignedCurvature(0.15);
    const flap = Math.sin(state.wingPhase) * (0.24 + 0.28 * state.motionAmount) - (state.chargeAmount ?? 0) * 0.28;

    for (const side of [-1, 1]) {
      const bank = clamp(-curvature * side * 1.4, -0.30, 0.38);
      const root = this.pointOnStation(shoulder, 3.5 * s, side * shoulder.width * 0.62);
      const wristFwd = (-5 + flap * 24 + bank * 8) * s;
      const wristOut = (38 - Math.abs(flap) * 5 + bank * 6) * s;
      const tipFwd = (-34 + flap * 42 + bank * 10) * s;
      const tipOut = (78 - Math.abs(flap) * 14 + bank * 8) * s;

      const elbow = this.pointOnStation(shoulder, (-1 + flap * 10) * s, side * (shoulder.width * 0.65 + 19 * s));
      const wrist = this.pointOnStation(shoulder, wristFwd, side * wristOut);
      const tip = this.pointOnStation(shoulder, tipFwd, side * tipOut);

      // 12 Overlapping Curved Scythe-Pinion Blades fanning along arm spars
      const featherCount = 12;
      for (let f = 0; f < featherCount; f += 1) {
        const ratio = f / (featherCount - 1);
        const onOuter = ratio >= 0.42;
        const localT = onOuter ? (ratio - 0.42) / 0.58 : ratio / 0.42;
        const aStart = onOuter ? wrist : root;
        const aEnd = onOuter ? tip : wrist;

        const basePt: Point = {
          x: aStart.x + (aEnd.x - aStart.x) * localT,
          y: aStart.y + (aEnd.y - aStart.y) * localT,
        };

        const bladeLen = (26 + Math.sin(ratio * Math.PI * 0.88) * 34) * s;
        const sweepBack = shoulder.angle + Math.PI + side * (0.16 + ratio * 0.44 - flap * 0.22);
        const bx = Math.cos(sweepBack);
        const by = Math.sin(sweepBack);
        const bnx = -by * side;
        const bny = bx * side;
        const halfW = (4.2 + ratio * 1.4) * s;

        const fTipX = basePt.x + bx * bladeLen;
        const fTipY = basePt.y + by * bladeLen;
        const outerCtrlX = basePt.x + bx * bladeLen * 0.46 + bnx * halfW;
        const outerCtrlY = basePt.y + by * bladeLen * 0.46 + bny * halfW;
        const innerCtrlX = basePt.x + bx * bladeLen * 0.56 - bnx * halfW * 0.55;
        const innerCtrlY = basePt.y + by * bladeLen * 0.56 - bny * halfW * 0.55;

        ctx.beginPath();
        ctx.moveTo(basePt.x, basePt.y);
        ctx.quadraticCurveTo(outerCtrlX, outerCtrlY, fTipX, fTipY);
        ctx.quadraticCurveTo(innerCtrlX, innerCtrlY, basePt.x, basePt.y);
        ctx.closePath();
        ctx.fillStyle = palette.bladeFill;
        ctx.strokeStyle = f % 2 === 0 ? palette.boneEdge : palette.crimsonEdge;
        ctx.lineWidth = 0.85 * s;
        ctx.fill();
        ctx.stroke();

        // Bright convex cutting edge
        ctx.beginPath();
        ctx.moveTo(basePt.x, basePt.y);
        ctx.quadraticCurveTo(outerCtrlX, outerCtrlY, fTipX, fTipY);
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 1.1 * s;
        ctx.stroke();

        // Glowing central rachis vein
        ctx.beginPath();
        ctx.moveTo(basePt.x, basePt.y);
        ctx.lineTo(fTipX, fTipY);
        ctx.strokeStyle = f === featherCount - 1 ? palette.coreLine : palette.crimsonEdge;
        ctx.lineWidth = 0.65 * s;
        ctx.stroke();
      }

      // 6 Overlapping Covert Shoulder Armor Scutes along wing leading edge
      for (let c = 0; c < 6; c += 1) {
        const u = 0.1 + (c / 5) * 0.72;
        const pt: Point = u < 0.5
          ? { x: root.x + (wrist.x - root.x) * (u * 2), y: root.y + (wrist.y - root.y) * (u * 2) }
          : { x: wrist.x + (tip.x - wrist.x) * ((u - 0.5) * 2), y: wrist.y + (tip.y - wrist.y) * ((u - 0.5) * 2) };
        const a = shoulder.angle + Math.PI + side * (0.35 + u * 0.25);
        const sLen = (11 - u * 4) * s;
        ctx.beginPath();
        ctx.moveTo(pt.x + shoulder.tangentX * 2 * s, pt.y + shoulder.tangentY * 2 * s);
        ctx.lineTo(pt.x + Math.cos(a) * sLen, pt.y + Math.sin(a) * sLen);
        ctx.lineTo(pt.x - shoulder.tangentX * 3 * s, pt.y - shoulder.tangentY * 3 * s);
        ctx.closePath();
        ctx.fillStyle = palette.boneMid;
        ctx.strokeStyle = palette.boneLight;
        ctx.lineWidth = 0.75 * s;
        ctx.fill();
        ctx.stroke();
      }

      // Wing spar bone struts (Humerus -> Elbow -> Wrist -> Primary Tip)
      this.drawBoneStrut(ctx, root, elbow, 2.7 * s, 2.1 * s, palette);
      this.drawBoneStrut(ctx, elbow, wrist, 2.1 * s, 1.65 * s, palette);
      this.drawBoneStrut(ctx, wrist, tip, 1.65 * s, 0.7 * s, palette);

      // Carpus wrist spur claw
      const spurTip = this.pointOnStation(shoulder, wristFwd + 13 * s, side * (wristOut + 6 * s));
      ctx.beginPath();
      ctx.moveTo(wrist.x + shoulder.tangentX * 1.5 * s, wrist.y + shoulder.tangentY * 1.5 * s);
      ctx.lineTo(spurTip.x, spurTip.y);
      ctx.lineTo(wrist.x - shoulder.tangentX * 1.5 * s, wrist.y - shoulder.tangentY * 1.5 * s);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.85 * s;
      ctx.fill();
      ctx.stroke();

      for (const joint of [root, elbow, wrist]) {
        ctx.beginPath();
        ctx.arc(joint.x, joint.y, 1.55 * s, 0, Math.PI * 2);
        ctx.fillStyle = palette.jointNode;
        ctx.fill();
      }
    }
  }

  private drawRibcage(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    for (const t of RIB_STATIONS) {
      const station = this.sampleStationAt(t);
      const bend = this.localSignedCurvature(t);
      const thoracicFactor = 1 - Math.abs(t - 0.22) * 0.7;
      const rootHalf = (1.35 + 1.1 * clamp(thoracicFactor, 0, 1)) * s;

      for (const side of [-1, 1]) {
        const isOuter = side * bend < 0;
        const bendScale = clamp(1 + (isOuter ? 0.22 : -0.16) * Math.min(1, Math.abs(bend) * 2.0), 0.75, 1.24);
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
      }
    }
  }

  private drawSpinalConduit(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const energy = clamp(state.energyScale ?? 1, 0.35, 1.35);
    const torsoStations = this.stations.filter((st) => st.t <= 0.50);
    const centers = torsoStations.map((st) => ({ x: st.x, y: st.y }));

    ctx.save();
    if (energy < 0.9) ctx.globalAlpha *= clamp(energy + 0.15, 0.4, 1);

    ctx.beginPath();
    this.traceOpenSpline(ctx, centers);
    ctx.strokeStyle = palette.coreGlow;
    ctx.lineWidth = (4.8 + charge * 3.5) * s * energy;
    ctx.stroke();

    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = (1.3 + charge * 0.55) * s * Math.max(0.65, energy);
    ctx.stroke();

    // Solar sternum corona star at t = 0.19
    const coreSt = this.sampleStationAt(0.19);
    const r = (6.8 + charge * 2.5) * s * energy;
    ctx.fillStyle = palette.eyeGlow;
    ctx.beginPath();
    ctx.arc(coreSt.x, coreSt.y, r * 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.coreLine;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.0 * s;
    ctx.beginPath();
    for (let p = 0; p < 8; p += 1) {
      const a = coreSt.angle + (p / 8) * Math.PI * 2;
      const rad = p % 2 === 0 ? r * 1.3 : r * 0.55;
      const px = coreSt.x + Math.cos(a) * rad;
      const py = coreSt.y + Math.sin(a) * rad;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawImperialStreamers(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const travel = state.travelPhase ?? 0;

    const drawScytheOcellus = (px: number, py: number, angle: number, sz: number) => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const nx = -dy;
      const ny = dx;

      // Lateral curved barb blades
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(px - dx * sz * 0.2, py - dy * sz * 0.2);
        ctx.quadraticCurveTo(
          px + dx * sz * 0.4 + nx * side * sz * 1.1,
          py + dy * sz * 0.4 + ny * side * sz * 1.1,
          px - dx * sz * 0.9 + nx * side * sz * 0.95,
          py - dy * sz * 0.9 + ny * side * sz * 0.95,
        );
        ctx.lineTo(px - dx * sz * 0.5, py - dy * sz * 0.5);
        ctx.closePath();
        ctx.fillStyle = palette.bladeFill;
        ctx.strokeStyle = palette.crimsonEdge;
        ctx.lineWidth = 0.85 * s;
        ctx.fill();
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(px + dx * sz * 1.5, py + dy * sz * 1.5);
      ctx.lineTo(px + nx * sz * 0.72, py + ny * sz * 0.72);
      ctx.lineTo(px - dx * sz * 1.1, py - dy * sz * 1.1);
      ctx.lineTo(px - nx * sz * 0.72, py - ny * sz * 0.72);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 1.0 * s;
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.crimsonEdge;
      ctx.beginPath();
      ctx.arc(px, py, sz * 0.34, 0, Math.PI * 2);
      ctx.fill();
    };

    const lanes = [-1.0, -0.5, 0.5, 1.0];
    for (const lane of lanes) {
      const pts: Point[] = [];
      const steps = 12;
      const lenFactor = Math.abs(lane) > 0.7 ? 0.88 : 1.04;
      for (let i = 0; i <= steps; i += 1) {
        const u = i / steps;
        const st = this.sampleStationAt(0.44 + u * 0.54 * lenFactor);
        const flare = Math.sin(u * Math.PI * 0.85) * 19 * lane * s;
        const wave = Math.sin(travel * 0.7 - u * 4.2 + lane * 1.8) * (4.5 + 3 * u) * s;
        pts.push(this.pointOnStation(st, 0, flare + wave));
      }

      for (let i = 0; i < pts.length - 1; i += 1) {
        const u = i / pts.length;
        this.drawBoneStrut(ctx, pts[i], pts[i + 1], (1.5 - u * 0.6) * s, (1.4 - u * 0.6) * s, palette);
      }

      const tip = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      drawScytheOcellus(tip.x, tip.y, Math.atan2(tip.y - prev.y, tip.x - prev.x), (Math.abs(lane) > 0.7 ? 5.2 : 6.4) * s);
    }

    const endSt = this.sampleStationAt(0.98);
    drawScytheOcellus(endSt.x, endSt.y, endSt.angle + Math.PI, 7.8 * s);
  }

  private drawVertebrae(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const s = state.scale;
    const pulseA = (state.wingPhase * 0.24) % 1;

    for (let index = VERTEBRA_COUNT - 1; index >= 0; index -= 1) {
      const ratio = index / (VERTEBRA_COUNT - 1);
      const t = 0.02 + ratio * 0.94;
      const station = this.sampleStationAt(t);
      const vScale = (1.14 - ratio * 0.70) * s;
      const halfW = (3.4 + (t > 0.10 && t < 0.42 ? 1.4 : 0)) * vScale;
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

      if (t <= 0.46) {
        const spineFront = this.pointOnStation(station, frontLen * 0.82, 0);
        const spineLeft = this.pointOnStation(station, -0.8 * vScale, halfW * 0.28);
        const spineTail = this.pointOnStation(station, -backLen * 1.45, 0);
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

      const nearPulse = Math.abs(t - pulseA) < 0.08;
      ctx.beginPath();
      ctx.arc(station.x, station.y, (nearPulse ? 1.55 : 0.95) * Math.max(0.6, vScale), 0, Math.PI * 2);
      ctx.fillStyle = nearPulse ? palette.eyeCore : palette.jointNode;
      ctx.fill();
    }
  }

  private drawHead(ctx: CanvasRenderingContext2D, state: FenghuangCanvasRenderState, palette: Palette) {
    const size = 1.45 * state.scale;
    const jaw = clamp(state.jawOpen ?? 0.12, 0, 1);
    const charge = clamp(state.chargeAmount ?? 0, 0, 1);
    const travel = state.travelPhase ?? 0;

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    if (jaw > 0.18 || charge > 0.2) {
      const intensity = Math.max(jaw, charge);
      ctx.save();
      ctx.globalAlpha *= clamp((intensity - 0.15) / 0.85, 0, 1) * 0.78;
      ctx.beginPath();
      ctx.ellipse(9.5 * size, 0, 7.2 * size, 3.4 * size * jaw + 1.4 * size, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();
      ctx.restore();
    }

    // Articulated Lower Beak-Mandibles
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-1.5 * size, side * 3.8 * size);
      ctx.rotate(side * (0.06 + jaw * 0.36));

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(5.6 * size, side * 2.8 * size);
      ctx.quadraticCurveTo(14.5 * size, side * 2.4 * size, 21.0 * size, -side * 1.0 * size);
      ctx.lineTo(14.0 * size, -side * 0.2 * size);
      ctx.lineTo(9.0 * size, -side * 0.9 * size);
      ctx.lineTo(4.0 * size, side * 0.4 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.95 * size;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3 Swept Imperial Crown-Saber Horns
    for (const side of [-1, 1]) {
      const sway = Math.sin(travel * 0.65 + side) * 1.4 * size;
      ctx.beginPath();
      ctx.moveTo(-4.0 * size, side * 4.4 * size);
      ctx.bezierCurveTo(-11.0 * size, side * 9.0 * size, -18.5 * size, side * 12.2 * size + sway, -26.5 * size, side * 11.4 * size + sway);
      ctx.bezierCurveTo(-19.0 * size, side * 7.6 * size + sway * 0.5, -12.0 * size, side * 4.4 * size, -7.8 * size, side * 2.4 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneDark;
      ctx.strokeStyle = palette.crimsonEdge;
      ctx.lineWidth = 0.95 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-7.0 * size, side * 4.6 * size);
      ctx.quadraticCurveTo(-15.5 * size, side * 8.8 * size, -24.2 * size, side * 10.6 * size + sway);
      ctx.strokeStyle = palette.boneLight;
      ctx.lineWidth = 0.75 * size;
      ctx.stroke();
    }

    // Center Royal Crown Plume Saber
    const centerSway = Math.sin(travel * 0.65) * 1.2 * size;
    ctx.beginPath();
    ctx.moveTo(-4.5 * size, 0);
    ctx.quadraticCurveTo(-16.0 * size, -2.5 * size + centerSway, -29.5 * size, centerSway);
    ctx.quadraticCurveTo(-16.0 * size, 2.5 * size + centerSway, -4.5 * size, 0);
    ctx.closePath();
    ctx.fillStyle = palette.boneMid;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 0.95 * size;
    ctx.fill();
    ctx.stroke();

    // Faceted Raptor Cranium & Hooked Beak
    ctx.beginPath();
    ctx.moveTo(22.5 * size, 0);
    ctx.lineTo(14.5 * size, -2.2 * size);
    ctx.lineTo(9.2 * size, -4.5 * size);
    ctx.lineTo(2.8 * size, -7.0 * size);
    ctx.lineTo(-5.0 * size, -6.2 * size);
    ctx.lineTo(-10.5 * size, -4.6 * size);
    ctx.lineTo(-12.5 * size, 0);
    ctx.lineTo(-10.5 * size, 4.6 * size);
    ctx.lineTo(-5.0 * size, 6.2 * size);
    ctx.lineTo(2.8 * size, 7.0 * size);
    ctx.lineTo(9.2 * size, 4.5 * size);
    ctx.lineTo(14.5 * size, 2.2 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneDark;
    ctx.strokeStyle = palette.boneLight;
    ctx.lineWidth = 1.3 * size;
    ctx.fill();
    ctx.stroke();

    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(13.0 * size, side * 1.3 * size);
      ctx.lineTo(3.8 * size, side * 6.0 * size);
      ctx.lineTo(-4.8 * size, side * 5.0 * size);
      ctx.lineTo(1.2 * size, side * 1.9 * size);
      ctx.closePath();
      ctx.fillStyle = palette.boneMid;
      ctx.strokeStyle = palette.boneEdge;
      ctx.lineWidth = 0.7 * size;
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(7.6 * size, side * 2.6 * size);
      ctx.lineTo(3.3 * size, side * 4.8 * size);
      ctx.lineTo(1.5 * size, side * 3.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(7.0 * size, side * 2.8 * size);
      ctx.lineTo(3.5 * size, side * 4.4 * size);
      ctx.lineTo(2.2 * size, side * 3.5 * size);
      ctx.closePath();
      ctx.fillStyle = palette.eyeCore;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(19.5 * size, 0);
    ctx.lineTo(9.5 * size, -1.2 * size);
    ctx.lineTo(2.5 * size, 0);
    ctx.lineTo(9.5 * size, 1.2 * size);
    ctx.closePath();
    ctx.fillStyle = palette.boneMid;
    ctx.strokeStyle = palette.coreLine;
    ctx.lineWidth = 0.7 * size;
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    const s0 = this.stations[0];
    const s1 = this.stations[Math.min(2, this.stations.length - 1)];
    const scuteFront = this.pointOnStation(s0, 3.2 * size, 0);
    const scuteLeft = this.pointOnStation(s0, -1.5 * size, s0.width * 0.92);
    const scuteRight = this.pointOnStation(s0, -1.5 * size, -s0.width * 0.92);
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
