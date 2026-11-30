/*
InternLink shared app logic

- Login, registration, timetable and job applications talk to the Express/MySQL backend.
- Theme, saved skills and the demo internship pool still use localStorage.
*/

/* ========================================
   THEME
   ======================================== */

(function initTheme() {
  const saved = localStorage.getItem('il-theme');
  const theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
})();

function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('il-theme', next);
  updateThemeIcon(next);
}

function updateThemeIcon(theme) {
  const sun = document.getElementById('icon-sun');
  const moon = document.getElementById('icon-moon');
  if (!sun || !moon) return;
  sun.style.display = theme === 'dark' ? 'block' : 'none';
  moon.style.display = theme === 'dark' ? 'none' : 'block';
}

/* ========================================
   SMALL UTILITIES
   ======================================== */

// Escape text before putting it into innerHTML (HR-posted data is user input)
function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// response.json() that never throws (a 404 page is HTML, not JSON)
async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

// Some init functions live in other page scripts; only call them if they exist
function callIfDefined(name) {
  if (typeof window[name] === 'function') window[name]();
}

/* ========================================
   PAGE STARTUP
   ======================================== */

document.addEventListener('DOMContentLoaded', () => {
  updateThemeIcon(document.documentElement.getAttribute('data-theme'));

  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  const navToggle = document.getElementById('nav-toggle');
  const navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => navLinks.classList.toggle('open'));
  }

  const logoutBtn = document.querySelector('.logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', logout);

  // mark active nav link
  const here = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav-links a').forEach(a => {
    if (a.getAttribute('href') === here) a.classList.add('active');
  });

  renderUserName();
  renderNavAuthState();
  injectApplyModal();

  if (document.getElementById('dash-app-count')) initDashboard();
  else if (document.getElementById('job-grid')) initJobs();
  if (document.getElementById('auth-card')) initAuth();
  if (document.getElementById('resume-zone')) callIfDefined('initResume');
  if (document.getElementById('tracker-board')) callIfDefined('initTracker');
  if (document.getElementById('skills-page')) callIfDefined('initSkillsPage');
  if (document.getElementById('admin-page')) callIfDefined('initAdmin');
  if (document.querySelector('.timetable')) initTimetable();
  if (document.getElementById('hr-dashboard')) callIfDefined('initHrDashboard');
});

// "Apply" buttons on job cards (delegated, so no inline JSON in onclick)
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-apply]');
  if (!btn) return;
  try {
    openApplyModal(JSON.parse(btn.dataset.apply));
  } catch (error) {
    console.error('Could not read internship details:', error);
  }
});

/* ========================================
   LOCAL "DATABASE" (demo data only)
   ======================================== */

const DB_KEYS = {
  students: 'il-db-students',
  hrUsers: 'il-db-hr-users',
  applications: 'il-db-applications',
  postings: 'il-db-postings',
  pool: 'il-db-internship-pool',
  timetables: 'il-db-timetables',
  activity: 'il-db-activity-log',
  resumeCount: 'il-db-resume-count'
};

function dbGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function dbSet(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function logActivity(text) {
  const log = dbGet(DB_KEYS.activity, []);
  log.unshift({
    text,
    ts: Date.now(),
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });
  dbSet(DB_KEYS.activity, log.slice(0, 60));
}

/* ========================================
   SESSION HELPERS
   ======================================== */

// The student JWT is stored under "il-token" (see the login handler below)
function getToken() { return localStorage.getItem('il-token'); }
function getUserName() { return localStorage.getItem('il-user-name'); }
function getUserEmail() { return localStorage.getItem('il-user-email'); }
function isLoggedIn() { return !!getToken(); }

function logout() {
  localStorage.removeItem('il-token');
  localStorage.removeItem('il-user-name');
  localStorage.removeItem('il-user-email');
  localStorage.removeItem('il-user-id');
  localStorage.removeItem('il-timetable-latest-end');   // belongs to the logged-in student
  localStorage.removeItem('user');
  location.href = 'homepage.html';
}

function getHrToken() { return localStorage.getItem('il-hr-token'); }
function getHrCompany() { return localStorage.getItem('il-hr-company') || localStorage.getItem('hrCompany'); }
function getHrEmail() { return localStorage.getItem('il-hr-email'); }
function isHrLoggedIn() { return !!getHrToken(); }

function hrLogout() {
  localStorage.removeItem('il-hr-token');
  localStorage.removeItem('il-hr-company');
  localStorage.removeItem('il-hr-email');
  localStorage.removeItem('il-hr-id');
  localStorage.removeItem('il-hr-name');
  localStorage.removeItem('hrCompany');
  localStorage.removeItem('user');
  location.href = 'login.html?role=hr';
}

function renderUserName() {
  const name = getUserName() || 'there';
  document.querySelectorAll('[data-user-name]').forEach(el => { el.textContent = name; });
}

function renderNavAuthState() {
  const btn = document.getElementById('nav-login-btn');
  if (!btn) return;

  const parentLi = btn.parentElement;

  if (parentLi) {
    parentLi.style.display = 'inline-flex';
    parentLi.style.flexDirection = 'column';
    parentLi.style.alignItems = 'flex-end';
    parentLi.style.justifyContent = 'center';
  }

  if (isLoggedIn()) {
    btn.textContent = `Welcome, ${getUserName()}`;
    btn.setAttribute('href', 'index.html');

    let logoutBtn = document.getElementById('nav-logout-btn');

    if (!logoutBtn && parentLi) {
      logoutBtn = document.createElement('button');
      logoutBtn.id = 'nav-logout-btn';
      logoutBtn.className = 'btn btn-ghost btn-sm';
      logoutBtn.textContent = 'Log out';

      logoutBtn.style.marginTop = '2px';
      logoutBtn.style.padding = '2px 8px';
      logoutBtn.style.fontSize = '0.75rem';
      logoutBtn.style.lineHeight = '1';
      logoutBtn.style.borderRadius = '12px';
      logoutBtn.style.cursor = 'pointer';

      logoutBtn.addEventListener('click', logout);
      parentLi.appendChild(logoutBtn);
    }
  } else {
    btn.textContent = 'Login';
    btn.setAttribute('href', 'login.html');

    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) logoutBtn.remove();
  }
}

function requireStudentLogin() {
  if (!isLoggedIn()) {
    alert('Please log in first.');
    location.href = 'login.html';
    return false;
  }
  return true;
}

function requireHrLogin() {
  if (!isHrLoggedIn()) {
    alert('Please log in with your HR account first.');
    location.href = 'login.html?role=hr';
    return false;
  }
  return true;
}

/* ========================================
   JOB CARDS
   ======================================== */

