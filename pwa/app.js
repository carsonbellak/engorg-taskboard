// EngOrg PWA — Mobile Companion App

// Tag <html> when running as an installed PWA (no browser chrome), so CSS can drop
// browser-only spacing — e.g. the home-indicator safe-area strip under the bottom nav,
// which is dead navy space in standalone mode but correct clearance in a browser tab.
try {
  if (window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) {
    document.documentElement.classList.add('standalone');
  }
} catch (e) { /* matchMedia unavailable — leave as browser mode */ }

const firebaseConfig = {
  apiKey: "AIzaSyA0PSZdBoVrNUrDR384m8O5PcMcbDrGGSw",
  authDomain: "assistant-taskboard.firebaseapp.com",
  projectId: "assistant-taskboard",
  storageBucket: "assistant-taskboard.firebasestorage.app",
  messagingSenderId: "1036110821826",
  appId: "1:1036110821826:web:53c88fa09d3d24a141be5b"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
// Android WebViews (the native tablet shell) often can't hold Firestore's default
// WebChannel stream, which left the app blank after login. Auto-detect long-polling
// falls back to it only when needed, so normal browsers are unaffected. Must run
// before any Firestore call.
try { db.settings({ experimentalAutoDetectLongPolling: true, merge: true }); } catch (e) { console.warn('firestore settings:', e); }

// Google OAuth is blocked by Google inside WebViews, so the native Android shell signs in
// through the system account picker and hands us the Google ID token here to finish the
// Firebase sign-in. Exposed for the native side to call.
window.__nativeGoogleCredential = async function (idToken) {
  try {
    const cred = firebase.auth.GoogleAuthProvider.credential(idToken);
    await auth.signInWithCredential(cred);
  } catch (e) {
    showLoginError('Google sign-in failed: ' + (e && e.message ? e.message : e));
  }
};

// ===================== NATIVE INK APP SETTINGS BRIDGE =====================
// The native Android "EngInk" shell keeps a few of its own preferences — pen color/size, the
// "email notebook to" address, and new-notebook defaults (paper, cover/page color). To make them
// the same on every Android device, they live in the user's profile at users/{uid}/data/inkSettings
// and are bridged through this WebView: the native side reads window.__readInkSettings() when it
// opens Ink and pushes changes back via window.__saveInkSettings(json) when it returns. A profile
// listener (setupListeners) keeps the cache fresh. No-ops in a normal browser.
const INK_SETTINGS_LS_KEY = 'engorg_ink_settings';
let inkSettings = {};
try { inkSettings = JSON.parse(localStorage.getItem(INK_SETTINGS_LS_KEY) || '{}') || {}; } catch (e) { inkSettings = {}; }

// Synchronous read for the native side (its evaluateJavascript reads the returned value).
window.__readInkSettings = function () {
  try { return JSON.stringify(inkSettings || {}); } catch (e) { return '{}'; }
};

// Merge the native side's changed prefs into the cache + localStorage + the profile.
window.__saveInkSettings = async function (json) {
  try {
    const patch = (typeof json === 'string') ? JSON.parse(json) : (json || {});
    if (!patch || typeof patch !== 'object') return;
    inkSettings = { ...inkSettings, ...patch };
    try { localStorage.setItem(INK_SETTINGS_LS_KEY, JSON.stringify(inkSettings)); } catch (e) {}
    const uid = auth.currentUser && auth.currentUser.uid;
    if (!uid) return;
    await db.collection('users').doc(uid).collection('data').doc('inkSettings')
      .set({ ...inkSettings, _updatedAt: Date.now() }, { merge: true });
  } catch (e) { console.warn('inkSettings save failed:', e); }
};

const IN_APP_WEBVIEW = /\bwv\b/.test(navigator.userAgent || '');
const NATIVE_AUTH = !!(window.AndroidAuth && typeof window.AndroidAuth.signInWithGoogle === 'function');
// Only hide the web Google button in a WebView that has NO native bridge (there it can't
// work). With the native bridge present the button is re-wired to the native flow below.
if (IN_APP_WEBVIEW && !NATIVE_AUTH) {
  try {
    ['#btn-google-login', '.login-divider'].forEach(sel => {
      const el = document.querySelector(sel);
      if (el) el.style.display = 'none';
    });
  } catch (e) {}
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW:', err));
}

// ===================== iOS "ADD TO HOME SCREEN" BANNER =====================
// Show a gentle prompt on iOS Safari when the PWA isn't already installed.
// Hidden forever once dismissed, and hidden automatically when launched from the home screen.
(function showIOSInstallBannerIfNeeded() {
  try {
    const ua = window.navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    // iPadOS 13+ reports as Mac — catch it via touch support
    const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    const isIOSLike = isIOS || isIPadOS;
    if (!isIOSLike) return;

    // Safari-only: Chrome/Firefox on iOS can't install PWAs and exposing
    // "Add to Home Screen" instructions would be misleading there.
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    if (!isSafari) return;

    // Already running as an installed PWA?
    const isStandalone = window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (isStandalone) return;

    // Respect prior dismissal
    if (localStorage.getItem('iosInstallBannerDismissed') === '1') return;

    const banner = document.getElementById('ios-install-banner');
    if (!banner) return;

    // Wait a beat so it doesn't slam in on first paint
    setTimeout(() => banner.classList.remove('hidden'), 1200);

    document.getElementById('ios-install-dismiss').addEventListener('click', () => {
      banner.classList.add('hidden');
      try { localStorage.setItem('iosInstallBannerDismissed', '1'); } catch (e) {}
    });
  } catch (e) {
    console.warn('iOS install banner:', e);
  }
})();

// ===================== THEMES (synced from desktop) =====================
const COLOR_THEMES = {
  default: { name:'Default', dark:false, vars:{'--bg':'#F8FAFC','--bg-card':'#FFFFFF','--bg-elevated':'#F1F5F9','--border':'#E2E8F0','--text':'#0F172A','--text-secondary':'#334155','--text-muted':'#64748B','--accent':'#3B82F6','--accent-light':'rgba(59,130,246,0.12)','--success':'#22C55E','--warning':'#F59E0B','--danger':'#EF4444','--radius':'12px'} },
  dark: { name:'Dark', dark:true, vars:{'--bg':'#0F172A','--bg-card':'#1E293B','--bg-elevated':'#334155','--border':'#334155','--text':'#F1F5F9','--text-secondary':'#CBD5E1','--text-muted':'#94A3B8','--accent':'#3B82F6','--accent-light':'rgba(59,130,246,0.15)','--success':'#4ADE80','--warning':'#FBBF24','--danger':'#F87171','--radius':'12px'} },
  glassDark: { name:'Liquid Glass Dark', dark:true, style:'glass', vars:{'--bg':'#0C1122','--bg-card':'rgba(200,214,255,0.08)','--bg-elevated':'rgba(200,214,255,0.13)','--border':'rgba(200,214,255,0.18)','--text':'#EEF2FB','--text-secondary':'#C6D0E4','--text-muted':'#93A0BC','--accent':'#8B93FF','--accent-light':'rgba(139,147,255,0.16)','--success':'#34D399','--warning':'#FBBF24','--danger':'#FB7185','--radius':'16px','--glass-c1':'rgba(99,110,241,0.45)','--glass-c2':'rgba(56,189,248,0.34)','--glass-c3':'rgba(167,139,250,0.42)'} },
  glassLight: { name:'Liquid Glass Light', dark:false, style:'glass', vars:{'--bg':'#E7EEFB','--bg-card':'rgba(255,255,255,0.55)','--bg-elevated':'rgba(255,255,255,0.6)','--border':'rgba(255,255,255,0.75)','--text':'#1E293B','--text-secondary':'#475569','--text-muted':'#64748B','--accent':'#6366F1','--accent-light':'rgba(99,102,241,0.14)','--success':'#059669','--warning':'#D97706','--danger':'#E11D48','--radius':'16px','--glass-c1':'rgba(125,180,255,0.55)','--glass-c2':'rgba(255,170,210,0.5)','--glass-c3':'rgba(150,230,200,0.55)'} },
  neon: { name:'Neon', dark:true, vars:{'--bg':'#0A0A0F','--bg-card':'#141420','--bg-elevated':'#1A1A2A','--border':'#2A2A3E','--text':'#E0E0FF','--text-secondary':'#A0A0CC','--text-muted':'#6B6B99','--accent':'#00FFAA','--accent-light':'rgba(0,255,170,0.08)','--success':'#00FF88','--warning':'#FFD600','--danger':'#FF2266','--radius':'6px'} },
  brutalist: { name:'Brutalist', dark:false, vars:{'--bg':'#EDEBDA','--bg-card':'#F6F4E9','--bg-elevated':'#E6E3CF','--border':'#242422','--text':'#1C1C1A','--text-secondary':'#33332A','--text-muted':'#5A5A4C','--accent':'#D93A17','--accent-light':'#F6E4DE','--success':'#2E7D32','--warning':'#B27700','--danger':'#C0281C','--radius':'0px'} },
  nord: { name:'Nord', dark:true, vars:{'--bg':'#2E3440','--bg-card':'#3B4252','--bg-elevated':'#434C5E','--border':'#434C5E','--text':'#ECEFF4','--text-secondary':'#D8DEE9','--text-muted':'#81A1C1','--accent':'#88C0D0','--accent-light':'rgba(136,192,208,0.12)','--success':'#A3BE8C','--warning':'#EBCB8B','--danger':'#BF616A','--radius':'8px'} },
  midnight: { name:'Midnight', dark:true, vars:{'--bg':'#13111C','--bg-card':'#1C1929','--bg-elevated':'#2D2640','--border':'#2D2640','--text':'#E8E4F0','--text-secondary':'#C4BDD4','--text-muted':'#8B80A5','--accent':'#A78BFA','--accent-light':'rgba(167,139,250,0.15)','--success':'#4ADE80','--warning':'#FBBF24','--danger':'#F87171','--radius':'12px'} },
  forest: { name:'Forest', dark:false, vars:{'--bg':'#E3EBDD','--bg-card':'#FAFCF7','--bg-elevated':'#DAE7D2','--border':'#CCDCC1','--text':'#1E3325','--text-secondary':'#33543C','--text-muted':'#5E7D64','--accent':'#2F8F5B','--accent-light':'#DCEFE0','--success':'#2FA35C','--warning':'#D9902B','--danger':'#D4574E','--radius':'12px'} },
  ocean: { name:'Ocean', dark:true, vars:{'--bg':'#0C1222','--bg-card':'#131D33','--bg-elevated':'#1A2844','--border':'#1E3055','--text':'#E0E8F5','--text-secondary':'#B0C4E0','--text-muted':'#6B8DBB','--accent':'#0EA5E9','--accent-light':'rgba(14,165,233,0.15)','--success':'#34D399','--warning':'#FBBF24','--danger':'#FB7185','--radius':'12px'} },
  rose: { name:'Rose', dark:false, vars:{'--bg':'#FEE2E8','--bg-card':'#FFFFFF','--bg-elevated':'#FECDD3','--border':'#FECDD3','--text':'#4C0519','--text-secondary':'#881337','--text-muted':'#BE185D','--accent':'#E11D48','--accent-light':'#FFE4E6','--success':'#22C55E','--warning':'#F59E0B','--danger':'#EF4444','--radius':'12px'} },
  sand: { name:'Sand', dark:false, vars:{'--bg':'#F0EBE1','--bg-card':'#FFFFFF','--bg-elevated':'#E8E0D0','--border':'#D4C9B8','--text':'#3D3425','--text-secondary':'#5C503C','--text-muted':'#8C7D66','--accent':'#B45309','--accent-light':'#FEF3C7','--success':'#22C55E','--warning':'#F59E0B','--danger':'#EF4444','--radius':'12px'} },
  soft: { name:'Soft', dark:false, vars:{'--bg':'#FAE8FF','--bg-card':'#FFFFFF','--bg-elevated':'#F5D0FE','--border':'#F0ABFC','--text':'#4A1D6A','--text-secondary':'#6B2F8A','--text-muted':'#A855F7','--accent':'#C084FC','--accent-light':'#FAE8FF','--success':'#86EFAC','--warning':'#FDE68A','--danger':'#FCA5A5','--radius':'18px'} },
  mono: { name:'Mono', dark:false, vars:{'--bg':'#F5F5F5','--bg-card':'#FFFFFF','--bg-elevated':'#EEEEEE','--border':'#DDDDDD','--text':'#111111','--text-secondary':'#333333','--text-muted':'#777777','--accent':'#111111','--accent-light':'#F0F0F0','--success':'#333333','--warning':'#666666','--danger':'#111111','--radius':'3px'} },
  grunge: { name:'Grunge', dark:true, vars:{'--bg':'#33291E','--bg-card':'#352C22','--bg-elevated':'#3D3328','--border':'#504030','--text':'#D4C8B0','--text-secondary':'#B8A888','--text-muted':'#8A7860','--accent':'#C8553A','--accent-light':'rgba(200,85,58,0.12)','--success':'#7AA44A','--warning':'#CC9933','--danger':'#C83A3A','--radius':'3px'} },
  hacker: { name:'Hacker', dark:true, vars:{'--bg':'#0F0F0F','--bg-card':'#111111','--bg-elevated':'#1A1A1A','--border':'#1A3A1A','--text':'#00FF41','--text-secondary':'#00CC33','--text-muted':'#008822','--accent':'#00FF41','--accent-light':'rgba(0,255,65,0.06)','--success':'#00FF41','--warning':'#CCFF00','--danger':'#FF3300','--radius':'0px'} },
  highContrast: { name:'High Contrast', dark:true, vars:{'--bg':'#1A1A1A','--bg-card':'#1A1A1A','--bg-elevated':'#333333','--border':'#555555','--text':'#FFFFFF','--text-secondary':'#E0E0E0','--text-muted':'#BBBBBB','--accent':'#00BFFF','--accent-light':'rgba(0,191,255,0.2)','--success':'#00FF7F','--warning':'#FFD700','--danger':'#FF4444','--radius':'10px'} },
  sunset: { name:'Sunset', dark:true, vars:{'--bg':'#241530','--bg-card':'rgba(255,255,255,0.05)','--bg-elevated':'rgba(255,255,255,0.08)','--border':'rgba(255,140,80,0.15)','--text':'#FDE8D8','--text-secondary':'#E8C4AC','--text-muted':'#B08870','--accent':'#FF8C50','--accent-light':'rgba(255,140,80,0.12)','--success':'#4ADE80','--warning':'#FBBF24','--danger':'#FB7185','--radius':'14px'} },
};

// Popular editor & browser themes — the SAME compact palettes as the desktop's
// POPULAR_PALETTES (renderer/settings.js); keep the two in sync. Expanded into the
// PWA's var set and shown in their own "Editor & browser themes" section.
const POPULAR_PALETTES = {
  dracula:         { name: 'Dracula', desc: 'Classic purple & pink dark', dark: true, bg: '#282A36', bg2: '#21222C', sidebar: '#21222C', header: '#191A21', card: '#343746', input: '#21222C', hover: '#44475A', border: '#44475A', borderLight: '#343746', text: '#F8F8F2', text2: '#E2E2DC', muted: '#A2A9CC', faint: '#6272A4', accent: '#BD93F9', accentHover: '#CBA9FB', accentText: '#CAA9FA', success: '#50FA7B', warning: '#F1FA8C', danger: '#FF5555' },
  oneDarkPro:      { name: 'One Dark Pro', desc: "Atom's iconic dark", dark: true, bg: '#282C34', bg2: '#21252B', sidebar: '#21252B', header: '#1E2227', card: '#2C313A', input: '#1D1F23', hover: '#353B45', border: '#3E4452', borderLight: '#2C313A', text: '#D7DAE0', text2: '#ABB2BF', muted: '#8B919C', faint: '#5C6370', accent: '#61AFEF', accentHover: '#7CBEF4', accentText: '#7CBEF4', success: '#98C379', warning: '#E5C07B', danger: '#E06C75' },
  monokaiPro:      { name: 'Monokai Pro', desc: 'Warm, vivid Monokai', dark: true, bg: '#2D2A2E', bg2: '#221F22', sidebar: '#221F22', header: '#19181A', card: '#363337', input: '#221F22', hover: '#403E41', border: '#4A474B', borderLight: '#363337', text: '#FCFCFA', text2: '#C1C0C0', muted: '#939293', faint: '#727072', accent: '#AB9DF2', accentHover: '#BDB2F5', accentText: '#BDB2F5', success: '#A9DC76', warning: '#FFD866', danger: '#FF6188' },
  tokyoNight:      { name: 'Tokyo Night', desc: 'Neon-lit city after dark', dark: true, bg: '#1A1B26', bg2: '#16161E', sidebar: '#16161E', header: '#16161E', card: '#1F2335', input: '#16161E', hover: '#292E42', border: '#2F3549', borderLight: '#232433', text: '#C0CAF5', text2: '#A9B1D6', muted: '#7A80A3', faint: '#565F89', accent: '#7AA2F7', accentHover: '#8FB2FA', accentText: '#8FB2FA', success: '#9ECE6A', warning: '#E0AF68', danger: '#F7768E' },
  catppuccinMocha: { name: 'Catppuccin Mocha', desc: 'Soothing pastel dark', dark: true, radius: [8, 10, 14], bg: '#1E1E2E', bg2: '#181825', sidebar: '#181825', header: '#181825', card: '#28283D', input: '#181825', hover: '#313244', border: '#45475A', borderLight: '#313244', text: '#CDD6F4', text2: '#BAC2DE', muted: '#A6ADC8', faint: '#7F849C', accent: '#CBA6F7', accentHover: '#D7BBFA', accentText: '#D7BBFA', success: '#A6E3A1', warning: '#F9E2AF', danger: '#F38BA8' },
  catppuccinLatte: { name: 'Catppuccin Latte', desc: 'Soothing pastel light', dark: false, radius: [8, 10, 14], bg: '#EFF1F5', bg2: '#E6E9EF', sidebar: '#E6E9EF', header: '#DCE0E8', card: '#F8F9FB', input: '#FFFFFF', hover: '#DCE0E8', border: '#CCD0DA', borderLight: '#DCE0E8', text: '#4C4F69', text2: '#5C5F77', muted: '#6C6F85', faint: '#9CA0B0', accent: '#8839EF', accentHover: '#7426DB', accentText: '#7426DB', accentBg: '#EDE3FC', success: '#40A02B', warning: '#DF8E1D', danger: '#D20F39' },
  githubDimmed:    { name: 'GitHub Dark Dimmed', desc: "GitHub's soft dark", dark: true, bg: '#22272E', bg2: '#1C2128', sidebar: '#1C2128', header: '#1C2128', card: '#2D333B', input: '#1C2128', hover: '#373E47', border: '#444C56', borderLight: '#373E47', text: '#CDD9E5', text2: '#ADBAC7', muted: '#768390', faint: '#636E7B', accent: '#539BF5', accentHover: '#6CB6FF', accentText: '#6CB6FF', success: '#57AB5A', warning: '#C69026', danger: '#E5534B' },
  githubLight:     { name: 'GitHub Light', desc: "GitHub's crisp light", dark: false, bg: '#FFFFFF', bg2: '#F6F8FA', sidebar: '#F6F8FA', header: '#F6F8FA', card: '#FFFFFF', input: '#FFFFFF', hover: '#EAEEF2', border: '#D0D7DE', borderLight: '#D8DEE4', text: '#1F2328', text2: '#424A53', muted: '#656D76', faint: '#8C959F', accent: '#0969DA', accentHover: '#0550AE', accentText: '#0969DA', accentBg: '#DDF4FF', success: '#1A7F37', warning: '#9A6700', danger: '#D1242F' },
  nightOwl:        { name: 'Night Owl', desc: 'Made for late-night work', dark: true, bg: '#011627', bg2: '#01111D', sidebar: '#01111D', header: '#010E17', card: '#0B2942', input: '#01111D', hover: '#13344F', border: '#1D3B53', borderLight: '#0B2942', text: '#D6DEEB', text2: '#B8C4D6', muted: '#8BA0B4', faint: '#5F7E97', accent: '#82AAFF', accentHover: '#9DBCFF', accentText: '#9DBCFF', success: '#ADDB67', warning: '#ECC48D', danger: '#EF5350' },
  rosePine:        { name: 'Rosé Pine', desc: 'Muted, dusky florals', dark: true, radius: [8, 10, 14], bg: '#191724', bg2: '#1F1D2E', sidebar: '#1F1D2E', header: '#16141F', card: '#26233A', input: '#1F1D2E', hover: '#312E48', border: '#403D52', borderLight: '#26233A', text: '#E0DEF4', text2: '#C8C5E0', muted: '#908CAA', faint: '#6E6A86', accent: '#C4A7E7', accentHover: '#D2BBEE', accentText: '#EBBCBA', success: '#9CCFD8', warning: '#F6C177', danger: '#EB6F92' },
  palenight:       { name: 'Material Palenight', desc: 'Soft purple Material', dark: true, bg: '#292D3E', bg2: '#232635', sidebar: '#232635', header: '#202331', card: '#31364A', input: '#232635', hover: '#3A3F58', border: '#414863', borderLight: '#31364A', text: '#E4E8F7', text2: '#A6ACCD', muted: '#878EB0', faint: '#676E95', accent: '#C792EA', accentHover: '#D4A9EF', accentText: '#D4A9EF', success: '#C3E88D', warning: '#FFCB6B', danger: '#F07178' },
  gruvboxDark:     { name: 'Gruvbox Dark', desc: 'Retro groove, earthy warmth', dark: true, radius: [4, 6, 8], bg: '#282828', bg2: '#1D2021', sidebar: '#1D2021', header: '#1D2021', card: '#32302F', input: '#1D2021', hover: '#3C3836', border: '#504945', borderLight: '#3C3836', text: '#EBDBB2', text2: '#D5C4A1', muted: '#A89984', faint: '#7C6F64', accent: '#FE8019', accentHover: '#FF9A45', accentText: '#FE9A4A', success: '#B8BB26', warning: '#FABD2F', danger: '#FB4934' },
  everforest:      { name: 'Everforest', desc: 'Comfy green forest dark', dark: true, bg: '#2D353B', bg2: '#272E33', sidebar: '#272E33', header: '#232A2E', card: '#343F44', input: '#272E33', hover: '#3D484D', border: '#475258', borderLight: '#3D484D', text: '#D3C6AA', text2: '#C5BA9F', muted: '#9DA9A0', faint: '#7A8478', accent: '#7FBBB3', accentHover: '#93C9C1', accentText: '#A7C080', success: '#A7C080', warning: '#DBBC7F', danger: '#E67E80' },
  kanagawa:        { name: 'Kanagawa', desc: 'Inspired by The Great Wave', dark: true, bg: '#1F1F28', bg2: '#1A1A22', sidebar: '#1A1A22', header: '#16161D', card: '#2A2A37', input: '#16161D', hover: '#363646', border: '#3C3C51', borderLight: '#2A2A37', text: '#DCD7BA', text2: '#C8C093', muted: '#938F7E', faint: '#727169', accent: '#7E9CD8', accentHover: '#98B0E2', accentText: '#98B0E2', success: '#98BB6C', warning: '#E6C384', danger: '#E46876' },
  synthwave84:     { name: "SynthWave '84", desc: 'Retro neon outrun', dark: true, bg: '#262335', bg2: '#241B2F', sidebar: '#241B2F', header: '#1E1A2B', card: '#2A2139', input: '#1E1A2B', hover: '#34294F', border: '#3E3460', borderLight: '#2F2645', text: '#F4EEFF', text2: '#D8CDEB', muted: '#9A92BE', faint: '#6D6A99', accent: '#FF7EDB', accentHover: '#FF9EE5', accentText: '#FF9EE5', success: '#72F1B8', warning: '#FEDE5D', danger: '#FE4450' },
  solarizedDark:   { name: 'Solarized Dark', desc: 'Precision colors, dark', dark: true, bg: '#002B36', bg2: '#00212B', sidebar: '#00212B', header: '#001E26', card: '#073642', input: '#00212B', hover: '#0A4555', border: '#124D5C', borderLight: '#073642', text: '#EEE8D5', text2: '#93A1A1', muted: '#839496', faint: '#586E75', accent: '#268BD2', accentHover: '#3A9BE0', accentText: '#4AA3E3', success: '#859900', warning: '#B58900', danger: '#DC322F' },
  solarizedLight:  { name: 'Solarized Light', desc: 'Precision colors, light', dark: false, bg: '#FDF6E3', bg2: '#EEE8D5', sidebar: '#EEE8D5', header: '#EEE8D5', card: '#FFFBEF', input: '#FDF6E3', hover: '#E8E1CB', border: '#DDD6C1', borderLight: '#EEE8D5', text: '#073642', text2: '#586E75', muted: '#657B83', faint: '#93A1A1', accent: '#268BD2', accentHover: '#1F78B8', accentText: '#1F6FAB', accentBg: '#E3EEF5', success: '#859900', warning: '#B58900', danger: '#DC322F' },
  materialDark:    { name: 'Material Dark', desc: "Chrome's dark mode palette", dark: true, radius: [8, 12, 16], bg: '#202124', bg2: '#292A2D', sidebar: '#292A2D', header: '#35363A', card: '#303134', input: '#202124', hover: '#3C4043', border: '#3C4043', borderLight: '#303134', text: '#E8EAED', text2: '#BDC1C6', muted: '#9AA0A6', faint: '#5F6368', accent: '#8AB4F8', accentHover: '#AECBFA', accentText: '#AECBFA', success: '#81C995', warning: '#FDD663', danger: '#F28B82' },
  materialLight:   { name: 'Material Light', desc: "Chrome's light Material palette", dark: false, radius: [8, 12, 16], bg: '#FFFFFF', bg2: '#F8F9FA', sidebar: '#F1F3F4', header: '#F1F3F4', card: '#FFFFFF', input: '#FFFFFF', hover: '#E8EAED', border: '#DADCE0', borderLight: '#E8EAED', text: '#202124', text2: '#3C4043', muted: '#5F6368', faint: '#80868B', accent: '#1A73E8', accentHover: '#1967D2', accentText: '#1967D2', accentBg: '#E8F0FE', success: '#188038', warning: '#E37400', danger: '#D93025' },
};
function _hexRgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
for (const [id, p] of Object.entries(POPULAR_PALETTES)) {
  const [r, g, b] = _hexRgb(p.accent);
  COLOR_THEMES[id] = { name: p.name, dark: !!p.dark, group: 'popular', vars: {
    '--bg': p.bg, '--bg-card': p.card, '--bg-elevated': p.hover, '--border': p.border,
    '--text': p.text, '--text-secondary': p.text2, '--text-muted': p.muted,
    '--accent': p.accent, '--accent-light': p.accentBg || `rgba(${r},${g},${b},${p.dark ? 0.16 : 0.12})`,
    '--success': p.success, '--warning': p.warning, '--danger': p.danger,
    '--radius': ((p.radius || [6, 8, 10])[2] + 2) + 'px',
  } };
}

// Signature mixes — the SAME palettes as the desktop's UNIQUE_PALETTES
// (renderer/settings.js); keep the two in sync. Expanded like POPULAR_PALETTES and
// shown in their own "Signature mixes" section.
const UNIQUE_PALETTES = {
  blueprint:       { name: 'Blueprint', desc: 'Drafting cyan on blueprint blue', dark: true, radius: [2, 3, 4], bg: '#12305A', bg2: '#0F2950', sidebar: '#0D2547', header: '#0B2142', card: '#18396A', input: '#0F2950', hover: '#1F4479', border: '#2C5288', borderLight: '#1F4479', text: '#E6F0FF', text2: '#C3D6F2', muted: '#8FAAD3', faint: '#6582B0', accent: '#2E8FD0', accentHover: '#45A2DE', accentText: '#8FD3FF', success: '#5FD3A0', warning: '#F2C14E', danger: '#FF7A6B' },
  copperPatina:    { name: 'Copper Patina', desc: 'Verdigris teal & burnished copper', dark: true, bg: '#16292A', bg2: '#122223', sidebar: '#112021', header: '#0F1C1D', card: '#1D3435', input: '#122223', hover: '#264243', border: '#2F4F4F', borderLight: '#223B3C', text: '#E8E2D6', text2: '#CFC6B4', muted: '#93A89F', faint: '#6A817A', accent: '#C06A35', accentHover: '#D27E48', accentText: '#E59A66', success: '#6FBF9A', warning: '#D9A441', danger: '#D9594C' },
  aurora:          { name: 'Aurora', desc: 'Green & violet over a polar night', dark: true, radius: [8, 10, 14], bg: '#0F1A26', bg2: '#0C1620', sidebar: '#0B141D', header: '#0A121A', card: '#152535', input: '#0C1620', hover: '#1C3044', border: '#24394F', borderLight: '#1A2B3D', text: '#E2F1EE', text2: '#BFD9D4', muted: '#86A6A6', faint: '#5E7D84', accent: '#258F72', accentHover: '#2FA584', accentText: '#ACA0FF', success: '#7FD68A', warning: '#E8C56A', danger: '#E77AA3' },
  emberAsh:        { name: 'Ember & Ash', desc: 'Smoldering orange on cool charcoal', dark: true, bg: '#1E1F22', bg2: '#191A1C', sidebar: '#18191B', header: '#151617', card: '#26272B', input: '#191A1C', hover: '#303136', border: '#393B40', borderLight: '#2B2C30', text: '#ECE7E2', text2: '#CFC8C1', muted: '#9A948E', faint: '#6E6964', accent: '#D0531F', accentHover: '#E26A35', accentText: '#FF9259', success: '#7DB37A', warning: '#E3A33B', danger: '#E5484D' },
  bioluminescence: { name: 'Bioluminescence', desc: 'Glowing cyan & jellyfish pink', dark: true, radius: [8, 10, 14], bg: '#08192A', bg2: '#071522', sidebar: '#06131F', header: '#05111B', card: '#0D2436', input: '#071522', hover: '#133146', border: '#193A52', borderLight: '#102A3D', text: '#D8F3F5', text2: '#B2DCE2', muted: '#73A4AE', faint: '#4F7C87', accent: '#0B8585', accentHover: '#0E9C9C', accentText: '#5AE6DE', success: '#5BE3A0', warning: '#F5C66A', danger: '#FF6AAA' },
  plumGold:        { name: 'Plum & Gold', desc: 'Velvet plum with antique gold', dark: true, bg: '#24152A', bg2: '#1E1123', sidebar: '#1D1022', header: '#190E1D', card: '#2E1C35', input: '#1E1123', hover: '#3A2442', border: '#46304F', borderLight: '#352240', text: '#F2E8EE', text2: '#DCCBD6', muted: '#A790A3', faint: '#7A6378', accent: '#A8842C', accentHover: '#BC983C', accentText: '#E2C26A', success: '#8CC08A', warning: '#E6B450', danger: '#E2647A' },
  vaporwave:       { name: 'Vaporwave', desc: 'Hot pink & mint on dusk purple', dark: true, radius: [8, 10, 14], bg: '#221A3A', bg2: '#1C1531', sidebar: '#1B142F', header: '#17112A', card: '#2B2148', input: '#1C1531', hover: '#362A58', border: '#44356A', borderLight: '#322752', text: '#F5ECFF', text2: '#DACCF2', muted: '#A492C8', faint: '#7867A0', accent: '#D0428F', accentHover: '#E05CA6', accentText: '#5FE6D0', success: '#7BE8A8', warning: '#FFD27A', danger: '#FF5C7A' },
  espresso:        { name: 'Espresso', desc: 'Dark roast with a crema finish', dark: true, bg: '#211915', bg2: '#1B1411', sidebar: '#1A1310', header: '#16100D', card: '#2A201B', input: '#1B1411', hover: '#352923', border: '#42332B', borderLight: '#30251F', text: '#F0E6DC', text2: '#D6C6B6', muted: '#A28F7E', faint: '#776656', accent: '#A86B3C', accentHover: '#BC7F4E', accentText: '#D9A77A', success: '#8DB583', warning: '#D9A75A', danger: '#D96A5A' },
  absinthe:        { name: 'Absinthe', desc: 'Chartreuse glow in a green bottle', dark: true, bg: '#141C14', bg2: '#111811', sidebar: '#101610', header: '#0E140E', card: '#1A251A', input: '#111811', hover: '#223022', border: '#2C3D2B', borderLight: '#1F2C1F', text: '#E6EEDC', text2: '#C9D6BC', muted: '#93A585', faint: '#687A5D', accent: '#5F8A10', accentHover: '#729F1A', accentText: '#B5E04A', success: '#7FD18B', warning: '#E8C547', danger: '#E0605A' },
  nebula:          { name: 'Nebula', desc: 'Violet space, magenta dust', dark: true, radius: [8, 10, 14], bg: '#15142B', bg2: '#121124', sidebar: '#111023', header: '#0F0E1F', card: '#1D1B3A', input: '#121124', hover: '#272549', border: '#322F59', borderLight: '#232143', text: '#ECE9FF', text2: '#CFCAF0', muted: '#9690C2', faint: '#6B6596', accent: '#7B5CE0', accentHover: '#8F74EA', accentText: '#F28AD0', success: '#6ED8C0', warning: '#F2C46A', danger: '#FF6B8B' },
  matchaLatte:     { name: 'Matcha Latte', desc: 'Whisked green tea & steamed milk', dark: false, radius: [8, 10, 14], bg: '#F3EFE4', bg2: '#EAE5D6', sidebar: '#EAE5D6', header: '#E3DDCB', card: '#FBF9F3', input: '#FFFFFF', hover: '#E3DDCB', border: '#D5CDB6', borderLight: '#E3DDCB', text: '#2E3424', text2: '#4A5340', muted: '#6F775F', faint: '#9DA28C', accent: '#5A7D2A', accentHover: '#4A6A20', accentText: '#4A6A20', accentBg: '#E3EBD2', success: '#3F8A3A', warning: '#B7791F', danger: '#C2453A' },
  peachTeal:       { name: 'Peach & Teal', desc: 'Sunny apricot with a deep teal pop', dark: false, bg: '#FCEFE6', bg2: '#F8E4D6', sidebar: '#F8E4D6', header: '#F4D9C6', card: '#FFF9F5', input: '#FFFFFF', hover: '#F4D9C6', border: '#EBCBB4', borderLight: '#F4D9C6', text: '#2F2A28', text2: '#4F4440', muted: '#7D6A62', faint: '#A8968D', accent: '#127C78', accentHover: '#0E6663', accentText: '#0E6663', accentBg: '#D5ECEA', success: '#2E8A4A', warning: '#C47A12', danger: '#D0443A' },
  lavenderSage:    { name: 'Lavender & Sage', desc: 'Herb-garden purple & soft green', dark: false, radius: [8, 10, 14], bg: '#F1EEF6', bg2: '#E8E3F0', sidebar: '#E8E3F0', header: '#DFD8EA', card: '#FBFAFD', input: '#FFFFFF', hover: '#DFD8EA', border: '#D1C8E0', borderLight: '#DFD8EA', text: '#2D2838', text2: '#4A4359', muted: '#716A80', faint: '#9F98AD', accent: '#7656B5', accentHover: '#6446A0', accentText: '#4F7A4B', accentBg: '#E8E0F5', success: '#5E8C5A', warning: '#B98324', danger: '#C24E5E' },
  terracotta:      { name: 'Terracotta', desc: 'Sun-baked clay & olive groves', dark: false, radius: [4, 6, 8], bg: '#F2E6DA', bg2: '#EADBCB', sidebar: '#EADBCB', header: '#E2CFBC', card: '#FBF5EF', input: '#FFFFFF', hover: '#E2CFBC', border: '#D6BFA8', borderLight: '#E2CFBC', text: '#3A2A20', text2: '#5A4335', muted: '#84695A', faint: '#AD9686', accent: '#B5532E', accentHover: '#9C4525', accentText: '#5F6F22', accentBg: '#F3DDD2', success: '#6B7F2E', warning: '#C28A1E', danger: '#B83A2E' },
  sakuraIndigo:    { name: 'Sakura & Indigo', desc: 'Cherry blossoms & indigo dye', dark: false, bg: '#FBEFF2', bg2: '#F6E3E8', sidebar: '#F6E3E8', header: '#F0D6DE', card: '#FFFAFB', input: '#FFFFFF', hover: '#F0D6DE', border: '#E7C6D0', borderLight: '#F0D6DE', text: '#23233F', text2: '#3D3D60', muted: '#6A6888', faint: '#9C99B3', accent: '#3D4A9E', accentHover: '#313D86', accentText: '#313D86', accentBg: '#E1E4F5', success: '#3E8A5E', warning: '#B57B1C', danger: '#C93A5E' },
  risograph:       { name: 'Risograph', desc: 'Blue & fluoro pink ink on newsprint', dark: false, radius: [2, 3, 4], bg: '#F4F1E8', bg2: '#ECE8DC', sidebar: '#ECE8DC', header: '#E4DFD0', card: '#FBFAF5', input: '#FFFFFF', hover: '#E4DFD0', border: '#D3CDBB', borderLight: '#E4DFD0', text: '#1F2433', text2: '#3A4052', muted: '#686D7C', faint: '#9A9DA6', accent: '#0074B8', accentHover: '#00629C', accentText: '#D6336C', accentBg: '#DDEBF5', success: '#00965A', warning: '#D98200', danger: '#E0386B' },
  seafoamCoral:    { name: 'Seafoam & Coral', desc: 'Mint shallows with a coral reef', dark: false, radius: [8, 10, 14], bg: '#E8F4F0', bg2: '#DCEEE8', sidebar: '#DCEEE8', header: '#CFE6DE', card: '#F7FCFA', input: '#FFFFFF', hover: '#CFE6DE', border: '#BBD9CE', borderLight: '#CFE6DE', text: '#1E3330', text2: '#355049', muted: '#5C7A72', faint: '#8DA8A0', accent: '#D9573F', accentHover: '#C24A34', accentText: '#B84530', accentBg: '#FBE3DD', success: '#2E9A6A', warning: '#C98A1A', danger: '#C8343A' },
  arctic:          { name: 'Arctic', desc: 'Glacier ice & deep indigo', dark: false, bg: '#EEF3F8', bg2: '#E3EBF3', sidebar: '#E3EBF3', header: '#D8E3EE', card: '#FAFCFE', input: '#FFFFFF', hover: '#D8E3EE', border: '#C6D4E3', borderLight: '#D8E3EE', text: '#1A2433', text2: '#34435A', muted: '#5E6F86', faint: '#8E9DB1', accent: '#3B4DB8', accentHover: '#2F3F9E', accentText: '#2F3F9E', accentBg: '#E0E5F7', success: '#1F8A7A', warning: '#B8801C', danger: '#C83C4C' },
};
for (const [id, p] of Object.entries(UNIQUE_PALETTES)) {
  const [r, g, b] = _hexRgb(p.accent);
  COLOR_THEMES[id] = { name: p.name, dark: !!p.dark, group: 'unique', vars: {
    '--bg': p.bg, '--bg-card': p.card, '--bg-elevated': p.hover, '--border': p.border,
    '--text': p.text, '--text-secondary': p.text2, '--text-muted': p.muted,
    '--accent': p.accent, '--accent-light': p.accentBg || `rgba(${r},${g},${b},${p.dark ? 0.16 : 0.12})`,
    '--success': p.success, '--warning': p.warning, '--danger': p.danger,
    '--radius': ((p.radius || [6, 8, 10])[2] + 2) + 'px',
  } };
}

// ===================== PWA-LOCAL SETTINGS =====================
// The PWA keeps its OWN settings (theme, hotbar, note defaults) independent of the
// desktop app. They live in a dedicated Firestore doc — users/{uid}/data/pwaSettings —
// that the desktop never reads or writes (the desktop uploads its settings doc with a
// full .set(), which would otherwise clobber anything we stashed in the shared doc).
// A localStorage cache mirrors them so the theme + hotbar apply instantly on load and
// keep working offline. This doc DOES sync across the user's own phones/tablets/browsers.
const PWA_NAV_ITEMS = [
  { id: 'notes', label: 'Notes' }, { id: 'board', label: 'Board' }, { id: 'ink', label: 'EngInk' },
  { id: 'ecosystem', label: 'Tree' }, { id: 'timeline', label: 'Timeline' }, { id: 'calendar', label: 'Calendar' },
  { id: 'purchases', label: 'Orders' }, { id: 'stats', label: 'Stats' }, { id: 'timers', label: 'Timers' },
  { id: 'printer', label: 'Printer' }, { id: 'share', label: 'Share' }, { id: 'food', label: 'Food' }, { id: 'pc', label: 'My PC' },
].filter(n => n.id !== 'ink' || NATIVE_AUTH); // EngInk exists only in the Android shell
const PWA_SETTINGS_DEFAULTS = {
  theme: 'sync',           // 'sync' = follow the desktop theme; otherwise a COLOR_THEMES id
  glassStrength: null,     // null = follow the desktop's Liquid Glass slider; 0..1 to override
  noteSortMode: 'priority',
  noteColorMode: 'category',
  navHidden: [],           // nav ids hidden from the bottom bar
  navOrder: [],            // nav ids in display order (any missing appended in default order)
};
const PWA_SETTINGS_LS_KEY = 'engorg_pwa_settings';
let pwaSettings = { ...PWA_SETTINGS_DEFAULTS };

let _themeVarsApplied = [];
function applyTheme(themeId) {
  if (themeId === 'glass') themeId = 'glassDark'; // old single glass → dark variant
  const theme = COLOR_THEMES[themeId] || COLOR_THEMES.dark;
  const root = document.documentElement;
  // Drop vars the previous theme set that this one doesn't define (e.g. glass tints).
  for (const prop of _themeVarsApplied) {
    if (!(prop in theme.vars)) root.style.removeProperty(prop);
  }
  for (const [prop, val] of Object.entries(theme.vars)) {
    root.style.setProperty(prop, val);
  }
  _themeVarsApplied = Object.keys(theme.vars);
  // Drive native controls (select dropdown popups, scrollbars) to match the theme.
  root.style.colorScheme = theme.dark ? 'dark' : 'light';
  document.body.classList.toggle('theme-dark', theme.dark);
  document.body.classList.toggle('theme-light', !theme.dark);
  document.body.dataset.style = theme.style || ''; // enables the liquid-glass CSS

  // Update meta theme-color
  // (the page background, like native apps — an accent-tinted status bar looks dated)
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.vars['--bg'] || '#0F172A');

  // Liquid-glass translucency (mirrors the desktop slider, synced via settings).
  applyGlassStrength();
}

