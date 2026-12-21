// Streaming settings that are the TV's own.

/**
 * How far past the start of the next buffered range Shaka lands when it jumps a gap. Shaka's own
 * Tizen profile sets 2 seconds (`device/tizen.js`: "the video element often rounds the time we
 * want to set"), and the first buffered range of nearly every video starts a few hundredths of a
 * second after 0 (or after the saved position): the "gap" at the very start is jumped, and two
 * seconds of the video go with it, at every start and at every later gap. A tenth of a second
 * clears the rounding and costs a few frames.
 */
export const TV_GAP_PADDING = 0.1;
