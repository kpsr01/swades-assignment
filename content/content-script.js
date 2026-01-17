// Zoho CRM Data Extractor - Content Script
// Handles DOM scraping and extraction from Zoho CRM pages

(function() {
  'use strict';

  // Prevent multiple injections
  if (window.__zohoExtractorLoaded) return;
  window.__zohoExtractorLoaded = true;

  // ============================================
  // SHADOW DOM STATUS INDICATOR
  // ============================================
  
  class StatusIndicator {
    constructor() {
      this.container = null;
      this.shadowRoot = null;
      this.init();
    }

    init() {
      this.container = document.createElement('div');
      this.container.id = 'zoho-extractor-indicator';
      this.shadowRoot = this.container.attachShadow({ mode: 'closed' });
      
      const styles = `
        .indicator {
          position: fixed;
          top: 20px;
          right: 20px;
          padding: 12px 20px;
          border-radius: 8px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 14px;
          font-weight: 500;
          z-index: 999999;
          display: flex;
          align-items: center;
          gap: 10px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          transition: all 0.3s ease;
          opacity: 0;
          transform: translateY(-20px);
        }
        .indicator.show {
          opacity: 1;
          transform: translateY(0);
        }
        .indicator.extracting {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
        }
        .indicator.success {
          background: linear-gradient(135deg, #11998e 0%, #38ef7d 100%);
          color: white;
        }
        .indicator.error {
          background: linear-gradient(135deg, #eb3349 0%, #f45c43 100%);
          color: white;
        }
        .spinner {
          width: 18px;
          height: 18px;
          border: 2px solid rgba(255,255,255,0.3);
          border-top-color: white;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .icon {
          font-size: 18px;
        }
        .module-badge {
          background: rgba(255,255,255,0.2);
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 12px;
          text-transform: uppercase;
        }
      `;

      this.shadowRoot.innerHTML = `
        <style>${styles}</style>
        <div class="indicator" id="statusBox">
          <span id="iconSpan"></span>
          <span id="messageSpan"></span>
          <span class="module-badge" id="moduleBadge"></span>
        </div>
      `;

      document.body.appendChild(this.container);
    }

    show(state, message, module = '') {
      const box = this.shadowRoot.getElementById('statusBox');
      const icon = this.shadowRoot.getElementById('iconSpan');
      const msg = this.shadowRoot.getElementById('messageSpan');
      const badge = this.shadowRoot.getElementById('moduleBadge');

      box.className = 'indicator ' + state;
      msg.textContent = message;
      badge.textContent = module;
      badge.style.display = module ? 'inline' : 'none';

      if (state === 'extracting') {
        icon.innerHTML = '<div class="spinner"></div>';
      } else if (state === 'success') {
        icon.innerHTML = '<span class="icon">✓</span>';
      } else if (state === 'error') {
        icon.innerHTML = '<span class="icon">✕</span>';
      }

      // Trigger show animation
      setTimeout(() => box.classList.add('show'), 10);
    }

    hide() {
      const box = this.shadowRoot.getElementById('statusBox');
      box.classList.remove('show');
    }

    destroy() {
      if (this.container) {
        this.container.remove();
      }
    }
  }

  const statusIndicator = new StatusIndicator();

  // ============================================
  // MODULE DETECTION
  // ============================================

  function detectCurrentModule() {
    const url = window.location.href.toLowerCase();
    const path = window.location.pathname.toLowerCase();

    // Check URL patterns
    if (url.includes('/tab/leads') || url.includes('module=leads')) return 'leads';
    if (url.includes('/tab/contacts') || url.includes('module=contacts')) return 'contacts';
    if (url.includes('/tab/accounts') || url.includes('module=accounts')) return 'accounts';
    if (url.includes('/tab/deals') || url.includes('/tab/potentials') || url.includes('module=deals') || url.includes('module=potentials')) return 'deals';
    if (url.includes('/tab/tasks') || url.includes('module=tasks')) return 'tasks';

    // Check page title or breadcrumb
    const title = document.title.toLowerCase();
    if (title.includes('leads')) return 'leads';
    if (title.includes('contacts')) return 'contacts';
    if (title.includes('accounts')) return 'accounts';
    if (title.includes('deals') || title.includes('potentials')) return 'deals';
    if (title.includes('tasks')) return 'tasks';

    // Check for module-specific elements
    const breadcrumb = document.querySelector('[class*="breadcrumb"], [class*="module-name"], .lyte-breadcrumb');
    if (breadcrumb) {
      const text = breadcrumb.textContent.toLowerCase();
      if (text.includes('leads')) return 'leads';
      if (text.includes('contacts')) return 'contacts';
      if (text.includes('accounts')) return 'accounts';
      if (text.includes('deals') || text.includes('potentials')) return 'deals';
      if (text.includes('tasks')) return 'tasks';
    }

    return null;
  }

  function detectViewType() {
    const url = window.location.href.toLowerCase();
    
    // Kanban view detection
    if (url.includes('viewtype=kanban') || url.includes('kanban')) return 'KANBAN';
    if (document.querySelector('[class*="kanban"], [class*="pipeline-view"], [class*="stage-column"]')) return 'KANBAN';
    
    // Detail view detection (record page)
    if (/\/\d+(\?|$|\/|#)/.test(window.location.pathname)) return 'DETAIL';
    if (document.querySelector('[class*="detail-view"], [class*="record-detail"], [class*="entityDetail"]')) return 'DETAIL';
    
    // List view (default)
    return 'LIST';
  }

  // ============================================
  // UTILITY FUNCTIONS
  // ============================================

  function generateId(prefix = 'rec') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  function cleanText(text) {
    if (!text) return '';
    return text.replace(/\s+/g, ' ').trim();
  }

  function parseAmount(text) {
    if (!text) return null;
    const cleaned = text.replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  function waitForElement(selector, timeout = 5000) {
    return new Promise((resolve, reject) => {
      const element = document.querySelector(selector);
      if (element) return resolve(element);

      const observer = new MutationObserver((mutations, obs) => {
        const el = document.querySelector(selector);
        if (el) {
          obs.disconnect();
          resolve(el);
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        observer.disconnect();
        resolve(null); // Return null instead of rejecting
      }, timeout);
    });
  }

  // Find element by text content using XPath
  function findElementByText(text, tag = '*') {
    try {
      const result = document.evaluate(
        `//${tag}[contains(text(), "${text}")]`,
        document,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
      );
      return result.singleNodeValue;
    } catch (e) {
      return null;
    }
  }

  // Get field value by label text
  function getFieldValueByLabel(labelText) {
    const labels = document.querySelectorAll('label, dt, [class*="label"], [class*="fieldLabel"], span');
    for (const label of labels) {
      if (label.textContent.toLowerCase().includes(labelText.toLowerCase())) {
        // Check various sibling/parent patterns
        let value = label.nextElementSibling;
        if (value) return cleanText(value.textContent);

        value = label.parentElement?.querySelector('[class*="value"], dd, input, span:last-child');
        if (value) return cleanText(value.value || value.textContent);

        value = label.parentElement?.nextElementSibling;
        if (value) return cleanText(value.textContent);
      }
    }
    return '';
  }

  // ============================================
  // EXTRACTION FUNCTIONS - LIST VIEW (Zoho Lyte Framework)
  // ============================================

  function extractFromListView(module) {
    const records = [];
    
    // Zoho uses lyte-exptable-tr for rows, with id="RECORD_ID"
    const allRows = document.querySelectorAll('lyte-exptable-tr');
    
    console.log(`[Zoho Extractor] Found ${allRows.length} lyte-exptable-tr rows`);
    
    // First row is usually headers - extract them
    const headers = extractColumnHeaders(allRows[0]);
    console.log('[Zoho Extractor] Headers:', headers);

    // Process data rows (skip first row if it's headers)
    allRows.forEach((row, index) => {
      const rowId = row.getAttribute('id');
      
      // Skip rows without numeric ID (headers, etc)
      if (!rowId || !/^\d+$/.test(rowId)) {
        console.log(`[Zoho Extractor] Skipping row ${index}: id="${rowId}" (not a data row)`);
        return;
      }

      const record = extractRecordFromLyteRow(row, headers, module, rowId);
      if (record && Object.keys(record).length > 1) {
        records.push(record);
        console.log(`[Zoho Extractor] Extracted record:`, record);
      }
    });

    console.log(`[Zoho Extractor] Total records extracted: ${records.length}`);
    return records;
  }

  function extractColumnHeaders(headerRow) {
    const headers = [];
    
    if (headerRow) {
      // Get lyte-text values from the first row
      const headerTexts = headerRow.querySelectorAll('lyte-text[lt-prop-value]');
      headerTexts.forEach((el, index) => {
        const text = el.getAttribute('lt-prop-value')?.toLowerCase()?.trim();
        if (text && text.length > 0 && text.length < 50) {
          headers.push({ index, text, original: el.getAttribute('lt-prop-value') });
        }
      });
    }
    
    // If no headers found from first row, try other selectors
    if (headers.length === 0) {
      const headerSelectors = [
        'lyte-exptable-th lyte-text[lt-prop-value]',
        '[class*="header"] lyte-text[lt-prop-value]'
      ];
      
      for (const selector of headerSelectors) {
        const els = document.querySelectorAll(selector);
        if (els.length > 0) {
          els.forEach((el, index) => {
            const text = el.getAttribute('lt-prop-value')?.toLowerCase()?.trim();
            if (text && text.length > 0 && text.length < 50) {
              headers.push({ index, text, original: el.getAttribute('lt-prop-value') });
            }
          });
          break;
        }
      }
    }
    
    return headers;
  }

  // Get text value from Lyte components
  function getLyteTextValue(element) {
    if (!element) return '';
    
    // Check lt-prop-value attribute first (most reliable)
    const propValue = element.getAttribute('lt-prop-value');
    if (propValue && propValue.trim()) return propValue.trim();
    
    // Check data attributes
    const dataValue = element.getAttribute('data-value') || element.getAttribute('data-text');
    if (dataValue && dataValue.trim()) return dataValue.trim();
    
    // Fallback to text content
    return cleanText(element.textContent);
  }

  function extractRecordFromLyteRow(row, headers, module, id) {
    const record = { id };
    
    // Get all cells in this row
    const cells = row.querySelectorAll('lyte-exptable-td');
    
    // Extract values from each cell
    const fieldValues = [];
    cells.forEach(cell => {
      // Get lyte-text value in this cell
      const lyteText = cell.querySelector('lyte-text[lt-prop-value]');
      if (lyteText) {
        fieldValues.push(lyteText.getAttribute('lt-prop-value') || '');
      } else {
        // Try to get text from links or other elements
        const link = cell.querySelector('a');
        const text = link ? cleanText(link.textContent) : cleanText(cell.textContent);
        fieldValues.push(text);
      }
    });

    console.log(`[Zoho Extractor] Row ${id} cell values:`, fieldValues);

    // Map values to fields based on fixed column positions
    // Note: There are 2 extra columns at the start (checkbox + something) that offset indices by 2
    switch (module) {
      case 'leads':
        // Visible Columns: Date(1), Lead Name(2), Company(3), Email(4), Phone(5), Lead Source(6), Lead Owner(7)
        // With +2 offset for hidden columns: 2, 3, 4, 5, 6, 7, 8
        record.createdDate = fieldValues[2] || '';
        record.name = fieldValues[3] || '';
        record.company = fieldValues[4] || '';
        record.email = fieldValues[5] || findEmailInValues(fieldValues);
        record.phone = fieldValues[6] || findPhoneInValues(fieldValues);
        record.leadSource = fieldValues[7] || '';
        record.owner = fieldValues[8] || '';
        break;

      case 'contacts':
        // Visible Columns: Date(1), Contact Name(2), Account Name(3), Email(4), Phone(5), Contact Owner(6)
        // With +2 offset: 2, 3, 4, 5, 6, 7
        record.createdDate = fieldValues[2] || '';
        record.name = fieldValues[3] || '';
        record.account = fieldValues[4] || '';
        record.email = fieldValues[5] || findEmailInValues(fieldValues);
        record.phone = fieldValues[6] || findPhoneInValues(fieldValues);
        record.owner = fieldValues[7] || '';
        break;

      case 'accounts':
        // Columns: Account Name, Phone, Website, Account Owner
        // Hidden columns offset by 3
        record.name = fieldValues[3] || '';
        record.phone = fieldValues[4] || '';
        record.website = fieldValues[5] || '';
        record.owner = fieldValues[6] || '';
        break;

      case 'deals':
        record.name = matchFieldValue(fieldValues, headers, ['deal name', 'name', 'potential name'], 0);
        record.amount = parseAmount(matchFieldValue(fieldValues, headers, ['amount', 'deal value', 'value'], 1));
        record.stage = matchFieldValue(fieldValues, headers, ['stage', 'deal stage'], 2);
        record.pipeline = matchFieldValue(fieldValues, headers, ['pipeline', 'sales pipeline'], 3) || extractPipelineFromPage();
        record.probability = parseAmount(matchFieldValue(fieldValues, headers, ['probability', 'probability (%)'], 4));
        record.closingDate = matchFieldValue(fieldValues, headers, ['closing date', 'close date', 'expected close'], 5);
        record.owner = matchFieldValue(fieldValues, headers, ['deal owner', 'owner', 'assigned to'], 6);
        record.account = matchFieldValue(fieldValues, headers, ['account name', 'account'], 7);
        record.contact = matchFieldValue(fieldValues, headers, ['contact name', 'contact'], 8);
        record.team = [];
        break;

      case 'tasks':
        record.subject = matchFieldValue(fieldValues, headers, ['subject', 'task name', 'name'], 0);
        record.dueDate = matchFieldValue(fieldValues, headers, ['due date', 'due'], 1);
        record.status = matchFieldValue(fieldValues, headers, ['status'], 2);
        record.priority = matchFieldValue(fieldValues, headers, ['priority'], 3);
        record.relatedTo = matchFieldValue(fieldValues, headers, ['related to', 'regarding'], 4);
        record.assignee = matchFieldValue(fieldValues, headers, ['assigned to', 'owner', 'task owner'], 5);
        break;
    }

    return record;
  }

  // Match field value by header name or fallback to position
  function matchFieldValue(fieldValues, headers, searchTerms, fallbackIndex) {
    // First try to match by header
    for (const term of searchTerms) {
      const headerIndex = headers.findIndex(h => h.text.includes(term));
      if (headerIndex >= 0 && fieldValues[headerIndex]) {
        return fieldValues[headerIndex];
      }
    }
    
    // Fallback to positional index
    if (fallbackIndex < fieldValues.length) {
      return fieldValues[fallbackIndex] || '';
    }
    
    return '';
  }

  function findEmailInValues(values) {
    for (const value of values) {
      if (!value) continue;
      const match = value.match(/[\w.-]+@[\w.-]+\.\w+/);
      if (match) return match[0];
    }
    return '';
  }

  function findPhoneInValues(values) {
    for (const value of values) {
      if (!value) continue;
      const match = value.match(/[\d\s()+-]{10,}/);
      if (match) return cleanText(match[0]);
    }
    return '';
  }

  function findUrlInValues(values) {
    for (const value of values) {
      if (!value) continue;
      const match = value.match(/https?:\/\/[^\s]+|www\.[^\s]+/);
      if (match) return match[0];
    }
    return '';
  }

  // ============================================
  // EXTRACTION FUNCTIONS - KANBAN VIEW (Tasks & Deals)
  // ============================================

  // Task status columns in Zoho
  const TASK_STATUSES = ['Not Started', 'Deferred', 'In Progress', 'Completed', 'Waiting for input', 'Waiting on someone else'];
  
  // Task priorities in Zoho
  const TASK_PRIORITIES = ['Highest', 'High', 'Normal', 'Low', 'Lowest'];
  
  // Deal stages in Zoho (including common custom stages)
  const DEAL_STAGES = ['Qualification', 'Needs Analysis', 'Value Proposition', 'Identify Decision Makers', 
                       'Proposal/Price Quote', 'Negotiation/Review', 'Closed Won', 'Closed Lost', 'Closed Lost to Competition',
                       'Prospecting', 'Discovery', 'Proposal', 'Negotiation', 'Closed-Won', 'Closed-Lost'];

  async function extractFromKanbanView(module) {
    console.log(`[Zoho Extractor] Extracting from Kanban view for ${module}`);
    const records = [];

    // First try DOM-based extraction (most reliable)
    if (module === 'tasks') {
      const domRecords = extractTasksFromKanbanDOM();
      if (domRecords.length > 0) {
        console.log(`[Zoho Extractor] Extracted ${domRecords.length} tasks from Kanban DOM`);
        return domRecords;
      }
    } else if (module === 'deals') {
      const domRecords = await extractDealsFromKanbanDOM();
      if (domRecords.length > 0) {
        console.log(`[Zoho Extractor] Extracted ${domRecords.length} deals from Kanban DOM`);
        return domRecords;
      }
    }

    // Fallback: Collect all visible text nodes from the page
    const textNodes = collectTextNodes();
    console.log('[Zoho Extractor] Fallback - Text nodes found:', textNodes.length);

    // Parse based on module type
    if (module === 'tasks') {
      records.push(...parseTasksFromKanban(textNodes));
    } else if (module === 'deals') {
      records.push(...parseDealsFromKanban(textNodes));
    }

    console.log(`[Zoho Extractor] Kanban extracted ${records.length} records`);
    return records;
  }

  function collectTextNodes() {
    const textNodes = [];
    const skipTexts = ['Zoho CRM', 'Home', 'Reports', 'Analytics', 'My Requests', 'Sales', 
                       'Leads', 'Contacts', 'Accounts', 'Deals', 'Tasks', 'Forecasts', 
                       'Documents', 'Campaigns', 'Activities', 'Calls', 'Meetings'];

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );

    let node;
    while (node = walker.nextNode()) {
      const text = node.textContent.trim();
      if (text && text.length > 0 && text.length < 200) {
        // Skip navigation and menu items
        if (skipTexts.includes(text)) continue;
        // Skip very short texts that are likely icons/symbols
        if (text.length === 1 && !/[a-zA-Z0-9]/.test(text)) continue;
        textNodes.push(text);
      }
    }

    return textNodes;
  }

  // ============================================
  // DEALS KANBAN - DOM-BASED EXTRACTION
  // ============================================

  // Helper: Expand all collapsed columns and scroll to load lazy content
  async function expandAndLoadAllDeals() {
    console.log('[Zoho Extractor] Expanding collapsed columns and loading all deals...');
    
    // Step 1: Click all collapse/expand buttons
    const collapseSelectors = [
      '.lyteBoardCollapse',
      '.crm-kv-collapse',
      '[class*="collapse"][class*="kanban"]',
      '.zcicncss-kanbanview-expand',
      '[aria-expanded="false"]'
    ];
    
    let expandedCount = 0;
    for (const selector of collapseSelectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of elements) {
        try {
          el.click();
          expandedCount++;
          await new Promise(r => setTimeout(r, 100));
        } catch (e) { /* ignore click errors */ }
      }
    }
    
    if (expandedCount > 0) {
      console.log(`[Zoho Extractor] Clicked ${expandedCount} expand buttons`);
      await new Promise(r => setTimeout(r, 500));
    }
    
    // Step 2: Scroll columns to load lazy content
    const scrollContainers = document.querySelectorAll(
      '.lyteBoardItemContentData, .crm-kv-content, [class*="kanban-column-content"], ' +
      '[class*="board-content"], .lyteKanbanViewItem'
    );
    
    for (const container of scrollContainers) {
      if (container.scrollHeight > container.clientHeight) {
        container.scrollTop = container.scrollHeight;
        await new Promise(r => setTimeout(r, 50));
        container.scrollTop = 0;
      }
    }
    
    // Step 3: Scroll main kanban wrapper horizontally
    const mainWrapper = document.querySelector('.crm-kv-wrapper, .lyteKanbanView, [class*="kanban-wrapper"]');
    if (mainWrapper && mainWrapper.scrollWidth > mainWrapper.clientWidth) {
      mainWrapper.scrollLeft = mainWrapper.scrollWidth;
      await new Promise(r => setTimeout(r, 200));
      mainWrapper.scrollLeft = 0;
      await new Promise(r => setTimeout(r, 200));
    }
    
    // Wait for DOM to settle
    await new Promise(r => setTimeout(r, 300));
  }

  async function extractDealsFromKanbanDOM() {
    const records = [];
    const pipelineName = extractPipelineFromPage();
    
    console.log(`[Zoho Extractor] Extracting deals from Kanban, Pipeline: ${pipelineName}`);
    
    // First, expand collapsed columns and scroll to load all deals
    await expandAndLoadAllDeals();
    
    // Find deal cards directly - use multiple selectors for maximum coverage
    const cardSelectors = [
      'lyte-card-body.crm-base-font-size',
      '.lyteKanbanViewItem lyte-card-body',
      '.lyteBoardItemContentData lyte-card-body',
      '.crm-kv-wrapper lyte-card-body'
    ];
    
    const foundCardIds = new Set();
    let dealCards = [];
    
    for (const selector of cardSelectors) {
      const cards = document.querySelectorAll(selector);
      cards.forEach(card => {
        const cardId = card.getAttribute('id') || card.getAttribute('data-id');
        if (cardId && !foundCardIds.has(cardId)) {
          foundCardIds.add(cardId);
          dealCards.push(card);
        }
      });
    }
    
    console.log(`[Zoho Extractor] Found ${dealCards.length} unique deal cards after expansion`);
    
    if (dealCards.length > 0) {
      dealCards.forEach((card, cardIdx) => {
        // Only process cards that have a card header (actual deal cards)
        const hasHeader = card.querySelector('.crm-kv-card-header');
        if (!hasHeader) {
          console.log(`[Zoho Extractor] Skipping card ${cardIdx} - no header`);
          return;
        }
        
        const deal = extractDealFromCardEnhanced(card, '', pipelineName);
        if (deal) {
          // Avoid duplicates by checking ID
          if (!records.find(r => r.id === deal.id)) {
            records.push(deal);
            console.log(`[Zoho Extractor] ✓ Extracted deal: "${deal.name}" - Stage: ${deal.stage}, Account: ${deal.account}, Owner: ${deal.owner}`);
          }
        }
      });
    }
    
    // Method 2: If no cards found, try board-based structure
    if (records.length === 0) {
      console.log('[Zoho Extractor] Trying board-based extraction...');
      const boardColumns = document.querySelectorAll('.lyteBoardItemContentData, [class*="kanban-column"], [class*="stage-column"]');
      
      boardColumns.forEach((column, colIndex) => {
        // Try to get stage name from column header
        const stage = extractStageFromBoardColumn(column);
        console.log(`[Zoho Extractor] Board column ${colIndex}: stage="${stage}"`);
        
        const cards = column.querySelectorAll('lyte-card-body, .crm-kv-card-header');
        cards.forEach(card => {
          // Get parent lyte-card-body if we selected header
          const cardBody = card.classList.contains('crm-kv-card-header') ? card.closest('lyte-card-body') : card;
          if (!cardBody) return;
          
          const deal = extractDealFromCardEnhanced(cardBody, stage, pipelineName);
          if (deal) {
            if (!records.find(r => r.id === deal.id)) {
              records.push(deal);
            }
          }
        });
      });
    }
    
    console.log(`[Zoho Extractor] Total deals extracted: ${records.length}`);
    return records;
  }

  function extractStageFromBoardColumn(column) {
    // Try to find stage from board column header
    const headerSelectors = [
      '.lyteBoardHeader',
      '[class*="column-header"]',
      '[class*="stage-header"]',
      '.crm-kv-header-name'
    ];
    
    for (const sel of headerSelectors) {
      const header = column.querySelector(sel) || column.closest('[class*="board"]')?.querySelector(sel);
      if (header) {
        const text = cleanText(header.textContent).replace(/\d+$/, '').replace(/[\$₹€£][\d,\.]+[KMB]?/gi, '').trim();
        if (text && text.length > 1 && text.length < 50) {
          return text;
        }
      }
    }
    
    return '';
  }

  function extractStageFromColumn(column) {
    // Check lyte-card-header first
    const lyteCardHeader = column.querySelector('lyte-card-header');
    if (lyteCardHeader) {
      // Look for span with stage name
      const headerSpan = lyteCardHeader.querySelector('span[class*="header"], span[class*="title"], span[class*="name"], .crm-kv-header-name');
      if (headerSpan) {
        const text = cleanText(headerSpan.textContent).replace(/\d+$/, '').replace(/[\$₹€£][\d,\.]+[KMB]?/gi, '').trim();
        if (text) {
          console.log(`[Zoho Extractor] Found stage from header span: "${text}"`);
          return text;
        }
      }
      
      // Look for lyte-text
      const headerLyteText = lyteCardHeader.querySelector('lyte-text[lt-prop-value]');
      if (headerLyteText) {
        const value = headerLyteText.getAttribute('lt-prop-value');
        if (value) {
          console.log(`[Zoho Extractor] Found stage from lyte-text: "${value}"`);
          return value;
        }
      }
      
      // Try header text content
      let headerText = lyteCardHeader.textContent || '';
      headerText = headerText.replace(/\s*\d+\s*$/, '').replace(/[\$₹€£][\d,\.]+[KMB]?/gi, '').replace(/\s+/g, ' ').trim();
      
      if (headerText && headerText.length > 1 && headerText.length < 50) {
        // Check for known stages
        for (const stage of DEAL_STAGES) {
          if (headerText.toLowerCase().includes(stage.toLowerCase())) {
            console.log(`[Zoho Extractor] Found stage: "${stage}"`);
            return stage;
          }
        }
        console.log(`[Zoho Extractor] Using header text as stage: "${headerText}"`);
        return headerText;
      }
    }
    
    // Fallback to data attributes
    const dataStage = column.getAttribute('data-stage') || column.getAttribute('data-stage-name');
    if (dataStage) return dataStage;
    
    return '';
  }

  function extractDealFromCardEnhanced(card, stageFromColumn, pipelineName) {
    const deal = {
      id: card.getAttribute('id') || card.getAttribute('data-id') || generateId('deal'),
      name: '',
      stage: stageFromColumn,
      pipeline: pipelineName,
      probability: null,
      closingDate: '',
      owner: '',
      account: '',
      contact: ''
    };

    // 1. Get Deal Name from the card header - Potentials/Deals link
    const cardHeader = card.querySelector('.crm-kv-card-header');
    if (cardHeader) {
      // Try link-to with Potentials or Deals in lt-prop-dp
      const potentialsLinkTo = cardHeader.querySelector('link-to[lt-prop-dp*="Potentials"], link-to[lt-prop-dp*="Deals"]');
      if (potentialsLinkTo) {
        const potentialsLink = potentialsLinkTo.querySelector('a');
        if (potentialsLink) {
          const linkText = cleanText(potentialsLink.textContent);
          // Only use if it's not a placeholder like "Deal Name"
          if (linkText && linkText !== 'Deal Name' && linkText !== 'Potential Name') {
            deal.name = linkText;
            console.log(`[Zoho Extractor] Deal name from Potentials link: "${deal.name}"`);
          }
        }
      }
      
      // If still no name, try to get from lt-prop-title attribute on .crm-kv-row-cont
      if (!deal.name) {
        const rowCont = cardHeader.querySelector('.crm-kv-row-cont[lt-prop-title]');
        if (rowCont) {
          const titleAttr = rowCont.getAttribute('lt-prop-title');
          if (titleAttr && titleAttr !== 'Deal Name' && titleAttr !== 'Potential Name') {
            deal.name = cleanText(titleAttr);
            console.log(`[Zoho Extractor] Deal name from row-cont lt-prop-title: "${deal.name}"`);
          }
        }
      }
      
      // Try cardHeader's own lt-prop-title
      if (!deal.name) {
        const titleAttr = cardHeader.getAttribute('lt-prop-title');
        if (titleAttr && titleAttr !== 'Deal Name' && titleAttr !== 'Potential Name') {
          deal.name = cleanText(titleAttr);
          console.log(`[Zoho Extractor] Deal name from header lt-prop-title: "${deal.name}"`);
        }
      }
      
      // Fallback: first link in header that is NOT Account/Contact
      if (!deal.name) {
        const headerLinks = cardHeader.querySelectorAll('a');
        for (const link of headerLinks) {
          const parentLinkTo = link.closest('link-to');
          const dpAttr = parentLinkTo?.getAttribute('lt-prop-dp') || '';
          // Skip Account and Contact links
          if (!dpAttr.includes('Accounts') && !dpAttr.includes('Contacts')) {
            const linkText = cleanText(link.textContent);
            if (linkText && linkText !== 'Deal Name' && linkText !== 'Potential Name') {
              deal.name = linkText;
              console.log(`[Zoho Extractor] Deal name from header link: "${deal.name}"`);
              break;
            }
          }
        }
      }
      
      // Last resort: Use the deal ID as name if we still don't have one
      if (!deal.name && deal.id) {
        // The ID is a long number, use last 6 digits
        deal.name = `Deal-${String(deal.id).slice(-6)}`;
        console.log(`[Zoho Extractor] Using ID-based name: "${deal.name}"`);
      }
    }

    // 2. Get fields from crm-kv-card-row elements
    const fieldRows = card.querySelectorAll('.crm-kv-card-row');
    console.log(`[Zoho Extractor] Found ${fieldRows.length} field rows for deal "${deal.name || deal.id}"`);

    fieldRows.forEach((row, idx) => {
      // Check for Stage (crux-picklist-component) - ALWAYS get this, even if we have column stage
      const picklistEl = row.querySelector('crux-picklist-component[cx-prop-value]');
      if (picklistEl) {
        const stageValue = picklistEl.getAttribute('cx-prop-value');
        if (stageValue) {
          deal.stage = stageValue;
          console.log(`[Zoho Extractor] Row ${idx} - Stage: "${deal.stage}"`);
        }
      }

      // Check for Account (link-to with Accounts in lt-prop-dp)
      const accountLinkTo = row.querySelector('link-to[lt-prop-dp*="Accounts"]');
      if (accountLinkTo && !deal.account) {
        const accountAnchor = accountLinkTo.querySelector('a');
        if (accountAnchor) {
          deal.account = cleanText(accountAnchor.textContent);
          console.log(`[Zoho Extractor] Row ${idx} - Account: "${deal.account}"`);
        }
      }

      // Check for Contact (link-to with Contacts in lt-prop-dp)
      const contactLinkTo = row.querySelector('link-to[lt-prop-dp*="Contacts"]');
      if (contactLinkTo && !deal.contact) {
        const contactAnchor = contactLinkTo.querySelector('a');
        if (contactAnchor) {
          deal.contact = cleanText(contactAnchor.textContent);
          console.log(`[Zoho Extractor] Row ${idx} - Contact: "${deal.contact}"`);
        }
      }

      // Check for Owner (crux-user-component)
      const userEl = row.querySelector('crux-user-component[name]');
      if (userEl && !deal.owner) {
        deal.owner = userEl.getAttribute('name');
        console.log(`[Zoho Extractor] Row ${idx} - Owner: "${deal.owner}"`);
      }

      // Check for Closing Date (crux-date-component)
      const dateEl = row.querySelector('crux-date-component[cx-prop-value]');
      if (dateEl && !deal.closingDate) {
        deal.closingDate = dateEl.getAttribute('cx-prop-value');
        console.log(`[Zoho Extractor] Row ${idx} - Closing Date: "${deal.closingDate}"`);
      }
    });

    // Use column header stage if not found in card
    if (!deal.stage && stageFromColumn) {
      deal.stage = stageFromColumn;
    }

    console.log(`[Zoho Extractor] Final deal:`, deal);
    return deal;
  }

  function mapDealField(deal, fieldLabel, value) {
    if (!fieldLabel || !value) return;
    
    const label = fieldLabel.toLowerCase();
    
    if (label.includes('deal name') || label.includes('potential name') || label === 'name') {
      deal.name = value;
    } else if (label.includes('amount') || label.includes('deal value') || label === 'value') {
      deal.amount = parseAmount(value);
    } else if (label.includes('stage')) {
      deal.stage = value;
    } else if (label.includes('pipeline')) {
      deal.pipeline = value;
    } else if (label.includes('probability')) {
      deal.probability = parseAmount(value);
    } else if (label.includes('closing date') || label.includes('close date')) {
      deal.closingDate = value;
    } else if (label.includes('deal owner') || label.includes('owner') || label.includes('assigned')) {
      deal.owner = value;
    } else if (label.includes('account name') || label === 'account') {
      deal.account = value;
    } else if (label.includes('contact name') || label === 'contact') {
      deal.contact = value;
    }
  }

  function findCardsInColumn(column) {
    const cardSelectors = [
      'lyte-card-body[id^="detailView_"]',
      'lyte-card-body[id]',
      'lyte-card-body',
      '.crm-kv-card',
      '[class*="crm-kv-card"]',
      '[data-record-id]'
    ];
    
    for (const selector of cardSelectors) {
      const cards = column.querySelectorAll(selector);
      if (cards.length > 0) {
        return Array.from(cards);
      }
    }
    
    return [];
  }

  function findAllKanbanCards() {
    const cardSelectors = [
      'lyte-card-body[id^="detailView_"]',
      '.crm-kv-card',
      '[class*="crm-kv-card"]',
      '[data-record-id]'
    ];
    
    for (const selector of cardSelectors) {
      const cards = document.querySelectorAll(selector);
      if (cards.length > 0) {
        return Array.from(cards);
      }
    }
    
    return [];
  }

  // ============================================
  // TASKS KANBAN - DOM-BASED EXTRACTION
  // ============================================

  function extractTasksFromKanbanDOM() {
    const records = [];
    
    console.log('[Zoho Extractor] Extracting tasks from Kanban DOM');
    
    // In Zoho Tasks Kanban, the structure is typically:
    // crm-kanbanview-component > lyte-card (one per status column) > lyte-card-header (status name) + lyte-card-body (cards)
    
    // First, try to find the kanban wrapper
    const kanbanWrapper = document.querySelector('crm-kanbanview-component, [class*="kanban-view"], [class*="crm-kv"]');
    console.log('[Zoho Extractor] Kanban wrapper found:', !!kanbanWrapper);
    
    // Look for lyte-card elements that represent status columns
    let columns = [];
    
    if (kanbanWrapper) {
      columns = kanbanWrapper.querySelectorAll('lyte-card');
    }
    
    // If not found in wrapper, search document-wide
    if (columns.length === 0) {
      columns = document.querySelectorAll('lyte-card');
    }
    
    console.log(`[Zoho Extractor] Found ${columns.length} lyte-card elements total`);
    
    // Filter to only include columns that have a header (status columns)
    const validColumns = Array.from(columns).filter(col => {
      const hasHeader = col.querySelector('lyte-card-header');
      // Check for any card body inside
      const hasAnyCardBody = col.querySelector('lyte-card-body');
      console.log(`[Zoho Extractor] Column check: hasHeader=${!!hasHeader}, hasCardBody=${!!hasAnyCardBody}`);
      return hasHeader; // Just need header to be a valid status column
    });
    
    console.log(`[Zoho Extractor] Valid status columns with headers: ${validColumns.length}`);
    
    if (validColumns.length > 0) {
      validColumns.forEach((column, colIndex) => {
        // Extract status from this column's header
        const status = extractStatusFromColumn(column);
        console.log(`[Zoho Extractor] Processing column ${colIndex}: status="${status}"`);
        
        // Find actual task cards within this column - broaden the selector
        // Cards can have detailView_ or other ID patterns
        let cards = column.querySelectorAll('lyte-card-body[id^="detailView_"]');
        
        // If no cards found with detailView_, try broader selectors
        if (cards.length === 0) {
          cards = column.querySelectorAll('lyte-card-body[id]');
        }
        
        // If still no cards, get all lyte-card-body elements
        if (cards.length === 0) {
          cards = column.querySelectorAll('lyte-card-body');
        }
        
        console.log(`[Zoho Extractor] Found ${cards.length} task cards in column "${status}"`);
        
        cards.forEach((card, cardIndex) => {
          const task = extractTaskFromCardEnhanced(card, status);
          if (task && task.subject) {
            // Ensure status is set
            if (!task.status && status) {
              task.status = status;
            }
            records.push(task);
            console.log(`[Zoho Extractor] ✓ Extracted task: "${task.subject}" - Status: ${task.status}, Assignee: ${task.assignee}`);
          }
        });
      });
    }
    
    // Fallback: If no columns found or no records extracted, try direct card extraction
    if (records.length === 0) {
      console.log('[Zoho Extractor] No records from columns, extracting cards directly with parent traversal');
      
      const allCards = document.querySelectorAll('lyte-card-body[id^="detailView_"], lyte-card-body[id*="Task"]');
      console.log(`[Zoho Extractor] Found ${allCards.length} task cards directly`);
      
      allCards.forEach((card) => {
        // Find the parent lyte-card to get status
        let status = '';
        const parentLyteCard = card.closest('lyte-card');
        if (parentLyteCard) {
          status = extractStatusFromColumn(parentLyteCard);
        }
        
        const task = extractTaskFromCardEnhanced(card, status);
        if (task && task.subject) {
          if (!task.status && status) {
            task.status = status;
          }
          // Avoid duplicates
          if (!records.find(r => r.id === task.id)) {
            records.push(task);
            console.log(`[Zoho Extractor] ✓ Extracted task: "${task.subject}" - Status: ${task.status}, Assignee: ${task.assignee}`);
          }
        }
      });
    }
    
    console.log(`[Zoho Extractor] Total tasks extracted: ${records.length}`);
    return records;
  }

  // Try to extract the current status filter from page UI
  function tryExtractStatusFromPage() {
    // Look for active filter or selected status
    const activeFilters = document.querySelectorAll('[class*="active"] [class*="status"], [class*="selected"] [class*="status"]');
    for (const filter of activeFilters) {
      const text = cleanText(filter.textContent);
      if (text && TASK_STATUSES.some(s => s.toLowerCase() === text.toLowerCase())) {
        return text;
      }
    }
    return '';
  }

  function extractStatusFromColumn(column) {
    console.log('[Zoho Extractor] Extracting status from column...');
    
    // Method 1: Check lyte-card-header directly (Zoho Kanban structure)
    const lyteCardHeader = column.querySelector('lyte-card-header');
    if (lyteCardHeader) {
      console.log('[Zoho Extractor] Found lyte-card-header');
      
      // Look for span with class containing 'header' or 'title' or 'name'
      const headerSpan = lyteCardHeader.querySelector('span[class*="header"], span[class*="title"], span[class*="name"], .crm-kv-header-name');
      if (headerSpan) {
        const text = cleanText(headerSpan.textContent).replace(/\d+$/, '').trim();
        if (text) {
          console.log(`[Zoho Extractor] Found status from header span: "${text}"`);
          return text;
        }
      }
      
      // Look for lyte-text with the status name
      const headerLyteText = lyteCardHeader.querySelector('lyte-text[lt-prop-value]');
      if (headerLyteText) {
        const value = headerLyteText.getAttribute('lt-prop-value');
        if (value) {
          console.log(`[Zoho Extractor] Found status from lyte-card-header lyte-text: "${value}"`);
          return value;
        }
      }
      
      // Try direct text content - clean up count numbers
      let headerText = lyteCardHeader.textContent || '';
      // Remove numbers that appear after the status name (count)
      headerText = headerText.replace(/\s*\d+\s*$/, '').trim();
      // Remove extra whitespace
      headerText = headerText.replace(/\s+/g, ' ').trim();
      
      if (headerText && headerText.length > 1 && headerText.length < 50) {
        // Check if it matches known statuses
        for (const status of TASK_STATUSES) {
          if (headerText.toLowerCase().includes(status.toLowerCase())) {
            console.log(`[Zoho Extractor] Found status from header text: "${status}"`);
            return status;
          }
        }
        // Use as-is if reasonable length
        console.log(`[Zoho Extractor] Using header text as status: "${headerText}"`);
        return headerText;
      }
    }
    
    // Method 2: Look for lyte-text with status name anywhere in column header area
    const lyteTexts = column.querySelectorAll('lyte-text[lt-prop-value]');
    for (const lt of lyteTexts) {
      const value = lt.getAttribute('lt-prop-value');
      if (value && TASK_STATUSES.some(s => s.toLowerCase() === value.toLowerCase())) {
        console.log(`[Zoho Extractor] Found status from lyte-text: "${value}"`);
        return value;
      }
    }
    
    // Method 3: Check data attributes on the column
    const dataStatus = column.getAttribute('data-status') || 
                       column.getAttribute('data-stage') ||
                       column.getAttribute('data-value') ||
                       column.getAttribute('lt-prop-header') ||
                       column.getAttribute('data-column-name');
    if (dataStatus) {
      console.log(`[Zoho Extractor] Found status from data attribute: "${dataStatus}"`);
      return dataStatus;
    }
    
    // Method 4: Look for any element with specific status text
    const allText = column.textContent || '';
    for (const status of TASK_STATUSES) {
      if (allText.includes(status)) {
        console.log(`[Zoho Extractor] Found status in column text: "${status}"`);
        return status;
      }
    }
    
    console.log('[Zoho Extractor] Could not extract status from column');
    return '';
  }

  function extractTaskFromCardEnhanced(card, statusFromColumn) {
    const task = {
      id: card.getAttribute('data-record-id') || 
          card.getAttribute('data-id') || 
          card.getAttribute('id') || 
          generateId('task'),
      subject: '',
      dueDate: '',
      status: statusFromColumn,
      priority: '',
      assignee: '',
      contact: '',
      relatedTo: ''
    };

    // Log the card HTML for debugging
    console.log('[Zoho Extractor] Task card HTML:', card.innerHTML.substring(0, 500));

    // Method 1: Extract from field rows (Zoho's crm-kv-card structure)
    const fieldRows = card.querySelectorAll('.crm-kv-card-row, [class*="kv-card-row"], [class*="field-row"], [class*="cardRow"]');
    
    console.log(`[Zoho Extractor] Found ${fieldRows.length} field rows in task card`);
    
    // Collect all row values first for position-based mapping
    const rowValues = [];
    
    fieldRows.forEach((row, idx) => {
      // Get field label from multiple possible sources
      const labelEl = row.querySelector('[lt-prop-title]');
      const spanWithTitle = row.querySelector('span[title]');
      const divWithTitle = row.querySelector('div[title]');
      
      let fieldLabel = '';
      if (labelEl) {
        fieldLabel = labelEl.getAttribute('lt-prop-title') || '';
      } else if (spanWithTitle) {
        fieldLabel = spanWithTitle.getAttribute('title') || '';
      } else if (divWithTitle) {
        fieldLabel = divWithTitle.getAttribute('title') || '';
      }
      
      fieldLabel = fieldLabel.toLowerCase().trim();
      
      // Get the value - try multiple sources
      let value = '';
      const link = row.querySelector('a');
      const lyteText = row.querySelector('lyte-text[lt-prop-value]');
      const lyteTextAny = row.querySelector('lyte-text');
      const valueEl = row.querySelector('[class*="value"], [class*="data"]');
      const spanValue = row.querySelector('span:not([lt-prop-title])');
      
      if (link) {
        value = cleanText(link.textContent);
      } else if (lyteText) {
        value = lyteText.getAttribute('lt-prop-value') || cleanText(lyteText.textContent);
      } else if (lyteTextAny) {
        value = lyteTextAny.getAttribute('lt-prop-value') || cleanText(lyteTextAny.textContent);
      } else if (valueEl) {
        value = cleanText(valueEl.textContent);
      } else if (spanValue) {
        value = cleanText(spanValue.textContent);
      }
      
      // If no label found, try to infer from row content
      if (!fieldLabel && value) {
        // Check the row's text content for clues
        const rowText = row.textContent.toLowerCase();
        if (rowText.includes('subject') || rowText.includes('task name')) {
          fieldLabel = 'subject';
        } else if (rowText.includes('due date') || rowText.includes('due')) {
          fieldLabel = 'due date';
        } else if (rowText.includes('priority')) {
          fieldLabel = 'priority';
        } else if (rowText.includes('owner') || rowText.includes('assigned')) {
          fieldLabel = 'task owner';
        } else if (rowText.includes('contact')) {
          fieldLabel = 'contact name';
        } else if (rowText.includes('related') || rowText.includes('account')) {
          fieldLabel = 'related to';
        }
      }
      
      console.log(`[Zoho Extractor] Row ${idx}: label="${fieldLabel}", value="${value}"`);
      
      // Store for position-based mapping
      rowValues.push({ label: fieldLabel, value: value, index: idx });
      
      if (value && fieldLabel) {
        mapTaskField(task, fieldLabel, value);
      }
    });
    
    // Position-based mapping for Zoho Tasks Kanban when labels are empty
    // Standard order: Due Date, Priority, Owner/Assignee, Contact Name, Related To
    if (rowValues.length >= 3) {
      const unmappedValues = rowValues.filter(rv => rv.value && !rv.label);
      
      // Check if we have mostly unlabeled rows (typical Zoho pattern)
      if (unmappedValues.length >= 3) {
        console.log(`[Zoho Extractor] Using position-based mapping for ${unmappedValues.length} unlabeled rows`);
        
        rowValues.forEach((rv, idx) => {
          if (!rv.value) return;
          
          // Position-based mapping for Zoho Tasks Kanban card rows
          switch(idx) {
            case 0:
              // First row is typically Due Date (format: DD/MM/YYYY)
              if (rv.value.match(/^\d{1,2}\/\d{1,2}\/\d{4}$/)) {
                if (!task.dueDate) {
                  task.dueDate = rv.value;
                  console.log(`[Zoho Extractor] Position map: Row ${idx} -> dueDate: "${rv.value}"`);
                }
              }
              break;
            case 1:
              // Second row is typically Priority
              if (TASK_PRIORITIES.some(p => p.toLowerCase() === rv.value.toLowerCase())) {
                if (!task.priority) {
                  task.priority = rv.value;
                  console.log(`[Zoho Extractor] Position map: Row ${idx} -> priority: "${rv.value}"`);
                }
              }
              break;
            case 2:
              // Third row is typically Owner/Assignee
              if (!task.assignee && rv.value && !rv.value.match(/^\d{1,2}\/\d{1,2}\/\d{4}$/)) {
                task.assignee = rv.value;
                console.log(`[Zoho Extractor] Position map: Row ${idx} -> assignee: "${rv.value}"`);
              }
              break;
            case 3:
              // Fourth row is typically Contact Name
              if (!task.contact && rv.value) {
                task.contact = rv.value;
                console.log(`[Zoho Extractor] Position map: Row ${idx} -> contact: "${rv.value}"`);
              }
              break;
            case 4:
              // Fifth row is typically Related To (Account/Deal)
              if (!task.relatedTo && rv.value) {
                task.relatedTo = rv.value;
                console.log(`[Zoho Extractor] Position map: Row ${idx} -> relatedTo: "${rv.value}"`);
              }
              break;
          }
        });
      }
    }

    // Method 2: Elements with title/lt-prop-title attributes anywhere in card
    const titledElements = card.querySelectorAll('[title], [lt-prop-title]');
    titledElements.forEach(el => {
      const title = (el.getAttribute('title') || el.getAttribute('lt-prop-title') || '').toLowerCase();
      let value = el.getAttribute('lt-prop-value') || '';
      
      // If no lt-prop-value, try to find adjacent/sibling value
      if (!value) {
        const nextEl = el.nextElementSibling;
        const parentNextEl = el.parentElement?.nextElementSibling;
        if (nextEl) {
          value = cleanText(nextEl.textContent);
        } else if (parentNextEl) {
          value = cleanText(parentNextEl.textContent);
        } else {
          value = cleanText(el.textContent);
        }
      }
      
      if (value && title) {
        console.log(`[Zoho Extractor] Titled element: title="${title}", value="${value}"`);
        mapTaskField(task, title, value);
      }
    });

    // Method 3: Look for all lyte-text elements and map by their titles
    const allLyteText = card.querySelectorAll('lyte-text');
    allLyteText.forEach(el => {
      const title = (el.getAttribute('lt-prop-title') || '').toLowerCase();
      const value = el.getAttribute('lt-prop-value') || cleanText(el.textContent);
      
      if (value && title) {
        console.log(`[Zoho Extractor] LyteText: title="${title}", value="${value}"`);
        mapTaskField(task, title, value);
      }
    });

    // Method 4: Get subject from card header/title
    if (!task.subject) {
      const titleSelectors = [
        '.crm-kv-card-header a',
        '[class*="card-title"] a',
        '[class*="card-header"] a',
        '[class*="task-name"]',
        '[class*="subject"]',
        'h4 a', 'h5 a',
        'a[href*="/Tasks/"]',
        'a[href*="/tab/Tasks/"]'
      ];
      
      for (const selector of titleSelectors) {
        const titleEl = card.querySelector(selector);
        if (titleEl) {
          task.subject = cleanText(titleEl.textContent);
          if (task.subject) break;
        }
      }
    }

    // Method 5: Extract all links and try to infer meaning
    const allLinks = card.querySelectorAll('a[href]');
    allLinks.forEach(link => {
      const href = link.getAttribute('href') || '';
      const text = cleanText(link.textContent);
      
      if (!text) return;
      
      // Task subject (link to task)
      if (href.includes('/Tasks/') && !task.subject) {
        task.subject = text;
      }
      // Contact link
      else if (href.includes('/Contacts/') && !task.contact) {
        task.contact = text;
      }
      // Account/Related To link
      else if ((href.includes('/Accounts/') || href.includes('/Deals/') || href.includes('/Leads/')) && !task.relatedTo) {
        task.relatedTo = text;
      }
      // User/Owner link (often in format /Users/ or contains user reference)
      else if ((href.includes('/Users/') || href.includes('users')) && !task.assignee) {
        task.assignee = text;
      }
    });

    // Method 6: Extract due date from date pattern in card text
    if (!task.dueDate) {
      const allText = card.textContent;
      // Match various date formats: DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD, etc.
      const datePatterns = [
        /\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/,
        /\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}/,
        /(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}/i
      ];
      for (const pattern of datePatterns) {
        const match = allText.match(pattern);
        if (match) {
          task.dueDate = match[0];
          break;
        }
      }
    }

    // Method 7: Try to extract priority from text or class
    if (!task.priority) {
      const priorities = ['Highest', 'High', 'Normal', 'Low', 'Lowest'];
      const allText = card.textContent;
      for (const p of priorities) {
        if (allText.includes(p)) {
          task.priority = p;
          break;
        }
      }
      // Also check for priority indicators in class names
      if (!task.priority) {
        const priorityEl = card.querySelector('[class*="priority"], [class*="Priority"]');
        if (priorityEl) {
          task.priority = cleanText(priorityEl.textContent) || 'Normal';
        }
      }
    }

    // Method 8: Enhanced assignee detection
    if (!task.assignee) {
      // 8a: Look for elements with owner-related classes
      const ownerSelectors = [
        '[class*="owner"]',
        '[class*="assignee"]',
        '[class*="user-name"]',
        '[class*="assigned"]',
        '[class*="userName"]',
        '[class*="taskOwner"]',
        '[class*="record-owner"]'
      ];
      for (const selector of ownerSelectors) {
        const ownerEl = card.querySelector(selector);
        if (ownerEl) {
          task.assignee = cleanText(ownerEl.textContent);
          if (task.assignee) {
            console.log(`[Zoho Extractor] Found assignee from selector "${selector}": ${task.assignee}`);
            break;
          }
        }
      }
    }

    // 8b: Look for user avatar/image with adjacent name
    if (!task.assignee) {
      const avatarContainers = card.querySelectorAll('[class*="avatar"], [class*="user-pic"], [class*="profile"]');
      avatarContainers.forEach(container => {
        if (task.assignee) return;
        const parent = container.parentElement;
        if (parent) {
          const nameEl = parent.querySelector('span, a, div');
          if (nameEl && nameEl !== container) {
            const name = cleanText(nameEl.textContent);
            if (name && name.length > 1 && name.length < 50) {
              task.assignee = name;
              console.log(`[Zoho Extractor] Found assignee from avatar container: ${task.assignee}`);
            }
          }
        }
      });
    }

    // 8c: Look for the last row which often contains owner in Zoho cards
    if (!task.assignee) {
      const fieldRows = card.querySelectorAll('.crm-kv-card-row, [class*="kv-card-row"], [class*="field-row"], [class*="cardRow"]');
      if (fieldRows.length > 0) {
        // Check last few rows for owner
        for (let i = fieldRows.length - 1; i >= Math.max(0, fieldRows.length - 3); i--) {
          const row = fieldRows[i];
          const rowText = row.textContent.toLowerCase();
          if (rowText.includes('owner') || rowText.includes('assigned')) {
            const link = row.querySelector('a');
            const span = row.querySelector('span:last-child');
            if (link) {
              task.assignee = cleanText(link.textContent);
            } else if (span) {
              task.assignee = cleanText(span.textContent);
            }
            if (task.assignee) {
              console.log(`[Zoho Extractor] Found assignee from field row: ${task.assignee}`);
              break;
            }
          }
        }
      }
    }

    // Method 9: Enhanced Related To detection
    if (!task.relatedTo) {
      // 9a: Look for relatedTo-specific elements
      const relatedSelectors = [
        '[class*="related"]',
        '[class*="account"]',
        '[class*="deal"]',
        '[class*="regarding"]'
      ];
      for (const selector of relatedSelectors) {
        const relEl = card.querySelector(selector);
        if (relEl) {
          // Skip if it's just a label
          const text = cleanText(relEl.textContent);
          if (text && !text.toLowerCase().includes('related to') && text.length > 1) {
            task.relatedTo = text;
            console.log(`[Zoho Extractor] Found relatedTo from selector "${selector}": ${task.relatedTo}`);
            break;
          }
        }
      }
    }

    // 9b: Look for any link that's not already used
    if (!task.relatedTo) {
      const allLinks = card.querySelectorAll('a[href]');
      allLinks.forEach(link => {
        if (task.relatedTo) return;
        const href = link.getAttribute('href') || '';
        const text = cleanText(link.textContent);
        
        // Skip if it's the task itself, contact, or already identified
        if (!text || href.includes('/Tasks/') || text === task.subject || text === task.contact || text === task.assignee) {
          return;
        }
        
        // Check if it links to accounts, deals, leads, or other modules
        if (href.includes('/Accounts/') || href.includes('/Deals/') || 
            href.includes('/Leads/') || href.includes('/Potentials/') ||
            href.includes('/tab/Accounts') || href.includes('/tab/Deals') ||
            href.includes('/tab/Leads')) {
          task.relatedTo = text;
          console.log(`[Zoho Extractor] Found relatedTo from link: ${task.relatedTo}`);
        }
      });
    }

    // Method 10: If status is still empty, try to get it from card classes or parent
    if (!task.status) {
      // Check card's data attributes
      const cardStatus = card.getAttribute('data-status') || card.getAttribute('data-stage');
      if (cardStatus) {
        task.status = cardStatus;
        console.log(`[Zoho Extractor] Found status from card attribute: ${task.status}`);
      }
      
      // Check parent column again
      if (!task.status) {
        const parentColumn = card.closest('[class*="column"], [class*="stage"], [data-status]');
        if (parentColumn) {
          const colStatus = parentColumn.getAttribute('data-status') || parentColumn.getAttribute('data-stage');
          if (colStatus) {
            task.status = colStatus;
            console.log(`[Zoho Extractor] Found status from parent column: ${task.status}`);
          }
        }
      }
    }

    console.log('[Zoho Extractor] Final task extracted:', task);
    return task;
  }

  function mapTaskField(task, fieldLabel, value) {
    if (!fieldLabel || !value) return;
    
    const label = fieldLabel.toLowerCase();
    
    // Subject/Task Name
    if (label.includes('subject') || label.includes('task name') || label === 'name') {
      if (!task.subject) task.subject = value;
    } 
    // Due Date
    else if (label.includes('due date') || label.includes('due') || label === 'date') {
      if (!task.dueDate) task.dueDate = value;
    } 
    // Status
    else if (label.includes('status')) {
      if (!task.status) task.status = value;
    } 
    // Priority
    else if (label.includes('priority')) {
      if (!task.priority) task.priority = value;
    } 
    // Task Owner / Assignee
    else if (label.includes('task owner') || label.includes('owner') || label.includes('assigned to') || label.includes('assignee')) {
      if (!task.assignee) task.assignee = value;
    } 
    // Contact Name
    else if (label.includes('contact name') || label.includes('contact')) {
      if (!task.contact) task.contact = value;
    } 
    // Related To / Account
    else if (label.includes('related to') || label.includes('related') || label.includes('account name') || label.includes('account') || label.includes('deal')) {
      if (!task.relatedTo) task.relatedTo = value;
    }
  }

  // ============================================
  // FALLBACK TEXT-BASED PARSING
  // ============================================

  function parseTasksFromKanban(textNodes) {
    const records = [];
    
    // Try DOM extraction first (this is a backup call)
    const domRecords = extractTasksFromKanbanDOM();
    if (domRecords.length > 0) {
      return domRecords;
    }
    
    // Fallback to text-based parsing
    console.log('[Zoho Extractor] Falling back to text-based parsing for tasks');
    return parseTasksFromText(textNodes);
  }

  function extractTasksFromDOM() {
    // Deprecated - use extractTasksFromKanbanDOM instead
    return extractTasksFromKanbanDOM();
  }

  // Text-based fallback parser for Tasks
  function parseTasksFromText(textNodes) {
    // Original text-based fallback parser
    const records = [];
    let currentStatus = '';
    let i = 0;

    const datePattern = /^\d{2}\/\d{2}\/\d{4}$/;
    const priorities = ['Highest', 'High', 'Normal', 'Low', 'Lowest'];
    const fieldLabels = ['Due Date', 'Priority', 'Task Owner', 'Contact Name', 'Related To', 'Subject', 'Status', 'Owner', 'Assignee'];

    while (i < textNodes.length) {
      const text = textNodes[i];

      if (TASK_STATUSES.includes(text)) {
        currentStatus = text;
        i++;
        if (textNodes[i] && /^\d+$/.test(textNodes[i])) {
          i++;
        }
        continue;
      }

      if (text === 'No Tasks found.' || text === 'No Deals found.' || fieldLabels.includes(text)) {
        i++;
        continue;
      }

      if (currentStatus && 
          !datePattern.test(text) && 
          !priorities.includes(text) && 
          !/^\d+$/.test(text) &&
          !text.includes('%') &&
          !text.includes('Rs.') &&
          !text.includes('$') &&
          text.length > 2) {
        
        const subject = text;
        let j = i + 1;
        const cardTexts = [];
        
        while (j < textNodes.length && cardTexts.length < 10) {
          const nextText = textNodes[j];
          
          if (TASK_STATUSES.includes(nextText)) break;
          if (nextText === 'No Tasks found.') break;
          
          if (!datePattern.test(nextText) && 
              !priorities.includes(nextText) && 
              !fieldLabels.includes(nextText) &&
              !/^\d+$/.test(nextText) &&
              nextText.length > 2 &&
              j + 1 < textNodes.length && 
              datePattern.test(textNodes[j + 1])) {
            break;
          }
          
          if (!fieldLabels.includes(nextText)) {
            cardTexts.push(nextText);
          }
          j++;
        }

        let dueDate = '';
        let priority = '';
        let owner = '';
        let contact = '';
        let relatedTo = '';
        const nameTexts = [];

        for (const cardText of cardTexts) {
          if (datePattern.test(cardText)) {
            dueDate = cardText;
          } else if (priorities.includes(cardText)) {
            priority = cardText;
          } else if (!/^\d+$/.test(cardText) && cardText.length > 1) {
            nameTexts.push(cardText);
          }
        }

        if (nameTexts.length >= 1) owner = nameTexts[0];
        if (nameTexts.length >= 2) contact = nameTexts[1];
        if (nameTexts.length >= 3) relatedTo = nameTexts[2];

        if (subject && dueDate) {
          records.push({
            id: generateId('task'),
            subject,
            dueDate,
            status: currentStatus,
            priority,
            assignee: owner,
            contact,
            relatedTo
          });
          i = j;
          continue;
        }
      }

      i++;
    }

    return records;
  }

  function parseDealsFromKanban(textNodes) {
    const records = [];
    let currentStage = '';
    let i = 0;
    const pipelineName = extractPipelineFromPage();

    const datePattern = /^\d{2}\/\d{2}\/\d{4}$/;
    const percentPattern = /^\d+%$/;

    while (i < textNodes.length) {
      const text = textNodes[i];

      // Check if this is a stage header
      if (DEAL_STAGES.includes(text)) {
        currentStage = text;
        i++;
        // Skip count, percentage, amount that follow stage header
        while (i < textNodes.length && 
               (/^\d+$/.test(textNodes[i]) || 
                percentPattern.test(textNodes[i]) || 
                textNodes[i].includes('Rs.') ||
                textNodes[i].includes('$') ||
                textNodes[i].includes('₹'))) {
          i++;
        }
        continue;
      }

      // Skip empty messages
      if (text === 'No Deals found.' || text === 'No Tasks found.') {
        i++;
        continue;
      }

      // If we're in a stage and find what looks like a deal name
      if (currentStage && 
          !datePattern.test(text) && 
          !percentPattern.test(text) &&
          !/^\d+$/.test(text) &&
          !text.includes('Rs.') &&
          !text.includes('$') &&
          !text.includes('₹') &&
          text.length > 2 &&
          !DEAL_STAGES.includes(text)) {

        const dealName = text;
        let amount = null;
        let closingDate = '';
        let account = '';
        let contact = '';
        let owner = '';

        // Look ahead for deal details
        let j = i + 1;

        // Amount (currency value)
        if (j < textNodes.length && 
            (textNodes[j].includes('Rs.') || textNodes[j].includes('$') || textNodes[j].includes('₹'))) {
          amount = parseAmount(textNodes[j]);
          j++;
        }

        // Closing Date
        if (j < textNodes.length && datePattern.test(textNodes[j])) {
          closingDate = textNodes[j];
          j++;
        }

        // Account
        if (j < textNodes.length && 
            !DEAL_STAGES.includes(textNodes[j]) && 
            !datePattern.test(textNodes[j]) &&
            !textNodes[j].includes('Rs.') &&
            !textNodes[j].includes('$')) {
          account = textNodes[j];
          j++;
        }

        // Contact
        if (j < textNodes.length && 
            !DEAL_STAGES.includes(textNodes[j]) && 
            !datePattern.test(textNodes[j]) &&
            !textNodes[j].includes('Rs.') &&
            !textNodes[j].includes('$')) {
          contact = textNodes[j];
          j++;
        }

        // Owner
        if (j < textNodes.length && 
            !DEAL_STAGES.includes(textNodes[j]) && 
            !datePattern.test(textNodes[j]) &&
            !textNodes[j].includes('Rs.') &&
            !textNodes[j].includes('$')) {
          owner = textNodes[j];
          j++;
        }

        // Add if we found a valid deal
        if (dealName) {
          records.push({
            id: generateId('deal'),
            name: dealName,
            amount,
            stage: currentStage,
            pipeline: pipelineName,
            probability: null,
            closingDate,
            owner,
            account,
            contact,
            team: []
          });
          console.log(`[Zoho Extractor] Found deal: ${dealName} (${currentStage})`);
          i = j;
          continue;
        }
      }

      i++;
    }

    return records;
  }

  // ============================================
  // EXTRACTION FUNCTIONS - DETAIL VIEW
  // ============================================

  function extractFromDetailView(module) {
    const record = { id: extractRecordIdFromUrl() };

    // Extract all visible field-value pairs
    const fieldSelectors = [
      '[class*="field-row"]',
      '[class*="detail-field"]',
      '[class*="fieldSection"] > div',
      'tr[class*="field"]',
      '.dataRow'
    ];

    // Get field values by common label names based on module
    switch (module) {
      case 'leads':
        record.name = getFieldValueByLabel('Lead Name') || getFieldValueByLabel('Name') || getPageTitle();
        record.company = getFieldValueByLabel('Company');
        record.email = getFieldValueByLabel('Email');
        record.phone = getFieldValueByLabel('Phone') || getFieldValueByLabel('Mobile');
        record.leadSource = getFieldValueByLabel('Lead Source');
        record.status = getFieldValueByLabel('Lead Status');
        record.owner = getFieldValueByLabel('Lead Owner') || getFieldValueByLabel('Owner');
        break;

      case 'contacts':
        record.name = getFieldValueByLabel('Contact Name') || getFieldValueByLabel('Name') || getPageTitle();
        record.email = getFieldValueByLabel('Email');
        record.phone = getFieldValueByLabel('Phone') || getFieldValueByLabel('Mobile');
        record.account = getFieldValueByLabel('Account Name');
        record.owner = getFieldValueByLabel('Contact Owner') || getFieldValueByLabel('Owner');
        record.mailingAddress = getFieldValueByLabel('Mailing Address') || getFieldValueByLabel('Address');
        break;

      case 'accounts':
        record.name = getFieldValueByLabel('Account Name') || getPageTitle();
        record.website = getFieldValueByLabel('Website');
        record.phone = getFieldValueByLabel('Phone');
        record.industry = getFieldValueByLabel('Industry');
        record.owner = getFieldValueByLabel('Account Owner') || getFieldValueByLabel('Owner');
        record.revenue = parseAmount(getFieldValueByLabel('Annual Revenue'));
        break;

      case 'deals':
        record.name = getFieldValueByLabel('Deal Name') || getFieldValueByLabel('Potential Name') || getPageTitle();
        record.amount = parseAmount(getFieldValueByLabel('Amount'));
        record.stage = getFieldValueByLabel('Stage');
        record.pipeline = getFieldValueByLabel('Pipeline') || extractPipelineFromPage();
        record.probability = parseAmount(getFieldValueByLabel('Probability'));
        record.closingDate = getFieldValueByLabel('Closing Date');
        record.owner = getFieldValueByLabel('Deal Owner') || getFieldValueByLabel('Owner');
        record.account = getFieldValueByLabel('Account Name');
        record.contact = getFieldValueByLabel('Contact Name');
        record.team = extractTeamSelling();
        record.dealSplit = extractDealSplit();
        break;

      case 'tasks':
        record.subject = getFieldValueByLabel('Subject') || getPageTitle();
        record.dueDate = getFieldValueByLabel('Due Date');
        record.status = getFieldValueByLabel('Status');
        record.priority = getFieldValueByLabel('Priority');
        record.relatedTo = getFieldValueByLabel('Related To');
        record.assignee = getFieldValueByLabel('Assigned To') || getFieldValueByLabel('Task Owner');
        break;
    }

    return [record];
  }

  function extractRecordIdFromUrl() {
    const match = window.location.pathname.match(/\/(\d+)(?:\?|$|\/)/);
    return match ? match[1] : generateId('rec');
  }

  function getPageTitle() {
    const titleSelectors = [
      '[class*="record-title"]',
      '[class*="entity-name"]',
      '[class*="recordName"]',
      'h1[class*="name"]',
      '.record-header h1',
      'h1'
    ];

    for (const selector of titleSelectors) {
      const el = document.querySelector(selector);
      if (el) {
        const text = cleanText(el.textContent);
        if (text && text.length < 200) return text;
      }
    }
    return '';
  }

  function extractPipelineFromPage() {
    // Method 1: Look for pipeline dropdown/selector with various class patterns
    const pipelineSelectors = [
      '.pipelineDropdown',
      'lyte-drop-box[class*="pipeline"]',
      '[class*="pipeline-name"]',
      '[class*="pipeline-select"] option:checked',
      '[class*="pipeline"] [class*="selected"]',
      '[data-pipeline]',
      '[data-pipeline-name]',
      '.crm-pipeline-selector',
      '.crm-pipeline-name',
      'select[name*="pipeline"] option:checked',
      '[lt-prop-value*="Pipeline"]'
    ];

    for (const selector of pipelineSelectors) {
      try {
        const el = document.querySelector(selector);
        if (el) {
          const text = cleanText(el.textContent || el.value || el.getAttribute('data-pipeline') || el.getAttribute('lt-prop-value') || el.getAttribute('data-value'));
          if (text && text.length > 0 && text.length < 100) {
            console.log(`[Zoho Extractor] Pipeline from selector ${selector}: "${text}"`);
            return text;
          }
        }
      } catch (e) { /* ignore invalid selectors */ }
    }

    // Method 2: Check URL for pipeline parameter (kvId in URL is the kanban view ID)
    const url = window.location.href;
    const urlParams = new URLSearchParams(window.location.search);
    const pipelineParam = urlParams.get('pipeline') || urlParams.get('pipelineId') || urlParams.get('pipeline_id');
    if (pipelineParam) {
      console.log(`[Zoho Extractor] Pipeline from URL param: "${pipelineParam}"`);
      return decodeURIComponent(pipelineParam);
    }

    // Method 3: Look for pipeline text in page (breadcrumb, header, etc.)
    const pipelineKeywords = ['Standard Pipeline', 'Sales Pipeline', 'Enterprise Pipeline', 'Default Pipeline', 'Main Pipeline'];
    const pageText = document.body.innerText;
    for (const keyword of pipelineKeywords) {
      if (pageText.includes(keyword)) {
        console.log(`[Zoho Extractor] Pipeline from page text: "${keyword}"`);
        return keyword;
      }
    }

    // Method 4: Check for any element with pipeline-related text
    const breadcrumbs = document.querySelectorAll('.lyte-breadcrumb, [class*="breadcrumb"], [class*="header-title"]');
    for (const bc of breadcrumbs) {
      const text = bc.textContent;
      if (text.toLowerCase().includes('pipeline')) {
        const match = text.match(/([A-Za-z\s]+Pipeline)/i);
        if (match) {
          console.log(`[Zoho Extractor] Pipeline from breadcrumb: "${match[1]}"`);
          return cleanText(match[1]);
        }
      }
    }

    console.log('[Zoho Extractor] Using default pipeline name');
    return 'Standard Pipeline';
  }

  function extractTeamSelling() {
    const team = [];
    
    // Look for team selling section
    const teamSection = document.querySelector('[class*="team-selling"], [class*="deal-team"], [class*="sales-team"]');
    if (teamSection) {
      const members = teamSection.querySelectorAll('[class*="team-member"], tr');
      members.forEach(member => {
        const name = member.querySelector('[class*="name"], td:first-child')?.textContent;
        const role = member.querySelector('[class*="role"], td:nth-child(2)')?.textContent;
        if (name) {
          team.push({ name: cleanText(name), role: cleanText(role) || 'Team Member' });
        }
      });
    }

    return team;
  }

  function extractDealSplit() {
    const split = { revenue: [], overlay: [] };
    
    // Look for deal split section
    const splitSection = document.querySelector('[class*="deal-split"], [class*="revenue-split"]');
    if (splitSection) {
      const rows = splitSection.querySelectorAll('tr, [class*="split-row"]');
      rows.forEach(row => {
        const user = row.querySelector('[class*="user"], td:first-child')?.textContent;
        const percentage = parseAmount(row.querySelector('[class*="percentage"], td:nth-child(2)')?.textContent);
        const type = row.classList.contains('overlay') || row.textContent.toLowerCase().includes('overlay') ? 'overlay' : 'revenue';
        
        if (user) {
          split[type].push({ user: cleanText(user), percentage });
        }
      });
    }

    return split;
  }

  // ============================================
  // MAIN EXTRACTION ORCHESTRATOR
  // ============================================

  async function extractCurrentModule() {
    const module = detectCurrentModule();
    
    if (!module) {
      return { success: false, error: 'Could not detect Zoho CRM module. Please navigate to Leads, Contacts, Accounts, Deals, or Tasks.' };
    }

    statusIndicator.show('extracting', 'Extracting data...', module.toUpperCase());

    try {
      // Wait a bit for dynamic content to load
      await new Promise(resolve => setTimeout(resolve, 500));

      const viewType = detectViewType();
      let records = [];

      if (viewType === 'KANBAN' && (module === 'deals' || module === 'tasks')) {
        records = await extractFromKanbanView(module);
      } else if (viewType === 'DETAIL') {
        records = extractFromDetailView(module);
      } else {
        records = extractFromListView(module);
      }

      if (records.length === 0) {
        statusIndicator.show('error', 'No records found', module.toUpperCase());
        setTimeout(() => statusIndicator.hide(), 3000);
        return { success: false, error: 'No records found on this page.' };
      }

      // Send to service worker for storage
      const response = await chrome.runtime.sendMessage({
        type: 'SAVE_EXTRACTED_DATA',
        payload: { module, data: records }
      });

      statusIndicator.show('success', `Extracted ${records.length} records`, module.toUpperCase());
      setTimeout(() => statusIndicator.hide(), 3000);

      return { success: true, module, count: records.length, viewType };

    } catch (error) {
      console.error('Extraction error:', error);
      statusIndicator.show('error', 'Extraction failed', module?.toUpperCase() || '');
      setTimeout(() => statusIndicator.hide(), 3000);
      return { success: false, error: error.message };
    }
  }

  // ============================================
  // MESSAGE LISTENER
  // ============================================

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'EXTRACT_CURRENT_MODULE') {
      extractCurrentModule()
        .then(result => sendResponse(result))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true; // Keep channel open for async response
    }

    if (message.action === 'GET_CURRENT_MODULE') {
      const module = detectCurrentModule();
      const viewType = detectViewType();
      sendResponse({ module, viewType });
      return false;
    }

    if (message.action === 'PING') {
      sendResponse({ success: true, loaded: true });
      return false;
    }
  });

  // Log initialization
  console.log('Zoho CRM Extractor content script loaded');

})();
