import { round2 } from "./db";

/**
 * Corporation Tax computation (FY2025 rules, simplified).
 * - Profits up to £50,000: small profits rate 19%
 * - Profits over £250,000: main rate 25%
 * - Between: 25% less marginal relief of 3/200 × (250,000 − profits)
 * (Associated companies are ignored in this simplified computation.)
 */
export function computeCorporationTax(profit: number): { rate: number; ctDue: number; note: string } {
  if (profit <= 0) return { rate: 0, ctDue: 0, note: "No taxable profit — nil CT liability." };
  if (profit <= 50000) return { rate: 19, ctDue: round2(profit * 0.19), note: "Small profits rate 19%." };
  if (profit > 250000) return { rate: 25, ctDue: round2(profit * 0.25), note: "Main rate 25%." };
  const gross = profit * 0.25;
  const relief = ((250000 - profit) * 3) / 200;
  return {
    rate: round2(((gross - relief) / profit) * 100 * 100) / 100,
    ctDue: round2(gross - relief),
    note: "Main rate 25% less marginal relief (fraction 3/200).",
  };
}

/**
 * Simplified Self Assessment computation (2025-26 rates):
 * - Personal allowance £12,570 (tapered above £100k)
 * - Income tax bands: 20% to £37,700, 40% to £125,140, 45% above
 * - Dividend allowance £500; rates 8.75% / 33.75% / 39.35%
 * - Class 4 NIC on self-employed profits: 6% (£12,570–£50,270), 2% above
 */
export function computeSelfAssessment(opts: {
  employment: number;
  dividends: number;
  interest: number;
  selfEmployedProfit: number;
  otherIncome: number;
  personalAllowance?: number;
}): {
  taxableIncome: number;
  incomeTax: number;
  dividendTax: number;
  class4Nic: number;
  totalDue: number;
  allowance: number;
} {
  let allowance = opts.personalAllowance ?? 12570;
  const totalIncome = opts.employment + opts.dividends + opts.interest + opts.selfEmployedProfit + opts.otherIncome;
  // PA taper: lose £1 for every £2 over £100k
  if (totalIncome > 100000) allowance = Math.max(0, allowance - Math.floor((totalIncome - 100000) / 2));

  const taxableIncome = Math.max(0, totalIncome - allowance);
  const nonDividend = Math.max(0, taxableIncome - opts.dividends);

  // Non-dividend income tax
  let tax = 0;
  let remaining = nonDividend;
  const bands = [
    { upTo: 37700, rate: 0.2 },
    { upTo: 125140 - allowance, rate: 0.4 },
    { upTo: Infinity, rate: 0.45 },
  ];
  let prev = 0;
  for (const b of bands) {
    const slice = Math.min(remaining, Math.max(0, b.upTo - prev));
    tax += slice * b.rate;
    remaining -= slice;
    prev = b.upTo;
    if (remaining <= 0) break;
  }

  // Dividend tax sits on top of other income
  const dividendAllowance = 500;
  const taxableDividends = Math.max(0, opts.dividends - dividendAllowance);
  let divRemaining = taxableDividends;
  let divTax = 0;
  const usedByOther = nonDividend;
  const divBands = [
    { upTo: 37700, rate: 0.0875 },
    { upTo: 125140 - allowance, rate: 0.3375 },
    { upTo: Infinity, rate: 0.3935 },
  ];
  prev = 0;
  for (const b of divBands) {
    const bandStart = prev;
    const space = Math.max(0, b.upTo - Math.max(bandStart, usedByOther));
    const slice = Math.min(divRemaining, space);
    divTax += slice * b.rate;
    divRemaining -= slice;
    prev = b.upTo;
    if (divRemaining <= 0) break;
  }

  // Class 4 NIC on self-employed profit
  const se = opts.selfEmployedProfit;
  let nic = 0;
  if (se > 12570) {
    nic += (Math.min(se, 50270) - 12570) * 0.06;
    if (se > 50270) nic += (se - 50270) * 0.02;
  }

  return {
    taxableIncome: round2(taxableIncome),
    incomeTax: round2(tax),
    dividendTax: round2(divTax),
    class4Nic: round2(nic),
    totalDue: round2(tax + divTax + nic),
    allowance,
  };
}

export function currentTaxYear(): string {
  const now = new Date();
  const y = now.getUTCMonth() >= 3 && now.getUTCDate() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  // UK tax year starts 6 April
  const ty = now.getUTCMonth() > 3 || (now.getUTCMonth() === 3 && now.getUTCDate() >= 6) ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return `${ty}-${String((ty + 1) % 100).padStart(2, "0")}`;
}
