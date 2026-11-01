/**
 * UIU tuition fees for one trimester (or B.Pharm semester). Pure: no UI or storage imports.
 * Source: UIU "Tuition Fees & Waivers" and "Scholarship, Tuition and Other Fees, Waiver Policy" pages (fetched
 * 1 Nov 2026). The published programme totals equal credits × per-credit fee + term fee × terms (+ lab fees) +
 * the admission fee, so the per-term figures below reproduce them exactly. UIU can change fees without notice:
 * the calculator says so and links the official page.
 */

export const FEES_SOURCE = 'https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/tuition-fees-waiver/';
export const ADMISSION_FEE = 20_000;
/** Refundable ID card caution money, paid at admission. */
export const CAUTION_MONEY = 2_000;
/** Paid before course registration each term; the rest follows in instalments. */
export const PARTIAL_PAYMENT = 20_000;

export interface FeeSchedule {
  perCredit: number;
  /** Trimester (or semester) fee, charged every term. */
  termFee: number;
  /** Lab fee per term, where the programme charges one. */
  labFee: number;
  /** Instalment shares of the balance after the partial payment. */
  instalments: readonly number[];
}

const TRIMESTER: FeeSchedule = { perCredit: 6_500, termFee: 6_500, labFee: 0, instalments: [0.4, 0.3, 0.3] };

/** Fee schedule by catalog programme id. English and MSJ carry a 15% per-credit discount. */
export const FEE_SCHEDULES: Record<string, FeeSchedule> = {
  english: { ...TRIMESTER, perCredit: 5_525 },
  msj: { ...TRIMESTER, perCredit: 5_525 },
  bge: { ...TRIMESTER, labFee: 2_000 },
  pharmacy: { perCredit: 6_500, termFee: 9_750, labFee: 5_000, instalments: [0.25, 0.25, 0.25, 0.25] },
};

export function feeSchedule(programmeId: string | undefined): FeeSchedule {
  return (programmeId && FEE_SCHEDULES[programmeId]) || TRIMESTER;
}

export interface FeeInput {
  schedule: FeeSchedule;
  /** Credits taken for the first time this term (waiver applies). */
  credits: number;
  /** Retake/repeat credits: half the per-credit fee, first retake only, and no waiver or scholarship. */
  retakeCredits: number;
  /** Tuition waiver or scholarship, 0–100. UIU applies only the best one, to tuition only. */
  waiverPercent: number;
  /** First term: adds the admission fee and caution money. */
  firstTerm: boolean;
}

export interface FeeLine {
  label: string;
  amount: number;
}

export interface FeeBreakdown {
  lines: FeeLine[];
  total: number;
  /** What's paid when: the partial payment before registration, then the instalments of the balance. */
  schedule: FeeLine[];
}

const round = (n: number) => Math.round(n);

export function trimesterFees(input: FeeInput): FeeBreakdown {
  const s = input.schedule;
  const waiver = Math.min(100, Math.max(0, input.waiverPercent)) / 100;
  const tuition = input.credits * s.perCredit;
  const lines: FeeLine[] = [{ label: `Tuition (${input.credits} credits × ${s.perCredit.toLocaleString('en-IN')})`, amount: tuition }];
  if (waiver) lines.push({ label: `Waiver ${Math.round(waiver * 100)}% on tuition`, amount: -round(tuition * waiver) });
  if (input.retakeCredits) lines.push({ label: `Retake (${input.retakeCredits} credits at half fee)`, amount: round((input.retakeCredits * s.perCredit) / 2) });
  lines.push({ label: s === FEE_SCHEDULES.pharmacy ? 'Semester fee' : 'Trimester fee', amount: s.termFee });
  if (s.labFee) lines.push({ label: 'Lab fee', amount: s.labFee });
  if (input.firstTerm) {
    lines.push({ label: 'Admission fee (one time)', amount: ADMISSION_FEE });
    lines.push({ label: 'Caution money (refundable)', amount: CAUTION_MONEY });
  }
  const total = lines.reduce((n, l) => n + l.amount, 0);
  const first = Math.min(PARTIAL_PAYMENT, total);
  const balance = total - first;
  const parts = s.instalments.map((p) => round(balance * p));
  parts[parts.length - 1]! += balance - parts.reduce((n, p) => n + p, 0);
  return {
    lines,
    total,
    schedule: [{ label: 'Before registration', amount: first }, ...parts.map((amount, i) => ({ label: `Instalment ${i + 1} (${Math.round(s.instalments[i]! * 100)}%)`, amount }))],
  };
}

/** "৳ 1,23,500" style taka amounts, grouped the Bangladeshi way. */
export function taka(n: number): string {
  return `${n < 0 ? '−' : ''}Tk ${Math.abs(n).toLocaleString('en-IN')}`;
}
