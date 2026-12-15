import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import { DragonParticleInteraction, type DragonInteractionFrame } from './useDragonParticleInteraction';
import { DragonProceduralRenderer } from './dragonProceduralRenderer';

type Rect = { left: number; top: number; right: number; bottom: number };

const MAX_BODY_POINTS = 64;

class DragonController {
  private readonly rawX = new Float32Array(MAX_BODY_POINTS);
  private readonly rawY = new Float32Array(MAX_BODY_POINTS);
  private readonly rawAngle = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyX = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyY = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyAngle = new Float32Array(MAX_BODY_POINTS);
  private readonly bodyRadius = new Float32Array(MAX_BODY_POINTS);
  private readonly interactionFrame: DragonInteractionFrame = {
    x: 0,
    y: 0,
    heading: 0,
    scale: 1,
    renderScale: 1,
    bodyAngle: this.bodyAngle,
    bodyX: this.bodyX,
    bodyY: this.bodyY,
    bodyRadius: this.bodyRadius,
    stationCount: 0,
    frontCount: 0,
    bodySpacing: 1,
    hasMoved: false,
  };
  private readonly routeX = new Float32Array(3);
  private readonly routeY = new Float32Array(3);

  private routeCount = 0;
  private routeIndex = 0;
  private targetX = 0;
  private targetY = 0;
  private safeRect: Rect | null = null;
  private safePositionInitialized = false;
  private width: number;
  private height: number;
  private scale: number;
  private bodySpacing: number;
  private stationCount: number;
  private maxSpeed: number;
  private angle = -Math.PI * 0.56;
  private speed = 0;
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

  // Pure Canvas visual layer; the controller remains the simulation source.
  private readonly renderer = new DragonProceduralRenderer();

  x: number;
  y: number;

  constructor(width: number, height: number, isDark: boolean) {
    this.width = width;
    this.height = height;
    this.scale = width < 1024 ? 0.74 : 1;
    this.bodySpacing = (width < 1024 ? 7.2 : 8.8) * this.scale;
    this.stationCount = width < 1024 ? 44 : 58;
    this.maxSpeed = (width < 1024 ? 205 : 290) * this.scale;
    this.isDark = isDark;

    this.x = Math.min(width - 48 * this.scale, Math.max(width * 0.78, width - 420 * this.scale));
    this.y = height * 0.48;
    this.seedChain();
  }

  setDarkMode(isDark: boolean) {
    this.isDark = isDark;
  }

