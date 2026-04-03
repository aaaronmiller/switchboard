/**
 * Hermes Agent Session Adapter
 * 
 * Source: ~/.hermes/sessions/session_<timestamp>_<id>.json
 * Format: Full JSON (not JSONL)
 * 
 * Note: Hermes has record_sessions: false by default, so only 2 sessions exist.
 * User should enable record_sessions in config for full history.
 * 
 * Lightweight scan: reads JSON, extracts first user message, gets file stats.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const HERMES_DIR = path.join(os.homedir(), '.hermes', 'sessions');

function scan({ maxAgeDays = 0 } = {}) {
  const sessions = [];
  
  if (!fs.existsSync(HERMES_DIR)) return sessions;
  
  const cutoffDate = maxAgeDays > 0 
    ? new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000) 
    : null;
  
  const files = fs.readdirSync(HERMES_DIR).filter(f => f.startsWith('session_') && f.endsWith('.json'));
  
  for (const file of files) {
    const filePath = path.join(HERMES_DIR, file);
    const stat = fs.statSync(filePath);
    
    if (cutoffDate && stat.mtime < cutoffDate) continue;
    
    const sessionId = path.basename(file, '.json');
    
    let summary = '';
    let firstPrompt = '';
    let messageCount = 0;
    let cwd = null;
    
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      
      // Extract first user message from request body
      if (data.request?.body?.messages) {
        const messages = data.request.body.messages;
        const firstUserMsg = messages.find(m => m.role === 'user');
        if (firstUserMsg) {
          const text = typeof firstUserMsg.content === 'string' 
            ? firstUserMsg.content 
            : (firstUserMsg.content?.[0]?.text || '');
          summary = text.slice(0, 120);
          firstPrompt = text;
        }
      }
      
      // Get cwd from request body if available
      cwd = data.request?.body?.cwd || data.cwd || null;
      
      // Estimate message count from messages array
      if (data.request?.body?.messages) {
        messageCount = data.request.body.messages.length;
      }
    } catch {}
    
    if (!summary || messageCount < 1) continue;
    
    const folder = cwd 
      ? cwd.replace(/[\/]/g, '-').replace(/^-/, '-') 
      : 'hermes';
    
    sessions.push({
      sessionId,
      tool: 'hermes',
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
  // Hermes supports explicit session resume
  if (session.sessionId) {
    return ['hermes', '--session-id', session.sessionId];
  }
  if (session.projectPath) {
    return ['hermes', '--cwd', session.projectPath];
  }
  return ['hermes'];
}

module.exports = {
  name: 'hermes',
  label: 'Hermes Agent',
  scan,
  getResumeCommand,
};
