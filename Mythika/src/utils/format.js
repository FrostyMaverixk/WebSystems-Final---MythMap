const PH_LOCATION_ANCHORS = Object.freeze([
  { lat: 20.449, lng: 121.970, label: 'Basco, Batanes' },
  { lat: 18.198, lng: 120.594, label: 'Laoag, Ilocos Norte' },
  { lat: 17.575, lng: 120.387, label: 'Vigan, Ilocos Sur' },
  { lat: 17.613, lng: 121.727, label: 'Tuguegarao, Cagayan' },
  { lat: 16.402, lng: 120.596, label: 'Baguio, Benguet' },
  { lat: 17.434, lng: 121.773, label: 'Cabagan, Isabela' },
  { lat: 16.043, lng: 120.333, label: 'Dagupan, Pangasinan' },
  { lat: 15.486, lng: 120.966, label: 'Cabanatuan, Nueva Ecija' },
  { lat: 15.759, lng: 121.560, label: 'Baler, Aurora' },
  { lat: 15.028, lng: 120.693, label: 'San Fernando, Pampanga' },
  { lat: 14.599, lng: 120.984, label: 'Manila, Metro Manila' },
  { lat: 14.676, lng: 121.044, label: 'Quezon City, Metro Manila' },
  { lat: 14.555, lng: 121.024, label: 'Makati, Metro Manila' },
  { lat: 14.115, lng: 120.962, label: 'Tagaytay, Cavite' },
  { lat: 14.212, lng: 121.165, label: 'Calamba, Laguna' },
  { lat: 13.756, lng: 121.058, label: 'Batangas City, Batangas' },
  { lat: 13.937, lng: 121.617, label: 'Lucena, Quezon' },
  { lat: 12.835, lng: 120.880, label: 'Sablayan, Occidental Mindoro' },
  { lat: 13.412, lng: 121.180, label: 'Calapan, Oriental Mindoro' },
  { lat: 9.835, lng: 118.738, label: 'Puerto Princesa, Palawan' },
  { lat: 13.621, lng: 123.194, label: 'Naga, Camarines Sur' },
  { lat: 13.139, lng: 123.744, label: 'Legazpi, Albay' },
  { lat: 13.500, lng: 123.800, label: 'Lagonoy Gulf, Bicol Region' },
  { lat: 12.371, lng: 123.625, label: 'Masbate, Bicol Region' },
  { lat: 12.499, lng: 124.638, label: 'Catarman, Northern Samar' },
  { lat: 11.244, lng: 125.004, label: 'Tacloban, Leyte' },
  { lat: 11.967, lng: 121.925, label: 'Boracay, Aklan' },
  { lat: 11.585, lng: 122.751, label: 'Roxas, Capiz' },
  { lat: 10.720, lng: 122.562, label: 'Iloilo City, Western Visayas' },
  { lat: 10.677, lng: 122.951, label: 'Bacolod, Negros Occidental' },
  { lat: 9.307, lng: 123.305, label: 'Dumaguete, Negros Oriental' },
  { lat: 9.214, lng: 123.515, label: 'Siquijor, Central Visayas' },
  { lat: 10.316, lng: 123.885, label: 'Cebu City, Central Visayas' },
  { lat: 9.650, lng: 123.853, label: 'Tagbilaran, Bohol' },
  { lat: 9.848, lng: 126.046, label: 'Siargao, Surigao del Norte' },
  { lat: 9.789, lng: 125.495, label: 'Surigao City, Caraga' },
  { lat: 8.947, lng: 125.541, label: 'Butuan, Agusan del Norte' },
  { lat: 8.599, lng: 125.915, label: 'Prosperidad, Agusan del Sur' },
  { lat: 9.173, lng: 124.729, label: 'Mambajao, Camiguin' },
  { lat: 8.454, lng: 124.632, label: 'Cagayan de Oro, Northern Mindanao' },
  { lat: 8.228, lng: 124.245, label: 'Iligan, Lanao del Norte' },
  { lat: 8.003, lng: 124.293, label: 'Marawi, Lanao del Sur' },
  { lat: 8.587, lng: 123.341, label: 'Dipolog, Zamboanga del Norte' },
  { lat: 6.921, lng: 122.079, label: 'Zamboanga City, Zamboanga Peninsula' },
  { lat: 7.224, lng: 124.246, label: 'Cotabato City, BARMM' },
  { lat: 6.633, lng: 124.602, label: 'Isulan, Sultan Kudarat' },
  { lat: 6.116, lng: 125.172, label: 'General Santos, SOCCSKSARGEN' },
  { lat: 7.191, lng: 125.455, label: 'Davao City, Davao Region' },
  { lat: 6.955, lng: 126.217, label: 'Mati, Davao Oriental' },
  { lat: 6.052, lng: 121.002, label: 'Jolo, Sulu' },
]);

function stringSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigramsA.set(gram, (bigramsA.get(gram) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigramsA.get(gram) || 0;
    if (count > 0) {
      matches++;
      bigramsA.set(gram, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

export function matchPhilippineLocation(query) {
  const clean = String(query || '')
    .toLowerCase()
    .replace(/[,.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length < 2) return null;

  const queryTokens = clean.split(/\s+/).filter((t) => t.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const anchor of PH_LOCATION_ANCHORS) {
    const normLabel = anchor.label
      .toLowerCase()
      .replace(/[,.-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const primary = anchor.label.split(',')[0].trim().toLowerCase();
    const labelTokens = normLabel.split(/\s+/).filter(Boolean);

    let score = 0;
    if (clean === normLabel) score += 120;
    else if (clean === primary) score += 105;
    else if (normLabel.startsWith(clean)) score += 85;
    else if (normLabel.includes(clean)) score += 65;

    let tokenTotal = 0;
    for (const qt of queryTokens) {
      let bestTokenScore = 0;
      for (const lt of labelTokens) {
        let s = 0;
        if (qt === lt) s = 50;
        else if (lt.startsWith(qt) || qt.startsWith(lt)) s = 35;
        else s = Math.round(stringSimilarity(qt, lt) * 45);
        if (s > bestTokenScore) bestTokenScore = s;
      }
      tokenTotal += bestTokenScore;
    }
    score += queryTokens.length > 0 ? tokenTotal / queryTokens.length : 0;

    if (score > bestScore) {
      bestScore = score;
      best = anchor;
    }
  }

  return best && bestScore >= 18 ? { lat: best.lat, lng: best.lng, label: best.label } : null;
}

export function fallbackPhilippineRegion(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') {
    return 'Philippines';
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return 'Philippines';
  const cosLat = Math.cos((numLat * Math.PI) / 180);
  let best = PH_LOCATION_ANCHORS[0];
  let bestDist = Infinity;
  for (const anchor of PH_LOCATION_ANCHORS) {
    const dist = Math.hypot(numLat - anchor.lat, (numLng - anchor.lng) * cosLat);
    if (dist < bestDist) {
      bestDist = dist;
      best = anchor;
    }
  }
  return best.label;
}

export function locationLabel(myth) {
  const explicit = typeof myth?.region === 'string' ? myth.region.trim() : '';
  if (explicit) return explicit;
  if (
    myth &&
    myth.lat !== null &&
    myth.lat !== undefined &&
    myth.lat !== '' &&
    myth.lng !== null &&
    myth.lng !== undefined &&
    myth.lng !== '' &&
    Number.isFinite(Number(myth.lat)) &&
    Number.isFinite(Number(myth.lng))
  ) {
    return fallbackPhilippineRegion(Number(myth.lat), Number(myth.lng));
  }
  return 'Philippines';
}

export function kindLabel(myth) {
  return myth?.type === 'sea' ? 'Sea deity' : 'Land spirit';
}

export function coordinatesLabel(myth) {
  if (!myth || !Number.isFinite(Number(myth.lat)) || !Number.isFinite(Number(myth.lng))) return '';
  return `${Number(myth.lat).toFixed(3)}° N, ${Number(myth.lng).toFixed(3)}° E`;
}

export function dateLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function dateTimeLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function roleLabel(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'user') return 'Explorer';
  return 'Guest';
}

export function statusLabel(status) {
  switch (status) {
    case 'approved':
      return 'Approved';
    case 'needs_revision':
    case 'rejected':
      return 'Rejected';
    case 'removed':
      return 'Removed';
    default:
      return 'Awaiting review';
  }
}

export function formatAtmosphereSummary({ weather, marine, moonPhase } = {}) {
  if (weather) {
    const parts = [`${weather.temperature}°C`, weather.label, weather.dayPeriod];
    if (moonPhase?.name) parts.push(`${moonPhase.icon} ${moonPhase.name}`);
    if (marine?.waveHeight != null) parts.push(`🌊 ${marine.waveHeight} m`);

    const tipParts = [`Wind ${Math.round(weather.windSpeed || 0)} km/h`];
    if (marine?.seaState) tipParts.push(`${marine.seaState} (${marine.compass})`);
    tipParts.push('Open-Meteo.com');

    return {
      icon: weather.icon,
      text: parts.join(' · '),
      tooltip: tipParts.join(' · '),
    };
  }

  if (moonPhase?.name) {
    const parts = [`${moonPhase.icon} ${moonPhase.name}`];
    if (marine?.waveHeight != null) parts.push(`🌊 ${marine.waveHeight} m`);
    return {
      icon: moonPhase.icon,
      text: parts.join(' · '),
      tooltip: 'Current lunar phase',
    };
  }

  return null;
}

export function toLocalDateKey(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function filterSubmissionsByDate(items = [], { startDate = '', endDate = '' } = {}) {
  if (!Array.isArray(items)) return [];
  let start = String(startDate || '').trim();
  let end = String(endDate || '').trim();
  if (!start && !end) return items;
  if (start && end && start > end) {
    [start, end] = [end, start];
  }
  return items.filter((item) => {
    const key = toLocalDateKey(item?.createdAt);
    if (!key) return false;
    if (start && key < start) return false;
    if (end && key > end) return false;
    return true;
  });
}

export function filterSubmissionsByStatus(items = [], statusFilter = 'all') {
  if (!Array.isArray(items)) return [];
  if (!statusFilter || statusFilter === 'all') return items;
  return items.filter((item) => {
    const normalized = item?.status === 'needs_revision' ? 'rejected' : item?.status;
    return normalized === statusFilter;
  });
}

export function paginateItems(items = [], page = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Number(pageSize) || 10);
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / size));
  const rawPage = Number(page);
  const currentPage = Math.min(totalPages, Math.max(1, Number.isFinite(rawPage) ? Math.floor(rawPage) : 1));
  const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * size;
  const slice = list.slice(startIndex, startIndex + size);
  const endIndex = startIndex + slice.length;
  return {
    items: slice,
    page: currentPage,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
  };
}
