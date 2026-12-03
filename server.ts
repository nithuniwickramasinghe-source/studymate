import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, RECEIPTS_ROOT, UPLOAD_ROOT } from './server/db.ts';
import {
  createSession,
  hashPassword,
  hashToken,
  normalizeAccountStatus,
  recordStudentActivity,
  requireAuth,
  resolveSafeUserFilePath,
  revokeSession,
  verifyPassword,
  verifyStoredFilePath,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { verifyFirebaseIdToken } from './server/firebaseAuth.ts';
import {
  checkFeatureQuota,
  createAdminNotification,
  createUserNotification,
  ensureUserSubscription,
  generatePaymentReference,
  getAllPlans,
  getCurrentPeriodYm,
  getPlanById,
  incrementUsageMetric,
  recordPaymentHistory,
  resolveSafeReceiptPath,
  runSubscriptionExpirySweep,
  syncAndGetSubscriptionState,
  verifyStoredReceiptPath,
} from './server/subscription.ts';
import {
  AUTHORIZED_ADMIN_EMAIL,
  createAdminSession,
  getEnvAdminConfig,
  isAdminBootstrapRequired,
  isAuthorizedAdminEmail,
  pruneUnauthorizedAdmins,
  recordAdminAuditLog,
  requireAdmin,
  revokeAdminSession,
  type AdminAuthenticatedRequest,
} from './server/adminAuth.ts';
import { parseUploadedBuffer } from './server/parser.ts';
import {
  analyzeDocumentContent,
  askStudyAssistant,
  generateFlashcardsFromMaterial,
  generateMaterialSummary,
  generatePracticeQuiz,
  generateStudyRecommendations,
  gradeQuizSubmission,
  translateTutorExplanation,
} from './server/ai.ts';
import type {
  AccountStatus,
  DifficultyLevel,
  QuestionType,
  QuizQuestion,
  RevisionScheduleItem,
  SpacedRepetitionReminder,
  StudyLanguage,
  SummaryLength,
  TopicProgressItem,
  TutorMode,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function isStudyLanguage(val: unknown): val is StudyLanguage {
  return val === 'en' || val === 'si' || val === 'ta';
}

function isSummaryLength(val: unknown): val is SummaryLength {
  return val === 'short' || val === 'medium' || val === 'detailed';
}

function isDifficulty(val: unknown): val is DifficultyLevel {
  return val === 'easy' || val === 'medium' || val === 'hard';
}

function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizePhone(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/\s+/g, ' ').slice(0, 32);
}

function isValidOptionalPhone(phone: string): boolean {
  if (!phone) return true;
  return /^[+0-9()\-\s]{6,25}$/.test(phone);
}

// ============================================================================
// Authentication & Profile Routes
// ============================================================================

app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 80);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const phone = sanitizePhone(req.body?.phone);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const preferredLanguage: StudyLanguage = isStudyLanguage(req.body?.preferredLanguage)
      ? req.body.preferredLanguage
      : 'en';

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!isValidOptionalPhone(phone)) {
      res.status(400).json({ error: 'Please enter a valid phone number (digits, spaces, +, -).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare(
      `INSERT INTO users (id, name, email, phone, password_hash, preferred_language, account_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(userId, name, email, phone, passwordHash, preferredLanguage, now);

    // Every new student automatically receives the FREE plan
    ensureUserSubscription(userId);
    recordStudentActivity(userId, 'REGISTERED', {
      preferredLanguage,
      plan: 'free',
    });
    createUserNotification(
      userId,
      'admin_update',
      'Welcome to StudyMate AI (Free Plan)',
      'Your Free Plan (Rs. 0/month) is active with 5 AI summaries, 20 flashcards, and 3 practice quizzes each month.'
    );

    res.status(201).json({
      ok: true,
      user: {
        id: userId,
        name,
        email,
        phone,
        preferredLanguage,
        accountStatus: 'active' as AccountStatus,
        lastSignInAt: null,
        signInCount: 0,
        createdAt: now,
      },
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Failed to create student account.' });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password || password.length > 128) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db
      .prepare(
        `SELECT id, name, email, COALESCE(phone, '') as phone, password_hash, preferred_language,
                COALESCE(account_status, 'active') as account_status,
                last_sign_in_at, COALESCE(sign_in_count, 0) as sign_in_count, created_at
         FROM users WHERE email = ?`
      )
      .get(email) as
      | {
          id: string;
          name: string;
          email: string;
          phone: string;
          password_hash: string;
          preferred_language: StudyLanguage;
          account_status: string;
          last_sign_in_at: string | null;
          sign_in_count: number;
          created_at: string;
        }
      | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const accountStatus = normalizeAccountStatus(userRow.account_status);
    if (accountStatus === 'suspended') {
      recordStudentActivity(userRow.id, 'LOGIN_BLOCKED_SUSPENDED');
      res.status(403).json({
        error: 'Your student account has been suspended by an administrator. Please contact support.',
      });
      return;
    }

    const token = createSession(userRow.id);
    const loginTime = new Date().toISOString();
    recordStudentActivity(userRow.id, 'LOGIN', { accountStatus });

    res.json({
      token,
      user: {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        phone: userRow.phone || '',
        preferredLanguage: userRow.preferred_language,
        accountStatus,
        lastSignInAt: loginTime,
        signInCount: (userRow.sign_in_count || 0) + 1,
        createdAt: userRow.created_at,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Failed to sign in.' });
  }
});

app.post('/api/auth/firebase-google', async (req: Request, res: Response) => {
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const requestedLang: StudyLanguage = isStudyLanguage(req.body?.preferredLanguage)
      ? req.body.preferredLanguage
      : 'en';

    if (!idToken || idToken.length > 8192) {
      res.status(400).json({ error: 'Valid Firebase Google ID token is required.' });
      return;
    }

    let verified;
    try {
      verified = await verifyFirebaseIdToken(idToken);
    } catch (verifyErr) {
      res.status(401).json({
        error:
          verifyErr instanceof Error
            ? verifyErr.message
            : 'Invalid or expired Firebase Google session.',
      });
      return;
    }

    let userRow = db
      .prepare(
        `SELECT id, name, email, COALESCE(phone, '') as phone, preferred_language,
                COALESCE(account_status, 'active') as account_status,
                last_sign_in_at, COALESCE(sign_in_count, 0) as sign_in_count, created_at
         FROM users WHERE LOWER(email) = ?`
      )
      .get(verified.email.toLowerCase()) as
      | {
          id: string;
          name: string;
          email: string;
          phone: string;
          preferred_language: StudyLanguage;
          account_status: string;
          last_sign_in_at: string | null;
          sign_in_count: number;
          created_at: string;
        }
      | undefined;

    if (!userRow) {
      const userId = crypto.randomUUID();
      const now = new Date().toISOString();
      // Unpredictable password hash for Google-authenticated students (never plain-text)
      const placeholderHash = hashPassword(crypto.randomBytes(32).toString('hex'));

      db.prepare(
        `INSERT INTO users (id, name, email, phone, password_hash, preferred_language, account_status, created_at)
         VALUES (?, ?, ?, '', ?, ?, 'active', ?)`
      ).run(userId, verified.name, verified.email, placeholderHash, requestedLang, now);

      ensureUserSubscription(userId);
      recordStudentActivity(userId, 'REGISTERED', {
        provider: 'google',
        firebaseUid: verified.uid,
        preferredLanguage: requestedLang,
        plan: 'free',
      });
      createUserNotification(
        userId,
        'admin_update',
        'Welcome to StudyMate AI (Free Plan)',
        'Your Free Plan (Rs. 0/month) is active with 5 AI summaries, 20 flashcards, and 3 practice quizzes each month.'
      );

      userRow = {
        id: userId,
        name: verified.name,
        email: verified.email,
        phone: '',
        preferred_language: requestedLang,
        account_status: 'active',
        last_sign_in_at: null,
        sign_in_count: 0,
        created_at: now,
      };
    }

    const accountStatus = normalizeAccountStatus(userRow.account_status);
    if (accountStatus === 'suspended') {
      recordStudentActivity(userRow.id, 'LOGIN_BLOCKED_SUSPENDED', { provider: 'google' });
      res.status(403).json({
        error: 'Your student account has been suspended by an administrator. Please contact support.',
      });
      return;
    }

    const token = createSession(userRow.id);
    const loginTime = new Date().toISOString();
    recordStudentActivity(userRow.id, 'LOGIN', {
      provider: 'google',
      firebaseUid: verified.uid,
      accountStatus,
    });

    res.json({
      token,
      user: {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        phone: userRow.phone || '',
        preferredLanguage: userRow.preferred_language,
        accountStatus,
        lastSignInAt: loginTime,
        signInCount: (userRow.sign_in_count || 0) + 1,
        createdAt: userRow.created_at,
      },
    });
  } catch (error) {
    console.error('Firebase Google auth error:', error);
    res.status(500).json({ error: 'Failed to sign in with Google.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  recordStudentActivity(req.user!.id, 'LOGOUT');
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    revokeSession(authHeader.slice('Bearer '.length).trim());
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

app.get('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const sub = syncAndGetSubscriptionState(userId);
  const logs = db
    .prepare(
      'SELECT id, user_id, action, details_json, created_at FROM student_activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
    )
    .all(userId) as Array<{
    id: string;
    user_id: string;
    action: string;
    details_json: string;
    created_at: string;
  }>;

  res.json({
    user: req.user,
    subscription: sub.subscription,
    activityLogs: logs.map((l) => ({
      id: l.id,
      userId: l.user_id,
      action: l.action,
      details: JSON.parse(l.details_json || '{}'),
      createdAt: l.created_at,
    })),
  });
});

app.patch('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const forbiddenKeys = [
    'tier',
    'planId',
    'plan_id',
    'paymentStatus',
    'payment_status',
    'accountStatus',
    'account_status',
    'role',
    'isAdmin',
    'subscriptionStatus',
    'expiryDate',
  ];
  for (const key of forbiddenKeys) {
    if (key in body) {
      res.status(403).json({
        error:
          'Security policy violation: students cannot modify subscription plans, payment approvals, account status, or admin roles.',
      });
      return;
    }
  }

  const nextName =
    typeof body.name === 'string' ? sanitizeString(body.name, 80) : req.user!.name;
  const nextPhone =
    typeof body.phone === 'string' ? sanitizePhone(body.phone) : req.user!.phone;
  const nextLang: StudyLanguage = isStudyLanguage(body.preferredLanguage)
    ? body.preferredLanguage
    : req.user!.preferredLanguage;

  if (!nextName || nextName.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }
  if (!isValidOptionalPhone(nextPhone)) {
    res.status(400).json({ error: 'Please enter a valid phone number.' });
    return;
  }

  db.prepare('UPDATE users SET name = ?, phone = ?, preferred_language = ? WHERE id = ?').run(
    nextName,
    nextPhone,
    nextLang,
    req.user!.id
  );
  recordStudentActivity(req.user!.id, 'PROFILE_UPDATED', {
    preferredLanguage: nextLang,
    updatedPhone: Boolean(nextPhone),
  });

  res.json({
    user: {
      ...req.user!,
      name: nextName,
      phone: nextPhone,
      preferredLanguage: nextLang,
    },
  });
});

app.patch('/api/profile/language', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const language = req.body?.language;
  if (!isStudyLanguage(language)) {
    res.status(400).json({ error: 'Supported languages are English (en), Sinhala (si), and Tamil (ta).' });
    return;
  }

  db.prepare('UPDATE users SET preferred_language = ? WHERE id = ?').run(language, req.user!.id);
  recordStudentActivity(req.user!.id, 'LANGUAGE_CHANGED', { language });
  res.json({ preferredLanguage: language });
});

// Strict privacy enforcement: ordinary students can NEVER list or read another student's profile
app.get('/api/students', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.status(403).json({
    error: 'Access denied. Student records are strictly restricted to authorized administrators.',
  });
});

app.get('/api/students/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.params.id !== req.user!.id) {
    res.status(403).json({
      error: 'Access denied. You may only view your own student profile.',
    });
    return;
  }
  res.json({ user: req.user });
});

app.get('/api/profile/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.params.id !== req.user!.id) {
    res.status(403).json({
      error: 'Access denied. You may only view your own student profile.',
    });
    return;
  }
  res.json({ user: req.user });
});

// ============================================================================
// Study Materials & File Upload Routes
// ============================================================================

function formatMaterialRow(row: {
  id: string;
  user_id: string;
  title: string;
  subject: string;
  primary_topic?: string;
  source_type: string;
  original_filename: string | null;
  mime_type: string | null;
  file_path: string | null;
  extracted_text: string;
  language: StudyLanguage;
  topics_json: string;
  structure_json?: string;
  created_at: string;
}) {
  let topics: string[] = [];
  let structure: Array<{ section: string; keyTakeaway: string }> = [];
  try {
    topics = JSON.parse(row.topics_json || '[]');
  } catch {
    topics = [];
  }
  try {
    structure = JSON.parse(row.structure_json || '[]');
  } catch {
    structure = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    subject: row.subject,
    primaryTopic: row.primary_topic || topics[0] || row.title,
    sourceType: row.source_type,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    hasFile: Boolean(row.file_path),
    extractedText: row.extracted_text,
    language: row.language,
    topics,
    structure,
    createdAt: row.created_at,
  };
}

app.get('/api/materials', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM materials WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Array<Parameters<typeof formatMaterialRow>[0]>;
  res.json({ materials: rows.map(formatMaterialRow) });
});

app.post(
  '/api/materials/upload',
  requireAuth,
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const language: StudyLanguage = isStudyLanguage(req.body?.language)
        ? req.body.language
        : req.user!.preferredLanguage;
      const requestedTitle = sanitizeString(req.body?.title, 140);
      const requestedSubject = sanitizeString(req.body?.subject, 80);
      const pastedText = sanitizeString(req.body?.text, 60000);
      const isHandwritten = req.body?.isHandwritten === 'true' || req.body?.isHandwritten === true;

      if (!req.file && !pastedText) {
        res.status(400).json({ error: 'Please upload a study file or paste your study notes.' });
        return;
      }

      const notesQuota = checkFeatureQuota(userId, 'notes', 1);
      if (!notesQuota.allowed) {
        res.status(402).json({
          error: notesQuota.error,
          code: 'PLAN_LIMIT_REACHED',
          upgradeRequired: true,
        });
        return;
      }

      const materialId = crypto.randomUUID();
      let sourceType = 'text';
      let originalFilename: string | null = null;
      let mimeType: string | null = 'text/plain';
      let storedFilePath: string | null = null;
      let rawText = pastedText;
      let fileBufferForAi: Buffer | undefined;

      if (req.file) {
        originalFilename = path.basename(req.file.originalname).slice(0, 180);
        const parsed = await parseUploadedBuffer(
          req.file.buffer,
          originalFilename,
          req.file.mimetype,
          isHandwritten
        );
        sourceType = parsed.sourceType;
        mimeType = parsed.mimeType;
        rawText = parsed.extractedText;

        if (parsed.needsMultimodalOcr) {
          fileBufferForAi = req.file.buffer;
        }

        // Persist original file securely inside user's confined directory
        const userUploadDir = path.resolve(UPLOAD_ROOT, userId.replace(/[^a-zA-Z0-9_-]/g, ''));
        if (!fs.existsSync(userUploadDir)) {
          fs.mkdirSync(userUploadDir, { recursive: true });
        }
        const safeExt = path.extname(originalFilename).toLowerCase().replace(/[^a-z0-9.]/g, '');
        const safeFilename = `${materialId}${safeExt || '.bin'}`;
        const destPath = resolveSafeUserFilePath(userId, safeFilename);
        fs.writeFileSync(destPath, req.file.buffer);
        storedFilePath = destPath;
      }

      const fallbackTitle =
        requestedTitle ||
        (originalFilename ? path.parse(originalFilename).name : 'Study Note');

      const analysis = await analyzeDocumentContent({
        fileBuffer: fileBufferForAi,
        mimeType: mimeType ?? undefined,
        rawText: rawText || undefined,
        fallbackTitle,
        language,
        isHandwritten,
      });

      const finalTitle = requestedTitle || analysis.suggestedTitle;
      const finalSubject = requestedSubject || analysis.suggestedSubject;
      const finalPrimaryTopic = analysis.primaryTopic || analysis.topics[0] || finalTitle;
      const finalExtractedText = analysis.extractedText || rawText;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO materials
         (id, user_id, title, subject, primary_topic, source_type, original_filename, mime_type, file_path, extracted_text, language, topics_json, structure_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        materialId,
        userId,
        finalTitle,
        finalSubject,
        finalPrimaryTopic,
        sourceType,
        originalFilename,
        mimeType,
        storedFilePath,
        finalExtractedText,
        language,
        JSON.stringify(analysis.topics),
        JSON.stringify(analysis.structure),
        now
      );

      // Automatically generate initial Medium summary + categorized flashcards in parallel upon upload
      let initialSummary = null;
      let initialCollectionId: string | null = null;
      let initialFlashcardsCount = 0;

      const [summaryRes, flashcardsRes] = await Promise.allSettled([
        generateMaterialSummary({
          title: finalTitle,
          subject: finalSubject,
          primaryTopic: finalPrimaryTopic,
          extractedText: finalExtractedText,
          fileBuffer: fileBufferForAi,
          mimeType: mimeType ?? undefined,
          language,
          lengthMode: 'medium',
        }),
        generateFlashcardsFromMaterial({
          title: finalTitle,
          extractedText: finalExtractedText,
          topics: analysis.topics,
          language,
          count: 8,
          fileBuffer: fileBufferForAi,
          mimeType: mimeType ?? undefined,
        }),
      ]);

      if (summaryRes.status === 'fulfilled') {
        const generated = summaryRes.value;
        const summaryId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO summaries
           (id, material_id, user_id, language, length_mode, identified_subject, identified_topic, structure_outline_json, summary_text, important_points_json, definitions_json, dates_formulas_facts_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          summaryId,
          materialId,
          userId,
          language,
          'medium',
          generated.identifiedSubject,
          generated.identifiedTopic,
          JSON.stringify(generated.structureOutline),
          generated.summaryText,
          JSON.stringify(generated.importantPoints),
          JSON.stringify(generated.definitions),
          JSON.stringify(generated.datesFormulasFacts),
          now
        );

        initialSummary = {
          id: summaryId,
          materialId,
          language,
          lengthMode: 'medium' as const,
          identifiedSubject: generated.identifiedSubject,
          identifiedTopic: generated.identifiedTopic,
          structureOutline: generated.structureOutline,
          summaryText: generated.summaryText,
          importantPoints: generated.importantPoints,
          definitions: generated.definitions,
          datesFormulasFacts: generated.datesFormulasFacts,
          createdAt: now,
        };
      } else {
        console.warn('Auto-summary on upload deferred:', summaryRes.reason);
      }

      if (flashcardsRes.status === 'fulfilled' && flashcardsRes.value.length > 0) {
        const colId = crypto.randomUUID();
        db.prepare(
          'INSERT INTO flashcard_collections (id, user_id, title, subject, language, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(colId, userId, finalTitle, finalSubject, language, now);
        initialCollectionId = colId;

        const insertCard = db.prepare(
          `INSERT INTO flashcards
           (id, user_id, collection_id, material_id, language, card_type, question, answer, topic, mastery_level, times_reviewed, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
        );
        for (const card of flashcardsRes.value) {
          insertCard.run(
            crypto.randomUUID(),
            userId,
            colId,
            materialId,
            language,
            card.cardType,
            card.question,
            card.answer,
            card.topic || analysis.topics[0] || 'General',
            now
          );
          initialFlashcardsCount += 1;
        }
      } else if (flashcardsRes.status === 'rejected') {
        console.warn('Auto-flashcards on upload deferred:', flashcardsRes.reason);
      }

      const inserted = db
        .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?')
        .get(materialId, userId) as Parameters<typeof formatMaterialRow>[0];

      res.status(201).json({
        material: formatMaterialRow(inserted),
        initialSummary,
        initialCollectionId,
        initialFlashcardsCount,
      });
    } catch (error) {
      console.error('Upload/Analyze error:', error);
      const message =
        error instanceof Error ? error.message : 'Failed to analyze the uploaded study material.';
      res.status(400).json({ error: message });
    }
  }
);