// Reflect the Liquid Glass translucency (0 = frosted, 1 = fully see-through). The PWA's
// own override wins; otherwise it follows the desktop's synced slider.
function applyGlassStrength() {
  const s = (typeof pwaSettings !== 'undefined' && typeof pwaSettings.glassStrength === 'number')
    ? pwaSettings.glassStrength
    : (typeof data !== 'undefined' && typeof data.settings?.glassStrength === 'number')
      ? data.settings.glassStrength : 0.5;
  document.documentElement.style.setProperty('--glass-strength', String(Math.max(0, Math.min(1, s))));
}

// The theme actually shown: the PWA's own pick, or the desktop's when set to "Match desktop".
function effectiveTheme() {
  const t = pwaSettings.theme;
  if (t && t !== 'sync' && COLOR_THEMES[t]) return t;
  const dt = data && data.settings && data.settings.theme;
  return (dt && COLOR_THEMES[dt]) ? dt : 'dark';
}
function applyAppearance() {
  applyTheme(effectiveTheme()); // applyTheme() also calls applyGlassStrength()
}

// Nav ids in display order: the user's order first (known ids only), then any nav item
// they haven't explicitly ordered, in the default order.
function orderedNavIds() {
  const order = [];
  (pwaSettings.navOrder || []).forEach(id => {
    if (PWA_NAV_ITEMS.find(n => n.id === id) && !order.includes(id)) order.push(id);
  });
  PWA_NAV_ITEMS.forEach(n => { if (!order.includes(n.id)) order.push(n.id); });
  return order;
}

// Reorder + show/hide the bottom-nav tabs from the PWA hotbar settings. The Printer tab
// stays gated on the desktop's printerEnabled flag even when the user un-hides it here.
function applyHotbar() {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;
  const printerOn = !!(data && data.settings && data.settings.printerEnabled);
  const hidden = new Set(pwaSettings.navHidden || []);
  const visibleIds = [];
  orderedNavIds().forEach(id => {
    const el = nav.querySelector(`.nav-item[data-navid="${id}"]`);
    if (!el) return;
    nav.appendChild(el); // moving an existing node keeps its click listener
    let visible = !hidden.has(id);
    if (id === 'printer') visible = visible && printerOn;
    if (id === 'pc') { visible = visible && !!pcPanel; el.querySelector('.nav-label').textContent = navLabel(id); }
    el.style.display = visible ? '' : 'none';
    if (visible) visibleIds.push(id);
  });
  // Never leave the bar completely empty — fall back to Notes.
  if (visibleIds.length === 0) {
    const notes = nav.querySelector('.nav-item[data-navid="notes"]');
    if (notes) notes.style.display = '';
  }
  // Like a native iOS tab bar: at most 5 slots. With more, the first 4 stay in the bar
  // and the rest move under a "More" tab (a sheet), instead of a sideways-scrolling bar.
  const more = document.getElementById('nav-more');
  navOverflowIds = visibleIds.length > NAV_MAX_TABS ? visibleIds.slice(NAV_MAX_TABS - 1) : [];
  navOverflowIds.forEach(id => { nav.querySelector(`.nav-item[data-navid="${id}"]`).style.display = 'none'; });
  if (more) { nav.appendChild(more); more.classList.toggle('hidden', !navOverflowIds.length); }
  syncNavMore();
}

// The PC panel is called what the PC calls it.
const navLabel = (id) => (id === 'pc' && pcPanel && pcPanel.title ? String(pcPanel.title) : PWA_NAV_ITEMS.find(n => n.id === id)?.label || id);
const NAV_MAX_TABS = 5;
let navOverflowIds = [];
// The More tab lights up when the current view lives under it.
function syncNavMore() {
  const more = document.getElementById('nav-more');
  if (more) more.classList.toggle('active', navOverflowIds.includes(currentView));
}
function openNavMore() {
  const grid = document.getElementById('nav-more-grid');
  grid.innerHTML = navOverflowIds.map(id => {
    const src = document.querySelector(`.nav-item[data-navid="${id}"]`);
    const label = navLabel(id);
    return `<button class="nav-more-tile${id === currentView ? ' active' : ''}" data-more-nav="${id}">
      <span class="nav-more-tile-ic">${src?.querySelector('.nav-icon')?.innerHTML || ''}</span>
      <span class="nav-more-tile-label">${escapeHtml(label)}</span></button>`;
  }).join('');
  document.getElementById('nav-more-overlay').classList.remove('hidden');
}
document.getElementById('nav-more').addEventListener('click', openNavMore);
document.getElementById('nav-more-grid').addEventListener('click', (e) => {
  const tile = e.target.closest('[data-more-nav]');
  if (!tile) return;
  closeOverlay('nav-more-overlay');
  document.querySelector(`.nav-item[data-navid="${tile.dataset.moreNav}"]`)?.click();
});

// Keep the notes/board filter bar's Sort/Color selects in step with the saved defaults.
function syncFilterBarSelects() {
  const s = document.getElementById('filter-sort'); if (s) s.value = noteSortMode;
  const c = document.getElementById('filter-color'); if (c) c.value = noteColorMode;
}

// Merge a patch into pwaSettings, cache it, apply it, and persist to Firestore.
async function savePwaSettings(patch, opts = {}) {
  pwaSettings = { ...pwaSettings, ...patch };
  try { localStorage.setItem(PWA_SETTINGS_LS_KEY, JSON.stringify(pwaSettings)); } catch (e) {}
  if (opts.apply !== false) { applyAppearance(); applyHotbar(); }
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await db.collection('users').doc(uid).collection('data').doc('pwaSettings').set({
      ...pwaSettings,
      _updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      _source: 'pwa'
    });
  } catch (e) { console.warn('pwaSettings save failed:', e); }
}

// Load the cached PWA settings and apply them before Firestore responds (instant theme).
function loadPwaSettingsCache() {
  try {
    const raw = localStorage.getItem(PWA_SETTINGS_LS_KEY);
    if (raw) pwaSettings = { ...PWA_SETTINGS_DEFAULTS, ...JSON.parse(raw) };
  } catch (e) {}
  noteSortMode = pwaSettings.noteSortMode || 'priority';
  noteColorMode = pwaSettings.noteColorMode || 'category';
  applyAppearance();
  applyHotbar();
  syncFilterBarSelects();
}

// ===================== PUSH NOTIFICATIONS =====================
// Set after VAPID keys are generated: npx web-push generate-vapid-keys
// Paste only the PUBLIC key here (private key goes in Firebase secrets only).
const VAPID_PUBLIC_KEY = 'BDmHi7C-yoOita_aL7JFADc18CiVCcn0Jw43XPIQZ_4Bu4J279M1PgRnktePqsJh_-UGkhikhwnnUOdUsBEeQhM';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

async function getApiToken() {
  let token = localStorage.getItem('engorg_api_token');
  if (token) return token;
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch('/api/generateApiToken', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + idToken }
  });
  const d = await r.json();
  token = d.token;
  if (token) localStorage.setItem('engorg_api_token', token);
  return token;
}

// True once this device's push subscription is registered with the server. From then on
// the server (functions/ fireReminders, fireExpiredTimers) delivers alarms and assignment
// reminders even while iOS has the PWA frozen, so the in-page watcher only beeps instead
// of posting a second copy of the same notification.
let pushReady = false;

async function subscribeToPush(uid) {
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }
    const idToken = await auth.currentUser.getIdToken();
    const r = await fetch('/api/registerPushSubscription', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + idToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() })
    });
    pushReady = r.ok;
  } catch (err) {
    console.warn('Push subscription failed:', err);
  }
}

// One-tap alerts prompt: browsers (iOS especially) only allow the permission request
// from a tap, so instead of burying "Enable Notifications" in the Timers tab we float a
// banner once push is possible. Hidden for good after a choice; "×" snoozes 3 days.
function maybeShowPushBanner(uid) {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'default') return;
    const snooze = +localStorage.getItem('pushBannerSnoozeUntil') || 0;
    if (Date.now() < snooze) return;
    const banner = document.getElementById('push-banner');
    if (!banner || banner.dataset.bound) return;
    banner.dataset.bound = '1';
    const show = () => {
      if (window.appTour && window.appTour.isActive && window.appTour.isActive()) { setTimeout(show, 3000); return; }
      if (Notification.permission === 'default') banner.classList.remove('hidden');
    };
    setTimeout(show, 2500);
    document.getElementById('push-banner-dismiss').addEventListener('click', () => {
      banner.classList.add('hidden');
      try { localStorage.setItem('pushBannerSnoozeUntil', String(Date.now() + 3 * 86400000)); } catch (e) {}
    });
    document.getElementById('push-banner-enable').addEventListener('click', async () => {
      banner.classList.add('hidden');
      const perm = await Notification.requestPermission();
      if (perm === 'granted') { await subscribeToPush(uid); if (currentView === 'timers') render(); }
    });
  } catch (e) { console.warn('push banner:', e); }
}

async function initPushNotifications(uid) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (Notification.permission === 'denied') return;
  if (Notification.permission === 'granted') await subscribeToPush(uid);
  // If 'default', wait for user gesture in the Timers UI
}

// ===================== STATE =====================
let currentView = 'notes';
let currentProject = 'all';
let data = { tasks: [], projects: [], archivedProjects: [], purchases: [], scheduleItems: [], todos: [], settings: {} };
let printerFeed = null;
let pcPanel = null;               // what the user's PC says it is doing (PC PANEL)
let listeners = [];
let editingNoteId = null;
let timers = { active: [], recent: [] };
let timerCountdownInterval = null;
let timerTab = 'timers';          // 'timers' | 'alarms' | 'stopwatch'
let editingAlarmId = null;
let alarmDayDraft = [];
let stopwatch = { running: false, startTs: 0, accumulated: 0, laps: [] };
let swInterval = null;
let editingScheduleId = null;
let editingPurchaseId = null;
let calendarMonth = new Date();
let selectedCalDate = null; // YYYY-MM-DD of the open day (persists across re-renders)
let calShowCompleted = false; // day list: reveal the collapsed "completed" section
const calOpenChecklists = new Set(); // day list: note ids whose checklist is expanded
const calOpenAttachments = new Set(); // day list: note ids whose attachment list is expanded
let calView = 'month';        // 'month' | 'week' | 'agenda' — mirrors the desktop calendar
let calWeekStart = null;      // Monday of the visible week (lazy-init in renderCalendar)
let filters = { priority: '', category: '', overdue: false };
let noteSortMode = 'priority';
let noteColorMode = 'category';

// Apply the cached PWA settings now (theme + hotbar) so there's no flash before the
// Firestore listener (set up on sign-in) delivers the synced copy.
loadPwaSettingsCache();

// Tertiary note-sort tie-breaker (mirrors desktop Settings → noteTertiarySort):
// age-based unless the primary sort is already date-based, else alphabetical.
function tertiaryCompare(a, b) {
  const tert = (data.settings && data.settings.noteTertiarySort) || 'alpha';
  if (tert !== 'alpha' && noteSortMode !== 'created' && noteSortMode !== 'created-asc' && noteSortMode !== 'due') {
    const d = tert === 'oldest'
      ? new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
      : new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    if (d !== 0) return d;
  }
  return (a.title || '').localeCompare(b.title || '');
}

// Project display order = sidebar tree order (active groups → their projects →
// ungrouped), so "Sort: Project" matches the desktop sidebar / Projects page.
function projectTreeRank() {
  const groups = (data.settings.projectGroups || []).filter(g => !g.archived);
  const m = new Map(); let i = 0;
  groups.forEach(g => (data.projects || []).filter(p => p.groupId === g.id).forEach(p => m.set(p.id, i++)));
  (data.projects || []).filter(p => !p.groupId || !groups.find(g => g.id === p.groupId)).forEach(p => m.set(p.id, i++));
  return m;
}
let completedShown = 10;
let completedObserver = null;

// ===================== AUTH =====================
const loginScreen = document.getElementById('screen-login');
const appScreen = document.getElementById('screen-app');

auth.onAuthStateChanged(user => {
  if (user) {
    loginScreen.classList.remove('active');
    appScreen.classList.add('active');
    setupListeners(user.uid);
    updateUserMenu(user);
    initPushNotifications(user.uid);
    maybeRunPwaTour();
    maybeShowPushBanner(user.uid);
    if (location.hash === '#food') { history.replaceState(null, '', location.pathname + location.search); openViewFromLink('food'); }
  } else {
    appScreen.classList.remove('active');
    loginScreen.classList.add('active');
    removeListeners();
  }
});

// A tapped notification can ask for a view (food reminders): sw.js messages an open app, and starts a
// closed one at /#food.
function openViewFromLink(view) { document.querySelector(`.nav-item[data-view="${view}"]`)?.click(); }
navigator.serviceWorker?.addEventListener('message', e => { if (e.data && e.data.type === 'open-view') openViewFromLink(String(e.data.view).replace(/\W/g, '')); });

// First-run guided tour (once per device, after first sign-in).
function pwaFirstRunSteps() {
  return [
    { emoji: '⚙️', title: 'Welcome to EngOrg', body: "Your tasks, projects, calendar, timers and more — synced with the desktop app. Here's a quick tour." },
    { target: '#bottom-nav', placement: 'top', title: 'Get around', body: 'Tap along the bottom bar to switch between Notes, Board, Calendar, Timers and more.' },
    { target: '#project-selector', placement: 'bottom', title: 'Projects', body: 'Filter by project here, or tap + to start a new one.' },
    { target: '#fab-add', placement: 'left', title: 'Add anything', body: 'The + button adds a note or task to the current view.' },
    { target: '#btn-user-menu', placement: 'bottom', title: 'Account & sync', body: 'Your data syncs automatically. Manage your account from here.' },
    { emoji: '🚀', title: "You're all set", body: 'Everything you do here shows up on the desktop app too. Enjoy!' },
  ];
}
function maybeRunPwaTour() {
  if (localStorage.getItem('engorg_pwa_onboarded')) return;
  if (typeof appTour === 'undefined') return;
  localStorage.setItem('engorg_pwa_onboarded', '1');
  setTimeout(() => appTour.run(pwaFirstRunSteps(), { finishLabel: 'Get started' }), 900);
}

document.getElementById('btn-google-login').addEventListener('click', async () => {
  // In the native shell, delegate to native Google Sign-In (the picker), which calls
  // window.__nativeGoogleCredential with the ID token.
  if (window.AndroidAuth && typeof window.AndroidAuth.signInWithGoogle === 'function') {
    window.AndroidAuth.signInWithGoogle();
    return;
  }
  try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
  catch (err) { showLoginError(err.message); }
});

document.getElementById('btn-email-login').addEventListener('click', async () => {
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  if (!email || !password) return;
  try {
    await auth.signInWithEmailAndPassword(email, password);
  } catch (err) {
    // Firebase's email-enumeration protection now returns auth/invalid-credential for
    // BOTH a wrong password and an unknown email, so we can't tell them apart up front.
    // Try to create the account; if the email is already taken, it was a wrong password.
    if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
      try {
        await auth.createUserWithEmailAndPassword(email, password);
      } catch (e) {
        if (e.code === 'auth/email-already-in-use') showLoginError('Incorrect password.');
        else showLoginError(e.message);
      }
    } else { showLoginError(err.message); }
  }
});

document.getElementById('login-password').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('btn-email-login').click();
});

function showLoginError(msg) {
  const el = document.getElementById('login-error');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 5000);
}

// ===================== FIRESTORE LISTENERS =====================
// Deep link from the iPhone Due Today widget: ?note=<id> opens that note once tasks load.
let _pendingNoteId = new URLSearchParams(location.search).get('note');
function openPendingNote() {
  if (!_pendingNoteId || !data.tasks.some(t => t.id === _pendingNoteId)) return;
  const id = _pendingNoteId;
  _pendingNoteId = null;
  history.replaceState(null, '', location.pathname);
  setTimeout(() => showNoteDetail(id), 0);
}

function setupListeners(uid) {
  removeListeners();
  const base = db.collection('users').doc(uid).collection('data');

  const mappings = [
    { doc: 'tasks', prop: 'tasks', key: 'tasks' },
    { doc: 'projects', prop: 'projects', key: 'projects' },
    { doc: 'purchases', prop: 'purchases', key: 'purchases' },
    { doc: 'schedule', prop: 'scheduleItems', key: 'items' },
    { doc: 'todos', prop: 'todos', key: 'items' },
    { doc: 'archived_projects', prop: 'archivedProjects', key: 'projects' },
  ];

  for (const m of mappings) {
    const unsub = base.doc(m.doc).onSnapshot(snap => {
      if (!snap.exists) return;
      const d = snap.data();
      const items = d[m.key];
      if (items && Array.isArray(items)) data[m.prop] = items;
      scheduleRender();
      if (m.doc === 'tasks') openPendingNote();
    });
    listeners.push(unsub);
  }

  // Desktop settings — the theme here is only applied when the PWA is set to "Match
  // desktop"; printerEnabled still gates the Printer tab. PWA-specific prefs live in the
  // separate pwaSettings doc (below).
  const unsubSettings = base.doc('settings').onSnapshot(snap => {
    if (!snap.exists) return;
    const d = snap.data();
    delete d._updatedAt;
    delete d._source;
    data.settings = d;
    // Re-apply appearance (honors the PWA's own theme / "Match desktop") + hotbar
    // (honors printerEnabled + the PWA's show/hide/order).
    applyAppearance();
    applyHotbar();
    // If on the printer view and it just got disabled, switch to notes.
    if (!d.printerEnabled && currentView === 'printer') {
      const notesNav = document.querySelector('.nav-item[data-navid="notes"]');
      if (notesNav) notesNav.click();
    }
    populateFilterCategory();
  });
  listeners.push(unsubSettings);

  // PWA-only settings (theme, hotbar, note defaults) — its own doc so the desktop's full
  // settings .set() never clobbers it. Syncs across the user's PWA devices.
  const unsubPwa = base.doc('pwaSettings').onSnapshot(snap => {
    if (!snap.exists) return; // first run → keep defaults (behaves like before this feature)
    const d = snap.data();
    delete d._updatedAt;
    delete d._source;
    pwaSettings = { ...PWA_SETTINGS_DEFAULTS, ...d };
    try { localStorage.setItem(PWA_SETTINGS_LS_KEY, JSON.stringify(pwaSettings)); } catch (e) {}
    noteSortMode = pwaSettings.noteSortMode || 'priority';
    noteColorMode = pwaSettings.noteColorMode || 'category';
    applyAppearance();
    applyHotbar();
    syncFilterBarSelects();
    const ov = document.getElementById('settings-overlay');
    if (ov && !ov.classList.contains('hidden')) renderPwaSettings();
    render();
  });
  listeners.push(unsubPwa);

  // Native ink app preferences (pen, default email, new-notebook defaults) — its own doc so the
  // Android EngInk shell is the same on every device. Kept in the cache the native bridge reads.
  const unsubInk = base.doc('inkSettings').onSnapshot(snap => {
    if (!snap.exists) return; // first run → keep whatever the device has
    const d = snap.data();
    delete d._updatedAt;
    delete d._source;
    inkSettings = { ...inkSettings, ...d };
    try { localStorage.setItem(INK_SETTINGS_LS_KEY, JSON.stringify(inkSettings)); } catch (e) {}
  });
  listeners.push(unsubInk);

  const unsubProjects = base.doc('projects').onSnapshot(snap => {
    if (!snap.exists) return;
    populateProjectSelector();
  });
  listeners.push(unsubProjects);

  const unsubPrinter = base.doc('printerFeed').onSnapshot(snap => {
    if (!snap.exists) { printerFeed = null; return; }
    printerFeed = snap.data();
    if (currentView === 'printer') renderPrinterFeed();
  });
  listeners.push(unsubPrinter);

  listeners.push(base.doc('pcPanel').onSnapshot(onPcPanel, e => console.warn('PC panel:', e.message)));

  // No orderBy → uses the automatic single-field uid index (works without the
  // composite index being deployed); sort client-side instead.
  const unsubTimers = db.collection('timers')
    .where('uid', '==', uid)
    .onSnapshot(snap => {
      const all = snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        expiresAt: d.data().expiresAt?.toDate?.() || null,
        startedAt: d.data().startedAt?.toDate?.() || null
      }));
      timers.active = all.filter(t => t.status === 'active')
        .sort((a, b) => (a.expiresAt || 0) - (b.expiresAt || 0));
      timers.recent = all
        .filter(t => t.status !== 'active')
        .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
        .slice(0, 20);
      if (currentView === 'timers') render();
    });
  listeners.push(unsubTimers);

  // Share inbox (SHARE VIEW): links, notes and files sent between the user's devices.
  listeners.push(startShareListener());

  // Food log (food.js): its own documents, one per day.
  listeners.push(startFood(uid));
}

function removeListeners() {
  listeners.forEach(fn => fn());
  listeners = [];
}

// ===================== SAVE TO FIRESTORE =====================
async function saveCollection(name, obj) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await db.collection('users').doc(uid).collection('data').doc(name).set({
      ...obj,
      _updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      _source: 'pwa'
    });
  } catch (err) { console.error('Save failed:', err); }
}

// ===================== NAVIGATION =====================
// The EngInk tab is only a hand-off to the native Android ink app: the shell intercepts the
// navigation to ink.html (no such page is served). In a plain browser there's no EngInk.
if (!NATIVE_AUTH) document.querySelector('.nav-item[data-navid="ink"]')?.remove();
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    // A nav item with data-href navigates away instead of switching in-app views
    // (EngInk's ink.html, which the Android shell intercepts).
    if (btn.dataset.href) { location.href = btn.dataset.href; return; }
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentView = btn.dataset.view;
    completedShown = 10;
    timelineShown = 30;
    render();
  });
});

// Runs after the handler above (same element, registered later), so the view has
// already re-rendered by the time this animates it in.
let _lastNavView = currentView;
document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    const content = document.getElementById('app-content');
    syncNavMore();
    if (btn.dataset.view === _lastNavView) {   // re-tapping the current tab → back to top
      content.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    _lastNavView = btn.dataset.view;
    content.scrollTop = 0;
    content.classList.remove('view-enter');
    void content.offsetWidth; // restart the entrance animation
    content.classList.add('view-enter');
  });
});

document.getElementById('project-selector').addEventListener('change', (e) => {
  currentProject = e.target.value;
  render();
});

// ===================== FILTERS =====================
document.getElementById('filter-priority').addEventListener('change', e => { filters.priority = e.target.value; render(); });
document.getElementById('filter-category').addEventListener('change', e => { filters.category = e.target.value; render(); });
document.getElementById('filter-overdue').addEventListener('click', () => {
  filters.overdue = !filters.overdue;
  document.getElementById('filter-overdue').classList.toggle('active', filters.overdue);
  render();
});
document.getElementById('filter-sort').addEventListener('change', e => { noteSortMode = e.target.value; savePwaSettings({ noteSortMode: e.target.value }, { apply: false }); render(); });
document.getElementById('filter-color').addEventListener('change', e => { noteColorMode = e.target.value; savePwaSettings({ noteColorMode: e.target.value }, { apply: false }); render(); });

function populateFilterCategory() {
  const sel = document.getElementById('filter-category');
  const cats = data.settings.categories || [];
  sel.innerHTML = `<option value="">All Categories</option>` +
    cats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
}

function applyFilters(tasks) {
  let result = tasks;
  if (filters.priority) result = result.filter(t => t.priority === filters.priority);
  if (filters.category) result = result.filter(t => t.category === filters.category);
  if (filters.overdue) {
    const now = new Date(); now.setHours(0,0,0,0);
    result = result.filter(t => t.dueDate && !t.completed && new Date(t.dueDate) < now);
  }
  return result;
}

// ===================== RENDER =====================
// Coalesce a burst of sync-driven re-renders (Firebase pushing several
// collections at once) into a single rAF rebuild instead of one per snapshot.
let _renderScheduled = false;
function scheduleRender() {
  if (_renderScheduled) return;
  _renderScheduled = true;
  // The Share view doesn't show synced task data, and a rebuild would drop focus from its text box.
  requestAnimationFrame(() => { _renderScheduled = false; if (currentView !== 'share') render(); });
}

function render() {
  if (timerCountdownInterval) { clearInterval(timerCountdownInterval); timerCountdownInterval = null; }
  const content = document.getElementById('app-content');
  const fab = document.getElementById('fab-add');
  const filterBar = document.getElementById('filter-bar');

  const fabViews = ['notes', 'board', 'timeline', 'calendar', 'purchases', 'food'];
  if (fab) fab.style.display = fabViews.includes(currentView) ? 'flex' : 'none';
  document.body.classList.toggle('has-fab', fabViews.includes(currentView));

  const filterViews = ['notes', 'board'];
  filterBar.classList.toggle('hidden', !filterViews.includes(currentView));

  switch (currentView) {
    case 'notes': content.innerHTML = renderNotes(); bindNoteEvents(); setupCompletedObserver(); break;
    case 'board': {
      // Preserve per-column scroll across re-render (move buttons / sync re-render
      // would otherwise jump the board back to the top).
      const boardScroll = [];
      content.querySelectorAll('.board-column-cards').forEach(el => boardScroll.push(el.scrollTop));
      content.innerHTML = renderBoard();
      bindBoardEvents();
      content.querySelectorAll('.board-column-cards').forEach((el, i) => {
        if (boardScroll[i] != null) el.scrollTop = boardScroll[i];
      });
      break;
    }
    case 'ecosystem': content.innerHTML = ''; mountEcosystem(content); break;
    case 'timeline': content.innerHTML = renderTimeline(); bindTimelineEvents(); break;
    case 'calendar': paintCalendar(); break;
    case 'purchases': content.innerHTML = renderPurchases(); bindPurchaseEvents(); break;
    case 'stats': content.innerHTML = renderStats(); break;
    case 'printer': content.innerHTML = renderPrinter(); renderPrinterFeed(); bindPrinterEvents(); break;
    case 'timers': content.innerHTML = renderTimers(); bindTimerEvents(); startTimerCountdown(); break;
    case 'share': content.innerHTML = renderShare(); bindShareEvents(); break;
    case 'food': content.innerHTML = renderFood(); break;
    case 'pc': paintPcPanel(content); startPcClock(); break;
  }
}

function getProjectName(id) { return data.projects.find(p => p.id === id)?.name || ''; }
function getProjectColor(id) { return data.projects.find(p => p.id === id)?.color || '#818CF8'; }

// Recurring project work-schedule blocks (project.workSchedule) as calendar pseudo-events
// for a given weekday. Mirrors the desktop taskboard so schedules set on the desktop show
// up on the mobile calendar too (edited on desktop; the data syncs via projects.json).
function getWorkBlocks(dayName, dateStr) {
  const blocks = [];
  const now = new Date();
  (data.projects || []).forEach(proj => {
    (proj.workSchedule || []).forEach((wb, i) => {
      if (!wb || wb.day !== dayName || !wb.start) return;
      if ((wb.skip || []).includes(dateStr)) return; // one occurrence skipped (e.g. a missed lab)
      const endDT = new Date(dateStr + 'T00:00:00');
      const [eh, em] = (wb.end || wb.start).split(':').map(Number);
      endDT.setHours(eh, em || 0, 0, 0);   // auto-complete once the session's end time passes
      blocks.push({
        id: `wblock_${proj.id}_${i}`,
        title: proj.name,
        projectId: proj.id,
        startTime: wb.start,
        endTime: wb.end || wb.start,
        _workBlock: true,
        completed: endDT <= now,
      });
    });
  });
  return blocks.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
}

