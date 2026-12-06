import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../config/database.js';
import { RESERVATION_STATUSES, RESERVATION_STATUS } from '../domain/reservationState.js';

/**
 * A member's request to borrow one tool for a range of whole days (both dates inclusive).
 * Dates are DATEONLY (no time, no time zone) so "May 10-12" means the same thing everywhere.
 */
export class Reservation extends Model {}

Reservation.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    toolId: { type: DataTypes.INTEGER, allowNull: false },
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: false },
    status: { type: DataTypes.ENUM(...RESERVATION_STATUSES), allowNull: false, defaultValue: RESERVATION_STATUS.PENDING },
    note: { type: DataTypes.STRING(300), allowNull: true },
    // Why a reservation was cancelled: 'member' | 'admin' | 'tool_maintenance'.
    cancelReason: { type: DataTypes.STRING(40), allowNull: true },
    cancelledAt: { type: DataTypes.DATE, allowNull: true },
    pickedUpAt: { type: DataTypes.DATE, allowNull: true },
    returnedAt: { type: DataTypes.DATE, allowNull: true },
  },
  {
    sequelize,
    modelName: 'Reservation',
    tableName: 'reservations',
    // Indexes support the two hot queries: "what blocks this tool's calendar?" and "my reservations".
    indexes: [{ fields: ['toolId', 'status', 'startDate', 'endDate'] }, { fields: ['userId', 'status'] }],
    validate: {
      endNotBeforeStart() {
        if (this.endDate < this.startDate) throw new Error('endDate must be on or after startDate');
      },
    },
  },
);
