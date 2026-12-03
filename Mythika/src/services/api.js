import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, firebaseReady } from './firebase.js';
import { fallbackPhilippineRegion } from '../utils/format.js';

export { firebaseReady };

export const REVIEW_CATEGORIES = Object.freeze([
  { value: 'appreciation', label: 'Appreciation' },
  { value: 'regional_variant', label: 'Regional variant' },
  { value: 'historical_context', label: 'Historical context' },
  { value: 'source_suggestion', label: 'Source suggestion' },
  { value: 'correction', label: 'Correction' },
]);

const VALID_REVIEW_CATEGORIES = new Set(REVIEW_CATEGORIES.map((c) => c.value));
const VALID_MYTH_STATUSES = new Set(['pending', 'approved', 'rejected', 'removed']);
export const REASON_EXPIRY_MS = 24 * 60 * 60 * 1000;

export function normalizeMythStatus(status) {
  if (status === 'needs_revision') return 'rejected';
  return VALID_MYTH_STATUSES.has(status) ? status : 'pending';
}

function ensureFirebase() {
  if (!firebaseReady || !auth || !db) {
    throw new Error('This feature is temporarily unavailable right now. Please try again later.');
  }
}

function toIso(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value?.toDate === 'function') return value.toDate().toISOString();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  return '';
}

function sortByCreatedDesc(items) {
  return [...items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function sortByCreatedAsc(items) {
  return [...items].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

function isTechnicalErrorMessage(msg) {
  return /firebase|firestore|\(auth\/|permission|insufficient|requires an index|console\.firebase|googleapis|quota|grpc|deadline|payload/i.test(
    msg
  );
}

export function formatFirebaseError(
  error,
  fallback = 'Something went wrong. Please try again.',
  { permission } = {}
) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your details and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 6 characters).';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact an administrator for help.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign out and sign in again before trying this.';
    case 'auth/operation-not-allowed':
      return 'This sign-in option is currently unavailable. Please try again later.';
    case 'auth/too-many-requests':
      return 'Too many attempts in a short time. Please wait a minute and try again.';
    case 'auth/email-not-verified':
      return 'Please verify your email address before signing in. Check your inbox (and spam folder) for the verification link.';
    case 'auth/network-request-failed':
      return 'Could not connect right now. Please check your internet connection and try again.';
    case 'auth/internal-error':
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'Sign-in is temporarily unavailable. Please try again later.';
    case 'permission-denied':
    case 'firestore/permission-denied':
      return (
        permission ||
        'You don’t have permission to do that. Make sure you’re signed in with a verified account and all fields are filled out properly.'
      );
    case 'unauthenticated':
    case 'firestore/unauthenticated':
      return 'Your session has expired. Please sign in again to continue.';
    case 'not-found':
    case 'firestore/not-found':
      return 'That item could no longer be found. It may have been removed.';
    case 'already-exists':
    case 'firestore/already-exists':
      return 'This entry already exists.';
    case 'resource-exhausted':
    case 'firestore/resource-exhausted':
      return 'The site is busy right now. Please wait a moment and try again.';
    case 'deadline-exceeded':
    case 'unavailable':
    case 'firestore/unavailable':
      return 'The service is temporarily unavailable. Please check your internet connection and try again.';
    case 'failed-precondition':
    case 'firestore/failed-precondition':
      return 'This section is still getting ready. Please try again in a moment.';
    case 'aborted':
    case 'cancelled':
      return 'The request was interrupted. Please try again.';
    default: {
      const raw = typeof error?.message === 'string' ? error.message.trim() : '';
      if (!raw || isTechnicalErrorMessage(raw)) return fallback;
      return raw;
    }
  }
}

function validateImageUrl(url) {
  const clean = typeof url === 'string' ? url.trim() : '';
  if (!clean) return '';
  if (!clean.startsWith('https://') || clean.length > 500) {
    throw new Error('The attached image link looks invalid. Please upload your image again.');
  }
  return clean;
}

function validateMythInput(input) {
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 4 || lat > 22 || lng < 116 || lng > 127) {
    throw new Error('Choose a location within the Philippine archipelago (4–22° N, 116–127° E).');
  }
  const title = String(input.title || '').trim();
  if (title.length < 3 || title.length > 100) {
    throw new Error('Story title must be between 3 and 100 characters.');
  }
  const author = String(input.author || '').trim();
  if (author.length < 2 || author.length > 80) {
    throw new Error('Author / credit must be between 2 and 80 characters.');
  }
  const story = String(input.story || '').trim();
  if (story.length < 20 || story.length > 10000) {
    throw new Error('Story text must be between 20 and 10,000 characters.');
  }
  const type = input.type === 'sea' ? 'sea' : input.type === 'land' ? 'land' : '';
  if (!type) throw new Error('Choose land or sea as the story category.');
  const region = (String(input.region || '').trim() || fallbackPhilippineRegion(lat, lng)).slice(0, 80);
  const source = String(input.source || '').trim();
  if (source.length > 300) throw new Error('Source must be 300 characters or fewer.');
  const imageUrl = validateImageUrl(input.imageUrl);
  return { title, author, story, lat, lng, type, region, source, imageUrl };
}

