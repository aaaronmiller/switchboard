/**
 * Codex CLI Session Adapter
 * 
 * Source: ~/.codex/sessions/YYYY/MM/DD/rollout-<timestamp>-<uuid>.jsonl
 * Format: JSONL with session_meta, response_item, event_msg, turn_context types
 * 
 * User messages are in response_item lines with role: "user" and content as array.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const CODEX_DIR = path.join(os.homedir(), '.codex', 'sessions');

function scan({ maxAgeDays = 0 } = {}) {
  const sessions = [];
  
  if (!fs.existsSync(CODEX_DIR)) return sessions;
  
  const cutoffDate = maxAgeDays > 0 
    ? new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000) 
    : null;
  
  function scanDir(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        scanDir(fullPath);
      } else if (entry.name.endsWith('.jsonl') && entry.name.startsWith('rollout-')) {
        const stat = fs.statSync(fullPath);
        
        if (cutoffDate && stat.mtime < cutoffDate) continue;
        
        const sessionId = path.basename(entry.name, '.jsonl');
        
        let summary = '';
        let firstPrompt = '';
        let messageCount = 0;
        let cwd = null;
        
        try {
          const content = fs.readFileSync(fullPath, 'utf8');
          const lines = content.split('\n').filter(Boolean);
          messageCount = lines.length;
          
          for (const line of lines) {
            try {
              const parsed = JSON.parse(line);
              
              // Get cwd from session_meta
              if (!cwd && parsed.type === 'session_meta' && parsed.payload) {
                cwd = parsed.payload.cwd || null;
              }
              
              // Get first user message from response_item
              if (!summary && parsed.type === 'response_item' && parsed.payload?.role === 'user') {
                const contentArr = parsed.payload.content || [];
                const textPart = contentArr.find(c => c.type === 'input_text');
                if (textPart && textPart.text) {
                  summary = textPart.text.slice(0, 120);
                  firstPrompt = textPart.text;
                }
              }
            } catch {}
          }
        } catch {}
        
        if (!summary || messageCount < 1) continue;
        
        const folder = cwd 
          ? cwd.replace(/[\/]/g, '-').replace(/^-/, '-') 
          : path.relative(CODEX_DIR, path.dirname(fullPath)).replace(/\//g, '-');
        
        sessions.push({
          sessionId,
          tool: 'codex',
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
    }
  }
  
  scanDir(CODEX_DIR);
  
  return sessions;
}

function getResumeCommand(session) {
  if (session.projectPath) {
    return ['codex', '--cwd', session.projectPath];
  }
  return ['codex'];
}

module.exports = {
  name: 'codex',
  label: 'Codex CLI',
  scan,
  getResumeCommand,
};
