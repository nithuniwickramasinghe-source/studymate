import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  syncFirebaseStudentProfile,
  syncFirebaseStudyGoal,
  syncFirebaseStudyNote,
  testConnection,
} from '../firebase';
import type { StudyLanguage } from '../types';

export interface FirebaseProfileSnapshot {
  uid: string;
  displayName: string;
  preferredLanguage: StudyLanguage;
  dailyStudyGoalMinutes: number;
  accountStatus: string;
}

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  firestoreOnline: boolean;
  firebaseProfile: FirebaseProfileSnapshot | null;
  signInWithGooglePopup: () => Promise<{ user: FirebaseUser; idToken: string }>;
  signOutFirebase: () => Promise<void>;
  syncProfileToFirestore: (params: {
    displayName: string;
    email: string;
    phone?: string;
    preferredLanguage: StudyLanguage;
    dailyStudyGoalMinutes?: number;
  }) => Promise<void>;
  syncStudyGoalToFirestore: (params: {
    dateKey: string;
    goalMinutes: number;
    minutesStudied: number;
  }) => Promise<void>;
  syncStudyNoteToFirestore: (params: {
    noteId: string;
    title: string;
    subject: string;
    preferredLanguage: StudyLanguage;
  }) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [firebaseProfile, setFirebaseProfile] = useState<FirebaseProfileSnapshot | null>(null);

  useEffect(() => {
    void testConnection().then((ok) => setFirestoreOnline(ok));
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setFirebaseProfile(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) {
      return;
    }

    const profilePath = `users/${firebaseUser.uid}`;
    const unsubscribe = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snapshot) => {
        if (!snapshot.exists()) {
          setFirebaseProfile(null);
          return;
        }
        const data = snapshot.data();
        setFirebaseProfile({
          uid: String(data.uid || firebaseUser.uid),
          displayName: String(data.displayName || ''),
          preferredLanguage:
            data.preferredLanguage === 'si' || data.preferredLanguage === 'ta'
              ? data.preferredLanguage
              : 'en',
          dailyStudyGoalMinutes: Number(data.dailyStudyGoalMinutes || 30),
          accountStatus: String(data.accountStatus || 'active'),
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, profilePath);
      }
    );

    return () => unsubscribe();
  }, [authReady, firebaseUser]);

  const signInWithGooglePopup = useCallback(async () => {
    const credential = await signInWithPopup(auth, googleProvider);
    const idToken = await credential.user.getIdToken();
    return { user: credential.user, idToken };
  }, []);

  const signOutFirebase = useCallback(async () => {
    if (auth.currentUser) {
      await signOut(auth);
    }
  }, []);

  const syncProfileToFirestore = useCallback(
    async (params: {
      displayName: string;
      email: string;
      phone?: string;
      preferredLanguage: StudyLanguage;
      dailyStudyGoalMinutes?: number;
    }) => {
      if (!auth.currentUser) return;
      await syncFirebaseStudentProfile({
        uid: auth.currentUser.uid,
        ...params,
      });
    },
    []
  );

  const syncStudyGoalToFirestore = useCallback(
    async (params: { dateKey: string; goalMinutes: number; minutesStudied: number }) => {
      if (!auth.currentUser) return;
      await syncFirebaseStudyGoal({
        uid: auth.currentUser.uid,
        ...params,
      });
    },
    []
  );

  const syncStudyNoteToFirestore = useCallback(
    async (params: {
      noteId: string;
      title: string;
      subject: string;
      preferredLanguage: StudyLanguage;
    }) => {
      if (!auth.currentUser) return;
      await syncFirebaseStudyNote({
        uid: auth.currentUser.uid,
        ...params,
      });
    },
    []
  );

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authReady,
        firestoreOnline,
        firebaseProfile,
        signInWithGooglePopup,
        signOutFirebase,
        syncProfileToFirestore,
        syncStudyGoalToFirestore,
        syncStudyNoteToFirestore,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
