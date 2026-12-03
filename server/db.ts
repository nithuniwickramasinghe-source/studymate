import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_ROOT = path.resolve(DATA_DIR, 'uploads');
export const RECEIPTS_ROOT = path.resolve(DATA_DIR, 'receipts');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOAD_ROOT)) {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}
if (!fs.existsSync(RECEIPTS_ROOT)) {
  fs.mkdirSync(RECEIPTS_ROOT, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'studymate.db');

export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'en',
    last_sign_in_at TEXT,
    sign_in_count INTEGER NOT NULL DEFAULT 0,
    daily_study_goal_minutes INTEGER NOT NULL DEFAULT 30,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    primary_topic TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL,
    original_filename TEXT,
    mime_type TEXT,
    file_path TEXT,
    extracted_text TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'en',
    topics_json TEXT NOT NULL DEFAULT '[]',
    structure_json TEXT NOT NULL DEFAULT '[]',
    review_stage INTEGER NOT NULL DEFAULT 0,
    last_reviewed_at TEXT,
    next_review_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_materials_user_id ON materials(user_id);

  CREATE TABLE IF NOT EXISTS summaries (
    id TEXT PRIMARY KEY,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    length_mode TEXT NOT NULL,
    identified_subject TEXT NOT NULL DEFAULT '',
    identified_topic TEXT NOT NULL DEFAULT '',
    structure_outline_json TEXT NOT NULL DEFAULT '[]',
    summary_text TEXT NOT NULL,
    important_points_json TEXT NOT NULL,
    definitions_json TEXT NOT NULL,
    dates_formulas_facts_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_summaries_lookup ON summaries(material_id, user_id, language, length_mode);

  CREATE TABLE IF NOT EXISTS flashcard_collections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_collections_user_id ON flashcard_collections(user_id);

  CREATE TABLE IF NOT EXISTS flashcards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    collection_id TEXT REFERENCES flashcard_collections(id) ON DELETE SET NULL,
    material_id TEXT REFERENCES materials(id) ON DELETE CASCADE,
    language TEXT NOT NULL DEFAULT 'en',
    card_type TEXT NOT NULL DEFAULT 'concept',
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT 'General',
    mastery_level INTEGER NOT NULL DEFAULT 0,
    times_reviewed INTEGER NOT NULL DEFAULT 0,
    interval_days REAL NOT NULL DEFAULT 1,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    last_reviewed_at TEXT,
    next_review_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_flashcards_user_id ON flashcards(user_id);
  CREATE INDEX IF NOT EXISTS idx_flashcards_collection_id ON flashcards(collection_id);

  CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    material_id TEXT REFERENCES materials(id) ON DELETE CASCADE,
    subject TEXT NOT NULL DEFAULT '',
    topic_filter TEXT,
    title TEXT NOT NULL,
    language TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    questions_json TEXT NOT NULL,
    user_answers_json TEXT,
    evaluation_json TEXT,
    overall_feedback TEXT,
    revision_topics_json TEXT NOT NULL DEFAULT '[]',
    score_percent REAL,
    completed_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_quizzes_user_id ON quizzes(user_id);

  CREATE TABLE IF NOT EXISTS topic_progress (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    material_id TEXT REFERENCES materials(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    correct_count REAL NOT NULL DEFAULT 0,
    last_score REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_topic_progress_user ON topic_progress(user_id, topic);

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    language TEXT NOT NULL,
    content TEXT NOT NULL,
    translations_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_chat_material ON chat_messages(material_id, user_id, created_at);

  -- =========================================================================
  -- Subscription Plans, Subscriptions, Payments, Usage, Admin & Audit Tables
  -- =========================================================================

  CREATE TABLE IF NOT EXISTS subscription_plans (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    tier TEXT NOT NULL,
    billing_cycle TEXT NOT NULL,
    price_lkr INTEGER NOT NULL,
    duration_days INTEGER NOT NULL,
    summaries_limit INTEGER NOT NULL,
    flashcards_limit INTEGER NOT NULL,
    quizzes_limit INTEGER NOT NULL,
    notes_limit INTEGER NOT NULL,
    assistant_mode TEXT NOT NULL,
    priority_processing INTEGER NOT NULL DEFAULT 0,
    features_json TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
    tier TEXT NOT NULL DEFAULT 'FREE',
    status TEXT NOT NULL DEFAULT 'active',
    payment_status TEXT NOT NULL DEFAULT 'none',
    start_date TEXT NOT NULL,
    expiry_date TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    expiry_warning_notified_at TEXT,
    expired_notified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id);
  CREATE INDEX IF NOT EXISTS idx_subscriptions_tier_status ON subscriptions(tier, status);

  CREATE TABLE IF NOT EXISTS payment_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
    amount_lkr INTEGER NOT NULL,
    payment_reference TEXT UNIQUE NOT NULL,
    transaction_note TEXT NOT NULL DEFAULT '',
    receipt_filename TEXT,
    receipt_mime_type TEXT,
    receipt_path TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    rejection_reason TEXT,
    reviewed_by_admin_id TEXT,
    reviewed_by_admin_email TEXT,
    reviewed_at TEXT,
    submitted_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_payment_requests_user_id ON payment_requests(user_id, submitted_at);
  CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON payment_requests(status, submitted_at);

  CREATE TABLE IF NOT EXISTS payment_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    payment_request_id TEXT REFERENCES payment_requests(id) ON DELETE SET NULL,
    plan_id TEXT NOT NULL,
    amount_lkr INTEGER NOT NULL DEFAULT 0,
    payment_reference TEXT,
    event_type TEXT NOT NULL,
    status TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    actor_admin_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_payment_history_user_id ON payment_history(user_id, created_at);

  CREATE TABLE IF NOT EXISTS usage_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    period_ym TEXT NOT NULL,
    summaries_used INTEGER NOT NULL DEFAULT 0,
    flashcards_used INTEGER NOT NULL DEFAULT 0,
    quizzes_used INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, period_ym)
  );

  CREATE INDEX IF NOT EXISTS idx_usage_records_user_period ON usage_records(user_id, period_ym);

  CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions(admin_id);

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_user_id TEXT,
    target_payment_request_id TEXT,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs(created_at);

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, created_at);

  CREATE TABLE IF NOT EXISTS admin_notifications (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    user_id TEXT,
    payment_request_id TEXT,
    plan_id TEXT,
    amount_lkr INTEGER NOT NULL DEFAULT 0,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_notifications_created ON admin_notifications(created_at);

  CREATE TABLE IF NOT EXISTS daily_study_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    study_date TEXT NOT NULL,
    minutes_studied INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, study_date)
  );

  CREATE INDEX IF NOT EXISTS idx_daily_study_logs_user_date ON daily_study_logs(user_id, study_date);

  CREATE TABLE IF NOT EXISTS student_activity_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_student_activity_user ON student_activity_logs(user_id, created_at);
