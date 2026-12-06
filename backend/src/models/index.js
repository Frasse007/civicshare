// Model registry. Import models from here so associations load once.
import { User } from './User.js';
import { Tool } from './Tool.js';
import { Reservation } from './Reservation.js';
import { Notification } from './Notification.js';

// Associations (declared once, here, so no model file has to import another).
User.hasMany(Reservation, { foreignKey: 'userId', as: 'reservations' });
Reservation.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Tool.hasMany(Reservation, { foreignKey: 'toolId', as: 'reservations' });
Reservation.belongsTo(Tool, { foreignKey: 'toolId', as: 'tool' });
User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export { sequelize } from '../config/database.js';
export { User, ROLES } from './User.js';
export { Tool, CATEGORIES, CONDITIONS, STATUSES } from './Tool.js';
export { Reservation, Notification };