function serializeMyth(snap) {
  const data = snap.data() || {};
  const history = Array.isArray(data.feedbackHistory)
    ? data.feedbackHistory.map((item) => ({
        status: item.status === 'needs_revision' ? 'rejected' : item.status || '',
        note: item.note || '',
        reviewerName: item.reviewerName || 'Administrator',
        reviewerRole: item.reviewerRole || 'admin',
        createdAt: toIso(item.createdAt),
        seenByOwnerAt: toIso(item.seenByOwnerAt),
      }))
    : [];
  return {
    id: snap.id,
    title: data.title || '',
    name: data.title || '',
    author: data.author || '',
    story: data.story || '',
    lat: Number(data.lat),
    lng: Number(data.lng),
    type: data.type === 'sea' ? 'sea' : 'land',
    region: data.region || '',
    source: data.source || '',
    imageUrl: data.imageUrl || '',
    ownerId: data.ownerId || '',
    status: normalizeMythStatus(data.status || 'pending'),
    reviewNote: data.reviewNote || '',
    reasonSeenAt: toIso(data.reasonSeenAt),
    reviewedBy: data.reviewedBy || '',
    reviewedAt: toIso(data.reviewedAt),
    feedbackHistory: history,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    community: true,
  };
}

function serializeComment(snap) {
  const data = snap.data() || {};
  const parentId = data.parentId ?? null;
  return {
    id: snap.id,
    storyId: data.storyId || '',
    parentId,
    rootId: data.rootId ?? (parentId || null),
    replyToName: data.replyToName || '',
    authorUid: data.authorUid || '',
    authorName: data.authorName || 'Explorer',
    authorRole: data.authorRole || 'guest',
    body: data.body || '',
    pinned: Boolean(data.pinned),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function serializeReview(snap) {
  const data = snap.data() || {};
  return {
    id: snap.id,
    storyId: data.storyId || '',
    authorUid: data.authorUid || snap.id,
    authorName: data.authorName || 'Explorer',
    authorRole: data.authorRole === 'admin' ? 'admin' : 'user',
    rating: Number(data.rating) || 0,
    category: data.category || 'appreciation',
    feedback: data.feedback || '',
    highlighted: Boolean(data.highlighted),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

// ===========================================================================
// Authentication & User Profiles
// ===========================================================================
export function resolveAccountRole(profileData) {
  return profileData?.role === 'admin' ? 'admin' : 'user';
}

async function loadOrInitUserProfile(firebaseUser) {
  const ref = doc(db, 'users', firebaseUser.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data();
    // Touch lastActiveAt without failing sign-in if offline/throttled.
    updateDoc(ref, { lastActiveAt: serverTimestamp() }).catch(() => {});
    return {
      uid: firebaseUser.uid,
      role: resolveAccountRole(data),
      name: data.name || firebaseUser.displayName || 'Explorer',
      email: data.email || firebaseUser.email || '',
      isAnonymous: false,
      bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
    };
  }

  const fallbackName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Explorer').slice(0, 80);
  const profile = {
    name: fallbackName,
    email: (firebaseUser.email || '').toLowerCase(),
    role: 'user',
    bookmarks: [],
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
  };
  await setDoc(ref, profile);
  return {
    uid: firebaseUser.uid,
    role: 'user',
    name: fallbackName,
    email: profile.email,
    isAnonymous: false,
    bookmarks: [],
  };
}

export function subscribeAuth(callback) {
  if (!firebaseReady || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      callback(null);
      return;
    }
    if (firebaseUser.isAnonymous) {
      callback({
        uid: firebaseUser.uid,
        role: 'guest',
        name: 'Guest',
        email: '',
        isAnonymous: true,
        bookmarks: [],
      });
      return;
    }
    if (!firebaseUser.emailVerified) {
      callback(null);
      return;
    }
    try {
      const profile = await loadOrInitUserProfile(firebaseUser);
      callback(profile);
    } catch (error) {
      console.error('Could not load user profile:', error);
      callback({
        uid: firebaseUser.uid,
        role: 'user',
        name: firebaseUser.displayName || 'Explorer',
        email: firebaseUser.email || '',
        isAnonymous: false,
        bookmarks: [],
      });
    }
  });
}

let pendingGuestSignIn = null;

export async function signInAsGuest() {
  ensureFirebase();
  if (auth.currentUser?.isAnonymous) {
    return {
      uid: auth.currentUser.uid,
      role: 'guest',
      name: 'Guest',
      email: '',
      isAnonymous: true,
      bookmarks: [],
    };
  }
  if (!pendingGuestSignIn) {
    pendingGuestSignIn = signInAnonymously(auth)
      .then((credential) => ({
        uid: credential.user.uid,
        role: 'guest',
        name: 'Guest',
        email: '',
        isAnonymous: true,
        bookmarks: [],
      }))
      .catch((error) => {
        throw new Error(formatFirebaseError(error, 'Could not start guest session.'));
      })
      .finally(() => {
        pendingGuestSignIn = null;
      });
  }
  return pendingGuestSignIn;
}

export async function signInWithEmail({ email, password }) {
  ensureFirebase();
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !password) {
    throw new Error('Please enter both your email and password.');
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
    if (!credential.user.emailVerified) {
      await signOut(auth);
      const err = new Error(
        'Please verify your email address before signing in. Check your inbox (and spam folder) for the verification link.'
      );
      err.code = 'auth/email-not-verified';
      throw err;
    }
    return await loadOrInitUserProfile(credential.user);
  } catch (error) {
    if (error?.code === 'auth/email-not-verified') {
      throw error;
    }
    throw new Error(formatFirebaseError(error, 'Sign in failed.'));
  }
}

export async function registerExplorer({ name, email, password }) {
  ensureFirebase();
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error('Display name must be between 2 and 60 characters.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (String(password || '').length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    try {
      await updateProfile(credential.user, { displayName: cleanName });
      await sendEmailVerification(credential.user);
    } finally {
      await signOut(auth).catch(() => {});
    }
    return {
      verificationRequired: true,
      email: cleanEmail,
      name: cleanName,
    };
  } catch (error) {
    throw new Error(formatFirebaseError(error, 'Could not create your account.'));
  }
}

