export type Money = number;
export const fmt = (n: Money) => "$" + n.toFixed(2);
