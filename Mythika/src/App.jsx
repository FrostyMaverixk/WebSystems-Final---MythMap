import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminDashboardModal } from './components/AdminDashboardModal.jsx';
import { AppHeader } from './components/AppHeader.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { useConfirm } from './components/ConfirmModal.jsx';
import { DiscoverySidebar } from './components/DiscoverySidebar.jsx';
import { EncounterModal } from './components/EncounterModal.jsx';
import { HelpModal } from './components/HelpModal.jsx';
import { MapCanvas } from './components/MapCanvas.jsx';
import { MythFormModal } from './components/MythFormModal.jsx';
import { StoryReader } from './components/StoryReader.jsx';
import { SubmissionsModal } from './components/SubmissionsModal.jsx';
import { Toast } from './components/Toast.jsx';
import { CREATURES, GALLERY_URL, hydrateCreaturesWithGallery } from './engine/config.js';
import {
  findUnseenRejections,
  firebaseReady,
  listApprovedMyths,
  markSubmissionReasonsSeen,
  registerExplorer,
  resendVerificationEmail,
  resubmitMyth,
  signInAsGuest,
  signInWithEmail,
  signOutUser,
  submitMyth,
  subscribeAuth,
  subscribeMySubmissions,
  toggleBookmark,
} from './services/api.js';
import { getLunarPhase } from './services/externalApis.js';
import { kindLabel } from './utils/format.js';

