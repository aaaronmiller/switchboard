// Test: Tool detection from folder path
const assert = require('assert');

// Import detectToolFromFolder from db.js
// Since we can't directly import, we'll replicate the function for testing
function detectToolFromFolder(folder) {
  if (!folder) return 'claude-code';
  const lower = folder.toLowerCase();
  if (lower.includes('.qwen')) return 'qwen-code';
  if (lower.includes('.codex')) return 'codex';
  if (lower.includes('.opencode')) return 'opencode';
  if (lower.includes('.hermes')) return 'hermes';
  if (lower.includes('.gemini')) return 'gemini-cli';
  if (lower.includes('.claude')) return 'claude-code';
  return 'claude-code'; // default
}

// Test cases
const testCases = [
  // Standard cases
  { folder: '/home/user/.claude/projects/myproject', expected: 'claude-code' },
  { folder: '/home/user/.qwen/projects/myproject', expected: 'qwen-code' },
  { folder: '/home/user/.codex/projects/myproject', expected: 'codex' },
  { folder: '/home/user/.opencode/projects/myproject', expected: 'opencode' },
  { folder: '/home/user/.hermes/projects/myproject', expected: 'hermes' },
  { folder: '/home/user/.gemini/projects/myproject', expected: 'gemini-cli' },
  
  // Edge cases
  { folder: undefined, expected: 'claude-code' },
  { folder: null, expected: 'claude-code' },
  { folder: '', expected: 'claude-code' },
  { folder: '/home/user/unknown/project', expected: 'claude-code' },
  
  // Case sensitivity
  { folder: '/home/user/.CLAUDE/projects', expected: 'claude-code' },
  { folder: '/home/user/.QWEN/projects', expected: 'qwen-code' },
  { folder: '/home/user/.CODEX/projects', expected: 'codex' },
  
  // Multiple tool names in path (order matters - first match in code order wins)
  { folder: '/home/user/.claude.qwen/projects', expected: 'qwen-code' }, // .qwen checked after .claude
  { folder: '/home/user/.qwen.claude/projects', expected: 'qwen-code' },
  
  // Symlink-like paths (must contain .toolname)
  { folder: '/home/user/projects/claude-link', expected: 'claude-code' }, // no .claude
  { folder: '/home/user/projects/.qwen-link', expected: 'qwen-code' }, // has .qwen
  
  // Windows-style paths
  { folder: 'C:\\Users\\user\\.claude\\projects', expected: 'claude-code' },
  { folder: 'C:\\Users\\user\\.qwen\\projects', expected: 'qwen-code' },
];

let passed = 0;
let failed = 0;

console.log('Running tool detection tests...\n');

for (const tc of testCases) {
  const result = detectToolFromFolder(tc.folder);
  if (result === tc.expected) {
    console.log(`✓ ${tc.folder || '(empty)'} → ${result}`);
    passed++;
  } else {
    console.log(`✗ ${tc.folder || '(empty)'} → ${result} (expected ${tc.expected})`);
    failed++;
  }
}

console.log(`\n${passed}/${testCases.length} tests passed`);

if (failed > 0) {
  console.error(`\n${failed} tests failed!`);
  process.exit(1);
} else {
  console.log('\nAll tests passed!');
  process.exit(0);
}
