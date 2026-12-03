# Mythika — Philippine Mythology Interactive Atlas

An interactive Philippine folklore atlas built with **React 19**, **Vite**, **Mapbox GL JS v3.35.2**, **Three.js r160**, and **Firebase (Free Spark Plan: Hosting, Authentication, Cloud Firestore)**.

## Key Features

- **Full-Screen Archival Map & WebGL Engine:** Full-viewport (`100vw`) interactive Mapbox GL map with custom GLSL ocean wake shaders using pre-baked Philippine coastal distance fields (`public/assets/ph-distance-field.png/.json`), local coastline GeoJSON, bundled Terrarium elevation tiles (`public/assets/elevation/{z}/{x}/{y}.png`), and wind-driven drifting clouds.
- **Hideable Story Atlas Sidebar with Pagination:** Left Story Atlas panel overlays the map cleanly and can be collapsed (`← Hide` / `✧ Story atlas →`) to reveal the full archipelago without leaving blank space. Includes 10-card arrow pagination, keyword search, category filters (`All stories`, `Land spirits`, `Sea creatures`, `Community tales`), and `Saved` bookmarks.
- **17 Built-In Creatures & Dynamic Baked Gallery:** `scripts/bake-gallery.mjs` runs automatically before `npm run dev` and `npm run build` (`predev` / `prebuild`), scanning `public/assets/` and generating `public/assets/gallery.json` with zero hardcoded image paths in `src/engine/config.js`.
- **Interactive 3D Creature Encounter Studio (`src/engine/encounter-scene.js`):** Low-poly 3D habitats synced in real time with live atmospheric conditions — clear skies, partly cloudy, overcast, misty fog, dense fog, light drizzle, light/heavy rain, thunderstorms with lightning flashes, day/night lighting, stars, 8-phase lunar geometry, wind speed, and coastal wave bobbing.
- **City / Region Default Locations & Live Pin Sync:** All built-in and community myths display **City / Region** names (backed by Mapbox Geocoding API v6 and a Philippine city/region fallback table in `src/utils/format.js`) instead of raw coordinates. Editing the `City / Region` field in the submission form automatically snaps the pinned location to the closest matching place in the Philippines.
- **Unified Atmosphere Pill:** Both the Story Reader and the 3D Creature Encounter header display a single combined summary pill (temperature, weather phenomenon, Day/Night, lunar phase, and wave height for sea creatures).
- **Role-Based Auth & Email Verification (Firebase Spark Plan):**
  - **Guests** (automatic Anonymous Auth): Read stories, live weather/cultural context, discussions, and reviews; prompted with a Sign In / Create Explorer Account invitation when trying to comment or reply.
  - **Explorers** (`role: "user"`, email-verified self-registration): Save bookmarks, drop pins to share local myths, edit their own `pending` or returned submissions before approval, join nested discussions, and submit 1–5 star reviews.
  - **Administrators** (`users/{uid}.role === "admin"`): Hidden role resolved automatically on sign in (no admin option shown in the Sign In modal).
- **Endless Nested Discussions & Categorized Reviews:**
  - **Discussions:** Paginated top-level threads (`20/page`) with endless nested replies (`rootId` indexing, capped 3-level visual indentation, `↳ Replying to` context tags), Facebook-style `⋯` ellipsis menu on main comments (`Hide / Show replies`, `Pin / Unpin`, `Edit`, `Delete`), whole-branch deletion for main comments, and single-reply deletion that preserves surviving child replies.
  - **Reviews:** One categorized 1–5 star review per account per creature (`Appreciation`, `Regional variant`, `Historical context`, `Source suggestion`, `Correction`), filter chips, Official Admin Feedback badges, and Admin highlights.
- **The Keeper's Desk (Admin Dashboard):**
  - **Submissions Tab:** Status filter (`Awaiting review`, `Needs revision`, `Published`, `Declined`, `All statuses`), funnel-icon Date Range Calendar filter, expandable submission cards (showing creature name, submitting account, place, and date submitted when collapsed), 10-card arrow pagination, and centered confirmation modals for every moderation action (`Approve`, `Request revision`, `Reject`, `Remove submission`).
  - **Accounts Tab:** Role summary counts and filter separating **Explorers / Guests** from **Administrators**, 10-card arrow pagination, and centered confirmation before removing profile records.
