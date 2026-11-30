// activity.js
const pool = require('./db');

/**
 * Insert an activity_log row. Fire-and-forget (never throws to caller).
 */
async function logActivity({ userId = null, actorName = null, action, text, status = 'Live' }) {
  try {
    await pool.execute(
      `INSERT INTO activity_log (user_id, actor_name, action, text, status)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, actorName, action, text, status]
    );
  } catch (e) {
    console.error('logActivity failed:', e.message);
  }
}

module.exports = { logActivity };