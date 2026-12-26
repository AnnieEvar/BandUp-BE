import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { openapiDocument } from './docs/openapi.js';
import { checkResponses } from './middlewares/response-check.middleware.js';
import { authenticateAccessToken } from './modules/auth/entry-points/api/authentication.middleware.js';
import { requireApprovedTeacher, requireRole } from './modules/auth/entry-points/api/authorization.middleware.js';
import { requireTrustedOrigin } from './modules/auth/entry-points/api/csrf.middleware.js';
import { errorHandler } from './middlewares/error-handler.middleware.js';
import { adminUserRouter, userRouter } from './modules/user/entry-points/api/user.routes.js';
import { authRouter } from './modules/auth/entry-points/api/auth.routes.js';
import { practiceSectionRouter } from './modules/question-bank/entry-points/api/practice-section.routes.js';
import { practiceTestRouter } from './modules/question-bank/entry-points/api/practice-test.routes.js';
import { questionGroupRouter, questionRouter } from './modules/question-bank/entry-points/api/question.routes.js';
import { mediaRouter, speakingUploadRouter } from './modules/media/entry-points/api/media.routes.js';
import { perUserLimit } from './middlewares/per-user-rate-limit.middleware.js';
import { forumQuestionRouter, forumSectionRouter } from './modules/question-bank/entry-points/api/forum-section.routes.js';
import { practiceAttemptRouter, practiceCatalogRouter } from './modules/practice/entry-points/api/practice.routes.js';
import { forumRouter, teacherRouter } from './modules/forum/entry-points/api/forum.routes.js';
import { adminTeacherApplicationRouter, teacherApplicationRouter } from './modules/teacher/entry-points/api/teacher-application.routes.js';
import { env } from './config/env.js';

export const app = express();

// Number of proxies in front of Express (Render = 1), so req.ip is the client's IP.
app.set('trust proxy', env.trustProxy);
app.use(express.json({ limit: '1mb' }));
if (!env.isProduction) app.use(checkResponses);

app.get('/', (_req, res) => {
  res.json({ message: 'BandUp API is running' });
});

app.get('/openapi.json', (_req, res) => {
  res.json(openapiDocument);
});

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(null, {
  customSiteTitle: 'BandUp API',
  swaggerOptions: {
    url: '/openapi.json',
    withCredentials: true,
    validatorUrl: null,
  },
}));

// The origins trusted for writes (CSRF) are also allowed to read responses (CORS).
app.use('/api/v1', cors({ origin: [...env.trustedOrigins], credentials: true }));
app.use('/api/v1', requireTrustedOrigin);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/admin', authenticateAccessToken, requireRole(['ADMIN']));
app.use('/api/v1/admin/practice-tests', practiceTestRouter);
app.use('/api/v1/admin/practice-sections', practiceSectionRouter);
app.use('/api/v1/admin/question-groups', questionGroupRouter);
app.use('/api/v1/admin/questions', questionRouter);
app.use('/api/v1/admin/uploads', mediaRouter);
app.use('/api/v1/admin/forum-sections', forumSectionRouter);
app.use('/api/v1/admin/forum-questions', forumQuestionRouter);
app.use('/api/v1/admin/users', adminUserRouter);
app.use('/api/v1/admin/teacher-applications', adminTeacherApplicationRouter);
app.use('/api/v1/teacher-application', authenticateAccessToken, requireRole(['TEACHER']), teacherApplicationRouter);
app.use('/api/v1/practice', practiceCatalogRouter);
app.use('/api/v1/practice/attempts', authenticateAccessToken, requireRole(['STUDENT']), practiceAttemptRouter);
app.use('/api/v1/forum', forumRouter);
app.use('/api/v1/teacher', authenticateAccessToken, requireApprovedTeacher, teacherRouter);
app.use('/api/v1/uploads/speaking', authenticateAccessToken, requireRole(['STUDENT']), perUserLimit(10), speakingUploadRouter);
app.use(errorHandler);
