/**
 * A/R aging. $1 = practice_id, $2 = as-of date.
 *
 * open_claims: unpaid balances, read from claims_ar_aging_idx (partial covering
 *   index on practice_id, date_of_service WHERE status is open).
 * bucketed:    age in days -> bucket, joined to the policy for the payer name.
 * Final SELECT: one row per payer, cents per bucket.
 *
 * Buckets: 0-30, 31-60, 61-90, 91+ days since date of service.
 */
export const AR_AGING_SQL = `
WITH open_claims AS (
  SELECT c.policy_id,
         c.total_charge_cents - c.paid_cents AS balance_cents,
         $2::date - c.date_of_service       AS age_days
    FROM claims c
   WHERE c.practice_id = $1
     AND c.status IN ('SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID')
     AND c.date_of_service <= $2::date
),
bucketed AS (
  SELECT ip.payer_name,
         oc.balance_cents,
         CASE
           WHEN oc.age_days <= 30 THEN '0_30'
           WHEN oc.age_days <= 60 THEN '31_60'
           WHEN oc.age_days <= 90 THEN '61_90'
           ELSE '90_plus'
         END AS bucket
    FROM open_claims oc
    JOIN insurance_policies ip
      ON ip.practice_id = $1 AND ip.id = oc.policy_id
)
SELECT payer_name,
       COALESCE(SUM(balance_cents) FILTER (WHERE bucket = '0_30'), 0)::bigint    AS days_0_30,
       COALESCE(SUM(balance_cents) FILTER (WHERE bucket = '31_60'), 0)::bigint   AS days_31_60,
       COALESCE(SUM(balance_cents) FILTER (WHERE bucket = '61_90'), 0)::bigint   AS days_61_90,
       COALESCE(SUM(balance_cents) FILTER (WHERE bucket = '90_plus'), 0)::bigint AS days_90_plus,
       SUM(balance_cents)::bigint AS total,
       COUNT(*)::int              AS claim_count
  FROM bucketed
 GROUP BY payer_name
 ORDER BY total DESC, payer_name`;