export async function resendVerificationEmail({ email, password }) {
  ensureFirebase();
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !password) {
    throw new Error('Enter your email and password above to resend the verification email.');
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
    try {
      if (credential.user.emailVerified) {
        return { alreadyVerified: true, email: cleanEmail };
      }
      await sendEmailVerification(credential.user);
      return { sent: true, email: cleanEmail };
    } finally {
      await signOut(auth).catch(() => {});
    }
  } catch (error) {
    throw new Error(formatFirebaseError(error, 'Could not resend verification email.'));
  }
}

export async function signOutUser() {
  if (!firebaseReady || !auth) return;
  await signOut(auth);
}

// ===========================================================================
// Bookmarks (users/{uid}.bookmarks)
// ===========================================================================
export async function toggleBookmark(uid, storyId, currentBookmarks = []) {
  ensureFirebase();
  if (!uid || !storyId || !/^[a-zA-Z0-9_-]{1,100}$/.test(storyId)) {
    throw new Error('Could not save that story. Please refresh the page and try again.');
  }
  const set = new Set(currentBookmarks);
  const saved = !set.has(storyId);
  if (saved) {
    if (set.size >= 1000) {
      throw new Error('Your saved collection has reached the 1,000 story limit.');
    }
    set.add(storyId);
  } else {
    set.delete(storyId);
  }
  const next = [...set];
  try {
    await updateDoc(doc(db, 'users', uid), {
      bookmarks: next,
      lastActiveAt: serverTimestamp(),
    });
    return { bookmarks: next, saved };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not update your saved collection.', {
        permission: 'Please sign in with a verified account to save stories.',
      })
    );
  }
}

// ===========================================================================
// Community Myths (myths/{mythId})
// ===========================================================================
export async function listApprovedMyths() {
  if (!firebaseReady || !db) return [];
  const col = collection(db, 'myths');
  try {
    const snap = await getDocs(
      query(col, where('status', '==', 'approved'), orderBy('createdAt', 'desc'))
    );
    return snap.docs.map(serializeMyth);
  } catch (error) {
    if (error?.code === 'failed-precondition') {
      const snap = await getDocs(query(col, where('status', '==', 'approved')));
      return sortByCreatedDesc(snap.docs.map(serializeMyth));
    }
    throw new Error(formatFirebaseError(error, 'Could not load community stories.'));
  }
}

export async function listMySubmissions(uid) {
  ensureFirebase();
  const col = collection(db, 'myths');
  const applyPrune = (myth) => {
    const pruned = pruneExpiredModerationReasons(myth);
    return pruned.changed
      ? { ...myth, reviewNote: pruned.reviewNote, feedbackHistory: pruned.feedbackHistory }
      : myth;
  };
  try {
    const snap = await getDocs(
      query(col, where('ownerId', '==', uid), orderBy('createdAt', 'desc'))
    );
    return snap.docs.map(serializeMyth).map(applyPrune);
  } catch (error) {
    if (error?.code === 'failed-precondition') {
      const snap = await getDocs(query(col, where('ownerId', '==', uid)));
      return sortByCreatedDesc(snap.docs.map(serializeMyth).map(applyPrune));
    }
    throw new Error(
      formatFirebaseError(error, 'Could not load your submissions.', {
        permission: 'Please sign in with a verified account to view your submissions.',
      })
    );
  }
}

export async function submitMyth(user, data) {
  ensureFirebase();
  if (!user || user.isAnonymous || !['user', 'admin'].includes(user.role)) {
    throw new Error('Sign in as an Explorer or Administrator to share a myth.');
  }
  const payload = validateMythInput(data);
  try {
    const ref = await addDoc(collection(db, 'myths'), {
      ...payload,
      ownerId: user.uid,
      status: 'pending',
      reviewNote: '',
      feedbackHistory: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: ref.id, ...payload, ownerId: user.uid, status: 'pending' };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not submit your myth.', {
        permission:
          'Please sign in with a verified account to share a story, and check that all required fields are filled out.',
      })
    );
  }
}

