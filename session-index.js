/**
 * Session Index
 * 
 * Lightweight CSV-based cache for session metadata.
 * Only re-scans sessions where file mtime has changed.
 * Only runs git commands when mtime differs from last scan.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const INDEX_DIR = path.join(os.homedir(), '.switchboard');
const INDEX_FILE = path.join(INDEX_DIR, 'session-index.csv');

if (!fs.existsSync(INDEX_DIR)) fs.mkdirSync(INDEX_DIR, { recursive: true });

const HEADERS = [
  'sessionId', 'tool', 'folder', 'projectPath', 'summary', 'firstPrompt',
  'created', 'modified', 'messageCount', 'fileSize',
  'gitBranch', 'gitAhead', 'gitBehind', 'gitDirty', 'gitSha',
  'lastScanMtime'
];

/**
 * Escape a value for CSV (always quote to handle commas safely)
 */
function csvEscape(val) {
  if (!val) return '""';
  return '"' + String(val).replace(/"/g, '""') + '"';
}

/**
 * Parse a single CSV line (handles quoted fields with commas)
 */
function parseCSVLine(line) {
  const values = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];
    
    if (inQuotes) {
      if (char === '"' && next === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        values.push(current);
        current = '';
      } else {
        current += char;
      }
    }
  }
  values.push(current);
  return values;
}

function loadIndex() {
  if (!fs.existsSync(INDEX_FILE)) return [];
  
  const content = fs.readFileSync(INDEX_FILE, 'utf8');
  const lines = content.trim().split('\n').filter(l => l.trim());
  if (lines.length < 2) return [];
  
  // Skip header line
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const row = {};
    HEADERS.forEach((h, idx) => {
      row[h] = values[idx] || '';
    });
    rows.push(row);
  }
  
  return rows;
}

function saveIndex(rows) {
  const lines = [HEADERS.join(',')];
  
  for (const row of rows) {
    const values = HEADERS.map(h => {
      let val = row[h] || '';
      // Strip newlines to keep CSV valid
      val = String(val).replace(/\n/g, ' ').replace(/\r/g, '');
      return csvEscape(val);
    });
    lines.push(values.join(','));
  }
  
  fs.writeFileSync(INDEX_FILE, lines.join('\n') + '\n', 'utf8');
}

/**
 * Incremental scan: only process sessions where mtime changed
 */
function updateIndex(newSessions) {
  const existing = loadIndex();
  const existingMap = new Map();
  
  for (const row of existing) {
    const key = `${row.tool}:${row.sessionId}`;
    existingMap.set(key, row);
  }
  
  const updatedRows = [];
  let changedCount = 0;
  let unchangedCount = 0;
  
  for (const session of newSessions) {
    const key = `${session.tool}:${session.sessionId}`;
    const existingRow = existingMap.get(key);
    
    const currentMtime = session.modified;
    const lastScanMtime = existingRow?.lastScanMtime || '';
    
    if (existingRow && currentMtime === lastScanMtime) {
      // File hasn't changed - keep existing row (preserves git info)
      updatedRows.push(existingRow);
      unchangedCount++;
    } else {
      // File is new or changed - update row
      const row = {
        sessionId: session.sessionId,
        tool: session.tool,
        folder: session.folder,
        projectPath: session.projectPath || '',
        summary: (session.summary || '').slice(0, 120),
        firstPrompt: (session.firstPrompt || '').slice(0, 500),
        created: session.created,
        modified: session.modified,
        messageCount: session.messageCount,
        fileSize: session.fileSize,
        gitBranch: session.gitInfo?.branch || existingRow?.gitBranch || '',
        gitAhead: session.gitInfo?.ahead ?? existingRow?.gitAhead ?? '',
        gitBehind: session.gitInfo?.behind ?? existingRow?.gitBehind ?? '',
        gitDirty: session.gitInfo?.dirty ?? existingRow?.gitDirty ?? '',
        gitSha: session.gitInfo?.sha || existingRow?.gitSha || '',
        lastScanMtime: currentMtime,
      };
      
      updatedRows.push(row);
      changedCount++;
    }
    
    existingMap.delete(key);
  }
  
  saveIndex(updatedRows);
  
  return {
    total: updatedRows.length,
    changed: changedCount,
    unchanged: unchangedCount,
    removed: existingMap.size,
  };
}

/**
 * Get all sessions from index with optional filters
 */
function getSessions({ tool, hoursAgo, search } = {}) {
  const rows = loadIndex();
  
  let filtered = rows.filter(r => r.tool && r.sessionId); // Skip malformed rows
  
  if (tool) {
    filtered = filtered.filter(r => r.tool === tool);
  }
  
  if (hoursAgo) {
    const cutoff = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
    filtered = filtered.filter(r => new Date(r.modified) >= cutoff);
  }
  
  if (search) {
    const query = search.toLowerCase();
    filtered = filtered.filter(r => 
      (r.summary || '').toLowerCase().includes(query) ||
      (r.firstPrompt || '').toLowerCase().includes(query) ||
      (r.folder || '').toLowerCase().includes(query)
    );
  }
  
  filtered.sort((a, b) => new Date(b.modified) - new Date(a.modified));
  
  return filtered;
}

/**
 * Get time-based groups for "Older Sessions" expandable view
 */
function getGroupedSessions() {
  const all = getSessions();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const thisWeekStart = new Date(today.getTime() - today.getDay() * 24 * 60 * 60 * 1000);
  const lastWeekStart = new Date(thisWeekStart.getTime() - 7 * 24 * 60 * 60 * 1000);
  
  const groups = { today: [], yesterday: [], thisWeek: [], lastWeek: [], older: [] };
  
  for (const session of all) {
    const modified = new Date(session.modified);
    if (modified >= today) groups.today.push(session);
    else if (modified >= yesterday) groups.yesterday.push(session);
    else if (modified >= thisWeekStart) groups.thisWeek.push(session);
    else if (modified >= lastWeekStart) groups.lastWeek.push(session);
    else groups.older.push(session);
  }
  
  return groups;
}

function getSession(tool, sessionId) {
  const rows = loadIndex();
  return rows.find(r => r.tool === tool && r.sessionId === sessionId) || null;
}

function clearIndex() {
  if (fs.existsSync(INDEX_FILE)) fs.unlinkSync(INDEX_FILE);
}

function getStats() {
  const rows = loadIndex().filter(r => r.tool && r.sessionId);
  const byTool = {};
  const byDay = {};
  
  for (const row of rows) {
    byTool[row.tool] = (byTool[row.tool] || 0) + 1;
    const day = row.modified?.slice(0, 10) || 'unknown';
    byDay[day] = (byDay[day] || 0) + 1;
  }
  
  return {
    total: rows.length,
    byTool,
    byDay: Object.entries(byDay).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7),
    lastModified: rows.length > 0 ? rows.reduce((a, b) => 
      new Date(a.modified) > new Date(b.modified) ? a : b
    ).modified : null,
  };
}

module.exports = {
  loadIndex,
  saveIndex,
  updateIndex,
  getSessions,
  getGroupedSessions,
  getSession,
  clearIndex,
  getStats,
};