// Build <option>/<optgroup> markup for project selectors, mirroring the desktop
// project groups (settings.projectGroups + each project's groupId).
function projectOptionGroups(selectedId) {
  const groups = (data.settings.projectGroups || []).filter(g => !g.archived);
  const opt = (p) => `<option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`;
  let html = '';
  groups.forEach(g => {
    const members = data.projects.filter(p => p.groupId === g.id);
    if (!members.length) return;
    html += `<optgroup label="${escapeHtml(g.name)}">${members.map(opt).join('')}</optgroup>`;
  });
  const ungrouped = data.projects.filter(p => !p.groupId || !groups.find(g => g.id === p.groupId));
  const hasGroups = groups.some(g => data.projects.some(p => p.groupId === g.id));
  if (ungrouped.length) {
    html += hasGroups
      ? `<optgroup label="Ungrouped">${ungrouped.map(opt).join('')}</optgroup>`
      : ungrouped.map(opt).join('');
  }
  return html;
}
function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
// Brand logo mark for an item's external source (gradescope / brightspace / outlook).
// Inline SVG so it scales with font-size (.src-logo); '' for native items. Mirrors the
// desktop helper in renderer/components/sticky-note.js.
function sourceLogoSvg(source) {
  const s = (source || '').toLowerCase();
  if (s === 'gradescope') {
    return `<svg class="src-logo" viewBox="0 0 24 24" role="img" aria-label="Gradescope"><title>Gradescope</title>` +
      `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="#1B8A5A"/>` +
      `<path d="M6.8 12.2l3.1 3.1L17 8.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (s === 'brightspace') {
    return `<svg class="src-logo" viewBox="0 0 24 24" role="img" aria-label="Brightspace"><title>Brightspace</title>` +
      `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="#FF5000"/>` +
      `<path d="M8 8.2 L15.5 12 L8 15.8" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>` +
      `<circle cx="8" cy="8.2" r="2.15" fill="#fff"/><circle cx="15.5" cy="12" r="2.15" fill="#fff"/><circle cx="8" cy="15.8" r="2.15" fill="#fff"/></svg>`;
  }
  if (s === 'variate') {
    return `<svg class="src-logo" viewBox="0 0 24 24" role="img" aria-label="Variate"><title>Variate</title>` +
      `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="#1B2A6B"/>` +
      `<path d="M7.5 7.5 L16.5 16.5 M16.5 7.5 L7.5 16.5" fill="none" stroke="#2FE3C6" stroke-width="2.6" stroke-linecap="round"/></svg>`;
  }
  if (s === 'outlook') {
    return `<svg class="src-logo" viewBox="0 0 24 24" role="img" aria-label="Outlook"><title>Outlook</title>` +
      `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="#0F6CBD"/>` +
      `<rect x="10.5" y="6.5" width="10" height="11" rx="1.4" fill="#8EC5F0"/>` +
      `<path d="M10.5 8.2l5 3.1 5-3.1" fill="none" stroke="#0F6CBD" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<ellipse cx="7.4" cy="12" rx="4.6" ry="5.2" fill="#0F6CBD"/>` +
      `<ellipse cx="7.4" cy="12" rx="2.9" ry="3.5" fill="none" stroke="#fff" stroke-width="1.9"/></svg>`;
  }
  return '';
}
// The source badge doubles as a launcher: items imported from a linked app
// (Gradescope/Variate store the source page as a note link) open that page when
// the brand logo is tapped — the same as the note's link chip on desktop.
function launchLink(item) {
  const links = item && item.links;
  if (!links || !links.length) return null;
  const src = (item.source || '').toLowerCase();
  return links.find(l => l.url && (l.label || '').toLowerCase().includes(src)) || links.find(l => l.url) || null;
}
function srcLaunch(item) {
  const svg = sourceLogoSvg(item.source);
  if (!svg) return '';
  const link = launchLink(item);
  if (!link) return svg;
  return `<span class="src-launch" data-open-url="${escapeHtml(link.url)}" role="button" tabindex="0" title="${escapeHtml(link.label || 'Open source')}">${svg}</span>`;
}
function filterByProject(items) {
  if (currentProject === 'all') return items;
  return items.filter(i => i.projectId === currentProject);
}

// ===================== NOTES VIEW =====================

// Color resolution for notes
const PRIORITY_COLOR = { High: '#EF4444', Medium: '#F59E0B', Low: '#3B82F6' };
const STATUS_COLOR = { backlog: '#94A3B8', 'in-progress': '#3B82F6', review: '#A855F7', done: '#22C55E' };

function resolveNoteColorIdx(note) {
  switch (noteColorMode) {
    case 'priority': return { High: 0, Medium: 1, Low: 2 }[note.priority] ?? 1;
    case 'project': {
      const proj = data.projects.find(p => p.id === note.projectId);
      return proj ? data.projects.indexOf(proj) : 99;
    }
    case 'status': return { backlog: 0, 'in-progress': 1, review: 2, done: 3 }[note.status || 'backlog'] ?? 0;
    case 'due': {
      if (!note.dueDate) return 99;
      const days = Math.ceil((new Date(note.dueDate) - new Date()) / 86400000);
      return days < 0 ? 0 : days <= 1 ? 1 : days <= 7 ? 2 : 3;
    }
    case 'category':
    default: {
      const cats = data.settings.categories || [];
      const idx = cats.findIndex(c => c.id === note.category);
      return idx >= 0 ? idx : 99;
    }
  }
}

// ── Sticky-note color palette — mirrors desktop renderer/components/sticky-note.js
// so a given note resolves to the SAME color on the board in both apps. ──
const PWA_STICKY_LIGHT = [
  { bg: '#FEF08A', border: '#EAB308' }, // 0 Yellow
  { bg: '#86EFAC', border: '#22C55E' }, // 1 Green
  { bg: '#93C5FD', border: '#3B82F6' }, // 2 Blue
  { bg: '#FCA5A5', border: '#EF4444' }, // 3 Red
  { bg: '#C4B5FD', border: '#8B5CF6' }, // 4 Purple
  { bg: '#FDBA74', border: '#F97316' }, // 5 Orange
];
const PWA_STICKY_DARK = [
  { bg: '#423A10', border: '#A08520' },
  { bg: '#14352A', border: '#22885A' },
  { bg: '#162844', border: '#3070C0' },
  { bg: '#3A1818', border: '#C04040' },
  { bg: '#2A1F48', border: '#7050B8' },
  { bg: '#3A2410', border: '#C06820' },
];
function getStickyColors() {
  return document.body.classList.contains('theme-dark') ? PWA_STICKY_DARK : PWA_STICKY_LIGHT;
}

const STICKY_PRIORITY_IDX = { High: 3, Medium: 5, Low: 1 };          // Red, Orange, Green
const STICKY_STATUS_IDX = { backlog: 0, inProgress: 2, review: 4, done: 1 };

function hexToClosestStickyIdx(hex) {
  if (!hex) return 0;
  const map = { '#3B82F6': 2, '#EAB308': 0, '#22C55E': 1, '#F97316': 5, '#EF4444': 3, '#8B5CF6': 4 };
  if (map[hex] !== undefined) return map[hex];
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  let best = 0, bestD = Infinity;
  PWA_STICKY_LIGHT.forEach((sc, i) => {
    const sr = parseInt(sc.border.slice(1, 3), 16), sg = parseInt(sc.border.slice(3, 5), 16), sb = parseInt(sc.border.slice(5, 7), 16);
    const d = Math.abs(r - sr) + Math.abs(g - sg) + Math.abs(b - sb);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function stickyDueIdx(note) {
  if (note.completed) return 1;          // Green — done
  if (!note.dueDate) return 0;           // Yellow — no date
  const due = new Date(note.dueDate + 'T' + (note.dueTime || '23:59'));
  const daysLeft = (due - new Date()) / 86400000;
  if (daysLeft < 0) return 3;            // Red — overdue
  if (daysLeft < 2) return 5;            // Orange — due soon
  if (daysLeft < 7) return 2;            // Blue — this week
  return 1;                              // Green — plenty of time
}

// Resolve a note to its sticky color {bg, border} for the board, honoring noteColorMode.
// Exam notes get a gold frame everywhere they render (mirrors desktop isExamNote / .note-exam).
function isExamNote(note) { return !!note && note.category === 'exam'; }
// Upcoming exams are never buried: every note list sorts by this first (0 = pinned exam, 1 = the rest).
function examRank(note) { return isExamNote(note) && !note.completed ? 0 : 1; }
// A note with an end time is a duration (study block, exam), drawn in the week grid. Its start is
// startTime when set (e.g. an imported exam whose dueTime is the end), else dueTime.
function noteStart(note) { return note.startTime || note.dueTime || ''; }
// End of a timed note. Exams always count as timed: with no end set, assume a 1-hour exam.
function noteEnd(note) {
  if (note.endTime) return note.endTime;
  if (!isExamNote(note) || !noteStart(note)) return '';
  const [h, m] = noteStart(note).split(':').map(Number);
  const t = Math.min(h * 60 + m + 60, 24 * 60 - 1);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
function isTimedNote(note) { return !!(noteStart(note) && noteEnd(note)); }

function resolveBoardStickyColor(note) {
  const palette = getStickyColors();
  let idx;
  switch (noteColorMode) {
    case 'priority': idx = STICKY_PRIORITY_IDX[note.priority] ?? 5; break;
    case 'status':   idx = STICKY_STATUS_IDX[note.status || 'backlog'] ?? 0; break;
    case 'due':      idx = stickyDueIdx(note); break;
    case 'manual':   idx = note.colorIdx || 0; break;
    case 'project': {
      const proj = data.projects.find(p => p.id === note.projectId);
      idx = proj ? hexToClosestStickyIdx(proj.color || '#6366F1') : 0;
      break;
    }
    case 'category':
    default: {
      const cat = (data.settings.categories || []).find(c => c.id === note.category);
      idx = cat ? hexToClosestStickyIdx(cat.color) : 0;
      break;
    }
  }
  return palette[idx] || palette[0];
}

function renderNotes() {
  let tasks = applyFilters(filterByProject(data.tasks));
  if (tasks.length === 0) {
    return `<div class="empty-state"><div class="empty-icon">&#128204;</div><div class="empty-text">No notes yet.<br>Tap + to add one.</div></div>`;
  }

  const priorityOrder = { High: 0, Medium: 1, Low: 2 };

  // Sort
  const prank = projectTreeRank();
  const projOf = (pid) => (prank.has(pid) ? prank.get(pid) : 1e9);
  tasks.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (examRank(a) !== examRank(b)) return examRank(a) - examRank(b);
    let primary = 0;
    switch (noteSortMode) {
      case 'created': primary = new Date(b.createdAt || 0) - new Date(a.createdAt || 0); break;
      case 'created-asc': primary = new Date(a.createdAt || 0) - new Date(b.createdAt || 0); break;
      case 'due': {
        // Consider due TIME too (no time = end-of-day), so same-day notes order by time.
        const da = a.dueDate ? new Date(a.dueDate + 'T' + (a.dueTime || '23:59')) : new Date('2999-12-31');
        const db = b.dueDate ? new Date(b.dueDate + 'T' + (b.dueTime || '23:59')) : new Date('2999-12-31');
        primary = da - db; break;
      }
      case 'alpha': primary = (a.title || '').localeCompare(b.title || ''); break;
      case 'category': primary = (a.category || '').localeCompare(b.category || ''); break;
      case 'project': primary = projOf(a.projectId) - projOf(b.projectId); break;
      case 'priority':
      default: primary = (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1); break;
    }
    if (primary !== 0) return primary;
    // Secondary: color index, then configurable tertiary tie-break.
    const secondary = resolveNoteColorIdx(a) - resolveNoteColorIdx(b);
    if (secondary !== 0) return secondary;
    return tertiaryCompare(a, b);
  });

  const active = tasks.filter(t => !t.completed);
  const completed = tasks.filter(t => t.completed);

  // Build groups based on sort mode
  let groups = [];
  switch (noteSortMode) {
    case 'priority':
    default:
      groups = [
        { label: 'High Priority', color: '#EF4444', notes: [] },
        { label: 'Medium Priority', color: '#F59E0B', notes: [] },
        { label: 'Low Priority', color: '#3B82F6', notes: [] },
      ];
      for (const n of active) {
        const idx = n.priority === 'High' ? 0 : n.priority === 'Low' ? 2 : 1;
        groups[idx].notes.push(n);
      }
      break;
    case 'created':
    case 'created-asc': {
      const buckets = {};
      const now = new Date();
      for (const n of active) {
        const d = new Date(n.createdAt || 0);
        const diff = Math.floor((now - d) / 86400000);
        let label;
        if (diff === 0) label = 'Today';
        else if (diff === 1) label = 'Yesterday';
        else if (diff <= 7) label = 'This Week';
        else if (diff <= 30) label = 'This Month';
        else label = 'Older';
        if (!buckets[label]) buckets[label] = [];
        buckets[label].push(n);
      }
      const order = noteSortMode === 'created'
        ? ['Today', 'Yesterday', 'This Week', 'This Month', 'Older']
        : ['Older', 'This Month', 'This Week', 'Yesterday', 'Today'];
      for (const label of order) {
        if (buckets[label]) groups.push({ label, color: '#818CF8', notes: buckets[label] });
      }
      break;
    }
    case 'due': {
      const buckets = {};
      const now = new Date();
      for (const n of active) {
        let label;
        if (!n.dueDate) { label = 'No Due Date'; }
        else {
          const diff = Math.ceil((new Date(n.dueDate) - now) / 86400000);
          if (diff < 0) label = 'Overdue';
          else if (diff === 0) label = 'Due Today';
          else if (diff === 1) label = 'Due Tomorrow';
          else if (diff <= 7) label = 'This Week';
          else label = 'Later';
        }
        if (!buckets[label]) buckets[label] = [];
        buckets[label].push(n);
      }
      for (const label of ['Overdue', 'Due Today', 'Due Tomorrow', 'This Week', 'Later', 'No Due Date']) {
        if (buckets[label]) groups.push({ label, color: label === 'Overdue' ? '#EF4444' : '#F59E0B', notes: buckets[label] });
      }
      break;
    }
    case 'alpha': {
      const letterMap = {};
      for (const n of active) {
        const ch = (n.title || '?')[0].toUpperCase().replace(/[^A-Z]/, '#');
        if (!letterMap[ch]) letterMap[ch] = [];
        letterMap[ch].push(n);
      }
      for (const ch of Object.keys(letterMap).sort()) {
        groups.push({ label: ch, color: '#818CF8', notes: letterMap[ch] });
      }
      break;
    }
    case 'category': {
      const catMap = {};
      for (const n of active) {
        const catId = n.category || '_none';
        if (!catMap[catId]) {
          const cat = (data.settings.categories || []).find(c => c.id === catId);
          catMap[catId] = { label: cat ? cat.label || cat.name : 'Uncategorized', color: cat?.color || '#94A3B8', notes: [] };
        }
        catMap[catId].notes.push(n);
      }
      groups = Object.values(catMap).sort((a, b) => a.label.localeCompare(b.label));
      break;
    }
    case 'project': {
      const projMap = {};
      for (const n of active) {
        const pid = n.projectId || '_none';
        if (!projMap[pid]) {
          const proj = data.projects.find(p => p.id === pid);
          projMap[pid] = { pid, label: proj ? proj.name : 'No Project', color: proj?.color || '#94A3B8', notes: [] };
        }
        projMap[pid].notes.push(n);
      }
      // Order project groups by the sidebar tree order, not alphabetically.
      const prank = projectTreeRank();
      const r = (k) => (prank.has(k) ? prank.get(k) : 1e9);
      groups = Object.values(projMap).sort((a, b) => r(a.pid) - r(b.pid));
      break;
    }
  }

  // Upcoming exams get their own pinned group at the very top, whatever the sort mode.
  const pinned = active.filter(n => examRank(n) === 0);
  if (pinned.length) {
    groups.forEach(g => { g.notes = g.notes.filter(n => examRank(n) !== 0); });
    groups.unshift({ label: '★ Exams', color: '#D4A017', notes: pinned });
  }

  // Remove empty groups
  groups = groups.filter(g => g.notes.length > 0);

  // Add completed group with lazy loading
  if (completed.length > 0) {
    completed.sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0));
    const shown = completed.slice(0, completedShown);
    const hasMore = completed.length > completedShown;
    groups.push({ label: `Completed (${completed.length})`, color: '#22C55E', notes: shown, hasMore });
  }

  let html = '';
  for (const group of groups) {
    html += `<div class="note-group"><div class="note-group-title"><span class="note-group-dot" style="background:${group.color}"></span>${group.label}<span class="note-group-count">${group.notes.length}</span></div>`;
    for (const t of group.notes) html += renderNoteCard(t);
    if (group.hasMore) html += `<div id="completed-sentinel" class="load-more-sentinel"><span class="load-more-text">Loading more...</span></div>`;
    html += `</div>`;
  }
  return html;
}

function setupCompletedObserver() {
  if (completedObserver) completedObserver.disconnect();
  const sentinel = document.getElementById('completed-sentinel');
  if (!sentinel) return;
  completedObserver = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      completedShown += 10;
      completedObserver.disconnect();
      render();
    }
  }, { rootMargin: '200px' });
  completedObserver.observe(sentinel);
}

function renderNoteCard(t) {
  const pClass = (t.priority || 'medium').toLowerCase();
  const projName = getProjectName(t.projectId);
  const isOverdue = t.dueDate && !t.completed && new Date(t.dueDate) < new Date();
  // Tint the card like the board/calendar (color-mode selector) — the priority bar
  // stays as the priority signal, so notes read the same across every section.
  const sc = resolveBoardStickyColor(t);

  let metaHtml = '';
  if (t.category) {
    const cat = (data.settings.categories || []).find(c => c.id === t.category);
    metaHtml += `<span class="note-badge cat">${cat?.label || t.category}</span>`;
  }
  if (projName) metaHtml += `<span class="note-badge project">${escapeHtml(projName)}</span>`;
  if (t.status && t.status !== 'backlog') metaHtml += `<span class="note-badge status">${t.status}</span>`;
  if (isOverdue) metaHtml += `<span class="note-badge due">Overdue</span>`;
  else if (t.dueDate) metaHtml += `<span class="note-badge due" style="background:rgba(245,158,11,0.15);color:#FCD34D">${t.dueDate}</span>`;

  let checklistHtml = '';
  if (t.checklist && t.checklist.length > 0) {
    const done = t.checklist.filter(c => c.done).length;
    const total = t.checklist.length;
    const pct = Math.round((done / total) * 100);
    checklistHtml = `<div class="note-checklist-progress"><div class="note-checklist-bar"><div class="note-checklist-fill" style="width:${pct}%"></div></div>${done}/${total}</div>`;
  }

  return `<div class="note-card ${t.completed ? 'completed' : ''}${isExamNote(t) ? ' note-exam' : ''}" data-id="${t.id}" style="background:${sc.bg};border-color:${sc.border}">
    <div class="note-priority-bar ${pClass}"></div>
    <div class="note-header">
      <button class="note-checkbox ${t.completed ? 'checked' : ''}" data-toggle="${t.id}">${t.completed ? '&#10003;' : ''}</button>
      <div class="note-title">${sourceLogoSvg(t.source)}${escapeHtml(t.title)}</div>
    </div>
    ${metaHtml || checklistHtml ? `<div class="note-meta">${metaHtml}${checklistHtml}</div>` : ''}
  </div>`;
}

function bindNoteEvents() {
  document.querySelectorAll('.note-checkbox').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const task = data.tasks.find(t => t.id === btn.dataset.toggle);
      if (!task) return;
      task.completed = !task.completed;
      task.completedAt = task.completed ? new Date().toISOString() : null;
      task.modifiedAt = new Date().toISOString();
      if (task.completed) task.status = 'done';
      await saveCollection('tasks', { tasks: data.tasks });
      render();
    });
  });
  document.querySelectorAll('.note-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.note-checkbox')) return;
      showNoteDetail(card.dataset.id);
    });
  });
}

// ===================== BOARD VIEW (Kanban) =====================
// Sort tasks by the active sort mode (mirrors the notes-view comparator) so each
// board column can be sorted individually.
function sortTasksByMode(arr) {
  const priorityOrder = { High: 0, Medium: 1, Low: 2 };
  const prank = projectTreeRank();
  const projOf = (pid) => (prank.has(pid) ? prank.get(pid) : 1e9);
  return arr.sort((a, b) => {
    if (examRank(a) !== examRank(b)) return examRank(a) - examRank(b); // upcoming exams always on top
    let primary = 0;
    switch (noteSortMode) {
      case 'created': primary = new Date(b.createdAt || 0) - new Date(a.createdAt || 0); break;
      case 'created-asc': primary = new Date(a.createdAt || 0) - new Date(b.createdAt || 0); break;
      case 'due': {
        // Consider due TIME too (no time = end-of-day), so same-day notes order by time.
        const da = a.dueDate ? new Date(a.dueDate + 'T' + (a.dueTime || '23:59')) : new Date('2999-12-31');
        const db = b.dueDate ? new Date(b.dueDate + 'T' + (b.dueTime || '23:59')) : new Date('2999-12-31');
        primary = da - db; break;
      }
      case 'alpha': primary = (a.title || '').localeCompare(b.title || ''); break;
      case 'category': primary = (a.category || '').localeCompare(b.category || ''); break;
      case 'project': primary = projOf(a.projectId) - projOf(b.projectId); break;
      case 'priority':
      default: primary = (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1); break;
    }
    if (primary !== 0) return primary;
    const secondary = resolveNoteColorIdx(a) - resolveNoteColorIdx(b);
    if (secondary !== 0) return secondary;
    return tertiaryCompare(a, b);
  });
}

function renderBoard() {
  const tasks = applyFilters(filterByProject(data.tasks));
  const columns = [
    { key: 'backlog', label: 'Backlog', icon: '&#128203;' },
    { key: 'inProgress', label: 'In Progress', icon: '&#9881;' },
    { key: 'review', label: 'Review', icon: '&#128269;' },
    { key: 'done', label: 'Done', icon: '&#9989;' },
  ];

  let html = '<div class="board-container">';
  for (const col of columns) {
    const colTasks = sortTasksByMode(tasks.filter(t => (t.status || 'backlog') === col.key));
    html += `<div class="board-column">
      <div class="board-column-header">
        <span>${col.icon} ${col.label}</span>
        <span class="board-column-count">${colTasks.length}</span>
      </div>
      <div class="board-column-cards">`;
    if (colTasks.length === 0) {
      html += `<div class="board-empty-col">No tasks</div>`;
    }
    for (const t of colTasks) {
      const projName = getProjectName(t.projectId);
      const sc = resolveBoardStickyColor(t);
      html += `<div class="board-card ${t.completed ? 'completed' : ''}${isExamNote(t) ? ' board-card-exam' : ''}" data-id="${t.id}" style="background:${sc.bg}">
        <div class="note-priority-bar" style="background:${sc.border}"></div>
        <div class="board-card-body">
          <div class="board-card-title">${escapeHtml(t.title)}</div>
          ${isExamNote(t) ? '<span class="note-badge cat">EXAM</span>' : ''}
          ${projName ? `<span class="note-badge project">${escapeHtml(projName)}</span>` : ''}
        </div>
        <div class="board-card-actions">
          ${col.key !== 'backlog' ? `<button class="board-move-btn" data-id="${t.id}" data-dir="left">&#9664;</button>` : ''}
          ${col.key !== 'done' ? `<button class="board-move-btn" data-id="${t.id}" data-dir="right">&#9654;</button>` : ''}
        </div>
      </div>`;
    }
    html += `</div></div>`;
  }
  html += '</div>';
  return html;
}

function bindBoardEvents() {
  const statusFlow = ['backlog', 'inProgress', 'review', 'done'];
  document.querySelectorAll('.board-move-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const task = data.tasks.find(t => t.id === btn.dataset.id);
      if (!task) return;
      const idx = statusFlow.indexOf(task.status || 'backlog');
      const newIdx = btn.dataset.dir === 'right' ? idx + 1 : idx - 1;
      if (newIdx < 0 || newIdx >= statusFlow.length) return;
      task.status = statusFlow[newIdx];
      task.modifiedAt = new Date().toISOString();
      if (task.status === 'done') { task.completed = true; task.completedAt = new Date().toISOString(); }
      else { task.completed = false; task.completedAt = null; }
      await saveCollection('tasks', { tasks: data.tasks });
      render();
    });
  });
  document.querySelectorAll('.board-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.board-move-btn')) return;
      showNoteDetail(card.dataset.id);
    });
  });
}

// ===================== NOTE DETAIL =====================
function showNoteDetail(id) {
  const t = data.tasks.find(t => t.id === id);
  if (!t) return;
  const projName = getProjectName(t.projectId);
  const cat = (data.settings.categories || []).find(c => c.id === t.category);

  let checklistHtml = '';
  if (t.checklist && t.checklist.length > 0) {
    checklistHtml = `<div class="detail-checklist">`;
    for (const item of t.checklist) {
      checklistHtml += `<div class="detail-checklist-item">
        <button class="detail-check ${item.done ? 'done' : ''}" data-check-id="${item.id}" data-note-id="${t.id}">${item.done ? '&#10003;' : ''}</button>
        <span class="detail-check-text ${item.done ? 'done' : ''}">${escapeHtml(item.text)}</span>
      </div>`;
    }
    checklistHtml += `</div>`;
  }

  document.getElementById('note-detail-content').innerHTML = `
    <div class="detail-title">${escapeHtml(t.title)}</div>
    ${t.description ? `<div class="detail-desc">${escapeHtml(t.description)}</div>` : ''}
    <div class="detail-meta">
      ${projName ? `<div class="detail-row"><span class="detail-label">Project</span><span class="detail-value">${escapeHtml(projName)}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Priority</span><span class="detail-value">${t.priority || 'Medium'}</span></div>
      <div class="detail-row"><span class="detail-label">Status</span><span class="detail-value">${t.status || 'backlog'}</span></div>
      ${cat ? `<div class="detail-row"><span class="detail-label">Category</span><span class="detail-value">${cat.name}</span></div>` : ''}
      ${t.dueDate ? `<div class="detail-row"><span class="detail-label">Due</span><span class="detail-value">${t.dueDate}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Created</span><span class="detail-value">${new Date(t.createdAt).toLocaleDateString()}</span></div>
    </div>
    ${checklistHtml}
  `;

  const overlay = document.getElementById('note-detail-overlay');
  overlay.classList.remove('hidden');
  editingNoteId = id;

  overlay.querySelectorAll('.detail-check').forEach(btn => {
    btn.addEventListener('click', async () => {
      const task = data.tasks.find(t => t.id === btn.dataset.noteId);
      if (!task) return;
      const item = task.checklist.find(c => c.id === btn.dataset.checkId);
      if (!item) return;
      item.done = !item.done;
      item.completedAt = item.done ? new Date().toISOString() : null;
      task.modifiedAt = new Date().toISOString();
      await saveCollection('tasks', { tasks: data.tasks });
      showNoteDetail(btn.dataset.noteId);
    });
  });
}

document.getElementById('btn-close-detail').addEventListener('click', () => {
  closeOverlay('note-detail-overlay');
  editingNoteId = null;
});
document.getElementById('btn-edit-detail').addEventListener('click', () => {
  document.getElementById('note-detail-overlay').classList.add('hidden'); // instant: the edit sheet replaces it
  if (editingNoteId) openAddNote(editingNoteId);
});
document.getElementById('btn-delete-detail').addEventListener('click', async () => {
  if (!editingNoteId) return;
  if (!confirm('Delete this note?')) return;
  data.tasks = data.tasks.filter(t => t.id !== editingNoteId);
  await saveCollection('tasks', { tasks: data.tasks });
  closeOverlay('note-detail-overlay');
  editingNoteId = null;
  render();
});

// ===================== TIMELINE VIEW =====================
let timelineShown = 30;
let timelineObserver = null;

function formatTime12(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function buildTimelineEvents() {
  const events = [];
  const projFilter = t => currentProject === 'all' || t.projectId === currentProject;

  // Notes created
  data.tasks.filter(projFilter).forEach(note => {
    const proj = data.projects.find(p => p.id === note.projectId);
    events.push({
      date: note.createdAt || '2024-01-01T00:00:00Z',
      type: 'note-created', icon: '\u{1F4DD}',
      title: note.title,
      subtitle: proj ? proj.name : '',
      color: proj?.color || '#6366F1',
      completed: note.completed,
      category: note.category,
      priority: note.priority
    });
    if (note.completedAt) {
      events.push({
        date: note.completedAt,
        type: 'note-completed', icon: '\u2705',
        title: 'Completed: ' + note.title,
        subtitle: proj ? proj.name : '',
        color: '#22C55E', completed: true
      });
    }
    if (note.checklist) {
      note.checklist.forEach(cl => {
        if (cl.done && cl.completedAt) {
          events.push({
            date: cl.completedAt,
            type: 'checklist-completed', icon: '\u2611\uFE0F',
            title: cl.text,
            subtitle: (proj ? proj.name + ' \u00B7 ' : '') + note.title,
            color: '#16A34A', completed: true
          });
        }
      });
    }
  });

  // Schedule events
  data.scheduleItems.filter(projFilter).forEach(item => {
    const proj = data.projects.find(p => p.id === item.projectId);
    events.push({
      date: item.createdAt || '2024-01-01T00:00:00Z',
      type: 'event-created', icon: '\u{1F4C5}',
      title: item.title,
      subtitle: proj ? proj.name : '',
      color: proj?.color || '#3B82F6',
      completed: item.completed,
      time: item.startTime
    });
  });

  // Projects created
  data.projects.filter(p => currentProject === 'all' || p.id === currentProject).forEach(proj => {
    events.push({
      date: proj.createdAt || '2024-01-01T00:00:00Z',
      type: 'project-created', icon: '\u{1F680}',
      title: 'Project created: ' + proj.name,
      subtitle: '', color: proj.color || '#6366F1'
    });
  });

  // Purchases
  (data.purchases || []).filter(p => projFilter(p) && p.status !== 'toPlace').forEach(pur => {
    const proj = data.projects.find(p => p.id === pur.projectId);
    events.push({
      date: pur.createdAt || '2024-01-01T00:00:00Z',
      type: 'purchase-created', icon: '\u{1F4E6}',
      title: pur.item,
      subtitle: (proj ? proj.name + ' \u00B7 ' : '') + (pur.supplier || ''),
      color: proj?.color || '#22C55E',
      cost: pur.cost, status: pur.status
    });
  });

  // Archived projects: fold in their COMPLETED tasks + purchases (money) only — never
  // their incomplete/overdue tasks — so finished work survives archiving (mirrors desktop).
  (data.archivedProjects || [])
    .filter(ap => currentProject === 'all' || ap.id === currentProject)
    .forEach(ap => {
      (ap._tasks || []).forEach(task => {
        if (!task.completed) return;
        events.push({
          date: task.completedAt || task.modifiedAt || ap.archivedAt || '2024-01-01T00:00:00Z',
          type: 'note-completed', icon: '✅',
          title: 'Completed: ' + task.title,
          subtitle: (ap.name || '') + ' · Archived',
          color: '#22C55E', completed: true
        });
        (task.checklist || []).forEach(cl => {
          if (cl.done && cl.completedAt) events.push({
            date: cl.completedAt, type: 'checklist-completed', icon: '☑️',
            title: cl.text, subtitle: (ap.name ? ap.name + ' · ' : '') + task.title,
            color: '#16A34A', completed: true
          });
        });
      });
      (ap._purchases || []).forEach(pur => {
        if (pur.status === 'toPlace') return;
        events.push({
          date: pur.createdAt || ap.archivedAt || '2024-01-01T00:00:00Z',
          type: 'purchase-created', icon: '\u{1F4E6}',
          title: pur.item,
          subtitle: (ap.name ? ap.name + ' · ' : '') + (pur.supplier || '') + ' · Archived',
          color: ap.color || '#22C55E',
          cost: pur.cost, status: pur.status
        });
      });
    });

  events.sort((a, b) => new Date(b.date) - new Date(a.date));
  return events;
}

function renderTimeline() {
  const events = buildTimelineEvents();
  if (events.length === 0) {
    return `<div class="empty-state"><div class="empty-icon">\u{1F4CA}</div><div class="empty-text">No activity yet.<br>Start creating notes and events!</div></div>`;
  }

  const projFilter = t => currentProject === 'all' || t.projectId === currentProject;

  // Archived projects contribute their COMPLETED tasks + purchases only (never their
  // incomplete/overdue tasks — Overdue stays active-only). Mirrors desktop.
  const archProjs = (data.archivedProjects || []).filter(ap => currentProject === 'all' || ap.id === currentProject);
  const archDone = [];   // completed archived tasks
  const archPur = [];    // placed archived purchases
  archProjs.forEach(ap => {
    (ap._tasks || []).forEach(t => { if (t.completed) archDone.push(t); });
    (ap._purchases || []).forEach(p => { if (p.status !== 'toPlace') archPur.push(p); });
  });

  // Summary stats
  const totalNotes = data.tasks.filter(projFilter).length + archDone.length;
  const completedNotes = data.tasks.filter(t => projFilter(t) && t.completed).length + archDone.length;
  const totalEvents = data.scheduleItems.filter(projFilter).length;
  const checklistTotal = data.tasks.filter(projFilter).reduce((s, t) => s + (t.checklist ? t.checklist.length : 0), 0)
    + archDone.reduce((s, t) => s + (t.checklist ? t.checklist.length : 0), 0);
  const checklistDone = data.tasks.filter(projFilter).reduce((s, t) => s + (t.checklist ? t.checklist.filter(c => c.done).length : 0), 0)
    + archDone.reduce((s, t) => s + (t.checklist ? t.checklist.filter(c => c.done).length : 0), 0);
  const purchases = (data.purchases || []).filter(p => projFilter(p) && p.status !== 'toPlace');
  const totalSpent = purchases.reduce((s, p) => s + ((p.cost || 0) * (p.quantity || 1)), 0)
    + archPur.reduce((s, p) => s + ((p.cost || 0) * (p.quantity || 1)), 0);
  const purchaseCount = purchases.length + archPur.length;
  const overdueNotes = data.tasks.filter(t => projFilter(t) && !t.completed && t.dueDate && new Date(t.dueDate) < new Date()).length;

  let html = '<div class="tl-container">';

  // Stats row
  html += `<div class="tl-summary">
    <div class="tl-stat"><div class="tl-stat-num">${totalNotes}</div><div class="tl-stat-label">Notes</div></div>
    <div class="tl-stat"><div class="tl-stat-num">${completedNotes}</div><div class="tl-stat-label">Done</div></div>
    <div class="tl-stat"><div class="tl-stat-num">${totalNotes > 0 ? Math.round((completedNotes / totalNotes) * 100) : 0}%</div><div class="tl-stat-label">Rate</div></div>
    <div class="tl-stat"><div class="tl-stat-num">${checklistDone}/${checklistTotal}</div><div class="tl-stat-label">Checklist</div></div>
    <div class="tl-stat"><div class="tl-stat-num">${totalEvents}</div><div class="tl-stat-label">Events</div></div>
    ${purchaseCount > 0 ? `<div class="tl-stat"><div class="tl-stat-num">$${totalSpent.toFixed(0)}</div><div class="tl-stat-label">Spent</div></div>` : ''}
    ${overdueNotes > 0 ? `<div class="tl-stat"><div class="tl-stat-num" style="color:#EF4444">${overdueNotes}</div><div class="tl-stat-label">Overdue</div></div>` : ''}
  </div>`;

  // Group by date, apply lazy load
  const shown = events.slice(0, timelineShown);
  const hasMore = events.length > timelineShown;
  const grouped = {};
  shown.forEach(ev => {
    const dateKey = new Date(ev.date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    if (!grouped[dateKey]) grouped[dateKey] = [];
    grouped[dateKey].push(ev);
  });

  html += '<div class="tl-feed">';
  const statusLabels = { toPlace: 'To Place', placed: 'Placed', shipped: 'Shipped', delivered: 'Delivered' };

  for (const [dateKey, items] of Object.entries(grouped)) {
    html += `<div class="tl-date-group"><div class="tl-date-label">${dateKey}</div>`;
    for (const ev of items) {
      const timeStr = new Date(ev.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      let metaHtml = '';

      if (ev.type === 'note-created') {
        const catLabel = ev.category ? ((data.settings.categories || []).find(c => c.id === ev.category)?.label || ev.category) : '';
        metaHtml = `<span class="tl-meta">${catLabel}${ev.priority ? (catLabel ? ' \u00B7 ' : '') + ev.priority : ''}</span>`;
        if (ev.completed) metaHtml += '<span class="tl-badge tl-done">Done</span>';
      } else if (ev.type === 'note-completed') {
        metaHtml = '<span class="tl-badge tl-done">Completed</span>';
      } else if (ev.type === 'checklist-completed') {
        metaHtml = '<span class="tl-badge tl-done">Checked Off</span>';
      } else if (ev.type === 'event-created') {
        metaHtml = ev.time ? `<span class="tl-meta">${formatTime12(ev.time)}</span>` : '';
        if (ev.completed) metaHtml += '<span class="tl-badge tl-done">Done</span>';
      } else if (ev.type === 'purchase-created') {
        metaHtml = ev.cost ? `<span class="tl-meta">$${Number(ev.cost).toFixed(2)}</span>` : '';
        if (ev.status) metaHtml += `<span class="tl-badge tl-status-${ev.status}">${statusLabels[ev.status] || ev.status}</span>`;
      }

      const isDone = ev.completed;
      const dotColor = isDone ? '#22C55E' : ev.color;

      html += `<div class="tl-item${isDone ? ' tl-item-done' : ''}">
        <div class="tl-dot" style="background:${dotColor}"></div>
        <div class="tl-item-content${isDone ? ' tl-content-done' : ''}">
          <div class="tl-item-header">
            <span class="tl-icon">${ev.icon}</span>
            <span class="tl-item-title">${escapeHtml(ev.title)}</span>
            <span class="tl-item-time">${timeStr}</span>
          </div>
          ${ev.subtitle || metaHtml ? `<div class="tl-item-sub">${escapeHtml(ev.subtitle)}${metaHtml ? ' ' + metaHtml : ''}</div>` : ''}
        </div>
      </div>`;
    }
    html += '</div>';
  }

  if (hasMore) {
    html += '<div id="timeline-sentinel" class="load-more-sentinel"><span class="load-more-text">Loading more...</span></div>';
  }

  html += '</div></div>';
  return html;
}

function setupTimelineObserver() {
  if (timelineObserver) timelineObserver.disconnect();
  const sentinel = document.getElementById('timeline-sentinel');
  if (!sentinel) return;
  timelineObserver = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      timelineShown += 30;
      timelineObserver.disconnect();
      render();
    }
  }, { rootMargin: '200px' });
  timelineObserver.observe(sentinel);
}

function bindTimelineEvents() {
  setupTimelineObserver();
}

// ===================== CALENDAR VIEW =====================
// A full mirror of the desktop calendar (renderer/taskboard.js): Month / Week / Agenda
// views, a Today button + prev/next nav, completion-aware month cells, a 24-hour week
// time grid with a "Due" deadline strip + project work blocks + a "now" line, an agenda
// list, and a rich day-detail panel with checkable items, priority dots and source
// launches. The panel lives below the grid on mobile (the desktop shows it as a side
// panel). Syllabus import stays desktop-only (it needs the Electron main process).
const CAL_DOW_MON = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const CAL_DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const CAL_MON_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function calDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function calWeekStartOf(date) {           // Monday-anchored week start
  const d = new Date(date);
  const dow = d.getDay();                 // 0=Sun
  const diff = dow === 0 ? 6 : dow - 1;   // Mon=0
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}
function calDayName(date) { return CAL_DAY_NAMES[date.getDay()]; }

// All items for one day (events + due-date notes + synthesized project work blocks).
// Note the calendar shows every project (the mobile filter bar is hidden here), matching
// the previous PWA behavior.
function calDayItems(dateStr, dayName) {
  const events = data.scheduleItems
    .filter(it => it.date === dateStr || (!it.date && it.day === dayName))
    .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  const notes = data.tasks.filter(n => n.dueDate === dateStr)
    .sort((a, b) => (examRank(a) - examRank(b)) || noteStart(a).localeCompare(noteStart(b)));
  const workBlocks = getWorkBlocks(dayName, dateStr);
  return { events, notes, workBlocks };
}

// Header (prev / title / next + Today) followed by the Month/Week/Agenda segmented toggle.
function calTopHtml(title) {
  return `<div class="calendar-header">
      <div class="cal-nav">
        <button class="cal-nav-btn" id="cal-prev">&#9664;</button>
        <span class="cal-month-title">${title}</span>
        <button class="cal-nav-btn" id="cal-next">&#9654;</button>
      </div>
      <button class="cal-today-btn" id="cal-today">Today</button>
    </div>
    <div class="cal-view-toggle">
      <button class="cal-view-btn ${calView==='day'?'active':''}"   data-cview="day">Day</button>
      <button class="cal-view-btn ${calView==='week'?'active':''}"  data-cview="week">Week</button>
      <button class="cal-view-btn ${calView==='month'?'active':''}" data-cview="month">Month</button>
      <button class="cal-view-btn ${calView==='agenda'?'active':''}" data-cview="agenda">Agenda</button>
    </div>`;
}

function renderCalendar() {
  if (!selectedCalDate) selectedCalDate = calDateStr(new Date());
  if (!calWeekStart) calWeekStart = calWeekStartOf(new Date());
  let r;
  if (calView === 'day') r = renderCalDay();
  else if (calView === 'week') r = renderCalWeek();
  else if (calView === 'agenda') r = renderCalAgenda();
  else r = renderCalMonth();
  return `${calTopHtml(r.title)}
    <div class="cal-view-area cal-view-${calView}">${r.body}</div>
    <div id="cal-day-events" class="cal-day-events"></div>`;
}

// ── MONTH VIEW — completion-aware cells with color pills + "+N more" ──
function renderCalMonth() {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const title = calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let startDow = firstDay.getDay(); startDow = startDow === 0 ? 6 : startDow - 1; // Mon=0

  let html = `<div class="calendar-grid">`;
  html += CAL_DOW_MON.map(d => `<div class="cal-day-label">${d}</div>`).join('');
  for (let i = 0; i < startDow; i++) html += `<div class="cal-cell empty"></div>`;

  const CAP = 2;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    const dateStr = calDateStr(dateObj);
    const dayName = calDayName(dateObj);
    const isToday = dateObj.getTime() === today.getTime();
    const isPast = dateObj < today;
    const { events, notes, workBlocks } = calDayItems(dateStr, dayName);

    let doneClass = '';
    if (notes.length > 0) doneClass = notes.every(n => n.completed) ? 'cal-all-done' : 'cal-incomplete';
    else if (isPast) doneClass = 'cal-all-done';

    // Incomplete first, completed (dimmed) last — same ordering as the desktop grid.
    const items = [
      ...events.map(x => ({ item: x, kind: 'event' })),
      ...notes.map(x => ({ item: x, kind: 'note' })),
      ...workBlocks.map(x => ({ item: x, kind: 'work' })),
    ].sort((a, b) => ((a.item.completed ? 1 : 0) - (b.item.completed ? 1 : 0)) || (examRank(a.item) - examRank(b.item)));

    let pills = '';
    items.slice(0, CAP).forEach(({ item, kind }) => {
      const done = item.completed ? ' done' : '';
      if (kind === 'work') {
        const col = getProjectColor(item.projectId);
        pills += `<div class="cal-pill cal-pill-work${done}" style="--pc:${col}"><span>&#128188; ${escapeHtml(item.title)}</span></div>`;
      } else if (kind === 'event') {
        const col = getProjectColor(item.projectId);
        pills += `<div class="cal-pill${done}" style="background:${col}"><span>${escapeHtml(item.title)}</span></div>`;
      } else {
        const sc = resolveBoardStickyColor(item);
        pills += `<div class="cal-pill cal-pill-note${done}${isExamNote(item) ? ' cal-exam' : ''}" style="background:${sc.border}22;color:${sc.border};border-left:3px solid ${sc.border}"><span>&#128204; ${escapeHtml(item.title)}</span></div>`;
      }
    });
    const more = items.length - CAP;
    if (more > 0) pills += `<div class="cal-more">+${more} more</div>`;

    const examDay = notes.some(isExamNote) ? ' cal-exam-day' : '';
    html += `<div class="cal-cell ${isToday ? 'today' : ''} ${doneClass}${examDay}" data-date="${dateStr}" data-day="${dayName}">
      <span class="cal-date">${d}</span>
      <div class="cal-cell-pills">${pills}</div>
    </div>`;
  }
  html += `</div>`;
  return { title, body: html };
}