export function canEditSubmission(myth) {
  return Boolean(myth && ['pending', 'needs_revision', 'rejected'].includes(myth.status));
}

export function canOwnerDeleteSubmission(myth, user) {
  return Boolean(
    myth &&
      user &&
      !user.isAnonymous &&
      user.uid &&
      myth.ownerId === user.uid &&
      normalizeMythStatus(myth.status) === 'rejected'
  );
}

export function findUnseenRejections(myths = [], seenMap = {}) {
  if (!Array.isArray(myths)) return [];
  return myths.filter((myth) => {
    if (!myth || myth.status !== 'rejected') return false;
    if (myth.reasonSeenAt) return false;
    const stamp = myth.reviewedAt || myth.updatedAt || myth.createdAt || 'rejected';
    return seenMap?.[myth.id] !== stamp;
  });
}

export function hasSubmissionChanges(original, updated) {
  if (!original || !updated) return true;
  const textKeys = ['title', 'author', 'region', 'story', 'source', 'imageUrl'];
  for (const key of textKeys) {
    if (String(original[key] || '').trim() !== String(updated[key] || '').trim()) {
      return true;
    }
  }
  const origType = original.type === 'sea' ? 'sea' : 'land';
  const nextType = updated.type === 'sea' ? 'sea' : 'land';
  if (origType !== nextType) return true;

  const origLat = Number(original.lat);
  const nextLat = Number(updated.lat);
  const origLng = Number(original.lng);
  const nextLng = Number(updated.lng);
  if (
    Number.isFinite(origLat) &&
    Number.isFinite(nextLat) &&
    Math.abs(origLat - nextLat) > 1e-4
  ) {
    return true;
  }
  if (
    Number.isFinite(origLng) &&
    Number.isFinite(nextLng) &&
    Math.abs(origLng - nextLng) > 1e-4
  ) {
    return true;
  }
  return false;
}

export function subscribeMySubmissions(uid, onUpdate, onError) {
  if (!firebaseReady || !db || !uid) {
    onUpdate?.([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'myths'), where('ownerId', '==', uid)),
    (snap) => {
      const myths = sortByCreatedDesc(snap.docs.map(serializeMyth)).map((myth) => {
        const pruned = pruneExpiredModerationReasons(myth);
        return pruned.changed
          ? { ...myth, reviewNote: pruned.reviewNote, feedbackHistory: pruned.feedbackHistory }
          : myth;
      });
      onUpdate?.(myths);
    },
    (error) => {
      onError?.(
        formatFirebaseError(error, 'Could not load your submissions.', {
          permission: 'Please sign in with a verified account to view your submissions.',
        })
      );
    }
  );
}

export async function deleteOwnRejectedSubmission(mythId, myth, user) {
  if (!canOwnerDeleteSubmission(myth, user)) {
    throw new Error('You can only permanently delete your own rejected submissions.');
  }
  ensureFirebase();
  try {
    await deleteDoc(doc(db, 'myths', mythId));
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not delete your submission.', {
        permission: 'Only the author can permanently delete a rejected submission.',
      })
    );
  }
}

export async function resubmitMyth(mythId, user, data) {
  ensureFirebase();
  if (!user || user.isAnonymous || !['user', 'admin'].includes(user.role)) {
    throw new Error('Sign in to edit and resubmit your story.');
  }
  const payload = validateMythInput(data);
  try {
    await updateDoc(doc(db, 'myths', mythId), {
      ...payload,
      status: 'pending',
      updatedAt: serverTimestamp(),
    });
    return { id: mythId, ...payload, status: 'pending' };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not update your story.', {
        permission: 'Only the original author can edit this story before it is approved.',
      })
    );
  }
}

// ===========================================================================
// Admin Moderation & Account Directory
// ===========================================================================
export async function listAllMythsForAdmin() {
  ensureFirebase();
  try {
    const snap = await getDocs(query(collection(db, 'myths'), orderBy('createdAt', 'desc')));
    const rawMyths = snap.docs.map(serializeMyth);
    return await purgeExpiredModerationReasonsForAdmin(rawMyths);
  } catch (error) {
    if (error?.code === 'failed-precondition') {
      const snap = await getDocs(collection(db, 'myths'));
      const rawMyths = sortByCreatedDesc(snap.docs.map(serializeMyth));
      return await purgeExpiredModerationReasonsForAdmin(rawMyths);
    }
    throw new Error(
      formatFirebaseError(error, 'Could not load submissions.', {
        permission: 'Only Administrators can perform this action.',
      })
    );
  }
}

export function canRemoveSubmission(myth) {
  return Boolean(
    myth && ['approved', 'rejected', 'removed'].includes(normalizeMythStatus(myth.status))
  );
}

export function requiresModerationReason(status) {
  return status === 'rejected' || status === 'removed';
}

export function getModerationEntryExpiryMs(entry, mythStatus = '') {
  const entryStatus = entry?.status === 'needs_revision' ? 'rejected' : entry?.status;
  if (!entry || (entryStatus !== 'rejected' && entryStatus !== 'removed')) {
    return null;
  }
  const normalizedMythStatus = normalizeMythStatus(mythStatus);
  const anchor =
    entry.seenByOwnerAt ||
    (['approved', 'pending'].includes(normalizedMythStatus) ? entry.createdAt : '');
  if (!anchor) return null;
  const startMs = Date.parse(anchor);
  return Number.isFinite(startMs) ? startMs + REASON_EXPIRY_MS : null;
}

