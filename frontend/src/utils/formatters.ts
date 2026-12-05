export type DifficultyVariant = 'easy' | 'medium' | 'hard';

export interface CurrencyFormatOptions {
  includeSymbol?: boolean | undefined;
}

const BRL_CURRENCY_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const BRL_DECIMAL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function padTwoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatSecondsToClock(seconds: number): string {
  const safeSeconds = !Number.isFinite(seconds) || seconds < 0 ? 0 : Math.floor(seconds);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;

  if (hours > 0) {
    return `${padTwoDigits(hours)}:${padTwoDigits(minutes)}:${padTwoDigits(remainingSeconds)}`;
  }

  return `${padTwoDigits(minutes)}:${padTwoDigits(remainingSeconds)}`;
}

export function formatCurrencyBRL(value: number, options: CurrencyFormatOptions = {}): string {
  const safeValue = Number.isFinite(value) ? value : 0;
  const includeSymbol = options.includeSymbol ?? true;

  if (!includeSymbol) {
    return BRL_DECIMAL_FORMATTER.format(safeValue);
  }

  return BRL_CURRENCY_FORMATTER.format(safeValue).replace(/\u00a0/g, ' ');
}

export function formatReadingMinutes(minutes: number): string {
  const safeMinutes = !Number.isFinite(minutes) || minutes < 0 ? 0 : Math.round(minutes);
  return `${safeMinutes} min`;
}

const DIFFICULTY_MAP: Record<string, DifficultyVariant> = {
  facil: 'easy',
  easy: 'easy',
  iniciante: 'easy',
  beginner: 'easy',
  intermediario: 'medium',
  medio: 'medium',
  medium: 'medium',
  intermediate: 'medium',
  dificil: 'hard',
  hard: 'hard',
  avancado: 'hard',
  advanced: 'hard',
};

export function toDifficultyVariant(difficulty: string): DifficultyVariant {
  const normalized = difficulty
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return DIFFICULTY_MAP[normalized] ?? 'easy';
}
