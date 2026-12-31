/**
 * Crisp inline SVG vector icons (24x24 viewBox, stroke="currentColor").
 */
const svg = (body) =>
  `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // Brand & UI Actions
  logo: svg('<path d="M3 19L9.5 7l4.5 7.5 3-4.5L21 19H3z"/><path d="M7.5 11l2 1.5L12 10"/>'),
  rotate: svg('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/>'),
  pan: svg('<path d="M12 3v18M3 12h18"/><polyline points="9 6 12 3 15 6"/><polyline points="9 18 12 21 15 18"/><polyline points="6 9 3 12 6 15"/><polyline points="18 9 21 12 18 15"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  save: svg('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>'),
  load: svg('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
  reset: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>'),
  close: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  check: svg('<polyline points="20 6 9 17 4 12"/>'),
  link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
  coffee: svg('<path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>'),
  heart: svg('<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/>'),
  wallet: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>'),
  mobilePay: svg('<rect x="6" y="2" width="12" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>'),

  // Terrain Style Presets
  giantPeaks: svg('<path d="M2 20L8.5 5l4 7.5L16.5 4 22 20H2z"/><path d="M6.5 10l2 1.5L10.5 9.5"/><path d="M14.5 9l2 1.5L18.5 9"/>'),
  pillows: svg('<path d="M3 18c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/><path d="M12 18c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/><path d="M7.5 13c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/><line x1="2" y1="20" x2="22" y2="20"/>'),
  islands: svg('<path d="M2 18c2.5 1.5 5 1.5 7.5 0s5-1.5 7.5 0 3.5 1 5 0"/><path d="M5 16c2-5 5-8 7-8s5 3 7 8"/><path d="M12 8V4M12 5c2.5-1.5 4.5-.5 5 1M12 5C9.5 3.5 7.5 4.5 7 6"/>'),
  rollingHills: svg('<path d="M2 18c3.5-5 7-5 10 0s6.5 5 10 0"/><path d="M2 13c3-4 6.5-4 10 0"/><path d="M17 14V9"/><circle cx="17" cy="7.5" r="2.5"/>'),
  steepDeep: svg('<path d="M3 5l8 14h10"/><path d="M6 12l4-1 3 4"/><path d="M13 6l5 9"/>'),
  classicAlps: svg('<path d="M2 19L9 7l4 6 3-4 6 10H2z"/>'),

  // Sculpting Tools
  raise: svg('<path d="M3 19c3.5-6 6.5-9 9-9s5.5 3 9 9"/><path d="M12 8V3"/><polyline points="9 6 12 3 15 6"/>'),
  hill: svg('<path d="M2 18c4-9 8-12 10-12s6 3 10 12H2z"/>'),
  peak: svg('<path d="M4 20L12 3l8 17H4z"/><path d="M9.5 9l2.5 1.5L14.5 9"/>'),
  couloir: svg('<path d="M4 5l6 14 4 0 6-14"/><path d="M12 7v8"/><polyline points="9.5 12.5 12 15 14.5 12.5"/>'),
  spires: svg('<path d="M5 20l2-13 2 13M10 20l2-16 2 16M15 20l2-11 2 11"/><line x1="3" y1="20" x2="21" y2="20"/>'),
  cliff: svg('<path d="M3 6h8l2 7h8"/><path d="M3 13h6l2 6h10"/>'),
  lower: svg('<path d="M3 10c3.5 6 6.5 9 9 9s5.5-3 9-9"/><path d="M12 3v8"/><polyline points="9 8 12 11 15 8"/>'),
  bowl: svg('<path d="M3 8c2 9 6 11 9 11s7-2 9-11"/><line x1="3" y1="8" x2="21" y2="8"/>'),
  smooth: svg('<path d="M2 14c3-4 6-4 10 0s7 4 10 0"/><path d="M2 18c3-2.5 6-2.5 10 0s7 2.5 10 0"/>'),
  roughen: svg('<polyline points="2 15 6 9 9 16 13 6 16 15 19 10 22 14"/>'),
  erode: svg('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
  flatten: svg('<rect x="4" y="10" width="16" height="4" rx="1"/><line x1="2" y1="18" x2="22" y2="18"/>'),
  ramp: svg('<polygon points="3 19 21 7 21 19 3 19"/>'),
  moguls: svg('<path d="M2 18c1.8-4 4.2-4 6 0s4.2 4 6 0 4.2-4 6 0"/><path d="M4 12c1.8-3.8 4.2-3.8 6 0s4.2 3.8 6 0 3.2-3.2 5-1"/><path d="M3 6.5c1.6-2.8 3.8-2.8 5.4 0s3.8 2.8 5.4 0"/>'),
  jump: svg('<path d="M3 19h8l5-5"/><path d="M14 11c2.5-2.5 5-3 7-3"/><polyline points="18 5.5 21 8 18.5 11"/>'),
  skiTrail: svg('<path d="M7 3c5 4 5 8 0 11s-5 6 0 7"/><path d="M14 3c5 4 5 8 0 11s-5 6 0 7"/>'),
  halfpipe: svg('<path d="M3 6v7a9 7 0 0 0 18 0V6"/><line x1="3" y1="6" x2="6" y2="6"/><line x1="18" y1="6" x2="21" y2="6"/>'),
  spine: svg('<path d="M3 19L12 4l9 15"/><line x1="12" y1="4" x2="12" y2="19"/>'),
  ridge: svg('<path d="M2 19L9 6l5 8 3-4 5 9"/>'),
  plateau: svg('<path d="M2 19l5-10h10l5 10H2z"/>'),

  // Nature & Utility
  snow: svg('<line x1="12" y1="2" x2="12" y2="22"/><line x1="3.34" y1="7" x2="20.66" y2="17"/><line x1="20.66" y1="7" x2="3.34" y2="17"/><polyline points="9 5 12 8 15 5"/><polyline points="9 19 12 16 15 19"/>'),
  grass: svg('<path d="M12 20V7"/><path d="M12 20c-3-4-5-8-5-12"/><path d="M12 20c3-4 5-8 5-12"/><line x1="4" y1="20" x2="20" y2="20"/>'),
  boulders: svg('<polygon points="4 19 7 11 13 9 19 14 20 19 4 19"/><polygon points="14 19 16 14 20 15 21 19 14 19"/>'),
  demolish: svg('<polygon points="12 2 14.8 8.5 22 7.5 16.8 12.5 21 18.5 14 16 12 22 10 16 3 18.5 7.2 12.5 2 7.5 9.2 8.5 12 2"/>'),
  trees: svg('<polygon points="12 3 6 13 18 13"/><polygon points="12 9 5 18 19 18"/><line x1="12" y1="18" x2="12" y2="22"/>'),
  river: svg('<path d="M7 3c4 3 4 6 0 9s-4 6 0 9"/><path d="M15 3c4 3 4 6 0 9s-4 6 0 9"/>'),

  // Skiing & Lifts
  skier: svg('<circle cx="13.5" cy="4.5" r="2"/><path d="M9 10l4-1 3 3-2 4"/><path d="M3 16l17 5"/><path d="M16 11l4 2"/>'),
  snowmobile: svg('<path d="M4 17h12l4-3-3-4h-5l-2 3H5l-1 4z"/><path d="M3 20h10"/><path d="M16 19l5 1"/>'),
  doubleChair: svg('<line x1="3" y1="5" x2="21" y2="3"/><line x1="12" y1="4" x2="12" y2="11"/><path d="M8 11v5h8v-5"/><line x1="7" y1="19" x2="17" y2="19"/>'),
  quadChair: svg('<line x1="2" y1="5" x2="22" y2="3"/><line x1="12" y1="4" x2="12" y2="10"/><path d="M5 10v6h14v-6"/><line x1="7" y1="16" x2="7" y2="19"/><line x1="17" y1="16" x2="17" y2="19"/><line x1="5" y1="20" x2="19" y2="20"/>'),
  gondola: svg('<line x1="2" y1="5" x2="22" y2="3"/><line x1="12" y1="4" x2="12" y2="9"/><rect x="6" y="9" width="12" height="11" rx="3"/><line x1="9" y1="13" x2="15" y2="13"/>'),
  tram: svg('<line x1="2" y1="4" x2="22" y2="4"/><line x1="10" y1="4" x2="10" y2="9"/><line x1="14" y1="4" x2="14" y2="9"/><rect x="4" y="9" width="16" height="11" rx="2"/><line x1="8" y1="13" x2="8" y2="16"/><line x1="12" y1="13" x2="12" y2="16"/><line x1="16" y1="13" x2="16" y2="16"/>'),

  // Lighting & Display
  goldenHour: svg('<path d="M17 18a5 5 0 0 0-10 0"/><line x1="12" y1="9" x2="12" y2="3"/><line x1="4.22" y1="10.22" x2="5.64" y2="11.64"/><line x1="1" y1="18" x2="3" y2="18"/><line x1="21" y1="18" x2="23" y2="18"/><line x1="18.36" y1="11.64" x2="19.78" y2="10.22"/><line x1="23" y1="21" x2="1" y2="21"/>'),
  noon: svg('<circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/>'),
  sunset: svg('<path d="M17 17a5 5 0 0 0-10 0"/><line x1="12" y1="4" x2="12" y2="9"/><line x1="4" y1="17" x2="20" y2="17"/><line x1="6" y1="21" x2="18" y2="21"/>'),
  night: svg('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'),
  cloud: svg('<path d="M17.5 19H7a5 5 0 0 1-.5-9.97 6 6 0 0 1 11.5 1.5A4 4 0 0 1 17.5 19z"/>'),
  tour: svg('<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/>'),

  // HUD / Camera Presets / Mobile Controls
  goggles: svg('<path d="M3 10a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a3 3 0 0 1-3 3h-2.5l-2-2.5a2 2 0 0 0-3 0L8.5 17H6a3 3 0 0 1-3-3v-4z"/>'),
  videoCam: svg('<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>'),
  closeCam: svg('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'),
  cinematic: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="17" y1="4" x2="17" y2="20"/><line x1="2" y1="12" x2="22" y2="12"/>'),
  topDown: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>'),
  lowCam: svg('<path d="M4 19h16"/><rect x="6" y="9" width="12" height="8" rx="2"/><circle cx="12" cy="13" r="2.2"/>'),
  parachute: svg('<path d="M4 11a8 8 0 0 1 16 0Z"/><line x1="4" y1="11" x2="12" y2="20"/><line x1="12" y1="11" x2="12" y2="20"/><line x1="20" y1="11" x2="12" y2="20"/>'),
  dpadUp: svg('<polyline points="18 15 12 9 6 15"/>'),
  dpadDown: svg('<polyline points="6 9 12 15 18 9"/>'),
  dpadLeft: svg('<polyline points="15 18 9 12 15 6"/>'),
  dpadRight: svg('<polyline points="9 18 15 12 9 6"/>'),

  // Trail ratings (Tip modal tiers)
  tierGreen: '<svg class="ui-icon" viewBox="0 0 24 24" fill="#22c55e" stroke="none" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>',
  tierBlue: '<svg class="ui-icon" viewBox="0 0 24 24" fill="#3b82f6" stroke="none" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  tierBlack: '<svg class="ui-icon" viewBox="0 0 24 24" fill="#0f172a" stroke="rgba(255,255,255,0.45)" stroke-width="1.4" aria-hidden="true"><polygon points="12 3 21 12 12 21 3 12"/></svg>',
  tierDoubleBlack: '<svg class="ui-icon" viewBox="0 0 24 24" fill="#0f172a" stroke="rgba(255,255,255,0.45)" stroke-width="1.3" aria-hidden="true"><polygon points="7.5 4 13 12 7.5 20 2 12"/><polygon points="16.5 4 22 12 16.5 20 11 12"/></svg>',
};
