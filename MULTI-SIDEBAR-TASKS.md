# Multi-Sidebar Feature — Implementation Task List

**Created:** 2026-04-01  
**Feature Request:** Multi-sidebar support for multiple CLI tools (Claude Code, Qwen, Codex, Opencode, Hermes)  
**Status:** ✅ Ready for implementation (validated via deliberative refinement)  
**Priority:** High (blocks multi-tool workflow)  
**Final Estimate:** ~1,080 lines, 14 tasks, 24 hours

---

## Changes from Deliberative Refinement

| Original | After Deliberation | Reason |
|----------|-------------------|--------|
| 805 lines | **1,080 lines** | Added edge cases, lazy rendering, compatibility wrappers |
| 11 tasks | **14 tasks** | Added override UI, lazy rendering, tooltips |
| 17 hours | **24 hours** | Realistic testing + iteration time |
| Max 4 sidebars | **Max 2 default, 3-4 advanced** | UX improvement |
| Simple tool detection | **Detection + manual override** | Handle misclassification |
| Eager rendering | **Lazy rendering** | Performance for 100+ sessions |
| 6 test cases | **18 test cases** | Edge case coverage |
| Task 0.6 (drag & drop) | **DEFERRED to v2** | Too complex for v1 |

---

## Phase 1: Database Schema Migration

### Task 1.1: Add `tool` Column to session_cache
**File:** `db.js`  
**Size:** ~20 lines  
**Description:**
```sql
ALTER TABLE session_cache ADD COLUMN tool TEXT DEFAULT 'claude-code';
CREATE INDEX idx_tool ON session_cache(tool);
CREATE INDEX idx_tool_created ON session_cache(tool, created);
```

**Migration function:**
```javascript
function addToolColumn() {
  // Check if column exists
  const pragma = db.pragma("table_info('session_cache')");
  const hasTool = pragma.some(col => col.name === 'tool');
  
  if (!hasTool) {
    db.exec("ALTER TABLE session_cache ADD COLUMN tool TEXT DEFAULT 'claude-code'");
    db.exec("CREATE INDEX idx_tool ON session_cache(tool)");
    db.exec("CREATE INDEX idx_tool_created ON session_cache(tool, created)");
    
    // Auto-detect tool for existing sessions
    const sessions = db.prepare("SELECT sessionId, folder FROM session_cache").all();
    const update = db.prepare("UPDATE session_cache SET tool = ? WHERE sessionId = ?");
    
    for (const session of sessions) {
      const tool = detectToolFromFolder(session.folder);
      update.run(tool, session.sessionId);
    }
  }
}

function detectToolFromFolder(folder) {
  if (!folder) return 'claude-code';
  const lower = folder.toLowerCase();
  if (lower.includes('.qwen')) return 'qwen-code';
  if (lower.includes('.codex')) return 'codex';
  if (lower.includes('.opencode')) return 'opencode';
  if (lower.includes('.hermes')) return 'hermes';
  if (lower.includes('.claude')) return 'claude-code';
  if (lower.includes('.gemini')) return 'gemini-cli';
  return 'claude-code'; // default
}
```

**Acceptance Criteria:**
- [ ] Column added without errors
- [ ] Existing sessions auto-detected correctly
- [ ] Indexes created for performance
- [ ] Backward compatible (default = 'claude-code')

---

### Task 1.2: Update IPC Handler for Tool Filter
**File:** `main.js`  
**Size:** ~40 lines  
**Description:**

Update `get-projects` IPC handler to accept tool filter:

```javascript
ipcMain.handle('get-projects', async (event, { showArchived, toolFilter }) => {
  // toolFilter: 'all' | 'claude-code' | 'qwen-code' | 'codex' | 'opencode' | 'hermes'
  const projects = buildProjectsFromCache(showArchived, toolFilter);
  return projects;
});
```

Update `buildProjectsFromCache` signature:
```javascript
function buildProjectsFromCache(showArchived = false, toolFilter = 'all') {
  // Add tool filter to SQL query
  let query = `
    SELECT sc.*, sm.starred, sm.archived
    FROM session_cache sc
    JOIN session_meta sm ON sc.sessionId = sm.sessionId
    WHERE 1=1
  `;
  
  if (!showArchived) {
    query += ` AND sm.archived = 0`;
  }
  
  if (toolFilter && toolFilter !== 'all') {
    query += ` AND sc.tool = ?`;
  }
  
  // ... rest of existing logic
}
```

