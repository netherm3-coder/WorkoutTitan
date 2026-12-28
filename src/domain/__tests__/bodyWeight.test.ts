import { bmiOf, bodyWeightAt, FALLBACK_BODY_WEIGHT_KG, latestBodyWeight, weightExtremes } from '../bodyWeight';

const weights = [
  { date: '2026-03-01', kg: 80 },
  { date: '2026-01-10', kg: 78 },
  { date: '2026-06-20', kg: 82.5 },
];

describe('bodyWeightAt', () => {
  it('is the latest weigh-in on or before the day', () => {
    expect(bodyWeightAt('2026-02-15', weights)).toBe(78);
    expect(bodyWeightAt('2026-03-01', weights)).toBe(80);
    expect(bodyWeightAt('2026-12-31', weights)).toBe(82.5);
  });

  it('uses the earliest weigh-in for a workout older than all of them', () => {
    expect(bodyWeightAt('2025-05-05', weights)).toBe(78);
  });

  it('is unknown when nothing has been weighed', () => {
    expect(bodyWeightAt('2026-02-15', [])).toBeNull();
  });

  it('ignores weigh-ins that are not a weight', () => {
    expect(bodyWeightAt('2026-02-15', [{ date: '2026-02-01', kg: 0 }, ...weights])).toBe(78);
    expect(bodyWeightAt('2026-02-15', [{ date: '2026-02-01', kg: NaN }])).toBeNull();
  });
});

describe('latestBodyWeight', () => {
  it('is the most recent weigh-in whatever order they come in', () => {
    expect(latestBodyWeight(weights)).toBe(82.5);
    expect(latestBodyWeight([])).toBeNull();
  });
});

describe('the stand-in body weight', () => {
  it('is the 75 kg Record assumed', () => {
    expect(FALLBACK_BODY_WEIGHT_KG).toBe(75);
  });
});

describe('bmiOf', () => {
  it('is weight over height squared, to one decimal', () => {
    expect(bmiOf(80, 180)).toEqual({ value: 24.7, category: 'normal' });
  });

  it('puts the value in the category of adults that Record names', () => {
    const category = (kg: number) => bmiOf(kg, 100)?.category;
    expect([18.4, 18.5, 24.9, 25, 29.9, 30].map(category)).toEqual([
      'underweight',
      'normal',
      'normal',
      'overweight',
      'overweight',
      'obese',
    ]);
  });

  it('takes the category of the number it shows', () => {
    // 24.96 shows as 25.0, so it is not "normal" next to a 25.0.
    expect(bmiOf(24.96, 100)).toEqual({ value: 25, category: 'overweight' });
  });

  it('is unknown without a height', () => {
    expect(bmiOf(80, null)).toBeNull();
    expect(bmiOf(80, 0)).toBeNull();
    expect(bmiOf(0, 180)).toBeNull();
  });
});

describe('weightExtremes', () => {
  it('are the lightest and the heaviest weigh-in with their days', () => {
    expect(weightExtremes(weights)).toEqual({ lowest: { date: '2026-01-10', kg: 78 }, highest: { date: '2026-06-20', kg: 82.5 } });
  });

  it('are the latest of equal ones, in whatever order they come', () => {
    const equal = [
      { date: '2026-01-01', kg: 80 },
      { date: '2026-03-01', kg: 80 },
      { date: '2026-02-01', kg: 80 },
    ];

    expect(weightExtremes(equal)).toEqual({ lowest: { date: '2026-03-01', kg: 80 }, highest: { date: '2026-03-01', kg: 80 } });
  });

  it('are none before the first weigh-in', () => {
    expect(weightExtremes([])).toBeNull();
  });
});
