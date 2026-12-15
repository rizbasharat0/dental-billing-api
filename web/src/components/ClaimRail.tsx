import type { ClaimStatus } from '../api';
import { STATUS_LABEL } from '../format';

/**
 * The claim's path through the lifecycle. The last two steps show the actual
 * outcome once there is one (Rejected instead of Accepted, Denied instead of Paid).
 */
export function ClaimRail({ status }: { status: ClaimStatus }) {
  const reached = {
    DRAFT: 1,
    SUBMITTED: 2,
    ACCEPTED: 3,
    REJECTED: 3,
    PAID: 4,
    PARTIALLY_PAID: 4,
    DENIED: 4,
  }[status];
  const review: ClaimStatus = status === 'REJECTED' ? 'REJECTED' : 'ACCEPTED';
  const outcome: ClaimStatus = ['PARTIALLY_PAID', 'DENIED'].includes(status) ? status : 'PAID';
  const steps: { status: ClaimStatus; label: string }[] = [
    { status: 'DRAFT', label: 'Draft' },
    { status: 'SUBMITTED', label: 'Submitted' },
    { status: review, label: STATUS_LABEL[review] },
    { status: outcome, label: STATUS_LABEL[outcome] },
  ];
  const failed = status === 'REJECTED' || status === 'DENIED';

  return (
    <ol className="rail" aria-label={`Claim status: ${STATUS_LABEL[status]}`}>
      {steps.map((step, i) => {
        const n = i + 1;
        const state = n < reached ? 'done' : n === reached ? (failed ? 'failed' : 'current') : 'todo';
        return (
          <li key={step.label} className={`rail-step rail-${state}`} aria-current={n === reached ? 'step' : undefined}>
            <span className="rail-dot" />
            <span className="rail-label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