// ── WEEK VIEW — 24-hour time grid (Mon-first), "Due" deadline strip, work blocks ──
function renderCalWeek() {
  const weekStart = calWeekStart;
  const days = Array.from({ length: 7 }, (_, i) => {
    // Step by calendar days, not 24 h — a DST change would otherwise shift every column.
    const dt = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    return { date: dt, dateStr: calDateStr(dt), dayName: calDayName(dt) };
  });
  const weekEnd = days[6].date;
  const title = days[0].date.getMonth() === weekEnd.getMonth()
    ? `${CAL_MON_ABBR[days[0].date.getMonth()]} ${days[0].date.getDate()}–${weekEnd.getDate()}`
    : `${CAL_MON_ABBR[days[0].date.getMonth()]} ${days[0].date.getDate()} – ${CAL_MON_ABBR[weekEnd.getMonth()]} ${weekEnd.getDate()}`;
  return renderCalTimeGrid(days, title);
}

// ── DAY VIEW — a clean chronological agenda for the one selected day ──
// The 24-hour time grid (renderCalTimeGrid) was cramped and clunky on a phone, so Day
// view now IS the sectioned Schedule / Events / Notes list. renderCalDaySide() already
// fills #cal-day-events for selectedCalDate on every render, so the view body is empty
// and that interactive list is the whole day.
function renderCalDay() {
  if (!selectedCalDate) selectedCalDate = calDateStr(new Date());
  const dt = new Date(selectedCalDate + 'T00:00:00');
  const title = dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return { title, body: '' };
}

// Shared 24-hour time grid — 7 columns for Week, 1 for Day. The grid-template-columns
// is set inline off days.length so a single day fills the width.
function renderCalTimeGrid(days, title) {
  const today = new Date();
  const HOUR_H = 46, START = 0, END = 24, HOURS = END - START;
  const gridCols = `30px repeat(${days.length}, 1fr)`;
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const dayData = days.map(d => calDayItems(d.dateStr, d.dayName));

  let html = `<div class="cal-week">`;

  // Column headers
  html += `<div class="cal-week-head" style="grid-template-columns:${gridCols}"><div class="cal-week-gutter"></div>`;
  days.forEach((d) => {
    const isToday = d.date.toDateString() === today.toDateString();
    html += `<div class="cal-week-colhead ${isToday ? 'today' : ''}" data-date="${d.dateStr}" data-day="${d.dayName}">
      <div class="cal-week-dow">${WD[d.date.getDay()]}</div>
      <div class="cal-week-datenum ${isToday ? 'today' : ''}">${d.date.getDate()}</div>
    </div>`;
  });
  html += `</div>`;

  // "Due" strip — note deadlines live here (as chips), not in the timed grid. A note with a
  // start AND end time (e.g. a study block) is a duration, so it draws in the grid instead.
  // Upcoming exams show in both places — pinned first in this strip and as a block in the grid.
  const inDueStrip = (n) => !isTimedNote(n) || examRank(n) === 0;
  if (dayData.some(d => d.notes.some(inDueStrip))) {
    html += `<div class="cal-week-due" style="grid-template-columns:${gridCols}"><div class="cal-week-gutter cal-week-due-lbl">Due</div>`;
    dayData.forEach(({ notes }, i) => {
      html += `<div class="cal-week-due-cell" data-date="${days[i].dateStr}">`;
      notes.filter(inDueStrip).sort((a, b) => (examRank(a) - examRank(b)) || (a.dueTime || '').localeCompare(b.dueTime || '')).forEach(note => {
        const sc = resolveBoardStickyColor(note);
        html += `<div class="cal-week-chip ${note.completed ? 'done' : ''}${isExamNote(note) ? ' cal-exam' : ''}" data-note-id="${note.id}"
          style="background:${sc.border}22;border-left:3px solid ${sc.border};color:${sc.border}"
          title="${escapeHtml(note.title)}">${srcLaunch(note)}${escapeHtml(note.title)}</div>`;
      });
      html += `</div>`;
    });
    html += `</div>`;
  }

  // Scrollable time grid
  html += `<div class="cal-week-bodywrap"><div class="cal-week-body" style="grid-template-columns:${gridCols}">`;
  html += `<div class="cal-week-gutter cal-week-timecol">`;
  for (let h = START; h < END; h++) {
    const label = h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
    html += `<div class="cal-week-hour" style="height:${HOUR_H}px">${label}</div>`;
  }
  html += `</div>`;

  days.forEach((d, ci) => {
    const isToday = d.date.toDateString() === today.toDateString();
    const { events, workBlocks, notes } = dayData[ci];
    html += `<div class="cal-week-col ${isToday ? 'today' : ''}" data-date="${d.dateStr}" data-day="${d.dayName}" style="height:${HOURS * HOUR_H}px">`;
    for (let h = 0; h < HOURS; h++) html += `<div class="cal-week-hline" style="top:${h * HOUR_H}px"></div>`;
    if (isToday) {
      const now = new Date();
      const mins = (now.getHours() - START) * 60 + now.getMinutes();
      if (mins >= 0 && mins <= HOURS * 60) html += `<div class="cal-week-now" style="top:${(mins / 60) * HOUR_H}px"></div>`;
    }

    const place = (item, cls, extraStyle, inner, attrs = '') => {
      const [sh, sm] = (item.startTime || '00:00').split(':').map(Number);
      const [eh, em] = (item.endTime || item.startTime || '00:30').split(':').map(Number);
      const topMins = (sh - START) * 60 + sm;
      const durMins = Math.max(30, (eh * 60 + em) - (sh * 60 + sm));
      if (topMins < 0 || topMins > HOURS * 60) return '';
      const top = (topMins / 60) * HOUR_H;
      const height = Math.min((durMins / 60) * HOUR_H, ((HOURS * 60 - topMins) / 60) * HOUR_H);
      return `<div class="${cls}"${attrs} style="top:${top}px;height:${height - 2}px;${extraStyle}">${inner}</div>`;
    };

    workBlocks.forEach(item => {
      const col = getProjectColor(item.projectId);
      html += place(item, `cal-week-block cal-week-workblock${item.completed ? ' done' : ''}`, `--pc:${col}`,
        `<div class="cal-week-btitle">&#128188; ${escapeHtml(item.title)}</div>
         <div class="cal-week-btime">${formatTime12(item.startTime)}${item.endTime ? '–' + formatTime12(item.endTime) : ''}</div>`);
    });
    events.filter(e => e.startTime).forEach(item => {
      const col = getProjectColor(item.projectId);
      html += place(item, `cal-week-block${item.completed ? ' done' : ''}`, `background:${col};border-color:${col}`,
        `<div class="cal-week-btitle">${srcLaunch(item)}${escapeHtml(item.title)}</div>
         <div class="cal-week-btime">${formatTime12(item.startTime)}${item.endTime ? '–' + formatTime12(item.endTime) : ''}</div>`);
    });
    // Timed notes (start + end) — tinted like the note; tap opens the note detail.
    notes.filter(isTimedNote).forEach(note => {
      const sc = resolveBoardStickyColor(note);
      const cl = note.checklist || [];
      const meta = [(note.attachments || []).length ? '&#128206;' : '', cl.length ? `&#9745; ${cl.filter(c => c.done).length}/${cl.length}` : ''].filter(Boolean).join(' ');
      html += place({ startTime: noteStart(note), endTime: noteEnd(note) },
        `cal-week-block cal-week-noteblock${note.completed ? ' done' : ''}${isExamNote(note) ? ' cal-exam' : ''}`, `--nc:${sc.border}`,
        `<div class="cal-week-btitle">&#128204; ${escapeHtml(note.title)}</div>
         <div class="cal-week-btime">${formatTime12(noteStart(note))}–${formatTime12(noteEnd(note))}${meta ? ' · ' + meta : ''}</div>`,
        ` data-note-id="${note.id}"`);
    });

    html += `</div>`;
  });
  html += `</div></div></div>`;
  return { title, body: html };
}

// ── AGENDA VIEW — the visible month as a grouped day list ──
function renderCalAgenda() {
  const today = new Date();
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const title = calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const rows = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    const dateStr = calDateStr(dateObj);
    const dayName = calDayName(dateObj);
    const { events, notes, workBlocks } = calDayItems(dateStr, dayName);
    if (events.length || notes.length || workBlocks.length) rows.push({ dateObj, dateStr, dayName, events, notes, workBlocks });
  }

  let html = `<div class="cal-agenda">`;
  if (rows.length === 0) {
    html += `<div class="cal-agenda-empty">No events this month.</div>`;
  } else {
    rows.forEach(({ dateObj, dateStr, dayName, events, notes, workBlocks }) => {
      const isToday = dateObj.toDateString() === today.toDateString();
      html += `<div class="cal-agenda-day ${isToday ? 'today' : ''}" data-date="${dateStr}" data-day="${dayName}">
        <div class="cal-agenda-datecol">
          <div class="cal-agenda-dow">${dayName.slice(0, 3)}</div>
          <div class="cal-agenda-num ${isToday ? 'today' : ''}">${dateObj.getDate()}</div>
        </div>
        <div class="cal-agenda-items">`;
      workBlocks.forEach(item => {
        const col = getProjectColor(item.projectId);
        html += `<div class="cal-agenda-item ${item.completed ? 'done' : ''}">
          <div class="cal-agenda-bar" style="background:${col}"></div>
          <div class="cal-agenda-content"><div class="cal-agenda-title">&#128188; ${escapeHtml(item.title)}</div>
            <div class="cal-agenda-meta">${formatTime12(item.startTime)}${item.endTime ? ' – ' + formatTime12(item.endTime) : ''} · Schedule</div></div>
          ${item.completed ? '<span class="cal-agenda-done">&#10003;</span>' : ''}
        </div>`;
      });
      events.forEach(item => {
        const col = getProjectColor(item.projectId);
        const proj = getProjectName(item.projectId);
        const t = item.startTime ? formatTime12(item.startTime) + (item.endTime ? ' – ' + formatTime12(item.endTime) : '') : 'All day';
        html += `<div class="cal-agenda-item ${item.completed ? 'done' : ''}">
          <div class="cal-agenda-bar" style="background:${col}"></div>
          <div class="cal-agenda-content"><div class="cal-agenda-title">${srcLaunch(item)}${escapeHtml(item.title)}</div>
            <div class="cal-agenda-meta">${t}${proj ? ' · ' + escapeHtml(proj) : ''}</div></div>
          ${item.completed ? '<span class="cal-agenda-done">&#10003;</span>' : ''}
        </div>`;
      });
      notes.forEach(note => {
        const col = getProjectColor(note.projectId);
        const proj = getProjectName(note.projectId);
        const t = note.dueTime ? formatTime12(note.dueTime) : '';
        html += `<div class="cal-agenda-item cal-agenda-note ${note.completed ? 'done' : ''}${isExamNote(note) ? ' cal-exam' : ''}">
          <div class="cal-agenda-bar" style="background:${col}"></div>
          <div class="cal-agenda-content"><div class="cal-agenda-title">${srcLaunch(note)}&#128204; ${escapeHtml(note.title)}</div>
            <div class="cal-agenda-meta">${t}${t && proj ? ' · ' : ''}${proj ? escapeHtml(proj) : ''}</div></div>
          ${note.completed ? '<span class="cal-agenda-done">&#10003;</span>' : ''}
        </div>`;
      });
      html += `</div></div>`;
    });
  }
  html += `</div>`;
  return { title, body: html };
}

// Paint the calendar (view + panel) into the content area and rebind. A render that comes out
// identical only refreshes the day list: sync fires a render per snapshot (and per save), and
// rebuilding for each one made the calendar flash and lost the scroll position. Same idea as
// the desktop's _commitCalView.
let calPaintedHtml = null, calPaintedRange = null, calPaintedSideHtml = null;
function paintCalendar() {
  const content = document.getElementById('app-content');
  const html = renderCalendar();
  const wasCalendar = !!content.querySelector('.cal-view-area');
  if (wasCalendar && html === calPaintedHtml) {
    renderCalDaySide();
    highlightCalSelected();
    return;
  }
  const range = `${calView} ${calWeekStart.getTime()}`;
  const gridTop = range === calPaintedRange ? content.querySelector('.cal-week-bodywrap')?.scrollTop : undefined;
  const pageTop = content.scrollTop;
  content.innerHTML = html;
  calPaintedHtml = html;
  calPaintedRange = range;
  bindCalendarEvents();
  const grid = content.querySelector('.cal-week-bodywrap');
  if (grid && gridTop != null) grid.scrollTop = gridTop; // else bindCalWeek's 8am
  if (wasCalendar) content.scrollTop = pageTop;
}

function rerenderCal() {
  paintCalendar();
}

// Move prev/next: weeks in week view, months in month/agenda.
function calNav(dir) {
  if (calView === 'day') {
    const d = new Date(selectedCalDate + 'T00:00:00');
    d.setDate(d.getDate() + dir);
    selectedCalDate = calDateStr(d);
  } else if (calView === 'week') {
    calWeekStart = calWeekStartOf(new Date(calWeekStart.getFullYear(), calWeekStart.getMonth(), calWeekStart.getDate() + dir * 7));
  } else {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + dir, 1);
  }
  rerenderCal();
}

// Add the selected-day highlight to whichever surface the current view shows.
function highlightCalSelected() {
  document.querySelectorAll('#app-content .cal-selected').forEach(el => el.classList.remove('cal-selected'));
  const d = selectedCalDate;
  const sel = document.querySelector(
    `#app-content .cal-cell[data-date="${d}"], #app-content .cal-week-colhead[data-date="${d}"], #app-content .cal-agenda-day[data-date="${d}"]`
  );
  if (sel) sel.classList.add('cal-selected');
}

function selectCalDay(dateStr, { scroll = false } = {}) {
  selectedCalDate = dateStr;
  renderCalDaySide();
  highlightCalSelected();
  if (scroll) document.getElementById('cal-day-events')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function bindCalendarEvents() {
  document.getElementById('cal-prev')?.addEventListener('click', () => calNav(-1));
  document.getElementById('cal-next')?.addEventListener('click', () => calNav(1));
  document.getElementById('cal-today')?.addEventListener('click', () => {
    const t = new Date();
    calendarMonth = new Date(t.getFullYear(), t.getMonth(), 1);
    calWeekStart = calWeekStartOf(t);
    selectedCalDate = calDateStr(t);
    rerenderCal();
  });
  document.querySelectorAll('.cal-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nv = btn.dataset.cview;
      if (nv === calView) return;
      if (nv === 'week') calWeekStart = calWeekStartOf(new Date(selectedCalDate + 'T00:00:00'));
      else if (calView === 'week') calendarMonth = new Date(calWeekStart.getFullYear(), calWeekStart.getMonth(), 1);
      calView = nv;
      rerenderCal();
    });
  });

  if (calView === 'week') bindCalWeek();
  else if (calView === 'agenda') bindCalAgenda();
  else if (calView === 'month') bindCalMonth();
  // Day view is just the agenda list (#cal-day-events), which renderCalDaySide binds itself.

  renderCalDaySide();
  highlightCalSelected();
}

function bindCalMonth() {
  document.querySelectorAll('.cal-cell:not(.empty)').forEach(cell => {
    cell.addEventListener('click', () => selectCalDay(cell.dataset.date, { scroll: true }));
  });
}

function bindCalAgenda() {
  document.querySelectorAll('.cal-agenda-day').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-open-url]')) return;
      selectCalDay(row.dataset.date, { scroll: true });
    });
  });
  document.querySelectorAll('.cal-agenda [data-open-url]').forEach(el => {
    el.addEventListener('click', (e) => { e.stopPropagation(); window.open(el.dataset.openUrl, '_blank', 'noopener'); });
  });
}

function bindCalWeek() {
  // Tap a column header → open that day's detail below.
  document.querySelectorAll('.cal-week-colhead').forEach(el => {
    el.addEventListener('click', () => selectCalDay(el.dataset.date, { scroll: true }));
  });
  // Tap a due chip or a timed note block → open the note detail.
  document.querySelectorAll('.cal-week-chip, .cal-week-noteblock').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-open-url]')) return;
      showNoteDetail(el.dataset.noteId);
    });
  });
  // Source logos on chips / event blocks open the linked app.
  document.querySelectorAll('.cal-week [data-open-url]').forEach(el => {
    el.addEventListener('click', (e) => { e.stopPropagation(); window.open(el.dataset.openUrl, '_blank', 'noopener'); });
  });
  // Tap empty space in a day column → new event pre-filled at that time; tapping an
  // existing block just opens the day detail.
  document.querySelectorAll('.cal-week-col').forEach(col => {
    col.addEventListener('click', (e) => {
      if (e.target.closest('.cal-week-block')) { selectCalDay(col.dataset.date, { scroll: true }); return; }
      const rect = col.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const totalMins = (y / 46) * 60;
      const hour = Math.max(0, Math.min(23, Math.floor(totalMins / 60)));
      const min = Math.round((totalMins % 60) / 15) * 15;
      const timeStr = `${String(hour).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      openScheduleForm(null, { date: col.dataset.date, time: timeStr });
    });
  });
  // Open the grid at 8am so the working day is in view (matches the desktop week view).
  const bodyWrap = document.querySelector('.cal-week-bodywrap');
  if (bodyWrap) bodyWrap.scrollTop = 8 * 46;
}

// Render the selected day into the panel below the grid — Schedule / Events / Notes
// sections, active items first with a collapsible "completed" section, checkable rows,
// priority dots and click-to-launch for synced items. Mirrors the desktop side panel.
function renderCalDaySide() {
  const el = document.getElementById('cal-day-events');
  if (!el) return;
  const dateStr = selectedCalDate;
  const dateObj = new Date(dateStr + 'T00:00:00');
  const dayName = calDayName(dateObj);
  const { events, notes, workBlocks } = calDayItems(dateStr, dayName);
  events.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  notes.sort((a, b) => (a.dueTime || '~').localeCompare(b.dueTime || '~'));

  const isToday = dateObj.toDateString() === new Date().toDateString();
  const dateTitle = dateObj.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const evCard = (item) => {
    const link = launchLink(item); const launches = !!link;
    const col = getProjectColor(item.projectId); const proj = getProjectName(item.projectId);
    return `<div class="cal-scard cal-sevent ${item.completed ? 'done' : ''}${launches ? ' launches-src' : ''}" data-id="${item.id}"${launches ? ` data-launch-url="${escapeHtml(link.url)}"` : ''} style="border-left-color:${col}">
      <button class="cal-check ${item.completed ? 'checked' : ''}" data-type="event" data-id="${item.id}">${item.completed ? '&#10003;' : ''}</button>
      <div class="cal-stime"><div>${formatTime12(item.startTime)}</div>${item.endTime ? `<div class="cal-stime-end">&rarr; ${formatTime12(item.endTime)}</div>` : ''}</div>
      <div class="cal-sinfo"><div class="cal-stitle">${srcLaunch(item)}${escapeHtml(item.title)}</div>
        ${proj ? `<div class="cal-sproj" style="color:${col}">${escapeHtml(proj)}</div>` : ''}
        <span class="cal-badge ${item.date ? '' : 'recurring'}">${item.date ? 'One-time' : 'Weekly'}</span></div>
      <button class="cal-sdel" data-id="${item.id}" title="Delete event">&times;</button>
    </div>`;
  };
  const wCard = (item) => {
    const col = getProjectColor(item.projectId);
    return `<div class="cal-scard cal-swork ${item.completed ? 'done' : ''}" style="border-left-color:${col}">
      <div class="cal-stime"><div>${formatTime12(item.startTime)}</div>${item.endTime ? `<div class="cal-stime-end">&rarr; ${formatTime12(item.endTime)}</div>` : ''}</div>
      <div class="cal-sinfo"><div class="cal-stitle">&#128188; ${escapeHtml(item.title)}</div>
        <span class="cal-badge recurring">Weekly</span></div>
    </div>`;
  };
  // Note cards (mirrors desktop): circle, priority and time stack on the left; "Show checklist" /
  // "Show attachments" sit side by side in a full-width row and expand full-width below. Attachments
  // are PC file paths, so the phone lists their names only.
  const noteToggles = (note) => {
    const cl = note.checklist || [], att = note.attachments || [];
    const btns = [];
    if (cl.length) {
      const open = calOpenChecklists.has(note.id);
      btns.push(`<button class="cal-stoggle cal-scl-toggle${open ? ' open' : ''}" data-id="${note.id}">&#9745; ${cl.filter(c => c.done).length}/${cl.length} &middot; ${open ? 'Hide' : 'Show'} checklist</button>`);
    }
    if (att.length) {
      const open = calOpenAttachments.has(note.id);
      btns.push(`<button class="cal-stoggle cal-satt-toggle${open ? ' open' : ''}" data-id="${note.id}">&#128206; ${att.length} &middot; ${open ? 'Hide' : 'Show'} attachments</button>`);
    }
    return btns.length ? `<div class="cal-stoggles">${btns.join('')}</div>` : '';
  };
  const notePanels = (note) => {
    let out = '';
    if (calOpenChecklists.has(note.id) && (note.checklist || []).length) {
      out += `<div class="cal-scl">${note.checklist.map(c =>
        `<label class="cal-scl-item${c.done ? ' done' : ''}"><input type="checkbox" data-note-id="${note.id}" data-cl-id="${c.id}" ${c.done ? 'checked' : ''}><span>${escapeHtml(c.text)}</span></label>`
      ).join('')}</div>`;
    }
    if (calOpenAttachments.has(note.id) && (note.attachments || []).length) {
      out += `<div class="cal-satt">${note.attachments.map(a => `<div class="cal-satt-item" title="Open on your PC">&#128206; ${escapeHtml(a.name)}</div>`).join('')}</div>`;
    }
    return out;
  };
  const nCard = (note) => {
    const sc = resolveBoardStickyColor(note);
    const proj = getProjectName(note.projectId);
    const link = launchLink(note); const launches = !!link;
    const pcol = PRIORITY_COLOR[note.priority] || '#F59E0B';
    return `<div class="cal-scard cal-snote sticky-tint ${note.completed ? 'done' : ''}${launches ? ' launches-src' : ''}${isExamNote(note) ? ' cal-exam' : ''}" data-note-id="${note.id}"${launches ? ` data-launch-url="${escapeHtml(link.url)}"` : ''} style="background:${sc.bg};border-color:${sc.border};border-left-color:${sc.border}">
      <div class="cal-snote-row">
        <div class="cal-snote-left">
          <button class="cal-check ${note.completed ? 'checked' : ''}" data-type="note" data-id="${note.id}">${note.completed ? '&#10003;' : ''}</button>
          <span class="cal-pri-dot" style="color:${pcol}">&#9679; ${note.priority || 'Medium'}</span>
          ${noteStart(note) ? `<div class="cal-stime"><div>${formatTime12(noteStart(note))}</div>${noteEnd(note) ? `<div class="cal-stime-end">&rarr; ${formatTime12(noteEnd(note))}</div>` : ''}</div>` : ''}
        </div>
        <div class="cal-sinfo"><div class="cal-stitle">${srcLaunch(note)}&#128204; ${escapeHtml(note.title)}</div>
          ${proj ? `<div class="cal-sproj">${escapeHtml(proj)}</div>` : ''}</div>
        ${launches ? `<button class="cal-note-detail-btn" data-note-id="${note.id}" title="Details">&#9998;</button>` : ''}
      </div>
      ${noteToggles(note)}
      ${notePanels(note)}
    </div>`;
  };


  // Three sections (mirrors desktop): Schedule = anything with a time span (weekly blocks, events,
  // notes with start + end) in time order, upcoming exams pinned first; Assignments = notes due at
  // a time (or tagged assignment); Notes = plain notes on the day with no time.
  const schedule = [
    ...workBlocks.map(x => ({ x, card: wCard, start: x.startTime || '' })),
    ...events.map(x => ({ x, card: evCard, start: x.startTime || '' })),
    ...notes.filter(isTimedNote).map(x => ({ x, card: nCard, start: noteStart(x) })),
  ].sort((a, b) => (examRank(a.x) - examRank(b.x)) || (a.start || '~').localeCompare(b.start || '~'));
  const sections = [
    { label: 'Schedule', items: schedule },
    { label: 'Assignments', items: notes.filter(n => !isTimedNote(n) && (n.dueTime || n.category === 'assignment')).map(x => ({ x, card: nCard })) },
    { label: 'Notes', items: notes.filter(n => !isTimedNote(n) && !n.dueTime && n.category !== 'assignment').map(x => ({ x, card: nCard })) },
  ];
  const renderItems = (items) => items.map(({ x, card }) => card(x)).join('');
  const doneItems = sections.flatMap(sec => sec.items.filter(i => i.x.completed));
  const doneCount = doneItems.length;
  const hasActive = sections.some(sec => sec.items.some(i => !i.x.completed));

  let html = `<div class="cal-side-header"><span class="cal-side-date">${dateTitle}</span>${isToday ? '<span class="cal-side-today">Today</span>' : ''}</div>`;
  if (events.length === 0 && notes.length === 0 && workBlocks.length === 0) {
    html += `<div class="cal-side-empty"><div class="cal-side-empty-icon">&#128197;</div><div>Nothing scheduled for this day.</div></div>`;
  } else {
    sections.forEach(sec => {
      const active = sec.items.filter(i => !i.x.completed);
      if (active.length) html += `<div class="cal-side-label">${sec.label}</div>` + renderItems(active);
    });
    if (!hasActive && doneCount > 0) html += `<div class="cal-alldone">&#127881; All done for this day</div>`;
    if (doneCount > 0) {
      html += `<button class="cal-completed-toggle ${calShowCompleted ? 'open' : ''}"><span class="cal-chevron">&#9656;</span> ${calShowCompleted ? 'Hide' : 'Show'} completed (${doneCount})</button>`;
      if (calShowCompleted) html += `<div class="cal-completed-list">${renderItems(doneItems)}</div>`;
    }
  }
  if (html === calPaintedSideHtml && el.firstChild) return; // nothing changed — keep the panel's DOM
  calPaintedSideHtml = html;
  el.innerHTML = html;

  // Source badge → open the linked app (guarded so it doesn't also open the card).
  el.querySelectorAll('[data-open-url]').forEach(elm => {
    elm.addEventListener('click', (e) => { e.stopPropagation(); window.open(elm.dataset.openUrl, '_blank', 'noopener'); });
  });
  // Check off an item — re-render the whole calendar so the month tint updates too.
  el.querySelectorAll('.cal-check').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (btn.dataset.type === 'note') {
        const note = data.tasks.find(t => t.id === btn.dataset.id);
        if (!note) return;
        const nowDone = !note.completed;
        note.completed = nowDone;
        note.completedAt = nowDone ? new Date().toISOString() : null;
        note.modifiedAt = new Date().toISOString();
        note.status = nowDone ? 'done' : (note.status === 'done' ? 'backlog' : note.status);
        await saveCollection('tasks', { tasks: data.tasks });
      } else {
        const item = data.scheduleItems.find(i => i.id === btn.dataset.id);
        if (!item) return;
        item.completed = !item.completed;
        item.modifiedAt = new Date().toISOString();
        await saveCollection('schedule', { items: data.scheduleItems });
      }
      render();
    });
  });
  el.querySelectorAll('.cal-sdel').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('Delete this event?')) return;
      data.scheduleItems = data.scheduleItems.filter(i => i.id !== btn.dataset.id);
      await saveCollection('schedule', { items: data.scheduleItems });
      render();
    });
  });
  el.querySelectorAll('.cal-note-detail-btn').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); showNoteDetail(btn.dataset.noteId); });
  });
  // Tap an event card that isn't synced → edit it; synced → open its source.
  el.querySelectorAll('.cal-sevent').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.cal-check') || e.target.closest('.cal-sdel') || e.target.closest('[data-open-url]')) return;
      if (card.dataset.launchUrl) { window.open(card.dataset.launchUrl, '_blank', 'noopener'); return; }
      openScheduleForm(card.dataset.id);
    });
  });
  // Tap a note card → source app (synced) or the note detail (plain).
  el.querySelectorAll('.cal-snote').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.cal-check') || e.target.closest('.cal-note-detail-btn') || e.target.closest('[data-open-url]') ||
          e.target.closest('.cal-stoggle') || e.target.closest('.cal-scl') || e.target.closest('.cal-satt')) return;
      if (card.dataset.launchUrl) { window.open(card.dataset.launchUrl, '_blank', 'noopener'); return; }
      showNoteDetail(card.dataset.noteId);
    });
  });
  // Show / hide a note's checklist; tick items straight from the day list.
  el.querySelectorAll('.cal-scl-toggle').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      if (calOpenChecklists.has(id)) calOpenChecklists.delete(id); else calOpenChecklists.add(id);
      renderCalDaySide();
    });
  });
  el.querySelectorAll('.cal-satt-toggle').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      if (calOpenAttachments.has(id)) calOpenAttachments.delete(id); else calOpenAttachments.add(id);
      renderCalDaySide();
    });
  });
  el.querySelectorAll('.cal-scl input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', async () => {
      const note = data.tasks.find(t => t.id === cb.dataset.noteId);
      if (!note) return;
      note.checklist = (note.checklist || []).map(c => c.id === cb.dataset.clId ? { ...c, done: cb.checked } : c);
      note.modifiedAt = new Date().toISOString();
      await saveCollection('tasks', { tasks: data.tasks });
      renderCalDaySide();
    });
  });
  const toggle = el.querySelector('.cal-completed-toggle');
  if (toggle) toggle.addEventListener('click', (e) => { e.stopPropagation(); calShowCompleted = !calShowCompleted; renderCalDaySide(); });
}

