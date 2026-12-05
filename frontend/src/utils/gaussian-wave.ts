export interface GaussianWavePathOptions {
  totalHeight: number;
  baselineX: number;
  centerY: number;
  amplitude: number;
  sigma: number;
  hoverCenterY?: number | undefined;
  hoverAmplitude?: number | undefined;
  hoverSigma?: number | undefined;
  samples?: number | undefined;
}

export interface SpringConfig {
  stiffness?: number | undefined;
  damping?: number | undefined;
  mass?: number | undefined;
  dt?: number | undefined;
  restDelta?: number | undefined;
  restVelocity?: number | undefined;
}

export interface SpringStepResult {
  value: number;
  velocity: number;
  done: boolean;
}

interface Point2D {
  x: number;
  y: number;
}

function formatCoord(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function gaussianDisplacement(
  y: number,
  centerY: number,
  amplitude: number,
  sigma: number,
): number {
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(centerY) ||
    !Number.isFinite(amplitude) ||
    !Number.isFinite(sigma) ||
    sigma <= 0
  ) {
    return 0;
  }
  const delta = y - centerY;
  return amplitude * Math.exp(-(delta * delta) / (2 * sigma * sigma));
}

export function buildGaussianWaveSvgPath(options: GaussianWavePathOptions): string {
  const {
    totalHeight,
    baselineX,
    centerY,
    amplitude,
    sigma,
    hoverCenterY,
    hoverAmplitude,
    hoverSigma,
    samples = 48,
  } = options;
  const safeBaselineX = Number.isFinite(baselineX) ? baselineX : 0;

  if (!Number.isFinite(totalHeight) || totalHeight <= 0) {
    return `M ${formatCoord(safeBaselineX)} 0`;
  }

  const sampleCount = Number.isFinite(samples) ? Math.max(2, Math.floor(samples)) : 48;
  const points: Point2D[] = [];
  const hasHoverWave =
    hoverCenterY !== undefined && hoverAmplitude !== undefined && hoverSigma !== undefined;

  for (let i = 0; i <= sampleCount; i += 1) {
    const y = (i / sampleCount) * totalHeight;
    const activeBump = gaussianDisplacement(y, centerY, amplitude, sigma);
    const hoverBump = hasHoverWave
      ? gaussianDisplacement(y, hoverCenterY, hoverAmplitude, hoverSigma)
      : 0;
    const x = safeBaselineX + activeBump + hoverBump;
    points.push({ x, y });
  }

  const first = points[0];
  if (!first) {
    return `M ${formatCoord(safeBaselineX)} 0`;
  }

  const commands: string[] = [`M ${formatCoord(first.x)} ${formatCoord(first.y)}`];

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    if (!p0 || !p1 || !p2 || !p3) {
      continue;
    }

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    commands.push(
      `C ${formatCoord(cp1x)} ${formatCoord(cp1y)} ${formatCoord(cp2x)} ${formatCoord(cp2y)} ${formatCoord(p2.x)} ${formatCoord(p2.y)}`,
    );
  }

  return commands.join(' ');
}

export function stepSpring(
  current: number,
  target: number,
  velocity: number,
  config: SpringConfig = {},
): SpringStepResult {
  const stiffness = config.stiffness ?? 300;
  const damping = config.damping ?? 28;
  const mass = config.mass ?? 1;
  const dt = config.dt ?? 1 / 60;
  const restDelta = config.restDelta ?? 0.001;
  const restVelocity = config.restVelocity ?? 0.001;

  if (!Number.isFinite(current) || !Number.isFinite(target) || !Number.isFinite(velocity)) {
    return {
      value: Number.isFinite(target) ? target : 0,
      velocity: 0,
      done: true,
    };
  }

  if (!Number.isFinite(dt) || dt <= 0) {
    return {
      value: current,
      velocity,
      done: false,
    };
  }

  if (
    !Number.isFinite(mass) ||
    mass <= 0 ||
    !Number.isFinite(stiffness) ||
    stiffness <= 0 ||
    !Number.isFinite(damping) ||
    damping < 0
  ) {
    return {
      value: target,
      velocity: 0,
      done: true,
    };
  }

  const x0 = current - target;
  const v0 = velocity;

  if (Math.abs(x0) <= restDelta && Math.abs(v0) <= restVelocity) {
    return {
      value: target,
      velocity: 0,
      done: true,
    };
  }

  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  let nextX: number;
  let nextV: number;

  if (zeta < 1 - 1e-6) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * dt);
    const a = x0;
    const b = (v0 + zeta * omega * x0) / omegaD;
    const cosTerm = Math.cos(omegaD * dt);
    const sinTerm = Math.sin(omegaD * dt);
    nextX = decay * (a * cosTerm + b * sinTerm);
    nextV =
      decay *
      ((b * omegaD - a * zeta * omega) * cosTerm - (a * omegaD + b * zeta * omega) * sinTerm);
  } else if (zeta <= 1 + 1e-6) {
    const decay = Math.exp(-omega * dt);
    const a = x0;
    const b = v0 + omega * x0;
    nextX = decay * (a + b * dt);
    nextV = decay * (b - omega * (a + b * dt));
  } else {
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega * (zeta - s);
    const r2 = -omega * (zeta + s);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    nextX = c1 * e1 + c2 * e2;
    nextV = c1 * r1 * e1 + c2 * r2 * e2;
  }

  if (Math.abs(nextX) <= restDelta && Math.abs(nextV) <= restVelocity) {
    return {
      value: target,
      velocity: 0,
      done: true,
    };
  }

  return {
    value: target + nextX,
    velocity: nextV,
    done: false,
  };
}
