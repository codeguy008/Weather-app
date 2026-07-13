/* ============================================================
   SkyPulse Weather App — app.js
   Uses Open-Meteo (weather) + Open-Meteo Geocoding (city search)
   No API key required!
   ============================================================ */

'use strict';

// ── State ──────────────────────────────────────────────────────
const state = {
  unit: 'C',          // 'C' or 'F'
  lastLat: null,
  lastLon: null,
  lastCity: null,
  lastCountry: null,
  currentWeatherData: null,
  searchTimeout: null,
  retryFn: null,
};

// ── DOM References ──────────────────────────────────────────────
const $ = id => document.getElementById(id);
const body          = $('app-body');
const unitToggle    = $('unit-toggle');
const unitLabel     = $('unit-label');
const locateBtn     = $('locate-btn');
const cityInput     = $('city-input');
const clearBtn      = $('clear-btn');
const suggestions   = $('suggestions');
const welcomeScreen = $('welcome-screen');
const skeletonScreen= $('skeleton-screen');
const weatherDash   = $('weather-dashboard');
const errorScreen   = $('error-screen');
const errorMsg      = $('error-msg');
const retryBtn      = $('retry-btn');
const particles     = $('particles');

// ── Weather Code Mapping ────────────────────────────────────────
const WMO_CODES = {
  0:  { label: 'Clear Sky',            icon: '☀️',  theme: 'sunny' },
  1:  { label: 'Mainly Clear',         icon: '🌤️', theme: 'sunny' },
  2:  { label: 'Partly Cloudy',        icon: '⛅',  theme: 'cloudy' },
  3:  { label: 'Overcast',             icon: '☁️',  theme: 'cloudy' },
  45: { label: 'Foggy',               icon: '🌫️', theme: 'foggy'  },
  48: { label: 'Icy Fog',             icon: '🌫️', theme: 'foggy'  },
  51: { label: 'Light Drizzle',        icon: '🌦️', theme: 'rainy'  },
  53: { label: 'Moderate Drizzle',     icon: '🌦️', theme: 'rainy'  },
  55: { label: 'Dense Drizzle',        icon: '🌧️', theme: 'rainy'  },
  61: { label: 'Slight Rain',          icon: '🌧️', theme: 'rainy'  },
  63: { label: 'Moderate Rain',        icon: '🌧️', theme: 'rainy'  },
  65: { label: 'Heavy Rain',           icon: '🌧️', theme: 'rainy'  },
  71: { label: 'Slight Snowfall',      icon: '🌨️', theme: 'snowy'  },
  73: { label: 'Moderate Snowfall',    icon: '❄️',  theme: 'snowy'  },
  75: { label: 'Heavy Snowfall',       icon: '❄️',  theme: 'snowy'  },
  77: { label: 'Snow Grains',          icon: '🌨️', theme: 'snowy'  },
  80: { label: 'Slight Showers',       icon: '🌦️', theme: 'rainy'  },
  81: { label: 'Moderate Showers',     icon: '🌧️', theme: 'rainy'  },
  82: { label: 'Violent Showers',      icon: '⛈️',  theme: 'thunderstorm' },
  85: { label: 'Slight Snow Showers',  icon: '🌨️', theme: 'snowy'  },
  86: { label: 'Heavy Snow Showers',   icon: '❄️',  theme: 'snowy'  },
  95: { label: 'Thunderstorm',         icon: '⛈️',  theme: 'thunderstorm' },
  96: { label: 'Thunderstorm + Hail',  icon: '⛈️',  theme: 'thunderstorm' },
  99: { label: 'Thunderstorm + Hail',  icon: '⛈️',  theme: 'thunderstorm' },
};

function getWMO(code) {
  return WMO_CODES[code] || { label: 'Unknown', icon: '🌡️', theme: 'cloudy' };
}

