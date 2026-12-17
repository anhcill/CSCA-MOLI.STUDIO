const express = require('express');
const controller = require('../controllers/adminReportCenterController');
const { authenticate, authorizePermission } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticate);
router.get('/summary', authorizePermission('reports.view'), controller.getSummary);
router.get('/items', authorizePermission('reports.view'), controller.getItems);
router.get('/items/:source/:id', authorizePermission('reports.view'), controller.getItemDetail);
router.get('/items/:source/:id/mail-status', authorizePermission('reports.view'), controller.getMailStatus);
router.post('/items/:source/:id/action', authorizePermission('reports.manage'), controller.actionItem);
router.post('/items/:source/:id/thank-you', authorizePermission('reports.manage'), controller.sendThankYou);

module.exports = router;