app.post('/api/materials/sample', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const notesQuota = checkFeatureQuota(req.user!.id, 'notes', 1);
    if (!notesQuota.allowed) {
      res.status(402).json({
        error: notesQuota.error,
        code: 'PLAN_LIMIT_REACHED',
        upgradeRequired: true,
      });
      return;
    }

    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;

    const samples: Record<StudyLanguage, { title: string; subject: string; topics: string[]; text: string }> = {
      en: {
        title: 'Cellular Respiration & ATP Production',
        subject: 'Biology',
        topics: ['Glycolysis', 'Citric Acid Cycle', 'Oxidative Phosphorylation', 'ATP Synthase'],
        text: `Cellular respiration is the metabolic pathway cells use to convert chemical energy from glucose into adenosine triphosphate (ATP).

1. Glycolysis (Cytoplasm):
- Occurs in the cytosol without requiring oxygen (anaerobic).
- One 6-carbon glucose molecule is split into two 3-carbon pyruvate molecules.
- Net yield: 2 ATP (via substrate-level phosphorylation) and 2 NADH.

2. Pyruvate Oxidation & Citric Acid Cycle (Mitochondrial Matrix):
- Pyruvate enters the mitochondria and converts into Acetyl-CoA, releasing CO2 and producing NADH.
- Acetyl-CoA enters the Citric Acid (Krebs) Cycle, generating 2 ATP, 6 NADH, 2 FADH2, and releasing 4 CO2 per glucose molecule.

3. Oxidative Phosphorylation (Inner Mitochondrial Membrane):
- NADH and FADH2 donate high-energy electrons to the Electron Transport Chain (ETC).
- Energy released pumps H+ ions across the inner membrane, creating an electrochemical proton gradient.
- Oxygen acts as the final electron acceptor, combining with H+ to form H2O.
- Protons flow back through ATP synthase (chemiosmosis), driving synthesis of approximately 28 to 32 ATP molecules.`,
      },
      si: {
        title: 'සෛලීය ශ්වසනය සහ ATP නිපදවීම',
        subject: 'ජීව විද්‍යාව',
        topics: ['ග්ලයිකොලිසිය', 'ක්‍රෙබ්ස් චක්‍රය', 'ඔක්සිකාරක පොස්පොරයිලීකරණය', 'ATP සින්තේස්'],
        text: `සෛලීය ශ්වසනය යනු ග්ලූකෝස් වල ඇති රසායනික ශක්තිය සෛලවල භාවිතය සඳහා ATP (ඇඩිනොසින් ට්‍රයිපොස්පේට්) බවට පරිවර්තනය කරන පරිවෘත්තීය ක්‍රියාවලියයි.

1. ග්ලයිකොලිසිය (සෛලප්ලාස්මය):
- ඔක්සිජන් නොමැතිව සෛලප්ලාස්මය තුළ සිදු වේ (නිර්වායු ක්‍රියාවලියකි).
- කාබන් 6 ක් ඇති ග්ලූකෝස් අණුවක් කාබන් 3 ක් ඇති පයිරුවේට් අණු 2 ක් බවට බිඳ වැටේ.
- ශුද්ධ ප්‍රතිඵලය: ATP 2 ක් සහ NADH 2 ක් නිපදවේ.

2. ක්‍රෙබ්ස් චක්‍රය (මයිටොකොන්ඩ්‍රියා පූරකය):
- පයිරුවේට් ඇසිටයිල්-CoA බවට පත්වී ක්‍රෙබ්ස් චක්‍රයට ඇතුළු වේ.
- මෙහිදී CO2 මුදා හරින අතර NADH, FADH2 සහ ATP නිපදවේ.

3. ඔක්සිකාරක පොස්පොරයිලීකරණය:
- ඉලෙක්ට්‍රෝන පරිවහන දාමය හරහා H+ අයන අනුක්‍රමණයක් නිර්මාණය වේ.
- අවසන් ඉලෙක්ට්‍රෝන ප්‍රතිග්‍රාහකයා ලෙස ඔක්සිජන් ක්‍රියා කර ජලය (H2O) සාදයි.
- ATP සින්තේස් හරහා ATP අණු 28–32 ක් පමණ නිපදවේ.`,
      },
      ta: {
        title: 'செல் சுவாசம் மற்றும் ATP உற்பத்தி',
        subject: 'உயிரியல்',
        topics: ['கிளைக்காலைசிஸ்', 'சிட்ரிக் அமில சுழற்சி', 'ஆக்ஸிஜனேற்ற பாஸ்போரிலேஷன்', 'ATP சிந்தேஸ்'],
        text: `செல் சுவாசம் என்பது குளுக்கோஸில் உள்ள வேதியியல் ஆற்றலை செல்கள் பயன்படுத்தக்கூடிய ATP (அடினோசின் ட்ரைபாஸ்பேட்) ஆற்றலாக மாற்றும் வளர்சிதை மாற்ற செயல்முறையாகும்.

1. கிளைக்காலைசிஸ் (சைட்டோபிளாசம்):
- ஆக்ஸிஜன் இல்லாமல் சைட்டோபிளாசத்தில் நடைபெறுகிறது.
- 6-கார்பன் குளுக்கோஸ் மூலக்கூறு இரண்டு 3-கார்பன் பைருவேட் மூலக்கூறுகளாகப் பிரிகிறது.
- நிகர விளைவு: 2 ATP மற்றும் 2 NADH உருவாகின்றன.

2. சிட்ரிக் அமில சுழற்சி (மைட்டோகாண்ட்ரியா):
- பைருவேட் அசிட்டைல்-CoA ஆக மாறி சுழற்சியில் நுழைகிறது.
- கார்பன் டை ஆக்சைடு வெளியேற்றப்பட்டு NADH, FADH2 மற்றும் ATP உற்பத்தி செய்யப்படுகின்றன.

3. ஆக்ஸிஜனேற்ற பாஸ்போரிலேஷன்:
- எலக்ட்ரான் கடத்துச் சங்கிலி வழியாக புரோட்டான் சாய்வு உருவாக்கப்படுகிறது.
- ஆக்ஸிஜன் இறுதி எலக்ட்ரான் ஏற்பியாகச் செயல்பட்டு நீரை (H2O) உருவாக்குகிறது.
- ATP சிந்தேஸ் மூலம் சுமார் 28 முதல் 32 ATP மூலக்கூறுகள் உற்பத்தி செய்யப்படுகின்றன.`,
      },
    };

    const chosen = samples[language];
    const materialId = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO materials
       (id, user_id, title, subject, primary_topic, source_type, original_filename, mime_type, file_path, extracted_text, language, topics_json, structure_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      materialId,
      req.user!.id,
      chosen.title,
      chosen.subject,
      chosen.topics[0] || chosen.title,
      'text',
      null,
      'text/plain',
      null,
      chosen.text,
      language,
      JSON.stringify(chosen.topics),
      JSON.stringify([]),
      now
    );

    const inserted = db
      .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, req.user!.id) as Parameters<typeof formatMaterialRow>[0];

    res.status(201).json({ material: formatMaterialRow(inserted) });
  } catch (error) {
    console.error('Sample creation error:', error);
    res.status(500).json({ error: 'Failed to create sample note.' });
  }
});

app.get('/api/materials/:id/file', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const row = db
      .prepare('SELECT file_path, mime_type, original_filename FROM materials WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | { file_path: string | null; mime_type: string | null; original_filename: string | null }
      | undefined;

    if (!row || !row.file_path) {
      res.status(404).json({ error: 'Uploaded file not found.' });
      return;
    }

    const verifiedPath = verifyStoredFilePath(req.user!.id, row.file_path);
    if (!fs.existsSync(verifiedPath)) {
      res.status(404).json({ error: 'File no longer exists on disk.' });
      return;
    }

    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${(row.original_filename || 'study-file').replace(/"/g, '')}"`
    );
    fs.createReadStream(verifiedPath).pipe(res);
  } catch (error) {
    console.error('File serve error:', error);
    res.status(403).json({ error: 'Access denied.' });
  }
});

app.delete('/api/materials/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const row = db
    .prepare('SELECT file_path FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as { file_path: string | null } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  if (row.file_path) {
    try {
      const safePath = verifyStoredFilePath(req.user!.id, row.file_path);
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch {
      // Ignore unlink failure if path invalid
    }
  }

  db.prepare('DELETE FROM materials WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

// ============================================================================
// 1. AI Note Summarizer Routes
// ============================================================================

function formatSummaryRow(r: {
  id: string;
  material_id: string;
  language: StudyLanguage;
  length_mode: SummaryLength;
  identified_subject?: string;
  identified_topic?: string;
  structure_outline_json?: string;
  summary_text: string;
  important_points_json: string;
  definitions_json: string;
  dates_formulas_facts_json?: string;
  created_at: string;
}) {
  return {
    id: r.id,
    materialId: r.material_id,
    language: r.language,
    lengthMode: r.length_mode,
    identifiedSubject: r.identified_subject || '',
    identifiedTopic: r.identified_topic || '',
    structureOutline: JSON.parse(r.structure_outline_json || '[]'),
    summaryText: r.summary_text,
    importantPoints: JSON.parse(r.important_points_json || '[]'),
    definitions: JSON.parse(r.definitions_json || '[]'),
    datesFormulasFacts: JSON.parse(r.dates_formulas_facts_json || '[]'),
    createdAt: r.created_at,
  };
}

app.get('/api/materials/:id/summaries', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      'SELECT * FROM summaries WHERE material_id = ? AND user_id = ? ORDER BY created_at DESC'
    )
    .all(req.params.id, req.user!.id) as Array<Parameters<typeof formatSummaryRow>[0]>;

  res.json({
    summaries: rows.map(formatSummaryRow),
  });
});

app.post('/api/materials/:id/summarize', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;
    const lengthMode: SummaryLength = isSummaryLength(req.body?.lengthMode)
      ? req.body.lengthMode
      : 'medium';
    const forceRegenerate = Boolean(req.body?.forceRegenerate);

    const material = db
      .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Parameters<typeof formatMaterialRow>[0] | undefined;

    if (!material) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }

    if (!forceRegenerate) {
      const cached = db
        .prepare(
          'SELECT * FROM summaries WHERE material_id = ? AND user_id = ? AND language = ? AND length_mode = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(material.id, req.user!.id, language, lengthMode) as
        | Parameters<typeof formatSummaryRow>[0]
        | undefined;

      if (cached) {
        res.json({ summary: formatSummaryRow(cached) });
        return;
      }
    }

    const summaryQuota = checkFeatureQuota(req.user!.id, 'summaries', 1);
    if (!summaryQuota.allowed) {
      res.status(402).json({
        error: summaryQuota.error,
        code: 'PLAN_LIMIT_REACHED',
        upgradeRequired: true,
      });
      return;
    }

    let fileBuffer: Buffer | undefined;
    if (
      material.file_path &&
      (material.source_type === 'pdf' ||
        material.source_type === 'image' ||
        material.source_type === 'handwritten' ||
        !material.extracted_text.trim())
    ) {
      const safePath = verifyStoredFilePath(req.user!.id, material.file_path);
      if (fs.existsSync(safePath)) {
        const stat = fs.statSync(safePath);
        if (stat.size <= 10 * 1024 * 1024) {
          fileBuffer = fs.readFileSync(safePath);
        }
      }
    }

    const generated = await generateMaterialSummary({
      title: material.title,
      subject: material.subject,
      primaryTopic: material.primary_topic,
      extractedText: material.extracted_text,
      fileBuffer,
      mimeType: material.mime_type ?? undefined,
      language,
      lengthMode,
    });

    const summaryId = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      'DELETE FROM summaries WHERE material_id = ? AND user_id = ? AND language = ? AND length_mode = ?'
    ).run(material.id, req.user!.id, language, lengthMode);

    db.prepare(
      `INSERT INTO summaries
       (id, material_id, user_id, language, length_mode, identified_subject, identified_topic, structure_outline_json, summary_text, important_points_json, definitions_json, dates_formulas_facts_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      summaryId,
      material.id,
      req.user!.id,
      language,
      lengthMode,
      generated.identifiedSubject,
      generated.identifiedTopic,
      JSON.stringify(generated.structureOutline),
      generated.summaryText,
      JSON.stringify(generated.importantPoints),
      JSON.stringify(generated.definitions),
      JSON.stringify(generated.datesFormulasFacts),
      now
    );

    incrementUsageMetric(req.user!.id, 'summaries', 1);

    res.json({
      summary: {
        id: summaryId,
        materialId: material.id,
        language,
        lengthMode,
        identifiedSubject: generated.identifiedSubject,
        identifiedTopic: generated.identifiedTopic,
        structureOutline: generated.structureOutline,
        summaryText: generated.summaryText,
        importantPoints: generated.importantPoints,
        definitions: generated.definitions,
        datesFormulasFacts: generated.datesFormulasFacts,
        createdAt: now,
      },
    });
  } catch (error) {
    console.error('Summarize error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate study summary.',
    });
  }
});

// ============================================================================
// 2. AI Flashcards & Personal Collections Routes
// ============================================================================

