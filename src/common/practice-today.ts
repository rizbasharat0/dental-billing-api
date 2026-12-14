import { EntityManager } from 'typeorm';

/**
 * Today's date (YYYY-MM-DD) in the practice's own time zone. A US practice
 * at 9pm Pacific is already "tomorrow" in UTC, so "is this date in the future?"
 * must be answered in local time.
 */
export async function practiceToday(manager: EntityManager, practiceId: string): Promise<string> {
  const rows: { today: string }[] = await manager.query(
    `SELECT to_char((now() AT TIME ZONE timezone)::date, 'YYYY-MM-DD') AS today
       FROM practices WHERE id = $1`,
    [practiceId],
  );
  if (rows.length === 0) throw new Error(`Practice ${practiceId} not found`);
  return rows[0].today;
}
