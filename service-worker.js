// Zoho CRM Data Extractor - Service Worker (Background Script)
// Handles message routing and storage management

// Storage schema
const DEFAULT_STORAGE = {
  zoho_data: {
    leads: [],
    contacts: [],
    accounts: [],
    deals: [],
    tasks: [],
    lastSync: {
      leads: null,
      contacts: null,
      accounts: null,
      deals: null,
      tasks: null
    }
  }
};

// Write queue to prevent race conditions
let writeQueue = Promise.resolve();

// Initialize storage on install
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(['zoho_data']);
  if (!existing.zoho_data) {
    await chrome.storage.local.set(DEFAULT_STORAGE);
  }
  console.log('Zoho CRM Extractor installed');
});

// Message handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(response => sendResponse(response))
    .catch(error => sendResponse({ success: false, error: error.message }));
  return true; // Keep channel open for async response
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'SAVE_EXTRACTED_DATA':
      return await saveExtractedData(message.payload);
    
    case 'GET_ALL_DATA':
      return await getAllData();
    
    case 'GET_MODULE_DATA':
      return await getModuleData(message.payload.module);
    
    case 'DELETE_RECORD':
      return await deleteRecord(message.payload.module, message.payload.id);
    
    case 'CLEAR_MODULE':
      return await clearModule(message.payload.module);
    
    case 'EXPORT_DATA':
      return await exportData(message.payload.format);
    
    case 'TRIGGER_EXTRACTION':
      return await triggerExtraction(message.payload.tabId);
    
    default:
      throw new Error(`Unknown message type: ${message.type}`);
  }
}

// Save extracted data with deduplication
async function saveExtractedData({ module, data }) {
  return new Promise((resolve, reject) => {
    writeQueue = writeQueue.then(async () => {
      try {
        const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
        const existingData = zoho_data[module] || [];
        
        // Deduplicate by ID - update existing, add new
        const dataMap = new Map();
        existingData.forEach(item => dataMap.set(item.id, item));
        data.forEach(item => {
          if (item.id) {
            dataMap.set(item.id, { ...dataMap.get(item.id), ...item, updatedAt: Date.now() });
          }
        });
        
        zoho_data[module] = Array.from(dataMap.values());
        zoho_data.lastSync[module] = Date.now();
        
        await chrome.storage.local.set({ zoho_data });
        
        resolve({ 
          success: true, 
          count: data.length, 
          total: zoho_data[module].length 
        });
      } catch (error) {
        reject(error);
      }
    });
  });
}

// Get all data
async function getAllData() {
  const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
  return { success: true, data: zoho_data || DEFAULT_STORAGE.zoho_data };
}

// Get module-specific data
async function getModuleData(module) {
  const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
  return { 
    success: true, 
    data: zoho_data?.[module] || [],
    lastSync: zoho_data?.lastSync?.[module] || null
  };
}

// Delete a record
async function deleteRecord(module, id) {
  return new Promise((resolve, reject) => {
    writeQueue = writeQueue.then(async () => {
      try {
        const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
        zoho_data[module] = zoho_data[module].filter(item => item.id !== id);
        await chrome.storage.local.set({ zoho_data });
        resolve({ success: true });
      } catch (error) {
        reject(error);
      }
    });
  });
}

// Clear all data for a module
async function clearModule(module) {
  return new Promise((resolve, reject) => {
    writeQueue = writeQueue.then(async () => {
      try {
        const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
        zoho_data[module] = [];
        zoho_data.lastSync[module] = null;
        await chrome.storage.local.set({ zoho_data });
        resolve({ success: true });
      } catch (error) {
        reject(error);
      }
    });
  });
}

// Export data as JSON or CSV
async function exportData(format) {
  const { zoho_data } = await chrome.storage.local.get(['zoho_data']);
  
  if (format === 'json') {
    return { success: true, data: JSON.stringify(zoho_data, null, 2), format: 'json' };
  }
  
  if (format === 'csv') {
    const csvData = {};
    for (const module of ['leads', 'contacts', 'accounts', 'deals', 'tasks']) {
      if (zoho_data[module]?.length > 0) {
        csvData[module] = convertToCSV(zoho_data[module]);
      }
    }
    return { success: true, data: csvData, format: 'csv' };
  }
  
  throw new Error('Invalid export format');
}

// Convert array of objects to CSV
function convertToCSV(data) {
  if (!data || data.length === 0) return '';
  
  const headers = Object.keys(data[0]);
  const rows = data.map(row => 
    headers.map(header => {
      let cell = row[header];
      if (cell === null || cell === undefined) cell = '';
      if (typeof cell === 'object') cell = JSON.stringify(cell);
      // Escape quotes and wrap in quotes if contains comma
      cell = String(cell).replace(/"/g, '""');
      if (cell.includes(',') || cell.includes('\n') || cell.includes('"')) {
        cell = `"${cell}"`;
      }
      return cell;
    }).join(',')
  );
  
  return [headers.join(','), ...rows].join('\n');
}

// Trigger extraction on a specific tab
async function triggerExtraction(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { action: 'EXTRACT_CURRENT_MODULE' });
    return response;
  } catch (error) {
    return { success: false, error: 'Content script not loaded. Please refresh the Zoho CRM page.' };
  }
}
