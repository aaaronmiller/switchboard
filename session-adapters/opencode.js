/**
 * Opencode Session Adapter
 * 
 * Source: ~/.local/share/opencode/log/YYYY-MM-DDTHHMMSS.log
 * Format: Plain text structured logs with INFO/ERROR prefix
 * 
 * Note: Opencode also has SQLite at ~/.local/share/opencode/opencode.db
 * but tables may be empty or in migration state.
 * 
 * Lightweight scan: reads first few lines for session info, gets file stats.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const OPENCODE_LOG_DIR = path.join(os.homedir(), '.local', 'share', 'opencode', 'log');

function scan({ maxAgeDays = 0 } = {}) {
  const sessions = [];
  
  if (!fs.existsSync(OPENCODE_LOG_DIR)) return sessions;
  
  const cutoffDate = maxAgeDays > 0 
    ? new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000) 
    : null;
  
  const files = fs.readdirSync(OPENCODE_LOG_DIR).filter(f => f.endsWith('.log'));
  
  for (const file of files) {
    const filePath = path.join(OPENCODE_LOG_DIR, file);
    const stat = fs.statSync(filePath);
    
    if (cutoffDate && stat.mtime < cutoffDate) continue;
    
    const sessionId = path.basename(file, '.log');
    
    let summary = '';
    let firstPrompt = '';
    let messageCount = 0;
    let cwd = null;
    
    try {
      // Read first 50 lines to find session info
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n').slice(0, 50);
      messageCount = content.split('\n').filter(Boolean).length;
      
      // Look for session start or user input in first lines
      for (const line of lines) {
        // Opencode logs have format: INFO timestamp service key=value
        if (line.includes('user') || line.includes('prompt') || line.includes('input')) {
          // Extract text after key=value
          const match = line.match(/(?:content|prompt|input)="([^"]+)"/);
          if (match) {
            summary = match[1].slice(0, 120);
            firstPrompt = match[1];
            break;
          }
        }
        
        // Look for cwd
        if (!cwd) {
          const cwdMatch = line.match(/cwd="([^"]+)"/);
          if (cwdMatch) cwd = cwdMatch[1];
        }
      }
      
      // If no structured match, use first non-empty line as summary
      if (!summary) {
        for (const line of lines) {
          if (line.trim() && !line.startsWith('INFO') && !line.startsWith('ERROR')) {
            summary = line.slice(0, 120);
            firstPrompt = line;
            break;
          }
        }
      }
    } catch {}
    
    if (!summary || messageCount < 1) continue;
    
    const folder = cwd 
      ? cwd.replace(/[\/]/g, '-').replace(/^-/, '-') 
      : 'opencode';
    
    sessions.push({
      sessionId,
      tool: 'opencode',
      folder,
      projectPath: cwd,
      summary,
      firstPrompt,
      created: stat.birthtime.toISOString(),
      modified: stat.mtime.toISOString(),
      messageCount,
      fileSize: stat.size,
      gitBranch: null,
    });
  }
  
  return sessions;
}

function getResumeCommand(session) {
  // Opencode doesn't have explicit resume
  if (session.projectPath) {
    return ['opencode', '--cwd', session.projectPath];
  }
  return ['opencode'];
}

module.exports = {
  name: 'opencode',
  label: 'Opencode',
  scan,
  getResumeCommand,
};
