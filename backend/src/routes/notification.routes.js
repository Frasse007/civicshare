import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { notificationIdParams } from '../validators/reservation.validators.js';
import * as ctrl from '../controllers/notification.controller.js';

const router = Router();
router.use(authenticate);
router.get('/', ctrl.list);
router.post('/read-all', ctrl.readAll);
router.patch('/:id/read', validate(notificationIdParams, 'params'), ctrl.read);

export default router;
