export const filePurposes = [
  "CHECK_IN",
  "CHECK_OUT",
  "CORRECTION_EVIDENCE",
] as const;

export type StoragePurpose = (typeof filePurposes)[number];
export const correctionEvidenceMaxBytes = 1_048_576;
