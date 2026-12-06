import express from 'express';
import multer from 'multer';
import { authenticate, authorize } from '../middleware/roleAuth.js';
import { uploadPupaProofs } from '../middleware/pupaProofUpload.js';
import {
  createOrganization,
  getOrganizations,
  getOrganizationById,
  updateOrganization,
  deleteOrganization,
  getEmployees,
  createSingleEmployee,
  bulkUploadEmployees,
  updateEmployee,
  toggleEmployeeStatus,
  changeEmployeePassword,
  deleteEmployee,
  getEvaluationConfig,
  updateEvaluationConfig,
  getEvaluationAnalytics,
  getEvaluationResults,
  deleteEvaluationSubmission,
  bulkImportEvaluationScores,
  migrateTiers,
  generateSpectatorCode,
  toggleSpectatorAccess,
  getFacultyList,
  assignFacultyToOrganization,
  getFacultyAssignedOrganizations,
  getOrganizationTiers,
  addOrganizationTier,
  deleteOrganizationTier,
  exportOrganizationEmployees,
} from '../controllers/pupaAdminController.js';
import {
  getEmployeeStatus,
  submitEvaluation,
  changeEmployeeSelfPassword,
  updateEmployeeProfile,
} from '../controllers/pupaEmployeeController.js';
import {
  getWeeklyTaskSets,
  createWeeklyTaskSet,
  updateWeeklyTaskSet,
  deleteWeeklyTaskSet,
  getSubGroups,
  createSubGroup,
  deleteSubGroup,
  assignEmployeeSubGroup,
  getCurrentSprint,
  submitTask,
  postMilestoneShoutout,
  getSocialFeed,
  createFeedPost,
  deleteFeedPost,
  toggleReaction,
  addComment,
  deleteFeedComment,
  getLeaderboardAndAnalytics,
  getTaskSetCompletions,
  getDailyTaskProgramStatus,
  toggleDailyTaskProgramStatus,
  getMonthlyGrowthTrajectory,
  getAdminDailySubmissions,
  getEmployeeDailyTaskStatus,
  submitEmployeeDailyTask,
  getAdminFeed,
  createAdminFeedPost,
  getOrganizationCoordinators,
  addOrganizationCoordinator,
  deleteOrganizationCoordinator,
  deleteAdminFeedPost,
  getAdminLeaderboard,
} from '../controllers/pupaTaskController.js';
import {
  getGeneralClientTracker,
  updateGeneralClientConfig,
  submitGeneralDailyLog,
  getClientSpaceForClient,
  createClientSpacePostAsClient,
  commentClientSpaceAsClient,
  deleteClientSpacePostAsClient,
  getAdminGeneralClients,
  getAdminGeneralDailyTaskSettings,
  updateAdminGeneralDailyTaskSettings,
  getAdminClientTracker,
  updateAdminClientStartDate,
  getAdminClientSpace,
  createAdminClientSpacePost,
  commentAdminClientSpace,
  toggleAdminClientSpacePin,
  deleteAdminClientSpacePost,
} from '../controllers/pupaGeneralClientController.js';

const router = express.Router();

// Multer memory storage for task image uploads (e.g. selfies / proof photos)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
});

// Multer storage for community feed posts (supports image and video uploads up to 60MB)
const uploadFeedMedia = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024 }, // 60 MB
}).fields([
  { name: 'imageFile', maxCount: 1 },
  { name: 'videoFile', maxCount: 1 },
]);

// --- Admin Organization Routes ---
router.post('/admin/organizations', authenticate, authorize('admin'), createOrganization);
router.get('/admin/organizations', authenticate, authorize('admin', 'faculty', 'spectator'), getOrganizations);
router.get('/admin/organizations/:id', authenticate, authorize('admin', 'faculty', 'spectator'), getOrganizationById);
router.put('/admin/organizations/:id', authenticate, authorize('admin'), updateOrganization);
router.delete('/admin/organizations/:id', authenticate, authorize('admin'), deleteOrganization);