function initialHighQuality() {
  try {
    const saved = localStorage.getItem('myths-map-quality');
    if (saved === 'high') return true;
    if (saved === 'low') return false;
  } catch {
    // Optional preference
  }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function readSeenRejections(uid) {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`mythika-seen-rejections-${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSeenRejections(uid, seenMap) {
  if (!uid) return;
  try {
    localStorage.setItem(`mythika-seen-rejections-${uid}`, JSON.stringify(seenMap));
  } catch {
    // Optional preference
  }
}

export default function App() {
  const confirm = useConfirm();
  const mapRef = useRef(null);
  const toastTimerRef = useRef(null);
  const authBusyRef = useRef(false);
  const guestAutoAttemptedRef = useRef(false);

  // Built-in gallery manifest (dynamically baked via scripts/bake-gallery.mjs)
  const [gallery, setGallery] = useState(null);

  // Auth & session
  const [user, setUser] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('signin');
  const [authPromptMessage, setAuthPromptMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Stories & filters
  const [communityMyths, setCommunityMyths] = useState([]);
  const [mySubmissions, setMySubmissions] = useState([]);
  const [seenRejections, setSeenRejections] = useState({});
  const [dataError, setDataError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [saveBusy, setSaveBusy] = useState(false);

  // Map & visual state
  const [highQuality, setHighQuality] = useState(initialHighQuality);
  const [mapReady, setMapReady] = useState(false);
  const [placingPin, setPlacingPin] = useState(false);
  const [statusOverride, setStatusOverride] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeWeather, setActiveWeather] = useState(null);
  const [activeMarine, setActiveMarine] = useState(null);

  // Modals & 3D Encounter
  const [encounterStory, setEncounterStory] = useState(null);
  const [mythFormState, setMythFormState] = useState({ open: false, location: null, editingMyth: null });
  const [submissionsOpen, setSubmissionsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const showToast = useCallback((message) => {
    clearTimeout(toastTimerRef.current);
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => setToastMessage(''), 6000);
  }, []);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 1. Fetch dynamic built-in gallery manifest on startup
  useEffect(() => {
    let active = true;
    fetch(GALLERY_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((manifest) => {
        if (active && manifest) setGallery(manifest);
      })
      .catch(() => {
        // Fallback: built-in stories still render gracefully without gallery metadata.
      });
    return () => {
      active = false;
    };
  }, []);

  const builtinCreatures = useMemo(
    () => hydrateCreaturesWithGallery(CREATURES, gallery),
    [gallery]
  );
  const communityMarker = gallery?.communityMarker || '';

  // 2. Subscribe to Auth state (Firebase Auth) and auto-enter Guest mode when unauthenticated
  useEffect(() => {
    if (!firebaseReady) {
      return undefined;
    }
    let active = true;
    const unsubscribe = subscribeAuth((nextUser) => {
      if (!active) return;
      setUser(nextUser);
      if (nextUser) {
        if (!nextUser.isAnonymous) {
          guestAutoAttemptedRef.current = false;
          if (!authBusyRef.current) {
            setAuthModalOpen(false);
            setAuthPromptMessage('');
          }
        }
      } else {
        setSavedOnly(false);
        setPlacingPin(false);
        setStatusOverride('');
        setSubmissionsOpen(false);
        setAdminOpen(false);
        setMythFormState({ open: false, location: null, editingMyth: null });
        if (!guestAutoAttemptedRef.current && !authBusyRef.current) {
          guestAutoAttemptedRef.current = true;
          signInAsGuest().catch((err) => {
            console.warn('Automatic guest sign-in unavailable:', err?.message || err);
          });
        }
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // 3. Load approved community myths
  const refreshCommunityMyths = useCallback(async () => {
    if (!firebaseReady) return;
    try {
      const approved = await listApprovedMyths();
      setCommunityMyths(approved);
      setDataError('');
    } catch (err) {
      setDataError(err?.message || 'Could not load community stories.');
      showToast(err?.message || 'Could not load community stories.');
    }
  }, [showToast]);

  useEffect(() => {
    refreshCommunityMyths();
  }, [refreshCommunityMyths]);

  const canWrite = Boolean(user && !user.isAnonymous && ['user', 'admin'].includes(user.role));
  const bookmarksSet = useMemo(() => new Set(user?.bookmarks || []), [user?.bookmarks]);

  useEffect(() => {
    if (!firebaseReady || !canWrite || !user?.uid) {
      setMySubmissions([]);
      setSeenRejections({});
      return undefined;
    }
    setSeenRejections(readSeenRejections(user.uid));
    const unsubscribe = subscribeMySubmissions(
      user.uid,
      (list) => setMySubmissions(list),
      () => {}
    );
    return () => unsubscribe();
  }, [canWrite, user?.uid]);

  const rejectedSubmissions = useMemo(
    () => mySubmissions.filter((myth) => myth.status === 'rejected'),
    [mySubmissions]
  );

  const unseenRejections = useMemo(
    () => findUnseenRejections(mySubmissions, seenRejections),
    [mySubmissions, seenRejections]
  );

  const markRejectionsSeen = useCallback(
    (items) => {
      if (!user?.uid || !Array.isArray(items) || items.length === 0) return;
      setSeenRejections((prev) => {
        const next = { ...prev };
        for (const myth of items) {
          if (!myth?.id) continue;
          next[myth.id] = myth.reviewedAt || myth.updatedAt || myth.createdAt || 'rejected';
        }
        writeSeenRejections(user.uid, next);
        return next;
      });
      markSubmissionReasonsSeen(items, user).catch(() => {});
    },
    [user]
  );

  const handleOpenSubmissions = useCallback(() => {
    markRejectionsSeen(rejectedSubmissions);
    setSubmissionsOpen(true);
  }, [markRejectionsSeen, rejectedSubmissions]);

  const allStories = useMemo(
    () => [
      ...builtinCreatures,
      ...communityMyths.map((myth) => ({ ...myth, name: myth.title, community: true })),
    ],
    [builtinCreatures, communityMyths]
  );

  const filteredStories = useMemo(() => {
    const search = searchQuery.trim().toLocaleLowerCase();
    return allStories.filter((myth) => {
      if (typeFilter === 'community') {
        if (!myth.community) return false;
      } else if (typeFilter !== 'all' && myth.type !== typeFilter) {
        return false;
      }
      if (canWrite && savedOnly && !bookmarksSet.has(myth.id)) return false;
      if (!search) return true;
      return [myth.title, myth.story, myth.author, myth.region || '', kindLabel(myth)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(search);
    });
  }, [allStories, searchQuery, typeFilter, savedOnly, canWrite, bookmarksSet]);

  const filteredIds = useMemo(() => filteredStories.map((s) => s.id), [filteredStories]);

  const selectedStory = useMemo(
    () => (selectedId ? allStories.find((s) => s.id === selectedId) || null : null),
    [selectedId, allStories]
  );

  // Focus the map after React mounts #details-panel so readerPadding() measures its real rect.
  useEffect(() => {
    if (!selectedStory) return undefined;
    const rafId = requestAnimationFrame(() => {
      mapRef.current?.focusOn(selectedStory.lat, selectedStory.lng);
    });
    return () => cancelAnimationFrame(rafId);
  }, [selectedStory?.id]);

  // Global Escape handler when no modal/encounter is open
  const anyModalOpen =
    authModalOpen || mythFormState.open || submissionsOpen || adminOpen || helpOpen || Boolean(encounterStory);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || anyModalOpen || document.querySelector('[aria-modal="true"]')) {
        return;
      }
      if (placingPin) {
        setPlacingPin(false);
        setStatusOverride('');
      } else if (selectedId) {
        setSelectedId(null);
      } else if (window.innerWidth <= 760) {
        setSidebarOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, placingPin, selectedId]);

  // Handlers
  const handleToggleQuality = useCallback(() => {
    setHighQuality((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('myths-map-quality', next ? 'high' : 'low');
      } catch {
        // Optional preference
      }
      return next;
    });
  }, []);

  const handleSelectStory = useCallback(
    (story) => {
      if (story.id === selectedId) {
        mapRef.current?.focusOn(story.lat, story.lng);
      } else {
        setSelectedId(story.id);
      }
      if (window.innerWidth <= 760) setSidebarOpen(false);
    },
    [selectedId]
  );

  const handleMapSelectStory = useCallback(
    (story) => {
      if (story.id === selectedId) {
        mapRef.current?.focusOn(story.lat, story.lng);
      } else {
        setSelectedId(story.id);
      }
    },
    [selectedId]
  );

  const handleResetMap = useCallback(() => {
    setPlacingPin(false);
    setStatusOverride('');
    setSelectedId(null);
    mapRef.current?.fitCameraToWorld();
  }, []);

  const handleRequireAuth = useCallback((message = '', mode = 'signin') => {
    setAuthPromptMessage(message);
    setAuthModalMode(mode === 'register' ? 'register' : 'signin');
    setAuthModalOpen(true);
  }, []);

  const handleCloseAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthPromptMessage('');
    if (firebaseReady && !user && !authBusyRef.current) {
      signInAsGuest().catch(() => {});
    }
  }, [user]);

  const handleSignIn = async (payload) => {
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const profile = await signInWithEmail(payload);
      guestAutoAttemptedRef.current = false;
      setUser(profile);
      setAuthModalOpen(false);
      setAuthPromptMessage('');
      showToast(`Welcome, ${profile.name}. Your journey starts here.`);
      refreshCommunityMyths();
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleRegister = async (payload) => {
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const result = await registerExplorer(payload);
      if (result?.verificationRequired) {
        showToast(
          `Verification email sent to ${result.email}. Check your inbox (and spam) before signing in.`
        );
        return result;
      }
      guestAutoAttemptedRef.current = false;
      setUser(result);
      setAuthModalOpen(false);
      setAuthPromptMessage('');
      showToast(`Welcome, ${result.name}. Your Explorer account is ready.`);
      refreshCommunityMyths();
      return result;
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async (payload) => {
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const result = await resendVerificationEmail(payload);
      if (result?.alreadyVerified) {
        showToast('Your email is already verified. Sign in to continue.');
      } else {
        showToast(
          `Verification email resent to ${result.email}. Check your inbox and spam folder.`
        );
      }
      return result;
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleGuest = async () => {
    if (user?.isAnonymous) {
      setAuthModalOpen(false);
      setAuthPromptMessage('');
      return;
    }
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const guest = await signInAsGuest();
      setUser(guest);
      setAuthModalOpen(false);
      setAuthPromptMessage('');
      showToast('Welcome, guest. Explore stories, live atmosphere, and 3D encounters.');
      refreshCommunityMyths();
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusyRef.current) return;
    const confirmed = await confirm({
      eyebrow: 'SIGN OUT',
      title: 'Sign out of Mythika?',
      message:
        'Are you sure you want to sign out? You will return to Guest mode and need to sign back in to save stories, share myths, or join discussions.',
      confirmLabel: 'Sign out',
      cancelLabel: 'Stay signed in',
      danger: true,
    });
    if (!confirmed) return;

    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      setEncounterStory(null);
      setPlacingPin(false);
      setStatusOverride('');
      setSavedOnly(false);
      guestAutoAttemptedRef.current = true;
      await signOutUser();
      setSelectedId(null);
      setAuthPromptMessage('');
      setAuthModalOpen(false);
      try {
        const guest = await signInAsGuest();
        setUser(guest);
      } catch {
        setUser(null);
      }
      showToast('Signed out. You are now browsing as a guest.');
    } catch (err) {
      showToast(err?.message || 'Could not sign out.');
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleToggleSave = async (story) => {
    if (!canWrite) {
      handleRequireAuth('Sign in or create an Explorer account to save stories.');
      return;
    }
    setSaveBusy(true);
    try {
      const result = await toggleBookmark(user.uid, story.id, user.bookmarks || []);
      setUser((prev) => (prev ? { ...prev, bookmarks: result.bookmarks } : prev));
      showToast(
        result.saved ? 'Story saved to your collection.' : 'Story removed from your collection.'
      );
    } catch (err) {
      showToast(err?.message || 'Could not update saved stories.');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleSavedOnlyChange = useCallback(
    (checked) => {
      if (!canWrite) {
        handleRequireAuth('Sign in or create an Explorer account to save and filter your favorite stories.');
        return;
      }
      setSavedOnly(checked);
    },
    [canWrite, handleRequireAuth]
  );

  const handleToggleSharePin = () => {
    if (!canWrite) {
      handleRequireAuth('Sign in or create an Explorer account to share a myth on the map.');
      return;
    }
    if (placingPin) {
      setPlacingPin(false);
      setStatusOverride('');
      return;
    }
    if (!mapReady) {
      showToast('The interactive map is still loading. Please wait a moment.');
      return;
    }
    setPlacingPin(true);
    setSelectedId(null);
    setSidebarOpen(false);
    setStatusOverride('Choose a location in the Philippines on the map. Press Escape to cancel.');
    showToast('Click or tap the map to choose your story’s location.');
  };

  const handlePinLocation = useCallback((lat, lng) => {
    setPlacingPin(false);
    setStatusOverride('');
    setMythFormState({ open: true, location: { lat, lng }, editingMyth: null });
  }, []);

  const handlePinOutOfBounds = useCallback(() => {
    setStatusOverride('Choose a location within the Philippine map area (4–22° N, 116–127° E). Press Escape to cancel.');
  }, []);

  const handleCancelPin = useCallback(() => {
    setPlacingPin(false);
    setStatusOverride('');
  }, []);

  const handleSubmitMyth = async (formData) => {
    if (formData.mythId) {
      const wasPending = mythFormState.editingMyth?.status === 'pending';
      await resubmitMyth(formData.mythId, user, formData);
      setMythFormState({ open: false, location: null, editingMyth: null });
      showToast(
        wasPending
          ? 'Your pending story was updated.'
          : 'Your rectified story was resent for administrator review.'
      );
      setSubmissionsOpen(true);
    } else {
      await submitMyth(user, formData);
      setMythFormState({ open: false, location: null, editingMyth: null });
      showToast(
        `Your story was submitted for review. ${
          user?.role === 'admin' ? 'Track it in Dashboard.' : 'Track it in My submissions.'
        }`
      );
    }
  };

  const handleEditResubmit = (myth) => {
    setSubmissionsOpen(false);
    setMythFormState({ open: true, location: null, editingMyth: myth });
  };

  return (
    <>
      {isOffline && (
        <div className="offline-banner" role="status" aria-live="polite">
          You are offline. Built-in stories and local map features remain available; live APIs
          may reconnect after your connection returns.
        </div>
      )}
      <MapCanvas
        ref={mapRef}
        builtinCreatures={builtinCreatures}
        communityMyths={communityMyths}
        communityMarker={communityMarker}
        filterType={typeFilter}
        filteredIds={filteredIds}
        highQuality={highQuality}
        placingPin={placingPin}
        canWrite={canWrite}
        windSpeed={activeWeather?.windSpeed ?? null}
        waveHeight={activeMarine?.waveHeight ?? null}
        encounterOpen={Boolean(encounterStory)}
        statusOverride={statusOverride}
        onToggleQuality={handleToggleQuality}
        onResetMap={handleResetMap}
        onSelectStory={handleMapSelectStory}
        onClearSelection={() => setSelectedId(null)}
        onPinLocation={handlePinLocation}
        onPinOutOfBounds={handlePinOutOfBounds}
        onCancelPin={handleCancelPin}
        onReadyChange={setMapReady}
      />

      <AppHeader
        user={user}
        busy={authBusy}
        onSignOut={handleSignOut}
        onOpenAuth={() => handleRequireAuth('')}
      />

      <main>
        <DiscoverySidebar
          stories={filteredStories}
          totalCount={allStories.length}
          selectedId={selectedId}
          bookmarks={bookmarksSet}
          canWrite={canWrite}
          searchQuery={searchQuery}
          typeFilter={typeFilter}
          savedOnly={savedOnly}
          isOpen={sidebarOpen}
          dataError={dataError}
          onSearchChange={setSearchQuery}
          onTypeFilterChange={setTypeFilter}
          onSavedOnlyChange={handleSavedOnlyChange}
          onSelectStory={handleSelectStory}
          onToggleOpen={() => setSidebarOpen((open) => !open)}
          onRetryData={refreshCommunityMyths}
          onOpenHelp={() => setHelpOpen(true)}
        />

        <div id="top-right-controls" className="map-actions">
          {canWrite && user?.role === 'user' && (
            <button
              id="submissions-btn"
              type="button"
              className={rejectedSubmissions.length > 0 ? 'has-alert' : undefined}
              aria-label={
                rejectedSubmissions.length > 0
                  ? `My submissions (${rejectedSubmissions.length} rejected)`
                  : 'My submissions'
              }
              onClick={handleOpenSubmissions}
            >
              My submissions
              {rejectedSubmissions.length > 0 && (
                <span className="submissions-alert-badge" aria-hidden="true">
                  {rejectedSubmissions.length}
                </span>
              )}
            </button>
          )}
          {canWrite && user?.role === 'admin' && (
            <button id="admin-btn" type="button" onClick={() => setAdminOpen(true)}>
              Dashboard
            </button>
          )}
          <button
            id="action-btn"
            type="button"
            className={`accent-button${placingPin ? ' active' : ''}`}
            onClick={handleToggleSharePin}
          >
            {placingPin ? 'Cancel pin' : '＋ Share a myth'}
          </button>
        </div>

        <StoryReader
          story={selectedStory}
          user={user}
          canWrite={canWrite}
          isSaved={Boolean(selectedStory && bookmarksSet.has(selectedStory.id))}
          saveBusy={saveBusy}
          onClose={() => setSelectedId(null)}
          onFocusMap={(story) => mapRef.current?.focusOn(story.lat, story.lng)}
          onToggleSave={handleToggleSave}
          onOpenEncounter={(story) => setEncounterStory(story)}
          onRequireAuth={handleRequireAuth}
          onWeatherChange={setActiveWeather}
          onMarineChange={setActiveMarine}
          onToast={showToast}
        />
      </main>

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        initialMessage={authPromptMessage}
        canDismiss={true}
        isGuest={Boolean(user?.isAnonymous)}
        busy={authBusy}
        onSignIn={handleSignIn}
        onRegister={handleRegister}
        onGuest={handleGuest}
        onResendVerification={handleResendVerification}
        onClose={handleCloseAuthModal}
      />

      <MythFormModal
        isOpen={mythFormState.open}
        location={mythFormState.location}
        editingMyth={mythFormState.editingMyth}
        defaultAuthor={user?.name || ''}
        onSubmit={handleSubmitMyth}
        onCancel={() => {
          setMythFormState({ open: false, location: null, editingMyth: null });
          setPlacingPin(false);
          setStatusOverride('');
        }}
      />

      <SubmissionsModal
        isOpen={submissionsOpen}
        user={user}
        liveSubmissions={mySubmissions}
        onEditResubmit={handleEditResubmit}
        onToast={showToast}
        onClose={() => setSubmissionsOpen(false)}
      />

      {canWrite && unseenRejections.length > 0 && !submissionsOpen && !mythFormState.open && (
        <div id="rejection-notice" className="rejection-notice" role="alert">
          <div className="rejection-notice-copy">
            <p className="eyebrow">
              {unseenRejections.length === 1 ? 'SUBMISSION REJECTED' : 'SUBMISSIONS REJECTED'}
            </p>
            <p className="rejection-notice-text">
              {unseenRejections.length === 1 ? (
                <>
                  <strong>“{unseenRejections[0].title}”</strong> was rejected.
                  {unseenRejections[0].reviewNote
                    ? ` Reason: ${unseenRejections[0].reviewNote}`
                    : ' Review the feedback to rectify and resend or delete it.'}
                </>
              ) : (
                `${unseenRejections.length} of your submissions were rejected. Review the feedback to resend or delete them.`
              )}
            </p>
          </div>
          <div className="rejection-notice-actions">
            <button
              type="button"
              className="accent-button"
              onClick={() => {
                markRejectionsSeen(unseenRejections);
                setSubmissionsOpen(true);
              }}
            >
              {unseenRejections.length === 1 ? 'Review submission' : 'Review submissions'}
            </button>
            <button
              type="button"
              className="rejection-notice-dismiss"
              aria-label="Dismiss rejection notice"
              onClick={() => markRejectionsSeen(unseenRejections)}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <AdminDashboardModal
        isOpen={adminOpen}
        user={user}
        onDataChanged={refreshCommunityMyths}
        onToast={showToast}
        onClose={() => setAdminOpen(false)}
      />

      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />

      <EncounterModal
        story={encounterStory}
        highQuality={highQuality}
        weather={activeWeather}
        marine={selectedStory?.type === 'sea' ? activeMarine : null}
        moonPhase={getLunarPhase()}
        onClose={() => setEncounterStory(null)}
        onError={showToast}
      />

      <Toast message={toastMessage} />
    </>
  );
}