// ===================== SCHEDULE CRUD =====================
function openScheduleForm(editId = null, prefill = null) {
  editingScheduleId = editId;
  const overlay = document.getElementById('add-schedule-overlay');
  const heading = document.getElementById('add-schedule-heading');
  const deleteBtn = document.getElementById('btn-delete-sched');

  const projSel = document.getElementById('sched-project');
  projSel.innerHTML = `<option value="">No project</option>` + projectOptionGroups(null);

  if (editId) {
    const item = data.scheduleItems.find(i => i.id === editId);
    if (!item) return;
    heading.textContent = 'Edit Event';
    document.getElementById('sched-title').value = item.title || '';
    document.getElementById('sched-date').value = item.date || calDateStr(new Date());
    document.getElementById('sched-start').value = item.startTime || '';
    document.getElementById('sched-end').value = item.endTime || '';
    projSel.value = item.projectId || '';
    deleteBtn.style.display = '';
    document.getElementById('btn-save-sched').textContent = 'Update';
  } else {
    heading.textContent = 'New Event';
    document.getElementById('sched-title').value = '';
    // Pre-fill date from a calendar slot (week-view tap), otherwise default to today.
    document.getElementById('sched-date').value = prefill?.date || calDateStr(new Date());
    document.getElementById('sched-start').value = prefill?.time || '';
    document.getElementById('sched-end').value = '';
    projSel.value = currentProject !== 'all' ? currentProject : '';
    deleteBtn.style.display = 'none';
    document.getElementById('btn-save-sched').textContent = 'Save';
  }
  overlay.classList.remove('hidden');
}

document.getElementById('btn-cancel-sched').addEventListener('click', () => {
  closeOverlay('add-schedule-overlay');
  editingScheduleId = null;
});

document.getElementById('btn-save-sched').addEventListener('click', async () => {
  const title = document.getElementById('sched-title').value.trim();
  if (!title) return;
  const date = document.getElementById('sched-date').value || calDateStr(new Date());
  // `day` is derived from the date (no day picker) — kept for day-board/calendar rendering.
  const day = calDayName(new Date(date + 'T00:00:00'));
  const startTime = document.getElementById('sched-start').value || null;
  const endTime = document.getElementById('sched-end').value || null;
  const projectId = document.getElementById('sched-project').value || null;

  if (editingScheduleId) {
    const item = data.scheduleItems.find(i => i.id === editingScheduleId);
    if (item) { item.title = title; item.date = date; item.day = day; item.startTime = startTime; item.endTime = endTime; item.projectId = projectId; item.modifiedAt = new Date().toISOString(); }
  } else {
    data.scheduleItems.push({
      id: 'sched_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      title, date, day, startTime, endTime, projectId,
      createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString()
    });
  }
  await saveCollection('schedule', { items: data.scheduleItems });
  closeOverlay('add-schedule-overlay');
  editingScheduleId = null;
  render();
});

document.getElementById('btn-delete-sched').addEventListener('click', async () => {
  if (!editingScheduleId) return;
  if (!confirm('Delete this event?')) return;
  data.scheduleItems = data.scheduleItems.filter(i => i.id !== editingScheduleId);
  await saveCollection('schedule', { items: data.scheduleItems });
  closeOverlay('add-schedule-overlay');
  editingScheduleId = null;
  render();
});

// ===================== PURCHASES VIEW =====================
function renderPurchases() {
  const purchases = filterByProject(data.purchases);
  if (purchases.length === 0) {
    return `<div class="empty-state"><div class="empty-icon">&#128230;</div><div class="empty-text">No purchase orders.<br>Tap + to add one.</div></div>`;
  }
  const statusLabels = { toPlace: 'To Order', placed: 'Ordered', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
  const statusOrder = ['toPlace', 'placed', 'shipped', 'delivered', 'cancelled'];
  const groups = {};
  for (const p of purchases) { const s = p.status || 'toPlace'; if (!groups[s]) groups[s] = []; groups[s].push(p); }

  let html = '';
  for (const status of statusOrder) {
    if (!groups[status]) continue;
    html += `<div class="purchase-group"><div class="purchase-group-title">${statusLabels[status]} (${groups[status].length})</div>`;
    for (const p of groups[status]) {
      const projName = getProjectName(p.projectId);
      html += `<div class="purchase-card" data-id="${p.id}">
        <div class="purchase-header">
          <div class="purchase-item">${escapeHtml(p.itemDescription)}</div>
          <button class="purchase-edit-btn" data-id="${p.id}">&#9998;</button>
        </div>
        <div class="purchase-details">
          ${p.supplier ? `<span class="purchase-detail">${escapeHtml(p.supplier)}</span>` : ''}
          ${p.quantity > 1 ? `<span class="purchase-detail">Qty: ${p.quantity}</span>` : ''}
          ${p.cost ? `<span class="purchase-detail purchase-cost">$${Number(p.cost).toFixed(2)}</span>` : ''}
          ${projName ? `<span class="purchase-detail">${escapeHtml(projName)}</span>` : ''}
        </div>
        ${status !== 'delivered' && status !== 'cancelled' ? `<div class="purchase-status-actions">
          ${status === 'toPlace' ? `<button class="purch-status-btn" data-id="${p.id}" data-status="placed">Mark Ordered</button>` : ''}
          ${status === 'placed' ? `<button class="purch-status-btn" data-id="${p.id}" data-status="shipped">Mark Shipped</button>` : ''}
          ${status === 'shipped' ? `<button class="purch-status-btn" data-id="${p.id}" data-status="delivered">Mark Delivered</button>` : ''}
        </div>` : ''}
      </div>`;
    }
    html += `</div>`;
  }
  return html;
}

function bindPurchaseEvents() {
  document.querySelectorAll('.purchase-edit-btn').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); openPurchaseForm(btn.dataset.id); });
  });
  document.querySelectorAll('.purch-status-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const purchase = data.purchases.find(p => p.id === btn.dataset.id);
      if (!purchase) return;
      purchase.status = btn.dataset.status;
      purchase.modifiedAt = new Date().toISOString();
      await saveCollection('purchases', { purchases: data.purchases });
      render();
    });
  });
}

// ===================== PURCHASE CRUD =====================
function openPurchaseForm(editId = null) {
  editingPurchaseId = editId;
  const overlay = document.getElementById('add-purchase-overlay');
  const heading = document.getElementById('add-purchase-heading');
  const deleteBtn = document.getElementById('btn-delete-purch');

  const projSel = document.getElementById('purch-project');
  projSel.innerHTML = `<option value="">No project</option>` + projectOptionGroups(null);

  if (editId) {
    const p = data.purchases.find(i => i.id === editId);
    if (!p) return;
    heading.textContent = 'Edit Order';
    document.getElementById('purch-item').value = p.itemDescription || '';
    document.getElementById('purch-supplier').value = p.supplier || '';
    document.getElementById('purch-cost').value = p.cost || '';
    document.getElementById('purch-qty').value = p.quantity || 1;
    document.getElementById('purch-status').value = p.status || 'toPlace';
    document.getElementById('purch-url').value = p.url || '';
    projSel.value = p.projectId || '';
    deleteBtn.style.display = '';
    document.getElementById('btn-save-purch').textContent = 'Update';
  } else {
    heading.textContent = 'New Order';
    document.getElementById('purch-item').value = '';
    document.getElementById('purch-supplier').value = '';
    document.getElementById('purch-cost').value = '';
    document.getElementById('purch-qty').value = 1;
    document.getElementById('purch-status').value = 'toPlace';
    document.getElementById('purch-url').value = '';
    projSel.value = currentProject !== 'all' ? currentProject : '';
    deleteBtn.style.display = 'none';
    document.getElementById('btn-save-purch').textContent = 'Save';
  }
  overlay.classList.remove('hidden');
}

document.getElementById('btn-cancel-purch').addEventListener('click', () => {
  closeOverlay('add-purchase-overlay');
  editingPurchaseId = null;
});

document.getElementById('btn-save-purch').addEventListener('click', async () => {
  const itemDescription = document.getElementById('purch-item').value.trim();
  if (!itemDescription) return;
  const supplier = document.getElementById('purch-supplier').value.trim();
  const cost = parseFloat(document.getElementById('purch-cost').value) || 0;
  const quantity = parseInt(document.getElementById('purch-qty').value) || 1;
  const status = document.getElementById('purch-status').value;
  const url = document.getElementById('purch-url').value.trim();
  const projectId = document.getElementById('purch-project').value || null;

  if (editingPurchaseId) {
    const p = data.purchases.find(i => i.id === editingPurchaseId);
    if (p) { p.itemDescription = itemDescription; p.supplier = supplier; p.cost = cost; p.quantity = quantity; p.status = status; p.url = url; p.projectId = projectId; p.modifiedAt = new Date().toISOString(); }
  } else {
    data.purchases.push({
      id: 'purch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      itemDescription, supplier, cost, quantity, status, url, projectId,
      createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString()
    });
  }
  await saveCollection('purchases', { purchases: data.purchases });
  closeOverlay('add-purchase-overlay');
  editingPurchaseId = null;
  render();
});

document.getElementById('btn-delete-purch').addEventListener('click', async () => {
  if (!editingPurchaseId) return;
  if (!confirm('Delete this order?')) return;
  data.purchases = data.purchases.filter(i => i.id !== editingPurchaseId);
  await saveCollection('purchases', { purchases: data.purchases });
  closeOverlay('add-purchase-overlay');
  editingPurchaseId = null;
  render();
});

// ===================== STATS VIEW =====================
function renderStats() {
  const tasks = filterByProject(data.tasks);
  const total = tasks.length;
  const completed = tasks.filter(t => t.completed).length;
  const active = total - completed;
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const statusCounts = { backlog: 0, inProgress: 0, review: 0, done: 0 };
  for (const t of tasks) statusCounts[t.status || 'backlog'] = (statusCounts[t.status || 'backlog'] || 0) + 1;

  const priorityCounts = { High: 0, Medium: 0, Low: 0 };
  for (const t of tasks) priorityCounts[t.priority || 'Medium'] = (priorityCounts[t.priority || 'Medium'] || 0) + 1;

  const now = new Date(); now.setHours(0,0,0,0);
  const overdue = tasks.filter(t => t.dueDate && !t.completed && new Date(t.dueDate) < now).length;

  const weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate() - 7);
  const recentCompleted = tasks.filter(t => t.completedAt && new Date(t.completedAt) >= weekAgo).length;

  const purchases = filterByProject(data.purchases);
  const totalSpent = purchases.filter(p => p.status !== 'cancelled' && p.status !== 'toPlace').reduce((sum, p) => sum + ((p.cost || 0) * (p.quantity || 1)), 0);
  const pendingOrders = purchases.filter(p => ['toPlace','placed','shipped'].includes(p.status)).length;

  return `<div class="stats-container">
    <div class="stats-section">
      <div class="stats-section-title">Overview</div>
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${total}</div><div class="stat-label">Total Tasks</div></div>
        <div class="stat-card"><div class="stat-value" style="color:var(--success)">${completed}</div><div class="stat-label">Completed</div></div>
        <div class="stat-card"><div class="stat-value" style="color:var(--accent)">${active}</div><div class="stat-label">Active</div></div>
        <div class="stat-card"><div class="stat-value" style="color:var(--danger)">${overdue}</div><div class="stat-label">Overdue</div></div>
      </div>
    </div>
    <div class="stats-section">
      <div class="stats-section-title">Completion Rate</div>
      <div class="stats-progress-ring">
        <div class="stats-ring-value">${completionRate}%</div>
        <div class="stats-ring-bar"><div class="stats-ring-fill" style="width:${completionRate}%"></div></div>
      </div>
      <div class="stats-sub-text">${recentCompleted} completed this week</div>
    </div>
    <div class="stats-section">
      <div class="stats-section-title">By Status</div>
      ${renderStatBar('Backlog', statusCounts.backlog, total, 'var(--text-muted)')}
      ${renderStatBar('In Progress', statusCounts.inProgress, total, 'var(--accent)')}
      ${renderStatBar('Review', statusCounts.review, total, 'var(--warning)')}
      ${renderStatBar('Done', statusCounts.done, total, 'var(--success)')}
    </div>
    <div class="stats-section">
      <div class="stats-section-title">By Priority</div>
      ${renderStatBar('High', priorityCounts.High, total, 'var(--danger)')}
      ${renderStatBar('Medium', priorityCounts.Medium, total, 'var(--warning)')}
      ${renderStatBar('Low', priorityCounts.Low, total, 'var(--success)')}
    </div>
    <div class="stats-section">
      <div class="stats-section-title">Purchases</div>
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value" style="color:var(--success)">$${totalSpent.toFixed(2)}</div><div class="stat-label">Total Spent</div></div>
        <div class="stat-card"><div class="stat-value">${pendingOrders}</div><div class="stat-label">Pending Orders</div></div>
      </div>
    </div>
  </div>`;
}

function renderStatBar(label, count, total, color) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return `<div class="stat-bar-row">
    <div class="stat-bar-label">${label}</div>
    <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct}%;background:${color}"></div></div>
    <div class="stat-bar-count">${count}</div>
  </div>`;
}

// ===================== ADD/EDIT NOTE =====================
function populateProjectSelector() {
  const sel = document.getElementById('project-selector');
  const addSel = document.getElementById('add-project');
  const catSel = document.getElementById('add-category');

  sel.innerHTML = `<option value="all">All Projects</option>` + projectOptionGroups(currentProject);

  if (addSel) addSel.innerHTML = projectOptionGroups(null);

  if (catSel) {
    const cats = data.settings.categories || [];
    catSel.innerHTML = `<option value="">None</option>` + cats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  }
}

document.getElementById('fab-add').addEventListener('click', () => {
  switch (currentView) {
    case 'notes': case 'board': openAddNote(); break;
    case 'timeline': case 'calendar': openScheduleForm(); break;
    case 'purchases': openPurchaseForm(); break;
    case 'food': foodFab(); break;
  }
});

function openAddNote(editId = null) {
  editingNoteId = editId;
  const overlay = document.getElementById('add-note-overlay');
  const heading = document.getElementById('add-note-heading');
  populateProjectSelector();

  if (editId) {
    const t = data.tasks.find(t => t.id === editId);
    if (!t) return;
    heading.textContent = 'Edit Note';
    document.getElementById('add-title').value = t.title || '';
    document.getElementById('add-desc').value = t.description || '';
    document.getElementById('add-project').value = t.projectId || '';
    document.getElementById('add-status').value = t.status || 'backlog';
    document.getElementById('add-due').value = t.dueDate || '';
    document.getElementById('add-category').value = t.category || '';
    document.querySelectorAll('.priority-btn').forEach(b => b.classList.toggle('active', b.dataset.p === (t.priority || 'Medium')));
    document.getElementById('btn-save-add').textContent = 'Update';
  } else {
    heading.textContent = 'New Note';
    document.getElementById('add-title').value = '';
    document.getElementById('add-desc').value = '';
    document.getElementById('add-status').value = 'backlog';
    document.getElementById('add-due').value = '';
    document.getElementById('add-category').value = '';
    if (currentProject !== 'all') document.getElementById('add-project').value = currentProject;
    document.querySelectorAll('.priority-btn').forEach(b => b.classList.toggle('active', b.dataset.p === 'Medium'));
    document.getElementById('btn-save-add').textContent = 'Save';
  }
  overlay.classList.remove('hidden');
}

document.querySelectorAll('.priority-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.priority-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

document.getElementById('btn-cancel-add').addEventListener('click', () => {
  closeOverlay('add-note-overlay');
  editingNoteId = null;
});

document.getElementById('btn-save-add').addEventListener('click', async () => {
  const title = document.getElementById('add-title').value.trim();
  if (!title) return;
  const priority = document.querySelector('.priority-btn.active')?.dataset.p || 'Medium';
  const projectId = document.getElementById('add-project').value;
  const status = document.getElementById('add-status').value;
  const category = document.getElementById('add-category').value;
  const dueDate = document.getElementById('add-due').value || null;
  const description = document.getElementById('add-desc').value.trim();

  if (editingNoteId) {
    const task = data.tasks.find(t => t.id === editingNoteId);
    if (!task) return;
    Object.assign(task, { title, description, projectId, priority, status, category, dueDate, modifiedAt: new Date().toISOString() });
    if (status === 'done' && !task.completed) { task.completed = true; task.completedAt = new Date().toISOString(); }
    else if (status !== 'done' && task.completed) { task.completed = false; task.completedAt = null; }
  } else {
    const now = new Date().toISOString();
    data.tasks.push({
      id: 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      title, description, projectId, priority, status, category, dueDate,
      colorIdx: 0, day: null, dueTime: null,
      completed: status === 'done', completedAt: status === 'done' ? now : null,
      createdAt: now, modifiedAt: now,
      checklist: [], attachments: [], links: [], statusHistory: []
    });
  }
  await saveCollection('tasks', { tasks: data.tasks });
  closeOverlay('add-note-overlay');
  editingNoteId = null;
  render();
});

// ===================== PRINTER VIEW =====================
function renderPrinter() {
  return `
    <div class="printer-feed-page">
      <div class="printer-feed-video-wrap">
        <img id="printer-feed-img" class="printer-feed-img" alt="Printer camera">
        <div id="printer-feed-overlay" class="printer-feed-overlay">
          <div class="printer-feed-offline-icon">&#127912;</div>
          <div class="printer-feed-offline-text">Waiting for feed...</div>
          <div class="printer-feed-offline-hint">Desktop app must be running</div>
        </div>
        <div id="printer-feed-badge" class="printer-feed-badge">Offline</div>
        <button id="printer-feed-fullscreen" class="printer-feed-fullscreen-btn" title="Fullscreen">&#x26F6;</button>
      </div>
      <div class="printer-feed-status">
        <div class="printer-feed-state-row">
          <span id="pf-state" class="printer-feed-state">--</span>
          <span id="pf-progress" class="printer-feed-progress"></span>
        </div>
        <div id="pf-filename" class="printer-feed-filename"></div>
        <div id="pf-progress-bar-wrap" class="printer-feed-progress-bar-wrap" style="display:none">
          <div class="printer-feed-progress-bar"><div id="pf-progress-fill" class="printer-feed-progress-fill"></div></div>
          <span id="pf-progress-text" class="printer-feed-progress-text">0%</span>
        </div>
      </div>
      <div class="pf-controls">
        <button id="pf-btn-pause" class="pf-ctrl-btn pf-btn-warn" disabled>&#9646;&#9646; Pause</button>
        <button id="pf-btn-resume" class="pf-ctrl-btn pf-btn-good" style="display:none" disabled>&#9654; Resume</button>
        <button id="pf-btn-cancel" class="pf-ctrl-btn pf-btn-danger" disabled>&#9632; Cancel</button>
      </div>
      <div class="printer-feed-temps">
        <div class="printer-feed-temp-card"><div class="printer-feed-temp-label">Hotend</div><div id="pf-hotend" class="printer-feed-temp-value">--</div></div>
        <div class="printer-feed-temp-card"><div class="printer-feed-temp-label">Bed</div><div id="pf-bed" class="printer-feed-temp-value">--</div></div>
        <div class="printer-feed-temp-card"><div class="printer-feed-temp-label">Elapsed</div><div id="pf-elapsed" class="printer-feed-temp-value">--</div></div>
      </div>
      <div class="pf-temp-controls">
        <div class="pf-temp-row"><label>Hotend</label><input type="number" id="pf-hotend-input" class="pf-temp-input" placeholder="0" min="0" max="300" step="5"><button id="pf-btn-hotend" class="pf-temp-set-btn">Set</button><button class="pf-temp-off-btn" data-heater="hotend">Off</button></div>
        <div class="pf-temp-row"><label>Bed</label><input type="number" id="pf-bed-input" class="pf-temp-input" placeholder="0" min="0" max="120" step="5"><button id="pf-btn-bed" class="pf-temp-set-btn">Set</button><button class="pf-temp-off-btn" data-heater="bed">Off</button></div>
      </div>
      <div class="pf-section">
        <div class="pf-section-header"><span class="pf-section-title">Files</span><label class="pf-upload-btn">&#128228; Upload<input type="file" id="pf-file-upload" accept=".gcode,.g,.gco" hidden></label></div>
        <div id="pf-file-list" class="pf-file-list"><div class="pf-empty">No files</div></div>
      </div>
      <div id="pf-cmd-status" class="pf-cmd-status" style="display:none"></div>
      <div id="pf-updated" class="printer-feed-updated"></div>
    </div>`;
}

function renderPrinterFeed() {
  const img = document.getElementById('printer-feed-img');
  const overlay = document.getElementById('printer-feed-overlay');
  const badge = document.getElementById('printer-feed-badge');
  if (!img) return;

  if (!printerFeed || !printerFeed.status) {
    overlay.style.display = 'flex'; badge.textContent = 'Offline'; badge.className = 'printer-feed-badge offline'; return;
  }
  const s = printerFeed.status;
  let staleMs = 999999;
  try { if (printerFeed._updatedAt && printerFeed._updatedAt.toDate) staleMs = Date.now() - printerFeed._updatedAt.toDate().getTime(); } catch (e) {}
  const isStale = staleMs > 15000;

  if (printerFeed.frame && printerFeed.videoLive && !isStale) {
    img.src = printerFeed.frame; img.style.display = 'block'; overlay.style.display = 'none';
    badge.textContent = 'Live'; badge.className = 'printer-feed-badge live';
  } else if (!isStale && s.connected) {
    overlay.style.display = 'flex';
    overlay.querySelector('.printer-feed-offline-text').textContent = 'Camera not connected';
    overlay.querySelector('.printer-feed-offline-hint').textContent = 'Connect camera on desktop app';
    badge.textContent = 'No Video'; badge.className = 'printer-feed-badge novideo';
  } else {
    overlay.style.display = 'flex';
    overlay.querySelector('.printer-feed-offline-text').textContent = 'Desktop app offline';
    overlay.querySelector('.printer-feed-offline-hint').textContent = 'Start the desktop app to enable feed';
    badge.textContent = 'Offline'; badge.className = 'printer-feed-badge offline';
  }

  const stateEl = document.getElementById('pf-state');
  const stateLabels = { standby:'Ready', printing:'Printing', paused:'Paused', complete:'Complete', cancelled:'Cancelled', error:'Error' };
  if (stateEl) { stateEl.textContent = stateLabels[s.state] || s.state || '--'; stateEl.className = 'printer-feed-state ' + (s.state || 'standby'); }
  const hotendEl = document.getElementById('pf-hotend');
  if (hotendEl) hotendEl.textContent = `${(s.hotendTemp||0).toFixed(1)}\u00B0 / ${(s.hotendTarget||0).toFixed(0)}\u00B0`;
  const bedEl = document.getElementById('pf-bed');
  if (bedEl) bedEl.textContent = `${(s.bedTemp||0).toFixed(1)}\u00B0 / ${(s.bedTarget||0).toFixed(0)}\u00B0`;
  const elapsedEl = document.getElementById('pf-elapsed');
  if (elapsedEl) elapsedEl.textContent = formatPrinterTime(s.elapsed || 0);
  const fnEl = document.getElementById('pf-filename');
  if (fnEl) fnEl.textContent = s.filename || '';

  const barWrap = document.getElementById('pf-progress-bar-wrap');
  if (barWrap) {
    if (s.state === 'printing' || s.state === 'paused') {
      barWrap.style.display = 'flex';
      document.getElementById('pf-progress-fill').style.width = (s.progress||0).toFixed(1)+'%';
      document.getElementById('pf-progress-text').textContent = (s.progress||0).toFixed(1)+'%';
    } else barWrap.style.display = 'none';
  }
  const progressEl = document.getElementById('pf-progress');
  if (progressEl) progressEl.textContent = (s.state==='printing'||s.state==='paused') ? (s.progress||0).toFixed(1)+'%' : '';

  const pauseBtn = document.getElementById('pf-btn-pause');
  const resumeBtn = document.getElementById('pf-btn-resume');
  const cancelBtn = document.getElementById('pf-btn-cancel');
  if (pauseBtn && resumeBtn && cancelBtn) {
    const online = !isStale && s.connected;
    if (s.state === 'printing') { pauseBtn.style.display=''; pauseBtn.disabled=!online; resumeBtn.style.display='none'; cancelBtn.disabled=!online; }
    else if (s.state === 'paused') { pauseBtn.style.display='none'; resumeBtn.style.display=''; resumeBtn.disabled=!online; cancelBtn.disabled=!online; }
    else { pauseBtn.style.display=''; pauseBtn.disabled=true; resumeBtn.style.display='none'; cancelBtn.disabled=true; }
  }

  const fileListEl = document.getElementById('pf-file-list');
  if (fileListEl && printerFeed.files && printerFeed.files.length > 0) {
    fileListEl.innerHTML = printerFeed.files.map(f => `<div class="pf-file-row"><div class="pf-file-name">${escapeHtml(f.name)}</div><div class="pf-file-meta">${formatFileSize(f.size)}</div><button class="pf-file-print-btn" data-filename="${escapeHtml(f.name)}">&#9654;</button></div>`).join('');
  } else if (fileListEl) fileListEl.innerHTML = '<div class="pf-empty">No files available</div>';

  const updatedEl = document.getElementById('pf-updated');
  if (updatedEl && printerFeed._updatedAt) {
    const ago = Math.round(staleMs / 1000);
    updatedEl.textContent = ago < 5 ? 'Just now' : `${ago}s ago`;
  }
}

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes/1024).toFixed(1) + ' KB';
  return (bytes/1048576).toFixed(1) + ' MB';
}

function bindPrinterEvents() {
  const fsBtn = document.getElementById('printer-feed-fullscreen');
  const wrap = document.querySelector('.printer-feed-video-wrap');
  if (!fsBtn || !wrap) return;
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (wrap.requestFullscreen) wrap.requestFullscreen();
    else if (wrap.webkitRequestFullscreen) wrap.webkitRequestFullscreen();
  });
  const onFsChange = () => { const btn = document.getElementById('printer-feed-fullscreen'); if (btn) btn.textContent = document.fullscreenElement ? '\u2716' : '\u26F6'; };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  document.getElementById('pf-btn-pause').addEventListener('click', () => sendPrinterCmd('pause'));
  document.getElementById('pf-btn-resume').addEventListener('click', () => sendPrinterCmd('resume'));
  document.getElementById('pf-btn-cancel').addEventListener('click', () => { if (confirm('Cancel the current print?')) sendPrinterCmd('cancel'); });

  document.getElementById('pf-btn-hotend').addEventListener('click', () => {
    const val = parseInt(document.getElementById('pf-hotend-input').value);
    if (!isNaN(val) && val >= 0 && val <= 300) sendPrinterCmd('setTemp', { heater: 'hotend', target: val });
  });
  document.getElementById('pf-btn-bed').addEventListener('click', () => {
    const val = parseInt(document.getElementById('pf-bed-input').value);
    if (!isNaN(val) && val >= 0 && val <= 120) sendPrinterCmd('setTemp', { heater: 'bed', target: val });
  });
  document.querySelectorAll('.pf-temp-off-btn').forEach(btn => {
    btn.addEventListener('click', () => sendPrinterCmd('setTemp', { heater: btn.dataset.heater, target: 0 }));
  });

  document.getElementById('pf-file-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.pf-file-print-btn');
    if (btn && confirm(`Start printing "${btn.dataset.filename}"?`)) sendPrinterCmd('print', { filename: btn.dataset.filename });
  });

  document.getElementById('pf-file-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const statusEl = document.getElementById('pf-cmd-status');
    statusEl.style.display = 'block'; statusEl.textContent = 'Reading ' + file.name + '...'; statusEl.className = 'pf-cmd-status pending';
    try {
      const uid = auth.currentUser.uid;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const base64 = btoa(binary);
      const CHUNK_SIZE = 750000;
      const totalChunks = Math.ceil(base64.length / CHUNK_SIZE);
      statusEl.textContent = `Uploading ${file.name}... 0%`;
      const cmdRef = db.collection('users').doc(uid).collection('data').doc('printerCommand');
      const chunksRef = cmdRef.collection('chunks');
      const oldChunks = await chunksRef.get();
      if (!oldChunks.empty) { const batch = db.batch(); oldChunks.forEach(doc => batch.delete(doc.ref)); await batch.commit(); }
      for (let i = 0; i < totalChunks; i++) {
        await chunksRef.doc('chunk_' + String(i).padStart(4, '0')).set({ index: i, data: base64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) });
        statusEl.textContent = `Uploading ${file.name}... ${Math.round(((i+1)/totalChunks)*100)}%`;
      }
      statusEl.textContent = 'Sending to printer...';
      await sendPrinterCmd('uploadFile', { filename: file.name, totalChunks });
    } catch (err) {
      statusEl.textContent = 'Upload failed: ' + err.message; statusEl.className = 'pf-cmd-status error';
      setTimeout(() => { statusEl.style.display = 'none'; }, 5000);
    }
    e.target.value = '';
  });
}

async function sendPrinterCmd(action, params) {
  const uid = auth.currentUser?.uid; if (!uid) return;
  const statusEl = document.getElementById('pf-cmd-status');
  if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = 'Sending...'; statusEl.className = 'pf-cmd-status pending'; }
  try {
    await db.collection('users').doc(uid).collection('data').doc('printerCommand').set({
      action, params: params || {}, status: 'pending',
      _createdAt: firebase.firestore.FieldValue.serverTimestamp(), _source: 'pwa'
    });
    const unsub = db.collection('users').doc(uid).collection('data').doc('printerCommand').onSnapshot((snap) => {
      if (!snap.exists) return;
      const cmd = snap.data();
      if (cmd.status === 'done') {
        if (statusEl) { statusEl.textContent = cmd.result || 'Done'; statusEl.className = 'pf-cmd-status success'; setTimeout(() => { statusEl.style.display = 'none'; }, 3000); }
        unsub();
      } else if (cmd.status === 'error') {
        if (statusEl) { statusEl.textContent = 'Error: ' + (cmd.result || 'Unknown'); statusEl.className = 'pf-cmd-status error'; setTimeout(() => { statusEl.style.display = 'none'; }, 5000); }
        unsub();
      }
    });
    setTimeout(() => {
      unsub();
      if (statusEl && statusEl.classList.contains('pending')) {
        statusEl.textContent = 'Command timed out — is desktop app running?'; statusEl.className = 'pf-cmd-status error';
        setTimeout(() => { statusEl.style.display = 'none'; }, 5000);
      }
    }, 15000);
  } catch (err) {
    if (statusEl) { statusEl.textContent = 'Failed: ' + err.message; statusEl.className = 'pf-cmd-status error'; setTimeout(() => { statusEl.style.display = 'none'; }, 5000); }
  }
}

function formatPrinterTime(seconds) {
  if (!seconds || seconds <= 0) return '--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0 ? `${h}h ${m.toString().padStart(2,'0')}m` : `${m}m ${s.toString().padStart(2,'0')}s`;
}

// ===================== PC PANEL =====================
// One screen with what one of the user's PCs is doing. The PC writes it (users/{uid}/data/pcPanel), words included; this
// only draws it, and the tab is there only once a PC wrote something. It always fits the screen: no scrolling.
const PC_QUIET = 15 * 60000;      // the PC writes at least every 5 min (hidden windows are slower), so this long without a word = off
const pcAgo = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
const pcNum = (n) => { n = Number(n); return !Number.isFinite(n) ? '–' : n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'M' : n >= 1e5 ? Math.round(n / 1000) + 'K' : n.toLocaleString(); };
const pcPct = (a, b) => Math.max(0, Math.min(100, b > 0 ? (a / b) * 100 : 0));

