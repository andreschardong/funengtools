// An NHL rink, to picture amounts of water with: rule 1.2 of the league's Official Rules, in metres.

/** 200 by 85 feet, with corners in the arc of a circle of 28 feet. The boards are ideally 42 inches high. */
export const RINK = {
  length: 60.96, width: 25.908, corner: 8.5344, boards: 1.0668,
} as const;

/** Square metres of ice. */
export const RINK_AREA = RINK.length * RINK.width - (4 - Math.PI) * RINK.corner ** 2;