// --- Organization Custom Tiers Routes ---
router.get('/admin/organizations/:id/tiers', authenticate, authorize('admin', 'faculty', 'spectator'), getOrganizationTiers);
router.post('/admin/organizations/:id/tiers', authenticate, authorize('admin'), addOrganizationTier);
router.delete('/admin/organizations/:id/tiers/:tierName', authenticate, authorize('admin'), deleteOrganizationTier);
router.get('/admin/organizations/:id/export-employees', authenticate, authorize('admin', 'faculty', 'spectator'), exportOrganizationEmployees);

// --- Spectator Access Code Management Routes ---
router.post('/admin/organizations/:id/spectator-code', authenticate, authorize('admin'), generateSpectatorCode);
router.patch('/admin/organizations/:id/spectator-toggle', authenticate, authorize('admin'), toggleSpectatorAccess);

// --- Faculty Assignment Routes ---
router.get('/admin/faculty-list', authenticate, authorize('admin'), getFacultyList);
router.put('/admin/organizations/:id/faculty', authenticate, authorize('admin'), assignFacultyToOrganization);
router.get('/faculty/organizations', authenticate, authorize('admin', 'faculty'), getFacultyAssignedOrganizations);

// --- Admin Employee Routes ---
router.get('/admin/employees', authenticate, authorize('admin', 'faculty', 'spectator'), getEmployees);
router.post('/admin/employees', authenticate, authorize('admin'), createSingleEmployee);
router.post('/admin/employees/bulk-upload', authenticate, authorize('admin'), bulkUploadEmployees);
router.put('/admin/employees/:id', authenticate, authorize('admin'), updateEmployee);
router.patch('/admin/employees/:id/status', authenticate, authorize('admin'), toggleEmployeeStatus);
router.put('/admin/employees/:id/password', authenticate, authorize('admin'), changeEmployeePassword);
router.delete('/admin/employees/:id', authenticate, authorize('admin'), deleteEmployee);

// --- Admin Evaluation Config & Analytics & Results ---
router.get('/admin/organizations/:organizationId/evaluation-config', authenticate, authorize('admin', 'faculty', 'spectator'), getEvaluationConfig);
router.put('/admin/organizations/:organizationId/evaluation-config', authenticate, authorize('admin', 'faculty'), updateEvaluationConfig);
router.get('/admin/organizations/:organizationId/analytics', authenticate, authorize('admin', 'faculty', 'spectator'), getEvaluationAnalytics);
router.get('/admin/organizations/:organizationId/evaluation-results/:phase', authenticate, authorize('admin', 'faculty', 'spectator'), getEvaluationResults);
router.delete('/admin/organizations/:organizationId/evaluation/:phase/:employeeId', authenticate, authorize('admin', 'faculty'), deleteEvaluationSubmission);
router.post('/admin/organizations/:organizationId/evaluation-bulk-import/:phase', authenticate, authorize('admin', 'faculty'), bulkImportEvaluationScores);
router.post('/admin/migrate-tiers', authenticate, authorize('admin'), migrateTiers);

// --- Admin Weekly 4-Tasks & Sub-Groups ---
router.get('/admin/weekly-tasks/:orgId', authenticate, authorize('admin', 'faculty', 'spectator'), getWeeklyTaskSets);
router.post('/admin/weekly-tasks', authenticate, authorize('admin', 'faculty'), createWeeklyTaskSet);
router.put('/admin/weekly-tasks/:id', authenticate, authorize('admin', 'faculty'), updateWeeklyTaskSet);
router.delete('/admin/weekly-tasks/:id', authenticate, authorize('admin', 'faculty'), deleteWeeklyTaskSet);
router.get('/admin/weekly-tasks/:taskSetId/completions', authenticate, authorize('admin', 'faculty', 'spectator'), getTaskSetCompletions);
router.get('/admin/sub-groups/:orgId', authenticate, authorize('admin', 'faculty', 'spectator'), getSubGroups);
router.post('/admin/sub-groups', authenticate, authorize('admin', 'faculty'), createSubGroup);
router.delete('/admin/sub-groups/:id', authenticate, authorize('admin', 'faculty'), deleteSubGroup);
router.patch('/admin/employees/:employeeId/sub-group', authenticate, authorize('admin', 'faculty'), assignEmployeeSubGroup);
router.get('/admin/leaderboard/:orgId', authenticate, authorize('admin', 'faculty', 'spectator'), getAdminLeaderboard);

