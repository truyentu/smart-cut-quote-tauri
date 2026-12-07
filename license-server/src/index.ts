import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { activate } from './handlers/activate';
import { createLicense, listLicenses, revokeLic, updateLic } from './handlers/admin';
import { serveAdminDashboard } from './handlers/adminDashboard';
import {
  approveSaasTrialAdmin,
  exportSaasLeadsCsvAdmin,
  listSaasLeadsAdmin,
  resetSaasPasswordCodeAdmin,
  updateSaasLeadAdmin,
} from './handlers/crmLeads';
import { deactivate } from './handlers/deactivate';
import {
  getFeedbackDetailAdmin,
  listFeedbackAdmin,
  submitCrash,
  submitFeedback,
  updateFeedbackAdmin,
} from './handlers/feedback';
import {
  ackNotificationSaas,
  createNotificationAdmin,
  listNotificationsAdmin,
  updateNotificationAdmin,
} from './handlers/notifications';
import {
  changePasswordSaas,
  consumeUsageSaas,
  deleteAccountSaas,
  deleteWorkspaceCloudCopy,
  exportAccountDataSaas,
  getSaasMe,
  getWorkspaceDb,
  getWorkspaceFile,
  linkSaasLicense,
  loginSaas,
  putWorkspaceDb,
  putWorkspaceFile,
  registerSaas,
  requireSaasAuth,
  resetPasswordSaas,
  updateAccountProfileSaas,
  type SaasVariables,
} from './handlers/saas';
import { verify } from './handlers/verify';
import { requireAdmin } from './lib/auth';
import { saasCorsMiddleware } from './lib/cors';

export type Env = {
  DB: D1Database;
  RATELIMIT: KVNamespace;
  WORKSPACE_BUCKET?: R2Bucket;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY: string;
  ADMIN_SECRET: string;
  LEASE_SECONDS?: string;
  SAAS_ALLOWED_ORIGINS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
};

const app = new Hono<{ Bindings: Env; Variables: SaasVariables }>();

const limit16Kb = bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: 'payload too large' }, 413),
});
const limit128Kb = bodyLimit({
  maxSize: 128 * 1024,
  onError: (c) => c.json({ error: 'payload too large' }, 413),
});
const limitFeedback = bodyLimit({
  maxSize: 1536 * 1024,
  onError: (c) => c.json({ error: 'payload too large' }, 413),
});

// Baseline HTTP security headers for all API responses
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY');
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
});

app.get('/health', (c) => c.json({ ok: true }));
app.post('/activate', limit16Kb, activate);
app.post('/verify', limit16Kb, verify);
app.post('/deactivate', limit16Kb, deactivate);
app.use('/feedback', saasCorsMiddleware);
app.options('/feedback', (c) => c.body(null, 204));
app.post('/feedback', limitFeedback, submitFeedback);
app.use('/crash', saasCorsMiddleware);
app.options('/crash', (c) => c.body(null, 204));
app.post('/crash', limit128Kb, submitCrash);

// Phase 2 & 4: Web SaaS Auth, Phone+Zalo Verification, Daily Trial Quota & Cloud Sync (/saas/*)
app.use('/saas/*', saasCorsMiddleware);
app.options('/saas/*', (c) => c.body(null, 204));
app.post('/saas/auth/register', limit16Kb, registerSaas);
app.post('/saas/auth/login', limit16Kb, loginSaas);
app.post('/saas/auth/reset-password', limit16Kb, resetPasswordSaas);
app.post('/saas/auth/change-password', limit16Kb, requireSaasAuth, changePasswordSaas);
app.get('/saas/me', requireSaasAuth, getSaasMe);
app.get('/saas/account/export', requireSaasAuth, exportAccountDataSaas);
app.patch('/saas/account', limit16Kb, requireSaasAuth, updateAccountProfileSaas);
app.delete('/saas/account', limit16Kb, requireSaasAuth, deleteAccountSaas);
app.post('/saas/notifications/:id/ack', limit16Kb, requireSaasAuth, ackNotificationSaas);
app.post('/saas/usage/consume', limit16Kb, requireSaasAuth, consumeUsageSaas);
app.post('/saas/license/link', limit16Kb, requireSaasAuth, linkSaasLicense);
app.get('/saas/workspace/db', requireSaasAuth, getWorkspaceDb);
app.put('/saas/workspace/db', requireSaasAuth, putWorkspaceDb);
app.get('/saas/workspace/files/:sha256', requireSaasAuth, getWorkspaceFile);
app.put('/saas/workspace/files/:sha256', requireSaasAuth, putWorkspaceFile);
app.delete('/saas/workspace/cloud-copy', requireSaasAuth, deleteWorkspaceCloudCopy);

// Mobile-responsive Web Admin Dashboard shell (static HTML only; all /admin/* API calls require x-admin-secret)
app.get('/admin', serveAdminDashboard);
app.get('/admin/', serveAdminDashboard);

app.use('/admin/*', limit16Kb, requireAdmin);
app.post('/admin/licenses', createLicense);
app.get('/admin/licenses', listLicenses);
app.patch('/admin/licenses/:key', updateLic);
app.post('/admin/licenses/:key/revoke', revokeLic);
app.get('/admin/saas-leads', listSaasLeadsAdmin);
app.get('/admin/saas-leads/export.csv', exportSaasLeadsCsvAdmin);
app.post('/admin/saas-leads/:userId/approve-trial', approveSaasTrialAdmin);
app.patch('/admin/saas-leads/:userId', updateSaasLeadAdmin);
app.post('/admin/saas-leads/:userId/reset-password-code', resetSaasPasswordCodeAdmin);
app.get('/admin/feedback', listFeedbackAdmin);
app.get('/admin/feedback/:id', getFeedbackDetailAdmin);
app.patch('/admin/feedback/:id', updateFeedbackAdmin);
app.get('/admin/notifications', listNotificationsAdmin);
app.post('/admin/notifications', createNotificationAdmin);
app.patch('/admin/notifications/:id', updateNotificationAdmin);
export default app;
