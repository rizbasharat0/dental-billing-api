export const ELIGIBILITY_QUEUE = 'eligibility';
export const CLAIM_SUBMISSION_QUEUE = 'claim-submission';

export interface EligibilityJob {
  practiceId: string;
  eligibilityCheckId: string;
}

export interface ClaimSubmissionJob {
  practiceId: string;
  claimId: string;
}

/**
 * Deterministic job IDs: BullMQ ignores an add() whose jobId already exists,
 * so enqueueing the same claim twice produces one job, not two.
 */
export const eligibilityJobId = (checkId: string) => `eligibility-${checkId}`;
export const claimSubmissionJobId = (claimId: string) => `claim-${claimId}`;

/**
 * Worker tuning for hosted Redis with a command quota (e.g. Upstash free tier).
 * An idle worker long-polls for up to 60s per Redis call instead of the default
 * 5s, and checks for stalled jobs every 5 minutes instead of every 30s. New and
 * delayed (retry) jobs still wake the worker immediately.
 */
export const WORKER_OPTIONS = { drainDelay: 60, stalledInterval: 300_000 };