function jobCardHTML(j, i) {
  const applyData = escapeHTML(JSON.stringify({
    id: j.id,
    company: j.company,
    role: j.role,
    postingId: j.id,
    postingSource: j.source
  }));

  return `
  <div class="job-card in" style="animation-delay:${(Number(i) || 0) * 70}ms">
    <div class="job-top">
      <div class="job-logo" style="background:linear-gradient(135deg, ${escapeHTML(j.color1)}, ${escapeHTML(j.color2)})">${escapeHTML(j.initial)}</div>
      <span class="match-badge">${escapeHTML(j.match)}% match</span>
    </div>
    <div>
      <div class="job-role">${escapeHTML(j.role)}</div>
      <div class="job-company">${escapeHTML(j.company)}</div>
    </div>
    <div class="job-meta">
      <span>${iconPin()} ${escapeHTML(j.location)}</span>
      <span>${iconClock()} ${escapeHTML(j.hours)}</span>
      <span>${iconCal()} ${escapeHTML(j.duration)}</span>
    </div>
    <div class="tag-row">
      ${(j.skillsRequired || []).map(s => `<span class="tag">${escapeHTML(s)}</span>`).join('')}
      ${(j.skillsLearn || []).map(s => `<span class="tag learn">+ learn ${escapeHTML(s)}</span>`).join('')}
    </div>
    <div class="job-foot">
      <div class="job-pay">${escapeHTML(j.pay)}<small>${escapeHTML(j.payUnit || '')}</small></div>
      <button class="btn btn-primary btn-sm" data-apply="${applyData}">Apply</button>
    </div>
  </div>`;
}

function iconPin() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>';
}

function iconClock() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>';
}

function iconCal() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>';
}

/* ========================================
   DEMO INTERNSHIP POOL
   (randomly generated listings, mixed in with real database internships)
   ======================================== */

const INTERN_ROLES = [
  'Data Analyst Intern', 'Frontend Developer Intern', 'Backend Developer Intern', 'Marketing Intern',
  'UI/UX Design Intern', 'Content Writing Intern', 'Machine Learning Intern', 'Business Development Intern',
  'Product Management Intern', 'QA/Testing Intern', 'Social Media Intern', 'Finance Intern',
  'HR Intern', 'Cloud Support Intern', 'Cybersecurity Intern', 'Growth Marketing Intern',
  'App Development Intern', 'Data Science Intern', 'Sales Intern', 'Operations Intern'
];

const INTERN_COMPANIES = [
  'Northbridge Analytics', 'Solace Health', 'Loomwork Studio', 'Verdant Robotics Lab', 'Bluecrest Fintech',
  'Marrow Labs', 'Sundial Media', 'Kestrel Cloud', 'Anchorpoint Systems', 'Fernweh Travel Tech',
  'Cobalt Grid Energy', 'Paperlane Studio', 'Rivergate Logistics', 'Halcyon Health', 'Trellis Commerce'
];

const INTERN_LOCATIONS = ['Bengaluru', 'Mumbai', 'Pune', 'Delhi NCR', 'Hyderabad', 'Chennai', 'Remote'];

const INTERN_SKILLS = [
  'Python', 'SQL', 'Excel', 'Figma', 'React', 'Java', 'Communication', 'Canva', 'Marketing Analytics',
  'Public Speaking', 'Photoshop', 'Node.js', 'Data Visualization', 'A/B Testing', 'Power BI',
  'Copywriting', 'Cloud Basics', 'Git'
];

const INTERN_HOURS = ['10-15 hrs/wk', '15-20 hrs/wk', '20-25 hrs/wk', 'Flexible hrs/wk'];
const INTERN_DURATIONS = ['2 months', '3 months', '4 months', '6 months'];
const INTERN_COLORS = [
  ['#F0C88C', '#E38B5D'], ['#8FC1B5', '#4E8E82'], ['#B7A6E0', '#7E63C2'],
  ['#F0A6A0', '#D9645A'], ['#9FC4E8', '#5C8FBF']
];

function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function pickSeveral(arr, n) {
  const copy = [...arr];
  const out = [];
  for (let i = 0; i < n && copy.length; i++) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

function generateInternship() {
  const role = pickRandom(INTERN_ROLES);
  const company = pickRandom(INTERN_COMPANIES);
  const [color1, color2] = pickRandom(INTERN_COLORS);
  const skillsRequired = pickSeveral(INTERN_SKILLS, 2 + Math.floor(Math.random() * 2));
  const remainingSkills = INTERN_SKILLS.filter(s => !skillsRequired.includes(s));
  const skillsLearn = pickSeveral(remainingSkills, 1 + Math.floor(Math.random() * 2));
  const payBase = 8000 + Math.floor(Math.random() * 22) * 1000;

  return {
    id: uid('gen'),
    role,
    company,
    location: pickRandom(INTERN_LOCATIONS),
    hours: pickRandom(INTERN_HOURS),
    duration: pickRandom(INTERN_DURATIONS),
    pay: `₹${payBase.toLocaleString('en-IN')}`,
    payUnit: '/mo',
    skillsRequired,
    skillsLearn,
    earliestStart: pickRandom(['8', '9', '12', '13', '14', '15', '16']),
    match: 68 + Math.floor(Math.random() * 31),
    initial: company.trim()[0].toUpperCase(),
    color1,
    color2,
    source: 'generated',
    createdAt: Date.now()
  };
}

function ensureFreshInternships() {
  let pool = dbGet(DB_KEYS.pool, []);
  if (pool.length === 0) {
    for (let i = 0; i < 10; i++) pool.push(generateInternship());
  } else {
    const freshCount = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < freshCount; i++) pool.unshift(generateInternship());
  }
  pool = pool.slice(0, 60);
  dbSet(DB_KEYS.pool, pool);
  return pool;
}

function activePostingsAsInternships() {
  const postings = dbGet(DB_KEYS.postings, []);
  return postings.filter(p => p.active !== false).map(p => ({
    id: p.id,
    role: p.role,
    company: p.company,
    location: p.location,
    hours: p.hours,
    duration: p.duration,
    pay: p.pay,
    payUnit: '/mo',
    skillsRequired: p.skillsRequired || [],
    skillsLearn: p.skillsLearn || [],
    earliestStart: p.earliestStart || '',
    match: 82,
    initial: (p.company || '?').trim()[0].toUpperCase(),
    color1: '#B7A6E0',
    color2: '#7E63C2',
    source: 'hr',
    createdAt: p.createdAt || Date.now()
  }));
}

function allInternships() {
  const pool = ensureFreshInternships();
  return [...activePostingsAsInternships(), ...pool].sort((a, b) => b.createdAt - a.createdAt);
}

/* ========================================
   INTERNSHIP FILTER HELPERS
   ======================================== */