app.get('/api/collections', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT c.*,
        COUNT(f.id) as card_count,
        SUM(CASE WHEN f.mastery_level >= 2 THEN 1 ELSE 0 END) as mastered_count
       FROM flashcard_collections c
       LEFT JOIN flashcards f ON f.collection_id = c.id AND f.user_id = c.user_id
       WHERE c.user_id = ?
       GROUP BY c.id
       ORDER BY c.created_at DESC`
    )
    .all(req.user!.id) as Array<{
    id: string;
    user_id: string;
    title: string;
    subject: string;
    language: StudyLanguage;
    card_count: number;
    mastered_count: number | null;
    created_at: string;
  }>;

  res.json({
    collections: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      subject: r.subject,
      language: r.language,
      cardCount: r.card_count || 0,
      masteredCount: r.mastered_count || 0,
      createdAt: r.created_at,
    })),
  });
});

app.post('/api/collections', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeString(req.body?.title, 100);
  const subject = sanitizeString(req.body?.subject, 60) || 'General';
  const language: StudyLanguage = isStudyLanguage(req.body?.language)
    ? req.body.language
    : req.user!.preferredLanguage;

  if (!title) {
    res.status(400).json({ error: 'Collection title is required.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO flashcard_collections (id, user_id, title, subject, language, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, req.user!.id, title, subject, language, now);

  res.status(201).json({
    collection: {
      id,
      userId: req.user!.id,
      title,
      subject,
      language,
      cardCount: 0,
      masteredCount: 0,
      createdAt: now,
    },
  });
});

app.delete('/api/collections/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM flashcard_collections WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  res.json({ ok: true });
});

function isFlashcardCategory(
  val: unknown
): val is 'definition' | 'concept' | 'fact' | 'formula' | 'event' {
  return (
    val === 'definition' ||
    val === 'concept' ||
    val === 'fact' ||
    val === 'formula' ||
    val === 'event'
  );
}

function formatFlashcardRow(r: {
  id: string;
  user_id: string;
  collection_id: string | null;
  material_id: string | null;
  language: StudyLanguage;
  card_type?: string;
  question: string;
  answer: string;
  topic: string;
  mastery_level: number;
  times_reviewed: number;
  interval_days?: number;
  next_review_at?: string | null;
  last_reviewed_at?: string | null;
  created_at: string;
}) {
  return {
    id: r.id,
    userId: r.user_id,
    collectionId: r.collection_id,
    materialId: r.material_id,
    language: r.language,
    cardType: isFlashcardCategory(r.card_type) ? r.card_type : 'concept',
    question: r.question,
    answer: r.answer,
    topic: r.topic,
    masteryLevel: r.mastery_level,
    timesReviewed: r.times_reviewed,
    intervalDays: r.interval_days ?? 1,
    nextReviewAt: r.next_review_at ?? null,
    lastReviewedAt: r.last_reviewed_at ?? null,
    createdAt: r.created_at,
  };
}

app.get('/api/flashcards', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const collectionId = typeof req.query.collectionId === 'string' ? req.query.collectionId : '';
  const materialId = typeof req.query.materialId === 'string' ? req.query.materialId : '';

  let sql = 'SELECT * FROM flashcards WHERE user_id = ?';
  const params: string[] = [req.user!.id];

  if (collectionId && collectionId !== 'all') {
    if (collectionId === 'unassigned') {
      sql += ' AND collection_id IS NULL';
    } else {
      sql += ' AND collection_id = ?';
      params.push(collectionId);
    }
  }
  if (materialId) {
    sql += ' AND material_id = ?';
    params.push(materialId);
  }
  sql += ' ORDER BY created_at DESC';

  const rows = db.prepare(sql).all(...params) as Array<Parameters<typeof formatFlashcardRow>[0]>;
  res.json({ flashcards: rows.map(formatFlashcardRow) });
});

app.post('/api/flashcards/generate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const materialId = sanitizeString(req.body?.materialId, 100);
    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;
    const count = Number(req.body?.count) || 8;
    let collectionId = sanitizeString(req.body?.collectionId, 100) || null;
    const newCollectionTitle = sanitizeString(req.body?.newCollectionTitle, 100);

    const flashcardQuota = checkFeatureQuota(req.user!.id, 'flashcards', 1);
    if (!flashcardQuota.allowed) {
      res.status(402).json({
        error: flashcardQuota.error,
        code: 'PLAN_LIMIT_REACHED',
        upgradeRequired: true,
      });
      return;
    }

    const material = db
      .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, req.user!.id) as Parameters<typeof formatMaterialRow>[0] | undefined;

    if (!material) {
      res.status(404).json({ error: 'Selected study material not found.' });
      return;
    }

    if (collectionId) {
      const col = db
        .prepare('SELECT id FROM flashcard_collections WHERE id = ? AND user_id = ?')
        .get(collectionId, req.user!.id);
      if (!col) {
        res.status(404).json({ error: 'Selected collection not found.' });
        return;
      }
    } else if (newCollectionTitle) {
      collectionId = crypto.randomUUID();
      db.prepare(
        'INSERT INTO flashcard_collections (id, user_id, title, subject, language, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(collectionId, req.user!.id, newCollectionTitle, material.subject, language, new Date().toISOString());
    }

    let fileBuffer: Buffer | undefined;
    if (
      material.file_path &&
      (material.source_type === 'pdf' ||
        material.source_type === 'image' ||
        material.source_type === 'handwritten' ||
        !material.extracted_text.trim())
    ) {
      const safePath = verifyStoredFilePath(req.user!.id, material.file_path);
      if (fs.existsSync(safePath) && fs.statSync(safePath).size <= 10 * 1024 * 1024) {
        fileBuffer = fs.readFileSync(safePath);
      }
    }

    const topics: string[] = JSON.parse(material.topics_json || '[]');
    const generated = await generateFlashcardsFromMaterial({
      title: material.title,
      extractedText: material.extracted_text,
      topics,
      language,
      count,
      fileBuffer,
      mimeType: material.mime_type ?? undefined,
    });

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO flashcards
       (id, user_id, collection_id, material_id, language, card_type, question, answer, topic, mastery_level, times_reviewed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
    );

    const createdCards = generated.map((card) => {
      const id = crypto.randomUUID();
      insertStmt.run(
        id,
        req.user!.id,
        collectionId,
        material.id,
        language,
        card.cardType,
        card.question,
        card.answer,
        card.topic || topics[0] || 'General',
        now
      );
      return {
        id,
        userId: req.user!.id,
        collectionId,
        materialId: material.id,
        language,
        cardType: card.cardType,
        question: card.question,
        answer: card.answer,
        topic: card.topic || topics[0] || 'General',
        masteryLevel: 0,
        timesReviewed: 0,
        createdAt: now,
      };
    });

    incrementUsageMetric(req.user!.id, 'flashcards', createdCards.length);

    res.status(201).json({ flashcards: createdCards, collectionId });
  } catch (error) {
    console.error('Flashcard generation error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate flashcards.',
    });
  }
});

app.post('/api/flashcards', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const question = sanitizeString(req.body?.question, 500);
  const answer = sanitizeString(req.body?.answer, 1200);
  const topic = sanitizeString(req.body?.topic, 80) || 'General';
  const cardType = isFlashcardCategory(req.body?.cardType) ? req.body.cardType : 'concept';
  const collectionId = sanitizeString(req.body?.collectionId, 100) || null;
  const language: StudyLanguage = isStudyLanguage(req.body?.language)
    ? req.body.language
    : req.user!.preferredLanguage;

  if (!question || !answer) {
    res.status(400).json({ error: 'Both question and answer are required.' });
    return;
  }

  if (collectionId) {
    const col = db
      .prepare('SELECT id FROM flashcard_collections WHERE id = ? AND user_id = ?')
      .get(collectionId, req.user!.id);
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO flashcards
     (id, user_id, collection_id, material_id, language, card_type, question, answer, topic, mastery_level, times_reviewed, created_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 0, 0, ?)`
  ).run(id, req.user!.id, collectionId, language, cardType, question, answer, topic, now);

  res.status(201).json({
    flashcard: {
      id,
      userId: req.user!.id,
      collectionId,
      materialId: null,
      language,
      cardType,
      question,
      answer,
      topic,
      masteryLevel: 0,
      timesReviewed: 0,
      createdAt: now,
    },
  });
});

app.patch('/api/flashcards/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const existing = db
    .prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as
    | (Parameters<typeof formatFlashcardRow>[0] & { card_type: string })
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }

  const nextQuestion =
    typeof req.body?.question === 'string'
      ? sanitizeString(req.body.question, 500)
      : existing.question;
  const nextAnswer =
    typeof req.body?.answer === 'string'
      ? sanitizeString(req.body.answer, 1200)
      : existing.answer;
  const nextTopic =
    typeof req.body?.topic === 'string'
      ? sanitizeString(req.body.topic, 80) || existing.topic
      : existing.topic;
  const nextCardType = isFlashcardCategory(req.body?.cardType)
    ? req.body.cardType
    : isFlashcardCategory(existing.card_type)
      ? existing.card_type
      : 'concept';

  if (!nextQuestion || !nextAnswer) {
    res.status(400).json({ error: 'Question and answer cannot be empty.' });
    return;
  }

  const existingFull = existing as Parameters<typeof formatFlashcardRow>[0] & {
    card_type: string;
    interval_days?: number;
    ease_factor?: number;
    last_reviewed_at?: string | null;
    next_review_at?: string | null;
  };

  const nextMastery =
    typeof req.body?.masteryLevel === 'number'
      ? Math.max(0, Math.min(2, Math.round(req.body.masteryLevel)))
      : existing.mastery_level;
  const incrementReview = Boolean(req.body?.reviewed);
  const nextReviewed = existing.times_reviewed + (incrementReview ? 1 : 0);

  let nextIntervalDays = existingFull.interval_days ?? 1;
  let nextEaseFactor = existingFull.ease_factor ?? 2.5;
  let nextLastReviewed = existingFull.last_reviewed_at ?? null;
  let nextReviewAt = existingFull.next_review_at ?? null;

  if (incrementReview) {
    const nowDate = new Date();
    nextLastReviewed = nowDate.toISOString();
    if (nextMastery <= 1) {
      nextIntervalDays = 1;
      nextEaseFactor = Math.max(1.3, Number((nextEaseFactor - 0.2).toFixed(2)));
    } else {
      if (existing.times_reviewed === 0 || nextIntervalDays < 1) {
        nextIntervalDays = 1;
      } else if (nextIntervalDays === 1) {
        nextIntervalDays = 3;
      } else {
        nextIntervalDays = Math.min(60, Math.round(nextIntervalDays * nextEaseFactor));
      }
      nextEaseFactor = Math.min(2.8, Number((nextEaseFactor + 0.1).toFixed(2)));
    }
    const dueDate = new Date(nowDate.getTime() + nextIntervalDays * 24 * 60 * 60 * 1000);
    nextReviewAt = dueDate.toISOString();
  }

  const nextCollectionId =
    req.body?.collectionId === undefined
      ? existing.collection_id
      : req.body.collectionId === null
        ? null
        : sanitizeString(req.body.collectionId, 100);

  if (nextCollectionId) {
    const col = db
      .prepare('SELECT id FROM flashcard_collections WHERE id = ? AND user_id = ?')
      .get(nextCollectionId, req.user!.id);
    if (!col) {
      res.status(404).json({ error: 'Target collection not found.' });
      return;
    }
  }

  db.prepare(
    `UPDATE flashcards
     SET question = ?, answer = ?, topic = ?, card_type = ?, mastery_level = ?, times_reviewed = ?, interval_days = ?, ease_factor = ?, last_reviewed_at = ?, next_review_at = ?, collection_id = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    nextQuestion,
    nextAnswer,
    nextTopic,
    nextCardType,
    nextMastery,
    nextReviewed,
    nextIntervalDays,
    nextEaseFactor,
    nextLastReviewed,
    nextReviewAt,
    nextCollectionId,
    existing.id,
    req.user!.id
  );

  const updated = db
    .prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?')
    .get(existing.id, req.user!.id) as Parameters<typeof formatFlashcardRow>[0];

  res.json({ ok: true, flashcard: formatFlashcardRow(updated) });
});

app.delete('/api/flashcards/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM flashcards WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }
  res.json({ ok: true });
});

// ============================================================================
// 3. AI Practice Questions & Quiz Routes
// ============================================================================

app.get('/api/quizzes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM quizzes WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Array<{
    id: string;
    user_id: string;
    material_id: string | null;
    subject?: string;
    topic_filter?: string | null;
    title: string;
    language: StudyLanguage;
    difficulty: DifficultyLevel;
    questions_json: string;
    user_answers_json: string | null;
    evaluation_json: string | null;
    overall_feedback?: string | null;
    revision_topics_json?: string;
    score_percent: number | null;
    completed_at: string | null;
    created_at: string;
  }>;

  res.json({
    quizzes: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      materialId: r.material_id,
      subject: r.subject || '',
      topicFilter: r.topic_filter ?? null,
      title: r.title,
      language: r.language,
      difficulty: r.difficulty,
      questions: JSON.parse(r.questions_json || '[]'),
      userAnswers: r.user_answers_json ? JSON.parse(r.user_answers_json) : null,
      evaluation: r.evaluation_json ? JSON.parse(r.evaluation_json) : null,
      overallFeedback: r.overall_feedback ?? null,
      revisionTopics: JSON.parse(r.revision_topics_json || '[]'),
      scorePercent: r.score_percent,
      completedAt: r.completed_at,
      createdAt: r.created_at,
    })),
  });
});

app.post('/api/quizzes/generate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const quizQuota = checkFeatureQuota(req.user!.id, 'quizzes', 1);
    if (!quizQuota.allowed) {
      res.status(402).json({
        error: quizQuota.error,
        code: 'PLAN_LIMIT_REACHED',
        upgradeRequired: true,
      });
      return;
    }

    const rawMaterialId = sanitizeString(req.body?.materialId, 100);
    const requestedSubject = sanitizeString(req.body?.subject, 80);
    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;
    const difficulty: DifficultyLevel = isDifficulty(req.body?.difficulty)
      ? req.body.difficulty
      : 'medium';
    const rawTypes = Array.isArray(req.body?.questionTypes)
      ? req.body.questionTypes
      : ['mcq', 'short', 'long', 'true_false', 'fill_blank'];
    const validTypeSet = new Set<QuestionType>([
      'mcq',
      'short',
      'long',
      'structured',
      'true_false',
      'fill_blank',
    ]);
    const questionTypes = rawTypes.filter(
      (t: unknown): t is QuestionType => typeof t === 'string' && validTypeSet.has(t as QuestionType)
    );
    const count = Math.min(Math.max(Number(req.body?.count) || 5, 1), 15);
    const focusTopic = sanitizeString(req.body?.focusTopic, 120) || undefined;

    let selectedMaterials: Array<Parameters<typeof formatMaterialRow>[0]> = [];
    let primaryMaterialId: string | null = null;
    let subjectLabel = requestedSubject;

    if (rawMaterialId && rawMaterialId !== 'all') {
      const mat = db
        .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?')
        .get(rawMaterialId, req.user!.id) as Parameters<typeof formatMaterialRow>[0] | undefined;

      if (!mat) {
        res.status(404).json({ error: 'Selected study material not found.' });
        return;
      }
      selectedMaterials = [mat];
      primaryMaterialId = mat.id;
      subjectLabel = requestedSubject || mat.subject;
    } else if (requestedSubject && requestedSubject !== 'all') {
      selectedMaterials = db
        .prepare('SELECT * FROM materials WHERE user_id = ? AND LOWER(subject) = LOWER(?) ORDER BY created_at DESC')
        .all(req.user!.id, requestedSubject) as Array<Parameters<typeof formatMaterialRow>[0]>;
      primaryMaterialId = selectedMaterials[0]?.id ?? null;
    } else {
      selectedMaterials = db
        .prepare('SELECT * FROM materials WHERE user_id = ? ORDER BY created_at DESC LIMIT 6')
        .all(req.user!.id) as Array<Parameters<typeof formatMaterialRow>[0]>;
      primaryMaterialId = selectedMaterials[0]?.id ?? null;
      subjectLabel = selectedMaterials[0]?.subject || 'General Studies';
    }

    if (selectedMaterials.length === 0) {
      res.status(404).json({ error: 'No uploaded study notes found for the selected subject.' });
      return;
    }

    let fileBuffer: Buffer | undefined;
    let mimeType: string | undefined;
    if (selectedMaterials.length === 1) {
      const sole = selectedMaterials[0];
      if (
        sole.file_path &&
        (sole.source_type === 'pdf' ||
          sole.source_type === 'image' ||
          sole.source_type === 'handwritten' ||
          !sole.extracted_text.trim())
      ) {
        const safePath = verifyStoredFilePath(req.user!.id, sole.file_path);
        if (fs.existsSync(safePath) && fs.statSync(safePath).size <= 10 * 1024 * 1024) {
          fileBuffer = fs.readFileSync(safePath);
          mimeType = sole.mime_type ?? undefined;
        }
      }
    }

    const notesForAi = selectedMaterials.map((m) => {
      let topics: string[] = [];
      try {
        topics = JSON.parse(m.topics_json || '[]');
      } catch {
        topics = [];
      }
      return {
        title: m.title,
        extractedText: m.extracted_text,
        topics,
      };
    });

    const questions = await generatePracticeQuiz({
      subject: subjectLabel || selectedMaterials[0].subject,
      notes: notesForAi,
      language,
      difficulty,
      questionTypes:
        questionTypes.length > 0
          ? questionTypes
          : ['mcq', 'short', 'long', 'true_false', 'fill_blank'],
      count,
      focusTopic,
      fileBuffer,
      mimeType,
    });

    const quizId = crypto.randomUUID();
    const now = new Date().toISOString();
    const baseTitle =
      selectedMaterials.length === 1
        ? selectedMaterials[0].title
        : `${subjectLabel || 'All Notes'} Exam Practice`;
    const quizTitle = focusTopic ? `${baseTitle} — ${focusTopic}` : baseTitle;

    db.prepare(
      `INSERT INTO quizzes
       (id, user_id, material_id, subject, topic_filter, title, language, difficulty, questions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      quizId,
      req.user!.id,
      primaryMaterialId,
      subjectLabel || selectedMaterials[0].subject,
      focusTopic ?? null,
      quizTitle,
      language,
      difficulty,
      JSON.stringify(questions),
      now
    );

    incrementUsageMetric(req.user!.id, 'quizzes', 1);

    res.status(201).json({
      quiz: {
        id: quizId,
        userId: req.user!.id,
        materialId: primaryMaterialId,
        subject: subjectLabel || selectedMaterials[0].subject,
        topicFilter: focusTopic ?? null,
        title: quizTitle,
        language,
        difficulty,
        questions,
        userAnswers: null,
        evaluation: null,
        overallFeedback: null,
        revisionTopics: [],
        scorePercent: null,
        completedAt: null,
        createdAt: now,
      },
    });
  } catch (error) {
    console.error('Quiz generate error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate practice quiz.',
    });
  }
});

