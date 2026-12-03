import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { StudyLanguage } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testConnection();

// Blueprint validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const DATE_KEY_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DISPLAY_NAME_MIN = 2;
const DISPLAY_NAME_MAX = 80;
const EMAIL_MAX = 160;
const PHONE_MAX = 32;
const GOAL_MIN = 5;
const GOAL_MAX = 600;
const MINUTES_MIN = 0;
const MINUTES_MAX = 1440;
const NOTE_TITLE_MAX = 200;
const NOTE_SUBJECT_MAX = 100;

function isValidUid(uid: string): boolean {
  return uid.length >= 1 && uid.length <= 128 && ID_PATTERN.test(uid);
}

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function normalizeLanguage(lang: unknown): StudyLanguage {
  if (lang === 'si' || lang === 'ta') return lang;
  return 'en';
}

function clampInt(value: number, min: number, max: number): number {
  const n = Math.round(Number.isFinite(value) ? value : min);
  return Math.min(max, Math.max(min, n));
}

export async function syncFirebaseStudentProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  preferredLanguage: StudyLanguage;
  dailyStudyGoalMinutes?: number;
}): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !auth.currentUser.emailVerified) {
    return;
  }
  if (!isValidUid(params.uid)) {
    return;
  }

  const safeName = clampString(params.displayName || 'StudyMate Student', DISPLAY_NAME_MAX);
  const displayName =
    safeName.length >= DISPLAY_NAME_MIN ? safeName : 'StudyMate Student';
  const safeEmail = clampString(params.email || auth.currentUser.email || '', EMAIL_MAX);
  const safePhone = clampString(params.phone || '', PHONE_MAX);
  const safeLang = normalizeLanguage(params.preferredLanguage);
  const safeGoal = clampInt(params.dailyStudyGoalMinutes ?? 30, GOAL_MIN, GOAL_MAX);

  const profilePath = `users/${params.uid}`;
  const profileRef = doc(db, 'users', params.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(profileRef, {
        uid: params.uid,
        displayName,
        preferredLanguage: safeLang,
        dailyStudyGoalMinutes: safeGoal,
        accountStatus: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, profilePath);
    }
  } else {
    try {
      await updateDoc(profileRef, {
        displayName,
        preferredLanguage: safeLang,
        dailyStudyGoalMinutes: safeGoal,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }
  }

  if (safeEmail.length >= 3) {
    const privatePath = `users/${params.uid}/private/info`;
    const privateRef = doc(db, 'users', params.uid, 'private', 'info');
    let privateSnap;
    try {
      privateSnap = await getDoc(privateRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, privatePath);
    }

    if (!privateSnap.exists()) {
      try {
        await setDoc(privateRef, {
          uid: params.uid,
          email: safeEmail,
          phone: safePhone,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, privatePath);
      }
    } else {
      try {
        await updateDoc(privateRef, {
          email: safeEmail,
          phone: safePhone,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, privatePath);
      }
    }
  }
}

export async function syncFirebaseStudyGoal(params: {
  uid: string;
  dateKey: string;
  goalMinutes: number;
  minutesStudied: number;
}): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !auth.currentUser.emailVerified) {
    return;
  }
  if (!isValidUid(params.uid) || !DATE_KEY_PATTERN.test(params.dateKey)) {
    return;
  }

  const goalMinutes = clampInt(params.goalMinutes, GOAL_MIN, GOAL_MAX);
  const minutesStudied = clampInt(params.minutesStudied, MINUTES_MIN, MINUTES_MAX);
  const goalPath = `users/${params.uid}/studyGoals/${params.dateKey}`;
  const goalRef = doc(db, 'users', params.uid, 'studyGoals', params.dateKey);

  let snap;
  try {
    snap = await getDoc(goalRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, goalPath);
  }

  if (!snap.exists()) {
    try {
      await setDoc(goalRef, {
        uid: params.uid,
        dateKey: params.dateKey,
        goalMinutes,
        minutesStudied,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, goalPath);
    }
  } else {
    try {
      await updateDoc(goalRef, {
        goalMinutes,
        minutesStudied,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, goalPath);
    }
  }
}

export async function syncFirebaseStudyNote(params: {
  uid: string;
  noteId: string;
  title: string;
  subject: string;
  preferredLanguage: StudyLanguage;
}): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !auth.currentUser.emailVerified) {
    return;
  }
  if (!isValidUid(params.uid) || !isValidUid(params.noteId)) {
    return;
  }

  const title = clampString(params.title || 'Untitled Note', NOTE_TITLE_MAX) || 'Untitled Note';
  const subject = clampString(params.subject || 'General', NOTE_SUBJECT_MAX) || 'General';
  const preferredLanguage = normalizeLanguage(params.preferredLanguage);
  const notePath = `users/${params.uid}/notes/${params.noteId}`;
  const noteRef = doc(db, 'users', params.uid, 'notes', params.noteId);

  let snap;
  try {
    snap = await getDoc(noteRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, notePath);
  }

  if (!snap.exists()) {
    try {
      await setDoc(noteRef, {
        uid: params.uid,
        title,
        subject,
        preferredLanguage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, notePath);
    }
  } else {
    try {
      await updateDoc(noteRef, {
        title,
        subject,
        preferredLanguage,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, notePath);
    }
  }
}