function normalizeLocation(location) {
  return String(location || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeSkill(skill) {
  return String(skill || '').trim().toLowerCase();
}

// Accepts an array or a comma-separated string
function toSkillArray(value) {
  if (Array.isArray(value)) return value.map(s => String(s).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map(s => s.trim()).filter(Boolean);
  return [];
}

/*
 * Convert database / local internships into one consistent shape.
 * The database stores required skills in the `skills` column.
 */
function normalizeInternship(job) {
  const company = job.company || job.company_name || 'Company';

  return {
    ...job,
    id: job.id ?? uid('job'),
    role: job.role || job.title || 'Internship',
    company,
    location: job.location || 'Not specified',
    hours: job.hours || job.working_hours || 'Flexible',
    duration: job.duration || 'Not specified',
    pay: job.pay || job.stipend || 'Not specified',
    payUnit: job.payUnit || job.pay_unit || '/mo',
    skillsRequired: toSkillArray(job.skillsRequired ?? job.skills_required ?? job.skills),
    skillsLearn: toSkillArray(job.skillsLearn ?? job.skills_learn),
    earliestStart: job.earliestStart || job.earliest_start || '',
    match: Number(job.match) || 75,
    initial: job.initial || company.trim().charAt(0).toUpperCase(),
    color1: job.color1 || '#B7A6E0',
    color2: job.color2 || '#7E63C2',
    source: job.source || 'api',
    createdAt: job.createdAt || job.created_at || Date.now()
  };
}

function matchesSkillQuery(job, query) {
  if (!query) return true;

  const q = normalizeSkill(query);
  const haystack = [
    job.role,
    job.company,
    ...(job.skillsRequired || []),
    ...(job.skillsLearn || [])
  ].join(' ').toLowerCase();

  return haystack.includes(q);
}

function matchesChip(job, chip) {
  switch (chip) {
    case 'remote':
      return normalizeLocation(job.location).includes('remote');

    case 'high-pay':
      return parseInt(String(job.pay).replace(/[^\d]/g, ''), 10) >= 18000;

    case 'python':
      return (job.skillsRequired || []).some(skill => normalizeSkill(skill) === 'python');

    case 'figma':
      return (job.skillsRequired || []).some(skill => /figma|ui\/ux|design/i.test(skill));

    default:
      return true;
  }
}

function matchesLocation(job, locationQuery) {
  if (!locationQuery || locationQuery === 'all') return true;

  const jobLocation = normalizeLocation(job.location);
  const selected = normalizeLocation(locationQuery);

  switch (selected) {
    case 'bangalore':
      return jobLocation.includes('bangalore') || jobLocation.includes('bengaluru');
    case 'delhi':
      return jobLocation.includes('delhi');
    default:
      return jobLocation.includes(selected);
  }
}

/*
 * Skill matching for jobs.html?skills=match
 * Whole-skill matching, so "C" does NOT match "CSS".
 * Ignores case, dots, dashes, underscores and spaces (e.g. "Power BI" = "powerbi").
 */
function matchesSavedSkills(job, savedSkills) {
  if (!Array.isArray(savedSkills) || savedSkills.length === 0) return true;

  const clean = s => normalizeSkill(s).replace(/[.\-_\s]/g, '');
  const required = (job.skillsRequired || []).map(clean).filter(Boolean);

  return savedSkills.some(userSkill => {
    const wanted = clean(userSkill);
    return wanted && required.includes(wanted);
  });
}

/*
 * Timetable filter: keep internships that start at or after the hour
 * the student becomes free. Jobs without a numeric start hour always pass.
 */
function matchesFreeAfter(job, freeAfter) {
  if (freeAfter === null || freeAfter === undefined || freeAfter === '') return true;
  if (!job.earliestStart) return true;

  const start = parseInt(job.earliestStart, 10);
  const free = parseInt(freeAfter, 10);
  if (Number.isNaN(start) || Number.isNaN(free)) return true;

  return start >= free;
}

// Written by the timetable page after every save / load
function currentFreeAfter() {
  const raw = localStorage.getItem('il-timetable-latest-end');
  return raw !== null && raw !== '' ? raw : null;
}

/* ========================================
   SHARED DATA HELPERS (jobs page + dashboard)
   ======================================== */

// The internships API may return an array, or { internships: [...] } / { data: [...] }
function extractList(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload) return [];
  return payload.internships || payload.data || payload.postings || [];
}

// Real internships from the database (demo listings are NOT included).
// /api/internships/open reads straight from the table HR posts into;
// it falls back to /api/internships for a server that doesn't have that route yet.
// cache: 'no-store' so a freshly posted internship is never hidden by a cached copy.
async function fetchDatabaseInternships() {
  let response = await fetch('/api/internships/open', { cache: 'no-store' });
  if (!response.ok) response = await fetch('/api/internships', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Server error (${response.status})`);
  return extractList(await readJson(response)).map(normalizeInternship);
}

function savedSkillsList() {
  try {
    return JSON.parse(localStorage.getItem('internlinkSkills')) || [];
  } catch {
    return [];
  }
}

// Internships that fit the student's free hours and, if skills are saved, their skills
function filterMatchedInternships(jobs) {
  const freeAfter = currentFreeAfter();
  const skills = savedSkillsList();
  return jobs.filter(job => matchesFreeAfter(job, freeAfter) && matchesSavedSkills(job, skills));
}

// Statuses that count as "in progress" on the dashboard
// (Offer, Accepted and Rejected are outcomes, not in progress)
const IN_PROGRESS_STATUSES = ['Applied', 'Pending', 'Shortlisted', 'Interview'];

// The logged-in student's applications, from the database
async function fetchMyApplications() {
  const studentId = localStorage.getItem('il-user-id');
  if (!studentId) return [];

  const token = getToken();
  const response = await fetch(`/api/auth/applications/${encodeURIComponent(studentId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  if (!response.ok) throw new Error(`Server error (${response.status})`);

  const data = await readJson(response);
  return Array.isArray(data) ? data : (data.applications || []);
}

function countInProgress(applications) {
  return applications.filter(a => IN_PROGRESS_STATUSES.includes(a.status)).length;
}

/* ========================================
   JOBS LISTING
   ======================================== */

let allLoadedJobs = [];
let currentChipFilter = 'all';
let currentLocationFilter = 'all';
let currentSearchQuery = '';
let showAllHours = false;      // true = ignore the timetable filter

async function initJobs() {
  const grid = document.getElementById('job-grid');
  if (!grid) return;

  grid.innerHTML = `
    <div style="grid-column:1/-1; text-align:center; padding:52px 20px;">
      <div class="loading-spinner"></div>
      <div style="margin-top:16px; font-weight:600;">
        Finding internships that fit your schedule...
      </div>
    </div>
  `;

  try {
    // 1. Internships from the database (already normalized)
    const apiJobs = await fetchDatabaseInternships();

    // 2. Local demo internships
    const localJobs = allInternships();

    // 3. Combine, then remove duplicate ids
    const combined = [
      ...apiJobs,
      ...localJobs.map(normalizeInternship)
    ];

    const seen = new Set();
    allLoadedJobs = combined.filter(job => {
      if (seen.has(job.id)) return false;
      seen.add(job.id);
      return true;
    });

    grid.removeAttribute('data-top');

  } catch (error) {
    console.error('Error loading internships:', error);

    // If the API fails, still show local internships
    allLoadedJobs = allInternships().map(normalizeInternship);
  }

  setupJobFilters();
  applyJobFilters();
}

function setupJobFilters() {
  const searchInput = document.getElementById('skill-search');
  const locationSelect = document.getElementById('location-select');

  if (searchInput && !searchInput.dataset.listenerAdded) {
    searchInput.dataset.listenerAdded = 'true';
    searchInput.addEventListener('input', () => {
      currentSearchQuery = searchInput.value.trim();
      applyJobFilters();
    });
  }

  if (locationSelect && !locationSelect.dataset.listenerAdded) {
    locationSelect.dataset.listenerAdded = 'true';
    locationSelect.addEventListener('change', () => {
      currentLocationFilter = locationSelect.value;
      applyJobFilters();
    });
  }

  document.querySelectorAll('.filter-row .chip').forEach(chip => {
    if (chip.dataset.listenerAdded) return;
    chip.dataset.listenerAdded = 'true';

    chip.addEventListener('click', () => {
      document.querySelectorAll('.filter-row .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentChipFilter = chip.dataset.filter || 'all';
      applyJobFilters();
    });
  });
}

function applyJobFilters() {
  const grid = document.getElementById('job-grid');
  if (!grid) return;

  let filteredJobs = [...allLoadedJobs];

  // Skill match mode: jobs.html?skills=match (from the skills page)
  const skillMatchMode = new URLSearchParams(window.location.search).get('skills') === 'match';

  if (skillMatchMode) {
    let savedSkills = [];
    try {
      savedSkills = JSON.parse(localStorage.getItem('internlinkSkills')) || [];
    } catch {
      savedSkills = [];
    }

    if (Array.isArray(savedSkills) && savedSkills.length > 0) {
      filteredJobs = filteredJobs.filter(job => matchesSavedSkills(job, savedSkills));
    }
  }

  const freeAfter = currentFreeAfter();

  const searched = filteredJobs
    .filter(job => matchesSkillQuery(job, currentSearchQuery))
    .filter(job => matchesChip(job, currentChipFilter))
    .filter(job => matchesLocation(job, currentLocationFilter));

  // Timetable filter: hide internships that start before the student is free
  const shown = showAllHours
    ? searched
    : searched.filter(job => matchesFreeAfter(job, freeAfter));

  updateTimetableNote(searched.length - shown.length, freeAfter);
  renderJobs(shown);
}

// Tells the student when their timetable is hiding internships, and lets them see those too
function updateTimetableNote(hiddenCount, freeAfter) {
  const grid = document.getElementById('job-grid');
  if (!grid || !grid.parentNode) return;

  let note = document.getElementById('timetable-filter-note');

  if (!note) {
    note = document.createElement('p');
    note.id = 'timetable-filter-note';
    note.style.cssText = 'color:var(--text-muted); font-size:0.9rem; margin:0 0 14px;';
    grid.parentNode.insertBefore(note, grid);

    note.addEventListener('click', (e) => {
      if (!e.target.closest('button')) return;
      showAllHours = !showAllHours;
      applyJobFilters();
    });
  }

  const linkStyle = 'background:none; border:0; padding:0; color:var(--accent); ' +
                    'text-decoration:underline; cursor:pointer; font:inherit;';

  if (freeAfter !== null && showAllHours) {
    note.innerHTML =
      `Showing all internships, including ones that start before ${escapeHTML(freeAfter)}:00, when you're free. ` +
      `<button type="button" style="${linkStyle}">Hide those</button>`;
    note.style.display = '';

  } else if (hiddenCount > 0) {
    note.innerHTML =
      `${hiddenCount} internship(s) start before ${escapeHTML(freeAfter)}:00, when you're free, so they're hidden. ` +
      `<button type="button" style="${linkStyle}">Show them</button>`;
    note.style.display = '';

  } else {
    note.style.display = 'none';
  }
}

function renderJobs(list) {
  const grid = document.getElementById('job-grid');
  if (!grid) return;

  if (!list.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:50px 20px;">
        <p style="color:var(--text-muted); margin-bottom:8px;">
          No internships match your filters.
        </p>
        <p style="color:var(--text-muted); font-size:0.9rem;">
          Try another skill, location, or filter.
        </p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list.map((job, index) => jobCardHTML(job, index)).join('');
}

/* ========================================
   DASHBOARD (index.html)
   ======================================== */

function initDashboard() {
  if (!isLoggedIn()) {
    location.href = 'login.html';
    return;
  }

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  // Free time: written by the timetable page
  const freeAfter = currentFreeAfter();
  setText('dash-free-hours', freeAfter !== null ? `after ${freeAfter}:00` : 'not set');
  setText('dash-free-hours-2', freeAfter !== null ? `after ${freeAfter}:00` : 'Set timetable');

  // Applications in progress, counted from the database
  async function refreshApplicationCount() {
    try {
      const applications = await fetchMyApplications();
      setText('dash-app-count', countInProgress(applications));
    } catch (error) {
      console.error('Could not load applications:', error);
      setText('dash-app-count', '0');
    }
  }

  // Internships matched to the student, plus the top 3 cards
  async function loadMatches() {
    const grid = document.getElementById('job-grid');

    try {
      const jobs = await fetchDatabaseInternships();
      const matched = filterMatchedInternships(jobs);

      setText('dash-match-count', matched.length);

      const time = j => new Date(j.createdAt).getTime() || 0;
      const top = [...matched]
        .sort((a, b) => (b.match - a.match) || (time(b) - time(a)))
        .slice(0, 3);

      renderJobs(top);

    } catch (error) {
      console.error('Could not load internships:', error);
      setText('dash-match-count', '0');
      if (grid) {
        grid.innerHTML = `<p style="color:var(--danger)">Couldn't load matches (${escapeHTML(error.message)}).</p>`;
      }
    }
  }

  refreshApplicationCount();
  loadMatches();

  // Update the number as soon as an application is submitted from this page
  document.addEventListener('il:application-submitted', refreshApplicationCount);
}

/* ========================================
   TRACKER (tracker.html)
   Reads the student's applications from MySQL and sorts them into columns.
   ======================================== */

const TRACKER_STAGES = ['Applied', 'Shortlisted', 'Interview', 'Offer', 'Rejected'];

// Database status -> board column
function trackerStageFor(status) {
  switch (String(status || '').trim().toLowerCase()) {
    case 'shortlisted': return 'Shortlisted';
    case 'interview': return 'Interview';
    case 'offer':
    case 'accepted': return 'Offer';
    case 'rejected': return 'Rejected';
    default: return 'Applied';      // Applied, Pending, or anything unknown
  }
}

function trackerCardHTML(application) {
  const date = new Date(application.applied_at);
  const applied = Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString();

  const resume = application.resume_link || application.resume;
  const resumeHTML = resume
    ? `<a href="${escapeHTML(resume)}" target="_blank" rel="noopener" style="color:var(--accent); text-decoration:underline;">View</a>`
    : '-';

  return `
    <div class="application-card">
      <div class="application-role">${escapeHTML(application.role || 'Internship')}</div>
      <div class="application-company">${escapeHTML(application.company || '')}</div>
      <div class="application-details">
        Applied: ${escapeHTML(applied)}<br>
        Resume: ${resumeHTML}
      </div>
      <span class="status-label">${escapeHTML(application.status || 'Applied')}</span>
    </div>`;
}

function renderTrackerBoard(board, applications) {
  board.innerHTML = TRACKER_STAGES.map(stage => {
    const items = applications.filter(a => trackerStageFor(a.status) === stage);

    return `
      <div class="panel tracker-column">
        <div class="tracker-column-title">
          ${stage}
          <span class="tracker-count">${items.length}</span>
        </div>
        ${items.length
          ? items.map(trackerCardHTML).join('')
          : '<div class="empty-tracker">No applications in this stage.</div>'}
      </div>`;
  }).join('');
}

function initTracker() {
  const board = document.getElementById('tracker-board');
  if (!board) return;

  const message = (html, danger) =>
    `<p class="empty-tracker" style="grid-column:1/-1;${danger ? ' color:var(--danger);' : ''}">${html}</p>`;

  if (!isLoggedIn() || !localStorage.getItem('il-user-id')) {
    board.innerHTML = message('Please <a href="login.html" style="color:var(--accent); text-decoration:underline;">log in</a> to see your applications.');
    return;
  }

  board.innerHTML = message('Loading your applications…');

  let lastSnapshot = null;     // skip redrawing when nothing changed

  async function refresh() {
    try {
      const applications = await fetchMyApplications();
      const snapshot = JSON.stringify(applications);

      if (snapshot !== lastSnapshot) {
        lastSnapshot = snapshot;
        renderTrackerBoard(board, applications);
      }
    } catch (error) {
      console.error('Could not load applications:', error);
      // keep whatever is already on screen if a background refresh fails
      if (lastSnapshot === null) {
        board.innerHTML = message(`Couldn't load your applications (${escapeHTML(error.message)}).`, true);
      }
    }
  }

  refresh();

  // Pick up status changes made by HR
  setInterval(refresh, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  document.addEventListener('il:application-submitted', refresh);
}

/* ========================================
   APPLY FLOW
   ======================================== */

function injectApplyModal() {
  if (document.getElementById('apply-modal-backdrop')) return;

  const wrap = document.createElement('div');
  wrap.id = 'apply-modal-backdrop';
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal-box">
      <button class="modal-close" id="apply-modal-close" aria-label="Close">&times;</button>
      <h3 style="font-size:1.15rem; margin-bottom:4px;" id="apply-modal-title">Apply</h3>
      <p style="color:var(--text-muted); font-size:0.86rem;margin-bottom:18px;" id="apply-modal-sub"></p>
      <form id="apply-form" novalidate>
        <div class="field">
          <label for="ap-name">Full name</label>
          <input type="text" id="ap-name" placeholder="Your full name" required>
        </div>
        <div class="field">
          <label for="ap-phone">Contact no.</label>
          <input type="tel" id="ap-phone" placeholder="e.g. 9876543210" required>
        </div>
        <div class="field">
          <label for="ap-address">Address</label>
          <textarea id="ap-address" rows="2" placeholder="Current residential address" required></textarea>
        </div>
        <div class="field">
          <label for="ap-address-proof">Address proof</label>
          <input type="file" id="ap-address-proof" accept=".pdf,.jpg,.jpeg,.png" required>
        </div>
        <div class="field">
          <label for="ap-resume">Resume</label>
          <input type="file" id="ap-resume" accept=".pdf,.doc,.docx" required>
        </div>
        <div class="banner-success" id="apply-error" style="background:#F4DED5;border-color:#E0AE9A;color:var(--danger);"></div>
        <button class="btn btn-primary btn-block" type="submit">Submit application</button>
      </form>
    </div>`;

  document.body.appendChild(wrap);

  document.getElementById('apply-modal-close').addEventListener('click', closeApplyModal);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeApplyModal(); });

  document.addEventListener('submit', handleApplySubmit);
}

async function handleApplySubmit(e) {
  if (e.target.id !== 'apply-form') return;
  e.preventDefault();

  const errBox = document.getElementById('apply-error');
  const submitBtn = e.target.querySelector('button[type="submit"]');

  const showError = (message) => {
    errBox.textContent = message;
    errBox.classList.add('show');
  };

  errBox.classList.remove('show');

  const name = document.getElementById('ap-name').value.trim();
  const phone = document.getElementById('ap-phone').value.trim();
  const address = document.getElementById('ap-address').value.trim();
  const proofFile = document.getElementById('ap-address-proof').files[0];
  const resumeFile = document.getElementById('ap-resume').files[0];

  // 1. Validation
  if (!name || !phone || !address || !proofFile || !resumeFile) {
    showError('Name, contact no., address, address proof, and resume are all required.');
    return;
  }

  // Keep a copy: closeApplyModal() clears window._applyTarget
  const target = window._applyTarget;
  if (!target) {
    showError('No internship selected. Please try again.');
    return;
  }

  const studentId = localStorage.getItem('il-user-id');
  if (!studentId) {
    showError('Student account information not found. Please log in again.');
    return;
  }

  // 2. Build the request. The server expects the file in a field named "resume".
  const formData = new FormData();
  formData.append('name', name);
  formData.append('phone', phone);
  formData.append('address', address);
  formData.append('student_id', studentId);
  formData.append('role', target.role || '');
  formData.append('company', target.company || '');
  formData.append('resume', resumeFile);

  // Only database internships have numeric ids (demo ones look like "gen-xxxx")
  const internshipId = String(target.postingId ?? '');
  if (/^\d+$/.test(internshipId)) {
    formData.append('internship_id', internshipId);
  }

  // NOTE: the address proof is checked above but not uploaded yet,
  // because the server has no field to store it.

  if (submitBtn) submitBtn.disabled = true;

  try {
    const token = getToken();
    const response = await fetch('/api/auth/applications', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData          // do NOT set Content-Type; the browser adds the multipart boundary
    });

    const data = await readJson(response);

    if (!response.ok || !data.success) {
      showError(data.error || data.message || `Failed to submit application (${response.status}).`);
      return;
    }

    logActivity(`${name} applied for ${target.role} at ${target.company}.`);
    document.dispatchEvent(new CustomEvent('il:application-submitted'));
    closeApplyModal();
    alert(`Application submitted for ${target.role} at ${target.company}.`);

  } catch (error) {
    console.error('Application submission error:', error);
    showError("Can't reach the server. Please try again.");

  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

window._applyTarget = null;

function openApplyModal(target) {
  if (!requireStudentLogin()) return;
  window._applyTarget = target;

  document.getElementById('apply-modal-title').textContent = `Apply for ${target.role}`;
  document.getElementById('apply-modal-sub').textContent = target.company;
  document.getElementById('apply-error').classList.remove('show');
  document.getElementById('apply-form').reset();

  const nameField = document.getElementById('ap-name');
  if (nameField) nameField.value = getUserName() && getUserName() !== 'there' ? getUserName() : '';

  document.getElementById('apply-modal-backdrop').classList.add('show');
}

function closeApplyModal() {
  const backdrop = document.getElementById('apply-modal-backdrop');
  if (backdrop) backdrop.classList.remove('show');
  window._applyTarget = null;
}

/* ========================================
   AUTH: merged Student / HR toggle
   ======================================== */

function initAuth() {
  const roleTabStudent = document.getElementById('role-tab-student');
  const roleTabHr = document.getElementById('role-tab-hr');
  const fieldCompany = document.getElementById('field-company');
  const authHeading = document.getElementById('auth-heading');
  const authSubhead = document.getElementById('auth-subhead');

  let role = (new URLSearchParams(location.search).get('role') === 'hr') ? 'hr' : 'student';

  function applyRoleUI() {
    if (roleTabStudent) roleTabStudent.classList.toggle('active', role === 'student');
    if (roleTabHr) roleTabHr.classList.toggle('active', role === 'hr');
    if (fieldCompany) fieldCompany.style.display = role === 'hr' ? 'block' : 'none';
    if (authHeading) authHeading.textContent = role === 'hr' ? 'HR / Recruiter access' : 'Log in or create your profile';
    if (authSubhead) authSubhead.textContent = role === 'hr'
      ? 'Post internships and manage applicants for your company.'
      : 'One profile powers your matches, tracker, and resume feedback.';
  }

  if (roleTabStudent) roleTabStudent.addEventListener('click', () => { role = 'student'; applyRoleUI(); });
  if (roleTabHr) roleTabHr.addEventListener('click', () => { role = 'hr'; applyRoleUI(); });
  applyRoleUI();

  const tabLogin = document.getElementById('tab-login');
  const tabSignup = document.getElementById('tab-signup');
  const formLogin = document.getElementById('form-login');
  const formSignup = document.getElementById('form-signup');

  if (tabLogin) tabLogin.addEventListener('click', () => switchTab('login'));
  if (tabSignup) tabSignup.addEventListener('click', () => switchTab('signup'));

  function switchTab(which) {
    if (tabLogin) tabLogin.classList.toggle('active', which === 'login');
    if (tabSignup) tabSignup.classList.toggle('active', which === 'signup');
    if (formLogin) formLogin.style.display = which === 'login' ? 'block' : 'none';
    if (formSignup) formSignup.style.display = which === 'signup' ? 'block' : 'none';
  }

  const su = {
    name: document.getElementById('su-name'),
    email: document.getElementById('su-email'),
    phone: document.getElementById('su-phone'),
    country: document.getElementById('su-country'),
    city: document.getElementById('su-city'),
    company: document.getElementById('su-company'),
    password: document.getElementById('su-password'),
    confirm: document.getElementById('su-confirm')
  };

  const errs = {
    name: document.getElementById('err-name'),
    email: document.getElementById('err-email'),
    phone: document.getElementById('err-phone'),
    country: document.getElementById('err-country'),
    city: document.getElementById('err-city'),
    company: document.getElementById('err-company'),
    password: document.getElementById('err-password'),
    confirm: document.getElementById('err-confirm')
  };

  const strengthFill = document.getElementById('strength-fill');

  function setState(input, errEl, ok, msg) {
    if (!input) return ok;
    input.classList.toggle('valid', ok);
    input.classList.toggle('invalid', !ok);
    if (errEl) errEl.textContent = !ok ? msg : '';
    return ok;
  }

  function validateName() { return setState(su.name, errs.name, su.name.value.trim().length >= 2, 'Enter your full name (min 2 characters).'); }
  function validateEmail() { return setState(su.email, errs.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(su.email.value.trim()), 'Enter a valid email address.'); }
  function validatePhone() { return setState(su.phone, errs.phone, /^\d{7,15}$/.test(su.phone.value.trim()), 'Enter a valid contact number.'); }
  function validateCountry() { return setState(su.country, errs.country, su.country.value.trim().length >= 2, 'Enter your country.'); }
  function validateCity() { return setState(su.city, errs.city, su.city.value.trim().length >= 2, 'Enter your city.'); }
  function validateCompany() {
    if (role !== 'hr') return true;
    return setState(su.company, errs.company, su.company.value.trim().length >= 2, 'Enter your company name.');
  }

  function validatePassword() {
    const v = su.password.value;
    const score = [v.length >= 8, /[A-Z]/.test(v), /[0-9]/.test(v), /[^A-Za-z0-9]/.test(v)].filter(Boolean).length;
    const pct = (score / 4) * 100;
    if (strengthFill) {
      strengthFill.style.width = pct + '%';
      strengthFill.style.background = score <= 1 ? 'var(--danger)' : score <= 2 ? '#C8A75D' : 'var(--success)';
    }
    return setState(su.password, errs.password, v.length >= 8, 'Use at least 8 characters, with a number and a capital letter.');
  }

  function validateConfirm() { return setState(su.confirm, errs.confirm, su.confirm.value === su.password.value, 'Passwords do not match.'); }

  [
    ['input', su.name, validateName], ['blur', su.name, validateName],
    ['input', su.email, validateEmail], ['blur', su.email, validateEmail],
    ['input', su.phone, validatePhone], ['blur', su.phone, validatePhone],
    ['input', su.country, validateCountry], ['blur', su.country, validateCountry],
    ['input', su.city, validateCity], ['blur', su.city, validateCity],
    ['input', su.company, validateCompany], ['blur', su.company, validateCompany],
    ['input', su.password, validatePassword], ['blur', su.password, validatePassword],
    ['input', su.confirm, validateConfirm], ['blur', su.confirm, validateConfirm]
  ].forEach(([evt, el, fn]) => el && el.addEventListener(evt, fn));

  /* ---------- Sign up ---------- */

  if (formSignup) {
    formSignup.addEventListener('submit', async (e) => {
      e.preventDefault();

      const ok = [
        validateName(), validateEmail(), validatePhone(), validateCountry(),
        validateCity(), validateCompany(), validatePassword(), validateConfirm()
      ].every(Boolean);
      if (!ok) return;

      const banner = document.getElementById('signup-success');
      const email = su.email.value.trim().toLowerCase();

      try {
        if (role === 'hr') {
          const response = await fetch('/api/hr', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              company_name: su.company.value.trim(),
              hr_name: su.name.value.trim(),
              email,
              password: su.password.value
            })
          });
          const data = await readJson(response);

          if (!response.ok) {
            showBanner(banner, false, data.error || 'Registration failed. Please try again.');
            return;
          }

          showBanner(banner, true, `HR account created. Welcome ${su.name.value.trim()}`);
          setTimeout(() => { window.location.assign('login.html?role=hr'); }, 700);

        } else {
          const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: su.name.value.trim(),
              email,
              phone: su.phone.value.trim(),
              country: su.country.value.trim(),
              city: su.city.value.trim(),
              password: su.password.value
            })
          });
          const data = await readJson(response);

          if (!data.success) {
            showBanner(banner, false, data.error || data.message || 'Registration failed. Please try again.');
            return;
          }

          const firstName = data.user && data.user.name ? data.user.name.split(' ')[0] : '';

          localStorage.setItem('il-token', data.token);
          localStorage.setItem('il-user-id', data.user.id);          // needed to submit applications
          localStorage.setItem('il-user-name', firstName || 'there');
          localStorage.setItem('il-user-email', data.user ? data.user.email : email);
          localStorage.setItem('user', JSON.stringify(data.user));

          showBanner(banner, true, `Account created. Welcome ${firstName}`);
          setTimeout(() => { window.location.assign('index.html'); }, 700);
        }
      } catch (error) {
        showBanner(banner, false, 'Server error. Please try again.');
      }
    });
  }

  /* ---------- Log in ---------- */

  const li = {
    email: document.getElementById('li-email'),
    password: document.getElementById('li-password')
  };
  const lerrs = {
    email: document.getElementById('lerr-email'),
    password: document.getElementById('lerr-password')
  };

  if (formLogin) {
    formLogin.addEventListener('submit', async (e) => {
      e.preventDefault();

      const okEmail = setState(li.email, lerrs.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(li.email.value.trim()), 'Enter a valid email address.');
      const okPass = setState(li.password, lerrs.password, li.password.value.length >= 1, 'Enter your password.');
      if (!okEmail || !okPass) return;

      const banner = document.getElementById('login-success');

      try {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: li.email.value.trim().toLowerCase(),
            password: li.password.value,
            role
          })
        });
        const data = await readJson(response);

        if (!data.success) {
          showBanner(banner, false, data.error || 'Invalid login.');
          return;
        }

        if (role === 'student') {
          localStorage.setItem('il-token', data.token);
          localStorage.setItem('il-user-id', data.user.id);
          localStorage.setItem('il-user-name', data.user.name);
          localStorage.setItem('il-user-email', data.user.email);
          localStorage.setItem('user', JSON.stringify(data.user));

          showBanner(banner, true, 'Login successful!');
          setTimeout(() => { location.href = 'index.html'; }, 700);

        } else {
          const companyName = data.user.company || data.user.company_name || '';

          localStorage.setItem('il-hr-token', data.token);
          localStorage.setItem('il-hr-id', data.user.id);
          localStorage.setItem('il-hr-name', data.user.name);
          localStorage.setItem('il-hr-email', data.user.email);
          localStorage.setItem('il-hr-company', companyName);
          localStorage.setItem('hrCompany', companyName);
          localStorage.setItem('user', JSON.stringify({ ...data.user, company: companyName }));

          showBanner(banner, true, 'HR Login successful!');
          setTimeout(() => { location.href = 'hr-admin.html'; }, 700);
        }
      } catch (err) {
        showBanner(banner, false, 'Server error. Please try again.');
      }
    });
  }
}

function showBanner(el, success, msg) {
  if (!el) return;
  el.textContent = msg;
  el.style.background = success ? '#D5F4E6' : '#F4DED5';
  el.style.borderColor = success ? '#9AE0BD' : '#E0AE9A';
  el.style.color = success ? 'var(--success)' : 'var(--danger)';
  el.classList.add('show');
}

/* ========================================
   TIMETABLE: free hours, saved to the database
   ========================================
   Talks to the server's /api/timetable routes with the student's JWT.
   Save sends ONE ROW PER CONTINUOUS BLOCK of free hours per day:
     { timetable: [ { day_name: "Monday", start_time: "12:00:00", end_time: "17:00:00" }, ... ] }
   (a day with a gap, e.g. 9-10 and 13-17, is saved as two rows so the gap stays busy)
   Load returns: { success: true, timetable: [ { day_name: "Monday", start_time: "12:00", end_time: "17:00", ... } ] }
   and each row is expanded back into its hourly cells.
   After saving, the button stays "Saved ✓" until a cell is changed.
   This is the ONLY timetable code in this file: do not add another
   handler for .timetable or #timetable-save anywhere else.
*/

const TT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TT_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16];
const TT_FULL_DAYS = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday',
  Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday'
};

// "Monday" -> "Mon"
function ttDayCode(text) {
  const t = String(text).trim().slice(0, 3);
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

// Column labels such as "9–10 AM", "12–1 PM", "1–2 PM" -> start hour (9, 12, 13)
function ttHourFromLabel(text) {
  const m = String(text).trim().match(/(\d{1,2})(?::(\d{2}))?\s*([ap]m)?/i);
  if (!m) return null;

  let hour = parseInt(m[1], 10);
  const meridiem = m[3] && m[3].toLowerCase();

  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (!meridiem && hour < 8) hour += 12;   // "1–2" in a daytime grid means 1 PM

  return hour;
}

function ttPad(n) {
  return String(n).padStart(2, '0');
}

// [{ day: "Mon", hour: 12 }, { day: "Mon", hour: 13 }, ...]  ->  one row per continuous block
// Mon 12,13,14,15,16  ->  { day_name: "Monday", start_time: "12:00:00", end_time: "17:00:00" }
function ttMergeBlocks(slots) {
  const byDay = {};
  slots.forEach(s => {
    (byDay[s.day] = byDay[s.day] || []).push(Number(s.hour));
  });

  const makeRow = (day, start, end) => ({
    day_name: TT_FULL_DAYS[day],
    start_time: `${ttPad(start)}:00:00`,
    end_time: `${ttPad(end)}:00:00`
  });

  const rows = [];

  TT_DAYS.forEach(day => {
    const hours = (byDay[day] || []).sort((a, b) => a - b);
    let start = null;
    let prev = null;

    hours.forEach(hour => {
      if (start === null) {
        start = hour;
      } else if (hour !== prev + 1) {          // gap: close the current block
        rows.push(makeRow(day, start, prev + 1));
        start = hour;
      }
      prev = hour;
    });

    if (start !== null) rows.push(makeRow(day, start, prev + 1));
  });

  return rows;
}

function initTimetable() {
  const timetable = document.querySelector('.timetable');
  const saveButton = document.getElementById('timetable-save');
  const statusMessage = document.getElementById('timetable-status');

  if (!timetable || !saveButton) return;
  if (timetable.dataset.ttInit) return;        // never initialise twice
  timetable.dataset.ttInit = '1';

  // ---------- helpers ----------

  function setStatus(message, type) {
    if (!statusMessage) return;
    statusMessage.textContent = message;
    statusMessage.classList.toggle('success', type === 'success');
    statusMessage.classList.toggle('error', type === 'error');
  }

  function friendlyError(error) {
    // fetch() throws a TypeError when the server can't be reached at all
    if (error instanceof TypeError) {
      return "Can't reach the server. Make sure it's running and you opened the site at http://localhost:3000.";
    }
    return error.message || 'Something went wrong.';
  }

  async function api(method, body) {
    const token = getToken();
    if (!token) throw new Error('Please log in first.');

    const response = await fetch('/api/timetable', {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: body ? JSON.stringify(body) : undefined
    });

    const data = await readJson(response);

    if (response.status === 401 || response.status === 403) {
      throw new Error('Your session has expired. Please log in again.');
    }
    if (!response.ok || data.success === false) {
      throw new Error(data.error || `Server error (${response.status})`);
    }
    return data;
  }

  // Server rows -> hourly cells. { Monday, 12:00, 17:00 } -> Mon 12, 13, 14, 15, 16
  // (older one-hour-per-row data expands the same way)
  function rowsToSlots(rows) {
    const slots = [];

    (rows || []).forEach(r => {
      const day = ttDayCode(r.day_name);
      const start = parseInt(String(r.start_time).slice(0, 2), 10);
      const endHour = parseInt(String(r.end_time).slice(0, 2), 10);
      const endMinutes = parseInt(String(r.end_time).slice(3, 5), 10) || 0;
      const end = endHour + (endMinutes > 0 ? 1 : 0);

      if (Number.isNaN(start) || Number.isNaN(end)) return;

      for (let hour = start; hour < end; hour++) {
        slots.push({ day, hour });
      }
    });

    return slots;
  }

  // The jobs page uses this to hide internships that start before the student is free
  function rememberFreeAfter(slots) {
    if (slots.length) {
      const earliest = Math.min(...slots.map(s => Number(s.hour)));
      localStorage.setItem('il-timetable-latest-end', String(earliest));
    } else {
      localStorage.removeItem('il-timetable-latest-end');
    }
  }

  // ---------- build / tag the grid ----------

  let tbody = timetable.querySelector('tbody');
  if (!tbody) {
    tbody = document.createElement('tbody');
    timetable.appendChild(tbody);
  }

  // If the HTML has no rows, generate them
  if (!tbody.querySelector('tr')) {
    tbody.innerHTML = TT_DAYS.map(d =>
      `<tr><td class="day">${TT_FULL_DAYS[d]}</td>` +
      TT_HOURS.map(h => `<td data-day="${d}" data-hour="${h}"></td>`).join('') +
      '</tr>'
    ).join('');
  }

  const headers = timetable.querySelectorAll('thead th');
  const cells = [];

  tbody.querySelectorAll('tr').forEach(row => {
    const dayCell = row.querySelector('.day');
    if (!dayCell) return;

    const day = ttDayCode(dayCell.textContent);

    row.querySelectorAll('td:not(.day)').forEach((cell, index) => {
      const hour = cell.dataset.hour
        ? Number(cell.dataset.hour)
        : ttHourFromLabel(headers[index + 1] ? headers[index + 1].textContent : '');

      if (hour === null || Number.isNaN(hour)) return;

      cell.dataset.day = day;
      cell.dataset.hour = hour;
      cells.push(cell);
    });
  });

  // ---------- state ----------

  let saving = false;    // true while a save request is in flight

  function applySlots(slots) {
    cells.forEach(cell => cell.classList.remove('free'));

    slots.forEach(slot => {
      const cell = cells.find(c =>
        c.dataset.day === slot.day && Number(c.dataset.hour) === Number(slot.hour)
      );
      if (cell) cell.classList.add('free');
    });
  }

  // The button stays "Saved ✓" until the student changes something
  function markSaved(message) {
    saveButton.textContent = 'Saved ✓';
    saveButton.disabled = true;
    setStatus(message || '✓ Timetable saved successfully!', 'success');
  }

  function markUnsaved() {
    saveButton.textContent = 'Save Timetable';
    saveButton.disabled = false;
  }

  // ONE click handler for the whole grid
  tbody.addEventListener('click', (e) => {
    const cell = e.target.closest('td[data-day]');
    if (!cell || saving) return;

    cell.classList.toggle('free');

    const count = cells.filter(c => c.classList.contains('free')).length;
    markUnsaved();
    setStatus(`${count} free hour(s) selected. Click Save to keep them.`, '');
  });

  // ---------- load from the server ----------

  (async function loadTimetable() {
    try {
      const data = await api('GET');
      const slots = rowsToSlots(data.timetable);

      applySlots(slots);
      rememberFreeAfter(slots);
      if (slots.length) markSaved();

    } catch (error) {
      setStatus(friendlyError(error), 'error');
    }
  })();

  // ---------- save button ----------

  saveButton.addEventListener('click', async () => {
    const freeSlots = cells
      .filter(cell => cell.classList.contains('free'))
      .map(cell => ({ day: cell.dataset.day, hour: Number(cell.dataset.hour) }));

    // One row per continuous block (Monday 12-17 = a single row)
    const rows = ttMergeBlocks(freeSlots);

    saving = true;
    saveButton.disabled = true;
    saveButton.textContent = 'Saving...';
    setStatus('Saving…', '');

    try {
      await api('POST', { timetable: rows });

      rememberFreeAfter(freeSlots);
      markSaved(`✓ Timetable saved: ${freeSlots.length} free hour(s)`);

    } catch (error) {
      markUnsaved();
      setStatus(friendlyError(error), 'error');

    } finally {
      saving = false;
    }
  });
}

/* ========================================
   SKILLS PAGE (saved in this browser)
   ======================================== */

document.addEventListener('DOMContentLoaded', () => {
  const viewMatchingButton = document.getElementById('view-matching-btn');
  const skillInput = document.getElementById('skill-input');
  const addSkillButton = document.getElementById('add-skill-btn');
  const saveSkillsButton = document.getElementById('save-skills-btn');
  const skillsList = document.getElementById('skills-list');
  const skillMessage = document.getElementById('skill-message');

  if (!skillInput || !addSkillButton || !saveSkillsButton || !skillsList) return;

  // LOAD SAVED SKILLS
  let skills = [];
  try {
    skills = JSON.parse(localStorage.getItem('internlinkSkills')) || [];
  } catch {
    skills = [];
  }

  let skillsSaved = localStorage.getItem('internlinkSkillsSaved') === 'true';

  function showMessage(message, success = true) {
    if (!skillMessage) return;
    skillMessage.textContent = message;
    skillMessage.style.display = 'block';
    skillMessage.style.color = success ? '#8de4d3' : '#ff9b9b';
  }

  // DISPLAY SKILLS
  function displaySkills() {
    skillsList.innerHTML = '';

    if (skills.length === 0) {
      skillsList.innerHTML = '<span style="color:var(--text-muted); font-size:14px;">No skills added yet.</span>';
      return;
    }

    skills.forEach((skill, index) => {
      const tag = document.createElement('span');
      tag.className = 'skill-tag';
      tag.innerHTML = `${escapeHTML(skill)}
        <button type="button" class="remove-skill" data-index="${index}">×</button>`;
      skillsList.appendChild(tag);
    });

    // REMOVE SKILL
    skillsList.querySelectorAll('.remove-skill').forEach(button => {
      button.addEventListener('click', () => {
        if (skillsSaved) return;
        skills.splice(Number(button.dataset.index), 1);
        displaySkills();
      });
    });
  }

  // ADD SKILL
  function addSkill() {
    if (skillsSaved) return;

    const skill = skillInput.value.trim();
    if (!skill) return;

    const alreadyExists = skills.some(s => s.toLowerCase() === skill.toLowerCase());
    if (alreadyExists) {
      showMessage('This skill has already been added.', false);
      return;
    }

    skills.push(skill);
    skillInput.value = '';
    displaySkills();
  }

  addSkillButton.addEventListener('click', addSkill);

  skillInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addSkill();
    }
  });

  // SAVE / EDIT SKILLS
  saveSkillsButton.addEventListener('click', () => {

    // EDIT MODE
    if (skillsSaved) {
      skillsSaved = false;
      localStorage.setItem('internlinkSkillsSaved', 'false');
      saveSkillsButton.textContent = 'Save Skills';
      if (viewMatchingButton) viewMatchingButton.style.display = 'none';
      showMessage('Edit your skills and save again.', true);
      return;
    }

    // SAVE MODE
    if (skills.length === 0) {
      showMessage('Please add at least one skill before saving.', false);
      return;
    }

    localStorage.setItem('internlinkSkills', JSON.stringify(skills));
    localStorage.setItem('internlinkSkillsSaved', 'true');
    skillsSaved = true;

    saveSkillsButton.textContent = 'Edit Skills';
    showMessage('✓ Skills saved successfully!', true);
    if (viewMatchingButton) viewMatchingButton.style.display = 'inline-flex';
  });

  // INITIAL LOAD
  displaySkills();

  if (skillsSaved) {
    saveSkillsButton.textContent = 'Edit Skills';
    showMessage('✓ Skills saved successfully!', true);
    if (viewMatchingButton) viewMatchingButton.style.display = 'inline-flex';
  }

  // VIEW MATCHING INTERNSHIPS
  if (viewMatchingButton) {
    viewMatchingButton.addEventListener('click', () => {
      window.location.href = 'jobs.html?skills=match';
    });
  }
});