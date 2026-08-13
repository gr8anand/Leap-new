/**
 * HMRC filing gateway.
 *
 * LEAP_HMRC_MODE=sandbox (default) produces realistic acknowledgements without
 * touching HMRC, so the whole portal is demonstrable end-to-end.
 *
 * To go live you must register as software on the HMRC Developer Hub
 * (https://developer.service.hmrc.gov.uk/), complete the production checklist,
 * and hold client OAuth grants. Implement `submitLiveVatReturn` /
 * `submitLiveCt600` / `submitLiveSa` against the MTD VAT API, Corporation Tax
 * API and Individual Tax API once approved. Real CT600 submissions also require
 * iXBRL compute + the CT API (or Companies House filing integration); SA
 * submission is only available via HMRC-approved software vendors.
 */

const MODE = (process.env.LEAP_HMRC_MODE || "sandbox").toLowerCase();
export const hmrcMode = () => MODE;

export interface HmrcReceipt {
  mode: "sandbox" | "live";
  endpoint: string;
  receiptId: string;
  receiptTimestamp: string;
  processingDate: string;
  formBundleNumber: string;
  fraudPreventionHeaders: boolean;
}

function fakeId(prefix: string): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = prefix;
  for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function sandboxReceipt(endpoint: string): HmrcReceipt {
  return {
    mode: "sandbox",
    endpoint,
    receiptId: fakeId(""),
    receiptTimestamp: new Date().toISOString(),
    processingDate: new Date().toISOString(),
    formBundleNumber: String(Math.floor(1e11 + Math.random() * 9e11)),
    fraudPreventionHeaders: true,
  };
}

export async function submitVatReturn(payload: {
  clientVatNumber: string;
  boxes: Record<string, number>;
  periodEnd: string;
}): Promise<HmrcReceipt> {
  const endpoint = `/organisations/vat/${payload.clientVatNumber}/returns`;
  if (MODE === "live") {
    // TODO: POST to MTD VAT API with OAuth bearer token + fraud prevention headers.
    throw new Error("Live HMRC submission is not configured. Set LEAP_HMRC_MODE=sandbox or implement the live gateway.");
  }
  return sandboxReceipt(endpoint);
}

export async function submitCt600(payload: { utr: string; periodEnd: string; ctDue: number }): Promise<HmrcReceipt> {
  const endpoint = `/corporation-tax/utr/${payload.utr}/returns`;
  if (MODE === "live") {
    throw new Error("Live CT600 submission requires HMRC-approved software registration (see README).");
  }
  return sandboxReceipt(endpoint);
}

export async function submitSelfAssessment(payload: { utr: string; taxYear: string; totalDue: number }): Promise<HmrcReceipt> {
  const endpoint = `/individuals/self-assessment/utr/${payload.utr}/returns/${payload.taxYear}`;
  if (MODE === "live") {
    throw new Error("Live SA submission requires HMRC-approved software registration (see README).");
  }
  return sandboxReceipt(endpoint);
}
