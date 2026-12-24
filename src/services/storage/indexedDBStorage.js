/**
 * IndexedDB Storage Service (Free Tier)
 *
 * Uses localforage for IndexedDB access with localStorage-like API.
 * Provides ~50MB+ storage compared to localStorage's 5-10MB limit.
 */

import localforage from 'localforage';

// Debug logging flag - set to true to see all storage operations
let DEBUG = true;

const log = (...args) => {
  if (DEBUG) console.log('[IndexedDB]', ...args);
};

// Configure localforage instance for dynasties
const dynastyStore = localforage.createInstance({
  name: 'CFBDynastyTracker',
  storeName: 'dynasties',
  description: 'Dynasty data storage for CFB Dynasty Tracker'
});

// Storage key (matches old localStorage key for potential migration)
const DYNASTIES_KEY = 'cfb-dynasties';

// Rolling local backups (safeguard against a bad write or a browser clear).
// A ring of the last few known-good non-empty snapshots, kept under a
// separate key so a wipe of the primary key doesn't take them with it in
// the same operation. Throttled so rapid saves don't churn the ring.
const BACKUPS_KEY = 'cfb-dynasties-backups';
const MAX_BACKUPS = 3;
const BACKUP_MIN_INTERVAL_MS = 10 * 60 * 1000; // at most one snapshot / 10 min

// Snapshot the known-good state we're about to persist. Best-effort: a
// backup failure must never block or fail the real save.
async function maybeSnapshotBackup(dynasties) {
  try {
    if (!Array.isArray(dynasties) || dynasties.length === 0) return;
    const backups = (await dynastyStore.getItem(BACKUPS_KEY)) || [];
    const last = backups[backups.length - 1];
    if (last && typeof last.ts === 'number' && Date.now() - last.ts < BACKUP_MIN_INTERVAL_MS) {
      return; // throttled — a recent snapshot already covers this window
    }
    backups.push({ ts: Date.now(), dynasties });
    while (backups.length > MAX_BACKUPS) backups.shift();
    await dynastyStore.setItem(BACKUPS_KEY, backups);
  } catch (e) {
    console.warn('[IndexedDB] backup snapshot failed (non-fatal):', e?.message || e);
  }
}

// Reads and changes take turns. A change reads the whole list, edits it and
// writes it back, so two at once would lose the first one's edit. A turn stops
// waiting after a while: one wedged read must not block every later save.
const TURN_WAIT_MS = 10000;
let lastTurn = Promise.resolve();

function inTurn(job) {
  let timer;
  const waited = new Promise((resolve) => { timer = setTimeout(resolve, TURN_WAIT_MS); });
  const run = Promise.race([lastTurn, waited]).then(() => { clearTimeout(timer); return job(); });
  lastTurn = run.catch(() => {});
  return run;
}

// Every save leaves a new mark here. localStorage tells the other tabs about it
// at once, and a tab that was asleep can compare it with the last mark it knew.
export const CHANGE_MARK_KEY = 'cfb-dynasties-changed';
let changedInAnotherTab = false;

let knownMark = null;
const readMark = () => {
  try { return localStorage.getItem(CHANGE_MARK_KEY); } catch { return knownMark; }
};
knownMark = readMark();

function checkMark() {
  const mark = readMark();
  if (mark !== knownMark) changedInAnotherTab = true;
  knownMark = mark;
}

function leaveMark() {
  checkMark();
  knownMark = `${Date.now()}-${Math.random()}`;
  try { localStorage.setItem(CHANGE_MARK_KEY, knownMark); } catch { /* saves are merged without it */ }
}

// Throws when the store can't be read: "couldn't read" must not look like "empty".
async function readList() {
  const dynasties = await dynastyStore.getItem(DYNASTIES_KEY);
  return (dynasties || []).map(d => ({ ...d, storageType: 'local' }));
}

async function writeList(dynasties, { allowEmpty = false } = {}) {
  const list = Array.isArray(dynasties) ? dynasties : [];

  // DATA-LOSS GUARD: refuse to overwrite a non-empty store with an empty
  // array unless the caller explicitly intends it. Only a genuine "deleted my
  // last dynasty" / clearAll passes allowEmpty, so blocking the rest is safe.
  if (list.length === 0 && !allowEmpty) {
    const existing = await dynastyStore.getItem(DYNASTIES_KEY);
    if (Array.isArray(existing) && existing.length > 0) {
      console.error(`[IndexedDB] BLOCKED empty overwrite of ${existing.length} existing dynasties (pass { allowEmpty: true } for an intentional clear).`);
      throw new Error('Refusing to overwrite existing local dynasties with an empty list');
    }
  }

  // Snapshot the good state into the rolling backup ring BEFORE the write,
  // so even a corrupt write leaves a recoverable prior copy. Throttled and
  // best-effort — never blocks the real save.
  await maybeSnapshotBackup(list);

  await dynastyStore.setItem(DYNASTIES_KEY, list);
  leaveMark();
}