// ── Wind Direction ──────────────────────────────────────────────
function degToCompass(deg) {
  const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

// ── Temperature Conversion ──────────────────────────────────────
function toDisplayTemp(celsius) {
  if (state.unit === 'F') return Math.round(celsius * 9/5 + 32);
  return Math.round(celsius);
}
function tempStr(celsius) {
  return `${toDisplayTemp(celsius)}°${state.unit}`;
}

// ── Time Formatting ─────────────────────────────────────────────
function formatTime(isoString) {
  const d = new Date(isoString);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function formatHour(isoString) {
  const d = new Date(isoString);
  const now = new Date();
  if (d.getHours() === now.getHours() && d.toDateString() === now.toDateString()) return 'Now';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
}
function formatDay(dateStr, index) {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  const d = new Date(dateStr);
  return d.toLocaleDateString([], { weekday: 'long' });
}

// ── UI State Helpers ────────────────────────────────────────────
function showScreen(name) {
  welcomeScreen.classList.add('hidden');
  skeletonScreen.classList.add('hidden');
  weatherDash.classList.add('hidden');
  errorScreen.classList.add('hidden');
  if (name === 'welcome') welcomeScreen.classList.remove('hidden');
  else if (name === 'skeleton') skeletonScreen.classList.remove('hidden');
  else if (name === 'dashboard') weatherDash.classList.remove('hidden');
  else if (name === 'error') errorScreen.classList.remove('hidden');
}

function setBodyTheme(theme, isNight) {
  const themes = ['weather-sunny','weather-cloudy','weather-rainy','weather-snowy','weather-night','weather-thunderstorm','weather-foggy'];
  body.classList.remove(...themes);
  body.classList.add(isNight ? 'weather-night' : `weather-${theme}`);
  renderParticles(isNight ? 'night' : theme);
}

// ── Particles / Animations ──────────────────────────────────────
function renderParticles(theme) {
  particles.innerHTML = '';
  const count = { rainy: 60, snowy: 50, thunderstorm: 40, night: 80 }[theme] || 0;
  if (!count) return;

  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'particle';

    if (theme === 'night') {
      // Stars
      const size = Math.random() * 3 + 1;
      Object.assign(p.style, {
        width: size + 'px', height: size + 'px',
        left: Math.random() * 100 + '%',
        top: Math.random() * 100 + '%',
        background: '#ffffff',
        borderRadius: '50%',
        animation: `twinkle ${2 + Math.random() * 4}s ease-in-out ${Math.random() * 4}s infinite`,
        position: 'absolute',
        opacity: Math.random() * 0.8 + 0.2,
      });
    } else if (theme === 'snowy') {
      // Snowflakes
      const size = Math.random() * 8 + 4;
      Object.assign(p.style, {
        width: size + 'px', height: size + 'px',
        left: Math.random() * 100 + '%',
        background: 'white',
        animationDuration: (4 + Math.random() * 6) + 's',
        animationDelay: (Math.random() * 5) + 's',
        opacity: 0.7,
      });
    } else if (theme === 'rainy' || theme === 'thunderstorm') {
      // Raindrops
      Object.assign(p.style, {
        width: '2px',
        height: (10 + Math.random() * 10) + 'px',
        left: Math.random() * 110 + '%',
        background: 'rgba(174, 214, 241, 0.6)',
        borderRadius: '1px',
        animationDuration: (0.6 + Math.random() * 0.8) + 's',
        animationDelay: (Math.random() * 2) + 's',
        transform: 'rotate(15deg)',
      });
    }
    particles.appendChild(p);
  }
}

// ── Search (Geocoding) ──────────────────────────────────────────
async function searchCities(query) {
  if (!query || query.length < 2) {
    closeSuggestions();
    return;
  }
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
    const res = await fetch(url);
    const data = await res.json();
    if (!data.results || data.results.length === 0) {
      closeSuggestions();
      return;
    }
    renderSuggestions(data.results);
  } catch {
    closeSuggestions();
  }
}

async function selectFirstSuggestionOrSearch(query) {
  if (!query || query.length < 2) return;
  const firstItem = suggestions.querySelector('.suggestion-item');
  if (firstItem) {
    firstItem.click();
    return;
  }
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.results && data.results.length > 0) {
      selectCity(data.results[0]);
    } else {
      showError(`No results found for "${query}"`);
    }
  } catch {
    showError('Search failed. Please try again.');
  }
}

function renderSuggestions(results) {
  suggestions.innerHTML = '';
  results.forEach((r, idx) => {
    const li = document.createElement('li');
    li.className = 'suggestion-item';
    li.role = 'option';
    li.setAttribute('data-idx', idx);
    li.innerHTML = `
      <span class="sugg-flag">${countryFlag(r.country_code)}</span>
      <div>
        <div class="sugg-name">${r.name}</div>
        <div class="sugg-region">${[r.admin1, r.country].filter(Boolean).join(', ')}</div>
      </div>
    `;
    li.addEventListener('click', () => {
      selectCity(r);
    });
    suggestions.appendChild(li);
  });
  suggestions.classList.add('open');
}

