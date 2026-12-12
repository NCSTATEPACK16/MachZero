/**
 * The mix (IMPLEMENTATION §M6d step 5): every level M6 sets, in one table, so later tuning is one file. v1's own
 * recipes (`sfx/v1Sounds.ts`, the engine's formulas in `RaceSounds`) keep v1's numbers; what is here scales the M6
 * parts around them.
 */
import type { WorldId } from '../content/worlds';
import type { EngineClass } from './EngineVoice';

/**
 * The whole mix, after the master's compressor (§M6d's mix pass; SPEC §8.6: −18 LUFS at the default sliders). An
 * autopilot race on Neon Bay at the default sliders measured −13.2 LUFS integrated on the perf overlay's meter
 * without it: v1's effects at race speed (the wind above all) are loud, and v1's compressor holds them there.
 */
export const OUTPUT_TRIM = 0.575;

/** The buses (§M6.1): the music's fixed trim against the effects (−6 dB), the ui and the ambience against EFFECTS. */
export const MUSIC_TRIM = 0.5;
export const UI_LEVEL = 0.7;
export const AMBIENCE_LEVEL = 0.35;

/** Each M6 preset's playback level (the one-shots, the loops of the telegraphs and the ice, the menu sounds). */
export const PRESET_LEVELS = {
  respawn: 0.22,
  'jump.launch': 0.35,
  'jump.land': 0.5,
  'ice.crackle': 0.16,
  'wind.gust': 0.32,
  'gate.hit': 0.55,
  'debris.hit': 0.45,
  'lightning.hit': 0.45,
  'geyser.hit': 0.5,
  'jet.hit': 0.5,
  'gate.rumble': 0.3,
  'lightning.charge': 0.2,
  'lightning.bolt': 0.6,
  'geyser.rumble': 0.32,
  'geyser.erupt': 0.55,
  'jet.hiss': 0.22,
  'jet.fire': 0.55,
  'ui.move': 0.12,
  'ui.confirm': 0.16,
  'ui.back': 0.15,
  'ui.slider': 0.1,
  'ui.tab': 0.14,
  'ui.locked': 0.22,
  'ui.buy': 0.2,
  'ui.equip': 0.25,
  'ui.deny': 0.18,
  'ui.tally': 0.12,
  'ui.coin': 0.2,
  'ui.tutorial': 0.16,
  'ui.sparkle': 0.15,
  // BF.3: the wall impacts, 4 dB apart (the prototypes' −9, −5 and −1 dB), three variants each at one level. Within a
  // tier the gain scales with the closing speed (RaceSounds, WALL_GAIN_FLOOR). Set by balance, not by peak: scenario
  // A's margins over the engine and wind at 140 m/s (SPEC §15.4; wallMix.spec), the bed being about 6 dB hotter than
  // the prototype's. A slam runs above full scale on its own; the master's compressor, limiter and soft clip hold the
  // output under −1 dBTP (the owner's call, 2026-12-12).
  'wall.tap': 0.61,
  'wall.tap.2': 0.61,
  'wall.tap.3': 0.61,
  'wall.knock': 0.96,
  'wall.knock.2': 0.96,
  'wall.knock.3': 0.96,
  'wall.slam': 1.53,
  'wall.slam.2': 1.53,
  'wall.slam.3': 1.53,
  // The scrape loop and its sparks at a full slide (140 m/s); WallVoice shapes them down from there.
  'wall.scrape': 1.2,
  'wall.sparks': 0.6,
  // BF.4: the health warning. Priority 0, never ducked; the klaxon louder as it gets critical.
  'energy.sting': 0.4,
  'energy.klaxon': 0.32,
  'energy.klaxon.critical': 0.4,
} as const;

/** A wall impact's gain at the bottom of its tier's speed range (× the level; 1 at the top). */
export const WALL_GAIN_FLOOR = 0.7;

/**
 * The engine per class, × v1's level (Balanced is v1 exactly). Measured (M6d, each voice rendered in an
 * OfflineAudioContext at cruise, top speed, boost and idle): Light read 1.3 dB under Balanced and Heavy 3.7 dB over
 * (its drive and its louder sub), at every speed within 0.5 dB; these trims bring both to Balanced's loudness, so the
 * class changes the sound, not the level.
 */
export const ENGINE_TRIM: Readonly<Record<EngineClass, number>> = { light: 1.16, balanced: 1, heavy: 0.65 };

/** A rival engine: × its engine level × v1's nearness (§M6d: nearness × 0.6). */
export const RIVAL_LEVEL = 0.6;
/**
 * A rival voice's two oscillators run at full level (the player's engine mixes its layers at 0.5, 0.4 and 0.32):
 * measured at the same pitch, cutoff and level, the rival voice read 3.9 dB over Balanced. This brings it to the
 * player's engine, so RIVAL_LEVEL is relative to what the player hears of their own.
 */
export const RIVAL_MATCH = 0.64;

/** Each world's ambience loop (normalised to −18 LUFS in the render), × the ambience bus. */
export const AMBIENCE_TRIM: Readonly<Record<WorldId, number>> = {
  'neon-bay': 1,
  'sunset-mesa': 1,
  'cryo-station': 1,
  'jade-ruins': 1,
  'orbital-ring': 1,
  'tempest-spire': 1,
  'cinder-forge': 1,
  'abyss-line': 1,
};

/** The crowd's loop at the start line, × the ambience bus. */
export const CROWD_LEVEL = 1;

/** The echo in Cryo Station's pipe and on Abyss Line's Spine (§M6.1, §M6d): the send, its delay and its loop. */
export const ECHO = { send: 0.35, delay: 0.09, feedback: 0.35, lowpass: 2500, rise: 0.2, fall: 0.4 } as const;