export function isModerationEntryExpired(entry, mythStatus = '', nowMs = Date.now()) {
  const expiresAt = getModerationEntryExpiryMs(entry, mythStatus);
  return expiresAt !== null && nowMs >= expiresAt;
}

export function pruneExpiredModerationReasons(myth, nowMs = Date.now()) {
  const history = Array.isArray(myth?.feedbackHistory) ? myth.feedbackHistory : [];
  const keptHistory = history.filter((entry) => !isModerationEntryExpired(entry, myth?.status, nowMs));
  let changed = keptHistory.length !== history.length;
  let nextReviewNote = String(myth?.reviewNote || '');

  if (changed) {
    let latestNote = '';
    for (let i = keptHistory.length - 1; i >= 0; i--) {
      const candidate = String(keptHistory[i]?.note || '').trim();
      if (candidate) {
        latestNote = candidate;
        break;
      }
    }
    nextReviewNote = latestNote;
  } else if (
    history.length === 0 &&
    ['rejected', 'removed'].includes(myth?.status) &&
    nextReviewNote &&
    myth?.reasonSeenAt
  ) {
    const seenMs = Date.parse(myth.reasonSeenAt);
    if (Number.isFinite(seenMs) && nowMs >= seenMs + REASON_EXPIRY_MS) {
      nextReviewNote = '';
      changed = true;
    }
  }

  return {
    changed,
    reviewNote: nextReviewNote,
    feedbackHistory: keptHistory,
  };
}

export function formatRemainingReasonTime(expiresAtMs, nowMs = Date.now()) {
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    return 'Expiring soon';
  }
  const totalMinutes = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export async function markSubmissionReasonsSeen(myths = [], user) {
  if (!firebaseReady || !db || !user?.uid || user.isAnonymous || !Array.isArray(myths)) {
    return;
  }
  const targets = myths.filter((myth) => {
    if (!myth || myth.ownerId !== user.uid) return false;
    if (!['rejected', 'removed'].includes(myth.status)) return false;
    if (!myth.reasonSeenAt) return true;
    return Array.isArray(myth.feedbackHistory)
      ? myth.feedbackHistory.some(
          (entry) =>
            (entry?.status === 'rejected' || entry?.status === 'removed') && !entry.seenByOwnerAt
        )
      : false;
  });
  if (targets.length === 0) return;

  const nowIso = new Date().toISOString();
  await Promise.allSettled(
    targets.map((myth) => {
      const history = Array.isArray(myth.feedbackHistory) ? myth.feedbackHistory : [];
      const updatedHistory = history.map((entry) =>
        entry?.status === 'rejected' || entry?.status === 'removed'
          ? { ...entry, seenByOwnerAt: entry.seenByOwnerAt || nowIso }
          : entry
      );
      return updateDoc(doc(db, 'myths', myth.id), {
        reasonSeenAt: myth.reasonSeenAt || nowIso,
        feedbackHistory: updatedHistory,
        updatedAt: serverTimestamp(),
      });
    })
  );
}

export async function purgeExpiredModerationReasonsForAdmin(myths = [], nowMs = Date.now()) {
  if (!Array.isArray(myths)) return [];
  const updates = [];
  const nextList = myths.map((myth) => {
    const pruned = pruneExpiredModerationReasons(myth, nowMs);
    if (!pruned.changed) return myth;
    if (firebaseReady && db && myth?.id) {
      updates.push(
        updateDoc(doc(db, 'myths', myth.id), {
          reviewNote: pruned.reviewNote,
          feedbackHistory: pruned.feedbackHistory,
          updatedAt: serverTimestamp(),
        })
      );
    }
    return {
      ...myth,
      reviewNote: pruned.reviewNote,
      feedbackHistory: pruned.feedbackHistory,
    };
  });
  if (updates.length > 0) {
    await Promise.allSettled(updates);
  }
  return nextList;
}

export async function reviewMyth({ mythId, status, reviewNote = '', adminUser }) {
  ensureFirebase();
  if (!VALID_MYTH_STATUSES.has(status)) {
    throw new Error('Please choose a valid moderation decision.');
  }

  if (status === 'approved') {
    try {
      await updateDoc(doc(db, 'myths', mythId), {
        status: 'approved',
        reviewNote: '',
        reasonSeenAt: '',
        reviewedBy: adminUser?.uid || '',
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { status: 'approved', note: '' };
    } catch (error) {
      throw new Error(
        formatFirebaseError(error, 'Could not save moderation decision.', {
          permission: 'Only Administrators can perform this action.',
        })
      );
    }
  }

  const cleanNote = String(reviewNote || '').trim();
  if (requiresModerationReason(status) && !cleanNote) {
    if (status === 'rejected') {
      throw new Error('Please provide a reason explaining why this submission was rejected.');
    }
    throw new Error('Please provide a reason explaining why this published submission is being removed.');
  }
  if (cleanNote.length > 500) {
    throw new Error('Review note must be 500 characters or fewer.');
  }
  const historyEntry = {
    status,
    note: cleanNote,
    reviewerName: adminUser?.name || 'Administrator',
    reviewerRole: 'admin',
    createdAt: new Date().toISOString(),
    seenByOwnerAt: '',
  };
  const payload = {
    status,
    reviewNote: cleanNote,
    feedbackHistory: arrayUnion(historyEntry),
    reviewedBy: adminUser?.uid || '',
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (status === 'rejected' || status === 'removed') {
    payload.reasonSeenAt = '';
  }
  try {
    await updateDoc(doc(db, 'myths', mythId), payload);
    return historyEntry;
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not save moderation decision.', {
        permission: 'Only Administrators can perform this action.',
      })
    );
  }
}

