import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CREATURES,
  MAX_BOUNDS,
  PH_BOUNDS,
  hydrateCreaturesWithGallery,
  useLocalCoastline,
} from '../src/engine/config.js';
const {
  hasEncounterModel,
  createEncounterModel,
  habitatOf,
  classifyWeatherCode,
  makeEnvironment,
  setAtmosphereTint,
  updateEncounterAtmosphere,
} = await import('../src/engine/encounter-scene.js');
import { isImageUploadEnabled, validateMythImage } from '../src/services/imageUpload.js';
import {
  REASON_EXPIRY_MS,
  firebaseReady,
  buildReplyTree,
  canEditSubmission,
  canOwnerDeleteSubmission,
  canParticipateInDiscussion,
  canRemoveSubmission,
  filterAccountsByRole,
  findUnseenRejections,
  formatRemainingReasonTime,
  getModerationEntryExpiryMs,
  hasSubmissionChanges,
  isModerationEntryExpired,
  normalizeMythStatus,
  pruneExpiredModerationReasons,
  requiresModerationReason,
  resolveAccountRole,
  signInAsGuest,
  signInWithEmail,
  registerExplorer,
  resendVerificationEmail,
  listApprovedMyths,
  submitMyth,
  listStoryComments,
  createComment,
  listStoryReviews,
  saveReview,
  formatFirebaseError,
  summarizeReviews,
} from '../src/services/api.js';
import {
  fetchLiveWeather,
  fetchMarineConditions,
  fetchOpenLibraryBooks,
  fetchSunriseSunset,
  fetchWikimediaCommonsMedia,
  fetchWikipediaLore,
  forwardGeocodePhilippineLocation,
  getLunarPhase,
} from '../src/services/externalApis.js';
import {
  coordinatesLabel,
  fallbackPhilippineRegion,
  filterSubmissionsByDate,
  filterSubmissionsByStatus,
  formatAtmosphereSummary,
  kindLabel,
  locationLabel,
  matchPhilippineLocation,
  paginateItems,
  roleLabel,
  statusLabel,
  toLocalDateKey,
} from '../src/utils/format.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

test('CREATURES has 17 built-in entries with zero hardcoded image paths', () => {
  assert.equal(CREATURES.length, 17);
  for (const creature of CREATURES) {
    assert.ok(creature.id);
    assert.ok(creature.name);
    assert.ok(typeof creature.region === 'string' && creature.region.trim().length > 0);
    assert.doesNotMatch(creature.region, /°\s*[NS]|°\s*[EW]/i);
    assert.equal(creature.banner, undefined);
    assert.equal(creature.marker, undefined);
    assert.equal(creature.illustration, undefined);
    assert.ok(creature.lat >= PH_BOUNDS[0][1] && creature.lat <= PH_BOUNDS[1][1]);
    assert.ok(creature.lng >= PH_BOUNDS[0][0] && creature.lng <= PH_BOUNDS[1][0]);
  }
});