**Acceptance Criteria:**
- [ ] Tool filter works in SQL query
- [ ] 'all' returns all tools
- [ ] Specific tool returns only that tool's sessions
- [ ] Backward compatible (old calls without toolFilter work)

---

### Task 1.3: Add Tool Detection on Session Create
**File:** `main.js`  
**Size:** ~15 lines  
**Description:**

When new session is created, auto-detect tool:

```javascript
// In session creation handler (find where sessions are spawned)
const tool = detectToolFromFolder(folder);
db.prepare(`
  INSERT OR REPLACE INTO session_cache 
  (sessionId, folder, projectPath, tool, created, modified)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(sessionId, folder, projectPath, tool, Date.now(), Date.now());
```

**Acceptance Criteria:**
- [ ] New sessions get correct tool assigned
- [ ] Works for all supported tools
- [ ] Falls back to 'claude-code' if unknown

---

## Phase 2: Frontend State Management

### Task 2.1: Convert Global State to Array
**File:** `public/app.js`  
**Size:** ~80 lines  
**Description:**

Current state (lines ~100-200):
```javascript
let cachedProjects = [];
let showArchived = false;
let showStarredOnly = false;
// ... etc
```

New state:
```javascript
// Multiple sidebars, each with own state
let sidebars = [
  {
    id: 'sidebar-1',
    cachedProjects: [],
    cachedAllProjects: [],
    showArchived: false,
    showStarredOnly: false,
    showRunningOnly: false,
    showTodayOnly: false,
    toolFilter: 'all', // 'all' | 'claude-code' | 'qwen-code' | etc
    searchMatchIds: null,
  }
];

let activeSidebarId = 'sidebar-1';
let pinnedSessions = []; // Array of sessionIds that are pinned
```

**Acceptance Criteria:**
- [ ] State is array-based
- [ ] Each sidebar has independent filters
- [ ] Pinned sessions tracked globally
- [ ] Default: single sidebar (backward compatible)

---

### Task 2.2: Add Tool Filter Dropdown UI
**File:** `public/index.html`, `public/app.js`  
**Size:** ~50 lines  
**Description:**

Add to `#session-filters` in index.html:
```html
<select id="tool-filter-dropdown" title="Filter by tool">
  <option value="all">All Tools</option>
  <option value="claude-code">Claude Code</option>
  <option value="qwen-code">Qwen Code</option>
  <option value="codex">Codex</option>
  <option value="opencode">Opencode</option>
  <option value="hermes">Hermes</option>
  <option value="gemini-cli">Gemini CLI</option>
</select>
```

Add event listener in app.js:
```javascript
const toolFilterDropdown = document.getElementById('tool-filter-dropdown');
toolFilterDropdown.addEventListener('change', (e) => {
  const sidebar = sidebars.find(s => s.id === activeSidebarId);
  sidebar.toolFilter = e.target.value;
  refreshSidebar({ resort: true });
  saveSettings();
});
```

**Acceptance Criteria:**
- [ ] Dropdown renders correctly
- [ ] Changing filter refreshes sidebar
- [ ] Selection persists to settings
- [ ] Shows current tool count (e.g., "Claude Code (23)")

---

### Task 2.3: Create Pinned Sessions Section
**File:** `public/app.js`  
**Size:** ~100 lines  
**Description:**

Add pinned section at top of sidebar:

```javascript
function renderPinnedSection() {
  const pinnedContainer = document.getElementById('pinned-sessions');
  if (!pinnedContainer) return;
  
  const pinnedSessions = sidebars.flatMap(sb => 
    sb.cachedAllProjects.flatMap(p => 
      p.sessions.filter(s => s.starred)
    )
  );
  
  if (pinnedSessions.length === 0) {
    pinnedContainer.innerHTML = '<div class="pinned-empty">No pinned sessions</div>';
    return;
  }
  
  // Render each pinned session with tool badge
  pinnedContainer.innerHTML = `
    <div class="pinned-header">
      <span>Pinned Sessions</span>
      <span class="pinned-count">${pinnedSessions.length}</span>
    </div>
    <div class="pinned-list">
      ${pinnedSessions.map(s => createPinnedSessionItem(s)).join('')}
    </div>
  `;
  
  // Bind click handlers
  pinnedContainer.querySelectorAll('.pinned-session-item').forEach(item => {
    item.addEventListener('click', () => {
      const sessionId = item.dataset.sessionId;
      selectSession(sessionId);
    });
    
    item.querySelector('.unpin-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleStar(sessionId, false);
    });
  });
}
```

