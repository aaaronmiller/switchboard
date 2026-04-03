/**
 * Session Adapter Registry
 * 
 * Each adapter scans a CLI tool's session directory and returns lightweight
 * metadata objects for indexing. Does NOT parse full session content.
 * 
 * Schema returned per session:
 * {
 *   sessionId: string,       // filename/UUID
 *   tool: string,            // 'claude' | 'qwen' | 'codex' | 'hermes' | 'opencode'
 *   folder: string,          // project slug for Switchboard grouping
 *   projectPath: string,     // working directory
 *   summary: string,         // first ~120 chars of first prompt
 *   firstPrompt: string,     // full first prompt
 *   created: ISO date,       // file birth time
 *   modified: ISO date,      // file mtime
 *   messageCount: number,    // line count (for JSONL) or estimate
 *   fileSize: number,        // bytes
 *   gitInfo: object|null,    // { branch, ahead, behind, dirty, sha }
 * }
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Import individual adapters
const claudeAdapter = require('./claude');
const qwenAdapter = require('./qwen');
const codexAdapter = require('./codex');
const hermesAdapter = require('./hermes');
const opencodeAdapter = require('./opencode');

const ADAPTERS = [
  claudeAdapter,
  qwenAdapter,
  codexAdapter,
  hermesAdapter,
  opencodeAdapter,
];

/**
 * Get git info for a directory without network calls
 * Returns null if not a git repo or git not available
 */
function getGitInfo(dir) {
  try {
    if (!fs.existsSync(dir)) return null;
    
    // Check if it's a git repo
    execSync('git rev-parse --git-dir', { cwd: dir, stdio: 'pipe' });
    
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: dir, stdio: 'pipe' }).toString().trim();
    const sha = execSync('git rev-parse --short HEAD', { cwd: dir, stdio: 'pipe' }).toString().trim();
    
    // Ahead/behind (local only, no network)
    let ahead = 0, behind = 0;
    try {
      const count = execSync('git rev-list --count --left-right @{upstream}...HEAD', { cwd: dir, stdio: 'pipe' }).toString().trim();
      const [behindStr, aheadStr] = count.split('\t');
      ahead = parseInt(aheadStr) || 0;
      behind = parseInt(behindStr) || 0;
    } catch {
      // No upstream set
    }
    
    // Dirty files
    let dirty = 0;
    try {
      const status = execSync('git status --porcelain', { cwd: dir, stdio: 'pipe' }).toString().trim();
      dirty = status ? status.split('\n').length : 0;
    } catch {}
    
    return { branch, sha, ahead, behind, dirty };
  } catch {
    return null;
  }
}

/**
 * Scan all adapters and return session metadata
 * @param {object} options
 * @param {number} options.maxAgeDays - Only scan files newer than this (default: 0 = all)
 * @param {boolean} options.includeGit - Whether to compute git info (expensive, default: false)
 * @returns {Array} Array of session metadata objects
 */
async function scanAllSessions({ maxAgeDays = 0, includeGit = false } = {}) {
  const allSessions = [];
  
  for (const adapter of ADAPTERS) {
    try {
      const sessions = await adapter.scan({ maxAgeDays });
      
      // Add git info if requested
      if (includeGit) {
        for (const session of sessions) {
          if (session.projectPath) {
            session.gitInfo = getGitInfo(session.projectPath);
          }
        }
      }
      
      allSessions.push(...sessions);
    } catch (err) {
      console.warn(`[session-adapters] ${adapter.name} scan failed:`, err.message);
    }
  }
  
  return allSessions;
}

/**
 * Get resume command for a session
 * @param {object} session - Session metadata
 * @returns {string[]|null} - Command array or null if not supported
 */
function getResumeCommand(session) {
  const adapter = ADAPTERS.find(a => a.name === session.tool);
  if (!adapter || !adapter.getResumeCommand) return null;
  return adapter.getResumeCommand(session);
}

/**
 * Get supported tools
 */
function getSupportedTools() {
  return ADAPTERS.map(a => ({
    name: a.name,
    label: a.label,
    sessionCount: a.sessionCount || 0,
  }));
}

module.exports = {
  scanAllSessions,
  getResumeCommand,
  getSupportedTools,
  getGitInfo,
  ADAPTERS,
};