app.post('/api/quizzes/:id/submit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const quizRow = db
      .prepare('SELECT * FROM quizzes WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          user_id: string;
          material_id: string | null;
          subject?: string;
          language: StudyLanguage;
          questions_json: string;
        }
      | undefined;

    if (!quizRow) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const rawAnswers = req.body?.answers;
    if (!rawAnswers || typeof rawAnswers !== 'object') {
      res.status(400).json({ error: 'Answers object is required.' });
      return;
    }

    const userAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAnswers as Record<string, unknown>)) {
      userAnswers[k] = typeof v === 'string' ? v.slice(0, 4000) : '';
    }

    let notesContext = '';
    if (quizRow.material_id) {
      const mat = db
        .prepare('SELECT title, extracted_text FROM materials WHERE id = ? AND user_id = ?')
        .get(quizRow.material_id, req.user!.id) as
        | { title: string; extracted_text: string }
        | undefined;
      if (mat) {
        notesContext = `=== ${mat.title} ===\n${mat.extracted_text}`;
      }
    } else if (quizRow.subject) {
      const mats = db
        .prepare(
          'SELECT title, extracted_text FROM materials WHERE user_id = ? AND LOWER(subject) = LOWER(?) LIMIT 4'
        )
        .all(req.user!.id, quizRow.subject) as Array<{ title: string; extracted_text: string }>;
      notesContext = mats.map((m) => `=== ${m.title} ===\n${m.extracted_text}`).join('\n\n');
    }

    const questions: QuizQuestion[] = JSON.parse(quizRow.questions_json || '[]');
    const { evaluation, scorePercent, overallFeedback, revisionTopics } = await gradeQuizSubmission({
      questions,
      userAnswers,
      language: quizRow.language,
      notesContext,
    });

    const completedAt = new Date().toISOString();

    db.prepare(
      `UPDATE quizzes
       SET user_answers_json = ?, evaluation_json = ?, overall_feedback = ?, revision_topics_json = ?, score_percent = ?, completed_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      JSON.stringify(userAnswers),
      JSON.stringify(evaluation),
      overallFeedback,
      JSON.stringify(revisionTopics),
      scorePercent,
      completedAt,
      quizRow.id,
      req.user!.id
    );

    // Aggregate topic performance into topic_progress
    const topicBuckets = new Map<string, { attempts: number; scoreSum: number }>();
    for (const q of questions) {
      const topic = (q.topic || 'General').trim();
      const bucket = topicBuckets.get(topic) ?? { attempts: 0, scoreSum: 0 };
      bucket.attempts += 1;
      bucket.scoreSum += evaluation[q.id]?.score ?? 0;
      topicBuckets.set(topic, bucket);
    }

    for (const [topic, stats] of topicBuckets.entries()) {
      const existingProgress = db
        .prepare(
          'SELECT id, attempts, correct_count FROM topic_progress WHERE user_id = ? AND topic = ? AND (material_id IS ? OR material_id = ?)'
        )
        .get(req.user!.id, topic, quizRow.material_id, quizRow.material_id) as
        | { id: string; attempts: number; correct_count: number }
        | undefined;

      const batchScore = Math.round((stats.scoreSum / stats.attempts) * 100);
      if (existingProgress) {
        db.prepare(
          'UPDATE topic_progress SET attempts = ?, correct_count = ?, last_score = ?, updated_at = ? WHERE id = ?'
        ).run(
          existingProgress.attempts + stats.attempts,
          existingProgress.correct_count + stats.scoreSum,
          batchScore,
          completedAt,
          existingProgress.id
        );
      } else {
        db.prepare(
          `INSERT INTO topic_progress
           (id, user_id, material_id, topic, attempts, correct_count, last_score, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          req.user!.id,
          quizRow.material_id,
          topic,
          stats.attempts,
          stats.scoreSum,
          batchScore,
          completedAt
        );
      }
    }

    res.json({
      userAnswers,
      evaluation,
      scorePercent,
      overallFeedback,
      revisionTopics,
      completedAt,
    });
  } catch (error) {
    console.error('Submit quiz error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to grade quiz submission.',
    });
  }
});

app.delete('/api/quizzes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM quizzes WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Quiz not found.' });
    return;
  }
  res.json({ ok: true });
});

// ============================================================================
// 4. AI Study Assistant Chat Routes
// ============================================================================

function isTutorMode(val: unknown): val is TutorMode {
  return val === 'balanced' || val === 'simple' || val === 'step_by_step' || val === 'example';
}

app.get('/api/materials/:id/chat', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const material = db
    .prepare('SELECT id FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id);
  if (!material) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  const rows = db
    .prepare(
      'SELECT id, material_id, role, language, content, translations_json, created_at FROM chat_messages WHERE material_id = ? AND user_id = ? ORDER BY created_at ASC'
    )
    .all(req.params.id, req.user!.id) as Array<{
    id: string;
    material_id: string;
    role: 'user' | 'assistant';
    language: StudyLanguage;
    content: string;
    translations_json?: string;
    created_at: string;
  }>;

  res.json({
    messages: rows.map((r) => {
      let translations: Partial<Record<StudyLanguage, string>> = {};
      try {
        translations = JSON.parse(r.translations_json || '{}');
      } catch {
        translations = {};
      }
      return {
        id: r.id,
        materialId: r.material_id,
        role: r.role,
        language: r.language,
        content: r.content,
        translations,
        createdAt: r.created_at,
      };
    }),
  });
});

app.post('/api/materials/:id/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const question = sanitizeString(req.body?.question, 2000);
    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;
    const tutorMode: TutorMode = isTutorMode(req.body?.tutorMode)
      ? req.body.tutorMode
      : 'balanced';

    if (!question) {
      res.status(400).json({ error: 'Please enter a question for your study tutor.' });
      return;
    }

    const material = db
      .prepare(
        'SELECT id, title, subject, source_type, mime_type, file_path, extracted_text FROM materials WHERE id = ? AND user_id = ?'
      )
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          title: string;
          subject: string;
          source_type: string;
          mime_type: string | null;
          file_path: string | null;
          extracted_text: string;
        }
      | undefined;

    if (!material) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }

    let fileBuffer: Buffer | undefined;
    if (
      material.file_path &&
      (material.source_type === 'pdf' ||
        material.source_type === 'image' ||
        material.source_type === 'handwritten' ||
        !material.extracted_text.trim())
    ) {
      const safePath = verifyStoredFilePath(req.user!.id, material.file_path);
      if (fs.existsSync(safePath) && fs.statSync(safePath).size <= 10 * 1024 * 1024) {
        fileBuffer = fs.readFileSync(safePath);
      }
    }

    const historyRows = db
      .prepare(
        'SELECT role, content FROM chat_messages WHERE material_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 20'
      )
      .all(material.id, req.user!.id) as Array<{ role: 'user' | 'assistant'; content: string }>;
    historyRows.reverse();

    const userMsgId = crypto.randomUUID();
    const userMsgTime = new Date().toISOString();

    db.prepare(
      'INSERT INTO chat_messages (id, user_id, material_id, role, language, content, translations_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(userMsgId, req.user!.id, material.id, 'user', language, question, '{}', userMsgTime);

    const subState = syncAndGetSubscriptionState(req.user!.id);
    const replyText = await askStudyAssistant({
      title: material.title,
      subject: material.subject,
      extractedText: material.extracted_text,
      history: historyRows,
      question,
      language,
      tutorMode,
      tier: subState.plan.tier,
      fileBuffer,
      mimeType: material.mime_type ?? undefined,
    });

    const aiMsgId = crypto.randomUUID();
    const aiMsgTime = new Date().toISOString();
    const initialTranslations: Partial<Record<StudyLanguage, string>> = { [language]: replyText };

    db.prepare(
      'INSERT INTO chat_messages (id, user_id, material_id, role, language, content, translations_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      aiMsgId,
      req.user!.id,
      material.id,
      'assistant',
      language,
      replyText,
      JSON.stringify(initialTranslations),
      aiMsgTime
    );

    res.json({
      userMessage: {
        id: userMsgId,
        materialId: material.id,
        role: 'user',
        language,
        content: question,
        translations: {},
        createdAt: userMsgTime,
      },
      assistantMessage: {
        id: aiMsgId,
        materialId: material.id,
        role: 'assistant',
        language,
        content: replyText,
        translations: initialTranslations,
        createdAt: aiMsgTime,
      },
    });
  } catch (error) {
    console.error('Study assistant error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to get an answer from StudyMate AI.',
    });
  }
});

app.post('/api/chat/:messageId/translate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const targetLanguage: StudyLanguage = isStudyLanguage(req.body?.targetLanguage)
      ? req.body.targetLanguage
      : req.user!.preferredLanguage;

    const row = db
      .prepare(
        `SELECT c.id, c.content, c.language, c.translations_json, m.subject
         FROM chat_messages c
         JOIN materials m ON m.id = c.material_id
         WHERE c.id = ? AND c.user_id = ?`
      )
      .get(req.params.messageId, req.user!.id) as
      | {
          id: string;
          content: string;
          language: StudyLanguage;
          translations_json?: string;
          subject: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Chat message not found.' });
      return;
    }

    let translations: Partial<Record<StudyLanguage, string>> = {};
    try {
      translations = JSON.parse(row.translations_json || '{}');
    } catch {
      translations = {};
    }
    translations[row.language] = row.content;

    if (translations[targetLanguage]) {
      res.json({
        messageId: row.id,
        targetLanguage,
        translatedText: translations[targetLanguage],
        translations,
      });
      return;
    }

    const translatedText = await translateTutorExplanation({
      text: row.content,
      targetLanguage,
      subject: row.subject,
    });

    translations[targetLanguage] = translatedText;

    db.prepare('UPDATE chat_messages SET translations_json = ? WHERE id = ? AND user_id = ?').run(
      JSON.stringify(translations),
      row.id,
      req.user!.id
    );

    res.json({
      messageId: row.id,
      targetLanguage,
      translatedText,
      translations,
    });
  } catch (error) {
    console.error('Translate explanation error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to translate explanation.',
    });
  }
});

app.delete('/api/materials/:id/chat', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM chat_messages WHERE material_id = ? AND user_id = ?').run(
    req.params.id,
    req.user!.id
  );
  res.json({ ok: true });
});

// ============================================================================
// 5. Practice & Progress Analytics + AI Recommendations Routes
// ============================================================================

const MATERIAL_REVIEW_INTERVALS = [1, 3, 7, 14, 30];

