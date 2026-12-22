/** 2 for the right class, 1 for one of its neighbours. */
export const pointsFor = (answer: number, rarity: number): number => Math.max(0, 2 - Math.abs(answer - rarity));

export const total = (points: readonly number[]): number => points.reduce((sum, value) => sum + value, 0);
