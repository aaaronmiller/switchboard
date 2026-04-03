/**
 * Qwen Code Session Adapter
 * 
 * Source: ~/.qwen/projects/<folder>/chats/<session-id>.jsonl
 * Format: JSONL, same structure as Claude Code
 * 
 * Lightweight scan: reads first line for summary, counts lines, gets file stats.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const QWEN_DIR = path.join(os.homedir(), '.qwen', 'projects');

function scan({ maxAgeDays = 0 } = {}) {
  const sessions = [];
  
  if (!fs.existsSync(QWEN_DIR)) return sessions;
  
  const cutoffDate = maxAgeDays > 0 
    ? new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000) 
    : null;
  
  const folders = fs.readdirSync(QWEN_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);
  
  for (const folder of folders) {
    const chatsPath = path.join(QWEN_DIR, folder, 'chats');
    if (!fs.existsSync(chatsPath)) continue;
    
    const files = fs.readdirSync(chatsPath).filter(f => f.endsWith('.jsonl'));
    
    for (const file of files) {
      const filePath = path.join(chatsPath, file);
      const stat = fs.statSync(filePath);
      
      if (cutoffDate && stat.mtime < cutoffDate) continue;
      
      const sessionId = path.basename(file, '.jsonl');
      
      let summary = '';
      let firstPrompt = '';
      let messageCount = 0;
      let gitBranch = null;
      
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        const lines = content.split('\n').filter(Boolean);
        messageCount = lines.length;
        
        // Find first user message
        for (const line of lines) {
          try {
            const entry = JSON.parse(line);
            if (!gitBranch) gitBranch = entry.gitBranch || null;
            
            if (entry.type === 'user' && entry.message) {
              // Qwen uses message.parts[0].text format
              let text = '';
              if (typeof entry.message === 'string') {
                text = entry.message;
              } else if (entry.message.content) {
                text = entry.message.content;
              } else if (entry.message.parts && entry.message.parts[0]) {
                text = entry.message.parts[0].text || '';
              }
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
        tool: 'qwen',
        folder,
        projectPath: null,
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
  // Qwen Code auto-resumes by working directory
  if (session.projectPath) {
    return ['qwen', '--cwd', session.projectPath];
  }
  return ['qwen'];
}

module.exports = {
  name: 'qwen',
  label: 'Qwen Code',
  scan,
  getResumeCommand,
};