function normalizeStudyDate(input: unknown): string {
  const utcToday = new Date().toISOString().slice(0, 10);
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return utcToday;
  }
  const parsed = Date.parse(`${input}T00:00:00Z`);
  const utcMs = Date.parse(`${utcToday}T00:00:00Z`);
  if (Number.isNaN(parsed) || Math.abs(parsed - utcMs) > 2 * 24 * 60 * 60 * 1000) {
    return utcToday;
  }
  return input;
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const base = new Date(`${dateStr}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

function buildDailyStudyGoalStats(userId: string, todayStr: string) {
  const userRow = db
    .prepare('SELECT daily_study_goal_minutes FROM users WHERE id = ?')
    .get(userId) as { daily_study_goal_minutes: number | null } | undefined;

  const goalMinutes = Math.min(
    600,
    Math.max(5, Number(userRow?.daily_study_goal_minutes ?? 30) || 30)
  );

  const windowStart = shiftDateString(todayStr, -30);
  const logRows = db
    .prepare(
      `SELECT study_date, minutes_studied
       FROM daily_study_logs
       WHERE user_id = ? AND study_date >= ? AND study_date <= ?`
    )
    .all(userId, windowStart, todayStr) as Array<{
    study_date: string;
    minutes_studied: number;
  }>;

  const minutesByDate = new Map(logRows.map((r) => [r.study_date, Math.max(0, r.minutes_studied || 0)]));
  const todayMinutes = minutesByDate.get(todayStr) ?? 0;

  const history = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = shiftDateString(todayStr, offset);
    const mins = minutesByDate.get(d) ?? 0;
    history.push({
      date: d,
      minutesStudied: mins,
      goalMinutes,
      goalMet: mins >= goalMinutes,
    });
  }

  let streakDays = 0;
  let cursorOffset = todayMinutes >= goalMinutes ? 0 : -1;
  while (cursorOffset >= -30) {
    const d = shiftDateString(todayStr, cursorOffset);
    const mins = minutesByDate.get(d) ?? 0;
    if (mins >= goalMinutes) {
      streakDays += 1;
      cursorOffset -= 1;
    } else {
      break;
    }
  }

  const weeklyTotalMinutes = history.reduce((sum, item) => sum + item.minutesStudied, 0);
  const weeklyGoalMetDays = history.filter((item) => item.goalMet).length;

  return {
    goalMinutes,
    todayMinutes,
    todayDate: todayStr,
    completionPercent: Math.round((todayMinutes / goalMinutes) * 100),
    remainingMinutes: Math.max(0, goalMinutes - todayMinutes),
    streakDays,
    weeklyTotalMinutes,
    weeklyGoalMetDays,
    history,
  };
}

function getProgressData(userId: string, todayStr = new Date().toISOString().slice(0, 10)) {
  const normalizedToday = normalizeStudyDate(todayStr);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const tomorrowEnd = new Date(nowDate.getTime() + 36 * 60 * 60 * 1000).toISOString();

  const materialRows = db
    .prepare(
      `SELECT id, title, subject, primary_topic, topics_json, review_stage, last_reviewed_at, next_review_at, created_at
       FROM materials
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    subject: string;
    primary_topic: string;
    topics_json: string;
    review_stage: number;
    last_reviewed_at: string | null;
    next_review_at: string | null;
    created_at: string;
  }>;

  const summaryCount = (
    db.prepare('SELECT COUNT(*) as c FROM summaries WHERE user_id = ?').get(userId) as { c: number }
  ).c;

  const fcStats = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN times_reviewed > 0 THEN 1 ELSE 0 END) as studied,
         COALESCE(SUM(times_reviewed), 0) as total_reviews,
         SUM(CASE WHEN mastery_level >= 2 THEN 1 ELSE 0 END) as mastered,
         SUM(CASE WHEN mastery_level = 1 OR next_review_at IS NULL OR next_review_at <= ? THEN 1 ELSE 0 END) as due_count
       FROM flashcards
       WHERE user_id = ?`
    )
    .get(nowIso, userId) as {
    total: number;
    studied: number | null;
    total_reviews: number | null;
    mastered: number | null;
    due_count: number | null;
  };

  const fcByMaterialRows = db
    .prepare(
      `SELECT
         material_id,
         SUM(CASE WHEN mastery_level = 1 OR next_review_at IS NULL OR next_review_at <= ? THEN 1 ELSE 0 END) as due_count,
         SUM(CASE WHEN mastery_level = 1 THEN 1 ELSE 0 END) as need_practice_count
       FROM flashcards
       WHERE user_id = ? AND material_id IS NOT NULL
       GROUP BY material_id`
    )
    .all(nowIso, userId) as Array<{
    material_id: string;
    due_count: number | null;
    need_practice_count: number | null;
  }>;

  const fcByMaterialMap = new Map(
    fcByMaterialRows.map((r) => [
      r.material_id,
      {
        dueCount: r.due_count || 0,
        needPracticeCount: r.need_practice_count || 0,
      },
    ])
  );

  const completedQuizzes = db
    .prepare(
      'SELECT id, title, difficulty, language, questions_json, score_percent, completed_at FROM quizzes WHERE user_id = ? AND completed_at IS NOT NULL ORDER BY completed_at DESC'
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    difficulty: DifficultyLevel;
    language: StudyLanguage;
    questions_json: string;
    score_percent: number;
    completed_at: string;
  }>;

  const avgScore =
    completedQuizzes.length > 0
      ? Math.round(
          completedQuizzes.reduce((sum, q) => sum + (q.score_percent ?? 0), 0) /
            completedQuizzes.length
        )
      : 0;

  let quizQuestionsTotal = 0;
  for (const q of completedQuizzes) {
    try {
      const qs = JSON.parse(q.questions_json || '[]') as unknown[];
      quizQuestionsTotal += Array.isArray(qs) ? qs.length : 0;
    } catch {
      // ignore
    }
  }

  const topicRows = db
    .prepare(
      `SELECT tp.*, m.title as material_title, m.subject as material_subject
       FROM topic_progress tp
       LEFT JOIN materials m ON m.id = tp.material_id
       WHERE tp.user_id = ?
       ORDER BY (tp.correct_count * 1.0 / MAX(tp.attempts, 1)) ASC, tp.updated_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    material_id: string | null;
    material_title: string | null;
    material_subject: string | null;
    topic: string;
    attempts: number;
    correct_count: number;
    last_score: number;
    updated_at: string;
  }>;

  const topicProgress: TopicProgressItem[] = topicRows.map((row) => {
    const accuracy = row.attempts > 0 ? Math.round((row.correct_count / row.attempts) * 100) : 0;
    return {
      id: row.id,
      materialId: row.material_id,
      materialTitle: row.material_title ?? undefined,
      topic: row.topic,
      attempts: row.attempts,
      correctCount: row.correct_count,
      lastScore: row.last_score,
      accuracyPercent: accuracy,
      needsRevision: accuracy < 75,
      updatedAt: row.updated_at,
    };
  });

  const weakTopics = topicProgress.filter((t) => t.needsRevision);
  const topicAttemptsTotal = topicProgress.reduce((sum, t) => sum + t.attempts, 0);
  const questionsAnswered = Math.max(topicAttemptsTotal, quizQuestionsTotal);

  // Build Spaced Repetition Reminders for uploaded materials
  const spacedReminders: SpacedRepetitionReminder[] = materialRows
    .map((m) => {
      const stage = Math.max(0, m.review_stage || 0);
      const intervalDays =
        MATERIAL_REVIEW_INTERVALS[Math.min(stage, MATERIAL_REVIEW_INTERVALS.length - 1)];
      const nextReviewAt = m.next_review_at || m.created_at;
      const fcCounts = fcByMaterialMap.get(m.id) ?? { dueCount: 0, needPracticeCount: 0 };
      const isDueNow =
        nextReviewAt <= nowIso || fcCounts.dueCount > 0 || fcCounts.needPracticeCount > 0;

      return {
        materialId: m.id,
        title: m.title,
        subject: m.subject,
        primaryTopic: m.primary_topic || m.title,
        reviewStage: stage,
        intervalDays,
        dueCardsCount: fcCounts.dueCount,
        needPracticeCardsCount: fcCounts.needPracticeCount,
        nextReviewAt,
        lastReviewedAt: m.last_reviewed_at,
        isDueNow,
        urgency: isDueNow ? ('due_now' as const) : ('upcoming' as const),
      };
    })
    .sort((a, b) => {
      if (a.isDueNow !== b.isDueNow) return a.isDueNow ? -1 : 1;
      return a.nextReviewAt.localeCompare(b.nextReviewAt);
    });

  // Build Personalized Revision Schedule across Today, Tomorrow, and Upcoming intervals
  const revisionSchedule: RevisionScheduleItem[] = [];
  const tomorrowIso = new Date(nowDate.getTime() + 24 * 60 * 60 * 1000).toISOString();

  for (const wt of weakTopics.slice(0, 4)) {
    const mat = materialRows.find((m) => m.id === wt.materialId);
    revisionSchedule.push({
      id: `weak-${wt.id}`,
      dayBucket: 'today',
      scheduledDate: nowIso,
      title: wt.materialTitle || wt.topic,
      subject: mat?.subject || 'Focused Revision',
      topic: wt.topic,
      materialId: wt.materialId,
      actionType: 'quiz',
      reason: `Topic accuracy is ${wt.accuracyPercent}% — needs targeted exam practice.`,
      intervalLabel: 'Priority Revision',
      priority: wt.accuracyPercent < 55 ? 'high' : 'medium',
    });
  }

  for (const rem of spacedReminders) {
    const dayBucket: RevisionScheduleItem['dayBucket'] = rem.isDueNow
      ? 'today'
      : rem.nextReviewAt <= tomorrowEnd
        ? 'tomorrow'
        : 'upcoming';

    const intervalLabel =
      rem.reviewStage === 0
        ? 'Day 1 Recall'
        : `Day ${rem.intervalDays} Spaced Review`;

    const actionType: RevisionScheduleItem['actionType'] =
      rem.dueCardsCount > 0 ? 'flashcards' : 'summary';

    const reason =
      rem.needPracticeCardsCount > 0
        ? `${rem.needPracticeCardsCount} flashcards marked Need Practice + spaced review due.`
        : rem.dueCardsCount > 0
          ? `${rem.dueCardsCount} flashcards ready for active-recall repetition.`
          : `Scheduled ${intervalLabel.toLowerCase()} to strengthen long-term memory retention.`;

    revisionSchedule.push({
      id: `sr-${rem.materialId}`,
      dayBucket,
      scheduledDate: rem.isDueNow ? nowIso : rem.nextReviewAt || tomorrowIso,
      title: rem.title,
      subject: rem.subject,
      topic: rem.primaryTopic,
      materialId: rem.materialId,
      actionType,
      reason,
      intervalLabel,
      priority: rem.isDueNow
        ? rem.needPracticeCardsCount > 0
          ? 'high'
          : 'medium'
        : 'low',
    });
  }

  return {
    totalMaterials: materialRows.length,
    completedSummaries: summaryCount,
    totalFlashcards: fcStats.total || 0,
    studiedFlashcards: fcStats.studied || 0,
    flashcardReviews: fcStats.total_reviews || 0,
    masteredFlashcards: fcStats.mastered || 0,
    dueFlashcardsCount: fcStats.due_count || 0,
    questionsAnswered,
    quizzesCompleted: completedQuizzes.length,
    averageScorePercent: avgScore,
    topicProgress,
    weakTopics,
    spacedReminders,
    revisionSchedule,
    recentQuizzes: completedQuizzes.slice(0, 8).map((q) => ({
      id: q.id,
      title: q.title,
      difficulty: q.difficulty,
      language: q.language,
      scorePercent: Math.round(q.score_percent ?? 0),
      completedAt: q.completed_at,
    })),
    dailyStudyGoal: buildDailyStudyGoalStats(userId, normalizedToday),
  };
}

app.get('/api/progress', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const todayStr = normalizeStudyDate(req.query.today);
  const overview = getProgressData(req.user!.id, todayStr);
  res.json({ ...overview, recommendations: [] });
});

app.put('/api/progress/daily-goal', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawMinutes = Number(req.body?.goalMinutes);
  if (!Number.isFinite(rawMinutes)) {
    res.status(400).json({ error: 'Please provide a valid daily goal in minutes.' });
    return;
  }
  const goalMinutes = Math.round(rawMinutes);
  if (goalMinutes < 5 || goalMinutes > 600) {
    res.status(400).json({ error: 'Daily study goal must be between 5 and 600 minutes.' });
    return;
  }

  const todayStr = normalizeStudyDate(req.body?.today);
  db.prepare('UPDATE users SET daily_study_goal_minutes = ? WHERE id = ?').run(
    goalMinutes,
    req.user!.id
  );

  const overview = getProgressData(req.user!.id, todayStr);
  res.json({ ok: true, overview: { ...overview, recommendations: [] } });
});

app.post('/api/progress/daily-goal/log', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const mode = req.body?.mode === 'set' ? 'set' : 'add';
  const rawMinutes = Number(req.body?.minutes);
  if (!Number.isFinite(rawMinutes)) {
    res.status(400).json({ error: 'Please provide a valid number of study minutes.' });
    return;
  }
  const minutes = Math.round(rawMinutes);
  if (mode === 'add' && (minutes < 1 || minutes > 720)) {
    res.status(400).json({ error: 'Logged minutes must be between 1 and 720.' });
    return;
  }
  if (mode === 'set' && (minutes < 0 || minutes > 1440)) {
    res.status(400).json({ error: 'Daily study minutes must be between 0 and 1440.' });
    return;
  }

  const studyDate = normalizeStudyDate(req.body?.date);
  const nowIso = new Date().toISOString();

  if (mode === 'set') {
    db.prepare(
      `INSERT INTO daily_study_logs (id, user_id, study_date, minutes_studied, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, study_date) DO UPDATE SET
         minutes_studied = excluded.minutes_studied,
         updated_at = excluded.updated_at`
    ).run(crypto.randomUUID(), req.user!.id, studyDate, minutes, nowIso);
  } else {
    db.prepare(
      `INSERT INTO daily_study_logs (id, user_id, study_date, minutes_studied, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, study_date) DO UPDATE SET
         minutes_studied = MIN(1440, daily_study_logs.minutes_studied + excluded.minutes_studied),
         updated_at = excluded.updated_at`
    ).run(crypto.randomUUID(), req.user!.id, studyDate, minutes, nowIso);
  }

  const overview = getProgressData(req.user!.id, studyDate);
  res.json({ ok: true, overview: { ...overview, recommendations: [] } });
});

app.post('/api/progress/materials/:id/review', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const mat = db
    .prepare('SELECT id, review_stage FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as { id: string; review_stage: number } | undefined;

  if (!mat) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  const now = new Date();
  const currentStage = Math.max(0, mat.review_stage || 0);
  const intervalDays =
    MATERIAL_REVIEW_INTERVALS[Math.min(currentStage, MATERIAL_REVIEW_INTERVALS.length - 1)];
  const nextStage = Math.min(currentStage + 1, MATERIAL_REVIEW_INTERVALS.length);
  const nextReviewAt = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    'UPDATE materials SET review_stage = ?, last_reviewed_at = ?, next_review_at = ? WHERE id = ? AND user_id = ?'
  ).run(nextStage, now.toISOString(), nextReviewAt, mat.id, req.user!.id);

  const todayStr = normalizeStudyDate(req.body?.today);
  const overview = getProgressData(req.user!.id, todayStr);
  res.json({ ok: true, overview: { ...overview, recommendations: [] } });
});

app.post('/api/progress/recommendations', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const language: StudyLanguage = isStudyLanguage(req.body?.language)
      ? req.body.language
      : req.user!.preferredLanguage;

    const overview = getProgressData(req.user!.id);
    const matRows = db
      .prepare('SELECT topics_json FROM materials WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(req.user!.id) as Array<{ topics_json: string }>;

    const recentTopics: string[] = [];
    for (const row of matRows) {
      try {
        const arr = JSON.parse(row.topics_json || '[]') as string[];
        for (const t of arr) {
          if (!recentTopics.includes(t)) recentTopics.push(t);
        }
      } catch {
        // ignore
      }
    }

    const recommendations = await generateStudyRecommendations({
      weakTopics: overview.weakTopics,
      recentTopics,
      dueMaterials: overview.spacedReminders.map((r) => ({
        title: r.title,
        subject: r.subject,
        primaryTopic: r.primaryTopic,
        dueCardsCount: r.dueCardsCount,
        needPracticeCardsCount: r.needPracticeCardsCount,
        intervalDays: r.intervalDays,
        isDueNow: r.isDueNow,
      })),
      studyStats: {
        totalMaterials: overview.totalMaterials,
        completedSummaries: overview.completedSummaries,
        studiedFlashcards: overview.studiedFlashcards,
        totalFlashcards: overview.totalFlashcards,
        questionsAnswered: overview.questionsAnswered,
        averageScorePercent: overview.averageScorePercent,
      },
      language,
    });

    res.json({ recommendations });
  } catch (error) {
    console.error('Recommendations error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate study recommendations.',
    });
  }
});

// ============================================================================
// 6. Subscription Plans, Manual Payment Submission, Notifications & Receipts
// ============================================================================

app.get('/api/plans', (_req: Request, res: Response) => {
  res.json({ plans: getAllPlans() });
});

function buildStudentBillingPayload(userId: string) {
  const state = syncAndGetSubscriptionState(userId);
  const paymentRequestRows = db
    .prepare(
      `SELECT pr.*, sp.name as plan_name
       FROM payment_requests pr
       LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
       WHERE pr.user_id = ?
       ORDER BY pr.submitted_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    user_id: string;
    full_name: string;
    email: string;
    plan_id: string;
    plan_name: string | null;
    amount_lkr: number;
    payment_reference: string;
    transaction_note: string;
    receipt_filename: string | null;
    receipt_mime_type: string | null;
    receipt_path: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    rejection_reason: string | null;
    reviewed_by_admin_email: string | null;
    reviewed_at: string | null;
    submitted_at: string;
  }>;

  const historyRows = db
    .prepare(
      'SELECT * FROM payment_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 40'
    )
    .all(userId) as Array<{
    id: string;
    user_id: string;
    payment_request_id: string | null;
    plan_id: string;
    amount_lkr: number;
    payment_reference: string | null;
    event_type: string;
    status: string;
    notes: string;
    created_at: string;
  }>;

  const notificationRows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(userId) as Array<{
    id: string;
    user_id: string;
    type: string;
    title: string;
    message: string;
    is_read: number;
    created_at: string;
  }>;

  const notifications = notificationRows.map((n) => ({
    id: n.id,
    userId: n.user_id,
    type: n.type,
    title: n.title,
    message: n.message,
    isRead: Boolean(n.is_read),
    createdAt: n.created_at,
  }));

  return {
    ...state,
    plans: getAllPlans(),
    paymentRequests: paymentRequestRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      fullName: r.full_name,
      email: r.email,
      planId: r.plan_id,
      planName: r.plan_name ?? r.plan_id,
      amountLkr: r.amount_lkr,
      paymentReference: r.payment_reference,
      transactionNote: r.transaction_note,
      receiptFilename: r.receipt_filename,
      receiptMimeType: r.receipt_mime_type,
      hasReceipt: Boolean(r.receipt_path),
      status: r.status,
      rejectionReason: r.rejection_reason,
      reviewedByAdminEmail: r.reviewed_by_admin_email,
      reviewedAt: r.reviewed_at,
      submittedAt: r.submitted_at,
    })),
    paymentHistory: historyRows.map((h) => ({
      id: h.id,
      userId: h.user_id,
      paymentRequestId: h.payment_request_id,
      planId: h.plan_id,
      amountLkr: h.amount_lkr,
      paymentReference: h.payment_reference,
      eventType: h.event_type,
      status: h.status,
      notes: h.notes,
      createdAt: h.created_at,
    })),
    notifications,
    unreadCount: notifications.filter((n) => !n.isRead).length,
  };
}

app.get('/api/subscription', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(buildStudentBillingPayload(req.user!.id));
});

app.get('/api/subscription/reference', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  let ref = generatePaymentReference();
  for (let i = 0; i < 5; i++) {
    const clash = db
      .prepare('SELECT id FROM payment_requests WHERE payment_reference = ?')
      .get(ref);
    if (!clash) break;
    ref = generatePaymentReference();
  }
  res.json({ paymentReference: ref });
});

app.post(
  '/api/subscription/payments',
  requireAuth,
  upload.single('receipt'),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const planId = sanitizeString(req.body?.planId, 40);
      const fullName = sanitizeString(req.body?.fullName, 100) || req.user!.name;
      const email = sanitizeString(req.body?.email, 160).toLowerCase() || req.user!.email;
      const paymentReference = sanitizeString(req.body?.paymentReference, 60).toUpperCase();
      const transactionNote = sanitizeString(req.body?.transactionNote, 400);
      const amountPaid = Number(req.body?.amountLkr);

      if (planId !== 'premium_monthly' && planId !== 'premium_yearly') {
        res.status(400).json({ error: 'Please select Premium Monthly or Premium Yearly.' });
        return;
      }

      const plan = getPlanById(planId);
      if (!plan) {
        res.status(404).json({ error: 'Selected subscription plan not found.' });
        return;
      }

      if (!fullName || fullName.length < 2) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
        res.status(400).json({ error: 'Please enter the amount paid in Sri Lankan Rupees (LKR).' });
        return;
      }
      if (amountPaid !== plan.price_lkr) {
        res.status(400).json({
          error: `Amount paid must match the ${plan.name} price of Rs. ${plan.price_lkr.toLocaleString()}.`,
        });
        return;
      }
      if (!paymentReference || paymentReference.length < 4) {
        res.status(400).json({ error: 'A valid payment reference number is required.' });
        return;
      }

      const existingPending = db
        .prepare("SELECT id FROM payment_requests WHERE user_id = ? AND status = 'PENDING'")
        .get(userId);
      if (existingPending) {
        res.status(409).json({
          error:
            'You already have a pending payment awaiting administrator verification. Please wait for review before submitting another.',
        });
        return;
      }

      const refClash = db
        .prepare('SELECT id FROM payment_requests WHERE payment_reference = ?')
        .get(paymentReference);
      if (refClash) {
        res.status(409).json({
          error: 'This payment reference has already been submitted. Generate a fresh reference if needed.',
        });
        return;
      }

      if (!req.file && !transactionNote) {
        res.status(400).json({
          error: 'Please upload your payment receipt/slip or provide transaction proof details.',
        });
        return;
      }

      const allowedReceiptMimes = new Set([
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/webp',
        'application/pdf',
      ]);

      const paymentId = crypto.randomUUID();
      let receiptFilename: string | null = null;
      let receiptMimeType: string | null = null;
      let receiptPath: string | null = null;

      if (req.file) {
        if (!allowedReceiptMimes.has(req.file.mimetype)) {
          res.status(400).json({
            error: 'Payment receipt must be a PNG, JPG, WEBP image, or PDF document.',
          });
          return;
        }
        receiptFilename = path.basename(req.file.originalname).slice(0, 180);
        receiptMimeType = req.file.mimetype;
        const userReceiptDir = path.resolve(
          RECEIPTS_ROOT,
          userId.replace(/[^a-zA-Z0-9_-]/g, '')
        );
        if (!fs.existsSync(userReceiptDir)) {
          fs.mkdirSync(userReceiptDir, { recursive: true });
        }
        const ext = path.extname(receiptFilename).toLowerCase().replace(/[^a-z0-9.]/g, '');
        const destPath = resolveSafeReceiptPath(userId, `${paymentId}${ext || '.bin'}`);
        fs.writeFileSync(destPath, req.file.buffer);
        receiptPath = destPath;
      }

      const now = new Date().toISOString();

      // IMPORTANT: Save as PENDING only; NEVER activate Premium before admin verification
      const submitTxn = db.transaction(() => {
        ensureUserSubscription(userId);
        db.prepare(
          `INSERT INTO payment_requests (
            id, user_id, full_name, email, plan_id, amount_lkr, payment_reference,
            transaction_note, receipt_filename, receipt_mime_type, receipt_path, status, submitted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
        ).run(
          paymentId,
          userId,
          fullName,
          email,
          planId,
          plan.price_lkr,
          paymentReference,
          transactionNote,
          receiptFilename,
          receiptMimeType,
          receiptPath,
          now
        );

        db.prepare(
          "UPDATE subscriptions SET payment_status = 'pending', updated_at = ? WHERE user_id = ?"
        ).run(now, userId);

        recordPaymentHistory({
          userId,
          paymentRequestId: paymentId,
          planId,
          amountLkr: plan.price_lkr,
          paymentReference,
          eventType: 'SUBMITTED',
          status: 'PENDING',
          notes: `Manual payment proof submitted for ${plan.name} (Rs. ${plan.price_lkr.toLocaleString()}).`,
        });

        createUserNotification(
          userId,
          'payment_submitted',
          'Payment Submitted for Verification',
          `Your payment (${paymentReference}) of Rs. ${plan.price_lkr.toLocaleString()} for ${plan.name} has been received. Your payment is awaiting administrator verification.`
        );

        createAdminNotification({
          type: 'paid_plan_purchase',
          title: `New Paid Plan Purchase: ${plan.name}`,
          message: `${fullName} (${email}) submitted payment for ${plan.name} (Rs. ${plan.price_lkr.toLocaleString()}) — Reference: ${paymentReference}.`,
          userId,
          paymentRequestId: paymentId,
          planId,
          amountLkr: plan.price_lkr,
        });
      });

      submitTxn();

      res.status(201).json({
        message: 'Your payment is awaiting administrator verification.',
        billing: buildStudentBillingPayload(userId),
      });
    } catch (error) {
      console.error('Submit payment error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to submit payment request.',
      });
    }
  }
);