// --- Admin Fixed Daily 4-Domains, Start/Freeze & Monthly Trajectory ---
router.get('/admin/daily-tasks/status/:orgId', authenticate, authorize('admin', 'faculty', 'spectator'), getDailyTaskProgramStatus);
router.post('/admin/daily-tasks/toggle-status', authenticate, authorize('admin', 'faculty'), toggleDailyTaskProgramStatus);
router.get('/admin/daily-tasks/monthly-trajectory/:organizationId', authenticate, authorize('admin', 'faculty', 'spectator'), getMonthlyGrowthTrajectory);
router.get('/admin/daily-tasks/submissions/:organizationId', authenticate, authorize('admin', 'faculty', 'spectator'), getAdminDailySubmissions);

// --- Admin Community Feed & Coordinator Management ---
router.get('/admin/feed/:orgId', authenticate, authorize('admin', 'faculty', 'spectator'), getAdminFeed);
router.post('/admin/feed/:orgId/post', authenticate, authorize('admin', 'faculty'), uploadFeedMedia, createAdminFeedPost);
router.delete('/admin/feed/:orgId/post/:postId', authenticate, authorize('admin', 'faculty'), deleteAdminFeedPost);
router.delete('/admin/feed/:orgId/post/:submissionId/comment/:commentId', authenticate, authorize('admin', 'faculty'), deleteFeedComment);
router.get('/admin/organizations/:orgId/coordinators', authenticate, authorize('admin', 'faculty', 'spectator'), getOrganizationCoordinators);
router.post('/admin/organizations/:orgId/coordinators', authenticate, authorize('admin', 'faculty'), upload.single('avatarFile'), addOrganizationCoordinator);
router.delete('/admin/organizations/:orgId/coordinators/:coordId', authenticate, authorize('admin', 'faculty'), deleteOrganizationCoordinator);

// --- Employee Routes ---
router.get('/employee/status', authenticate, authorize('employee', 'admin'), getEmployeeStatus);
router.put('/employee/profile', authenticate, authorize('employee', 'admin'), upload.single('avatarFile'), updateEmployeeProfile);
router.post('/employee/evaluation', authenticate, authorize('employee', 'admin'), submitEvaluation);
router.put('/employee/password', authenticate, authorize('employee', 'admin'), changeEmployeeSelfPassword);

// --- Employee Fixed Daily Tasks & Monthly Trajectory ---
router.get('/employee/daily-task/status', authenticate, authorize('employee', 'admin'), getEmployeeDailyTaskStatus);
router.post('/employee/daily-task/submit', authenticate, authorize('employee', 'admin'), uploadPupaProofs, submitEmployeeDailyTask);
router.get('/employee/daily-tasks/monthly-trajectory/:organizationId', authenticate, authorize('employee', 'admin'), getMonthlyGrowthTrajectory);

