import { describe, expect, it } from 'vitest';
import {
  buildGaussianWaveSvgPath,
  gaussianDisplacement,
  stepSpring,
} from '@/utils/gaussian-wave';
import {
  formatCurrencyBRL,
  formatReadingMinutes,
  formatSecondsToClock,
  toDifficultyVariant,
} from '@/utils/formatters';

describe('gaussianDisplacement', () => {
  it('reaches exact amplitude peak at y = centerY and decays symmetrically', () => {
    const centerY = 120;
    const amplitude = 16;
    const sigma = 24;

    expect(gaussianDisplacement(centerY, centerY, amplitude, sigma)).toBeCloseTo(amplitude, 10);
    expect(gaussianDisplacement(centerY, centerY, -amplitude, sigma)).toBeCloseTo(-amplitude, 10);

    const offsets = [5, 12, 24, 48, 96];
    for (const offset of offsets) {
      const above = gaussianDisplacement(centerY - offset, centerY, amplitude, sigma);
      const below = gaussianDisplacement(centerY + offset, centerY, amplitude, sigma);
      expect(above).toBeCloseTo(below, 10);
      expect(above).toBeLessThan(amplitude);
      expect(above).toBeGreaterThan(0);
    }
  });

  it('guards against non-positive sigma and non-finite inputs', () => {
    expect(gaussianDisplacement(50, 50, 12, 0)).toBe(0);
    expect(gaussianDisplacement(50, 50, 12, -10)).toBe(0);
    expect(gaussianDisplacement(Number.NaN, 50, 12, 10)).toBe(0);
    expect(gaussianDisplacement(50, 50, Number.POSITIVE_INFINITY, 10)).toBe(0);
  });
});

describe('buildGaussianWaveSvgPath', () => {
  it('builds a valid smooth SVG path starting with M and ending at totalHeight', () => {
    const path = buildGaussianWaveSvgPath({
      totalHeight: 240,
      baselineX: 10,
      centerY: 120,
      amplitude: 14,
      sigma: 28,
      samples: 24,
    });

    expect(path.startsWith('M ')).toBe(true);
    expect(path).toContain(' C ');
    expect(path).not.toContain('NaN');
    expect(path).not.toContain('-0 ');

    const segments = path.split(' C ');
    expect(segments.length).toBe(25);
    expect(segments[segments.length - 1]?.endsWith(' 240')).toBe(true);
    expect(path).toContain(' 24 120');
  });

  it('superposes an optional hover Gaussian wave seamlessly onto the active wave', () => {
    const overlapPath = buildGaussianWaveSvgPath({
      totalHeight: 240,
      baselineX: 2,
      centerY: 120,
      amplitude: 7,
      sigma: 14,
      hoverCenterY: 120,
      hoverAmplitude: 4,
      hoverSigma: 18,
      samples: 24,
    });
    expect(overlapPath).toContain(' 13 120');

    const splitPath = buildGaussianWaveSvgPath({
      totalHeight: 240,
      baselineX: 2,
      centerY: 60,
      amplitude: 7,
      sigma: 14,
      hoverCenterY: 180,
      hoverAmplitude: 4,
      hoverSigma: 18,
      samples: 24,
    });
    expect(splitPath).toContain(' 9 60');
    expect(splitPath).toContain(' 6 180');
  });

  it('handles non-positive totalHeight safely', () => {
    expect(
      buildGaussianWaveSvgPath({
        totalHeight: 0,
        baselineX: 8,
        centerY: 0,
        amplitude: 10,
        sigma: 20,
      }),
    ).toBe('M 8 0');

    expect(
      buildGaussianWaveSvgPath({
        totalHeight: -20,
        baselineX: 4,
        centerY: 0,
        amplitude: 10,
        sigma: 20,
      }),
    ).toBe('M 4 0');
  });
});