`);

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('materials', 'primary_topic', "TEXT NOT NULL DEFAULT ''");
ensureColumn('materials', 'structure_json', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('summaries', 'identified_subject', "TEXT NOT NULL DEFAULT ''");
ensureColumn('summaries', 'identified_topic', "TEXT NOT NULL DEFAULT ''");
ensureColumn('summaries', 'structure_outline_json', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('summaries', 'dates_formulas_facts_json', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('flashcards', 'card_type', "TEXT NOT NULL DEFAULT 'concept'");
ensureColumn('quizzes', 'subject', "TEXT NOT NULL DEFAULT ''");
ensureColumn('quizzes', 'topic_filter', 'TEXT');
ensureColumn('quizzes', 'overall_feedback', 'TEXT');
ensureColumn('quizzes', 'revision_topics_json', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('chat_messages', 'translations_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('materials', 'review_stage', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('materials', 'last_reviewed_at', 'TEXT');
ensureColumn('materials', 'next_review_at', 'TEXT');
ensureColumn('flashcards', 'interval_days', 'REAL NOT NULL DEFAULT 1');
ensureColumn('flashcards', 'ease_factor', 'REAL NOT NULL DEFAULT 2.5');
ensureColumn('flashcards', 'last_reviewed_at', 'TEXT');
ensureColumn('flashcards', 'next_review_at', 'TEXT');
ensureColumn('users', 'last_sign_in_at', 'TEXT');
ensureColumn('users', 'sign_in_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'daily_study_goal_minutes', 'INTEGER NOT NULL DEFAULT 30');
ensureColumn('users', 'phone', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'account_status', "TEXT NOT NULL DEFAULT 'active'");

// Seed LKR subscription plans idempotently
const seedPlanStmt = db.prepare(`
  INSERT OR IGNORE INTO subscription_plans (
    id, code, name, tier, billing_cycle, price_lkr, duration_days,
    summaries_limit, flashcards_limit, quizzes_limit, notes_limit,
    assistant_mode, priority_processing, features_json, is_active, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
`);

const seedNow = new Date().toISOString();
seedPlanStmt.run(
  'free',
  'FREE',
  'Free Plan',
  'FREE',
  'monthly',
  0,
  30,
  5,
  20,
  3,
  15,
  'basic',
  0,
  JSON.stringify([
    '5 AI note summaries per month',
    '20 flashcards per month',
    '3 practice quizzes per month',
    'Basic AI study assistant',
    'Upload study notes (up to 15 notes)',
    'English, Sinhala and Tamil support',
    'Personal study library',
  ]),
  seedNow
);

seedPlanStmt.run(
  'premium_monthly',
  'PREMIUM_MONTHLY',
  'Premium Plan',
  'PREMIUM',
  'monthly',
  500,
  30,
  100,
  300,
  30,
  -1,
  'advanced',
  1,
  JSON.stringify([
    '100 AI note summaries per month',
    '300 flashcards per month',
    '30 practice quizzes per month',
    'More advanced AI study assistant',
    'Detailed explanations',
    'Unlimited saved study materials (subject to storage limits)',
    'Study progress tracking',
    'Priority AI processing',
    'English, Sinhala and Tamil support',
  ]),
  seedNow
);

seedPlanStmt.run(
  'premium_yearly',
  'PREMIUM_YEARLY',
  'Premium Yearly',
  'PREMIUM',
  'yearly',
  5000,
  365,
  100,
  300,
  30,
  -1,
  'advanced',
  1,
  JSON.stringify([
    'All Premium features included',
    '12 months of uninterrupted access',
    'One annual payment (Rs. 5,000/year)',
    'Save Rs. 1,000 compared with monthly payments',
    '100 summaries, 300 flashcards & 30 quizzes per month',
    'Advanced AI tutor & priority AI processing',
    'English, Sinhala and Tamil support',
  ]),
  seedNow
);
