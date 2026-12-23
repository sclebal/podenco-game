import * as THREE from 'three';

/** The painted scrubland is the game's style; ?style=simple brings back the previous one, for comparison. */
export const painted = typeof location !== 'undefined' && new URLSearchParams(location.search).get('style') !== 'simple';

// The palette is chosen by eye, as in an illustration: we work directly in sRGB.
// It goes before any colour, so main.ts imports this file first.
if (painted) THREE.ColorManagement.enabled = false;