app.post('/api/subscription/cancel-renewal', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const sub = syncAndGetSubscriptionState(userId);
  const now = new Date().toISOString();

  if (sub.subscription.tier === 'PREMIUM' && !sub.subscription.cancelAtPeriodEnd) {
    db.prepare(
      'UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE user_id = ?'
    ).run(now, userId);

    recordPaymentHistory({
      userId,
      planId: sub.subscription.planId,
      amountLkr: 0,
      eventType: 'CANCELLED_RENEWAL',
      status: 'CANCELLED_RENEWAL',
      notes: 'Student cancelled future renewal requests. Access continues until current expiry date.',
    });

    createUserNotification(
      userId,
      'renewal_cancelled',
      'Future Renewal Cancelled',
      'Future renewal requests have been cancelled. Your current Premium benefits will remain active until your expiry date, then return automatically to Free.'
    );
  }

  res.json({ ok: true, billing: buildStudentBillingPayload(userId) });
});

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const billing = buildStudentBillingPayload(req.user!.id);
  res.json({
    notifications: billing.notifications,
    unreadCount: billing.unreadCount,
  });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.user!.id
  );
  res.json({ ok: true });
});

// Secure payment receipt viewer: ONLY the owning student OR a verified admin can fetch a receipt
app.get('/api/receipts/:paymentRequestId', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required to view receipt.' });
    return;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  const tokenHash = hashToken(rawToken);
  const nowMs = Date.now();

  const studentSess = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE id = ?')
    .get(tokenHash) as { user_id: string; expires_at: string } | undefined;
  const adminSess = db
    .prepare(
      `SELECT s.admin_id, s.expires_at, a.is_active, a.email
       FROM admin_sessions s
       JOIN admin_users a ON a.id = s.admin_id
       WHERE s.id = ?`
    )
    .get(tokenHash) as { admin_id: string; expires_at: string; is_active: number; email: string } | undefined;

  const isValidAdmin = Boolean(
    adminSess &&
      adminSess.is_active &&
      isAuthorizedAdminEmail(adminSess.email) &&
      new Date(adminSess.expires_at).getTime() > nowMs
  );
  const studentUserId =
    studentSess && new Date(studentSess.expires_at).getTime() > nowMs ? studentSess.user_id : null;

  if (!isValidAdmin && !studentUserId) {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }

  const pr = db
    .prepare('SELECT user_id, receipt_path, receipt_mime_type, receipt_filename FROM payment_requests WHERE id = ?')
    .get(req.params.paymentRequestId) as
    | {
        user_id: string;
        receipt_path: string | null;
        receipt_mime_type: string | null;
        receipt_filename: string | null;
      }
    | undefined;

  if (!pr || !pr.receipt_path) {
    res.status(404).json({ error: 'Payment receipt file not found.' });
    return;
  }

  if (!isValidAdmin && pr.user_id !== studentUserId) {
    res.status(403).json({ error: 'You are not authorized to access this payment receipt.' });
    return;
  }

  try {
    const safePath = verifyStoredReceiptPath(pr.user_id, pr.receipt_path);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Receipt file is missing from storage.' });
      return;
    }
    res.setHeader('Content-Type', pr.receipt_mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${(pr.receipt_filename || 'receipt').replace(/"/g, '')}"`
    );
    fs.createReadStream(safePath).pipe(res);
  } catch {
    res.status(403).json({ error: 'Invalid receipt path.' });
  }
});

// ============================================================================
// 7. Administrator Authentication, Payment Approval & Subscription Management
// ============================================================================

app.get('/api/admin/status', (_req: Request, res: Response) => {
  res.json({
    needsBootstrap: isAdminBootstrapRequired(),
    envAdminConfigured: Boolean(getEnvAdminConfig()),
  });
});

app.post('/api/admin/bootstrap', (req: Request, res: Response) => {
  try {
    if (!isAdminBootstrapRequired()) {
      res.status(403).json({
        error: 'Administrator setup is already active. Please sign in with your administrator email and password.',
      });
      return;
    }

    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = sanitizeString(req.body?.name, 80) || 'Nithuni Wickramasinghe';

    if (!email || !isAuthorizedAdminEmail(email)) {
      res.status(403).json({
        error: 'Admin access is restricted to the authorized administrator account.',
      });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Administrator password must be 8 to 128 characters.' });
      return;
    }

    const adminId = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    // Atomic bootstrap transaction ensuring only the authorized admin email can be claimed
    const created = db.transaction(() => {
      pruneUnauthorizedAdmins();
      const countRow = db
        .prepare('SELECT COUNT(*) as c FROM admin_users WHERE LOWER(email) = ?')
        .get(AUTHORIZED_ADMIN_EMAIL) as { c: number };
      if ((countRow?.c || 0) > 0) {
        return false;
      }
      db.prepare(
        `INSERT INTO admin_users (id, name, email, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, 'super_admin', 1, ?)`
      ).run(adminId, name, AUTHORIZED_ADMIN_EMAIL, passwordHash, now);
      return true;
    })();

    if (!created) {
      res.status(409).json({ error: 'Administrator account already exists. Please sign in.' });
      return;
    }

    recordAdminAuditLog({
      adminId,
      adminEmail: AUTHORIZED_ADMIN_EMAIL,
      actionType: 'ADMIN_CREATED',
      details: { role: 'super_admin', method: 'email_password_confirm' },
    });

    const token = createAdminSession(adminId);
    res.status(201).json({
      token,
      admin: {
        id: adminId,
        name,
        email: AUTHORIZED_ADMIN_EMAIL,
        role: 'super_admin',
        createdAt: now,
      },
    });
  } catch (error) {
    console.error('Admin bootstrap error:', error);
    res.status(500).json({ error: 'Failed to confirm administrator account.' });
  }
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  try {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password || password.length > 128) {
      res.status(400).json({ error: 'Administrator email and password are required.' });
      return;
    }

    if (!isAuthorizedAdminEmail(email)) {
      res.status(403).json({
        error: 'Admin access is restricted to the authorized administrator account.',
      });
      return;
    }

    pruneUnauthorizedAdmins();

    // 1. Check optional process.env ADMIN_PASSCODE override first
    const envCfg = getEnvAdminConfig();
    if (envCfg && isAuthorizedAdminEmail(email)) {
      const expectedBuf = Buffer.from(envCfg.passcode, 'utf8');
      const givenBuf = Buffer.from(password, 'utf8');
      if (
        expectedBuf.length === givenBuf.length &&
        crypto.timingSafeEqual(expectedBuf, givenBuf)
      ) {
        let adminRow = db
          .prepare('SELECT * FROM admin_users WHERE LOWER(email) = ?')
          .get(AUTHORIZED_ADMIN_EMAIL) as
          | {
              id: string;
              name: string;
              email: string;
              role: string;
              is_active: number;
              created_at: string;
            }
          | undefined;

        if (!adminRow) {
          const newId = crypto.randomUUID();
          const now = new Date().toISOString();
          db.prepare(
            `INSERT INTO admin_users (id, name, email, password_hash, role, is_active, created_at)
             VALUES (?, 'Nithuni Wickramasinghe', ?, ?, 'super_admin', 1, ?)`
          ).run(newId, AUTHORIZED_ADMIN_EMAIL, hashPassword(password), now);
          adminRow = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(newId) as typeof adminRow;
        }

        if (adminRow && adminRow.is_active) {
          const token = createAdminSession(adminRow.id);
          recordAdminAuditLog({
            adminId: adminRow.id,
            adminEmail: adminRow.email,
            actionType: 'ADMIN_LOGIN',
            details: { source: 'env_override' },
          });
          res.json({
            token,
            admin: {
              id: adminRow.id,
              name: adminRow.name,
              email: adminRow.email,
              role: adminRow.role,
              createdAt: adminRow.created_at,
            },
          });
          return;
        }
      }
    }

    // 2. Verify against admin_users table
    let adminRow = db
      .prepare('SELECT * FROM admin_users WHERE LOWER(email) = ? AND is_active = 1')
      .get(AUTHORIZED_ADMIN_EMAIL) as
      | {
          id: string;
          name: string;
          email: string;
          password_hash: string;
          role: string;
          is_active: number;
          created_at: string;
        }
      | undefined;

    if (adminRow) {
      if (!verifyPassword(password, adminRow.password_hash)) {
        res.status(401).json({ error: 'Invalid administrator email or password.' });
        return;
      }
    } else {
      // 3. If nithuniwickramasinghe@gmail.com registered a student account first, verify her account password
      const userRow = db
        .prepare('SELECT id, name, email, password_hash FROM users WHERE LOWER(email) = ?')
        .get(AUTHORIZED_ADMIN_EMAIL) as
        | { id: string; name: string; email: string; password_hash: string }
        | undefined;

      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        res.status(401).json({ error: 'Invalid administrator email or password.' });
        return;
      }

      const newAdminId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO admin_users (id, name, email, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, 'super_admin', 1, ?)`
      ).run(newAdminId, userRow.name || 'Nithuni Wickramasinghe', AUTHORIZED_ADMIN_EMAIL, userRow.password_hash, now);

      adminRow = db
        .prepare('SELECT * FROM admin_users WHERE id = ?')
        .get(newAdminId) as typeof adminRow;

      recordAdminAuditLog({
        adminId: newAdminId,
        adminEmail: AUTHORIZED_ADMIN_EMAIL,
        actionType: 'ADMIN_CREATED',
        details: { role: 'super_admin', method: 'verified_account_password' },
      });
    }

    if (!adminRow) {
      res.status(401).json({ error: 'Invalid administrator email or password.' });
      return;
    }

    const token = createAdminSession(adminRow.id);
    recordAdminAuditLog({
      adminId: adminRow.id,
      adminEmail: adminRow.email,
      actionType: 'ADMIN_LOGIN',
      details: { source: 'admin_users' },
    });

    res.json({
      token,
      admin: {
        id: adminRow.id,
        name: adminRow.name,
        email: adminRow.email,
        role: adminRow.role,
        createdAt: adminRow.created_at,
      },
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'Failed to sign in to administrator portal.' });
  }
});

app.post('/api/admin/logout', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    revokeAdminSession(authHeader.slice('Bearer '.length).trim());
  }
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  res.json({ admin: req.admin });
});

app.get('/api/admin/overview', requireAdmin, (_req: AdminAuthenticatedRequest, res: Response) => {
  runSubscriptionExpirySweep();
  const nowIso = new Date().toISOString();
  const currentYm = getCurrentPeriodYm();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);

  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c || 0;
  const newRegistrationsThisMonth =
    (
      db
        .prepare('SELECT COUNT(*) as c FROM users WHERE substr(created_at, 1, 7) = ?')
        .get(currentYm) as { c: number }
    ).c || 0;
  const activeAccounts =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE COALESCE(account_status, 'active') = 'active'")
        .get() as { c: number }
    ).c || 0;
  const suspendedAccounts =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE account_status = 'suspended'")
        .get() as { c: number }
    ).c || 0;
  const pendingAccounts =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE account_status = 'pending'")
        .get() as { c: number }
    ).c || 0;

  const signedInUsers =
    (
      db
        .prepare('SELECT COUNT(DISTINCT user_id) as c FROM sessions WHERE expires_at > ?')
        .get(nowIso) as { c: number }
    ).c || 0;
  const everSignedInUsers =
    (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM users WHERE last_sign_in_at IS NOT NULL OR COALESCE(sign_in_count, 0) > 0'
        )
        .get() as { c: number }
    ).c || 0;

  // Ensure every registered user has a subscription record for accurate metrics
  const missingSubUsers = db
    .prepare('SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM subscriptions)')
    .all() as Array<{ id: string }>;
  for (const u of missingSubUsers) {
    ensureUserSubscription(u.id);
  }

  const totalFreeUsers =
    (db.prepare("SELECT COUNT(*) as c FROM subscriptions WHERE tier = 'FREE'").get() as { c: number })
      .c || 0;
  const totalPremiumUsers =
    (db.prepare("SELECT COUNT(*) as c FROM subscriptions WHERE tier = 'PREMIUM' AND status = 'active'").get() as {
      c: number;
    }).c || 0;

  const pendingPayments =
    (db.prepare("SELECT COUNT(*) as c FROM payment_requests WHERE status = 'PENDING'").get() as {
      c: number;
    }).c || 0;
  const approvedPayments =
    (db.prepare("SELECT COUNT(*) as c FROM payment_requests WHERE status = 'APPROVED'").get() as {
      c: number;
    }).c || 0;
  const rejectedPayments =
    (db.prepare("SELECT COUNT(*) as c FROM payment_requests WHERE status = 'REJECTED'").get() as {
      c: number;
    }).c || 0;

  const activeSubscriptions =
    (db.prepare("SELECT COUNT(*) as c FROM subscriptions WHERE status = 'active'").get() as {
      c: number;
    }).c || 0;
  const expiredSubscriptions =
    (db.prepare("SELECT COUNT(*) as c FROM subscriptions WHERE status = 'expired'").get() as {
      c: number;
    }).c || 0;

  const monthlyRevenueLkr =
    (
      db
        .prepare(
          "SELECT COALESCE(SUM(amount_lkr), 0) as total FROM payment_requests WHERE status = 'APPROVED' AND substr(COALESCE(reviewed_at, submitted_at), 1, 7) = ?"
        )
        .get(currentYm) as { total: number }
    ).total || 0;

  const totalRevenueLkr =
    (
      db
        .prepare("SELECT COALESCE(SUM(amount_lkr), 0) as total FROM payment_requests WHERE status = 'APPROVED'")
        .get() as { total: number }
    ).total || 0;

  const signedInPlanRows = db
    .prepare(
      `SELECT COALESCE(s.plan_id, 'free') as plan_id, COUNT(DISTINCT u.id) as c
       FROM users u
       JOIN sessions sess ON sess.user_id = u.id AND sess.expires_at > ?
       LEFT JOIN subscriptions s ON s.user_id = u.id
       GROUP BY COALESCE(s.plan_id, 'free')`
    )
    .all(nowIso) as Array<{ plan_id: string; c: number }>;

  const signedInPlanBreakdown = {
    free: 0,
    premiumMonthly: 0,
    premiumYearly: 0,
  };
  for (const row of signedInPlanRows) {
    if (row.plan_id === 'premium_monthly') signedInPlanBreakdown.premiumMonthly += row.c;
    else if (row.plan_id === 'premium_yearly') signedInPlanBreakdown.premiumYearly += row.c;
    else signedInPlanBreakdown.free += row.c;
  }

  const recentStudentsRows = db
    .prepare(
      `SELECT u.id, u.name, u.email, COALESCE(u.phone, '') as phone,
              COALESCE(u.account_status, 'active') as account_status,
              u.created_at, u.last_sign_in_at,
              COALESCE(s.tier, 'FREE') as tier,
              COALESCE(sp.name, 'Free Plan') as plan_name
       FROM users u
       LEFT JOIN subscriptions s ON s.user_id = u.id
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       ORDER BY u.created_at DESC
       LIMIT 6`
    )
    .all() as Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    account_status: string;
    created_at: string;
    last_sign_in_at: string | null;
    tier: 'FREE' | 'PREMIUM';
    plan_name: string;
  }>;

  const unreadAdminNotifications =
    (
      db
        .prepare('SELECT COUNT(*) as c FROM admin_notifications WHERE is_read = 0')
        .get() as { c: number }
    ).c || 0;

  res.json({
    overview: {
      totalUsers,
      newRegistrationsThisMonth,
      signedInUsers,
      everSignedInUsers,
      totalFreeUsers,
      totalPremiumUsers,
      activeAccounts,
      suspendedAccounts,
      pendingAccounts,
      pendingPayments,
      approvedPayments,
      rejectedPayments,
      activeSubscriptions,
      expiredSubscriptions,
      monthlyRevenueLkr,
      totalRevenueLkr,
      signedInPlanBreakdown,
      recentStudents: recentStudentsRows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        phone: r.phone || '',
        accountStatus: normalizeAccountStatus(r.account_status),
        tier: r.tier,
        planName: r.plan_name,
        createdAt: r.created_at,
        lastSignInAt: r.last_sign_in_at,
      })),
      unreadAdminNotifications,
    },
  });
});