// --- Employee Cohort & Weekly 4-Tasks & Social Platform ---
router.get('/employee/sprint', authenticate, authorize('employee', 'admin'), getCurrentSprint);
router.post('/employee/tasks/submit', authenticate, authorize('employee', 'admin'), upload.single('imageFile'), submitTask);
router.post('/employee/milestone', authenticate, authorize('employee', 'admin'), upload.single('imageFile'), postMilestoneShoutout);
router.get('/employee/social-feed', authenticate, authorize('employee', 'admin', 'faculty'), getSocialFeed);
router.post('/employee/feed/post', authenticate, authorize('employee', 'admin', 'faculty'), uploadFeedMedia, createFeedPost);
router.delete('/employee/feed/post/:postId', authenticate, authorize('employee', 'admin', 'faculty'), deleteFeedPost);
router.post('/employee/feed/:submissionId/react', authenticate, authorize('employee', 'admin', 'faculty'), toggleReaction);
router.post('/employee/feed/:submissionId/comment', authenticate, authorize('employee', 'admin', 'faculty'), addComment);
router.delete('/employee/feed/:submissionId/comment/:commentId', authenticate, authorize('employee', 'admin', 'faculty'), deleteFeedComment);
router.post('/employee/submissions/:submissionId/react', authenticate, authorize('employee', 'admin', 'faculty'), toggleReaction);
router.post('/employee/submissions/:submissionId/comment', authenticate, authorize('employee', 'admin', 'faculty'), addComment);
router.delete('/employee/submissions/:submissionId/comment/:commentId', authenticate, authorize('employee', 'admin', 'faculty'), deleteFeedComment);
router.get('/employee/leaderboard', authenticate, authorize('employee', 'admin', 'faculty'), getLeaderboardAndAnalytics);

// --- General Clients: 30-Day Scored Habit Tracker & Private Client Space ---
router.get('/general/tracker', authenticate, authorize('employee', 'admin'), getGeneralClientTracker);
router.put('/general/tracker/config', authenticate, authorize('employee', 'admin'), updateGeneralClientConfig);
router.post('/general/tracker/submit', authenticate, authorize('employee', 'admin'), submitGeneralDailyLog);
router.get('/general/client-space', authenticate, authorize('employee', 'admin'), getClientSpaceForClient);
router.post('/general/client-space', authenticate, authorize('employee', 'admin'), uploadFeedMedia, createClientSpacePostAsClient);
router.post('/general/client-space/:postId/comment', authenticate, authorize('employee', 'admin'), commentClientSpaceAsClient);
router.delete('/general/client-space/:postId', authenticate, authorize('employee', 'admin'), deleteClientSpacePostAsClient);

// --- Admin General Clients: Client Selector, Growth Report & Client Space ---
router.get('/admin/general/:orgId/clients', authenticate, authorize('admin', 'faculty'), getAdminGeneralClients);
router.get('/admin/general/:orgId/daily-task-settings', authenticate, authorize('admin', 'faculty'), getAdminGeneralDailyTaskSettings);
router.put('/admin/general/:orgId/daily-task-settings', authenticate, authorize('admin', 'faculty'), updateAdminGeneralDailyTaskSettings);
router.get('/admin/general/:orgId/clients/:employeeId/tracker', authenticate, authorize('admin', 'faculty'), getAdminClientTracker);
router.put('/admin/general/:orgId/clients/:employeeId/start-date', authenticate, authorize('admin', 'faculty'), updateAdminClientStartDate);
router.get('/admin/general/:orgId/client-space/:employeeId', authenticate, authorize('admin', 'faculty'), getAdminClientSpace);
router.post('/admin/general/:orgId/client-space/:employeeId', authenticate, authorize('admin', 'faculty'), uploadFeedMedia, createAdminClientSpacePost);
router.post('/admin/general/:orgId/client-space/post/:postId/comment', authenticate, authorize('admin', 'faculty'), commentAdminClientSpace);
router.patch('/admin/general/:orgId/client-space/post/:postId/pin', authenticate, authorize('admin', 'faculty'), toggleAdminClientSpacePin);
router.delete('/admin/general/:orgId/client-space/post/:postId', authenticate, authorize('admin', 'faculty'), deleteAdminClientSpacePost);

export default router;