export async function deleteMyth(mythId, myth = null) {
  if (myth && !['rejected', 'removed'].includes(normalizeMythStatus(myth.status))) {
    throw new Error('Only rejected or removed submissions can be permanently deleted.');
  }
  ensureFirebase();
  try {
    await deleteDoc(doc(db, 'myths', mythId));
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not delete submission.', {
        permission: 'Only Administrators can perform this action.',
      })
    );
  }
}

export function filterAccountsByRole(accounts = [], roleFilter = 'all') {
  if (!Array.isArray(accounts)) return [];
  if (roleFilter === 'admin') return accounts.filter((a) => a.role === 'admin');
  if (roleFilter === 'explorer') return accounts.filter((a) => a.role !== 'admin');
  return accounts;
}

export async function listAccountsForAdmin(myths = []) {
  ensureFirebase();
  try {
    const snap = await getDocs(collection(db, 'users'));
    const counts = new Map();
    for (const myth of myths) {
      if (myth.ownerId) counts.set(myth.ownerId, (counts.get(myth.ownerId) || 0) + 1);
    }
    return snap.docs
      .map((docSnap) => {
        const data = docSnap.data() || {};
        return {
          uid: docSnap.id,
          name: data.name || 'Explorer',
          email: data.email || '',
          role: data.role === 'admin' ? 'admin' : data.role === 'guest' ? 'guest' : 'user',
          submissions: counts.get(docSnap.id) || 0,
          createdAt: toIso(data.createdAt),
          lastActiveAt: toIso(data.lastActiveAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not load account directory.', {
        permission: 'Only Administrators can perform this action.',
      })
    );
  }
}

export async function deleteAccountProfile(uid, currentAdminUid) {
  ensureFirebase();
  if (uid === currentAdminUid) {
    throw new Error('Your signed-in administrator account cannot be removed.');
  }
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not remove account profile.', {
        permission: 'Only Administrators can perform this action.',
      })
    );
  }
}

// ===========================================================================
// Per-Creature Community Discussion Threads (stories/{storyId}/comments)
// ===========================================================================
export async function getStoryCommentCount(storyId) {
  if (!firebaseReady || !db || !storyId) return 0;
  try {
    const agg = await getCountFromServer(collection(db, 'stories', storyId, 'comments'));
    return agg.data().count || 0;
  } catch {
    return 0;
  }
}

export function buildReplyTree(rootId, flatReplies = []) {
  const sorted = sortByCreatedAsc(flatReplies);
  const byId = new Set(sorted.map((r) => r.id));
  const childrenByParent = {};

  for (const reply of sorted) {
    const parentExists = reply.parentId === rootId || byId.has(reply.parentId);
    const bucketKey = parentExists ? reply.parentId : rootId;
    const node = parentExists ? reply : { ...reply, parentDeleted: true };
    if (!childrenByParent[bucketKey]) childrenByParent[bucketKey] = [];
    childrenByParent[bucketKey].push(node);
  }

  return { childrenByParent, totalReplies: sorted.length };
}