  setExternalJawTarget(target: number) {
    this.externalJawTarget = target;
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

  setTarget(x: number, y: number) {
    const safe = this.safeRect;
    if (safe && x >= safe.left && x <= safe.right && y >= safe.top && y <= safe.bottom) {
      x = Math.min(this.width - 12 * this.scale, safe.right + 16 * this.scale);
      y = Math.max(safe.top, Math.min(safe.bottom, y));
    }

    this.routeIndex = 0;
    if (safe && this.intersectsRect(this.x, this.y, x, y, safe)) {
      const pad = 12 * this.scale;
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

  clearTarget() {
    this.isTracking = false;
    this.routeCount = 0;
  }

  getInteractionFrame() {
    const frame = this.interactionFrame;
    frame.x = this.x;
    frame.y = this.y;
    frame.heading = this.angle;
    frame.scale = this.scale;
    frame.renderScale = this.width >= 1024 ? 1.27 : 1;
    frame.stationCount = this.stationCount;
    frame.frontCount = Math.min(this.stationCount, Math.ceil(160 * this.scale / this.bodySpacing) + 1);
    frame.bodySpacing = this.bodySpacing;
    frame.hasMoved = this.hasMoved;
    return frame;
  }

  update(dt: number) {
    const acceleration = 390 * this.scale;
    const deceleration = 440 * this.scale;
    let desiredSpeed = 0;
    let headingError = 0;

    if (this.isTracking && this.routeCount > 0) {
      while (this.routeIndex < this.routeCount - 1) {
        const routeDistance = this.distance(this.x, this.y, this.routeX[this.routeIndex], this.routeY[this.routeIndex]);
        if (routeDistance > 20 * this.scale) break;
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
        const lungeBoost = distance > 130 * this.scale ? 1.35 : 1.0;
        const turnLimit = 4.3 * lungeBoost * dt;
        this.angle = this.wrapAngle(this.angle + Math.max(-turnLimit, Math.min(turnLimit, headingError)));
        const turnFactor = 0.42 + 0.58 * (1 - Math.min(Math.abs(headingError) / Math.PI, 1));
        const brakingSpeed = Math.sqrt(2 * deceleration * distance);
        desiredSpeed = Math.min(this.maxSpeed, distance * 3.1, brakingSpeed) * turnFactor;
      }
    }

    const rate = desiredSpeed > this.speed ? acceleration : deceleration;
    this.speed += Math.max(-rate * dt, Math.min(rate * dt, desiredSpeed - this.speed));
    if (this.speed < 0.04) this.speed = 0;

    const moveX = Math.cos(this.angle) * this.speed * dt;
    const moveY = Math.sin(this.angle) * this.speed * dt;
    const moveDistance = Math.sqrt(moveX * moveX + moveY * moveY);
    if (moveDistance > 0.01) {
      this.x += moveX;
      this.y += moveY;
      this.hasMoved = true;
      this.travelPhase += moveDistance * 0.052;
    }

    this.idleClock += dt;
    this.breathPhase += dt * (1.75 + this.motionAmount * 1.9);

    const desiredMotion = Math.min(1, this.speed / (68 * this.scale));
    this.motionAmount += (desiredMotion - this.motionAmount) * (1 - Math.exp(-dt * 4.8));
    this.wingPhase += dt * (0.7 + this.motionAmount * 3.4);

    const targetTurn = Math.min(1, Math.abs(headingError) / 0.95) * this.motionAmount;
    this.turnIntensity += (targetTurn - this.turnIntensity) * (1 - Math.exp(-dt * 6.5));
    const idleSnarl = 0.10 + 0.05 * Math.sin(this.breathPhase * 0.85);
    const lungeSnarl = this.motionAmount * 0.24 + this.turnIntensity * 0.28;
    const desiredJaw = Math.min(1, Math.max(this.externalJawTarget, idleSnarl + lungeSnarl));
    const jawRate = desiredJaw > this.jawOpen ? 16 : 11;
    this.jawOpen += (desiredJaw - this.jawOpen) * (1 - Math.exp(-dt * jawRate));

    this.updateIKChain(dt);
  }

  draw(ctx: CanvasRenderingContext2D) {
    this.renderer.draw(ctx, {
      x: this.x,
      y: this.y,
      heading: this.angle,
      scale: this.scale,
      viewportWidth: this.width,
      bodyX: this.bodyX,
      bodyY: this.bodyY,
      stationCount: this.stationCount,
      motionAmount: this.motionAmount,
      wingPhase: this.wingPhase,
      travelPhase: this.travelPhase,
      breathPhase: this.breathPhase,
      jawOpen: this.jawOpen,
      isDark: this.isDark,
    });
  }

  private seedChain() {
    const headAnchorDist = 17.5 * this.scale;
    this.rawX[0] = this.x - Math.cos(this.angle) * headAnchorDist;
    this.rawY[0] = this.y - Math.sin(this.angle) * headAnchorDist;
    this.rawAngle[0] = this.angle;

    const last = Math.max(1, this.stationCount - 1);
    for (let i = 1; i < this.stationCount; i += 1) {
      const coilAngle = this.wrapAngle(this.angle + Math.sin(i * 0.13) * 0.42);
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
  }

  private updateIKChain(dt: number) {
    const headAnchorDist = 17.5 * this.scale;
    this.rawX[0] = this.x - Math.cos(this.angle) * headAnchorDist;
    this.rawY[0] = this.y - Math.sin(this.angle) * headAnchorDist;
    this.rawAngle[0] = this.angle;

    const last = Math.max(1, this.stationCount - 1);
    for (let i = 1; i < this.stationCount; i += 1) {
      const ratio = i / last;
      const swim = Math.sin(this.travelPhase - i * 0.23) * (0.16 + 0.84 * ratio) * this.motionAmount * 42 * this.scale * dt;
      const idleTail = Math.sin(this.idleClock * 1.7 - i * 0.18) * Math.pow(ratio, 1.45) * (1 - this.motionAmount * 0.6) * 13.5 * this.scale * dt;
      const lateral = swim + idleTail;

      const nx = -Math.sin(this.rawAngle[i]);
      const ny = Math.cos(this.rawAngle[i]);
      const px = this.rawX[i] + nx * lateral;
      const py = this.rawY[i] + ny * lateral;

      const dx = this.rawX[i - 1] - px;
      const dy = this.rawY[i - 1] - py;
      let segAngle = Math.atan2(dy, dx);

      if (i <= 5) {
        const align = (1 - (i - 1) / 5) * 3.2 * dt;
        segAngle = this.wrapAngle(segAngle + this.wrapAngle(this.rawAngle[i - 1] - segAngle) * Math.min(0.45, align));
      }

      const maxBend = i <= 5 ? 0.115 : 0.175;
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

  private radiusAt(t: number) {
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
  getParticleContainer: () => import('@tsparticles/engine').Container | null,
) {
  const particleInteraction = new DragonParticleInteraction();
  let controller: DragonController | null = null;
  let context: CanvasRenderingContext2D | null = null;
  let appRoot: HTMLElement | null = null;
  let frame = 0;
  let lastTime = 0;
  let inViewport = true;
  let enabled = false;
  let resizeObserver: ResizeObserver | null = null;
  let intersectionObserver: IntersectionObserver | null = null;
  let capabilityQuery: MediaQueryList | null = null;
  let onCapabilityChange: (() => void) | null = null;

  const updateSafeZone = () => {
    if (!controller) return;
    const safeElement = getSafeZone();
    if (!safeElement) {
      controller.setSafeRect(null);
      return;
    }

    const canvasRect = canvasRef.value?.getBoundingClientRect();
    const safeBounds = safeElement.getBoundingClientRect();
    if (!canvasRect) return;
    if (safeBounds.bottom < canvasRect.top || safeBounds.top > canvasRect.bottom
      || safeBounds.right < canvasRect.left || safeBounds.left > canvasRect.right) {
      controller.setSafeRect(null);
      return;
    }
    const padding = (canvasRect.width < 1024 ? 42 : 56) * (canvasRect.width < 1024 ? 0.74 : 1);
    controller.setSafeRect({
      left: Math.max(0, safeBounds.left - canvasRect.left - padding),
      top: Math.max(0, safeBounds.top - canvasRect.top - padding),
      right: Math.min(canvasRect.width, safeBounds.right - canvasRect.left + padding),
      bottom: Math.min(canvasRect.height, safeBounds.bottom - canvasRect.top + padding),
    });
  };

  const drawOnce = () => {
    if (!context || !canvasRef.value || !controller) return;
    const width = canvasRef.value.clientWidth;
    const height = canvasRef.value.clientHeight;
    context.clearRect(0, 0, width, height);
    particleInteraction.draw(context, getDarkMode());
    controller.draw(context);
  };

  const stopFrame = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  };

  const animate = (time: number) => {
    frame = 0;
    if (!enabled || !inViewport || !controller || !context || document.hidden) return;
    const dt = lastTime ? Math.min(0.032, (time - lastTime) / 1000) : 1 / 60;
    lastTime = time;
    controller.update(dt);
    particleInteraction.update(
      getParticleContainer(),
      controller.getInteractionFrame(),
      time,
      enabled && inViewport,
    );
    controller.setExternalJawTarget(particleInteraction.jawTarget);
    drawOnce();
    frame = requestAnimationFrame(animate);
  };

  const wake = () => {
    if (!frame && enabled && inViewport && !document.hidden) frame = requestAnimationFrame(animate);
  };

  const resize = () => {
    const canvas = canvasRef.value;
    if (!canvas || !enabled) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.6);
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight || !controller) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      controller = new DragonController(width, height, getDarkMode());
      updateSafeZone();
      drawOnce();
    } else if (controller) {
      controller.setDarkMode(getDarkMode());
      updateSafeZone();
      drawOnce();
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!enabled || !controller || event.pointerType === 'touch' || !canvasRef.value) return;
    const bounds = canvasRef.value.getBoundingClientRect();
    controller.setTarget(event.clientX - bounds.left, event.clientY - bounds.top);
    wake();
  };

  const onPointerLeave = () => {
    if (!controller) return;
    controller.clearTarget();
  };

  const onVisibilityChange = () => {
    if (document.hidden) stopFrame();
    else wake();
  };

  const setEnabled = (next: boolean) => {
    const canvas = canvasRef.value;
    if (!canvas) return;
    if (enabled === next) {
      canvas.style.display = enabled ? 'block' : 'none';
      return;
    }
    enabled = next;
    canvas.style.display = enabled ? 'block' : 'none';
    if (enabled) {
      resize();
      appRoot?.addEventListener('pointermove', onPointerMove);
      appRoot?.addEventListener('pointerleave', onPointerLeave);
      wake();
    } else {
      stopFrame();
      particleInteraction.clear();
      appRoot?.removeEventListener('pointermove', onPointerMove);
      appRoot?.removeEventListener('pointerleave', onPointerLeave);
      context?.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    }
  };

  watch(getDarkMode, (isDark) => {
    controller?.setDarkMode(isDark);
    drawOnce();
  });

  onMounted(() => {
    const canvas = canvasRef.value;
    if (!canvas) return;
    appRoot = canvas.parentElement;
    context = canvas.getContext('2d', { alpha: true });
    if (!appRoot || !context) return;

    capabilityQuery = window.matchMedia('(min-width: 640px)');
    onCapabilityChange = () => {
      setEnabled(capabilityQuery!.matches);
      if (enabled) wake();
    };
    capabilityQuery.addEventListener('change', onCapabilityChange);

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('scroll', updateSafeZone, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    intersectionObserver = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      if (inViewport) wake();
      else stopFrame();
    });
    intersectionObserver.observe(canvas);

    onCapabilityChange();
    resize();
  });

  onBeforeUnmount(() => {
    stopFrame();
    particleInteraction.clear();
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    if (onCapabilityChange) {
      capabilityQuery?.removeEventListener('change', onCapabilityChange);
    }
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', updateSafeZone);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    appRoot?.removeEventListener('pointermove', onPointerMove);
    appRoot?.removeEventListener('pointerleave', onPointerLeave);
  });
}