describe('stepSpring', () => {
  it('converges to target for critically damped and underdamped springs', () => {
    const regimes = [
      { stiffness: 300, damping: 2 * Math.sqrt(300) },
      { stiffness: 280, damping: 18 },
      { stiffness: 220, damping: 42 },
    ];

    for (const config of regimes) {
      let value = 0;
      let velocity = 0;
      let done = false;

      for (let frame = 0; frame < 600; frame += 1) {
        const next = stepSpring(value, 100, velocity, { ...config, dt: 1 / 60 });
        value = next.value;
        velocity = next.velocity;
        done = next.done;
        if (done) {
          break;
        }
      }

      expect(done).toBe(true);
      expect(value).toBe(100);
      expect(velocity).toBe(0);
    }
  });

  it('preserves momentum when target changes mid-flight for interruptible transitions', () => {
    let value = 0;
    let velocity = 0;

    for (let i = 0; i < 6; i += 1) {
      const step = stepSpring(value, 120, velocity, { stiffness: 320, damping: 28, dt: 1 / 60 });
      value = step.value;
      velocity = step.velocity;
    }

    expect(velocity).toBeGreaterThan(0);

    const interrupted = stepSpring(value, 40, velocity, {
      stiffness: 320,
      damping: 28,
      dt: 1 / 120,
    });

    expect(interrupted.done).toBe(false);
    expect(interrupted.velocity).toBeGreaterThan(0);
    expect(interrupted.value).toBeGreaterThan(value);

    let settledValue = interrupted.value;
    let settledVelocity = interrupted.velocity;
    let settledDone = false;
    for (let i = 0; i < 600; i += 1) {
      const next = stepSpring(settledValue, 40, settledVelocity, {
        stiffness: 320,
        damping: 28,
        dt: 1 / 60,
      });
      settledValue = next.value;
      settledVelocity = next.velocity;
      settledDone = next.done;
      if (settledDone) {
        break;
      }
    }

    expect(settledDone).toBe(true);
    expect(settledValue).toBe(40);
    expect(settledVelocity).toBe(0);
  });

  it('handles edge cases such as dt <= 0 and non-finite inputs', () => {
    expect(stepSpring(10, 50, 5, { dt: 0 })).toEqual({
      value: 10,
      velocity: 5,
      done: false,
    });
    expect(stepSpring(Number.NaN, 50, 0)).toEqual({
      value: 50,
      velocity: 0,
      done: true,
    });
  });
});

describe('formatters', () => {
  it('formats seconds to mm:ss or hh:mm:ss and clamps invalid values', () => {
    expect(formatSecondsToClock(0)).toBe('00:00');
    expect(formatSecondsToClock(1440)).toBe('24:00');
    expect(formatSecondsToClock(65.9)).toBe('01:05');
    expect(formatSecondsToClock(3661)).toBe('01:01:01');
    expect(formatSecondsToClock(-15)).toBe('00:00');
    expect(formatSecondsToClock(Number.NaN)).toBe('00:00');
    expect(formatSecondsToClock(Number.POSITIVE_INFINITY)).toBe('00:00');
  });

  it('formats BRL currency with and without symbol and guards invalid numbers', () => {
    expect(formatCurrencyBRL(497.99)).toBe('R$ 497,99');
    expect(formatCurrencyBRL(497.99, { includeSymbol: false })).toBe('497,99');
    expect(formatCurrencyBRL(1234.5)).toBe('R$ 1.234,50');
    expect(formatCurrencyBRL(0)).toBe('R$ 0,00');
    expect(formatCurrencyBRL(-42.5)).toBe('-R$ 42,50');
    expect(formatCurrencyBRL(Number.NaN)).toBe('R$ 0,00');
  });

  it('formats reading minutes cleanly', () => {
    expect(formatReadingMinutes(5)).toBe('5 min');
    expect(formatReadingMinutes(4.6)).toBe('5 min');
    expect(formatReadingMinutes(0)).toBe('0 min');
    expect(formatReadingMinutes(-3)).toBe('0 min');
    expect(formatReadingMinutes(Number.NaN)).toBe('0 min');
  });

  it('maps localized and English difficulty strings safely', () => {
    expect(toDifficultyVariant('fácil')).toBe('easy');
    expect(toDifficultyVariant('Fácil')).toBe('easy');
    expect(toDifficultyVariant('facil')).toBe('easy');
    expect(toDifficultyVariant('easy')).toBe('easy');
    expect(toDifficultyVariant('intermediário')).toBe('medium');
    expect(toDifficultyVariant('Intermediario')).toBe('medium');
    expect(toDifficultyVariant('Médio')).toBe('medium');
    expect(toDifficultyVariant('medium')).toBe('medium');
    expect(toDifficultyVariant('difícil')).toBe('hard');
    expect(toDifficultyVariant('Dificil')).toBe('hard');
    expect(toDifficultyVariant('hard')).toBe('hard');
    expect(toDifficultyVariant('  unknown  ')).toBe('easy');
    expect(toDifficultyVariant('')).toBe('easy');
  });
});