function closeSuggestions() {
  suggestions.classList.remove('open');
  suggestions.innerHTML = '';
}

function countryFlag(code) {
  if (!code) return '🌍';
  const offset = 127397;
  return [...code.toUpperCase()].map(c => String.fromCodePoint(c.charCodeAt(0) + offset)).join('');
}

async function selectCity(result) {
  cityInput.value = result.name;
  clearBtn.classList.add('visible');
  closeSuggestions();
  state.lastCity = result.name;
  state.lastCountry = [result.admin1, result.country].filter(Boolean).join(', ');
  await fetchWeather(result.latitude, result.longitude);
}

// ── Geolocation ─────────────────────────────────────────────────
function locateUser() {
  if (!navigator.geolocation) {
    showError('Geolocation is not supported by your browser.');
    return;
  }
  locateBtn.classList.add('loading');
  locateBtn.innerHTML = `<span style="display:inline-block;animation:float 1s ease-in-out infinite">📍</span> Locating…`;
  navigator.geolocation.getCurrentPosition(
    async pos => {
      const { latitude, longitude } = pos.coords;
      await reverseGeocode(latitude, longitude);
      locateBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="10" stroke-dasharray="4 2"/></svg> My Location`;
      locateBtn.classList.remove('loading');
    },
    err => {
      locateBtn.classList.remove('loading');
      locateBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="10" stroke-dasharray="4 2"/></svg> My Location`;
      showError('Location access denied. Please search for a city instead.');
    }
  );
}

async function reverseGeocode(lat, lon) {
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=&latitude=${lat}&longitude=${lon}&count=1&format=json`;
    // Open-meteo geocoding doesn't have reverse, use nominatim
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`;
    const res = await fetch(nomUrl, { headers: { 'Accept-Language': 'en' } });
    const data = await res.json();
    const city = data.address.city || data.address.town || data.address.village || data.address.county || 'Your Location';
    const country = data.address.country || '';
    const state2 = data.address.state || '';
    cityInput.value = city;
    clearBtn.classList.add('visible');
    state.lastCity = city;
    state.lastCountry = [state2, country].filter(Boolean).join(', ');
  } catch {
    state.lastCity = 'Your Location';
    state.lastCountry = '';
  }
  await fetchWeather(lat, lon);
}