/**
 * IndexedDB Storage Implementation
 *
 * All methods are async and return Promises.
 * Data structure is identical to Firebase storage for easy migration.
 */
export const indexedDBStorage = {
  /**
   * Get all dynasties from IndexedDB. Throws when they can't be read.
   * @returns {Promise<Array>} Array of dynasty objects
   */
  async readDynasties() {
    return inTurn(readList);
  },

  /** Whether another tab saved since this one last called readOtherTabSaves(). */
  changedInAnotherTab() {
    checkMark();
    return changedInAnotherTab;
  },

  async readOtherTabSaves() {
    changedInAnotherTab = false;
    try {
      return await this.readDynasties();
    } catch (error) {
      changedInAnotherTab = true;
      throw error;
    }
  },

  /**
   * Get all dynasties from IndexedDB, or [] when they can't be read.
   * @returns {Promise<Array>} Array of dynasty objects
   */
  async getDynasties() {
    try {
      const dynasties = await this.readDynasties();
      log(`getDynasties() returned ${dynasties.length} dynasties`);
      return dynasties;
    } catch (error) {
      console.error('[IndexedDB] Error getting dynasties:', error);
      return [];
    }
  },

  /**
   * Change the stored list: `change` gets what is on disk now and returns the
   * new list. Nothing is written when every dynasty in it is the one it got.
   * Use this for every edit; saveDynasties() with a list held in memory drops
   * what was saved since.
   * @param {(dynasties: Array) => Array} change
   * @param {Object} [options] - see saveDynasties
   * @returns {Promise<Array>} the stored list
   */
  async changeDynasties(change, options) {
    return inTurn(async () => {
      const current = await readList();
      const next = change(current);
      const unchanged = next.length === current.length && next.every((d, i) => d === current[i]);
      if (!unchanged) await writeList(next, options);
      return next;
    });
  },

  /**
   * Save all dynasties to IndexedDB
   * @param {Array} dynasties - Array of dynasty objects
   * @param {Object} [options]
   * @param {boolean} [options.allowEmpty] - Permit overwriting a non-empty
   *   store with an empty array. Only the intentional-clear paths
   *   (deleteDynasty removing the last dynasty, clearAll) pass this.
   * @returns {Promise<void>}
   */
  async saveDynasties(dynasties, options = {}) {
    try {
      log(`saveDynasties() called with ${dynasties?.length || 0} dynasties`);
      await inTurn(() => writeList(dynasties, options));
    } catch (error) {
      console.error('[IndexedDB] Error saving dynasties:', error);
      throw error;
    }
  },

  /**
   * List the rolling local backup snapshots (newest last).
   * @returns {Promise<Array<{ts:number, dynasties:Array}>>}
   */
  async getBackups() {
    try {
      const backups = await dynastyStore.getItem(BACKUPS_KEY);
      return Array.isArray(backups) ? backups : [];
    } catch (error) {
      console.error('[IndexedDB] Error reading backups:', error);
      return [];
    }
  },

  /**
   * Restore a backup snapshot by timestamp. MERGES the snapshot's local
   * dynasties into the current store by id (snapshot wins on conflict) so a
   * restore can only ADD/repair dynasties, never delete ones created since.
   * @param {number} ts - The snapshot's ts (from getBackups)
   * @returns {Promise<{restored:number}>}
   */
  async restoreBackup(ts) {
    const backups = await this.getBackups();
    const snap = backups.find(b => Number(b.ts) === Number(ts));
    if (!snap || !Array.isArray(snap.dynasties)) {
      throw new Error('Backup snapshot not found');
    }
    await this.changeDynasties(current => {
      const byId = new Map(current.map(d => [String(d.id), d]));
      for (const d of snap.dynasties) {
        if (d && d.id != null) byId.set(String(d.id), d);
      }
      return [...byId.values()];
    });
    return { restored: snap.dynasties.length };
  },

  /**
   * Get a single dynasty by ID
   * @param {string} dynastyId - Dynasty ID
   * @returns {Promise<Object|null>} Dynasty object or null
   */
  async getDynasty(dynastyId) {
    try {
      log(`getDynasty(${dynastyId}) called`);
      const dynasties = await this.getDynasties();
      const dynasty = dynasties.find(d => String(d.id) === String(dynastyId)) || null;
      log(`getDynasty(${dynastyId}) found: ${dynasty ? dynasty.name : 'null'}`);
      return dynasty;
    } catch (error) {
      console.error('[IndexedDB] Error getting dynasty:', error);
      return null;
    }
  },

  /**
   * Create a new dynasty
   * @param {Object} dynasty - Dynasty object (must include id)
   * @returns {Promise<Object>} Created dynasty
   */
  async createDynasty(dynasty) {
    try {
      log(`createDynasty() called for "${dynasty.name}"`);
      await this.changeDynasties(dynasties => [...dynasties, dynasty]);
      log(`createDynasty() complete - id: ${dynasty.id}`);
      return dynasty;
    } catch (error) {
      console.error('[IndexedDB] Error creating dynasty:', error);
      throw error;
    }
  },

  /**
   * Update a dynasty by ID
   * @param {string} dynastyId - Dynasty ID
   * @param {Object} updates - Partial updates to apply
   * @returns {Promise<Object>} Updated dynasty
   */
  async updateDynasty(dynastyId, updates) {
    try {
      log(`updateDynasty(${dynastyId}) called with keys:`, Object.keys(updates));
      let updated;
      await this.changeDynasties(dynasties => {
        const index = dynasties.findIndex(d => String(d.id) === String(dynastyId));

        if (index === -1) {
          throw new Error(`Dynasty ${dynastyId} not found`);
        }

        // Apply updates (supports dot notation for nested fields)
        updated = { ...dynasties[index] };

        for (const [key, value] of Object.entries(updates)) {
          if (key.includes('.')) {
            // Handle dot notation (e.g., 'preseasonSetup.scheduleEntered')
            const parts = key.split('.');
            let obj = updated;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!obj[parts[i]]) obj[parts[i]] = {};
              obj = obj[parts[i]];
            }
            obj[parts[parts.length - 1]] = value;
          } else {
            updated[key] = value;
          }
        }

        return dynasties.map((d, i) => (i === index ? updated : d));
      });
      log(`updateDynasty(${dynastyId}) complete`);
      return updated;
    } catch (error) {
      console.error('[IndexedDB] Error updating dynasty:', error);
      throw error;
    }
  },

  /**
   * Delete a dynasty by ID
   * @param {string} dynastyId - Dynasty ID
   * @returns {Promise<void>}
   */
  async deleteDynasty(dynastyId) {
    try {
      log(`deleteDynasty(${dynastyId}) called`);
      // allowEmpty: deleting the last dynasty legitimately leaves nothing.
      await this.changeDynasties(
        dynasties => dynasties.filter(d => String(d.id) !== String(dynastyId)),
        { allowEmpty: true }
      );
      log(`deleteDynasty(${dynastyId}) complete`);
    } catch (error) {
      console.error('[IndexedDB] Error deleting dynasty:', error);
      throw error;
    }
  },

  /**
   * Clear all dynasty data
   * @returns {Promise<void>}
   */
  async clearAll() {
    try {
      log('clearAll() called');
      await inTurn(() => dynastyStore.removeItem(DYNASTIES_KEY));
      log('clearAll() complete');
    } catch (error) {
      console.error('[IndexedDB] Error clearing data:', error);
      throw error;
    }
  },

  /**
   * Set debug mode
   * @param {boolean} enabled - Whether to enable debug logging
   */
  setDebug(enabled) {
    DEBUG = enabled;
    log(`Debug mode ${enabled ? 'enabled' : 'disabled'}`);
  },

  /**
   * Check if IndexedDB is available
   * @returns {Promise<boolean>}
   */
  async isAvailable() {
    try {
      await dynastyStore.setItem('__test__', true);
      await dynastyStore.removeItem('__test__');
      return true;
    } catch (error) {
      console.error('[IndexedDB] Storage not available:', error);
      return false;
    }
  },

  /**
   * Get storage usage info
   * @returns {Promise<Object>} { used, quota, percent }
   */
  async getStorageInfo() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const { usage, quota } = await navigator.storage.estimate();
        return {
          used: usage,
          quota: quota,
          percent: ((usage / quota) * 100).toFixed(2)
        };
      }
      return { used: 0, quota: 0, percent: 0 };
    } catch (error) {
      console.error('[IndexedDB] Error getting storage info:', error);
      return { used: 0, quota: 0, percent: 0 };
    }
  },

  /**
   * Migrate data from localStorage to IndexedDB
   * Call this once on app init to migrate existing localStorage users
   * @returns {Promise<boolean>} True if migration occurred
   */
  async migrateFromLocalStorage() {
    try {
      const localData = localStorage.getItem('cfb-dynasties');
      if (!localData) return false;

      const dynasties = JSON.parse(localData);
      let hadData = false;
      await this.changeDynasties(current => {
        hadData = current.length > 0;
        return hadData ? current : dynasties;
      });
      if (hadData) {
        // Already have data in IndexedDB, don't overwrite
        console.log('[IndexedDB] Data already exists, skipping migration');
        return false;
      }

      // Optionally remove localStorage after successful migration
      // localStorage.removeItem('cfb-dynasties');

      console.log('[IndexedDB] Successfully migrated from localStorage');
      return true;
    } catch (error) {
      console.error('[IndexedDB] Migration from localStorage failed:', error);
      return false;
    }
  }
};

export default indexedDBStorage;
