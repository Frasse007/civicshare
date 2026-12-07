import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../config/database.js';

// An in-app message for one user (e.g. "your booking was cancelled because the tool is under maintenance").
export class Notification extends Model {}

Notification.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.STRING(40), allowNull: false },
    title: { type: DataTypes.STRING(120), allowNull: false },
    message: { type: DataTypes.STRING(400), allowNull: false },
    reservationId: { type: DataTypes.INTEGER, allowNull: true },
    readAt: { type: DataTypes.DATE, allowNull: true },
  },
  { sequelize, modelName: 'Notification', tableName: 'notifications', indexes: [{ fields: ['userId', 'readAt'] }] },
);
