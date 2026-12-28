import type { TFunction } from 'i18next';

import type { Exercise, ResultChange } from '@/domain';
import type { Language } from '@/i18n';

import { formatWeight } from './amounts';
import { formatNumber, roundTo } from './numbers';
import { formatDuration } from './time';
import { decimalsOf, weightIn, type Units, type WeightUnit } from './units';

/** A plus, or a real minus rather than a hyphen. */
const signOf = (amount: number) => (amount > 0 ? '+' : '−');

/** A change of weight with its sign, unless it rounds to nothing in the chosen unit: "+2,5 кг". */
export function formatWeightChange(kg: number, unit: WeightUnit, t: TFunction, language: Language): string {
  const visible = roundTo(weightIn(Math.abs(kg), unit), decimalsOf(unit)) > 0;
  return `${visible ? signOf(kg) : ''}${formatWeight(Math.abs(kg), unit, t, language)}`;
}

/** How a result differs from the one before it: "+2 повтори", "+2,5 кг", "−0:30", "Без змін". */
export function formatChange(
  { by, amount }: ResultChange,
  exercise: Exercise,
  t: TFunction,
  language: Language,
  units: Units,
): string {
  if (amount === 0) return t('changes.same');

  const size = Math.abs(amount);
  switch (by) {
    case 'load':
      return formatWeightChange(amount, units.weight, t, language);
    case 'time':
      return `${signOf(amount)}${formatDuration(size)}`;
    case 'reps':
      return `${signOf(amount)}${t('changes.reps', { value: formatNumber(size, language), count: roundTo(size, 2) })}`;
    case 'value':
      return `${signOf(amount)}${formatNumber(size, language)}${exercise.unit ? ` ${exercise.unit}` : ''}`;
  }
}