/** One page of the views card: the number, a line about it and its bars. */
function pcViewsPage(v, esc) {
  const bars = Array.isArray(v.bars) ? v.bars : [], top = Math.max(1, ...bars.map(b => Number(b.v) || 0)), has = bars.some(b => b.on);
  const short = (n) => (n >= 1e4 && n < 1e6 ? Math.round(n / 1000) + 'K' : pcNum(n));
  return `<div class="pcp-page">
    <div class="pcp-big">${Number(v.value) < 1e7 ? Number(v.value).toLocaleString() : pcNum(v.value)}${v.unit ? `<small>${esc(v.unit)}</small>` : ''}</div>
    <div class="pcp-note">${esc(v.note)}</div>
    <div class="pcp-days">${bars.map((b, i) => `<div class="${(has ? b.on : i === bars.length - 1) ? 'on' : ''}"><small>${b.v == null ? '' : short(b.v)}</small><span>${b.v == null ? '' : `<i style="height:${Math.max(2, pcPct(b.v, top))}%"></i>`}</span><em>${esc(b.l)}</em></div>`).join('')}</div>
  </div>`;
}
function renderPcPanel() {
  const p = pcPanel;
  if (!p) return '<div class="empty-state">Nothing from your PC yet.</div>';
  const esc = (s) => escapeHtml(s == null ? '' : String(s)), heard = p._updatedAt?.toMillis?.() || Date.now();
  const quiet = Date.now() - heard > PC_QUIET, state = quiet ? 'off' : /^(busy|ok|wait|bad)$/.test(p.state) ? p.state : 'ok';
  const now = p.now || {}, m = p.meter;
  const views = Array.isArray(p.views) && p.views.length ? p.views : p.hero ? [{ tab: p.hero.label, ...p.hero }] : [], at = Math.min(pcPage, views.length - 1);
  const doing = quiet ? { who: 'Your PC isn’t answering', what: 'It is off, asleep or offline. This is the last it sent.' } : now;
  const bar = state !== 'busy' ? '' : now.pct == null ? '<div class="pcp-bar going"><i></i></div>' : `<div class="pcp-bar"><i style="width:${pcPct(now.pct, 100)}%"></i></div>`;
  return `<div class="pcp s-${state}">
    <div class="pcp-top"><i class="pcp-dot"></i><b>${quiet ? 'Offline' : esc(p.status)}</b><span id="pcp-heard">${pcAgo(Date.now() - heard)}</span></div>
    <section class="pcp-card pcp-hero">
      <div class="pcp-tabs" role="group" aria-label="Views">${views.length > 1 ? views.map((v, i) => `<button data-pcpage="${i}" class="${i === at ? 'on' : ''}" aria-pressed="${i === at}">${esc(v.tab)}</button>`).join('') : `<span>${esc(views[0]?.tab)}</span>`}</div>
      <div class="pcp-pages" id="pcp-pages">${views.map(v => pcViewsPage(v, esc)).join('')}</div>
    </section>
    <section class="pcp-card pcp-now">
      <div class="pcp-label">Right now</div>
      ${doing.who ? `<div class="pcp-who">${esc(doing.who)}</div>` : ''}
      <div class="pcp-what"><span>${esc(doing.what)}</span>${state === 'busy' && now.pct != null ? `<b>${Math.round(now.pct)}%</b>` : ''}</div>
      ${bar}
      ${p.alert && !quiet ? `<div class="pcp-alert">${esc(p.alert)}</div>` : ''}
    </section>
    <div class="pcp-tiles">${(p.tiles || []).slice(0, 3).map(t => `<div class="pcp-card"><b>${pcNum(t.value ?? NaN)}</b><span>${esc(t.label)}</span></div>`).join('')}</div>
    ${m ? `<section class="pcp-card pcp-meter"><div><span>${esc(m.label)}</span><b>${pcNum(m.value)} of ${pcNum(m.of)}</b></div><div class="pcp-bar"><i style="width:${pcPct(m.value, m.of)}%"></i></div><small>${esc(m.note)}</small></section>` : ''}
    ${p.last ? `<section class="pcp-card pcp-last"><div><span>${esc(p.last.label)}</span><small>${p.last.at ? pcAgo(Date.now() - p.last.at) : ''}</small></div><b>${esc(p.last.title)}</b><small>${esc(p.last.note)}</small></section>` : ''}
  </div>`;
}
// Which page of the views card is open (kept on this phone), and whether a finger is moving it: then a redraw waits.
const PC_PAGE_KEY = 'engorg_pc_page';
let pcPage = Math.max(0, parseInt(localStorage.getItem(PC_PAGE_KEY), 10) || 0), pcMoving = false, pcLate = false;
function paintPcPanel(content) {
  if (pcMoving && content.querySelector('.pcp')) { pcLate = true; return; }
  pcMoving = pcLate = false;
  content.innerHTML = renderPcPanel();
  const box = document.getElementById('pcp-pages'), tabs = [...content.querySelectorAll('[data-pcpage]')];
  if (!box || tabs.length < 2) return;
  let held = false, rest = 0;
  const go = (i, smooth) => box.scrollTo({ left: i * box.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
  const mark = (i) => { pcPage = i; tabs.forEach((t, k) => { t.classList.toggle('on', k === i); t.setAttribute('aria-pressed', k === i); }); };
  const settle = (ms) => { clearTimeout(rest); rest = setTimeout(() => {
    if (held || !box.isConnected) return;
    pcMoving = false;
    try { localStorage.setItem(PC_PAGE_KEY, pcPage); } catch (e) {}
    if (pcLate && currentView === 'pc') render();
  }, ms); };
  go(Math.min(pcPage, tabs.length - 1));
  box.addEventListener('touchstart', () => { held = pcMoving = true; }, { passive: true });
  for (const e of ['touchend', 'touchcancel']) box.addEventListener(e, () => { held = false; settle(400); });
  box.addEventListener('scroll', () => {
    const i = Math.max(0, Math.min(tabs.length - 1, Math.round(box.scrollLeft / (box.clientWidth || 1))));
    if (i !== pcPage) { pcMoving = true; mark(i); }
    settle(200);
  }, { passive: true });
  tabs.forEach((t, i) => t.addEventListener('click', () => { pcMoving = true; go(i, !matchMedia('(prefers-reduced-motion: reduce)').matches); settle(600); }));
}
// Turned on its side, the pages get another width: stay on the same one.
window.addEventListener('resize', () => { const b = document.getElementById('pcp-pages'); if (b) { const i = pcPage; b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); } });
/** The times count on by themselves; render() clears this timer, like the one of the Timers view. */
function startPcClock() { timerCountdownInterval = setInterval(() => { if (currentView === 'pc' && !document.hidden) render(); }, 30000); }
function onPcPanel(snap) {
  pcPanel = snap.exists ? snap.data() : null;
  applyHotbar();
  if (currentView !== 'pc') return;
  if (pcPanel) render(); else document.querySelector('.nav-item[data-navid="notes"]')?.click();
}

// ===================== USER MENU =====================
function updateUserMenu(user) {
  const btn = document.getElementById('btn-user-menu');
  if (btn && user.photoURL && !btn.querySelector('img')) {
    btn.innerHTML = `<img src="${escapeHtml(user.photoURL)}" alt="" referrerpolicy="no-referrer">`;
  }
  document.getElementById('user-info').innerHTML = `
    ${user.photoURL ? `<img src="${user.photoURL}" class="user-avatar">` : ''}
    <div class="user-name">${user.displayName || 'User'}</div>
    <div class="user-email">${user.email || ''}</div>
  `;
}

// ===================== NEW PROJECT =====================
const PROJECT_PALETTE = [
  '#6366F1','#3B82F6','#10B981','#F59E0B','#EF4444',
  '#8B5CF6','#EC4899','#14B8A6','#F97316','#06B6D4'
];
let selectedProjColor = PROJECT_PALETTE[0];

document.getElementById('btn-new-project').addEventListener('click', () => {
  document.getElementById('new-proj-name').value = '';
  const locEl = document.getElementById('new-proj-location'); if (locEl) locEl.value = '';
  selectedProjColor = PROJECT_PALETTE[data.projects.length % PROJECT_PALETTE.length];
  const swatches = document.getElementById('new-proj-colors');
  swatches.innerHTML = PROJECT_PALETTE.map(c =>
    `<button class="proj-swatch${c === selectedProjColor ? ' active' : ''}" data-color="${c}" style="background:${c}"></button>`
  ).join('');
  swatches.querySelectorAll('.proj-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedProjColor = btn.dataset.color;
      swatches.querySelectorAll('.proj-swatch').forEach(b => b.classList.toggle('active', b === btn));
    });
  });
  document.getElementById('new-project-overlay').classList.remove('hidden');
  setTimeout(() => document.getElementById('new-proj-name').focus(), 100);
});

document.getElementById('btn-cancel-new-proj').addEventListener('click', () =>
  closeOverlay('new-project-overlay'));

document.getElementById('btn-save-new-proj').addEventListener('click', async () => {
  const name = document.getElementById('new-proj-name').value.trim();
  if (!name) { document.getElementById('new-proj-name').focus(); return; }
  const proj = {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
    name,
    location: (document.getElementById('new-proj-location')?.value || '').trim(),
    color: selectedProjColor,
    categories: [],
    createdAt: new Date().toISOString()
  };
  data.projects.push(proj);
  await saveCollection('projects', { projects: data.projects });
  populateProjectSelector();
  currentProject = proj.id;
  document.getElementById('project-selector').value = proj.id;
  closeOverlay('new-project-overlay');
  render();
});

document.getElementById('btn-user-menu').addEventListener('click', () => document.getElementById('user-menu-overlay').classList.remove('hidden'));
document.getElementById('btn-close-menu').addEventListener('click', () => closeOverlay('user-menu-overlay'));
document.getElementById('btn-signout').addEventListener('click', async () => {
  closeOverlay('user-menu-overlay');
  await auth.signOut();
});

document.querySelectorAll('.overlay').forEach(overlay => {
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeOverlay(overlay); });
});

// ===================== SHEETS (iOS-style present / dismiss) =====================
// Sheets slide up via CSS when .hidden comes off. closeOverlay() slides them back down
// before hiding (dynamic eco sheets are removed instead). Sheets can also be dragged
// down to dismiss, like native iOS sheets.
function closeOverlay(ov) {
  if (typeof ov === 'string') ov = document.getElementById(ov);
  if (!ov || ov.classList.contains('hidden') || ov.classList.contains('closing')) return;
  const sheet = ov.querySelector('.overlay-sheet');
  const finish = () => {
    ov.classList.remove('closing');
    if (sheet) { sheet.style.transition = ''; sheet.style.transform = ''; }
    if (ov.classList.contains('eco-sheet-overlay')) ov.remove(); else ov.classList.add('hidden');
  };
  if (!sheet || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
  ov.classList.add('closing');
  sheet.style.transition = 'transform .26s cubic-bezier(.4,0,1,1)';
  sheet.style.transform = 'translateY(110%)';
  setTimeout(finish, 260);
}

(function enableSheetSwipeToDismiss() {
  let drag = null;
  // Any scroller between the touch and the sheet that isn't at its top owns the gesture.
  const scrolledAbove = (el, sheet) => {
    for (let n = el; n; n = n.parentElement) {
      if (n.scrollTop > 0) return true;
      if (n === sheet) return false;
    }
    return false;
  };
  document.addEventListener('touchstart', (e) => {
    drag = null;
    const sheet = e.target.closest && e.target.closest('.overlay-sheet');
    if (!sheet || e.touches.length !== 1) return;
    const ov = sheet.closest('.overlay');
    if (!ov || ov.classList.contains('closing')) return;
    if (e.target.closest('input, textarea, select, [contenteditable], .no-sheet-drag')) return;
    drag = { sheet, ov, y0: e.touches[0].clientY, t0: Date.now(), dy: 0, active: false, target: e.target };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!drag) return;
    const dy = e.touches[0].clientY - drag.y0;
    if (!drag.active) {
      if (dy < -4) { drag = null; return; }            // upward = ordinary scrolling
      if (dy < 8) return;
      if (scrolledAbove(drag.target, drag.sheet)) { drag = null; return; }
      drag.active = true;
      drag.sheet.style.transition = 'none';
    }
    e.preventDefault();
    drag.dy = Math.max(0, dy);
    drag.sheet.style.transform = `translateY(${drag.dy}px)`;
  }, { passive: false });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.active) return;
    const velocity = d.dy / Math.max(1, Date.now() - d.t0);   // px per ms
    if (d.dy > Math.min(140, d.sheet.offsetHeight * 0.3) || velocity > 0.6) closeOverlay(d.ov);
    else {
      d.sheet.style.transition = 'transform .35s cubic-bezier(.32,.72,0,1)';
      d.sheet.style.transform = '';
    }
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
})();

// ===================== PWA SETTINGS SHEET =====================
let _psetTab = 'appearance';

function openPwaSettings() {
  renderPwaSettings();
  document.getElementById('settings-overlay').classList.remove('hidden');
}
function closePwaSettings() {
  closeOverlay('settings-overlay');
}

function renderPwaSettings() {
  const body = document.getElementById('settings-body');
  if (!body) return;
  const tabs = [['appearance', 'Appearance'], ['hotbar', 'Hotbar'], ['notes', 'Notes'], ['wallpaper', 'Wallpaper'], ['widget', 'Widgets'], ['about', 'About']];
  let html = `<div class="pset-tabs">` + tabs.map(([id, label]) =>
    `<button class="pset-tab${id === _psetTab ? ' active' : ''}" data-ptab="${id}">${label}</button>`).join('') + `</div>`;
  html += `<div class="pset-panel">`;
  if (_psetTab === 'appearance') html += psetAppearance();
  else if (_psetTab === 'hotbar') html += psetHotbar();
  else if (_psetTab === 'notes') html += psetNotes();
  else if (_psetTab === 'wallpaper') html += psetWallpaper();
  else if (_psetTab === 'widget') html += psetWidget();
  else html += psetAbout();
  html += `</div>`;
  body.innerHTML = html;
  bindPsetEvents();
}

function psetAppearance() {
  const cur = pwaSettings.theme || 'sync';
  const card = (id, name, vars, badge) => `
    <button class="pset-theme${id === cur ? ' active' : ''}" data-settheme="${id}">
      <span class="pset-theme-swatch" style="background:${vars['--bg']};border-color:${vars['--border']}">
        <span class="pset-theme-card" style="background:${vars['--bg-card']}"></span>
        <span class="pset-theme-accent" style="background:${vars['--accent']}"></span>
      </span>
      <span class="pset-theme-name">${escapeHtml(name)}</span>
      ${badge ? `<span class="pset-theme-badge">${badge}</span>` : ''}
      ${id === cur ? '<span class="pset-theme-check">&#10003;</span>' : ''}
    </button>`;
  let grid = card('sync', 'Match desktop', COLOR_THEMES[effectiveTheme()].vars, 'Auto');
  grid += Object.entries(COLOR_THEMES).filter(([, t]) => !t.group).map(([id, t]) => card(id, t.name, t.vars)).join('');
  const popularGrid = Object.entries(COLOR_THEMES).filter(([, t]) => t.group === 'popular').map(([id, t]) => card(id, t.name, t.vars)).join('');
  const uniqueGrid = Object.entries(COLOR_THEMES).filter(([, t]) => t.group === 'unique').map(([id, t]) => card(id, t.name, t.vars)).join('');
  const gs = (typeof pwaSettings.glassStrength === 'number') ? pwaSettings.glassStrength
    : (typeof data.settings?.glassStrength === 'number' ? data.settings.glassStrength : 0.5);
  return `
    <div class="pset-section">
      <h3 class="pset-h3">Theme</h3>
      <p class="pset-hint">This device's web-app theme, kept separate from the desktop. &ldquo;Match desktop&rdquo; follows whatever the desktop app is set to.</p>
      <div class="pset-theme-grid">${grid}</div>
      <h4 class="pset-theme-group">Editor &amp; browser themes</h4>
      <p class="pset-hint">Ports of the most popular VS Code themes and Chrome&rsquo;s Material palettes.</p>
      <div class="pset-theme-grid">${popularGrid}</div>
      <h4 class="pset-theme-group">Signature mixes</h4>
      <p class="pset-hint">Original palettes built on unexpected color pairings: buttons in one hue, links in another.</p>
      <div class="pset-theme-grid">${uniqueGrid}</div>
    </div>
    <div class="pset-section">
      <h3 class="pset-h3">Liquid Glass</h3>
      <p class="pset-hint">Translucency for the Liquid Glass themes — frosted to see-through.</p>
      <div class="pset-slider-row">
        <span>Frosted</span>
        <input type="range" class="pset-slider" id="pset-glass" min="0" max="1" step="0.05" value="${gs}">
        <span>Max</span>
      </div>
    </div>`;
}

function psetHotbar() {
  const printerOn = !!(data.settings && data.settings.printerEnabled);
  const hidden = new Set(pwaSettings.navHidden || []);
  const ids = orderedNavIds().filter(id => id !== 'pc' || pcPanel);
  const iconFor = id => document.querySelector(`.nav-item[data-navid="${id}"] .nav-icon`)?.innerHTML || '';
  const rows = ids.map((id, i) => {
    const shown = !hidden.has(id);
    const note = (id === 'printer' && !printerOn)
      ? `<div class="pset-hb-note">Enable 3D Printer support in the desktop app to show this.</div>` : '';
    return `<div class="pset-hb-row${shown ? '' : ' off'}" data-hbid="${id}">
      <span class="pset-hb-icon">${iconFor(id)}</span>
      <span class="pset-hb-main"><span class="pset-hb-name">${escapeHtml(navLabel(id))}</span>${note}</span>
      <button class="pset-hb-arrow" data-hbmove="up" data-hbid="${id}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">&#9650;</button>
      <button class="pset-hb-arrow" data-hbmove="down" data-hbid="${id}" ${i === ids.length - 1 ? 'disabled' : ''} aria-label="Move down">&#9660;</button>
      <label class="alarm-switch">
        <input type="checkbox" data-hbshow="${id}" ${shown ? 'checked' : ''}>
        <span class="alarm-switch-track"></span>
      </label>
    </div>`;
  }).join('');
  return `<div class="pset-section">
    <h3 class="pset-h3">Bottom bar</h3>
    <p class="pset-hint">Pick which tabs show in the bottom bar and their order. Up to 5 fit — with more, the first 4 stay in the bar and the rest go under More. This device only.</p>
    <div class="pset-hb-list">${rows}</div>
    <button class="btn-secondary-full" id="pset-hb-reset" style="margin-top:12px">Reset to default</button>
  </div>`;
}

function psetNotes() {
  const sortOpts = [['priority', 'Priority'], ['created', 'Newest'], ['created-asc', 'Oldest'], ['due', 'Due date'], ['alpha', 'A–Z'], ['category', 'Category'], ['project', 'Project']];
  const colorOpts = [['category', 'Category'], ['priority', 'Priority'], ['project', 'Project'], ['status', 'Status'], ['due', 'Due date']];
  const sel = (id, opts, val) => `<select class="form-input" id="${id}">` +
    opts.map(([v, l]) => `<option value="${v}"${v === val ? ' selected' : ''}>${l}</option>`).join('') + `</select>`;
  return `<div class="pset-section">
    <h3 class="pset-h3">Default sorting</h3>
    <p class="pset-hint">How the Notes &amp; Board open. You can still change it live from the filter bar &mdash; and that choice is remembered here too.</p>
    <label class="pset-field"><span>Sort by</span>${sel('pset-sort', sortOpts, pwaSettings.noteSortMode || 'priority')}</label>
    <label class="pset-field"><span>Color by</span>${sel('pset-color', colorOpts, pwaSettings.noteColorMode || 'category')}</label>
  </div>`;
}

function psetWallpaper() {
  return `<div class="pset-section">
    <h3 class="pset-h3">Lock Screen Wallpaper</h3>
    <p class="pset-hint">Put a daily-updating picture of your schedule on your iPhone lock screen &mdash; events, assignment due times and work blocks. Generate your private link, copy it, then follow the one-time steps below (~2 min).</p>
    <button class="btn-primary-full" id="pset-wp-gen">Generate my wallpaper link</button>
    <div id="pset-wp-result" class="hidden" style="margin-top:14px">
      <input id="pset-wp-url" class="form-input" readonly style="width:100%;font-family:ui-monospace,monospace;font-size:11px">
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn-primary-full" id="pset-wp-copy" style="flex:1">Copy link</button>
        <button class="btn-secondary-full" id="pset-wp-preview" style="flex:1">Preview today</button>
      </div>
      <ol class="pset-wp-steps">
        <li>Open <b>Shortcuts</b> &rarr; <b>Automation</b> tab &rarr; <b>+</b> &rarr; <b>Create Personal Automation</b>.</li>
        <li>Choose <b>Time of Day</b> &rarr; e.g. <b>6:00 AM</b>, <b>Daily</b> &rarr; Next.</li>
        <li>Add action <b>Get Contents of URL</b> &rarr; tap the URL field and <b>Paste</b> your link.</li>
        <li>Add action <b>Set Wallpaper</b> &rarr; select <b>both Lock Screen and Home Screen</b> (Lock Screen alone makes iOS regenerate a <b>blurred</b> home screen every run), turn <b>off &ldquo;Show Preview&rdquo;</b>.</li>
        <li>Tap Next &rarr; turn <b>off &ldquo;Ask Before Running&rdquo;</b> &rarr; <b>Done</b>.</li>
      </ol>
      <p class="pset-hint" style="margin-top:8px">Tip: add another automation at noon to refresh midday. If Set Wallpaper ever doesn't apply (an iOS quirk), add a 2-second <b>Wait</b> then a second <b>Set Wallpaper</b>.</p>
    </div>
  </div>`;
}

// Values for the Shortcuts-widget guide's copy rows. The two URLs carry the user's API
// token, so they're filled in after getApiToken() resolves.
const _widgetCopy = {
  title: 'Title?',
  desc: 'Description? (type skip for none)',
  projectNames: 'projectNames',
  project: 'Project?',
  priority: 'Priority?',
  categoryNames: 'categoryNames',
  category: 'Category?',
  due: 'Due? e.g. friday, tomorrow, Apr 20, or skip',
  posted: 'Posted ✓',
  k_title: 'title', k_description: 'description', k_projectName: 'projectName',
  k_priority: 'priority', k_categoryName: 'categoryName', k_dueDate: 'dueDate',
};

function wcopy(id, shown) {
  return `<button type="button" class="pset-copy" data-copyid="${id}">
    <span class="pset-copy-val" id="pset-copy-${id}">${escapeHtml(shown != null ? shown : (_widgetCopy[id] || 'Loading…'))}</span>
    <span class="pset-copy-btn">Copy</span></button>`;
}

function psetWidget() {
  const keyRow = (id, from) => `<div class="pset-copy-key">${wcopy(id)}<span class="pset-copy-from">&larr; ${from}</span></div>`;
  return `<div class="pset-section">
    <h3 class="pset-h3">Claude connector</h3>
    <p class="pset-hint">Use the Claude app to see and change your board just by asking: &ldquo;move my thermo lab to Thursday at 3&rdquo;, &ldquo;what&rsquo;s due this week?&rdquo;, &ldquo;mark the PCB order done&rdquo;. It runs on your Claude plan, not API credits. In claude.ai open <b>Settings &rarr; Connectors &rarr; Add custom connector</b>, name it <b>EngOrg</b>, and paste this link. It then works in the Claude phone app too. Turn EngOrg on in a chat&rsquo;s <b>+</b> menu.</p>
    <button class="btn-primary-full" id="pset-mcp-link" style="margin-top:8px">Copy connector link</button>
    <p class="pset-hint" style="margin-top:8px">The link is private: anyone with it can read and change your notes and calendar.</p>
  </div>
  <div class="pset-section">
    <h3 class="pset-h3">Quick Note widget</h3>
    <p class="pset-hint">A sticky note on your iPhone home screen. Tap it and it asks for each part of the note in pop-ups (title, description, project, priority, category, due date), posts it, and drops you back on the home screen. Two parts, about 10 minutes in total. Tap any grey box to copy it.</p>
  </div>
  <div class="pset-section">
    <h3 class="pset-h3">Part 1 &middot; Build the New Note shortcut</h3>
    <ol class="pset-wp-steps pset-guide">
      <li>Open <b>Shortcuts</b>, tap <b>+</b>, and rename the new shortcut <b>New Note</b>.</li>
      <li>Add <b>Ask for Input</b> and set its prompt to:${wcopy('title')}</li>
      <li>Add another <b>Ask for Input</b>. Prompt:${wcopy('desc')}</li>
      <li>Add <b>Get Contents of URL</b> and paste this as the URL. It fetches your projects and categories:${wcopy('listUrl')}</li>
      <li>Add <b>Get Dictionary Value</b>. Key:${wcopy('projectNames')}</li>
      <li>Add <b>Choose from List</b>. Tap <b>Show More</b> and set Prompt to:${wcopy('project')}</li>
      <li>Add <b>List</b> and change its items to <b>High</b>, <b>Medium</b> and <b>Low</b>. Then add <b>Choose from List</b> with prompt:${wcopy('priority')}</li>
      <li>Add <b>Get Dictionary Value</b> with key:${wcopy('categoryNames')}Then tap its <b>Dictionary</b> field and pick <b>Contents of URL</b> (from step 4).</li>
      <li>Add <b>Text</b>. Type <b>None</b>, start a new line, then insert the <b>Dictionary Value</b> from step 8 (tap it in the bar above the keyboard).</li>
      <li>Add <b>Split Text</b> (leave it on New Lines). Then add <b>Choose from List</b> with prompt:${wcopy('category')}</li>
      <li>Add <b>Ask for Input</b>. Prompt:${wcopy('due')}</li>
      <li>Add <b>Get Contents of URL</b> and paste:${wcopy('addUrl')}Tap <b>Show More</b>: set Method to <b>POST</b> and Request Body to <b>JSON</b>. Add six <b>Text</b> fields with these keys. For each value, tap <b>Select Variable</b> and then tap the action it comes from:
        <div class="pset-keys">
          ${keyRow('k_title', 'Title (step 2)')}
          ${keyRow('k_description', 'Description (step 3)')}
          ${keyRow('k_projectName', 'Project (step 6)')}
          ${keyRow('k_priority', 'Priority (step 7)')}
          ${keyRow('k_categoryName', 'Category (step 10)')}
          ${keyRow('k_dueDate', 'Due (step 11)')}
        </div></li>
      <li>Optional: add <b>Show Notification</b> with text:${wcopy('posted')}</li>
      <li>Add <b>Go to Home Screen</b> as the last action, so you land back on your home screen after posting. Tap <b>Done</b>.</li>
    </ol>
    <p class="pset-hint" style="margin-top:8px">Keep the name exactly <b>New Note</b>: that&rsquo;s what the sticky note runs. The two links contain your private token: anyone with them can add notes to your board.</p>
  </div>
  <div class="pset-section">
    <h3 class="pset-h3">Part 2 &middot; Add the sticky note</h3>
    <ol class="pset-wp-steps">
      <li>Install <b>Scriptable</b> from the App Store.</li>
      <li>Tap the code box below to copy it. In Scriptable tap <b>+</b>, paste, and name it <b>Quick Note</b>.</li>
      <li>Tap <b>Copy widget token</b>, then run <b>Quick Note</b> once in Scriptable (tap it). It picks the token up from your clipboard; tap <b>Connect</b>, then swipe the note away. This lets the widget show your categories.</li>
      <li>Long-press your home screen &rarr; <b>+</b> &rarr; <b>Scriptable</b> &rarr; add a medium or large widget. Long-press it &rarr; <b>Edit Widget</b> &rarr; Script: <b>Quick Note</b>. Optional Parameter: <b>yellow</b>, <b>green</b>, <b>blue</b>, <b>red</b>, <b>purple</b> or <b>orange</b>.</li>
      <li>Tap the sticky note: it runs <b>New Note</b>, and you&rsquo;re back on the home screen once it posts.</li>
    </ol>
    ${scriptCodeBox('quick-note.js', 'Quick Note')}
    <button class="btn-primary-full" id="pset-widget-token" style="margin-top:12px">Copy widget token</button>
    <p class="pset-hint" style="margin-top:8px">The token is private: anyone with it can add notes to your board. Keep it to your own devices.</p>
  </div>
  <div class="pset-section">
    <h3 class="pset-h3">Due Today wall</h3>
    <p class="pset-hint">A corkboard of sticky notes for what&rsquo;s due today. Once today&rsquo;s are all done, it switches to tomorrow&rsquo;s. Tap a note to open it. Notes need a due date to show up.</p>
    <ol class="pset-wp-steps">
      <li>Tap the code box below to copy it. In Scriptable tap <b>+</b>, paste, and name it <b>Due Today</b>.</li>
      <li>Tap <b>Copy calendar link</b>, then run <b>Due Today</b> once in Scriptable. It picks the link up from your clipboard; tap <b>Connect</b>.</li>
      <li>Long-press your home screen &rarr; <b>+</b> &rarr; <b>Scriptable</b> &rarr; add a <b>large</b> (6 notes) or <b>medium</b> (3 notes) widget. Long-press it &rarr; <b>Edit Widget</b> &rarr; Script: <b>Due Today</b>.</li>
    </ol>
    ${scriptCodeBox('due-today.js', 'Due Today')}
    <button class="btn-primary-full" id="pset-due-token" style="margin-top:12px">Copy calendar link</button>
    <p class="pset-hint" style="margin-top:8px">Opening a note from the widget goes through Safari, so sign in there once.</p>
  </div>`;
}

function scriptCodeBox(file, label) {
  return `<div class="pset-code" data-script="${file}" role="button" tabindex="0" aria-label="Copy the ${label} script">
      <div class="pset-code-head"><span>${file}</span><span class="pset-code-hint">Tap to copy</span></div>
      <pre class="pset-code-body">Loading script…</pre>
    </div>`;
}

const _scriptableSrc = {};
async function loadScriptableSrc(file) {
  if (_scriptableSrc[file]) return _scriptableSrc[file];
  const r = await fetch('/scriptable/' + file, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const t = await r.text();
  // The hosting catch-all rewrite answers a missing file with index.html — don't show that.
  if (!t.includes('icon-glyph')) throw new Error('not deployed');
  return (_scriptableSrc[file] = t);
}

// Same calendar token the subscribed calendar and lock-screen wallpaper use.
async function getCalendarFeedLink() {
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch('https://generatecalendartoken-sf7sdunyuq-uc.a.run.app', { headers: { Authorization: `Bearer ${idToken}` } });
  if (!r.ok) throw new Error('token request failed');
  const { token } = await r.json();
  if (!token) throw new Error('no token');
  return `https://calendarfeed-sf7sdunyuq-uc.a.run.app?token=${token}`;
}

// iOS only allows clipboard writes inside the tap itself, so async content goes in as a
// ClipboardItem promise (Safari resolves it after the gesture); writeText is the fallback.
async function copyAsync(btn, label, getText) {
  const done = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = label; }, 2000); };
  btn.disabled = true;
  try {
    const textP = Promise.resolve().then(getText);
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': textP.then(t => { if (!t) throw new Error('empty'); return new Blob([t], { type: 'text/plain' }); })
      })]);
    } else {
      await navigator.clipboard.writeText(await textP);
    }
    done('Copied!');
  } catch (e) {
    done('Error — tap to retry');
  }
  btn.disabled = false;
}

function psetAbout() {
  const email = auth.currentUser?.email || '';
  // Android app only: window.AndroidHome is mobile-ink's HomeBridge.
  const home = window.AndroidHome ? `<div class="pset-section">
    <h3 class="pset-h3">Home screen</h3>
    <p class="pset-hint">Opens on your calendar, with the tab on the right edge for your other apps. To add a site, use Add to Home screen in Chrome and it shows at the top of that list.</p>
    <button class="btn-secondary-full" id="pset-home">${window.AndroidHome.isDefault() ? 'Change home screen' : 'Use as home screen'}</button>
  </div>` : '';
  return `<div class="pset-section">
    <h3 class="pset-h3">About these settings</h3>
    <p class="pset-hint">These preferences apply only to the EngOrg web app and are kept separate from the desktop app. Your theme, hotbar and note defaults sync across your own phones, tablets and browsers &mdash; but never change the desktop.</p>
    <p class="pset-hint">Food data: <a href="https://www.opennutrition.app" target="_blank" rel="noopener">OpenNutrition</a> (ODbL), USDA FoodData Central, <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> and NYC Health MenuStat.</p>
  </div>
  ${home}
  <div class="pset-section">
    <h3 class="pset-h3">Account</h3>
    ${email ? `<div class="pset-acct">${escapeHtml(email)}</div>` : ''}
    <button class="btn-danger-full" id="pset-signout" style="margin-top:10px">Sign out</button>
  </div>`;
}

function moveNav(id, dir) {
  const ids = orderedNavIds();
  const i = ids.indexOf(id);
  if (i < 0) return;
  const j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  savePwaSettings({ navOrder: ids });
  renderPwaSettings();
}

function bindPsetEvents() {
  const body = document.getElementById('settings-body');
  if (!body) return;

  body.querySelectorAll('.pset-tab').forEach(btn =>
    btn.addEventListener('click', () => { _psetTab = btn.dataset.ptab; renderPwaSettings(); }));

  // Theme cards
  body.querySelectorAll('[data-settheme]').forEach(btn =>
    btn.addEventListener('click', () => { savePwaSettings({ theme: btn.dataset.settheme }); renderPwaSettings(); }));

  // Glass slider — apply live on input, persist on release.
  const glass = body.querySelector('#pset-glass');
  if (glass) {
    glass.addEventListener('input', e => {
      pwaSettings.glassStrength = parseFloat(e.target.value);
      applyGlassStrength();
    });
    glass.addEventListener('change', e => savePwaSettings({ glassStrength: parseFloat(e.target.value) }));
  }

  // Hotbar move + show/hide + reset
  body.querySelectorAll('[data-hbmove]').forEach(btn =>
    btn.addEventListener('click', () => { if (!btn.disabled) moveNav(btn.dataset.hbid, btn.dataset.hbmove === 'up' ? -1 : 1); }));
  body.querySelectorAll('[data-hbshow]').forEach(cb =>
    cb.addEventListener('change', () => {
      const id = cb.dataset.hbshow;
      const hidden = new Set(pwaSettings.navHidden || []);
      if (cb.checked) hidden.delete(id); else hidden.add(id);
      savePwaSettings({ navHidden: [...hidden] });
      renderPwaSettings();
    }));
  const reset = body.querySelector('#pset-hb-reset');
  if (reset) reset.addEventListener('click', () => { savePwaSettings({ navOrder: [], navHidden: [] }); renderPwaSettings(); });

  // Android app: the system screen that picks the home app
  const homeBtn = body.querySelector('#pset-home');
  if (homeBtn) homeBtn.addEventListener('click', () => window.AndroidHome.openSettings());

  // Note defaults
  const sortSel = body.querySelector('#pset-sort');
  if (sortSel) sortSel.addEventListener('change', e => {
    noteSortMode = e.target.value; savePwaSettings({ noteSortMode: e.target.value }, { apply: false }); syncFilterBarSelects(); render();
  });
  const colorSel = body.querySelector('#pset-color');
  if (colorSel) colorSel.addEventListener('change', e => {
    noteColorMode = e.target.value; savePwaSettings({ noteColorMode: e.target.value }, { apply: false }); syncFilterBarSelects(); render();
  });

  // Lock-screen wallpaper — generate the schedule-image link (same token as the calendar),
  // copy it, and preview it, all on the phone.
  const wpGen = body.querySelector('#pset-wp-gen');
  if (wpGen) wpGen.addEventListener('click', async () => {
    if (!auth.currentUser) { wpGen.textContent = 'Sign in first'; return; }
    const res = document.getElementById('pset-wp-result');
    const urlInput = document.getElementById('pset-wp-url');
    const orig = wpGen.textContent;
    wpGen.disabled = true; wpGen.textContent = 'Generating…';
    try {
      const idToken = await auth.currentUser.getIdToken();
      const r = await fetch('https://generatecalendartoken-sf7sdunyuq-uc.a.run.app', { headers: { Authorization: `Bearer ${idToken}` } });
      if (!r.ok) throw new Error('token request failed');
      const { token } = await r.json();
      urlInput.value = `https://us-central1-assistant-taskboard.cloudfunctions.net/scheduleImage?token=${token}`;
      res.classList.remove('hidden');
      wpGen.textContent = 'Regenerate link';
    } catch (e) {
      wpGen.textContent = 'Error — tap to retry';
      setTimeout(() => { wpGen.textContent = orig; }, 2500);
    }
    wpGen.disabled = false;
  });
  const wpCopy = body.querySelector('#pset-wp-copy');
  if (wpCopy) wpCopy.addEventListener('click', async () => {
    const input = document.getElementById('pset-wp-url');
    try { await navigator.clipboard.writeText(input.value); }
    catch (e) { input.focus(); input.select(); try { document.execCommand('copy'); } catch (_) {} }
    wpCopy.textContent = 'Copied!';
    setTimeout(() => { wpCopy.textContent = 'Copy link'; }, 1800);
  });
  const wpPrev = body.querySelector('#pset-wp-preview');
  if (wpPrev) wpPrev.addEventListener('click', () => {
    const v = document.getElementById('pset-wp-url').value;
    if (v) window.open(v, '_blank');
  });

  // Shortcuts-widget guide: fill the token URLs, then tap any grey box to copy it.
  if (body.querySelector('.pset-guide')) {
    const setUrl = (id, val) => {
      _widgetCopy[id] = val;
      const el = document.getElementById('pset-copy-' + id);
      if (el) el.textContent = val;
    };
    if (_widgetCopy.listUrl) {
      setUrl('listUrl', _widgetCopy.listUrl); setUrl('addUrl', _widgetCopy.addUrl);
    } else if (!auth.currentUser) {
      setUrl('listUrl', ''); setUrl('addUrl', '');
      document.getElementById('pset-copy-listUrl').textContent = 'Sign in first';
      document.getElementById('pset-copy-addUrl').textContent = 'Sign in first';
    } else {
      getApiToken().then(token => {
        if (!token) throw new Error('no token');
        setUrl('listUrl', `${location.origin}/api/listProjects?token=${token}`);
        setUrl('addUrl', `${location.origin}/api/addNote?token=${token}`);
      }).catch(() => {
        document.getElementById('pset-copy-listUrl').textContent = 'Couldn’t get your token. Reopen this tab.';
        document.getElementById('pset-copy-addUrl').textContent = 'Couldn’t get your token. Reopen this tab.';
      });
    }
    body.querySelectorAll('[data-copyid]').forEach(btn => btn.addEventListener('click', async () => {
      const text = _widgetCopy[btn.dataset.copyid];
      if (!text) return;
      try { await navigator.clipboard.writeText(text); }
      catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (_) {}
        ta.remove();
      }
      const label = btn.querySelector('.pset-copy-btn');
      label.textContent = 'Copied!';
      btn.classList.add('copied');
      setTimeout(() => { label.textContent = 'Copy'; btn.classList.remove('copied'); }, 1600);
    }));
  }

  // Claude connector (functions/mcp.js) — mirrors desktop Settings → Integrations
  const mcpBtn = body.querySelector('#pset-mcp-link');
  if (mcpBtn) mcpBtn.addEventListener('click', () => {
    if (!auth.currentUser) { mcpBtn.textContent = 'Sign in first'; return; }
    copyAsync(mcpBtn, 'Copy connector link', async () => {
      const token = await getApiToken();
      return token ? `https://us-central1-assistant-taskboard.cloudfunctions.net/mcp?token=${token}` : '';
    });
  });

  // Quick Note widget (Scriptable)
  const wTok = body.querySelector('#pset-widget-token');
  if (wTok) wTok.addEventListener('click', () => {
    if (!auth.currentUser) { wTok.textContent = 'Sign in first'; return; }
    copyAsync(wTok, 'Copy widget token', getApiToken);
  });
  const dueTok = body.querySelector('#pset-due-token');
  if (dueTok) dueTok.addEventListener('click', () => {
    if (!auth.currentUser) { dueTok.textContent = 'Sign in first'; return; }
    copyAsync(dueTok, 'Copy calendar link', getCalendarFeedLink);
  });

  // Scriptable code boxes: load each script, then tap the box to copy it.
  body.querySelectorAll('.pset-code[data-script]').forEach(box => {
    const file = box.dataset.script;
    const codeBody = box.querySelector('.pset-code-body');
    const hint = box.querySelector('.pset-code-hint');
    loadScriptableSrc(file)
      .then(t => { codeBody.textContent = t; })
      .catch(() => { codeBody.textContent = 'Couldn’t load the script. Check your connection and reopen this tab.'; });
    // Text is already loaded, so the copy runs inside the tap (iOS requires that).
    box.addEventListener('click', async () => {
      const src = _scriptableSrc[file];
      if (!src) return;
      try { await navigator.clipboard.writeText(src); }
      catch (e) {
        const sel = window.getSelection(), range = document.createRange();
        range.selectNodeContents(codeBody); sel.removeAllRanges(); sel.addRange(range);
        try { document.execCommand('copy'); } catch (_) {}
        sel.removeAllRanges();
      }
      hint.textContent = 'Copied!';
      box.classList.add('copied');
      setTimeout(() => { hint.textContent = 'Tap to copy'; box.classList.remove('copied'); }, 1800);
    });
  });

  // Account
  const signout = body.querySelector('#pset-signout');
  if (signout) signout.addEventListener('click', async () => { closePwaSettings(); await auth.signOut(); });
}

