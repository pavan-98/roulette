const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export const money = (n: number) => `₹${inr.format(n)}`;
export const signedMoney = (n: number) => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : money(0));
export const compact = (n: number) => (n >= 1000 ? `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)}K` : String(n));

export function time(at: number) {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const CHIP_VALUES = [10, 50, 100, 500, 1000, 5000, 25000];

export function chipTone(amount: number): string {
  if (amount >= 25000) return 'chip-25k';
  if (amount >= 5000) return 'chip-5k';
  if (amount >= 1000) return 'chip-1k';
  if (amount >= 500) return 'chip-500';
  if (amount >= 100) return 'chip-100';
  if (amount >= 50) return 'chip-50';
  return 'chip-10';
}