test('gallery.json hydrates all 17 creatures and communityMarker with real disk files', async () => {
  const galleryPath = path.join(rootDir, 'public', 'assets', 'gallery.json');
  const gallery = JSON.parse(await fs.readFile(galleryPath, 'utf8'));

  assert.equal(gallery.count, 17);
  assert.equal(gallery.communityMarker, '/assets/ink/community.png');

  const hydrated = hydrateCreaturesWithGallery(CREATURES, gallery);
  assert.equal(hydrated.length, 17);

  for (const creature of hydrated) {
    for (const key of ['banner', 'marker', 'illustration']) {
      assert.ok(creature[key], `Missing ${key} for ${creature.id}`);
      const diskPath = path.join(rootDir, 'public', creature[key].replace(/^\//, ''));
      await fs.access(diskPath);
    }
  }
});

test('hasEncounterModel & createEncounterModel cover all 17 built-ins and reject unknown IDs', () => {
  for (const creature of CREATURES) {
    assert.equal(hasEncounterModel(creature.id), true);
    const model = createEncounterModel(creature.id);
    assert.equal(model.group.name, `encounter-${creature.id}`);
    model.animate(0.5);
    model.dispose();
  }
  assert.equal(hasEncounterModel('community-story-123'), false);
  assert.equal(hasEncounterModel('unknown-creature'), false);
  assert.equal(hasEncounterModel(''), false);
  assert.equal(hasEncounterModel(null), false);
  assert.equal(habitatOf({ type: 'sea', habitat: '' }), 'coast');
  assert.equal(habitatOf({ type: 'land', habitat: 'Mountains and hills' }), 'hills');
});

test('useLocalCoastline rewires style sources to local geojson and terrarium DEM tiles', async () => {
  const stylePath = path.join(rootDir, 'public', 'assets', 'atlas-style.json');
  const rawStyle = JSON.parse(await fs.readFile(stylePath, 'utf8'));
  const patched = useLocalCoastline(rawStyle, 'https://example.web.app');

  assert.equal(patched.sources['ph-coastline'].data, '/assets/ph-coastline.json');
  assert.equal(patched.sources['atlas-local-dem'].encoding, 'terrarium');
  assert.deepEqual(patched.sources['atlas-local-dem'].tiles, [
    'https://example.web.app/assets/elevation/{z}/{x}/{y}.png',
  ]);
  const relief = patched.layers.find((l) => l.id === 'engraved-relief');
  assert.equal(relief.source, 'atlas-local-dem');
});

test('validateMythImage enforces PNG/JPEG/WebP and 5 MB limit', () => {
  assert.equal(validateMythImage(null).valid, false);
  assert.equal(validateMythImage({ type: 'image/svg+xml', size: 512 }).valid, false);
  assert.equal(validateMythImage({ type: 'text/html', size: 512 }).valid, false);
  assert.equal(validateMythImage({ type: 'image/png', size: 5 * 1024 * 1024 + 1 }).valid, false);
  assert.equal(validateMythImage({ type: 'image/png', size: 5 * 1024 * 1024 }).valid, true);
  assert.equal(validateMythImage({ type: 'image/jpeg', size: 1024 * 1024 }).valid, true);
  assert.equal(validateMythImage({ type: 'image/webp', size: 2048 }).valid, true);
});

test('summarizeReviews computes accurate average and count', () => {
  assert.deepEqual(summarizeReviews([]), { reviews: [], average: 0, count: 0 });
  const sample = [{ rating: 5 }, { rating: 4 }, { rating: 5 }];
  const res = summarizeReviews(sample);
  assert.equal(res.count, 3);
  assert.equal(res.average, 4.7);
});

test('format helpers and Firebase error formatter produce expected labels', () => {
  assert.equal(kindLabel({ type: 'sea' }), 'Sea deity');
  assert.equal(kindLabel({ type: 'land' }), 'Land spirit');
  assert.equal(coordinatesLabel({ lat: 11.35, lng: 122.35 }), '11.350° N, 122.350° E');
  assert.equal(
    locationLabel({ region: 'Iloilo City, Western Visayas', lat: 10.72, lng: 122.56 }),
    'Iloilo City, Western Visayas'
  );
  assert.equal(locationLabel({ lat: 12.8, lng: 121.1 }), 'Sablayan, Occidental Mindoro');
  assert.doesNotMatch(locationLabel({ lat: 12.8, lng: 121.1 }), /°\s*[NS]/i);
  assert.match(fallbackPhilippineRegion(14.599, 120.984), /Manila/);
  assert.match(fallbackPhilippineRegion(10.316, 123.885), /Cebu/);
  assert.match(fallbackPhilippineRegion(7.191, 125.455), /Davao/);
  assert.equal(fallbackPhilippineRegion(null, null), 'Philippines');

  const baguio = matchPhilippineLocation('Baguio');
  assert.equal(baguio?.label, 'Baguio, Benguet');
  assert.ok(baguio.lat >= 4 && baguio.lat <= 22 && baguio.lng >= 116 && baguio.lng <= 127);

  const cebu = matchPhilippineLocation('Cebu');
  assert.equal(cebu?.label, 'Cebu City, Central Visayas');

  const siargao = matchPhilippineLocation('Siargao');
  assert.equal(siargao?.label, 'Siargao, Surigao del Norte');

  const typoIloilo = matchPhilippineLocation('Ilolo');
  assert.equal(typoIloilo?.label, 'Iloilo City, Western Visayas');

  assert.equal(matchPhilippineLocation(''), null);
  assert.equal(matchPhilippineLocation('a'), null);

  assert.equal(roleLabel('admin'), 'Admin');
  assert.equal(roleLabel('user'), 'Explorer');
  assert.equal(roleLabel('guest'), 'Guest');
  assert.equal(statusLabel('approved'), 'Approved');
  assert.equal(statusLabel('rejected'), 'Rejected');
  assert.equal(statusLabel('needs_revision'), 'Rejected');
  assert.equal(statusLabel('removed'), 'Removed');
  assert.equal(statusLabel('pending'), 'Awaiting review');
  const genericPerm = formatFirebaseError({ code: 'permission-denied' });
  assert.match(genericPerm, /don’t have permission/i);
  assert.doesNotMatch(genericPerm, /Firestore|security rules|payload/i);
  assert.equal(
    formatFirebaseError({ code: 'permission-denied' }, 'Fallback', {
      permission: 'Only Administrators can perform this action.',
    }),
    'Only Administrators can perform this action.'
  );
  assert.equal(
    formatFirebaseError(
      { code: 'auth/unknown-code', message: 'Firebase: Error (auth/unknown-code).' },
      'Could not sign in.'
    ),
    'Could not sign in.'
  );
  assert.match(formatFirebaseError({ code: 'auth/email-not-verified' }), /verify your email/i);
});

test('externalApis gracefully caches Open-Meteo weather and Wikipedia lore with fallback', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    const urlStr = String(url);
    if (urlStr.includes('marine-api.open-meteo.com')) {
      return new Response(
        JSON.stringify({
          current: {
            wave_height: 1.05,
            wave_direction: 68,
            wave_period: 8.4,
            swell_wave_height: 0.92,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('api.open-meteo.com')) {
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 29.4,
            wind_speed_10m: 14.2,
            weather_code: 2,
            cloud_cover: 40,
            is_day: 0,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('api.sunrise-sunset.org')) {
      return new Response(
        JSON.stringify({
          status: 'OK',
          results: {
            sunrise: '2026-11-24T21:51:10+00:00',
            sunset: '2026-11-25T09:23:46+00:00',
            civil_twilight_begin: '2026-11-24T21:28:45+00:00',
            civil_twilight_end: '2026-11-25T09:46:11+00:00',
            day_length: 41556,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('openlibrary.org/search.json')) {
      return new Response(
        JSON.stringify({
          docs: [
            {
              key: '/works/OL2506561W',
              title: 'Creatures of Philippine lower mythology',
              author_name: ['Ramos, Maximo D.'],
              first_publish_year: 1971,
              cover_i: 13198638,
            },
            {
              key: '/works/OL9999999W',
              title: 'Creatures of Philippine lower mythology', // duplicate title
              author_name: ['Maximo Ramos'],
              first_publish_year: 1990,
            },
            {
              key: '/works/OL123456W',
              title: 'Unrelated Modern Physics Textbook',
              author_name: ['Someone Else'],
              first_publish_year: 2020,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('commons.wikimedia.org/w/api.php')) {
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              101: {
                title: 'File:Sarimanok bird of Philippine Folklore.jpg',
                imageinfo: [
                  {
                    mime: 'image/jpeg',
                    thumburl: 'https://upload.wikimedia.org/sarimanok-thumb.jpg',
                    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Sarimanok_bird_of_Philippine_Folklore.jpg',
                    extmetadata: {
                      Artist: { value: '<a href="https://example.com">Folk Artist</a>' },
                      LicenseShortName: { value: 'CC BY-SA 4.0' },
                    },
                  },
                ],
              },
              102: {
                title: 'File:Audio.wav',
                imageinfo: [
                  {
                    mime: 'audio/wav',
                    thumburl: 'https://upload.wikimedia.org/audio.png',
                    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Audio.wav',
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('wikipedia.org/api/rest_v1/page/summary/')) {
      const slug = decodeURIComponent(urlStr.split('/summary/')[1] || '');
      return new Response(
        JSON.stringify({
          type: 'standard',
          title: slug.replace(/_/g, ' '),
          extract: `Verified Philippine folklore entry for ${slug}.`,
          content_urls: { desktop: { page: `https://en.wikipedia.org/wiki/${slug}` } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(null, { status: 404 });
  };

  try {
    const weather1 = await fetchLiveWeather(11.36, 122.36);
    const weather2 = await fetchLiveWeather(11.37, 122.38); // rounds to same 11.4, 122.4 cache bucket
    assert.equal(weather1.temperature, 29);
    assert.equal(weather1.isDay, 0);
    assert.equal(weather1.dayPeriod, 'Night');
    assert.equal(weather2.label, 'Partly cloudy');
    assert.equal(calls, 1);

    const marine1 = await fetchMarineConditions(7.11, 126.61);
    const marine2 = await fetchMarineConditions(7.12, 126.62); // cached under 7.1,126.6
    assert.equal(marine1.waveHeight, 1.05);
    assert.equal(marine1.compass, 'E');
    assert.equal(marine1.seaState, 'Moderate waves');
    assert.equal(marine2.swellHeight, 0.92);
    assert.equal(calls, 2);

    const solar = await fetchSunriseSunset(11.36, 122.36);
    assert.ok(solar.sunriseLabel.includes('AM'));
    assert.ok(solar.sunsetLabel.includes('PM'));
    assert.equal(solar.daylightLabel, '11h 33m');
    assert.ok(solar.moonPhase.name);
    assert.equal(getLunarPhase(new Date('2000-01-06T18:14:00Z')).name, 'New Moon');

    const books = await fetchOpenLibraryBooks({ id: 'amdag', community: false });
    assert.equal(books.length, 1);
    assert.equal(books[0].title, 'Creatures of Philippine lower mythology');
    assert.match(books[0].coverUrl, /covers\.openlibrary\.org/);

    const sarimanokMedia = await fetchWikimediaCommonsMedia({ id: 'sarimanok', community: false });
    assert.equal(sarimanokMedia.length, 1); // audio/wav filtered out
    assert.equal(sarimanokMedia[0].artist, 'Folk Artist'); // HTML stripped
    assert.equal(sarimanokMedia[0].license, 'CC BY-SA 4.0');

    const callsBeforeSkipped = calls;
    const amdagMedia = await fetchWikimediaCommonsMedia({ id: 'amdag', community: false });
    assert.deepEqual(amdagMedia, []);
    assert.equal(calls, callsBeforeSkipped);

    const lore = await fetchWikipediaLore({ id: 'manananggal', community: false });
    assert.equal(lore.title, 'Manananggal');
    assert.match(lore.url, /wikipedia\.org\/wiki\/Manananggal$/);

    const bakunawaLore = await fetchWikipediaLore({
      id: 'community-myth-bakunawa',
      title: 'Bakunawa of the Visayan Sea',
      region: 'Cebu, Central Visayas',
      community: true,
    });
    assert.equal(bakunawaLore.title, 'Bakunawa');

    const kapreLore = await fetchWikipediaLore({
      id: 'community-myth-kapre',
      title: 'Kapre of the Old Balete',
      region: 'Lipa, Batangas',
      community: true,
    });
    assert.equal(kapreLore.title, 'Kapre');

    const callsBeforeSkippedWiki = calls;
    for (const idWithoutWiki of ['amdag', 'janggu', 'duwende', 'white_deer', 'mumu', 'tarabusaw']) {
      const skipped = await fetchWikipediaLore({ id: idWithoutWiki, community: false });
      assert.equal(skipped, null);
    }
    const unknownCommunity = await fetchWikipediaLore({
      id: 'community-custom',
      title: 'Mystery Spirit of Panay',
      region: 'Iloilo City, Western Visayas',
      community: true,
    });
    assert.equal(unknownCommunity, null);
    assert.equal(calls, callsBeforeSkippedWiki);

    const resolvedBacolod = await forwardGeocodePhilippineLocation('Bacolod');
    assert.equal(resolvedBacolod?.label, 'Bacolod, Negros Occidental');
    assert.ok(
      resolvedBacolod.lat >= 4 &&
        resolvedBacolod.lat <= 22 &&
        resolvedBacolod.lng >= 116 &&
        resolvedBacolod.lng <= 127
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('distance field and Firebase config files are valid', async () => {
  const dfJson = JSON.parse(
    await fs.readFile(path.join(rootDir, 'public', 'assets', 'ph-distance-field.json'), 'utf8')
  );
  assert.equal(dfJson.flipY, false);
  assert.equal(dfJson.rowZero, 'north');
  assert.deepEqual(dfJson.geographicBounds, MAX_BOUNDS);

  const fbJson = JSON.parse(await fs.readFile(path.join(rootDir, 'firebase.json'), 'utf8'));
  assert.equal(fbJson.hosting.public, 'dist');
  assert.deepEqual(fbJson.hosting.predeploy, ['npm run build']);

  const rules = await fs.readFile(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.doesNotMatch(rules, /isAnonymous\(\)\s*&&\s*request\.resource\.data\.authorRole\s*==\s*'guest'/);
  assert.match(rules, /match \/comments\/\{commentId\}[\s\S]*?allow create:\s*if isRegisteredUser\(\)/);
  assert.match(rules, /match \/comments\/\{commentId\}[\s\S]*?allow delete:\s*if isAdmin\(\)[\s\S]*?isThreadRootAuthor/);
  assert.match(rules, /resource\.data\.status in \['pending', 'needs_revision', 'rejected'\]/);

  const indexes = JSON.parse(await fs.readFile(path.join(rootDir, 'firestore.indexes.json'), 'utf8'));
  assert.ok(
    indexes.indexes.some(
      (idx) =>
        idx.collectionGroup === 'comments' &&
        idx.fields.some((f) => f.fieldPath === 'rootId')
    )
  );
});

test('buildReplyTree supports endless nested replies and preserves children if a reply is deleted', () => {
  const mk = (id, parentId, rootId, authorName, ts) => ({
    id,
    parentId,
    rootId,
    authorName,
    createdAt: `2026-12-03T10:00:0${ts}.000Z`,
  });
  const replies = [
    mk('r1', 'root', 'root', 'Juan', 1),
    mk('r2', 'r1', 'root', 'Maria', 2),
    mk('r3', 'r2', 'root', 'Pedro', 3),
    mk('r4', 'r3', 'root', 'Liza', 4),
    mk('r5', 'r4', 'root', 'Carlo', 5),
  ];

  const fullTree = buildReplyTree('root', replies);
  assert.equal(fullTree.totalReplies, 5);
  assert.equal(fullTree.childrenByParent.root[0].id, 'r1');
  assert.equal(fullTree.childrenByParent.r1[0].id, 'r2');
  assert.equal(fullTree.childrenByParent.r2[0].id, 'r3');
  assert.equal(fullTree.childrenByParent.r3[0].id, 'r4');
  assert.equal(fullTree.childrenByParent.r4[0].id, 'r5');

  // Deleting middle reply r2 preserves r3 -> r4 -> r5 and re-attaches r3 cleanly to root.
  const withoutR2 = buildReplyTree(
    'root',
    replies.filter((r) => r.id !== 'r2')
  );
  assert.equal(withoutR2.totalReplies, 4);
  assert.deepEqual(
    withoutR2.childrenByParent.root.map((r) => r.id),
    ['r1', 'r3']
  );
  assert.equal(withoutR2.childrenByParent.root[1].parentDeleted, true);
  assert.equal(withoutR2.childrenByParent.r3[0].id, 'r4');
  assert.equal(withoutR2.childrenByParent.r4[0].id, 'r5');
});

test('canEditSubmission allows pending and rejected myths (and legacy needs_revision) but blocks approved ones', () => {
  assert.equal(canEditSubmission({ status: 'pending' }), true);
  assert.equal(canEditSubmission({ status: 'needs_revision' }), true);
  assert.equal(canEditSubmission({ status: 'rejected' }), true);
  assert.equal(canEditSubmission({ status: 'removed' }), false);
  assert.equal(canEditSubmission({ status: 'approved' }), false);
  assert.equal(canEditSubmission(null), false);
  assert.equal(canEditSubmission({}), false);
});

test('submission removal gating, unified rejected status, required moderation reasons, and 24h auto-expiry work as expected', async () => {
  assert.equal(normalizeMythStatus('approved'), 'approved');
  assert.equal(normalizeMythStatus('rejected'), 'rejected');
  assert.equal(normalizeMythStatus('needs_revision'), 'rejected');
  assert.equal(normalizeMythStatus('removed'), 'removed');
  assert.equal(normalizeMythStatus('unknown'), 'pending');

  assert.equal(statusLabel('removed'), 'Removed');
  assert.equal(REASON_EXPIRY_MS, 24 * 60 * 60 * 1000);

  assert.equal(canRemoveSubmission({ status: 'pending' }), false);
  assert.equal(canRemoveSubmission({ status: 'needs_revision' }), true);
  assert.equal(canRemoveSubmission({ status: 'approved' }), true);
  assert.equal(canRemoveSubmission({ status: 'rejected' }), true);
  assert.equal(canRemoveSubmission({ status: 'removed' }), true);
  assert.equal(canRemoveSubmission(null), false);

  assert.equal(requiresModerationReason('rejected'), true);
  assert.equal(requiresModerationReason('removed'), true);
  assert.equal(requiresModerationReason('needs_revision'), false);
  assert.equal(requiresModerationReason('approved'), false);
  assert.equal(requiresModerationReason('pending'), false);

  const unseenRejectedEntry = {
    status: 'rejected',
    note: 'Needs clearer provenance.',
    createdAt: '2026-12-01T00:00:00.000Z',
    seenByOwnerAt: '',
  };
  assert.equal(getModerationEntryExpiryMs(unseenRejectedEntry, 'rejected'), null);
  assert.equal(
    isModerationEntryExpired(
      unseenRejectedEntry,
      'rejected',
      Date.parse('2026-12-10T00:00:00.000Z')
    ),
    false
  );

  const seenAtIso = '2026-12-02T10:00:00.000Z';
  const seenMs = Date.parse(seenAtIso);
  const seenRejectedEntry = { ...unseenRejectedEntry, seenByOwnerAt: seenAtIso };
  const olderActiveEntry = {
    status: 'rejected',
    note: 'Earlier feedback waiting to be seen.',
    createdAt: '2026-12-01T00:00:00.000Z',
    seenByOwnerAt: '',
  };
  const approvalEntry = {
    status: 'approved',
    note: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    seenByOwnerAt: seenAtIso,
  };

  assert.equal(getModerationEntryExpiryMs(seenRejectedEntry, 'rejected'), seenMs + REASON_EXPIRY_MS);
  assert.equal(isModerationEntryExpired(seenRejectedEntry, 'rejected', seenMs + REASON_EXPIRY_MS - 60000), false);
  assert.equal(isModerationEntryExpired(seenRejectedEntry, 'rejected', seenMs + REASON_EXPIRY_MS), true);
  assert.equal(getModerationEntryExpiryMs(olderActiveEntry, 'rejected'), null);
  assert.equal(getModerationEntryExpiryMs(approvalEntry, 'approved'), null);

  assert.equal(formatRemainingReasonTime(seenMs + 95 * 60000, seenMs), '1h 35m');
  assert.equal(formatRemainingReasonTime(seenMs + 15 * 60000, seenMs), '15m');
  assert.equal(formatRemainingReasonTime(seenMs + 2 * 60 * 60000, seenMs), '2h');
  assert.equal(formatRemainingReasonTime(seenMs - 1000, seenMs), 'Expiring soon');

  const mythWithExpiredAndActive = {
    id: 'm-1',
    status: 'rejected',
    reviewNote: 'Needs clearer provenance.',
    reasonSeenAt: seenAtIso,
    feedbackHistory: [olderActiveEntry, seenRejectedEntry],
  };

  const beforeExpiry = pruneExpiredModerationReasons(
    mythWithExpiredAndActive,
    seenMs + REASON_EXPIRY_MS - 1000
  );
  assert.equal(beforeExpiry.changed, false);
  assert.equal(beforeExpiry.feedbackHistory.length, 2);

  const afterExpiry = pruneExpiredModerationReasons(
    mythWithExpiredAndActive,
    seenMs + REASON_EXPIRY_MS
  );
  assert.equal(afterExpiry.changed, true);
  assert.equal(afterExpiry.feedbackHistory.length, 1);
  assert.equal(afterExpiry.feedbackHistory[0].status, 'rejected');
  assert.equal(afterExpiry.reviewNote, 'Earlier feedback waiting to be seen.');
  assert.equal(mythWithExpiredAndActive.status, 'rejected');

  const mythOnlyRejected = {
    id: 'm-2',
    status: 'removed',
    reviewNote: 'Unverified source.',
    reasonSeenAt: seenAtIso,
    feedbackHistory: [{ status: 'removed', note: 'Unverified source.', seenByOwnerAt: seenAtIso }],
  };
  const clearedRejected = pruneExpiredModerationReasons(
    mythOnlyRejected,
    seenMs + REASON_EXPIRY_MS
  );
  assert.equal(clearedRejected.changed, true);
  assert.deepEqual(clearedRejected.feedbackHistory, []);
  assert.equal(clearedRejected.reviewNote, '');

  const rules = await fs.readFile(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.match(rules, /request\.resource\.data\.status in \['pending', 'approved', 'rejected', 'removed'\]/);
  assert.match(rules, /reasonSeenAt/);
  assert.match(rules, /resource\.data\.status in \['needs_revision', 'rejected'\]/);

  const adminSource = await fs.readFile(
    path.join(rootDir, 'src', 'components', 'AdminDashboardModal.jsx'),
    'utf8'
  );
  assert.doesNotMatch(
    adminSource,
    /Remove reason|Remove all reasons|Optional note for next decision|Request revision|needs_revision/
  );
});

test('explorer rejection notifications, rectify change detection, and permanent delete rules work accurately', () => {
  const explorer = { uid: 'u1', role: 'user', isAnonymous: false };
  const guest = { uid: 'g1', role: 'guest', isAnonymous: true };
  const other = { uid: 'u2', role: 'user', isAnonymous: false };

  const rejectedMyth = {
    id: 'myth-rej',
    ownerId: 'u1',
    status: 'rejected',
    title: 'Bakunawa of Negros',
    author: 'Maya',
    type: 'sea',
    region: 'Bacolod, Negros Occidental',
    story: 'A serpent spirit rising between islands at dusk in Visayan lore.',
    source: 'Oral account',
    imageUrl: '',
    lat: 10.677,
    lng: 122.951,
    reviewedAt: '2026-12-03T10:00:00.000Z',
    reasonSeenAt: '',
  };

  assert.equal(canOwnerDeleteSubmission(rejectedMyth, explorer), true);
  assert.equal(canOwnerDeleteSubmission(rejectedMyth, guest), false);
  assert.equal(canOwnerDeleteSubmission(rejectedMyth, other), false);
  assert.equal(canOwnerDeleteSubmission({ ...rejectedMyth, status: 'pending' }, explorer), false);
  assert.equal(canOwnerDeleteSubmission({ ...rejectedMyth, status: 'approved' }, explorer), false);
  assert.equal(canOwnerDeleteSubmission({ ...rejectedMyth, status: 'needs_revision' }, explorer), true);
  assert.equal(canOwnerDeleteSubmission({ ...rejectedMyth, status: 'removed' }, explorer), false);

  const sampleList = [
    rejectedMyth,
    { id: 'myth-pend', ownerId: 'u1', status: 'pending', createdAt: '2026-12-03T09:00:00.000Z' },
    { id: 'myth-seen-fs', ownerId: 'u1', status: 'rejected', reasonSeenAt: '2026-12-03T11:00:00.000Z' },
  ];
  assert.deepEqual(
    findUnseenRejections(sampleList, {}).map((m) => m.id),
    ['myth-rej']
  );
  assert.deepEqual(
    findUnseenRejections(sampleList, { 'myth-rej': '2026-12-03T10:00:00.000Z' }),
    []
  );
  assert.deepEqual(
    findUnseenRejections(
      [{ ...rejectedMyth, reviewedAt: '2026-12-03T12:00:00.000Z' }],
      { 'myth-rej': '2026-12-03T10:00:00.000Z' }
    ).map((m) => m.id),
    ['myth-rej']
  );

  assert.equal(
    hasSubmissionChanges(rejectedMyth, {
      title: '  Bakunawa of Negros  ',
      author: 'Maya',
      type: 'sea',
      region: 'Bacolod, Negros Occidental',
      story: 'A serpent spirit rising between islands at dusk in Visayan lore.',
      source: 'Oral account',
      imageUrl: '',
      lat: 10.677,
      lng: 122.951,
    }),
    false
  );
  assert.equal(
    hasSubmissionChanges(rejectedMyth, {
      ...rejectedMyth,
      story: 'Expanded story text with verified historical context from Negros Occidental.',
    }),
    true
  );
  assert.equal(
    hasSubmissionChanges(rejectedMyth, {
      ...rejectedMyth,
      region: 'Iloilo City, Western Visayas',
    }),
    true
  );
});

test('canParticipateInDiscussion blocks guests and allows Explorers and Admins', () => {
  assert.equal(canParticipateInDiscussion(null), false);
  assert.equal(canParticipateInDiscussion(undefined), false);
  assert.equal(canParticipateInDiscussion({ uid: 'g1', role: 'guest', isAnonymous: true }), false);
  assert.equal(canParticipateInDiscussion({ uid: 'g1', role: 'guest', isAnonymous: false }), false);
  assert.equal(canParticipateInDiscussion({ uid: 'u1', role: 'user', isAnonymous: true }), false);
  assert.equal(canParticipateInDiscussion({ role: 'user', isAnonymous: false }), false);
  assert.equal(canParticipateInDiscussion({ uid: 'u1', role: 'user', isAnonymous: false }), true);
  assert.equal(canParticipateInDiscussion({ uid: 'a1', role: 'admin', isAnonymous: false }), true);
});

test('resolveAccountRole elevates admins automatically and defaults others to user', () => {
  assert.equal(resolveAccountRole({ role: 'admin' }), 'admin');
  assert.equal(resolveAccountRole(null), 'user');
  assert.equal(resolveAccountRole(undefined), 'user');
  assert.equal(resolveAccountRole({}), 'user');
  assert.equal(resolveAccountRole({ role: 'user' }), 'user');
  assert.equal(resolveAccountRole({ role: 'guest' }), 'user');
  assert.equal(resolveAccountRole({ role: 'owner' }), 'user');
});

test('filterAccountsByRole separates Explorers/Guests from Administrators', () => {
  const sample = [
    { uid: '1', name: 'Admin One', role: 'admin' },
    { uid: '2', name: 'Explorer One', role: 'user' },
    { uid: '3', name: 'Guest Visitor', role: 'guest' },
  ];
  assert.deepEqual(
    filterAccountsByRole(sample, 'all').map((a) => a.uid),
    ['1', '2', '3']
  );
  assert.deepEqual(
    filterAccountsByRole(sample, 'explorer').map((a) => a.uid),
    ['2', '3']
  );
  assert.deepEqual(
    filterAccountsByRole(sample, 'admin').map((a) => a.uid),
    ['1']
  );
});

test('all modals and confirmation dialogs are custom centered without browser window.confirm/alert', async () => {
  const srcRoot = path.join(rootDir, 'src');
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...(await walk(full)));
      else if (/\.(js|jsx)$/i.test(entry.name)) files.push(full);
    }
    return files;
  }

  const files = await walk(srcRoot);
  for (const file of files) {
    const content = await fs.readFile(file, 'utf8');
    assert.doesNotMatch(
      content,
      /\bwindow\.(confirm|alert|prompt)\s*\(/,
      `Found browser popup in ${path.relative(rootDir, file)}`
    );
  }

  const css = await fs.readFile(path.join(srcRoot, 'styles', 'atlas.css'), 'utf8');
  assert.match(css, /\.overlay\s*\{[\s\S]*align-items:\s*center[\s\S]*justify-content:\s*center/);
  assert.match(css, /\.overlay\s*>\s*\.panel[\s\S]*margin:\s*auto/);
  assert.match(css, /\.confirm-overlay\s*\{/);
  assert.match(css, /#encounter-view\s*\{[\s\S]*margin:\s*auto/);
  assert.match(css, /#map\s*\{[^}]*left:\s*0;[^}]*width:\s*100vw/);
  assert.doesNotMatch(css, /left:\s*(350|374|384|410)px/);
  assert.doesNotMatch(css, /\.sidebar-hidden/);
  assert.doesNotMatch(css, /calc\(50%\s*\+\s*165px\)/);
  assert.match(css, /\.map-caption\s*\{[^}]*left:\s*50%/);
  assert.match(css, /\.map-legend\s*\{[^}]*left:\s*24px/);

  const appSource = await fs.readFile(path.join(srcRoot, 'App.jsx'), 'utf8');
  assert.match(appSource, /\buseConfirm\b/);
  assert.match(
    appSource,
    /const handleSignOut = async \(\) => \{[\s\S]*await confirm\([\s\S]*signOutUser\(\)/
  );

  const sidebarSource = await fs.readFile(
    path.join(srcRoot, 'components', 'DiscoverySidebar.jsx'),
    'utf8'
  );
  assert.doesNotMatch(sidebarSource, /Every island holds a story/);
  assert.doesNotMatch(sidebarSource, /type="checkbox"/);
  assert.match(sidebarSource, /id="saved-filter"[\s\S]*type="button"/);
});

test('filterSubmissionsByDate and paginateItems filter date ranges and paginate cleanly', async () => {
  const mkDate = (y, m, d, hh = 12) => new Date(y, m - 1, d, hh, 0, 0).toISOString();
  const sample = [
    { id: 'm1', createdAt: mkDate(2026, 12, 1, 9) },
    { id: 'm2', createdAt: mkDate(2026, 12, 2, 23) },
    { id: 'm3', createdAt: mkDate(2026, 12, 5, 14) },
    { id: 'm4', createdAt: '' },
  ];

  assert.equal(toLocalDateKey(sample[0].createdAt), '2026-12-01');
  assert.equal(filterSubmissionsByDate(sample, {}).length, 4);
  assert.deepEqual(
    filterSubmissionsByDate(sample, { startDate: '2026-12-01', endDate: '2026-12-02' }).map((m) => m.id),
    ['m1', 'm2']
  );
  assert.deepEqual(
    filterSubmissionsByDate(sample, { startDate: '2026-12-02', endDate: '2026-12-02' }).map((m) => m.id),
    ['m2']
  );
  assert.deepEqual(
    filterSubmissionsByDate(sample, { startDate: '2026-12-05', endDate: '2026-12-01' }).map((m) => m.id),
    ['m1', 'm2', 'm3']
  );
  assert.deepEqual(
    filterSubmissionsByDate(sample, { startDate: '2026-12-02', endDate: '' }).map((m) => m.id),
    ['m2', 'm3']
  );

  const many = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 }));
  const page1 = paginateItems(many, 1, 10);
  assert.equal(page1.items.length, 10);
  assert.equal(page1.totalPages, 3);
  assert.equal(page1.startIndex, 0);
  assert.equal(page1.endIndex, 10);

  const page3 = paginateItems(many, 3, 10);
  assert.equal(page3.items.length, 5);
  assert.equal(page3.items[0].id, 21);

  const clampedHigh = paginateItems(many, 99, 10);
  assert.equal(clampedHigh.page, 3);
  assert.equal(clampedHigh.items.length, 5);

  const clampedLow = paginateItems(many, 0, 10);
  assert.equal(clampedLow.page, 1);

  const userList = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }));
  const subPage1 = paginateItems(userList, 1, 5);
  assert.equal(subPage1.items.length, 5);
  assert.equal(subPage1.totalPages, 3);
  assert.equal(subPage1.startIndex, 0);
  assert.equal(subPage1.endIndex, 5);

  const subPage3 = paginateItems(userList, 3, 5);
  assert.equal(subPage3.items.length, 2);
  assert.equal(subPage3.items[0].id, 11);

  const mixedSubmissions = [
    { id: 's1', status: 'approved' },
    { id: 's2', status: 'rejected' },
    { id: 's3', status: 'pending' },
    { id: 's4', status: 'approved' },
    { id: 's5', status: 'rejected' },
    { id: 's6', status: 'rejected' },
    { id: 's7', status: 'rejected' },
    { id: 's8', status: 'rejected' },
    { id: 's9', status: 'rejected' },
  ];
  assert.equal(filterSubmissionsByStatus(mixedSubmissions, 'all').length, 9);
  assert.deepEqual(
    filterSubmissionsByStatus(mixedSubmissions, 'approved').map((s) => s.id),
    ['s1', 's4']
  );
  const rejectedOnly = filterSubmissionsByStatus(mixedSubmissions, 'rejected');
  assert.equal(rejectedOnly.length, 6);
  const rejectedPage2 = paginateItems(rejectedOnly, 2, 5);
  assert.equal(rejectedPage2.items.length, 1);
  assert.equal(rejectedPage2.items[0].id, 's9');

  const submissionsSource = await fs.readFile(
    path.join(rootDir, 'src', 'components', 'SubmissionsModal.jsx'),
    'utf8'
  );
  assert.match(submissionsSource, /const PAGE_SIZE = 5;/);
  assert.match(submissionsSource, /filterSubmissionsByStatus\(items,\s*statusFilter\)/);
  assert.match(submissionsSource, /paginateItems\(filteredItems,\s*page,\s*PAGE_SIZE\)/);
  assert.match(submissionsSource, /All submissions/);
  assert.match(submissionsSource, /Approved/);
  assert.match(submissionsSource, /Rejected/);
  assert.match(submissionsSource, /aria-label="Previous submissions page"/);
  assert.match(submissionsSource, /aria-label="Next submissions page"/);
});

test('unconfigured Firebase rejects writes and has no demo backdoor fallback', async () => {
  assert.equal(firebaseReady, false);
  assert.equal(isImageUploadEnabled(), false);

  assert.deepEqual(await listApprovedMyths(), []);
  assert.deepEqual(await listStoryComments('manananggal'), {
    comments: [],
    repliesByRoot: {},
    nextCursor: null,
    hasMore: false,
  });
  assert.deepEqual(await listStoryReviews('manananggal'), {
    reviews: [],
    average: 0,
    count: 0,
  });

  await assert.rejects(() => signInAsGuest(), /temporarily unavailable/i);
  await assert.rejects(
    () => signInWithEmail({ email: 'admin@example.com', password: 'password123' }),
    /temporarily unavailable/i
  );
  await assert.rejects(
    () => registerExplorer({ name: 'Lakan Test', email: 'lakan@example.com', password: 'password123' }),
    /temporarily unavailable/i
  );
  await assert.rejects(
    () => resendVerificationEmail({ email: 'lakan@example.com', password: 'password123' }),
    /temporarily unavailable/i
  );
  await assert.rejects(
    () =>
      submitMyth(
        { uid: 'u1', role: 'user', isAnonymous: false },
        {
          title: 'Sarangay of Ilocos',
          author: 'Lakan Test',
          story: 'A horned guardian creature said to protect hidden treasures deep in the northern hills.',
          lat: 17.57,
          lng: 120.38,
          type: 'land',
        }
      ),
    /temporarily unavailable/i
  );
  await assert.rejects(
    () =>
      createComment({
        storyId: 'manananggal',
        user: { uid: 'u1', role: 'user', isAnonymous: false, name: 'Lakan Test' },
        authorName: 'Lakan Test',
        body: 'Heard this story in Antique!',
      }),
    /temporarily unavailable/i
  );
  await assert.rejects(
    () =>
      saveReview({
        storyId: 'tikbalang',
        user: { uid: 'u1', role: 'user', isAnonymous: false },
        rating: 5,
        category: 'appreciation',
        feedback: 'Known across Southern Tagalog forested trails.',
      }),
    /temporarily unavailable/i
  );
});

test('formatAtmosphereSummary produces one combined message without clock times', () => {
  const landSummary = formatAtmosphereSummary({
    weather: { temperature: 24, label: 'Misty fog', dayPeriod: 'Night', icon: '🌫', windSpeed: 8 },
    marine: null,
    moonPhase: { name: 'Full Moon', icon: '🌕' },
  });
  assert.equal(landSummary.text, '24°C · Misty fog · Night · 🌕 Full Moon');
  assert.doesNotMatch(landSummary.text, /\b(AM|PM|PHT)\b/);

  const seaSummary = formatAtmosphereSummary({
    weather: { temperature: 28, label: 'Light drizzle', dayPeriod: 'Day', icon: '🌦', windSpeed: 12 },
    marine: { waveHeight: 0.86, seaState: 'Gentle swell', compass: 'E' },
    moonPhase: { name: 'Waxing Crescent', icon: '🌒' },
  });
  assert.equal(seaSummary.text, '28°C · Light drizzle · Day · 🌒 Waxing Crescent · 🌊 0.86 m');
});

test('3D encounter environment renders misty fog, light drizzle, thunderstorm, and moon phase', () => {
  assert.equal(classifyWeatherCode(0), 'clear');
  assert.equal(classifyWeatherCode(3), 'overcast');
  assert.equal(classifyWeatherCode(45), 'mist');
  assert.equal(classifyWeatherCode(48), 'dense_fog');
  assert.equal(classifyWeatherCode(51), 'light_drizzle');
  assert.equal(classifyWeatherCode(63), 'heavy_rain');
  assert.equal(classifyWeatherCode(95), 'thunderstorm');

  const env = makeEnvironment();

  // Misty fog at Night with Full Moon
  setAtmosphereTint(env, {
    isDay: 0,
    weatherCode: 45,
    windSpeed: 10,
    moonPhase: { name: 'Full Moon', icon: '🌕' },
  });
  assert.equal(env.mistGroup.visible, true);
  assert.equal(env.rainLines.visible, false);
  assert.equal(env.moonGroup.visible, true);
  assert.equal(env.moonShadow.visible, false);
  assert.equal(env.scene.fog.near, 7);
  assert.equal(env.scene.fog.far, 36);
  updateEncounterAtmosphere(env, 1.0, 0.016, true);

  // Light drizzle during Day
  setAtmosphereTint(env, {
    isDay: 1,
    weatherCode: 51,
    windSpeed: 14,
    moonPhase: { name: 'First Quarter', icon: '🌓' },
  });
  assert.equal(env.rainLines.visible, true);
  assert.equal(env.rainLines.geometry.drawRange.count, 95 * 2);
  assert.equal(env.moonGroup.visible, false);
  assert.equal(env.cloudGroup.visible, true);
  updateEncounterAtmosphere(env, 2.0, 0.016, true);

  // Thunderstorm
  setAtmosphereTint(env, { isDay: 0, weatherCode: 95, windSpeed: 28, moonPhase: { name: 'New Moon', icon: '🌑' } });
  assert.equal(env.rainLines.visible, true);
  assert.equal(env.rainLines.geometry.drawRange.count, 320 * 2);
  assert.equal(env.moonShadow.visible, true);
  updateEncounterAtmosphere(env, 5.42, 0.016, true);

  for (const tex of env.textures) tex.dispose();
});

test('modal focus trap preserves typing focus in ConfirmModal reason textarea', async () => {
  const trapSource = await fs.readFile(
    path.join(rootDir, 'src', 'hooks', 'useModalFocusTrap.js'),
    'utf8'
  );
  assert.match(trapSource, /\},\s*\[isOpen\]\);/);
  assert.match(trapSource, /container\.contains\(document\.activeElement\)/);
  assert.match(trapSource, /data-autofocus/);

  const confirmSource = await fs.readFile(
    path.join(rootDir, 'src', 'components', 'ConfirmModal.jsx'),
    'utf8'
  );
  assert.doesNotMatch(confirmSource, /\[inputValue,\s*request\]/);
  assert.match(confirmSource, /id="confirm-reason-input"[\s\S]*data-autofocus/);
});

test('atlas-style.json defines zoom-gated Philippine region and city labels', async () => {
  const stylePath = path.join(rootDir, 'public', 'assets', 'atlas-style.json');
  const style = JSON.parse(await fs.readFile(stylePath, 'utf8'));

  const regionsSource = style.sources['ph-regions'];
  assert.equal(regionsSource?.type, 'geojson');
  assert.equal(regionsSource?.buffer, 256);
  assert.equal(regionsSource?.data?.type, 'FeatureCollection');
  assert.equal(regionsSource?.data?.features?.length, 18);

  for (const feature of regionsSource.data.features) {
    assert.ok(typeof feature.properties?.name === 'string' && feature.properties.name.trim().length > 0);
    const [lng, lat] = feature.geometry?.coordinates || [];
    assert.ok(lng >= PH_BOUNDS[0][0] && lng <= PH_BOUNDS[1][0]);
    assert.ok(lat >= PH_BOUNDS[0][1] && lat <= PH_BOUNDS[1][1]);
  }

  const labelIds = ['island-label', 'town-label', 'province-label', 'ph-region-label', 'city-label'];
  const indices = new Map();
  for (const id of labelIds) {
    const idx = style.layers.findIndex((layer) => layer.id === id);
    assert.ok(idx !== -1, `Missing symbol layer ${id}`);
    indices.set(id, idx);
    const layer = style.layers[idx];
    assert.equal(layer.type, 'symbol');
    assert.ok(layer.minzoom >= 6.4, `${id} should stay hidden when zoomed far out`);
    const opacityExpr = layer.paint?.['text-opacity'];
    assert.ok(Array.isArray(opacityExpr) && opacityExpr[0] === 'interpolate', `${id} needs zoom opacity`);
    assert.equal(opacityExpr[3], layer.minzoom);
    assert.equal(opacityExpr[4], 0);
  }

  const regionLayer = style.layers[indices.get('ph-region-label')];
  assert.equal(regionLayer.layout?.['text-allow-overlap'], true);
  assert.equal(regionLayer.layout?.['text-ignore-placement'], true);

  const cityLayer = style.layers[indices.get('city-label')];
  assert.match(JSON.stringify(cityLayer.filter), /"settlement"/);
  assert.match(JSON.stringify(cityLayer.filter), /"city"/);
  assert.match(JSON.stringify(cityLayer.filter), /"PH"/);

  const townLayer = style.layers[indices.get('town-label')];
  assert.match(JSON.stringify(townLayer.filter), /"settlement"/);
  assert.match(JSON.stringify(townLayer.filter), /"town"/);
  assert.match(JSON.stringify(townLayer.filter), /"village"/);
  assert.match(JSON.stringify(townLayer.filter), /"PH"/);

  assert.ok(indices.get('city-label') > indices.get('island-label'));
  assert.ok(indices.get('city-label') > indices.get('town-label'));
  assert.ok(indices.get('ph-region-label') > indices.get('island-label'));
  assert.ok(indices.get('ph-region-label') > indices.get('town-label'));
});