app.get('/api/admin/notifications', requireAdmin, (_req: AdminAuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT 50')
    .all() as Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    user_id: string | null;
    payment_request_id: string | null;
    plan_id: string | null;
    amount_lkr: number;
    is_read: number;
    created_at: string;
  }>;

  res.json({
    notifications: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      message: r.message,
      userId: r.user_id,
      paymentRequestId: r.payment_request_id,
      planId: r.plan_id,
      amountLkr: r.amount_lkr,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
    })),
    unreadCount: rows.filter((r) => !r.is_read).length,
  });
});

app.post('/api/admin/notifications/read-all', requireAdmin, (_req: AdminAuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});

app.post('/api/admin/notifications/:id/read', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/payments', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  const statusFilter = sanitizeString(req.query.status, 20).toUpperCase();
  const validStatuses = new Set(['PENDING', 'APPROVED', 'REJECTED']);

  const sql = validStatuses.has(statusFilter)
    ? `SELECT pr.*, sp.name as plan_name
       FROM payment_requests pr
       LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
       WHERE pr.status = ?
       ORDER BY pr.submitted_at DESC`
    : `SELECT pr.*, sp.name as plan_name
       FROM payment_requests pr
       LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
       ORDER BY CASE WHEN pr.status = 'PENDING' THEN 0 ELSE 1 END, pr.submitted_at DESC`;

  const rows = (
    validStatuses.has(statusFilter)
      ? db.prepare(sql).all(statusFilter)
      : db.prepare(sql).all()
  ) as Array<{
    id: string;
    user_id: string;
    full_name: string;
    email: string;
    plan_id: string;
    plan_name: string | null;
    amount_lkr: number;
    payment_reference: string;
    transaction_note: string;
    receipt_filename: string | null;
    receipt_mime_type: string | null;
    receipt_path: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    rejection_reason: string | null;
    reviewed_by_admin_email: string | null;
    reviewed_at: string | null;
    submitted_at: string;
  }>;

  res.json({
    payments: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      fullName: r.full_name,
      email: r.email,
      planId: r.plan_id,
      planName: r.plan_name ?? r.plan_id,
      amountLkr: r.amount_lkr,
      paymentReference: r.payment_reference,
      transactionNote: r.transaction_note,
      receiptFilename: r.receipt_filename,
      receiptMimeType: r.receipt_mime_type,
      hasReceipt: Boolean(r.receipt_path),
      status: r.status,
      rejectionReason: r.rejection_reason,
      reviewedByAdminEmail: r.reviewed_by_admin_email,
      reviewedAt: r.reviewed_at,
      submittedAt: r.submitted_at,
    })),
  });
});

app.post(
  '/api/admin/payments/:id/approve',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const paymentId = req.params.id;
    const admin = req.admin!;
    const now = new Date();
    const nowIso = now.toISOString();

    const result = db.transaction(() => {
      const pr = db
        .prepare('SELECT * FROM payment_requests WHERE id = ?')
        .get(paymentId) as
        | {
            id: string;
            user_id: string;
            plan_id: string;
            amount_lkr: number;
            payment_reference: string;
            status: string;
          }
        | undefined;

      if (!pr) {
        return { code: 404, error: 'Payment request not found.' };
      }
      if (pr.status !== 'PENDING') {
        return {
          code: 409,
          error: `This payment request has already been ${pr.status.toLowerCase()} and cannot be approved again.`,
        };
      }

      const plan = getPlanById(pr.plan_id);
      if (!plan) {
        return { code: 400, error: 'Plan configuration not found.' };
      }

      const updateRes = db
        .prepare(
          `UPDATE payment_requests
           SET status = 'APPROVED',
               rejection_reason = NULL,
               reviewed_by_admin_id = ?,
               reviewed_by_admin_email = ?,
               reviewed_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
        .run(admin.id, admin.email, nowIso, paymentId);

      if (updateRes.changes === 0) {
        return { code: 409, error: 'Payment request was already processed.' };
      }

      ensureUserSubscription(pr.user_id);
      const currentSub = db
        .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
        .get(pr.user_id) as {
        tier: string;
        expiry_date: string | null;
      };

      // If student is already active Premium with future expiry, extend from existing expiry; otherwise start now
      const baseDate =
        currentSub.tier === 'PREMIUM' &&
        currentSub.expiry_date &&
        new Date(currentSub.expiry_date).getTime() > now.getTime()
          ? new Date(currentSub.expiry_date)
          : now;
      const expiryDate = new Date(
        baseDate.getTime() + plan.duration_days * 24 * 60 * 60 * 1000
      ).toISOString();

      db.prepare(
        `UPDATE subscriptions
         SET plan_id = ?,
             tier = 'PREMIUM',
             status = 'active',
             payment_status = 'approved',
             start_date = ?,
             expiry_date = ?,
             cancel_at_period_end = 0,
             expiry_warning_notified_at = NULL,
             expired_notified_at = NULL,
             updated_at = ?
         WHERE user_id = ?`
      ).run(plan.id, nowIso, expiryDate, nowIso, pr.user_id);

      recordPaymentHistory({
        userId: pr.user_id,
        paymentRequestId: pr.id,
        planId: plan.id,
        amountLkr: pr.amount_lkr,
        paymentReference: pr.payment_reference,
        eventType: 'APPROVED',
        status: 'APPROVED',
        notes: `Verified and approved by ${admin.email}. Premium active until ${expiryDate.slice(0, 10)}.`,
        actorAdminId: admin.id,
      });

      recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        actionType: 'APPROVE_PAYMENT',
        targetUserId: pr.user_id,
        targetPaymentRequestId: pr.id,
        details: {
          planId: plan.id,
          amountLkr: pr.amount_lkr,
          paymentReference: pr.payment_reference,
          startDate: nowIso,
          expiryDate,
        },
      });

      createUserNotification(
        pr.user_id,
        'payment_approved',
        'Payment Confirmed. Thanks for trusting us',
        `Payment Confirmed. Thanks for trusting us. Your payment (${pr.payment_reference}) of Rs. ${pr.amount_lkr.toLocaleString()} was verified by an administrator. ${plan.name} is now active until ${new Date(expiryDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}.`
      );

      db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE payment_request_id = ?').run(pr.id);

      return {
        code: 200 as const,
        expiryDate,
        userId: pr.user_id,
        planId: plan.id,
        planName: plan.name,
        amountLkr: pr.amount_lkr,
        paymentReference: pr.payment_reference,
      };
    })();

    if (result.code !== 200) {
      res.status(result.code).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      expiryDate: result.expiryDate,
      startDate: nowIso,
      payment: {
        id: paymentId,
        userId: result.userId,
        planId: result.planId,
        planName: result.planName,
        amountLkr: result.amountLkr,
        status: 'APPROVED',
        reviewedByAdminEmail: admin.email,
        reviewedAt: nowIso,
      },
      subscription: {
        userId: result.userId,
        planId: result.planId,
        planName: result.planName,
        tier: 'PREMIUM',
        status: 'active',
        paymentStatus: 'approved',
        startDate: nowIso,
        expiryDate: result.expiryDate,
        cancelAtPeriodEnd: false,
      },
    });
  }
);

app.post(
  '/api/admin/payments/:id/reject',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const paymentId = req.params.id;
    const reason = sanitizeString(req.body?.reason, 400);
    const admin = req.admin!;
    const nowIso = new Date().toISOString();

    if (!reason || reason.length < 3) {
      res.status(400).json({ error: 'A clear rejection reason is required.' });
      return;
    }

    const result = db.transaction(() => {
      const pr = db
        .prepare('SELECT * FROM payment_requests WHERE id = ?')
        .get(paymentId) as
        | {
            id: string;
            user_id: string;
            plan_id: string;
            amount_lkr: number;
            payment_reference: string;
            status: string;
          }
        | undefined;

      if (!pr) {
        return { code: 404, error: 'Payment request not found.' };
      }
      if (pr.status !== 'PENDING') {
        return {
          code: 409,
          error: `This payment request has already been ${pr.status.toLowerCase()}.`,
        };
      }

      const updateRes = db
        .prepare(
          `UPDATE payment_requests
           SET status = 'REJECTED',
               rejection_reason = ?,
               reviewed_by_admin_id = ?,
               reviewed_by_admin_email = ?,
               reviewed_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
        .run(reason, admin.id, admin.email, nowIso, paymentId);

      if (updateRes.changes === 0) {
        return { code: 409, error: 'Payment request was already processed.' };
      }

      ensureUserSubscription(pr.user_id);
      db.prepare(
        "UPDATE subscriptions SET payment_status = 'rejected', updated_at = ? WHERE user_id = ?"
      ).run(nowIso, pr.user_id);

      recordPaymentHistory({
        userId: pr.user_id,
        paymentRequestId: pr.id,
        planId: pr.plan_id,
        amountLkr: pr.amount_lkr,
        paymentReference: pr.payment_reference,
        eventType: 'REJECTED',
        status: 'REJECTED',
        notes: `Rejected by ${admin.email}: ${reason}`,
        actorAdminId: admin.id,
      });

      recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        actionType: 'REJECT_PAYMENT',
        targetUserId: pr.user_id,
        targetPaymentRequestId: pr.id,
        details: {
          planId: pr.plan_id,
          paymentReference: pr.payment_reference,
          reason,
        },
      });

      createUserNotification(
        pr.user_id,
        'payment_rejected',
        'Payment Verification Rejected',
        `Your payment (${pr.payment_reference}) could not be verified. Reason: ${reason}. Your account remains on the Free plan, and you may submit a corrected payment request anytime.`
      );

      db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE payment_request_id = ?').run(pr.id);

      return { code: 200 as const, userId: pr.user_id, planId: pr.plan_id };
    })();

    if (result.code !== 200) {
      res.status(result.code).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      payment: {
        id: paymentId,
        userId: result.userId,
        status: 'REJECTED',
        rejectionReason: reason,
        reviewedByAdminEmail: admin.email,
        reviewedAt: nowIso,
      },
      subscription: {
        userId: result.userId,
        paymentStatus: 'rejected',
      },
    });
  }
);

app.get('/api/admin/users', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  runSubscriptionExpirySweep();
  const q = sanitizeString(req.query.q, 120).toLowerCase();
  const signedInScopeParam =
    typeof req.query.signedInScope === 'string' ? req.query.signedInScope : '';
  const signedInScope: 'active' | 'ever' | 'all' =
    signedInScopeParam === 'active' || req.query.signedInOnly === 'true'
      ? 'active'
      : signedInScopeParam === 'ever'
        ? 'ever'
        : 'all';

  const periodYm = getCurrentPeriodYm();
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);

  const missingSubUsers = db
    .prepare('SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM subscriptions)')
    .all() as Array<{ id: string }>;
  for (const u of missingSubUsers) {
    ensureUserSubscription(u.id);
  }

  const whereClauses: string[] = [];
  const params: Array<string> = [nowIso, todayStr, periodYm];
  if (q) {
    whereClauses.push(
      "(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.id) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  if (signedInScope === 'active') {
    whereClauses.push(
      'EXISTS (SELECT 1 FROM sessions sess_filter WHERE sess_filter.user_id = u.id AND sess_filter.expires_at > ?)'
    );
    params.push(nowIso);
  } else if (signedInScope === 'ever') {
    whereClauses.push(
      '(EXISTS (SELECT 1 FROM sessions sess_filter WHERE sess_filter.user_id = u.id AND sess_filter.expires_at > ?) OR u.last_sign_in_at IS NOT NULL OR COALESCE(u.sign_in_count, 0) > 0)'
    );
    params.push(nowIso);
  }

  const baseQuery = `
    SELECT u.id, u.name, u.email, COALESCE(u.phone, '') as phone,
           COALESCE(u.account_status, 'active') as account_status,
           u.preferred_language, u.last_sign_in_at,
           COALESCE(u.sign_in_count, 0) as sign_in_count,
           COALESCE(u.daily_study_goal_minutes, 30) as daily_study_goal_minutes,
           u.created_at,
           (SELECT COUNT(*) FROM sessions sess WHERE sess.user_id = u.id AND sess.expires_at > ?) as active_sessions_count,
           COALESCE((SELECT dsl.minutes_studied FROM daily_study_logs dsl WHERE dsl.user_id = u.id AND dsl.study_date = ?), 0) as today_study_minutes,
           s.plan_id, s.tier, s.status as sub_status, s.payment_status, s.start_date, s.expiry_date, s.cancel_at_period_end,
           sp.name as plan_name,
           COALESCE(ur.summaries_used, 0) as summaries_used,
           COALESCE(ur.flashcards_used, 0) as flashcards_used,
           COALESCE(ur.quizzes_used, 0) as quizzes_used,
           (SELECT COUNT(*) FROM materials m WHERE m.user_id = u.id) as notes_count,
           (SELECT COUNT(*) FROM flashcards f WHERE f.user_id = u.id) as total_flashcards_count,
           (SELECT COUNT(*) FROM quizzes qz WHERE qz.user_id = u.id AND qz.completed_at IS NOT NULL) as completed_quizzes_count,
           (SELECT COALESCE(ROUND(AVG(qz.score_percent)), 0) FROM quizzes qz WHERE qz.user_id = u.id AND qz.completed_at IS NOT NULL) as avg_quiz_score_percent
    FROM users u
    LEFT JOIN subscriptions s ON s.user_id = u.id
    LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
    LEFT JOIN usage_records ur ON ur.user_id = u.id AND ur.period_ym = ?
    ${whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : ''}
    ORDER BY u.created_at DESC
  `;

  const rows = db.prepare(baseQuery).all(...params) as Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    account_status: string;
    preferred_language: StudyLanguage;
    last_sign_in_at: string | null;
    sign_in_count: number;
    daily_study_goal_minutes: number;
    created_at: string;
    active_sessions_count: number;
    today_study_minutes: number;
    plan_id: string | null;
    tier: 'FREE' | 'PREMIUM' | null;
    sub_status: string | null;
    payment_status: string | null;
    start_date: string | null;
    expiry_date: string | null;
    cancel_at_period_end: number | null;
    plan_name: string | null;
    summaries_used: number;
    flashcards_used: number;
    quizzes_used: number;
    notes_count: number;
    total_flashcards_count: number;
    completed_quizzes_count: number;
    avg_quiz_score_percent: number;
  }>;

  res.json({
    users: rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      accountStatus: normalizeAccountStatus(u.account_status),
      preferredLanguage: u.preferred_language,
      createdAt: u.created_at,
      isSignedIn: u.active_sessions_count > 0,
      hasSignedIn:
        u.active_sessions_count > 0 || u.last_sign_in_at !== null || (u.sign_in_count || 0) > 0,
      activeSessionsCount: u.active_sessions_count,
      lastSignInAt: u.last_sign_in_at,
      signInCount: u.sign_in_count,
      planId: u.plan_id || 'free',
      planName: u.plan_name || 'Free Plan',
      tier: u.tier || 'FREE',
      subscriptionStatus: u.sub_status || 'active',
      paymentStatus: u.payment_status || 'none',
      startDate: u.start_date || u.created_at,
      expiryDate: u.expiry_date,
      cancelAtPeriodEnd: Boolean(u.cancel_at_period_end),
      summariesUsed: u.summaries_used,
      flashcardsUsed: u.flashcards_used,
      quizzesUsed: u.quizzes_used,
      notesCount: u.notes_count,
      dailyStudyGoalMinutes: u.daily_study_goal_minutes || 30,
      todayStudyMinutes: u.today_study_minutes || 0,
      completedQuizzesCount: u.completed_quizzes_count || 0,
      averageQuizScorePercent: Math.round(u.avg_quiz_score_percent || 0),
      totalFlashcardsCount: u.total_flashcards_count || 0,
    })),
  });
});