- **Centered Archival Modals:** All modals and confirmation dialogs (`src/components/ConfirmModal.jsx`) are centered on screen with stacked focus/Escape handling and zero browser-native `window.confirm`/`alert` popups.

## External APIs & Integrations

| Service | Module | API Key Needed | Purpose |
| :--- | :--- | :--- | :--- |
| **Mapbox GL & Geocoding v6** | `src/components/MapCanvas.jsx`, `src/services/externalApis.js` | `VITE_MAPBOX_TOKEN` (`pk.*`) | Map rendering, reverse geocoding on pin drop, and PH forward geocoding on City / Region edit |
| **Open-Meteo Weather API** | `src/services/externalApis.js` | None (keyless, CC BY 4.0) | Live temperature, weather phenomena, wind speed, and day/night state (15 min cache) |
| **Open-Meteo Marine API** | `src/services/externalApis.js` | None (keyless) | Live wave height, swell height, and compass direction for sea creatures (15 min cache) |
| **Sunrise-Sunset API** | `src/services/externalApis.js` | None (keyless) | Philippine solar twilight context paired with live 8-phase lunar calculation |
| **Wikipedia REST API** | `src/services/externalApis.js` | None (keyless) | Verified Philippine folklore cultural summaries in the Story Reader |
| **Wikimedia Commons API** | `src/services/externalApis.js` | None (keyless) | Verified archival folklore gallery thumbnails and attributions |
| **Open Library Search API** | `src/services/externalApis.js` | None (keyless) | Curated Philippine folklore reference books and cover thumbnails |
| **Cloudinary Unsigned Upload** | `src/services/imageUpload.js` | Optional (`VITE_CLOUDINARY_*`) | PNG/JPEG/WebP image uploads up to 5 MB for community myth submissions |

## Project Structure

```text
WebSystems-Final---MythMap/
├── README.md
└── Myths Map/
    ├── index.html                  # App entry point (Mythika)
    ├── package.json                # React 19, Vite 6, Firebase 11 scripts & deps
    ├── firebase.json               # Firebase Hosting & Emulator configuration
    ├── firestore.rules             # Strict Spark-plan RBAC & schema validation
    ├── firestore.indexes.json      # Composite indexes for myths & nested comments
    ├── scripts/
    │   ├── bake-gallery.mjs        # Pre-dev/pre-build manifest generator -> gallery.json
    │   └── bake-distance-field.mjs # Coastal distance field baker
    ├── public/assets/              # Coastlines, Terrarium DEM tiles, fonts, Mapbox, art
    ├── src/
    │   ├── components/             # Header, Auth, Sidebar, Map, StoryReader, Discussion, Reviews, Admin Dashboard, ConfirmModal
    │   ├── config/appConfig.js     # Environment variable loader
    │   ├── engine/                 # Three.js world, shaders, creatures, 3D encounter studio
    │   ├── hooks/                  # Stacked modal focus trap
    │   ├── services/               # Firebase Auth/Firestore API, External APIs, Cloudinary adapter
    │   ├── styles/atlas.css        # Archival parchment-and-ink styles
    │   └── utils/format.js         # City/Region matching, date filters, pagination, formatters
    └── tests/                      # Node test suite (npm test)
```

## Quick Start

1. Navigate into the app folder and install dependencies:
   ```sh
   cd "Myths Map"
   npm install
   ```
2. Copy `.env.example` to `.env` and configure your keys (`VITE_MAPBOX_TOKEN`, `VITE_FIREBASE_*`, and optional `VITE_CLOUDINARY_*`).
3. Start the development server (automatically runs `bake:gallery` to update `public/assets/gallery.json`):
   ```sh
   npm run dev
   ```
4. Run unit tests:
   ```sh
   npm test
   ```
5. Build for production:
   ```sh
   npm run build
   ```
6. Preview locally or deploy with Firebase CLI:
   ```sh
   firebase emulators:start --only hosting,auth,firestore
   firebase deploy --only firestore:rules,firestore:indexes
   firebase deploy
   ```

## Setting Up an Admin Account

Administrator accounts are resolved automatically from Firestore when signing in — no role selector is exposed in the Sign In form. All self-registered accounts start with `role: "user"` (enforced in `firestore.rules`). To promote an account to Administrator, open **Cloud Firestore** in the Firebase Console (or Emulator UI) and set `users/{uid}.role` to `"admin"`.