// ── Fetch Weather ───────────────────────────────────────────────
async function fetchWeather(lat, lon) {
  state.lastLat = lat;
  state.lastLon = lon;
  showScreen('skeleton');

  const params = [
    'temperature_2m', 'apparent_temperature', 'relative_humidity_2m',
    'wind_speed_10m', 'wind_direction_10m', 'weather_code',
    'surface_pressure', 'visibility', 'precipitation', 'cloud_cover',
    'uv_index', 'is_day',
  ].join(',');

  const hourlyParams = [
    'temperature_2m', 'weather_code', 'precipitation_probability',
  ].join(',');

  const dailyParams = [
    'weather_code', 'temperature_2m_max', 'temperature_2m_min',
    'sunrise', 'sunset', 'precipitation_probability_max',
  ].join(',');

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${params}&hourly=${hourlyParams}&daily=${dailyParams}&timezone=auto&forecast_days=7`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`API error: ${res.status}`);
    const data = await res.json();
    state.currentWeatherData = data;
    renderWeather(data);
    showScreen('dashboard');
  } catch (err) {
    showError(err.message || 'Failed to fetch weather data.');
    state.retryFn = () => fetchWeather(lat, lon);
  }
}

// ── Render Weather ──────────────────────────────────────────────
function renderWeather(data) {
  const cur = data.current;
  const daily = data.daily;
  const hourly = data.hourly;

  const wmo = getWMO(cur.weather_code);
  const isNight = cur.is_day === 0;
  setBodyTheme(wmo.theme, isNight);

  // City name
  $('city-name').textContent = state.lastCity || 'Unknown';
  $('country-name').textContent = state.lastCountry || '';
  $('last-updated').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  // Main temp
  $('weather-icon-main').textContent = isNight && wmo.theme === 'sunny' ? '🌙' : wmo.icon;
  $('current-temp').textContent = toDisplayTemp(cur.temperature_2m);
  $('condition-text').textContent = wmo.label;
  $('feels-like').textContent = tempStr(cur.apparent_temperature);
  $('temp-max').textContent = tempStr(daily.temperature_2m_max[0]);
  $('temp-min').textContent = tempStr(daily.temperature_2m_min[0]);

  // Sunrise / Sunset
  $('sunrise').textContent = formatTime(daily.sunrise[0]);
  $('sunset').textContent  = formatTime(daily.sunset[0]);

  // UV Index
  const uvVal = Math.round(cur.uv_index ?? 0);
  $('uv-index').textContent = uvVal;
  const uvBadge = $('aqi-badge');
  uvBadge.style.borderColor = uvColor(uvVal);

  // Stats
  const hum = cur.relative_humidity_2m;
  $('humidity').textContent = hum + '%';
  $('humidity-bar').style.width = hum + '%';

  const wind = Math.round(cur.wind_speed_10m);
  const windDir = cur.wind_direction_10m;
  $('wind-speed').textContent = `${wind} km/h`;
  $('wind-dir').textContent = degToCompass(windDir);

  const vis = cur.visibility;
  $('visibility').textContent = vis >= 1000
    ? `${(vis / 1000).toFixed(1)} km`
    : `${vis} m`;

  $('pressure').textContent = `${Math.round(cur.surface_pressure)} hPa`;
  $('precipitation').textContent = `${cur.precipitation ?? 0} mm`;

  const cloud = cur.cloud_cover;
  $('cloud-cover').textContent = cloud + '%';
  $('cloud-bar').style.width = cloud + '%';

  // Compass
  $('compass-deg').textContent = `${Math.round(windDir)}°`;
  $('compass-dir-label').textContent = degToCompass(windDir);
  $('compass-speed').textContent = `${wind} km/h`;
  const needle = $('compass-needle');
  needle.style.transform = `translateX(-50%) translateY(-100%) rotate(${windDir}deg)`;
  $('compass-speed').textContent = `${wind} km/h wind`;

  // Hourly
  renderHourly(hourly);

  // 7-day
  renderForecast(daily);
}

function uvColor(val) {
  if (val <= 2) return '#4caf50';
  if (val <= 5) return '#ffeb3b';
  if (val <= 7) return '#ff9800';
  if (val <= 10) return '#f44336';
  return '#9c27b0';
}

// ── Hourly ──────────────────────────────────────────────────────
function renderHourly(hourly) {
  const scroll = $('hourly-scroll');
  scroll.innerHTML = '';
  const now = new Date();
  const nowHour = now.getHours();

  // Show next 24 hours from current hour
  const times = hourly.time;
  let startIdx = 0;
  for (let i = 0; i < times.length; i++) {
    const d = new Date(times[i]);
    if (d >= now) { startIdx = i; break; }
  }

  const end = Math.min(startIdx + 25, times.length);
  for (let i = startIdx; i < end; i++) {
    const d = new Date(times[i]);
    const wmo = getWMO(hourly.weather_code[i]);
    const isCurrent = d.getHours() === now.getHours() && d.toDateString() === now.toDateString();
    const rain = hourly.precipitation_probability[i] ?? 0;

    const item = document.createElement('div');
    item.className = 'hour-item' + (isCurrent ? ' current-hour' : '');
    item.innerHTML = `
      <div class="hour-time">${formatHour(times[i])}</div>
      <div class="hour-icon">${wmo.icon}</div>
      <div class="hour-temp">${tempStr(hourly.temperature_2m[i])}</div>
      ${rain > 0 ? `<div class="hour-rain">💧 ${rain}%</div>` : ''}
    `;
    scroll.appendChild(item);
  }

  // Scroll to current
  const currentEl = scroll.querySelector('.current-hour');
  if (currentEl) setTimeout(() => currentEl.scrollIntoView({ inline: 'start', behavior: 'smooth' }), 300);
}

// ── 7-Day Forecast ──────────────────────────────────────────────
function renderForecast(daily) {
  const list = $('forecast-list');
  list.innerHTML = '';

  const allMax = daily.temperature_2m_max;
  const globalMin = Math.min(...daily.temperature_2m_min);
  const globalMax = Math.max(...allMax);
  const range = globalMax - globalMin || 1;

  for (let i = 0; i < daily.time.length; i++) {
    const wmo = getWMO(daily.weather_code[i]);
    const tMin = daily.temperature_2m_min[i];
    const tMax = daily.temperature_2m_max[i];
    const rain = daily.precipitation_probability_max[i] ?? 0;

    // Bar proportions
    const barLeft  = ((toDisplayTemp(tMin) - toDisplayTemp(globalMin)) / (toDisplayTemp(globalMax) - toDisplayTemp(globalMin) || 1)) * 100;
    const barWidth = ((toDisplayTemp(tMax) - toDisplayTemp(tMin)) / (toDisplayTemp(globalMax) - toDisplayTemp(globalMin) || 1)) * 100;

    const row = document.createElement('div');
    row.className = 'forecast-item';
    row.innerHTML = `
      <span class="forecast-day">${formatDay(daily.time[i], i)}</span>
      <div class="forecast-icon-wrap">
        <span class="forecast-icon">${wmo.icon}</span>
        <span class="forecast-desc">${wmo.label}</span>
      </div>
      <div class="forecast-bar-wrap">
        <div class="forecast-bar-bg">
          <div class="forecast-bar-fill" style="margin-left:${barLeft.toFixed(1)}%;width:${barWidth.toFixed(1)}%"></div>
        </div>
      </div>
      <div class="forecast-temps">
        <span class="f-min">${tempStr(tMin)}</span>
        <span class="f-max">${tempStr(tMax)}</span>
      </div>
    `;
    list.appendChild(row);
  }
}

// ── Re-render on unit change ─────────────────────────────────────
function rerenderTemperatures() {
  if (!state.currentWeatherData) return;
  renderWeather(state.currentWeatherData);
}

// ── Error ────────────────────────────────────────────────────────
function showError(msg) {
  errorMsg.textContent = msg;
  showScreen('error');
}

// ── Event Listeners ──────────────────────────────────────────────

// Search input
cityInput.addEventListener('input', () => {
  const val = cityInput.value.trim();
  clearBtn.classList.toggle('visible', val.length > 0);
  clearTimeout(state.searchTimeout);
  if (val.length < 2) { closeSuggestions(); return; }
  state.searchTimeout = setTimeout(() => searchCities(val), 320);
});

// Clear button
clearBtn.addEventListener('click', () => {
  cityInput.value = '';
  clearBtn.classList.remove('visible');
  closeSuggestions();
  cityInput.focus();
});

// Keyboard nav in suggestions
cityInput.addEventListener('keydown', e => {
  const items = suggestions.querySelectorAll('.suggestion-item');
  let active = suggestions.querySelector('.suggestion-item.active');
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (!active) { items[0]?.classList.add('active'); }
    else {
      active.classList.remove('active');
      const next = active.nextElementSibling;
      (next || items[0]).classList.add('active');
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (!active) { items[items.length - 1]?.classList.add('active'); }
    else {
      active.classList.remove('active');
      const prev = active.previousElementSibling;
      (prev || items[items.length - 1]).classList.add('active');
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (active) { active.click(); }
    else if (cityInput.value.trim().length >= 2) { selectFirstSuggestionOrSearch(cityInput.value.trim()); }
  } else if (e.key === 'Escape') {
    closeSuggestions();
  }
});

// Click outside to close suggestions
document.addEventListener('click', e => {
  if (!$('search-wrapper').contains(e.target)) closeSuggestions();
});

// Locate button
locateBtn.addEventListener('click', locateUser);

// Unit toggle
unitToggle.addEventListener('click', () => {
  state.unit = state.unit === 'C' ? 'F' : 'C';
  unitLabel.textContent = `°${state.unit}`;
  rerenderTemperatures();
});

// Retry button
retryBtn.addEventListener('click', () => {
  if (state.retryFn) state.retryFn();
  else showScreen('welcome');
});

// ── Init ─────────────────────────────────────────────────────────
function init() {
  showScreen('welcome');
  renderParticles('sunny');

  // Try to auto-load with geolocation silently
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      async pos => {
        // Prevent overwriting if user already searched or typed
        if (state.lastCity !== null || cityInput.value.trim() !== '') return;
        const { latitude, longitude } = pos.coords;
        await reverseGeocode(latitude, longitude);
      },
      () => { /* silently ignore — user can search manually */ },
      { timeout: 5000 }
    );
  }
}

init();