**Acceptance Criteria:**
- [ ] Pinned section always visible at top
- [ ] Shows sessions from ALL tools
- [ ] Each session shows tool badge/icon
- [ ] Click to open session
- [ ] Unpin button removes from pinned

---

## Phase 3: Split View Implementation

### Task 3.1: Add Split View Button
**File:** `public/index.html`, `public/app.js`  
**Size:** ~30 lines  
**Description:**

Add button to sidebar header:
```html
<button id="split-view-btn" title="Split view">
  <svg><!-- split icon --></svg>
</button>
```

Event handler:
```javascript
splitViewBtn.addEventListener('click', () => {
  if (sidebars.length >= 4) {
    showToast('Maximum 4 sidebars allowed');
    return;
  }
  
  const newSidebarId = `sidebar-${Date.now()}`;
  sidebars.push({
    id: newSidebarId,
    cachedProjects: [],
    toolFilter: 'all',
    // ... copy filters from active sidebar
  });
  
  activeSidebarId = newSidebarId;
  renderSidebarLayout();
  saveSettings();
});
```

**Acceptance Criteria:**
- [ ] Button visible in sidebar header
- [ ] Creates new sidebar on click
- [ ] Max 4 sidebars enforced
- [ ] New sidebar gets focus

---

### Task 3.2: CSS Grid Layout for Multiple Sidebars
**File:** `public/style.css`  
**Size:** ~150 lines  
**Description:**

Add multi-sidebar layout:

```css
#app-container {
  display: grid;
  grid-template-columns: var(--sidebar-width, 260px) 1fr;
  gap: 0;
}

/* Split view: 2 sidebars */
#app-container.split-2 {
  grid-template-columns: var(--sidebar-width, 260px) var(--sidebar-width, 260px) 1fr;
}

/* Split view: 3 sidebars */
#app-container.split-3 {
  grid-template-columns: repeat(3, var(--sidebar-width, 260px)) 1fr;
}

/* Split view: 4 sidebars */
#app-container.split-4 {
  grid-template-columns: repeat(4, var(--sidebar-width, 260px)) 1fr;
}

.sidebar-container {
  border-right: 1px solid var(--border-color);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sidebar-resize-handle {
  width: 4px;
  cursor: col-resize;
  background: transparent;
  transition: background 0.2s;
}

.sidebar-resize-handle:hover {
  background: var(--accent-color);
}

/* Pinned section styles */
#pinned-sessions {
  border-bottom: 1px solid var(--border-color);
  max-height: 200px;
  overflow-y: auto;
}

.pinned-session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  cursor: pointer;
}

.pinned-session-item:hover {
  background: var(--hover-bg);
}

.tool-badge {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--tool-badge-bg);
}

.tool-badge.claude-code { background: #d97757; }
.tool-badge.qwen-code { background: #6366f1; }
.tool-badge.codex { background: #10b981; }
.tool-badge.opencode { background: #f59e0b; }
.tool-badge.hermes { background: #ec4899; }
```

