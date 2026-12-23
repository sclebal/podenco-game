// Every tunable value of the prototype. The test panel changes them live.
export const config = {
  dog: {
    runSpeed: 8.5, // m/s
    sprintSpeed: 11.5,
    accel: 14, // m/s²
    decel: 18,
    turnSlow: 200, // degrees/s, standing still
    turnRun: 160,
    turnSprint: 90,
    turnAir: 90, // you can correct in the air, but less than on the ground
    turnResponse: 14, // how quickly turning responds
    radius: 0.3,
  },
  breath: {
    max: 7, // s of sprint
    recoverTime: 5, // s to refill it without sprinting
    jumpCost: 1,
    exhaustedUntil: 0.8, // exhausted: no sprint until this much is recovered
  },
  jump: { height: 0.9, airTime: 0.7 },
  rabbit: {
    speed: 8, // m/s
    burstSpeed: 11.5, // when setting off and after each swerve
    burstTime: 0.8, // s
    flushSpeed: 14, // m/s: it shoots out of the bramble, faster than any dog...
    flushTime: 1, // ...for this many s, and without swerving
    turnRate: 200, // degrees/s when not swerving
    dodgeTurnRate: 800, // degrees/s during the swerve
    dodgeDistance: 4, // swerves with a dog closer than this
    dodgeMin: 60, // degrees
    dodgeMax: 110,
    dodgeCooldown: 1.5, // s
    dodgeHold: 0.7, // s it keeps the new heading before reorienting
    scrubSlow: 0.1,
    boltDistance: 9, // sets off with a dog closer than this...
    boltDelay: 2.5, // ...or once this time has passed
  },
  trail: { life: 12, spacing: 0.5, dodgeGap: 3, smellRadius: 1.5 },
  hunt: { captureDistance: 0.9, sightDistance: 50, warnAfter: 4, loseAfter: 8 },
  rival: {
    reaction: 0.28, // s
    maxPace: 1.85, // 2 would be a full sprint
    cutChance: 0.35, // chance of cutting the corner after each swerve if it is ahead...
    cutBehind: 0.85, // ...and if you are
  },
  bark: { near: 0.32, far: 0.75, range: 35 }, // s between barks; m at which it barks on seeing the rabbit
  search: {
    enabled: true, // false: starts straight in the chase
    denFrom: 48, // m from the start to the rabbit's bramble, at least
    denTo: 78,
    spacing: 14, // minimum m between brambles you can enter
    reach: 3.5, // m from the bramble's edge at which a jump straight ahead goes in
    flushDelay: 0.15, // s from the dog landing inside until the rabbit comes out
    grace: 0.5, // s with no catch after flushing the rabbit
    printSpacing: 1.2, // m between tracks
    bend: 22, // m the trail strays either side of the straight line
    breaks: 4, // breaks in each trail
    gapMin: 12, // m the rabbit leaps at a break
    gapMax: 17,
    sense: 4, // m at which a new stretch is noticed
    scent: 16, // further m at which the scent already pulls the nose towards that stretch
    helpAfter: 6, // s without progress until that reach starts to grow...
    helpGrow: 1.5, // ...and by how much, in m/s
    follow: 2.5, // m at which you count as being on a track
    guide: 'fringe' as 'fringe' | 'ring', // at a break: specks to be found, or the ring pointing to the side
    fringe: 7, // m either side of the next stretch that the specks reach
    fringeSee: 6, // m at which a speck is visible
    prints: true, // the tracks are drawn; false: only the scent ring guides
    printsFar: 6, // m at which they are visible...
    printsAhead: 16, // ...and ahead, on the stretch being followed: a second and a half at a run
    ring: 1.3, // m of scent ring radius; 0: no ring
    walkSpeed: 5, // m/s: below this, the dog lowers its nose
    markTime: 1, // s the packmate barks at the bramble before going in
    markBark: 0.6, // s between barks when standing
    rivalPolicy: 'fringe' as 'fringe' | 'circle', // the packmate looks for specks too; 'circle': goes round blindly
    rivalThink: 1, // s the packmate takes to react to a break
    rivalPace: 0.85,
  },
  score: { capture: 100, rivalCapture: 40, dodge: 10, approach: 5, approachAt: 6, rearmAt: 12 },
  terrain: { scrubSlow: 0.12, streamSlow: 0.5, climbSlow: 0.4 },
  // loss: speed lost head-on; slideTurn: degrees/s when rounding in contact; ahead and aheadTurn: seconds
  // in advance and degrees/s with which it starts to dodge; backTurn: degrees/s with which it recovers its heading
  bump: { loss: 0.35, slideTurn: 420, ahead: 0.3, aheadTurn: 170, backTurn: 200 },
  camera: {
    mode: 'third' as 'first' | 'third' | 'fixed',
    // From above and never turning. The centre moves ahead towards the rabbit when it is in sight.
    fixed: { tilt: 45, distance: 13, fov: 40, bob: 0, lead: 0.45, leadMax: 5, leadEase: 3 },
    first: { height: 0.45, forward: 0.38, pitch: -3, fov: 80, bob: 0.02 },
    third: { height: 2.1, distance: 3.3, lookAhead: 5, lag: 8, fov: 68, bob: 0 },
    // Against motion sickness: less peripheral view, less background and no change of field of view when sprinting.
    calm: true,
    calmThird: { height: 2.3, distance: 4.4, lookAhead: 3.5, fov: 55, lag: 12, bob: 0 },
    sprintFov: 6, // extra degrees when sprinting
  },
  sound: {
    ambience: 1, animals: 1.5, rabbit: 0.8, barks: 1.6, // volumes; 1 is normal
    ownBark: 1,
    music: 1,
    near: 3, // m up to which a bark plays at full level
    rolloff: 0.85, // how it falls off with distance; 1 is like the open air
    echo: 1, // echo off the hillsides
  },
  render: { maxPixelRatioTouch: 1.5, maxPixelRatioDesktop: 2, fogNear: 25, fogFar: 105, calmFogNear: 18, calmFogFar: 65, fixedFogNear: 26, fixedFogFar: 70 },
};
export type Config = typeof config;