app.get('/api/admin/users/:id/details', requireAdmin, (req: AdminAuthenticatedRequest, res: Response) => {
  const userId = req.params.id;
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  const user = db
    .prepare(
      `SELECT id, name, email, COALESCE(phone, '') as phone,
              COALESCE(account_status, 'active') as account_status,
              preferred_language, last_sign_in_at,
              COALESCE(sign_in_count, 0) as sign_in_count,
              COALESCE(daily_study_goal_minutes, 30) as daily_study_goal_minutes,
              created_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: string;
        name: string;
        email: string;
        phone: string;
        account_status: string;
        preferred_language: StudyLanguage;
        last_sign_in_at: string | null;
        sign_in_count: number;
        daily_study_goal_minutes: number;
        created_at: string;
      }
    | undefined;

  if (!user) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }

  const activeSessionsCount =
    (
      db
        .prepare('SELECT COUNT(*) as c FROM sessions WHERE user_id = ? AND expires_at > ?')
        .get(userId, nowIso) as { c: number }
    ).c || 0;

  const todayStudyMinutes =
    (
      db
        .prepare('SELECT minutes_studied FROM daily_study_logs WHERE user_id = ? AND study_date = ?')
        .get(userId, todayStr) as { minutes_studied: number } | undefined
    )?.minutes_studied || 0;

  const quizStats = db
    .prepare(
      'SELECT COUNT(*) as c, COALESCE(ROUND(AVG(score_percent)), 0) as avg_score FROM quizzes WHERE user_id = ? AND completed_at IS NOT NULL'
    )
    .get(userId) as { c: number; avg_score: number };

  const billing = buildStudentBillingPayload(userId);
  const auditLogs = db
    .prepare('SELECT * FROM admin_audit_logs WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(userId) as Array<{
    id: string;
    admin_id: string;
    admin_email: string;
    action_type: string;
    target_user_id: string | null;
    target_payment_request_id: string | null;
    details_json: string;
    created_at: string;
  }>;

  const activityLogs = db
    .prepare(
      'SELECT id, user_id, action, details_json, created_at FROM student_activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
    )
    .all(userId) as Array<{
    id: string;
    user_id: string;
    action: string;
    details_json: string;
    created_at: string;
  }>;

  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      accountStatus: normalizeAccountStatus(user.account_status),
      preferredLanguage: user.preferred_language,
      isSignedIn: activeSessionsCount > 0,
      hasSignedIn:
        activeSessionsCount > 0 || user.last_sign_in_at !== null || (user.sign_in_count || 0) > 0,
      lastSignInAt: user.last_sign_in_at,
      signInCount: user.sign_in_count,
      dailyStudyGoalMinutes: user.daily_study_goal_minutes || 30,
      todayStudyMinutes,
      completedQuizzesCount: quizStats.c || 0,
      averageQuizScorePercent: Math.round(quizStats.avg_score || 0),
      createdAt: user.created_at,
    },
    ...billing,
    activityLogs: activityLogs.map((a) => ({
      id: a.id,
      userId: a.user_id,
      action: a.action,
      details: JSON.parse(a.details_json || '{}'),
      createdAt: a.created_at,
    })),
    auditLogs: auditLogs.map((l) => ({
      id: l.id,
      adminId: l.admin_id,
      adminEmail: l.admin_email,
      actionType: l.action_type,
      targetUserId: l.target_user_id,
      targetPaymentRequestId: l.target_payment_request_id,
      details: JSON.parse(l.details_json || '{}'),
      createdAt: l.created_at,
    })),
  });
});

app.patch(
  '/api/admin/students/:id',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const userId = req.params.id;
    const admin = req.admin!;
    const existing = db
      .prepare("SELECT id, name, email, COALESCE(phone, '') as phone, preferred_language FROM users WHERE id = ?")
      .get(userId) as
      | { id: string; name: string; email: string; phone: string; preferred_language: StudyLanguage }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }

    const nextName =
      typeof req.body?.name === 'string' ? sanitizeString(req.body.name, 80) : existing.name;
    const nextPhone =
      typeof req.body?.phone === 'string' ? sanitizePhone(req.body.phone) : existing.phone;
    const nextLanguage: StudyLanguage = isStudyLanguage(req.body?.preferredLanguage)
      ? req.body.preferredLanguage
      : existing.preferred_language;
    const note = sanitizeString(req.body?.note, 300) || 'Student profile updated by administrator';

    if (!nextName || nextName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!isValidOptionalPhone(nextPhone)) {
      res.status(400).json({ error: 'Please enter a valid phone number.' });
      return;
    }

    db.prepare('UPDATE users SET name = ?, phone = ?, preferred_language = ? WHERE id = ?').run(
      nextName,
      nextPhone,
      nextLanguage,
      userId
    );

    recordStudentActivity(userId, 'ADMIN_UPDATED_PROFILE', {
      adminEmail: admin.email,
      name: nextName,
      phone: nextPhone,
      preferredLanguage: nextLanguage,
    });

    recordAdminAuditLog({
      adminId: admin.id,
      adminEmail: admin.email,
      actionType: 'UPDATE_STUDENT_PROFILE',
      targetUserId: userId,
      details: { name: nextName, phone: nextPhone, preferredLanguage: nextLanguage, note },
    });

    res.json({
      ok: true,
      user: {
        id: userId,
        name: nextName,
        email: existing.email,
        phone: nextPhone,
        preferredLanguage: nextLanguage,
      },
    });
  }
);

app.post(
  '/api/admin/students/:id/status',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const userId = req.params.id;
    const admin = req.admin!;
    const rawStatus = req.body?.accountStatus;
    if (rawStatus !== 'active' && rawStatus !== 'suspended' && rawStatus !== 'pending') {
      res.status(400).json({ error: 'Account status must be active, suspended, or pending.' });
      return;
    }

    const reason =
      sanitizeString(req.body?.reason, 300) ||
      `Account marked as ${rawStatus} by administrator`;

    const existing = db
      .prepare('SELECT id, name, email FROM users WHERE id = ?')
      .get(userId) as { id: string; name: string; email: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }

    if (rawStatus === 'suspended' && isAuthorizedAdminEmail(existing.email)) {
      res.status(400).json({ error: 'The authorized administrator account cannot be suspended.' });
      return;
    }

    db.prepare('UPDATE users SET account_status = ? WHERE id = ?').run(rawStatus, userId);

    if (rawStatus === 'suspended') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }

    const actionType =
      rawStatus === 'suspended'
        ? 'SUSPEND_STUDENT'
        : rawStatus === 'pending'
          ? 'SET_STUDENT_PENDING'
          : 'REACTIVATE_STUDENT';

    recordStudentActivity(userId, actionType, {
      adminEmail: admin.email,
      accountStatus: rawStatus,
      reason,
    });

    recordAdminAuditLog({
      adminId: admin.id,
      adminEmail: admin.email,
      actionType,
      targetUserId: userId,
      details: { accountStatus: rawStatus, studentEmail: existing.email, reason },
    });

    if (rawStatus === 'active') {
      createUserNotification(
        userId,
        'admin_update',
        'Account Active',
        'Your StudyMate AI student account is active and in good standing.'
      );
    }

    res.json({
      ok: true,
      accountStatus: rawStatus as AccountStatus,
    });
  }
);

app.delete(
  '/api/admin/students/:id',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const userId = req.params.id;
    const admin = req.admin!;
    const reason = sanitizeString(req.body?.reason, 300);

    if (!reason || reason.length < 3) {
      res.status(400).json({ error: 'Please provide an audit reason before deleting a student account.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, name, email FROM users WHERE id = ?')
      .get(userId) as { id: string; name: string; email: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }

    if (isAuthorizedAdminEmail(existing.email)) {
      res.status(400).json({ error: 'The authorized administrator account cannot be deleted.' });
      return;
    }

    // Safely delete any uploaded study material files & receipt slips owned by this student
    const materialFiles = db
      .prepare('SELECT file_path FROM materials WHERE user_id = ? AND file_path IS NOT NULL')
      .all(userId) as Array<{ file_path: string }>;
    for (const mf of materialFiles) {
      try {
        const safePath = verifyStoredFilePath(userId, mf.file_path);
        if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
      } catch {
        // ignore invalid/missing files
      }
    }

    const receiptFiles = db
      .prepare('SELECT receipt_path FROM payment_requests WHERE user_id = ? AND receipt_path IS NOT NULL')
      .all(userId) as Array<{ receipt_path: string }>;
    for (const rf of receiptFiles) {
      try {
        const safePath = verifyStoredReceiptPath(userId, rf.receipt_path);
        if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
      } catch {
        // ignore invalid/missing receipts
      }
    }

    recordAdminAuditLog({
      adminId: admin.id,
      adminEmail: admin.email,
      actionType: 'DELETE_STUDENT',
      targetUserId: userId,
      details: {
        deletedEmail: existing.email,
        deletedName: existing.name,
        reason,
      },
    });

    db.prepare('DELETE FROM users WHERE id = ?').run(userId);

    res.json({
      ok: true,
      deletedUserId: userId,
      deletedEmail: existing.email,
    });
  }
);

app.post(
  '/api/admin/users/:id/subscription',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const userId = req.params.id;
    const action = sanitizeString(req.body?.action, 40);
    const note = sanitizeString(req.body?.note, 300) || 'Updated by administrator';
    const extendDays = Math.min(Math.max(Number(req.body?.days) || 30, 1), 730);
    const admin = req.admin!;

    const userExists = db.prepare('SELECT id, email FROM users WHERE id = ?').get(userId) as
      | { id: string; email: string }
      | undefined;
    if (!userExists) {
      res.status(404).json({ error: 'Student user not found.' });
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    ensureUserSubscription(userId);

    if (action === 'activate_monthly' || action === 'activate_yearly') {
      const planId = action === 'activate_yearly' ? 'premium_yearly' : 'premium_monthly';
      const plan = getPlanById(planId)!;
      const expiryDate = new Date(
        now.getTime() + plan.duration_days * 24 * 60 * 60 * 1000
      ).toISOString();

      db.prepare(
        `UPDATE subscriptions
         SET plan_id = ?, tier = 'PREMIUM', status = 'active', payment_status = 'approved',
             start_date = ?, expiry_date = ?, cancel_at_period_end = 0,
             expiry_warning_notified_at = NULL, expired_notified_at = NULL, updated_at = ?
         WHERE user_id = ?`
      ).run(planId, nowIso, expiryDate, nowIso, userId);

      recordPaymentHistory({
        userId,
        planId,
        amountLkr: 0,
        eventType: 'MANUAL_ACTIVATE',
        status: 'ACTIVE',
        notes: `${plan.name} manually activated by ${admin.email}. Reason: ${note}`,
        actorAdminId: admin.id,
      });

      recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        actionType: 'ACTIVATE_SUBSCRIPTION',
        targetUserId: userId,
        details: { planId, expiryDate, note },
      });

      createUserNotification(
        userId,
        'premium_activated',
        'Premium Access Activated',
        `An administrator activated ${plan.name} on your account until ${new Date(expiryDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}.`
      );
    } else if (action === 'deactivate_free') {
      db.prepare(
        `UPDATE subscriptions
         SET plan_id = 'free', tier = 'FREE', status = 'active',
             expiry_date = NULL, cancel_at_period_end = 0, updated_at = ?
         WHERE user_id = ?`
      ).run(nowIso, userId);

      recordPaymentHistory({
        userId,
        planId: 'free',
        amountLkr: 0,
        eventType: 'MANUAL_DEACTIVATE',
        status: 'FREE',
        notes: `Returned to Free plan by ${admin.email}. Reason: ${note}`,
        actorAdminId: admin.id,
      });

      recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        actionType: 'DEACTIVATE_SUBSCRIPTION',
        targetUserId: userId,
        details: { note },
      });

      createUserNotification(
        userId,
        'admin_update',
        'Subscription Updated to Free Plan',
        `Your subscription was switched to the Free Plan by an administrator (${note}). All your saved study materials remain available.`
      );
    } else if (action === 'extend_days') {
      const sub = db
        .prepare('SELECT plan_id, tier, expiry_date FROM subscriptions WHERE user_id = ?')
        .get(userId) as { plan_id: string; tier: string; expiry_date: string | null };

      const targetPlanId = sub.tier === 'PREMIUM' ? sub.plan_id : 'premium_monthly';
      const base =
        sub.tier === 'PREMIUM' && sub.expiry_date && new Date(sub.expiry_date).getTime() > now.getTime()
          ? new Date(sub.expiry_date)
          : now;
      const newExpiry = new Date(base.getTime() + extendDays * 24 * 60 * 60 * 1000).toISOString();

      db.prepare(
        `UPDATE subscriptions
         SET plan_id = ?, tier = 'PREMIUM', status = 'active', expiry_date = ?,
             expiry_warning_notified_at = NULL, expired_notified_at = NULL, updated_at = ?
         WHERE user_id = ?`
      ).run(targetPlanId, newExpiry, nowIso, userId);

      recordPaymentHistory({
        userId,
        planId: targetPlanId,
        amountLkr: 0,
        eventType: 'EXTENDED',
        status: 'ACTIVE',
        notes: `Extended by ${extendDays} days (to ${newExpiry.slice(0, 10)}) by ${admin.email}. Reason: ${note}`,
        actorAdminId: admin.id,
      });

      recordAdminAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        actionType: 'EXTEND_SUBSCRIPTION',
        targetUserId: userId,
        details: { extendDays, newExpiry, note },
      });

      createUserNotification(
        userId,
        'admin_update',
        'Subscription Extended',
        `An administrator extended your Premium subscription by ${extendDays} days until ${new Date(newExpiry).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}.`
      );
    } else {
      res.status(400).json({ error: 'Unsupported subscription action.' });
      return;
    }

    res.json({ ok: true, state: syncAndGetSubscriptionState(userId) });
  }
);

app.post(
  '/api/admin/users/:id/simulate-expiry',
  requireAdmin,
  (req: AdminAuthenticatedRequest, res: Response) => {
    const userId = req.params.id;
    const admin = req.admin!;
    const sub = db
      .prepare('SELECT tier FROM subscriptions WHERE user_id = ?')
      .get(userId) as { tier: string } | undefined;

    if (!sub || sub.tier !== 'PREMIUM') {
      res.status(400).json({
        error: 'This student is not currently on an active Premium plan. Activate or approve Premium first to test expiry.',
      });
      return;
    }

    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    db.prepare(
      'UPDATE subscriptions SET expiry_date = ?, expired_notified_at = NULL, updated_at = ? WHERE user_id = ?'
    ).run(pastIso, new Date().toISOString(), userId);

    const updatedState = syncAndGetSubscriptionState(userId);

    recordAdminAuditLog({
      adminId: admin.id,
      adminEmail: admin.email,
      actionType: 'SIMULATE_EXPIRY',
      targetUserId: userId,
      details: { triggeredAutoDowngradeTo: updatedState.subscription.tier },
    });

    res.json({ ok: true, state: updatedState });
  }
);

app.get('/api/admin/audit-logs', requireAdmin, (_req: AdminAuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT l.*, u.email as target_user_email
       FROM admin_audit_logs l
       LEFT JOIN users u ON u.id = l.target_user_id
       ORDER BY l.created_at DESC
       LIMIT 60`
    )
    .all() as Array<{
    id: string;
    admin_id: string;
    admin_email: string;
    action_type: string;
    target_user_id: string | null;
    target_user_email: string | null;
    target_payment_request_id: string | null;
    details_json: string;
    created_at: string;
  }>;

  res.json({
    logs: rows.map((r) => ({
      id: r.id,
      adminId: r.admin_id,
      adminEmail: r.admin_email,
      actionType: r.action_type,
      targetUserId: r.target_user_id,
      targetUserEmail: r.target_user_email,
      targetPaymentRequestId: r.target_payment_request_id,
      details: JSON.parse(r.details_json || '{}'),
      createdAt: r.created_at,
    })),
  });
});

// Global error handler for multer & unexpected errors
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'File is too large. Maximum supported size is 15 MB.' });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
    );

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyMate AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
