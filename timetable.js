// timetable.js
const HOUR_MIN = 8;
const HOUR_MAX = 16;
const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat'];

/** Validate raw client payload. Returns {ok, cleaned} or {ok:false, error}. */
function validateSlots(raw) {
  if (!Array.isArray(raw)) return { ok:false, error:'freeSlots must be an array' };
  if (raw.length > DAYS.length * (HOUR_MAX - HOUR_MIN + 1))
    return { ok:false, error:'Too many slots' };

  const seen = new Set();
  const cleaned = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') return { ok:false, error:'Invalid slot' };
    const { day, hour } = s;
    if (!DAYS.includes(day)) return { ok:false, error:`Bad day: ${day}` };
    if (!Number.isInteger(hour) || hour < HOUR_MIN || hour > HOUR_MAX)
      return { ok:false, error:`Bad hour: ${hour}` };
    const k = `${day}:${hour}`;
    if (seen.has(k)) continue;
    seen.add(k);
    cleaned.push({ day, hour });
  }
  return { ok:true, cleaned };
}

/** Earliest hour the student is free on any day. No slots → free all day. */
function computeFreeAfter(slots) {
  if (!slots.length) return HOUR_MIN;
  return Math.min(...slots.map(s => s.hour));
}

function uniqueDays(slots) {
  return [...new Set(slots.map(s => s.day))];
}

/** Time-compatibility score for a posting vs a student's summary row. */
function matchTime(summary, posting) {
  const start     = Number(posting.startTime ?? posting.start_time ?? HOUR_MIN);
  const freeAfter = summary?.free_after ?? HOUR_MIN;

  const compatible = start >= freeAfter;
  const slack      = Math.max(0, start - freeAfter);
  const score      = compatible ? 50 + Math.min(slack, 20) : 0;

  return {
    compatible,
    score,
    reason: compatible
      ? `Starts ${start}:00 — you're free from ${freeAfter}:00`
      : `Starts ${start}:00 but you're only free from ${freeAfter}:00`
  };
}

module.exports = {
  HOUR_MIN, HOUR_MAX, DAYS,
  validateSlots, computeFreeAfter, uniqueDays, matchTime
};