/**
 * Demo reservations so a fresh deployment shows every dashboard state (overdue, active, upcoming, past).
 * Dates are relative to "today" so the demo never goes stale. Idempotent: only runs on an empty table.
 * Deliberately NOT part of seedDatabase(), so automated tests start from a clean slate.
 */
import { Op } from 'sequelize';
import { User, Tool, Reservation, Notification } from '../models/index.js';
import { env } from '../config/env.js';
import { addDays, todayIn } from '../utils/dates.js';

export async function seedDemoReservations({ now = new Date() } = {}) {
  if ((await Reservation.count()) > 0) return { reservations: 0 };
  const member = await User.findOne({ where: { email: 'member@civicshare.dev' } });
  if (!member) return { reservations: 0 };

  const byName = async (fragment) => Tool.findOne({ where: { name: { [Op.iLike]: `%${fragment}%` } } });
  const [blower, ladder, drill, washer] = await Promise.all([
    byName('Leaf Blower'), byName('Extension Ladder'), byName('Hammer Drill'), byName('Pressure Washer'),
  ]);
  const today = todayIn(env.APP_TIMEZONE, now);
  const d = (n) => addDays(today, n);

  const plan = [
    // Overdue: the seeded "In use" leaf blower was due back 3 days ago.
    blower && { toolId: blower.id, startDate: d(-8), endDate: d(-3), status: 'active', pickedUpAt: now },
    // Active, due soon.
    drill && { toolId: drill.id, startDate: d(-1), endDate: d(2), status: 'active', pickedUpAt: now },
    // Upcoming and pending approval at the desk.
    ladder && { toolId: ladder.id, startDate: d(5), endDate: d(7), status: 'pending', note: 'Cleaning the gutters' },
    // History.
    washer && { toolId: washer.id, startDate: d(-30), endDate: d(-28), status: 'returned', returnedAt: now },
    ladder && { toolId: ladder.id, startDate: d(-60), endDate: d(-58), status: 'cancelled', cancelReason: 'member', cancelledAt: now },
  ].filter(Boolean);

  const rows = await Reservation.bulkCreate(plan.map((p) => ({ ...p, userId: member.id })));
  const drillRow = rows.find((r) => r.toolId === drill?.id);
  if (drill) await drill.update({ status: 'borrowed' });
  if (drillRow) {
    await Notification.create({
      userId: member.id,
      type: 'reservation.created',
      title: 'Welcome to CivicShare',
      message: 'Your demo dashboard shows one overdue loan, one active loan and one upcoming booking.',
      reservationId: drillRow.id,
    });
  }
  return { reservations: rows.length };
}