export async function listStoryComments(storyId, { pageSize = 20, cursor = null } = {}) {
  if (!firebaseReady || !db || !storyId) {
    return { comments: [], repliesByRoot: {}, nextCursor: null, hasMore: false };
  }
  const commentsCol = collection(db, 'stories', storyId, 'comments');
  try {
    const constraints = [
      where('parentId', '==', null),
      orderBy('pinned', 'desc'),
      orderBy('createdAt', 'desc'),
      limit(pageSize + 1),
    ];
    if (cursor) constraints.splice(3, 0, startAfter(cursor));

    const snap = await getDocs(query(commentsCol, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const comments = pageDocs.map(serializeComment);
    const nextCursor = hasMore ? pageDocs[pageDocs.length - 1] : null;

    const repliesByRoot = {};
    const parentIds = comments.map((c) => c.id);
    if (parentIds.length > 0) {
      // Query both rootId (all nested depths) and legacy parentId (older 1-level replies).
      const fetchRepliesForField = async (field) => {
        try {
          return await getDocs(
            query(commentsCol, where(field, 'in', parentIds), orderBy('createdAt', 'asc'))
          );
        } catch (replyError) {
          if (replyError?.code === 'failed-precondition') {
            return await getDocs(query(commentsCol, where(field, 'in', parentIds)));
          }
          throw replyError;
        }
      };

      const [rootSnap, legacySnap] = await Promise.all([
        fetchRepliesForField('rootId'),
        fetchRepliesForField('parentId'),
      ]);

      const mergedById = new Map();
      for (const rDoc of [...rootSnap.docs, ...legacySnap.docs]) {
        if (!mergedById.has(rDoc.id)) {
          mergedById.set(rDoc.id, serializeComment(rDoc));
        }
      }

      for (const reply of sortByCreatedAsc([...mergedById.values()])) {
        const rootKey = reply.rootId || reply.parentId;
        if (!rootKey) continue;
        if (!repliesByRoot[rootKey]) repliesByRoot[rootKey] = [];
        repliesByRoot[rootKey].push(reply);
      }
    }

    return { comments, repliesByRoot, nextCursor, hasMore };
  } catch (error) {
    if (error?.code === 'failed-precondition') {
      // Fallback if composite indexes are still deploying on a fresh project.
      const allSnap = await getDocs(commentsCol);
      const all = allSnap.docs.map(serializeComment);
      const byId = new Map(all.map((item) => [item.id, item]));
      const resolveRootId = (item) => {
        if (item.rootId && byId.has(item.rootId)) return item.rootId;
        let current = item;
        const visited = new Set([current.id]);
        while (current.parentId && byId.has(current.parentId) && !visited.has(current.parentId)) {
          visited.add(current.parentId);
          current = byId.get(current.parentId);
        }
        return !current.parentId ? current.id : item.rootId || item.parentId;
      };

      const top = all
        .filter((c) => !c.parentId)
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
      const offset = typeof cursor === 'number' ? cursor : 0;
      const slice = top.slice(offset, offset + pageSize);
      const sliceIds = new Set(slice.map((c) => c.id));
      const repliesByRoot = {};
      for (const item of sortByCreatedAsc(all.filter((c) => c.parentId))) {
        const rootKey = resolveRootId(item);
        if (!sliceIds.has(rootKey)) continue;
        if (!repliesByRoot[rootKey]) repliesByRoot[rootKey] = [];
        repliesByRoot[rootKey].push({ ...item, rootId: rootKey });
      }
      return {
        comments: slice,
        repliesByRoot,
        nextCursor: offset + pageSize < top.length ? offset + pageSize : null,
        hasMore: offset + pageSize < top.length,
      };
    }
    throw new Error(formatFirebaseError(error, 'Could not load discussion comments.'));
  }
}

export function canParticipateInDiscussion(user) {
  return Boolean(user?.uid && !user.isAnonymous && ['user', 'admin'].includes(user.role));
}

export async function createComment({
  storyId,
  parentId = null,
  rootId = null,
  replyToName = '',
  user,
  authorName,
  body,
}) {
  ensureFirebase();
  if (!canParticipateInDiscussion(user)) {
    throw new Error('Sign in as an Explorer or Administrator to post in the discussion.');
  }
  const cleanBody = String(body || '').trim();
  if (cleanBody.length < 1 || cleanBody.length > 1000) {
    throw new Error('Comment must be between 1 and 1,000 characters.');
  }
  const resolvedName = String(user.name || authorName || 'Explorer').trim().slice(0, 40);
  if (resolvedName.length < 2) {
    throw new Error('Display name must be at least 2 characters.');
  }
  const resolvedParentId = parentId || null;
  const resolvedRootId = resolvedParentId ? rootId || resolvedParentId : null;
  const cleanReplyToName = resolvedParentId ? String(replyToName || '').trim().slice(0, 40) : '';
  const authorRole = user.role === 'admin' ? 'admin' : 'user';
  try {
    const ref = await addDoc(collection(db, 'stories', storyId, 'comments'), {
      storyId,
      parentId: resolvedParentId,
      rootId: resolvedRootId,
      replyToName: cleanReplyToName,
      authorUid: user.uid,
      authorName: resolvedName,
      authorRole,
      body: cleanBody,
      pinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date().toISOString();
    return {
      id: ref.id,
      storyId,
      parentId: resolvedParentId,
      rootId: resolvedRootId,
      replyToName: cleanReplyToName,
      authorUid: user.uid,
      authorName: resolvedName,
      authorRole,
      body: cleanBody,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not post your comment.', {
        permission: 'Please sign in with a verified Explorer or Administrator account to post a comment.',
      })
    );
  }
}

export async function updateComment({ storyId, commentId, body }) {
  ensureFirebase();
  const cleanBody = String(body || '').trim();
  if (cleanBody.length < 1 || cleanBody.length > 1000) {
    throw new Error('Comment must be between 1 and 1,000 characters.');
  }
  try {
    await updateDoc(doc(db, 'stories', storyId, 'comments', commentId), {
      body: cleanBody,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not update your comment.', {
        permission: 'You can only edit or delete your own comments.',
      })
    );
  }
}

export async function togglePinComment({ storyId, commentId, pinned }) {
  ensureFirebase();
  try {
    await updateDoc(doc(db, 'stories', storyId, 'comments', commentId), {
      pinned: Boolean(pinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not update pin state.', {
        permission: 'Only Administrators can pin or unpin comments.',
      })
    );
  }
}

export async function deleteComment({ storyId, commentId, isTopLevel = false }) {
  ensureFirebase();
  const commentsCol = collection(db, 'stories', storyId, 'comments');
  try {
    if (isTopLevel) {
      const [rootSnap, legacySnap] = await Promise.all([
        getDocs(query(commentsCol, where('rootId', '==', commentId))),
        getDocs(query(commentsCol, where('parentId', '==', commentId))),
      ]);
      const seen = new Set([commentId]);
      const descendantRefs = [];
      for (const child of [...rootSnap.docs, ...legacySnap.docs]) {
        if (!seen.has(child.id)) {
          seen.add(child.id);
          descendantRefs.push(child.ref);
        }
      }

      // Delete descendants first and the main thread comment last so Firestore
      // root-author checks remain valid throughout every chunked batch.
      const refsInDeleteOrder = [...descendantRefs, doc(commentsCol, commentId)];
      const BATCH_LIMIT = 450;
      for (let i = 0; i < refsInDeleteOrder.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        for (const ref of refsInDeleteOrder.slice(i, i + BATCH_LIMIT)) {
          batch.delete(ref);
        }
        await batch.commit();
      }
      return { deletedCount: refsInDeleteOrder.length };
    }

    await deleteDoc(doc(commentsCol, commentId));
    return { deletedCount: 1 };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not delete comment.', {
        permission: 'You can only edit or delete your own comments.',
      })
    );
  }
}