document.getElementById('btn-settings').addEventListener('click', openPwaSettings);
document.getElementById('btn-close-settings').addEventListener('click', closePwaSettings);

// ===================== TIMERS VIEW =====================

function formatCountdown(seconds) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function formatDurationLabel(seconds) {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (seconds >= 60) return `${Math.round(seconds / 60)}m`;
  return `${seconds}s`;
}

const PWA_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PWA_WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function renderTimers() {
  let html = '<div class="timers-page">';

  html += `<div class="timers-tabs">
    ${[['timers', '⏱ Timers'], ['alarms', '⏰ Alarms'], ['stopwatch', '⏲ Stopwatch']]
      .map(([id, label]) => `<button class="timers-tab-btn ${timerTab === id ? 'active' : ''}" data-ttab="${id}">${label}</button>`)
      .join('')}
  </div>`;

  if (timerTab === 'timers')         html += renderTimersPane();
  else if (timerTab === 'alarms')    html += renderAlarmsPane();
  else if (timerTab === 'stopwatch') html += renderStopwatchPane();

  html += '</div>';
  return html;
}

function renderTimersPane() {
  const isPushGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const isStandalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  let html = '';

  if (!isPushGranted) {
    html += `<div class="timer-push-banner">
      <div class="timer-push-text">${isStandalone
        ? 'Enable notifications to get alerted when timers finish and when assignments are due within 6 hours.'
        : 'Add this app to your Home Screen first, then enable notifications for timer alerts.'}</div>
      ${isStandalone
        ? '<button class="timer-push-btn" id="btn-enable-push">Enable Notifications</button>'
        : `<a href="/shortcuts-setup" class="timer-push-btn">How to Install</a>`}
    </div>`;
  }

  html += `<div class="timer-create-card">
    <h2 class="timer-create-title">New Timer</h2>
    <input type="text" id="timer-label-input" class="form-input" placeholder="Label (optional)" maxlength="100">
    <div class="timer-duration-row">
      <input type="number" id="timer-minutes" class="form-input timer-num-input" placeholder="Min" min="0" max="1440">
      <span class="timer-sep">:</span>
      <input type="number" id="timer-seconds" class="form-input timer-num-input" placeholder="Sec" min="0" max="59">
    </div>
    <div class="timer-presets">
      ${[5, 10, 15, 30].map(m => `<button class="timer-preset-btn" data-minutes="${m}">${m}m</button>`).join('')}
      ${[1, 2].map(h => `<button class="timer-preset-btn" data-minutes="${h * 60}">${h}h</button>`).join('')}
    </div>
    <label class="timer-repeat-toggle"><input type="checkbox" id="timer-repeat"> &#128257; Repeat</label>
    <button class="btn-primary-full" id="btn-start-timer">Start Timer</button>
  </div>`;

  if (timers.active.length > 0) {
    html += '<div class="timer-section-title">Active</div>';
    for (const t of timers.active) {
      const secondsLeft = t.expiresAt ? Math.max(0, Math.round((t.expiresAt - Date.now()) / 1000)) : 0;
      html += `<div class="timer-card timer-card-active" data-timer-id="${t.id}">
        <div class="timer-card-label">${escapeHtml(t.label)}${t.repeat ? ' &#128257;' : ''}</div>
        <div class="timer-countdown" data-expires="${t.expiresAt?.getTime?.() || 0}">${formatCountdown(secondsLeft)}</div>
        <div class="timer-card-meta">${formatDurationLabel(t.durationSeconds)}</div>
        <button class="timer-cancel-btn" data-id="${t.id}">Cancel</button>
      </div>`;
    }
  } else {
    html += `<div class="empty-state">
      <div class="empty-icon">&#9201;</div>
      <div class="empty-text">No active timers.<br>Start one above or say<br><strong>"Hey Siri, Quick Timer"</strong></div>
    </div>`;
  }

  return html;
}

function renderAlarmsPane() {
  // Food's own reminders are set on the Food tab (food-pages.js).
  const alarms = getPwaAlarms().filter(a => !FoodCore.isFoodAlarm(a)), foodOnes = getPwaAlarms().length - alarms.length;
  let html = '';

  const editing = editingAlarmId && alarms.find(a => a.id === editingAlarmId);
  if (!editing) editingAlarmId = null;
  const draftTime = editing ? editing.time : '08:00';
  const draftLabel = editing ? (editing.label || '') : '';

  html += `<div class="timer-create-card">
    <h2 class="timer-create-title">${editing ? 'Edit Alarm' : 'New Alarm'}</h2>
    <input type="time" id="alarm-time" class="form-input alarm-time-input" value="${draftTime}">
    <input type="text" id="alarm-label" class="form-input" placeholder="Label (optional)" maxlength="100" value="${escapeHtml(draftLabel)}">
    <div class="alarm-day-pills">
      ${PWA_WEEKDAY_INITIALS.map((d, i) => `<button class="alarm-day-pill ${alarmDayDraft.includes(i) ? 'active' : ''}" data-day="${i}">${d}</button>`).join('')}
    </div>
    <div class="timer-presets">
      <button class="alarm-preset" data-preset="daily">Every day</button>
      <button class="alarm-preset" data-preset="weekdays">Weekdays</button>
      <button class="alarm-preset" data-preset="weekends">Weekends</button>
      <button class="alarm-preset" data-preset="once">Once</button>
    </div>
    <button class="btn-primary-full" id="alarm-save-btn">${editing ? 'Save Alarm' : '+ Add Alarm'}</button>
    ${editing ? '<button class="btn-secondary-full" id="alarm-cancel-edit">Cancel</button>' : ''}
  </div>`;

  if (alarms.length > 0) {
    const sorted = [...alarms].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    html += '<div class="timer-section-title">Alarms</div>';
    for (const a of sorted) {
      const next = pwaNextAlarm(a);
      html += `<div class="alarm-row ${a.enabled ? '' : 'alarm-row-off'}" data-id="${a.id}">
        <div class="alarm-time">${pwaFmt12(a.time)}</div>
        <div class="alarm-info">
          <div class="alarm-label">${escapeHtml(a.label || 'Alarm')}</div>
          <div class="alarm-meta"><span>${pwaDaysSummary(a.days)}</span>${a.enabled && next ? `<span class="alarm-next"> &middot; ${pwaFmtNext(next)}</span>` : ''}</div>
        </div>
        <label class="alarm-switch"><input type="checkbox" class="alarm-toggle" data-id="${a.id}" ${a.enabled ? 'checked' : ''}><span class="alarm-switch-track"></span></label>
        <button class="alarm-act alarm-edit" data-id="${a.id}">&#9998;</button>
        <button class="alarm-act alarm-delete" data-id="${a.id}">&#128465;</button>
      </div>`;
    }
  } else {
    html += `<div class="empty-state">
      <div class="empty-icon">&#9200;</div>
      <div class="empty-text">No alarms yet.<br>Set a time above and add one.</div>
    </div>`;
  }
  if (foodOnes) html += `<p class="pset-hint" style="text-align:center;margin-top:12px">${foodOnes} food reminder${foodOnes === 1 ? '' : 's'}: Food tab, under Reminders.</p>`;

  return html;
}

function renderStopwatchPane() {
  const running = stopwatch.running;
  const hasTime = swElapsed() > 0 || running;
  let html = `<div class="stopwatch-panel">
    <div class="sw-display" id="sw-display">${fmtStopwatch(swElapsed())}</div>
    <div class="sw-controls">
      <button class="sw-btn ${running ? 'sw-stop' : 'sw-start'}" id="sw-toggle">${running ? '⏸ Stop' : '▶ Start'}</button>
      <button class="sw-btn sw-lap" id="sw-lap" ${running ? '' : 'disabled'}>⚐ Lap</button>
      <button class="sw-btn sw-reset" id="sw-reset" ${hasTime ? '' : 'disabled'}>↺ Reset</button>
    </div>`;
  if (stopwatch.laps.length > 0) {
    html += '<div class="sw-laps">';
    let prev = 0;
    stopwatch.laps.forEach((total, i) => {
      const split = total - prev; prev = total;
      html += `<div class="sw-lap-row"><span class="sw-lap-num">Lap ${i + 1}</span><span class="sw-lap-split">${fmtStopwatch(split)}</span><span class="sw-lap-total">${fmtStopwatch(total)}</span></div>`;
    });
    html += '</div>';
  }
  html += '</div>';
  return html;
}

function startTimerCountdown() {
  if (timerCountdownInterval) clearInterval(timerCountdownInterval);
  timerCountdownInterval = setInterval(() => {
    document.querySelectorAll('.timer-countdown[data-expires]').forEach(el => {
      const expiresAt = parseInt(el.dataset.expires);
      const secondsLeft = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
      el.textContent = formatCountdown(secondsLeft);
      if (secondsLeft === 0) el.closest('.timer-card')?.classList.add('timer-card-expired');
    });
  }, 1000);
}

async function pwaStartTimer(label, totalSeconds, repeat) {
  const apiToken = await getApiToken();
  const r = await fetch('/api/startTimer', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + apiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ label, duration: `${totalSeconds} seconds`, repeat: !!repeat })
  });
  const result = await r.json();
  if (!result.success) throw new Error(result.error || 'Failed');
}

function bindTimerEvents() {
  document.querySelectorAll('.timers-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => { timerTab = btn.dataset.ttab; render(); });
  });

  if (timerTab === 'timers')    bindTimersPaneEvents();
  else if (timerTab === 'alarms')    bindAlarmEvents();
  else if (timerTab === 'stopwatch') { bindStopwatchEvents(); swTick(); }
}

function bindTimersPaneEvents() {
  document.querySelectorAll('.timer-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mins = parseInt(btn.dataset.minutes);
      document.getElementById('timer-minutes').value = mins;
      document.getElementById('timer-seconds').value = 0;
    });
  });

  document.getElementById('btn-enable-push')?.addEventListener('click', async () => {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await subscribeToPush(auth.currentUser.uid);
      render();
    }
  });

  document.getElementById('btn-start-timer')?.addEventListener('click', async () => {
    const label = (document.getElementById('timer-label-input').value.trim()) || 'Timer';
    const mins = parseInt(document.getElementById('timer-minutes').value) || 0;
    const secs = parseInt(document.getElementById('timer-seconds').value) || 0;
    const repeat = document.getElementById('timer-repeat')?.checked || false;
    const totalSeconds = mins * 60 + secs;

    if (totalSeconds < 5) { alert('Please set a duration of at least 5 seconds.'); return; }

    const btn = document.getElementById('btn-start-timer');
    btn.disabled = true; btn.textContent = 'Starting…';

    try {
      await pwaStartTimer(label, totalSeconds, repeat);
      document.getElementById('timer-label-input').value = '';
      document.getElementById('timer-minutes').value = '';
      document.getElementById('timer-seconds').value = '';
      document.getElementById('timer-repeat').checked = false;
    } catch (err) {
      alert('Could not start timer: ' + err.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Start Timer';
    }
  });

  document.querySelector('.timers-page')?.addEventListener('click', async e => {
    const cancelBtn = e.target.closest('.timer-cancel-btn');
    if (!cancelBtn) return;
    const timerId = cancelBtn.dataset.id;
    cancelBtn.disabled = true; cancelBtn.textContent = 'Cancelling…';
    try {
      const apiToken = await getApiToken();
      await fetch('/api/cancelTimer', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + apiToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ timerId })
      });
    } catch (err) {
      cancelBtn.disabled = false; cancelBtn.textContent = 'Cancel';
    }
  });
}

// ── PWA Alarms ──────────────────────────────────────────────────
function getPwaAlarms() {
  if (!Array.isArray(data.settings.alarms)) data.settings.alarms = [];
  return data.settings.alarms;
}
async function savePwaAlarms() {
  const { _updatedAt, _source, ...rest } = data.settings;
  await saveCollection('settings', rest);
}

function bindAlarmEvents() {
  document.querySelectorAll('.alarm-day-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const d = parseInt(btn.dataset.day);
      if (alarmDayDraft.includes(d)) alarmDayDraft = alarmDayDraft.filter(x => x !== d);
      else alarmDayDraft = [...alarmDayDraft, d].sort();
      btn.classList.toggle('active');
    });
  });

  document.querySelectorAll('.alarm-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      if (p === 'daily')         alarmDayDraft = [0, 1, 2, 3, 4, 5, 6];
      else if (p === 'weekdays') alarmDayDraft = [1, 2, 3, 4, 5];
      else if (p === 'weekends') alarmDayDraft = [0, 6];
      else                       alarmDayDraft = [];
      document.querySelectorAll('.alarm-day-pill').forEach(pill => {
        pill.classList.toggle('active', alarmDayDraft.includes(parseInt(pill.dataset.day)));
      });
    });
  });

  document.getElementById('alarm-save-btn')?.addEventListener('click', async () => {
    const time = document.getElementById('alarm-time').value;
    if (!time) { alert('Please pick a time.'); return; }
    const label = document.getElementById('alarm-label').value.trim() || 'Alarm';
    const days = [...alarmDayDraft];
    const list = getPwaAlarms();
    if (editingAlarmId) {
      const a = list.find(x => x.id === editingAlarmId);
      if (a) Object.assign(a, { time, label, days, enabled: true, lastFired: null });
      editingAlarmId = null;
    } else {
      list.push({ id: 'alarm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), label, time, days, enabled: true, lastFired: null, createdAt: new Date().toISOString() });
    }
    alarmDayDraft = [];
    await savePwaAlarms();
    render();
  });

  document.getElementById('alarm-cancel-edit')?.addEventListener('click', () => {
    editingAlarmId = null; alarmDayDraft = []; render();
  });

  document.querySelectorAll('.alarm-toggle').forEach(cb => {
    cb.addEventListener('change', async () => {
      const a = getPwaAlarms().find(x => x.id === cb.dataset.id);
      if (a) { a.enabled = cb.checked; if (cb.checked) a.lastFired = null; }
      await savePwaAlarms();
      render();
    });
  });

  document.querySelectorAll('.alarm-edit').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = getPwaAlarms().find(x => x.id === btn.dataset.id);
      if (!a) return;
      editingAlarmId = a.id;
      alarmDayDraft = Array.isArray(a.days) ? [...a.days] : [];
      render();
    });
  });

  document.querySelectorAll('.alarm-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this alarm?')) return;
      if (editingAlarmId === btn.dataset.id) editingAlarmId = null;
      data.settings.alarms = getPwaAlarms().filter(x => x.id !== btn.dataset.id);
      await savePwaAlarms();
      render();
    });
  });
}

function pwaNextAlarm(a) {
  if (!a || !a.enabled || !a.time) return null;
  const [h, m] = a.time.split(':').map(Number);
  const now = new Date();
  const recurring = Array.isArray(a.days) && a.days.length > 0;
  for (let i = 0; i < 8; i++) {
    const d = new Date(now); d.setDate(now.getDate() + i); d.setHours(h, m, 0, 0);
    if (d <= now) continue;
    if (!recurring) return d;
    if (a.days.includes(d.getDay())) return d;
  }
  return null;
}
function pwaDaysSummary(days) {
  if (!Array.isArray(days) || days.length === 0) return 'Once';
  const set = [...days].sort();
  if (set.length === 7) return 'Every day';
  if (set.length === 5 && [1, 2, 3, 4, 5].every(d => set.includes(d))) return 'Weekdays';
  if (set.length === 2 && set.includes(0) && set.includes(6)) return 'Weekends';
  return set.map(d => PWA_WEEKDAYS[d]).join(', ');
}
function pwaFmt12(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`;
}
function pwaFmtNext(d) {
  const diff = d - Date.now();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'in <1 min';
  if (mins < 60) return `in ${mins} min`;
  if (d.toDateString() === new Date().toDateString()) {
    const hrs = Math.floor(mins / 60), rem = mins % 60;
    return `in ${hrs}h${rem ? ' ' + rem + 'm' : ''}`;
  }
  const wd = d.toLocaleDateString(undefined, { weekday: 'short' });
  const tm = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${wd} ${tm}`;
}

