'use strict';
// Own hand-drawn SVG icons (stroke style, rounded). No game assets.
const ICON = (() => {
  const wrap = (d, fill) =>
    `<svg viewBox="0 0 24 24" fill="${fill || 'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return {
    today: wrap('<rect x="3.500" y="5" width="17" height="15" rx="4"/><path d="M8 3v4M16 3v4M3.500 10h17"/><path d="M12 13.500c-1.600-1.500-3.500-.3-2.600 1.400.6 1.100 2.600 2.300 2.600 2.300s2-1.200 2.600-2.300c.9-1.700-1-2.900-2.600-1.400z" fill="currentColor" stroke-width="1.200"/>'),
    book: wrap('<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h10"/>'),
    piano: wrap('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9 5v14M15 5v14"/><path d="M7.5 5v7M13.5 5v7M19 5v0" stroke-width="3"/>'),
    brush: wrap('<path d="M4 20c3 0 5-1 5-3.5L16.5 9a2.2 2.2 0 0 0-3-3L6 13.5C4.5 15 4 17 4 20z"/><path d="M14 8l2 2"/>'),
    house: wrap('<path d="M4 11l8-6.500 8 6.500"/><path d="M6 9.500V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.500"/><path d="M10 20v-5h4v5"/>'),
    gear: wrap('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>'),
    min: wrap('<path d="M6 12h12"/>'),
    close: wrap('<path d="M7 7l10 10M17 7L7 17"/>'),
    up: wrap('<path d="M6 15l6-6 6 6"/>'),
    ghost: wrap('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
    heart: wrap('<path d="M12 20s-7-4.4-9-9.2C1.7 7.600 4 5 6.800 5c2 0 3.300 1.100 5.200 3 1.900-1.900 3.200-3 5.200-3 2.800 0 5.100 2.600 3.800 5.800C19 15.600 12 20 12 20z"/>', 'currentColor'),
  };
})();
