// Zoho CRM Extractor - Popup Dashboard (Vanilla JS with React-like patterns)

(function() {
  'use strict';

  // ============================================
  // STATE MANAGEMENT
  // ============================================

  const state = {
    activeTab: 'leads',
    data: {
      leads: [],
      contacts: [],
      accounts: [],
      deals: [],
      tasks: []
    },
    lastSync: {
      leads: null,
      contacts: null,
      accounts: null,
      deals: null,
      tasks: null
    },
    searchQuery: '',
    isLoading: false,
    isExtracting: false,
    toast: null,
    showExportModal: false,
    currentModule: null
  };

  const MODULES = ['leads', 'contacts', 'accounts', 'deals', 'tasks'];

  // ============================================
  // UTILITY FUNCTIONS
  // ============================================

  function formatDate(timestamp) {
    if (!timestamp) return 'Never';
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return date.toLocaleDateString();
  }

  function formatAmount(amount) {
    if (amount === null || amount === undefined) return '-';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0
    }).format(amount);
  }

  function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function showToast(message, type = 'info') {
    state.toast = { message, type };
    render();
    setTimeout(() => {
      state.toast = null;
      render();
    }, 3000);
  }

  function downloadFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ============================================
  // DATA OPERATIONS
  // ============================================

  async function loadData() {
    state.isLoading = true;
    render();

    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_ALL_DATA' });
      if (response.success) {
        state.data = {
          leads: response.data.leads || [],
          contacts: response.data.contacts || [],
          accounts: response.data.accounts || [],
          deals: response.data.deals || [],
          tasks: response.data.tasks || []
        };
        state.lastSync = response.data.lastSync || {};
      }
    } catch (error) {
      console.error('Failed to load data:', error);
      showToast('Failed to load data', 'error');
    }

    state.isLoading = false;
    render();
  }

  async function extractCurrentModule() {
    state.isExtracting = true;
    render();

    try {
      // Get current tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (!tab.url?.match(/zoho\.(com|in)\/crm/)) {
        showToast('Please navigate to Zoho CRM', 'error');
        state.isExtracting = false;
        render();
        return;
      }

      // Trigger extraction
      const response = await chrome.runtime.sendMessage({
        type: 'TRIGGER_EXTRACTION',
        payload: { tabId: tab.id }
      });

      if (response.success) {
        showToast(`Extracted ${response.count} ${response.module}`, 'success');
        state.activeTab = response.module;
        await loadData();
      } else {
        showToast(response.error || 'Extraction failed', 'error');
      }
    } catch (error) {
      console.error('Extraction error:', error);
      showToast('Extraction failed. Refresh the page.', 'error');
    }

    state.isExtracting = false;
    render();
  }

  async function deleteRecord(module, id) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'DELETE_RECORD',
        payload: { module, id }
      });

      if (response.success) {
        state.data[module] = state.data[module].filter(r => r.id !== id);
        showToast('Record deleted', 'success');
        render();
      }
    } catch (error) {
      showToast('Failed to delete', 'error');
    }
  }

  async function clearModuleData(module) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CLEAR_MODULE',
        payload: { module }
      });

      if (response.success) {
        state.data[module] = [];
        state.lastSync[module] = null;
        showToast(`All ${module} cleared`, 'success');
        render();
      }
    } catch (error) {
      showToast('Failed to clear', 'error');
    }
  }

  async function exportData(format) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'EXPORT_DATA',
        payload: { format }
      });

      if (response.success) {
        if (format === 'json') {
          downloadFile(response.data, 'zoho-crm-export.json', 'application/json');
        } else if (format === 'csv') {
          // Download each module as separate CSV
          for (const [module, csv] of Object.entries(response.data)) {
            if (csv) {
              downloadFile(csv, `zoho-${module}.csv`, 'text/csv');
            }
          }
        }
        showToast('Export complete', 'success');
      }
    } catch (error) {
      showToast('Export failed', 'error');
    }

    state.showExportModal = false;
    render();
  }

  async function detectCurrentModule() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab.url?.includes('zoho.com/crm')) {
        const response = await chrome.tabs.sendMessage(tab.id, { action: 'GET_CURRENT_MODULE' });
        state.currentModule = response.module;
      }
    } catch (error) {
      state.currentModule = null;
    }
    render();
  }

  // ============================================
  // FILTERING
  // ============================================

  function getFilteredRecords(module) {
    const records = state.data[module] || [];
    if (!state.searchQuery) return records;

    const query = state.searchQuery.toLowerCase();
    return records.filter(record => {
      return Object.values(record).some(value => {
        if (typeof value === 'string') {
          return value.toLowerCase().includes(query);
        }
        if (typeof value === 'number') {
          return value.toString().includes(query);
        }
        return false;
      });
    });
  }

  // ============================================
  // RENDER FUNCTIONS
  // ============================================

  function renderHeader() {
    return `
      <div class="header">
        <div class="header-title">
          <div class="header-logo">📊</div>
          <h1>Zoho CRM Extractor</h1>
        </div>
        <div class="header-actions">
          <button class="icon-btn" id="exportBtn" title="Export Data">📥</button>
        </div>
      </div>
    `;
  }

  function renderTabs() {
    return `
      <div class="tabs">
        ${MODULES.map(module => `
          <button class="tab ${state.activeTab === module ? 'active' : ''}" data-tab="${module}">
            ${module.charAt(0).toUpperCase() + module.slice(1)}
            <span class="tab-count">${state.data[module]?.length || 0}</span>
          </button>
        `).join('')}
      </div>
    `;
  }

  function renderSearchBar() {
    return `
      <div class="search-bar">
        <div class="search-input-wrapper">
          <span class="search-icon">🔍</span>
          <input 
            type="text" 
            class="search-input" 
            id="searchInput"
            placeholder="Search ${state.activeTab}..."
            value="${escapeHtml(state.searchQuery)}"
          >
        </div>
      </div>
    `;
  }

  function renderLeadCard(record) {
    return `
      <div class="record-card">
        <div class="record-header">
          <span class="record-name">${escapeHtml(record.name || 'Unnamed Lead')}</span>
          <button class="record-delete" data-module="leads" data-id="${record.id}" title="Delete">🗑️</button>
        </div>
        <div class="record-details">
          <div class="record-field">
            <span class="field-label">Company</span>
            <span class="field-value">${escapeHtml(record.company) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Email</span>
            <span class="field-value">${escapeHtml(record.email) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Phone</span>
            <span class="field-value">${escapeHtml(record.phone) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Source</span>
            <span class="field-value">${escapeHtml(record.leadSource) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Owner</span>
            <span class="field-value">${escapeHtml(record.owner) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Created</span>
            <span class="field-value">${escapeHtml(record.createdDate) || '-'}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderContactCard(record) {
    return `
      <div class="record-card">
        <div class="record-header">
          <span class="record-name">${escapeHtml(record.name || 'Unnamed Contact')}</span>
          <button class="record-delete" data-module="contacts" data-id="${record.id}" title="Delete">🗑️</button>
        </div>
        <div class="record-details">
          <div class="record-field">
            <span class="field-label">Account</span>
            <span class="field-value">${escapeHtml(record.account) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Email</span>
            <span class="field-value">${escapeHtml(record.email) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Phone</span>
            <span class="field-value">${escapeHtml(record.phone) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Owner</span>
            <span class="field-value">${escapeHtml(record.owner) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Created</span>
            <span class="field-value">${escapeHtml(record.createdDate) || '-'}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderAccountCard(record) {
    return `
      <div class="record-card">
        <div class="record-header">
          <span class="record-name">${escapeHtml(record.name || 'Unnamed Account')}</span>
          <button class="record-delete" data-module="accounts" data-id="${record.id}" title="Delete">🗑️</button>
        </div>
        <div class="record-details">
          <div class="record-field">
            <span class="field-label">Phone</span>
            <span class="field-value">${escapeHtml(record.phone) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Website</span>
            <span class="field-value">${escapeHtml(record.website) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Owner</span>
            <span class="field-value">${escapeHtml(record.owner) || '-'}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderDealCard(record) {
    const stageClass = record.stage?.toLowerCase().includes('won') ? 'closed-won' : 
                       record.stage?.toLowerCase().includes('lost') ? 'closed-lost' : '';
    return `
      <div class="deal-card">
        <div class="record-header">
          <span class="record-name">${escapeHtml(record.name || 'Unnamed Deal')}</span>
          <button class="record-delete" data-module="deals" data-id="${record.id}" title="Delete">🗑️</button>
        </div>
        <div class="record-details">
          <div class="record-field">
            <span class="field-label">Stage</span>
            <span class="stage-badge ${stageClass}">${escapeHtml(record.stage) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Closing Date</span>
            <span class="field-value">${escapeHtml(record.closingDate) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Owner</span>
            <span class="field-value">${escapeHtml(record.owner) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Account</span>
            <span class="field-value">${escapeHtml(record.account) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Contact</span>
            <span class="field-value">${escapeHtml(record.contact) || '-'}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderDealsContent() {
    const deals = getFilteredRecords('deals');
    
    if (deals.length === 0) {
      return renderEmptyState('deals');
    }

    // Group deals by pipeline
    const pipelineGroups = {};
    deals.forEach(deal => {
      const pipeline = deal.pipeline || 'Default Pipeline';
      if (!pipelineGroups[pipeline]) {
        pipelineGroups[pipeline] = [];
      }
      pipelineGroups[pipeline].push(deal);
    });

    return Object.entries(pipelineGroups).map(([pipeline, pipelineDeals]) => `
      <div class="pipeline-group">
        <div class="pipeline-header">
          <span>📊 ${escapeHtml(pipeline)}</span>
          <span class="pipeline-count">${pipelineDeals.length} deals</span>
        </div>
        <div class="pipeline-deals">
          ${pipelineDeals.map(renderDealCard).join('')}
        </div>
      </div>
    `).join('');
  }

  function renderTaskCard(record) {
    return `
      <div class="record-card">
        <div class="record-header">
          <span class="record-name">${escapeHtml(record.subject || 'Unnamed Task')}</span>
          <button class="record-delete" data-module="tasks" data-id="${record.id}" title="Delete">🗑️</button>
        </div>
        <div class="record-details">
          <div class="record-field">
            <span class="field-label">Due Date</span>
            <span class="field-value">${escapeHtml(record.dueDate) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Status</span>
            <span class="field-value">${escapeHtml(record.status) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Priority</span>
            <span class="field-value">${escapeHtml(record.priority) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Contact Name</span>
            <span class="field-value">${escapeHtml(record.contact) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Related To</span>
            <span class="field-value">${escapeHtml(record.relatedTo) || '-'}</span>
          </div>
          <div class="record-field">
            <span class="field-label">Assignee</span>
            <span class="field-value">${escapeHtml(record.assignee) || '-'}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderEmptyState(module) {
    return `
      <div class="empty-state">
        <div class="empty-icon">📭</div>
        <div class="empty-title">No ${module} found</div>
        <div class="empty-text">
          ${state.searchQuery 
            ? 'Try adjusting your search query' 
            : `Navigate to ${module} in Zoho CRM and click "Extract Current Module"`}
        </div>
      </div>
    `;
  }

  function renderContent() {
    if (state.isLoading) {
      return `<div class="content"><div class="loading"><div class="spinner"></div></div></div>`;
    }

    const module = state.activeTab;
    const records = getFilteredRecords(module);

    if (records.length === 0) {
      return `<div class="content">${renderEmptyState(module)}</div>`;
    }

    let content = '';
    
    if (module === 'deals') {
      content = renderDealsContent();
    } else {
      const renderCard = {
        leads: renderLeadCard,
        contacts: renderContactCard,
        accounts: renderAccountCard,
        tasks: renderTaskCard
      }[module];

      content = `<div class="record-list">${records.map(renderCard).join('')}</div>`;
    }

    return `<div class="content">${content}</div>`;
  }

  function renderFooter() {
    const lastSync = state.lastSync[state.activeTab];
    const moduleText = state.currentModule 
      ? `Detected: ${state.currentModule.charAt(0).toUpperCase() + state.currentModule.slice(1)}`
      : 'Open Zoho CRM';
    const recordCount = state.data[state.activeTab]?.length || 0;

    return `
      <div class="footer">
        <div class="sync-info">
          <span>Last sync: ${formatDate(lastSync)}</span>
          <span>${moduleText}</span>
        </div>
        <div class="btn-row">
          <button class="extract-btn" id="extractBtn" ${state.isExtracting ? 'disabled' : ''}>
            ${state.isExtracting ? '⏳ Extracting...' : '🔄 Extract Current Module'}
          </button>
          <button class="clear-btn" id="clearBtn" ${recordCount === 0 ? 'disabled' : ''}>
            🗑️ Clear ${state.activeTab.charAt(0).toUpperCase() + state.activeTab.slice(1)}
          </button>
        </div>
      </div>
    `;
  }

  function renderToast() {
    if (!state.toast) return '';
    return `<div class="toast ${state.toast.type}">${escapeHtml(state.toast.message)}</div>`;
  }

  function renderExportModal() {
    if (!state.showExportModal) return '';
    return `
      <div class="modal-overlay" id="modalOverlay">
        <div class="modal">
          <h3>Export Data</h3>
          <div class="modal-btns">
            <button class="modal-btn" id="exportJson">📄 JSON</button>
            <button class="modal-btn primary" id="exportCsv">📊 CSV</button>
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('root');
    root.innerHTML = `
      ${renderHeader()}
      ${renderTabs()}
      ${renderSearchBar()}
      ${renderContent()}
      ${renderFooter()}
      ${renderToast()}
      ${renderExportModal()}
    `;

    attachEventListeners();
  }

  // ============================================
  // EVENT LISTENERS
  // ============================================

  function attachEventListeners() {
    // Tab clicks
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        state.activeTab = tab.dataset.tab;
        state.searchQuery = '';
        render();
      });
    });

    // Search input
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        render();
        // Refocus input after render
        document.getElementById('searchInput')?.focus();
      });
    }

    // Extract button
    const extractBtn = document.getElementById('extractBtn');
    if (extractBtn) {
      extractBtn.addEventListener('click', extractCurrentModule);
    }

    // Clear button
    const clearBtn = document.getElementById('clearBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (confirm(`Clear all ${state.activeTab}? This cannot be undone.`)) {
          clearModuleData(state.activeTab);
        }
      });
    }

    // Export button (header)
    const exportHeaderBtn = document.querySelector('#exportBtn');
    if (exportHeaderBtn) {
      exportHeaderBtn.addEventListener('click', () => {
        state.showExportModal = true;
        render();
      });
    }

    // Delete buttons
    document.querySelectorAll('.record-delete').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const module = btn.dataset.module;
        const id = btn.dataset.id;
        if (confirm('Delete this record?')) {
          deleteRecord(module, id);
        }
      });
    });

    // Modal actions
    const modalOverlay = document.getElementById('modalOverlay');
    if (modalOverlay) {
      modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) {
          state.showExportModal = false;
          render();
        }
      });
    }

    const exportJsonBtn = document.getElementById('exportJson');
    if (exportJsonBtn) {
      exportJsonBtn.addEventListener('click', () => exportData('json'));
    }

    const exportCsvBtn = document.getElementById('exportCsv');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', () => exportData('csv'));
    }
  }

  // ============================================
  // STORAGE CHANGE LISTENER (Real-time sync)
  // ============================================

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.zoho_data) {
      const newData = changes.zoho_data.newValue;
      if (newData) {
        state.data = {
          leads: newData.leads || [],
          contacts: newData.contacts || [],
          accounts: newData.accounts || [],
          deals: newData.deals || [],
          tasks: newData.tasks || []
        };
        state.lastSync = newData.lastSync || {};
        render();
      }
    }
  });

  // ============================================
  // INITIALIZATION
  // ============================================

  document.addEventListener('DOMContentLoaded', async () => {
    render();
    await loadData();
    await detectCurrentModule();
  });

})();