// ── PWA Stopwatch ───────────────────────────────────────────────
function swElapsed() {
  return stopwatch.accumulated + (stopwatch.running ? Date.now() - stopwatch.startTs : 0);
}
function fmtStopwatch(ms) {
  const cs = Math.floor((ms % 1000) / 10);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600), m = Math.floor((totalSec % 3600) / 60), s = totalSec % 60;
  const base = h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${base}.${String(cs).padStart(2, '0')}`;
}
function swTick() {
  const el = document.getElementById('sw-display');
  if (el) el.textContent = fmtStopwatch(swElapsed());
}
function bindStopwatchEvents() {
  document.getElementById('sw-toggle')?.addEventListener('click', () => {
    if (stopwatch.running) {
      stopwatch.accumulated = swElapsed();
      stopwatch.running = false;
      if (swInterval) { clearInterval(swInterval); swInterval = null; }
    } else {
      stopwatch.startTs = Date.now();
      stopwatch.running = true;
      if (!swInterval) swInterval = setInterval(swTick, 50);
    }
    render();
  });
  document.getElementById('sw-lap')?.addEventListener('click', () => {
    if (!stopwatch.running) return;
    stopwatch.laps.push(swElapsed());
    render();
  });
  document.getElementById('sw-reset')?.addEventListener('click', () => {
    stopwatch = { running: false, startTs: 0, accumulated: 0, laps: [] };
    if (swInterval) { clearInterval(swInterval); swInterval = null; }
    render();
  });
  if (stopwatch.running && !swInterval) swInterval = setInterval(swTick, 50);
}

// ── PWA always-on watcher: timer repeat + alarm firing ──────────
function pwaTimerBeep(freq, count, gap, dur, vol) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = freq;
    osc.connect(gain); gain.connect(ctx.destination);
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    for (let i = 0; i < count; i++) {
      const s = t0 + i * gap;
      gain.gain.setValueAtTime(vol, s);
      gain.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    }
    osc.start(t0); osc.stop(t0 + count * gap + 0.1);
    osc.onended = () => { try { ctx.close(); } catch {} };
  } catch {}
}
async function pwaFireNotify(title, body, tag) {
  // The server push already covers this device (see pushReady); posting here too would
  // show the alert twice.
  if (pushReady) return;
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const opts = { body, tag, icon: '/icon-192.svg', data: { url: '/#timers' } };
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
  } catch {}
}
const _foodNudged = {};
async function pwaCheckTimersAndAlarms() {
  // Repeating timers roll over on the server (functions/ fireExpiredTimers), which also
  // pushes the "done" alert, so there is nothing to do for timers here.
  // Alarms
  if (!data.settings) return;
  const alarms = Array.isArray(data.settings.alarms) ? data.settings.alarms : [];
  if (!alarms.length) return;
  const d = new Date();
  const cur = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dow = d.getDay();
  let changed = false;
  for (const a of alarms) {
    if (!a.enabled || a.time !== cur || a.lastFired === today) continue;
    const recurring = Array.isArray(a.days) && a.days.length > 0;
    if (recurring && !a.days.includes(dow)) continue;
    if (FoodCore.isFoodAlarm(a)) { // a nudge, not an alarm: no beeps, and nothing to save
      if (_foodNudged[a.id] !== today) { _foodNudged[a.id] = today; pwaFireNotify('Food', a.label, `alarm-${a.id}`); }
      continue;
    }
    a.lastFired = today;
    if (!recurring) a.enabled = false;
    changed = true;
    pwaFireNotify('⏰ Alarm', a.label || 'Alarm', `alarm-${a.id}`);
    pwaTimerBeep(740, 6, 0.45, 0.34, 0.25);
  }
  if (changed) {
    await savePwaAlarms();
    if (currentView === 'timers') render();
  }
}
// Assignment reminders (mirrors renderer/timers.js _checkAssignmentsDue): one
// notification per assignment once it's due within ASSIGNMENT_ALERT_HOURS while the
// PWA is open. Only a fallback for a device without push: once pushReady, the server
// (functions/ fireReminders) sends these with the same `asg-<id>` tag, app open or not.
const ASSIGNMENT_ALERT_HOURS = 6;
const ASG_ALERT_LS = 'engorg_asgAlerted';
let lastAsgCheck = 0;
async function pwaCheckAssignmentsDue() {
  const nowMs = Date.now();
  if (nowMs - lastAsgCheck < 60000) return;
  lastAsgCheck = nowMs;
  if (pushReady) return;
  if (!Array.isArray(data.tasks) || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  let fired = {};
  try { fired = JSON.parse(localStorage.getItem(ASG_ALERT_LS) || '{}') || {}; } catch (e) {}
  const windowMs = ASSIGNMENT_ALERT_HOURS * 3600000;
  const live = {};
  const due = [];
  for (const t of data.tasks) {
    if (t.category !== 'assignment' || !t.dueDate) continue;
    const key = `${t.dueDate}T${t.dueTime || '23:59'}`;
    const dueMs = new Date(key).getTime();
    if (!isFinite(dueMs) || dueMs < nowMs - 3600000) continue;
    // Kept until the deadline passes even once done, so a stale snapshot that flips a
    // finished task back to not-done never re-notifies.
    if (fired[t.id] === key) { live[t.id] = key; continue; }
    if (t.completed) continue;
    const left = dueMs - nowMs;
    if (left > windowMs || left <= 0) continue;
    live[t.id] = key;
    due.push({ t, dueMs, left });
  }
  if (due.length) {
    const when = (x) => {
      const h = Math.floor(x.left / 3600000), m = Math.round((x.left % 3600000) / 60000);
      const at = new Date(x.dueMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `due ${at} (in ${h ? h + 'h ' : ''}${m}m)`;
    };
    let title, body, tag;
    if (due.length === 1) {
      const x = due[0], pn = getProjectName(x.t.projectId);
      title = `📚 Due soon: ${x.t.title}`;
      body = `${pn ? pn + ' · ' : ''}${when(x)}`;
      tag = `asg-${x.t.id}`;
    } else {
      due.sort((a, b) => a.dueMs - b.dueMs);
      title = `📚 ${due.length} assignments due soon`;
      body = due.slice(0, 5).map(x => `${x.t.title}${getProjectName(x.t.projectId) ? ' · ' + getProjectName(x.t.projectId) : ''} · ${when(x)}`).join('\n')
        + (due.length > 5 ? `\n+${due.length - 5} more` : '');
      tag = 'asg-batch';
    }
    const opts = { body, tag, icon: '/icon-192.svg', data: { url: '/' } };
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
    } catch (e) {}
  }
  const changed = due.length > 0;
  if (changed || Object.keys(fired).length !== Object.keys(live).length) {
    try { localStorage.setItem(ASG_ALERT_LS, JSON.stringify(live)); } catch (e) {}
  }
}
setInterval(() => { pwaCheckTimersAndAlarms(); pwaCheckAssignmentsDue(); }, 1000);

// ===================== ECOSYSTEM (branched view — PWA mirror) =====================
// Reflects the desktop "Ecosystem" canvas from the synced settings.ecosystem tree.
// Mobile is view-focused: pan/zoom/pinch, tap-to-open (links, task detail), and
// collapse/expand. Structural editing + local-asset/utility/CAD actions live on
// the desktop app, so those nodes open an informational sheet here.
const ECO_RING = 210, ECO_OFF = 50000, ECO_GRAY = '#64748B';
const ECO_ICON = { root: '🌳', project: '📁', category: '🏷️', bucket: '🗂️', branch: '🌿', folder: '📁', file: '📄', cad: '🧊', link: '🔗', utility: '🔧', note: '🗒️', task: '📝', event: '📅', purchase: '📦', todo: '✅' };
const ECO_DESKTOP_ONLY = new Set(['folder', 'file', 'cad', 'utility']);
let ecoCam = { scale: 1, tx: 0, ty: 0 }, ecoCamInit = false;
let ecoGraph = new Map(), ecoPos = new Map();
let ecoWorld = null, ecoRoot = null, ecoEdgesG = null, ecoNodesLayer = null;
const ecoPointers = new Map();
let ecoPinch = null, ecoPan = null;
// Progressive disclosure (mirrors desktop): projects open by default, deeper
// branches collapsed until tapped; big fans cluster into "+N more".
const ECO_CAP = 10;
const ecoExpanded = new Set();        // deep branches the user tapped open (root always open)
const ecoMoreShown = new Map();
let ecoVisList = [], ecoVisChildren = new Map();
function ecoIsOpen(id) { if (id.startsWith('more:')) return false; if (id === 'root') return true; return ecoExpanded.has(id); }
function ecoChildrenToShow(id) {
  const kids = ecoGraph.get(id).childrenIds;
  if (kids.length <= ECO_CAP + 1) return kids.slice();
  const shown = ecoMoreShown.get(id) || ECO_CAP;
  if (kids.length <= shown + 1) return kids.slice();
  const list = kids.slice(0, shown), moreId = 'more:' + id;
  ecoAdd({ id: moreId, kind: 'more', label: `+${kids.length - shown} more`, color: ecoGraph.get(id).limb, limb: ecoGraph.get(id).limb, parentId: id, moreParent: id });
  list.push(moreId); return list;
}
function ecoToggleOpen(id) {
  if (id === 'root') return;
  if (ecoExpanded.has(id)) ecoExpanded.delete(id); else ecoExpanded.add(id);
  ecoRender();
}

function ecoStore() {
  const s = (data.settings && data.settings.ecosystem) || {};
  return {
    nodes: Array.isArray(s.nodes) ? s.nodes : [],
    showData: s.showData === undefined ? true : s.showData,
    layout: s.layout || {},
  };
}
function ecoCatInfo(cid) {
  const c = (data.settings.categories || []).find(x => x.id === cid);
  return { label: c ? (c.name || c.label) : String(cid), color: c ? c.color : ECO_GRAY };
}
function ecoAdd(n) { ecoGraph.set(n.id, { childrenIds: [], ...n }); }

function ecoBuild() {
  const store = ecoStore();
  ecoGraph = new Map();
  ecoAdd({ id: 'root', kind: 'root', label: 'Workspace', color: ECO_GRAY, limb: ECO_GRAY, parentId: null });
  for (const p of (data.projects || [])) {
    const col = p.color || '#818CF8';
    ecoAdd({ id: 'proj:' + p.id, kind: 'project', label: p.name || 'Project', color: col, limb: col, parentId: 'root' });
    const cats = Array.isArray(p.categories) ? p.categories : [];
    const catIds = new Set();
    for (const raw of cats) {
      const cid = (raw && typeof raw === 'object') ? raw.id : raw;
      if (!cid || catIds.has(cid)) continue;
      catIds.add(cid);
      const ci = ecoCatInfo(cid);
      ecoAdd({ id: `cat:${p.id}:${cid}`, kind: 'category', label: ci.label, color: ci.color, limb: col, parentId: 'proj:' + p.id });
    }
    if (store.showData) {
      // Bulk data lives as `items` (a tap-open list), not as branches.
      const pushItem = (nid, item) => { const nn = ecoGraph.get(nid); if (nn) (nn.items = nn.items || []).push(item); };
      let genMade = false;
      for (const t of (data.tasks || [])) {
        if (t.projectId !== p.id) continue;
        let parent;
        if (t.category && catIds.has(t.category)) parent = `cat:${p.id}:${t.category}`;
        else { if (!genMade) { ecoAdd({ id: `cat:${p.id}:__gen`, kind: 'category', label: 'General', color: ECO_GRAY, limb: col, parentId: 'proj:' + p.id, items: [] }); genMade = true; } parent = `cat:${p.id}:__gen`; }
        pushItem(parent, { kind: 'task', ref: t, label: t.title || 'Untitled', done: !!t.completed, priority: t.priority });
      }
      const buckets = [
        { key: 'schedule', label: 'Schedule', kind: 'event', items: (data.scheduleItems || []).filter(s => s.projectId === p.id), title: s => s.title },
        { key: 'purchases', label: 'Purchases', kind: 'purchase', items: (data.purchases || []).filter(s => s.projectId === p.id), title: s => s.item || s.itemDescription },
        { key: 'todos', label: 'To-dos', kind: 'todo', items: (data.todos || []).filter(s => s.projectId === p.id), title: s => s.text || s.title },
      ];
      for (const b of buckets) {
        if (!b.items.length) continue;
        ecoAdd({ id: `bucket:${p.id}:${b.key}`, kind: 'bucket', label: b.label, color: col, limb: col, parentId: 'proj:' + p.id,
          items: b.items.map(it => ({ kind: b.kind, ref: it, label: b.title(it) || '(untitled)', done: !!it.completed })) });
      }
    }
  }
  for (const un of store.nodes) {
    const parentId = ecoGraph.has(un.parentId) ? un.parentId : 'root';
    const limb = ecoGraph.get(parentId) ? ecoGraph.get(parentId).limb : ECO_GRAY;
    ecoAdd({ id: un.id, kind: un.kind, label: un.label || (ECO_ICON[un.kind] || '•'), color: limb, limb, parentId, data: un.data || {}, user: true });
  }
  for (const n of ecoGraph.values()) if (n.parentId && ecoGraph.has(n.parentId)) ecoGraph.get(n.parentId).childrenIds.push(n.id);
  // apply persisted layout overrides (positions authored on desktop)
  ecoGraph._layout = store.layout;
}

function ecoVisible() {
  ecoVisList = []; ecoVisChildren = new Map();
  const walk = (id) => {
    ecoVisList.push(id);
    if (!ecoIsOpen(id)) { ecoVisChildren.set(id, []); return; }
    const kids = ecoChildrenToShow(id);
    ecoVisChildren.set(id, kids);
    for (const k of kids) { if (k.startsWith('more:')) { ecoVisList.push(k); ecoVisChildren.set(k, []); } else walk(k); }
  };
  if (ecoGraph.has('root')) walk('root');
  return ecoVisList;
}

// Stable cached layout (mirrors desktop): children fan out from their parent at a
// fixed distance and positions are cached so expanding one branch never moves others.
const ecoPlaced = new Map();
const ECO_CHILD_DIST = 195;
function ecoLayout() {
  ecoPos = new Map();
  const layout = ecoGraph._layout || {};
  const rootPos = (layout['root'] && Number.isFinite(layout['root'].x)) ? layout['root'] : (ecoPlaced.get('root') || { x: 0, y: 0 });
  ecoPos.set('root', rootPos); ecoPlaced.set('root', rootPos);
  const posFor = (id, angle, dist, from) => {
    if (layout[id] && Number.isFinite(layout[id].x)) return layout[id];
    if (ecoPlaced.has(id)) return ecoPlaced.get(id);
    const p = { x: from.x + Math.cos(angle) * dist, y: from.y + Math.sin(angle) * dist };
    ecoPlaced.set(id, p); return p;
  };
  const walk = (id) => {
    const kids = ecoVisChildren.get(id) || [];
    if (!kids.length) return;
    const P = ecoPos.get(id);
    if (id === 'root') {
      const n = kids.length, step = (2 * Math.PI) / n, start = -Math.PI / 2;
      const Rr = Math.max(ECO_RING, (150 * n) / (2 * Math.PI));
      kids.forEach((k, i) => ecoPos.set(k, posFor(k, start + i * step, Rr, P)));
    } else {
      const outward = Math.atan2(P.y - rootPos.y, P.x - rootPos.x);
      const n = kids.length, spread = Math.min(Math.PI * 1.7, 0.7 + n * 0.4);
      const start = outward - spread / 2, step = n > 1 ? spread / (n - 1) : 0;
      kids.forEach((k, i) => ecoPos.set(k, posFor(k, n === 1 ? outward : start + i * step, ECO_CHILD_DIST + (i % 3) * 100, P)));
    }
    for (const k of kids) walk(k);
  };
  walk('root');
}

function ecoDepth(id) { let d = 0, c = ecoGraph.get(id); while (c && c.parentId) { d++; c = ecoGraph.get(c.parentId); } return d; }

function ecoApplyCam() { if (ecoWorld) ecoWorld.style.transform = `translate(${ecoCam.tx}px,${ecoCam.ty}px) scale(${ecoCam.scale})`; }

function ecoRenderEdges() {
  let s = '';
  for (const id of ecoVisList) {
    if (id === 'root') continue;
    const n = ecoGraph.get(id), pp = ecoPos.get(n.parentId), cp = ecoPos.get(id);
    if (!pp || !cp) continue;
    const mx = (pp.x + cp.x) / 2, my = (pp.y + cp.y) / 2, dx = cp.x - pp.x, dy = cp.y - pp.y, len = Math.hypot(dx, dy) || 1;
    const bow = Math.min(60, len * 0.12), cxp = mx + (-dy / len) * bow, cyp = my + (dx / len) * bow;
    const d = ecoDepth(id), w = d <= 1 ? 3 : d === 2 ? 2 : 1.4;
    s += `<path d="M${pp.x},${pp.y} Q${cxp},${cyp} ${cp.x},${cp.y}" fill="none" stroke="${n.limb}" stroke-width="${w}" stroke-opacity="0.5" stroke-linecap="round"/>`;
  }
  ecoEdgesG.innerHTML = s;
}

function ecoRenderNodes() {
  let html = '';
  for (const id of ecoVisList) {
    const n = ecoGraph.get(id), p = ecoPos.get(id); if (!p) continue;
    if (n.kind === 'more') {
      html += `<div class="eco-node kind-more" data-more="${escapeHtml(id)}" style="left:${p.x}px;top:${p.y}px;--eco-accent:${n.color}"><span class="eco-node-ic">⋯</span><span class="eco-node-body"><span class="eco-node-title">${escapeHtml(n.label)}</span></span></div>`;
      continue;
    }
    const kids = n.childrenIds.length, open = ecoIsOpen(id), items = (n.items || []).length;
    const pill = kids ? (open ? `<button class="eco-collapse" data-collapse="${escapeHtml(id)}">–</button>` : `<button class="eco-collapse" data-collapse="${escapeHtml(id)}">+${kids}</button>`) : '';
    const badge = items ? `<span class="eco-count">${items > 99 ? '99+' : items}</span>` : '';
    const dot = (n.kind === 'project' || n.kind === 'category' || n.kind === 'bucket');
    const ic = dot ? `<span class="eco-dot" style="background:${n.color}"></span>` : `<span class="eco-node-ic">${(n.data && n.data.icon) || ECO_ICON[n.kind] || '•'}</span>`;
    let sub = '';
    if (n.data && n.data.path) sub = String(n.data.path).replace(/\\/g, '/').split('/').slice(-1)[0];
    else if (n.data && n.data.url) sub = String(n.data.url).replace(/^https?:\/\//, '');
    html += `<div class="eco-node kind-${n.kind}${n.done ? ' done' : ''}" data-id="${escapeHtml(id)}" style="left:${p.x}px;top:${p.y}px;--eco-accent:${n.color}">`
      + ic + `<span class="eco-node-body"><span class="eco-node-title">${escapeHtml(n.label)}</span>`
      + (sub ? `<span class="eco-node-sub">${escapeHtml(sub)}</span>` : '') + `</span>`
      + pill + badge + `</div>`;
  }
  ecoNodesLayer.innerHTML = html;
}

function ecoRender() {
  ecoBuild(); ecoVisible(); ecoLayout(); ecoRenderEdges(); ecoRenderNodes();
  if (!ecoCamInit) { ecoFit(); ecoCamInit = true; }
  ecoApplyCam();
}

function ecoFit() {
  const ids = ecoVisList; if (!ids.length || !ecoRoot) return;
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const id of ids) { const p = ecoPos.get(id); if (!p) continue; a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); }
  if (!Number.isFinite(a)) return;
  const pad = 90, r = ecoRoot.getBoundingClientRect(), w = (c - a) + pad * 2, h = (d - b) + pad * 2;
  const scale = Math.max(0.12, Math.min(Math.min(r.width / w, r.height / h), 1.4));
  ecoCam.scale = scale; ecoCam.tx = r.width / 2 - ((a + c) / 2) * scale; ecoCam.ty = r.height / 2 - ((b + d) / 2) * scale;
  ecoApplyCam();
}

function ecoOpen(id) {
  const n = ecoGraph.get(id); if (!n) return;
  if (n.items && n.items.length) { ecoItemSheet(n); return; } // data node → list widget
  if (['root', 'project', 'category', 'bucket', 'branch', 'folder'].includes(n.kind)) {
    if (n.kind === 'folder') { ecoSheet('📁 ' + n.label, `<p class="eco-sheet-p">This folder lives in the desktop app:</p><code class="eco-sheet-code">${escapeHtml((n.data && n.data.path) || '')}</code>`); return; }
    ecoToggleOpen(id); return;
  }
  if (n.kind === 'link' && n.data && n.data.url) { window.open(n.data.url, '_blank', 'noopener'); return; }
  if (n.kind === 'task' && n.ref) { showNoteDetail(n.ref.id); return; }
  if (n.kind === 'note') { ecoSheet('🗒️ ' + n.label, `<p class="eco-sheet-p">${escapeHtml((n.data && n.data.body) || n.label)}</p>`); return; }
  if (ECO_DESKTOP_ONLY.has(n.kind)) {
    const path = (n.data && (n.data.path || n.data.boundFolder)) || '';
    ecoSheet((ECO_ICON[n.kind] || '•') + ' ' + n.label,
      `<p class="eco-sheet-p">Open this on the desktop app.</p>${path ? `<code class="eco-sheet-code">${escapeHtml(path)}</code>` : ''}`);
    return;
  }
  // event / purchase / todo → quick info
  const r = n.ref || {}; const rows = [];
  if (r.date) rows.push(['Date', r.date]);
  if (r.startTime) rows.push(['Time', (r.startTime || '') + (r.endTime ? '–' + r.endTime : '')]);
  if (r.status) rows.push(['Status', r.status]);
  if (r.cost) rows.push(['Cost', '$' + r.cost]);
  ecoSheet((ECO_ICON[n.kind] || '•') + ' ' + n.label,
    rows.length ? `<table class="eco-sheet-info">${rows.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('')}</table>` : `<p class="eco-sheet-p">No extra details.</p>`);
}

function ecoSheet(title, bodyHtml) {
  const ov = document.createElement('div');
  ov.className = 'overlay eco-sheet-overlay';
  ov.innerHTML = `<div class="overlay-sheet"><h2>${escapeHtml(title)}</h2><div class="eco-sheet-body">${bodyHtml}</div><div class="sheet-actions"><button class="btn-primary" data-close>Close</button></div></div>`;
  document.getElementById('screen-app').appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.hasAttribute('data-close')) close(); });
}
// List widget for a data node's items (tap a task → its detail).
function ecoItemSheet(n) {
  const pri = (p) => p === 'High' ? '#EF4444' : p === 'Medium' ? '#F59E0B' : p === 'Low' ? '#22C55E' : '#94A3B8';
  const rows = n.items.slice(0, 200).map((it, i) => {
    const dot = it.kind === 'task' ? `<span class="eco-list-dot" style="background:${pri(it.priority)}"></span>` : `<span class="eco-list-ic">${ECO_ICON[it.kind] || '•'}</span>`;
    return `<button class="eco-list-row${it.done ? ' done' : ''}" data-i="${i}">${dot}<span class="eco-list-label">${escapeHtml(it.label)}</span></button>`;
  }).join('');
  const ov = document.createElement('div');
  ov.className = 'overlay eco-sheet-overlay';
  ov.innerHTML = `<div class="overlay-sheet"><h2>${escapeHtml(n.label)} · ${n.items.length}</h2><div class="eco-list-body">${rows}</div><div class="sheet-actions"><button class="btn-primary" data-close>Close</button></div></div>`;
  document.getElementById('screen-app').appendChild(ov);
  ov.addEventListener('click', (e) => {
    if (e.target === ov || e.target.hasAttribute('data-close')) { ov.remove(); return; }
    const row = e.target.closest('[data-i]');
    if (row) { const it = n.items[+row.dataset.i]; ov.remove(); if (it && it.kind === 'task' && it.ref) showNoteDetail(it.ref.id); }
  });
}

function ecoScreenToWorld(cx, cy) {
  const r = ecoRoot.getBoundingClientRect();
  return { x: (cx - r.left - ecoCam.tx) / ecoCam.scale, y: (cy - r.top - ecoCam.ty) / ecoCam.scale };
}

function mountEcosystem(container) {
  container.innerHTML =
    `<div class="eco-root"><div class="eco-world"><svg class="eco-edges"><g></g></svg><div class="eco-nodes"></div></div>`
    + `<div class="eco-hint">Pinch / scroll to zoom · drag to pan · tap to open · edit on desktop</div>`
    + `<div class="eco-toolbar"><button data-a="fit" title="Fit">🎯</button></div></div>`;
  ecoRoot = container.querySelector('.eco-root');
  ecoWorld = container.querySelector('.eco-world');
  const svg = container.querySelector('.eco-edges');
  ecoEdgesG = svg.querySelector('g');
  ecoEdgesG.setAttribute('transform', `translate(${ECO_OFF},${ECO_OFF})`);
  svg.style.left = -ECO_OFF + 'px'; svg.style.top = -ECO_OFF + 'px';
  svg.setAttribute('width', ECO_OFF * 2); svg.setAttribute('height', ECO_OFF * 2);
  ecoNodesLayer = container.querySelector('.eco-nodes');

  ecoRoot.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = ecoRoot.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = e.deltaY < 0 ? 1.12 : 1 / 1.12, ns = Math.max(0.12, Math.min(ecoCam.scale * f, 3.5));
    const wx = (mx - ecoCam.tx) / ecoCam.scale, wy = (my - ecoCam.ty) / ecoCam.scale;
    ecoCam.tx = mx - wx * ns; ecoCam.ty = my - wy * ns; ecoCam.scale = ns; ecoApplyCam();
  }, { passive: false });

  ecoRoot.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.eco-toolbar')) return;
    ecoPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ecoPointers.size === 1) {
      const nodeEl = e.target.closest('.eco-node');
      ecoPan = { startX: e.clientX, startY: e.clientY, tx: ecoCam.tx, ty: ecoCam.ty, moved: false, nodeId: nodeEl ? nodeEl.dataset.id : null, collapse: e.target.closest('.eco-collapse'), more: e.target.closest('[data-more]') };
    } else if (ecoPointers.size === 2) {
      const pts = [...ecoPointers.values()];
      ecoPinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), scale: ecoCam.scale, tx: ecoCam.tx, ty: ecoCam.ty,
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
      ecoPan = null;
    }
    try { ecoRoot.setPointerCapture(e.pointerId); } catch (err) {}
  });
  ecoRoot.addEventListener('pointermove', (e) => {
    if (!ecoPointers.has(e.pointerId)) return;
    ecoPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ecoPinch && ecoPointers.size >= 2) {
      const pts = [...ecoPointers.values()];
      const nd = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ns = Math.max(0.12, Math.min(ecoPinch.scale * (nd / (ecoPinch.d || 1)), 3.5));
      const r = ecoRoot.getBoundingClientRect(), mx = ecoPinch.mx - r.left, my = ecoPinch.my - r.top;
      const wx = (mx - ecoPinch.tx) / ecoPinch.scale, wy = (my - ecoPinch.ty) / ecoPinch.scale;
      ecoCam.scale = ns; ecoCam.tx = mx - wx * ns; ecoCam.ty = my - wy * ns; ecoApplyCam();
      return;
    }
    if (ecoPan) {
      const dx = e.clientX - ecoPan.startX, dy = e.clientY - ecoPan.startY;
      if (Math.hypot(dx, dy) > 5) ecoPan.moved = true;
      ecoCam.tx = ecoPan.tx + dx; ecoCam.ty = ecoPan.ty + dy; ecoApplyCam();
    }
  });
  const endPtr = (e) => {
    if (ecoPan && !ecoPan.moved && ecoPointers.size === 1) {
      if (ecoPan.more) { const mp = ecoGraph.get(ecoPan.more.dataset.more); if (mp) { ecoMoreShown.set(mp.moreParent, (ecoMoreShown.get(mp.moreParent) || ECO_CAP) + ECO_CAP); ecoRender(); } }
      else if (ecoPan.collapse) { ecoToggleOpen(ecoPan.collapse.dataset.collapse); }
      else if (ecoPan.nodeId) ecoOpen(ecoPan.nodeId);
    }
    ecoPointers.delete(e.pointerId);
    if (ecoPointers.size < 2) ecoPinch = null;
    if (ecoPointers.size === 0) ecoPan = null;
  };
  ecoRoot.addEventListener('pointerup', endPtr);
  ecoRoot.addEventListener('pointercancel', endPtr);
  container.querySelector('.eco-toolbar').addEventListener('click', (e) => { if (e.target.closest('[data-a="fit"]')) ecoFit(); });

  ecoRender();
}

// ===================== SHARE VIEW =====================
// Send links, notes and files between your own devices. Mirrors the desktop Share utility
// (renderer/share.js) — same Firestore layout, so desktop and phone share one inbox:
//   users/{uid}/data/shares/items/{id}             one doc per item
//   users/{uid}/data/shares/items/{id}/chunks/{n}  file bytes as ≤900 KB Firestore Blobs
// A file item is written with ready:false, then its chunks, then ready:true. Items expire after
// SHARE_TTL_DAYS (swept by whichever device is open). The Android share sheet lands here too:
// manifest share_target → sw.js stashes the POST in the SHARE_INBOX cache → consumeShareTarget().
const SHARE_CHUNK = 900 * 1024;
const SHARE_MAX_FILE = 25 * 1024 * 1024;
const SHARE_NATIVE_CHUNK = 768 * 1024;
const SHARE_MAX_TEXT = 200000;
const SHARE_TTL_DAYS = 7;
const SHARE_POOL = 3;
const SHARE_INBOX = 'engorg-share-inbox';
let shareItems = [], shareDraft = '', shareStatus = null, shareStatusT = null, shareListenSince = 0, shareSwept = false;
let shareFilter = 'all', shareNewSince = 0;
const shareProgress = new Map();   // id → { done, total, dir }
const shareFiles = new Map();      // id → File already downloaded this session
const shareAnnounced = new Set();

const shareSvg = (d, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SHARE_IC = {
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  note: '<path d="M5 4h14v16H5z"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  clip: '<path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.7a1.7 1.7 0 0 1-2.4-2.4L15 7.6"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9.5 11h5M9.5 15h5"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  open: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  device: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  inbox: '<path d="M4 13h4l1.5 2.5h5L16 13h4"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>',
};

function shareDeviceId() {
  let id = localStorage.getItem('engorg_share_device_id');
  if (!id) { id = 'dev_' + Math.random().toString(36).slice(2, 10); localStorage.setItem('engorg_share_device_id', id); }
  return id;
}
function shareDefaultName() {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows browser';
  return 'Browser';
}
const shareMyName = () => localStorage.getItem('engorg_share_device') || shareDefaultName();
const shareCol = () => db.collection('users').doc(auth.currentUser.uid).collection('data').doc('shares').collection('items');
const shareChunkId = (i) => String(i).padStart(4, '0');
const shareIsUrl = (s) => /^https?:\/\/\S+$/i.test(s);
const shareNewId = () => 'shr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function shareFmtSize(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
function shareFmtAgo(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function shareDayLabel(ms) {
  const d = new Date(ms), t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}
function setShareStatus(msg, kind) {
  shareStatus = msg ? { msg, kind: kind || 'info' } : null;
  clearTimeout(shareStatusT);
  if (msg) shareStatusT = setTimeout(() => { shareStatus = null; renderShareStatus(); }, 5000);
  renderShareStatus();
}
async function sharePool(n, fn) {
  let next = 0;
  const worker = async () => { while (next < n) { const i = next++; await fn(i); } };
  await Promise.all(Array.from({ length: Math.min(SHARE_POOL, n) }, worker));
}
function shareMeta() {
  return { from: shareMyName(), fromId: shareDeviceId(), fromPlatform: 'pwa', createdMs: Date.now(),
    createdAt: firebase.firestore.FieldValue.serverTimestamp() };
}

async function shareSendText(text) {
  text = String(text || '').trim();
  if (!text || !auth.currentUser) return false;
  if (text.length > SHARE_MAX_TEXT) return shareSendFile(new File([text], 'shared-text.txt', { type: 'text/plain' }));
  try {
    await shareCol().doc(shareNewId()).set({ kind: shareIsUrl(text) ? 'link' : 'text', text, ready: true, ...shareMeta() });
    setShareStatus(shareIsUrl(text) ? 'Link sent to your devices.' : 'Note sent to your devices.', 'success');
    return true;
  } catch (e) { setShareStatus('Couldn’t send: ' + (e.message || e), 'error'); return false; }
}

async function shareThumb(file) {
  if (!/^image\//.test(file.type || '') || file.size > 30 * 1024 * 1024 || typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 240 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    return c.toDataURL('image/jpeg', 0.7);
  } catch (e) { return null; }
}

async function shareSendFile(file) {
  if (!auth.currentUser) return false;
  if (file.size > SHARE_MAX_FILE) { setShareStatus(`${file.name} is ${shareFmtSize(file.size)}. The limit is ${shareFmtSize(SHARE_MAX_FILE)}.`, 'error'); return false; }
  const id = shareNewId();
  const ref = shareCol().doc(id);
  const total = Math.max(1, Math.ceil(file.size / SHARE_CHUNK));
  try {
    const thumb = await shareThumb(file);
    await ref.set({ kind: 'file', name: file.name || 'file', mime: file.type || '', size: file.size,
      chunks: total, thumb: thumb || null, ready: false, ...shareMeta() });
    shareProgress.set(id, { done: 0, total, dir: 'up' }); renderShareList();
    const buf = new Uint8Array(await file.arrayBuffer());
    await sharePool(total, async (i) => {
      await ref.collection('chunks').doc(shareChunkId(i))
        .set({ i, data: firebase.firestore.Blob.fromUint8Array(buf.subarray(i * SHARE_CHUNK, (i + 1) * SHARE_CHUNK)) });
      const p = shareProgress.get(id); if (p) { p.done++; renderShareRow(id); }
    });
    await ref.update({ ready: true });
    shareProgress.delete(id); renderShareRow(id);
    setShareStatus(`Sent ${file.name}.`, 'success');
    return true;
  } catch (e) {
    shareProgress.delete(id);
    setShareStatus(`Couldn’t send ${file.name}: ${e.message || e}`, 'error');
    shareRemove(id).catch(() => {});
    return false;
  }
}
async function shareSendFiles(list) {
  for (const f of [...(list || [])]) await shareSendFile(f);
}

async function shareFetchFile(item) {
  if (shareFiles.has(item.id)) return shareFiles.get(item.id);
  if (!item.ready) throw new Error('Still uploading from the other device.');
  const ref = shareCol().doc(item.id);
  const parts = new Array(item.chunks);
  shareProgress.set(item.id, { done: 0, total: item.chunks, dir: 'down' }); renderShareRow(item.id);
  try {
    await sharePool(item.chunks, async (i) => {
      const d = await ref.collection('chunks').doc(shareChunkId(i)).get();
      if (!d.exists) throw new Error('The file is incomplete. Share it again.');
      parts[i] = d.data().data.toUint8Array();
      const p = shareProgress.get(item.id); if (p) { p.done++; renderShareRow(item.id); }
    });
  } finally { shareProgress.delete(item.id); renderShareRow(item.id); }
  const file = new File(parts, item.name || 'file', { type: item.mime || 'application/octet-stream' });
  shareFiles.set(item.id, file);
  return file;
}

// The Android shell's WebView can neither share nor download, so window.AndroidFiles writes the
// file to Downloads. Chunks are a multiple of 3 bytes so each one is valid base64 by itself.
async function shareSaveNative(file) {
  const bridge = window.AndroidFiles;
  const failed = `Couldn’t save ${file.name}.`;
  const id = bridge.begin();
  if (!id) throw new Error(failed);
  try {
    for (let at = 0; at < file.size; at += SHARE_NATIVE_CHUNK) {
      const b64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result.split(',')[1] || '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file.slice(at, at + SHARE_NATIVE_CHUNK));
      });
      if (!bridge.append(id, b64)) throw new Error(failed);
    }
    const where = bridge.finish(id, file.name, file.type || '');
    if (!where) throw new Error(failed);
    setShareStatus(`Saved to ${where}.`, 'success');
  } catch (e) { bridge.abort(id); throw e; }
}

// Android app: straight to Downloads. Phones: the share sheet (Save to Files / Photos / any app).
// Elsewhere: a normal download. A long download can outlive the tap's user activation, so a refused
// share leaves the file cached and asks for one more tap (which then opens the sheet instantly).
async function shareSave(item) {
  const file = await shareFetchFile(item);
  if (window.AndroidFiles) return shareSaveNative(file);
  const touch = navigator.maxTouchPoints > 0;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) {
      if (e && e.name === 'AbortError') return;
      if (e && e.name === 'NotAllowedError') { setShareStatus('Downloaded. Tap it again to choose where it goes.', 'info'); return; }
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function shareRemove(id) {
  const ref = shareCol().doc(id);
  const chunks = await ref.collection('chunks').get();
  const batch = db.batch();
  chunks.docs.forEach(d => batch.delete(d.ref));
  batch.delete(ref);
  await batch.commit();
}

async function shareSweep() {
  if (shareSwept) return; shareSwept = true;
  try {
    const old = await shareCol().where('createdMs', '<', Date.now() - SHARE_TTL_DAYS * 86400000).get();
    for (const d of old.docs) await shareRemove(d.id).catch(() => {});
  } catch (e) { console.warn('Share sweep:', e && e.code); }
}

// Called from setupListeners(); returns the unsubscribe so removeListeners() tears it down.
function startShareListener() {
  shareListenSince = Date.now();
  const unsub = shareCol().orderBy('createdMs', 'desc').limit(60).onSnapshot(snap => {
    shareItems = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    snap.docChanges().forEach(ch => {
      const it = { id: ch.doc.id, ...ch.doc.data() };
      if (ch.type !== 'removed' && it.ready && it.fromId !== shareDeviceId() && it.createdMs >= shareListenSince - 5000 && !shareAnnounced.has(it.id)) {
        shareAnnounced.add(it.id);
        if (currentView !== 'share') shareToast(it);
      }
    });
    if (currentView === 'share') { shareMarkSeen(); renderShareList(); }
    refreshShareBadge();
  }, err => console.warn('Share listener:', err && err.code));
  shareSweep();
  consumeShareTarget();
  return unsub;
}

function shareMarkSeen() { try { localStorage.setItem('engorg_share_seen', String(Date.now())); } catch (e) {} }
// Unread count on the Share tab, or on "More" when Share sits in the overflow sheet.
function refreshShareBadge() {
  const seen = +localStorage.getItem('engorg_share_seen') || 0;
  const n = currentView === 'share' ? 0 : shareItems.filter(i => i.fromId !== shareDeviceId() && (i.createdMs || 0) > seen).length;
  const tab = document.querySelector('.nav-item[data-navid="share"]');
  const more = document.getElementById('nav-more');
  const target = tab && tab.style.display === 'none' && more ? more : tab;
  const icon = target && target.querySelector('.nav-icon');
  document.querySelectorAll('#bottom-nav .shr-badge').forEach(b => { if (b.parentElement !== icon) b.remove(); });
  if (!icon) return;
  let b = icon.querySelector('.shr-badge');
  if (!n) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'shr-badge'; icon.appendChild(b); }
  b.textContent = n > 9 ? '9+' : String(n);
}

let _shareToastEl = null, _shareToastT = null;
function shareToast(it) {
  if (!_shareToastEl) {
    _shareToastEl = document.createElement('div');
    _shareToastEl.className = 'shr-toast';
    _shareToastEl.setAttribute('role', 'status');
    document.body.appendChild(_shareToastEl);
    _shareToastEl.addEventListener('click', () => {
      _shareToastEl.classList.remove('show');
      document.querySelector('.nav-item[data-navid="share"]')?.click();
    });
  }
  const kind = it.kind === 'link' ? 'link' : it.kind === 'text' ? 'note' : 'file';
  const what = it.kind === 'file' ? escapeHtml(it.name) : escapeHtml((it.text || '').slice(0, 80));
  _shareToastEl.innerHTML = `<span class="shr-tile shr-k-${it.kind}">${it.thumb ? `<img src="${escapeHtml(it.thumb)}" alt="">` : shareSvg(SHARE_IC[kind], 18)}</span>
    <span class="shr-toast-body"><b>${escapeHtml(it.from || 'Another device')}</b><span>${what}</span></span>`;
  requestAnimationFrame(() => _shareToastEl.classList.add('show'));
  clearTimeout(_shareToastT); _shareToastT = setTimeout(() => _shareToastEl.classList.remove('show'), 6000);
}

const SHARE_KIND_OF = { link: 'links', text: 'notes', file: 'files' };

// Tapping a row does its main thing (open link / copy note / save file); the buttons are explicit.
function shareRowHtml(it) {
  const p = shareProgress.get(it.id);
  const mine = it.fromId === shareDeviceId();
  const btn = (a, icon, label) => `<button class="shr-act" data-act="${a}" aria-label="${label}">${shareSvg(SHARE_IC[icon], 18)}</button>`;
  let tile, main, extra = '', acts = '';
  if (it.kind === 'link') {
    let host = ''; try { host = new URL(it.text).hostname.replace(/^www\./, ''); } catch (e) {}
    tile = shareSvg(SHARE_IC.link, 20);
    main = `<div class="shr-main">${escapeHtml(host || it.text)}</div><div class="shr-url">${escapeHtml(it.text)}</div>`;
    acts = btn('copy', 'copy', 'Copy link');
  } else if (it.kind === 'text') {
    tile = shareSvg(SHARE_IC.note, 20);
    main = `<div class="shr-main shr-main-text">${escapeHtml(it.text)}</div>`;
  } else {
    tile = it.thumb ? `<img src="${escapeHtml(it.thumb)}" alt="">` : shareSvg(SHARE_IC.file, 20);
    main = `<div class="shr-main">${escapeHtml(it.name)}</div>`;
    extra = `<span>${shareFmtSize(it.size)}</span>`;
    acts = it.ready ? btn('save', 'download', 'Save') : '';
  }
  const state = p ? `<span class="shr-state">${p.dir === 'up' ? 'Sending' : 'Downloading'} ${Math.round(100 * p.done / p.total)}%</span>`
    : (it.kind === 'file' && !it.ready ? '<span class="shr-state">Uploading…</span>' : '');
  const bar = p ? `<div class="shr-progress"><div style="width:${Math.round(100 * p.done / p.total)}%"></div></div>` : '';
  const isNew = !mine && (it.createdMs || 0) > shareNewSince;
  return `<div class="shr-item shr-k-${it.kind}${it.thumb ? ' has-thumb' : ''}${isNew ? ' is-new' : ''}" data-id="${escapeHtml(it.id)}" data-act="primary">
    <div class="shr-tile">${tile}</div>
    <div class="shr-body">${main}
      <div class="shr-meta"><span class="shr-from">${shareSvg(it.fromPlatform === 'pwa' ? SHARE_IC.phone : SHARE_IC.device, 12)}${mine ? 'This device' : escapeHtml(it.from || 'Another device')}</span><span>${shareFmtAgo(it.createdMs || 0)}</span>${extra}${state}</div>${bar}
    </div>
    <div class="shr-acts">${acts}<button class="shr-act shr-act-del" data-act="delete" aria-label="Delete from every device">${shareSvg(SHARE_IC.trash, 18)}</button></div>
  </div>`;
}

function shareListHtml() {
  const list = shareFilter === 'all' ? shareItems : shareItems.filter(i => SHARE_KIND_OF[i.kind] === shareFilter);
  if (!shareItems.length) {
    return `<div class="shr-empty">${shareSvg(SHARE_IC.inbox, 34)}<div class="shr-empty-title">Nothing shared yet</div>
      <div class="shr-empty-sub">Send something from here or from the desktop app (Utilities → Share). It shows up on every device you're signed in on.</div></div>`;
  }
  if (!list.length) return `<div class="shr-empty shr-empty-sm">No ${shareFilter} right now.</div>`;
  let html = '', day = '';
  list.forEach(it => {
    const d = shareDayLabel(it.createdMs || 0);
    if (d !== day) { day = d; html += `<div class="shr-day">${escapeHtml(d)}</div>`; }
    html += shareRowHtml(it);
  });
  return html;
}
function shareFiltersHtml() {
  const n = (k) => k === 'all' ? shareItems.length : shareItems.filter(i => SHARE_KIND_OF[i.kind] === k).length;
  return [['all', 'All'], ['links', 'Links'], ['notes', 'Notes'], ['files', 'Files']].map(([k, label]) =>
    `<button class="shr-chip${shareFilter === k ? ' active' : ''}" data-filter="${k}">${label}<span>${n(k)}</span></button>`).join('');
}

function renderShare() {
  if (!auth.currentUser) return '<div class="shr"><div class="shr-empty">Sign in to share between your devices.</div></div>';
  return `<div class="shr">
    <div class="shr-head">
      <div class="shr-sub">Send to your other devices. Items are removed after ${SHARE_TTL_DAYS} days.</div>
      <label class="shr-device">${shareSvg(SHARE_IC.phone, 14)}<input id="shr-device" maxlength="40" value="${escapeHtml(shareMyName())}" spellcheck="false" aria-label="This device's name"></label>
    </div>
    <div class="shr-compose">
      <textarea id="shr-text" rows="2" placeholder="Paste a link or write a note…">${escapeHtml(shareDraft)}</textarea>
      <div class="shr-compose-bar">
        <input type="file" id="shr-file-input" multiple hidden>
        <button class="shr-tool" id="shr-attach" aria-label="Attach files">${shareSvg(SHARE_IC.clip, 20)}</button>
        <button class="shr-tool" id="shr-paste" aria-label="Paste">${shareSvg(SHARE_IC.paste, 20)}</button>
        <span class="shr-hint">Files up to ${shareFmtSize(SHARE_MAX_FILE)}</span>
        <button class="shr-send" id="shr-send">${shareSvg(SHARE_IC.send, 16)}<span>Send</span></button>
      </div>
    </div>
    <div class="shr-status"></div>
    <div class="shr-inbox-head"><div class="shr-filters"></div><button class="shr-clear" id="shr-clear">Clear all</button></div>
    <div class="shr-list"></div>
  </div>`;
}

function renderShareRow(id) {
  if (currentView !== 'share') return;
  const el = document.querySelector(`#app-content .shr-item[data-id="${CSS.escape(id)}"]`);
  const it = shareItems.find(i => i.id === id);
  if (el && it) el.outerHTML = shareRowHtml(it); else if (!el && it) renderShareList();
}
function renderShareList() {
  if (currentView !== 'share') return;
  const list = document.querySelector('#app-content .shr-list');
  if (!list) return;
  list.innerHTML = shareListHtml();
  const f = document.querySelector('#app-content .shr-filters'); if (f) f.innerHTML = shareFiltersHtml();
  const head = document.querySelector('#app-content .shr-inbox-head'); if (head) head.style.display = shareItems.length ? '' : 'none';
}
function renderShareStatus() {
  const el = currentView === 'share' && document.querySelector('#app-content .shr-status');
  if (!el) return;
  el.className = 'shr-status' + (shareStatus ? ' show ' + shareStatus.kind : '');
  el.textContent = shareStatus ? shareStatus.msg : '';
}

function bindShareEvents() {
  shareNewSince = +localStorage.getItem('engorg_share_seen') || 0;   // highlight what arrived since the last visit
  shareMarkSeen(); refreshShareBadge();
  const ta = document.getElementById('shr-text');
  if (!ta) return;
  renderShareList(); renderShareStatus();
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(200, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', () => { shareDraft = ta.value; grow(); });
  if (shareDraft) grow();
  document.getElementById('shr-send').addEventListener('click', async () => {
    if (await shareSendText(ta.value)) { ta.value = ''; shareDraft = ''; grow(); }
  });
  const fi = document.getElementById('shr-file-input');
  document.getElementById('shr-attach').addEventListener('click', () => fi.click());
  fi.addEventListener('change', () => { shareSendFiles(fi.files); fi.value = ''; });
  document.getElementById('shr-paste').addEventListener('click', async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t && t.trim()) { ta.value = t; shareDraft = t; grow(); ta.focus(); } else setShareStatus('The clipboard is empty.', 'info');
    } catch (e) { setShareStatus('Clipboard access was blocked. Long-press the box and paste.', 'error'); }
  });
  document.getElementById('shr-device').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    try { v ? localStorage.setItem('engorg_share_device', v) : localStorage.removeItem('engorg_share_device'); } catch (er) {}
    e.target.value = shareMyName();
  });
  document.querySelector('#app-content .shr-filters').addEventListener('click', (e) => {
    const c = e.target.closest('[data-filter]'); if (!c) return;
    shareFilter = c.dataset.filter; renderShareList();
  });
  document.getElementById('shr-clear').addEventListener('click', async () => {
    if (!confirm('Clear all shared items? This removes them from every device.')) return;
    for (const it of shareItems.slice()) await shareRemove(it.id).catch(() => {});
  });
  document.querySelector('#app-content .shr-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const row = b.closest('.shr-item');
    const it = row && shareItems.find(i => i.id === row.dataset.id);
    if (!it) return;
    let a = b.dataset.act;
    if (a === 'primary') a = it.kind === 'link' ? 'open' : it.kind === 'text' ? 'copy' : 'save';
    try {
      if (a === 'open') window.open(it.text, '_blank', 'noopener');
      else if (a === 'copy') { await navigator.clipboard.writeText(it.text || ''); setShareStatus('Copied to the clipboard.', 'success'); }
      else if (a === 'save') await shareSave(it);
      else if (a === 'delete') await shareRemove(it.id);
    } catch (er) { setShareStatus(er.message || String(er), 'error'); }
  });
}

// Android share sheet → sw.js stashed the shared title/text/url + files in SHARE_INBOX and
// redirected to /?share-target=1. Send them once signed in, then clear the stash.
async function consumeShareTarget() {
  if (!/[?&]share-target=1/.test(location.search) || !('caches' in window)) return;
  history.replaceState(null, '', location.pathname);
  try {
    const cache = await caches.open(SHARE_INBOX);
    const metaRes = await cache.match('/__share/meta');
    if (!metaRes) return;
    const meta = await metaRes.json();
    const files = [];
    for (let i = 0; i < (meta.files || 0); i++) {
      const r = await cache.match('/__share/file-' + i);
      if (r) files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || 'file'), { type: r.headers.get('Content-Type') || '' }));
    }
    await caches.delete(SHARE_INBOX);
    document.querySelector('.nav-item[data-navid="share"]')?.click();
    // Apps often put the link inside `text` ("Look at this https://…"); send a bare url on its own.
    const url = (meta.url || '').trim(), text = (meta.text || '').trim(), title = (meta.title || '').trim();
    if (url) await shareSendText(url);
    const rest = url ? text.replace(url, '').trim() : text;
    if (rest) await shareSendText(rest);
    else if (!url && !files.length && title) await shareSendText(title);
    if (files.length) await shareSendFiles(files);
  } catch (e) { console.warn('Share target:', e); }
}
