import { AuditLog } from '../audit/audit-log.entity';
import { Practice } from '../auth/practice.entity';
import { User } from '../auth/user.entity';
import { ClaimLine } from '../claims/claim-line.entity';
import { Claim } from '../claims/claim.entity';
import { EligibilityCheck } from '../eligibility/eligibility-check.entity';
import { InsurancePolicy } from '../patients/insurance-policy.entity';
import { Patient } from '../patients/patient.entity';
import { PaymentAllocation } from '../payments/payment-allocation.entity';
import { Payment } from '../payments/payment.entity';

/**
 * Entities are flat column mappings (no TypeORM relations). Relationships and
 * tenant isolation live in the database as composite foreign keys.
 */
export const ENTITIES = [
  Practice,
  User,
  Patient,
  InsurancePolicy,
  EligibilityCheck,
  Claim,
  ClaimLine,
  Payment,
  PaymentAllocation,
  AuditLog,
];
