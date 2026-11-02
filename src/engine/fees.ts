/**
 * UIU tuition fees for one trimester (or B.Pharm semester). Pure: no UI or storage imports.
 * Source: UIU "Tuition Fees & Waivers" and "Scholarship, Tuition and Other Fees, Waiver Policy" pages (fetched
 * 1 Nov 2026). The published programme totals equal credits × per-credit fee + term fee × terms (+ lab fees) +
 * the admission fee, so the per-term figures below reproduce them exactly. UIU can change fees without notice:
 * the calculator says so and links the official page.
 */

export const FEES_SOURCE = 'https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/tuition-fees-waiver/';
export const WAIVER_POLICY_SOURCE = 'https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/scholarship-tuition-fee-and-other-fees-waiver-policy/';
export const ACADEMIC_POLICY_SOURCE = 'https://www.uiu.ac.bd/academics/academic-information-policies/';

/**
 * Courses no waiver or scholarship covers, by UIU's waiver policy: thesis, project (FYDP and the capstone or research
 * projects like it), internship. Taught courses about projects ("Project Management", "Project Analysis and
 * Evaluation") are ordinary courses. Retakes and repeats aren't covered either; they're entered separately.
 */
export const NO_WAIVER_COURSE = /\b(thesis|internship|capstone|practicum)\b|^(?!.*\b(management|analysis|appraisals?|planning)\b).*\bproject\b/i;

/**
 * Retake and repeat fees differ between UIU's own pages: the Tuition Fees & Waivers page gives retakes 50% off the
 * first time; the Academic Information Policies page says retakes and repeats pay 100%. The student picks.
 */
export type RetakeRate = 0.5 | 1;

/** Waiver and scholarship rules from UIU's waiver policy, shown as checks next to the fee. */
export const WAIVER_RULES = {
  /** Minimum previous-term GPA to keep most waivers, and the academic (merit) scholarships. */
  keepWaiverGpa: 3.0,
  keepScholarshipGpa: 3.5,
  /** Fewest credits a term for a scholarship or waiver; B.Pharm needs more. */
  minCredits: 9,
  minCreditsPharmacy: 14,
  minCreditsGraduate: 6,
};
export const ADMISSION_FEE = 20_000;
/** Refundable ID card caution money, paid at admission. */
export const CAUTION_MONEY = 2_000;
/** Paid before course registration each term; the rest follows in instalments. */
export const PARTIAL_PAYMENT = 20_000;

export interface FeeSchedule {
  perCredit: number;
  /** Trimester (or semester) fee, charged every term. */
  termFee: number;
  /** What the term fee is called on the fee pages. */
  termLabel?: string;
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
  pharmacy: { perCredit: 6_500, termFee: 9_750, termLabel: 'Semester fee', labFee: 5_000, instalments: [0.25, 0.25, 0.25, 0.25] },
};

export function feeSchedule(programmeId: string | undefined): FeeSchedule {
  return (programmeId && FEE_SCHEDULES[programmeId]) || TRIMESTER;
}

export interface FeeInput {
  schedule: FeeSchedule;
  /** Credits taken for the first time this term that a waiver covers. */
  credits: number;
  /** Thesis, project (FYDP) or internship credits: full fee, no waiver or scholarship. */
  noWaiverCredits?: number;
  /** Retake/repeat credits: no waiver or scholarship, at the chosen share of the fee. */
  retakeCredits: number;
  retakeRate?: RetakeRate;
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
  const per = s.perCredit.toLocaleString('en-IN');
  const lines: FeeLine[] = [{ label: `Tuition: ${input.credits} credits × ${per}`, amount: tuition }];
  if (waiver && tuition) lines.push({ label: `Waiver or scholarship, ${Math.round(waiver * 100)}%`, amount: -round(tuition * waiver) });
  if (input.noWaiverCredits) lines.push({ label: `Thesis, project or internship: ${input.noWaiverCredits} credits × ${per}`, amount: input.noWaiverCredits * s.perCredit });
  const rate = input.retakeRate ?? 0.5;
  if (input.retakeCredits)
    lines.push({ label: `Retake: ${input.retakeCredits} credits at ${rate === 1 ? 'full' : 'half'} fee`, amount: round(input.retakeCredits * s.perCredit * rate) });
  lines.push({ label: s.termLabel ?? 'Trimester fee', amount: s.termFee });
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