// ===========================================================================
// Published Myth Reviews & Feedback (stories/{storyId}/reviews/{authorUid})
// ===========================================================================
export async function listStoryReviews(storyId) {
  if (!firebaseReady || !db || !storyId) {
    return { reviews: [], average: 0, count: 0 };
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'stories', storyId, 'reviews'), orderBy('createdAt', 'desc'))
    );
    const reviews = snap.docs.map(serializeReview);
    return summarizeReviews(reviews);
  } catch (error) {
    if (error?.code === 'failed-precondition') {
      const snap = await getDocs(collection(db, 'stories', storyId, 'reviews'));
      return summarizeReviews(sortByCreatedDesc(snap.docs.map(serializeReview)));
    }
    throw new Error(formatFirebaseError(error, 'Could not load reviews.'));
  }
}

export function summarizeReviews(reviews) {
  const count = reviews.length;
  const total = reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0);
  const average = count > 0 ? Math.round((total / count) * 10) / 10 : 0;
  return { reviews, average, count };
}

export async function saveReview({ storyId, user, rating, category, feedback, existingReview }) {
  ensureFirebase();
  if (!user || user.isAnonymous || !['user', 'admin'].includes(user.role)) {
    throw new Error('Sign in as an Explorer or Administrator to submit a review.');
  }
  const intRating = Number(rating);
  if (!Number.isInteger(intRating) || intRating < 1 || intRating > 5) {
    throw new Error('Select a star rating from 1 to 5.');
  }
  if (!VALID_REVIEW_CATEGORIES.has(category)) {
    throw new Error('Choose a valid feedback category.');
  }
  const cleanFeedback = String(feedback || '').trim();
  if (cleanFeedback.length < 5 || cleanFeedback.length > 1000) {
    throw new Error('Feedback must be between 5 and 1,000 characters.');
  }

  const ref = doc(db, 'stories', storyId, 'reviews', user.uid);
  const authorRole = user.role === 'admin' ? 'admin' : 'user';
  const authorName = (user.name || 'Explorer').slice(0, 80);

  try {
    if (existingReview) {
      await updateDoc(ref, {
        rating: intRating,
        category,
        feedback: cleanFeedback,
        authorName,
        updatedAt: serverTimestamp(),
      });
      return {
        ...existingReview,
        rating: intRating,
        category,
        feedback: cleanFeedback,
        authorName,
        updatedAt: new Date().toISOString(),
      };
    }

    await setDoc(ref, {
      storyId,
      authorUid: user.uid,
      authorName,
      authorRole,
      rating: intRating,
      category,
      feedback: cleanFeedback,
      highlighted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date().toISOString();
    return {
      id: user.uid,
      storyId,
      authorUid: user.uid,
      authorName,
      authorRole,
      rating: intRating,
      category,
      feedback: cleanFeedback,
      highlighted: false,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not save your review.', {
        permission: 'Please sign in with a verified account to leave a review.',
      })
    );
  }
}

export async function deleteReview({ storyId, reviewUid }) {
  ensureFirebase();
  try {
    await deleteDoc(doc(db, 'stories', storyId, 'reviews', reviewUid));
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not delete review.', {
        permission: 'You can only delete your own review.',
      })
    );
  }
}

export async function toggleHighlightReview({ storyId, reviewUid, highlighted }) {
  ensureFirebase();
  try {
    await updateDoc(doc(db, 'stories', storyId, 'reviews', reviewUid), {
      highlighted: Boolean(highlighted),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    throw new Error(
      formatFirebaseError(error, 'Could not update highlight status.', {
        permission: 'Only Administrators can highlight reviews.',
      })
    );
  }
}
