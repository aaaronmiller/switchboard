/**
 * Claude Code Session Adapter
 * 
 * Source: ~/.claude/projects/<folder>/<session-id>.jsonl
 * Format: JSONL, one JSON object per line
 * 
 * Lightweight scan: reads first line for summary, counts lines for messageCount,
 * gets file stats for created/modified/size.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude', 'projects');

function scan({ maxAgeDays = 0 } = {}) {
  const sessions = [];
  
  if (!fs.existsSync(CLAUDE_DIR)) return sessions;
  
  const cutoffDate = maxAgeDays > 0 
    ? new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000) 
    : null;
  
  const folders = fs.readdirSync(CLAUDE_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);
  
  for (const folder of folders) {
    const folderPath = path.join(CLAUDE_DIR, folder);
    const files = fs.readdirSync(folderPath).filter(f => f.endsWith('.jsonl'));
    
    for (const file of files) {
      const filePath = path.join(folderPath, file);
      const stat = fs.statSync(filePath);
      
      // Skip old files if maxAgeDays set
      if (cutoffDate && stat.mtime < cutoffDate) continue;
      
      const sessionId = path.basename(file, '.jsonl');
      
      // Read first line for summary
      let summary = '';
      let firstPrompt = '';
      let messageCount = 0;
      let gitBranch = null;
      
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        const lines = content.split('\n').filter(Boolean);
        messageCount = lines.length;
        
        // Find first user message (skip file-history-snapshot, etc.)
        for (const line of lines) {
          try {
            const entry = JSON.parse(line);
            if (!gitBranch) gitBranch = entry.gitBranch || null;
            
            if (entry.type === 'user' && entry.message) {
              const text = typeof entry.message === 'string' 
                ? entry.message 
                : (entry.message.content || '');
              if (text) {
                summary = text.slice(0, 120);
                firstPrompt = text;
                break;
              }
            }
          } catch {}
        }
      } catch {}
      
      if (!summary || messageCount < 1) continue;
      
      sessions.push({
        sessionId,
        tool: 'claude',
        folder,
        projectPath: null, // Will be resolved by caller if needed
        summary,
        firstPrompt,
        created: stat.birthtime.toISOString(),
        modified: stat.mtime.toISOString(),
        messageCount,
        fileSize: stat.size,
        gitBranch,
      });
    }
  }
  
  return sessions;
}

function getResumeCommand(session) {
  // Claude Code auto-resumes by working directory
  // If we have projectPath, open terminal there
  if (session.projectPath) {
    return ['claude', '--cwd', session.projectPath];
  }
  return ['claude'];
}

module.exports = {
  name: 'claude',
  label: 'Claude Code',
  scan,
  getResumeCommand,
};