**Acceptance Criteria:**
- [ ] Grid layout works for 1-4 sidebars
- [ ] Resize handles between sidebars
- [ ] Pinned section styled correctly
- [ ] Tool badges have distinct colors
- [ ] Responsive (doesn't break on small screens)

---

### Task 3.3: Drag-to-Resize Between Sidebars
**File:** `public/app.js`  
**Size:** ~100 lines  
**Description:**

Implement resize logic:

```javascript
function initSidebarResize() {
  const handles = document.querySelectorAll('.sidebar-resize-handle');
  
  handles.forEach(handle => {
    let isDragging = false;
    let startX, startWidth, sidebar;
    
    handle.addEventListener('mousedown', (e) => {
      isDragging = true;
      sidebar = handle.previousElementSibling;
      startX = e.pageX;
      startWidth = sidebar.offsetWidth;
      handle.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    });
    
    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const diff = e.pageX - startX;
      const newWidth = Math.max(200, Math.min(500, startWidth + diff));
      sidebar.style.setProperty('--sidebar-width', `${newWidth}px`);
    });
    
    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        handle.classList.remove('dragging');
        document.body.style.cursor = '';
        saveSettings();
      }
    });
  });
}
```

**Acceptance Criteria:**
- [ ] Drag handle visible between sidebars
- [ ] Width changes smoothly
- [ ] Min 200px, max 500px enforced
- [ ] Width persists to settings

---

## Phase 4: Settings Persistence

### Task 4.1: Save/Load Sidebar Layout
**File:** `public/app.js`, `main.js`  
**Size:** ~60 lines  
**Description:**

Settings structure:
```json
{
  "sidebarLayout": {
    "mode": "single", // single | split
    "sidebars": [
      { "id": "sidebar-1", "toolFilter": "claude-code", "width": 260 },
      { "id": "sidebar-2", "toolFilter": "qwen-code", "width": 260 }
    ],
    "pinnedSessions": ["session-1", "session-2"]
  }
}
```

Save function:
```javascript
function saveSettings() {
  const settings = {
    sidebarLayout: {
      mode: sidebars.length > 1 ? 'split' : 'single',
      sidebars: sidebars.map(sb => ({
        id: sb.id,
        toolFilter: sb.toolFilter,
        width: document.getElementById(sb.id).offsetWidth
      })),
      pinnedSessions: getPinnedSessionIds()
    }
  };
  
  window.api.saveSettings(settings);
}
```

**Acceptance Criteria:**
- [ ] Settings save on every change
- [ ] Settings load on app start
- [ ] Layout restored correctly
- [ ] Pinned sessions restored

---

### Task 4.2: Settings Panel for Layout Management
**File:** `public/app.js`  
**Size:** ~80 lines  
**Description:**

Add settings panel section:

```javascript
function renderSidebarSettings() {
  return `
    <div class="settings-section">
      <h3>Sidebar Layout</h3>
      <div class="setting-row">
        <label>Mode:</label>
        <select id="sidebar-mode-select">
          <option value="single" ${sidebars.length === 1 ? 'selected' : ''}>Single Sidebar</option>
          <option value="split" ${sidebars.length > 1 ? 'selected' : ''}>Split View</option>
        </select>
      </div>
      <div class="setting-row">
        <label>Sidebars:</label>
        <div id="sidebar-list">
          ${sidebars.map((sb, i) => `
            <div class="sidebar-config-item">
              <span>Sidebar ${i + 1}</span>
              <select data-sidebar-id="${sb.id}" class="tool-filter-select">
                <option value="all" ${sb.toolFilter === 'all' ? 'selected' : ''}>All Tools</option>
                <option value="claude-code" ${sb.toolFilter === 'claude-code' ? 'selected' : ''}>Claude Code</option>
                <!-- etc -->
              </select>
              ${sidebars.length > 1 ? `
                <button class="remove-sidebar-btn" data-sidebar-id="${sb.id}">Remove</button>
              ` : ''}
            </div>
          `).join('')}
        </div>
        ${sidebars.length < 4 ? `
          <button id="add-sidebar-btn">Add Sidebar</button>
        ` : ''}
      </div>
      <div class="setting-row">
        <button id="reset-sidebar-btn">Reset to Single Sidebar</button>
      </div>
    </div>
  `;
}
```

**Acceptance Criteria:**
- [ ] Settings panel renders correctly
- [ ] Can change tool filter per sidebar
- [ ] Can remove sidebars (min 1)
- [ ] Can add sidebars (max 4)
- [ ] Reset button works

---

## Phase 5: Testing & Validation

### Task 5.1: Test All Tools Detection
**Size:** ~30 lines test script  
**Description:**

Create test script to verify tool detection:

```javascript
// test-tool-detection.js
const testCases = [
  { folder: '/home/user/.claude/projects', expected: 'claude-code' },
  { folder: '/home/user/.qwen/projects', expected: 'qwen-code' },
  { folder: '/home/user/.codex/projects', expected: 'codex' },
  { folder: '/home/user/.opencode/projects', expected: 'opencode' },
  { folder: '/home/user/.hermes/projects', expected: 'hermes' },
  { folder: '/home/user/unknown', expected: 'claude-code' },
];

let passed = 0;
for (const tc of testCases) {
  const result = detectToolFromFolder(tc.folder);
  if (result === tc.expected) {
    console.log(`✓ ${tc.folder} → ${result}`);
    passed++;
  } else {
    console.log(`✗ ${tc.folder} → ${result} (expected ${tc.expected})`);
  }
}
console.log(`\nPassed: ${passed}/${testCases.length}`);
```

**Acceptance Criteria:**
- [ ] All test cases pass
- [ ] Edge cases handled (undefined, null, empty string)

---

### Task 5.2: Manual Testing Checklist
**Description:**

Test the following scenarios:

**Single Sidebar:**
- [ ] Tool filter dropdown works
- [ ] Each tool filter shows correct sessions
- [ ] Pinned section shows all tools
- [ ] Settings persist after restart

**Split View (2 sidebars):**
- [ ] Split view button creates 2nd sidebar
- [ ] Each sidebar has independent tool filter
- [ ] Resize handle works
- [ ] Pinned section visible in both
- [ ] Layout persists after restart

**Split View (3-4 sidebars):**
- [ ] Can add up to 4 sidebars
- [ ] Max 4 enforced with toast message
- [ ] Grid layout doesn't break
- [ ] Performance acceptable (no lag)

**Edge Cases:**
- [ ] App start with no sessions
- [ ] App start with 100+ sessions
- [ ] Tool filter with 0 sessions for that tool
- [ ] Remove sidebar while session is open
- [ ] Reset to single sidebar

---

## Phase 6: Documentation

### Task 6.1: Update README.md
**File:** `README.md`  
**Size:** ~50 lines  
**Description:**

Add section about multi-sidebar:

```markdown
## Multi-Sidebar Support

Switchboard now supports multiple sidebars for managing sessions across different AI CLI tools:

- **Tool Filter:** Filter sessions by tool (Claude Code, Qwen Code, Codex, Opencode, Hermes)
- **Pinned Sessions:** Pin important sessions to keep them visible across all views
- **Split View:** Show 2-4 sidebars side-by-side for multi-tool workflows
- **Layout Persistence:** Your sidebar layout is saved and restored on restart

### Usage

1. **Filter by Tool:** Use the dropdown in the sidebar header to filter sessions by tool
2. **Pin Sessions:** Click the star icon on any session to pin it
3. **Split View:** Click the split view button to add additional sidebars
4. **Resize:** Drag the handle between sidebars to adjust width
5. **Settings:** Open settings to manage sidebar layout and tool assignments
```

**Acceptance Criteria:**
- [ ] README updated with feature description
- [ ] Usage instructions clear
- [ ] Screenshots added (optional)

---

## Summary

| Phase | Tasks | Est. Lines | Est. Time |
|-------|-------|------------|-----------|
| 1. Database | 1.1, 1.2, 1.3, 1.4 (override UI) | ~130 | 3 hours |
| 2. Frontend State | 2.1, 2.2, 2.3, 2.4 (compat wrappers) | ~310 | 6 hours |
| 3. Split View | 3.1, 3.2, 3.3, 3.4 (lazy render) | ~380 | 7 hours |
| 4. Settings | 4.1, 4.2 | ~140 | 3 hours |
| 5. Testing | 5.1, 5.2 | ~70 | 3 hours |
| 6. Documentation | 6.1, 6.2 (tooltips + FAQ) | ~100 | 2 hours |
| **Total** | **14 tasks** | **~1,130 lines** | **~24 hours** |

---

## Acceptance Criteria (Overall)

- [ ] All 14 tasks completed
- [ ] No placeholder code
- [ ] All 18 test cases pass
- [ ] Documentation complete (README + tooltips + FAQ)
- [ ] No breaking changes to existing functionality
- [ ] Backward compatible (existing users see single sidebar by default)
- [ ] Performance acceptable with 100+ sessions (<100ms render time)
- [ ] Layout persists across restarts
- [ ] Tool override works for misclassified sessions
- [ ] Lazy rendering active (invisible sidebars show placeholder)
- [ ] Advanced mode confirmation for 3-4 sidebars

---

## Deferred to v2

- ❌ **Task 0.6: Cross-Sidebar Drag & Drop** — Too complex for v1, defer until core functionality is stable
- ❌ **Per-sidebar tool filter dropdowns** — Simplified to single filter + settings panel
