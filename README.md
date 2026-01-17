# Zoho CRM Data Extractor - Chrome Extension

A Chrome Extension (Manifest V3) that extracts data from Zoho CRM modules (Leads, Contacts, Accounts, Deals, Tasks), stores them locally using `chrome.storage.local`, and displays them in a popup dashboard.

## Features

- ✅ Extract data from 5 Zoho CRM modules: **Leads, Contacts, Accounts, Deals, Tasks**
- ✅ Handles **multiple pipelines** for Deals with pipeline grouping
- ✅ Supports **List View** and **Kanban View** extraction
- ✅ **Auto-expands** collapsed Kanban columns to capture all deals
- ✅ **Shadow DOM** status indicator for extraction feedback
- ✅ **Real-time sync** across tabs using `chrome.storage.onChanged`
- ✅ **Search/filter** across all extracted data
- ✅ **Delete** individual records
- ✅ **Export** data as JSON or CSV
- ✅ **Deduplication** by record ID
- ✅ **Race condition handling** with write queue

## Installation

### From Source (Developer Mode)

1. **Clone/Download** this repository:
   ```bash
   git clone <repo-url>
   cd zoho-crm-extractor
   ```

2. **Generate PNG icons** from the SVG files (or use any 16x16, 48x48, 128x128 PNG icons):
   - You can use online tools like [CloudConvert](https://cloudconvert.com/svg-to-png) or Inkscape
   - Save as `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png`

3. **Load the extension in Chrome**:
   - Open Chrome and navigate to `chrome://extensions/`
   - Enable **Developer mode** (toggle in top right)
   - Click **Load unpacked**
   - Select the `zoho-crm-extractor` folder

4. **Pin the extension** for easy access (click the puzzle icon in Chrome toolbar)

## Usage

1. **Navigate to Zoho CRM** (https://crm.zoho.com or your regional domain)
2. **Go to any module** (Leads, Contacts, Accounts, Deals, or Tasks)
3. **Click the extension icon** to open the popup dashboard
4. **Click "Extract Current Module"** button
5. Watch the **status indicator** on the page showing extraction progress
6. **View extracted data** in the popup dashboard

### Extracting from Different Views

- **List View**: Navigate to any module's list view (table format)
- **Kanban View**: For Deals, you can use the Kanban/Pipeline view
- **Detail View**: Open a single record to extract detailed information

### Managing Data

- **Search**: Use the search bar to filter records by any field
- **Delete**: Click the 🗑️ icon on any record to remove it
- **Export**: Click the 📥 icon to export as JSON or CSV
- **Switch tabs**: Click on Leads, Contacts, Accounts, Deals, or Tasks tabs

## Project Structure

```
zoho-crm-extractor/
├── manifest.json           # Chrome Extension manifest (V3)
├── service-worker.js       # Background service worker
├── content/
│   └── content-script.js   # DOM scraping + Shadow DOM indicator
├── popup/
│   ├── popup.html          # Popup entry point
│   ├── popup.js            # Dashboard UI logic
│   └── styles.css          # TailwindCSS-inspired styles
├── icons/
│   ├── icon16.svg/.png
│   ├── icon48.svg/.png
│   └── icon128.svg/.png
└── README.md
```

## DOM Selection Strategy

Zoho CRM uses **dynamically generated class names** that change frequently. Our extraction strategy prioritizes stability:

### 1. Data Attributes (Most Stable)
```javascript
// Preferred - data attributes are usually stable
'[data-id]', '[data-record-id]', '[data-field]', '[data-stage]'
```

### 2. Semantic HTML Elements
```javascript
// Tables, headers, links - structure is consistent
'table tbody tr', 'thead th', 'a[href*="/crm/"]'
```

### 3. URL Patterns
```javascript
// Detect module from URL
'/tab/leads', '/tab/deals', '/tab/contacts'
// Extract record IDs from URLs
/\/(\d+)(?:\?|$|\/)/
```

### 4. XPath Text Matching
```javascript
// Find elements by their text content
`//*[contains(text(), "Lead Owner")]`
```

### 5. Field Label Association
```javascript
// Find value by its label
getFieldValueByLabel('Company') // Looks for adjacent value element
```

### Why NOT Class Selectors?
Zoho uses obfuscated classes like `._3kF9z`, `.lyte-button-8Hd` which change between deployments and sessions. These are **never used** for extraction.

## Storage Schema

```javascript
{
  "zoho_data": {
    "leads": [
      {
        "id": "12345",
        "name": "John Doe",
        "company": "Acme Inc",
        "email": "john@acme.com",
        "phone": "+1234567890",
        "leadSource": "Web Form",
        "status": "Contacted",
        "owner": "Sales Rep",
        "updatedAt": 1705500000000
      }
    ],
    "contacts": [
      {
        "id": "23456",
        "name": "Jane Smith",
        "email": "jane@company.com",
        "phone": "+1987654321",
        "account": "Company Corp",
        "owner": "Account Manager",
        "mailingAddress": "123 Main St"
      }
    ],
    "accounts": [
      {
        "id": "34567",
        "name": "Enterprise Inc",
        "website": "https://enterprise.com",
        "phone": "+1122334455",
        "industry": "Technology",
        "owner": "Account Exec",
        "revenue": 5000000
      }
    ],
    "deals": [
      {
        "id": "45678",
        "name": "Big Enterprise Deal",
        "stage": "Negotiation",
        "pipeline": "Enterprise Sales",
        "closingDate": "2026-03-15",
        "owner": "Deal Owner",
        "account": "Enterprise Inc",
        "contact": "Jane Smith"
      }
    ],
    "tasks": [
      {
        "id": "56789",
        "subject": "Follow up call",
        "dueDate": "2026-01-20",
        "status": "In Progress",
        "priority": "High",
        "relatedTo": "Big Enterprise Deal",
        "assignee": "Sales Rep"
      }
    ],
    "lastSync": {
      "leads": 1705500000000,
      "contacts": 1705500000000,
      "accounts": 1705500000000,
      "deals": 1705500000000,
      "tasks": 1705500000000
    }
  }
}
```

### Data Integrity

- **Deduplication**: Records are deduplicated by `id` field - new extractions update existing records
- **Race Condition Handling**: Write operations use a sequential queue to prevent concurrent writes
- **Timestamps**: Each module tracks `lastSync` timestamp, records track `updatedAt`

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         POPUP UI                                 │
│  - Tabbed dashboard (Leads/Contacts/Accounts/Deals/Tasks)       │
│  - Search & filter                                               │
│  - Delete records                                                │
│  - Export JSON/CSV                                               │
└──────────────────────────┬──────────────────────────────────────┘
                           │ chrome.runtime.sendMessage
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    SERVICE WORKER                                │
│  - Message routing hub                                           │
│  - chrome.storage.local operations                               │
│  - Deduplication & write queue                                   │
│  - CSV/JSON export generation                                    │
└──────────────────────────┬──────────────────────────────────────┘
                           │ chrome.tabs.sendMessage
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    CONTENT SCRIPT                                │
│  - Module detection (URL + DOM)                                  │
│  - View type detection (List/Kanban/Detail)                      │
│  - DOM scraping with stable selectors                            │
│  - Shadow DOM status indicator                                   │
└─────────────────────────────────────────────────────────────────┘
```

### Message Flow

1. User clicks **"Extract Current Module"** in popup
2. Popup sends `TRIGGER_EXTRACTION` to service worker
3. Service worker forwards to content script via `chrome.tabs.sendMessage`
4. Content script detects module/view, scrapes DOM, returns data
5. Content script sends `SAVE_EXTRACTED_DATA` to service worker
6. Service worker deduplicates and saves to `chrome.storage.local`
7. Popup receives response and refreshes via `chrome.storage.onChanged`

## API Reference

### Service Worker Messages

| Type | Payload | Description |
|------|---------|-------------|
| `SAVE_EXTRACTED_DATA` | `{ module, data }` | Save extracted records |
| `GET_ALL_DATA` | - | Get all stored data |
| `GET_MODULE_DATA` | `{ module }` | Get data for specific module |
| `DELETE_RECORD` | `{ module, id }` | Delete a record |
| `CLEAR_MODULE` | `{ module }` | Clear all records in module |
| `EXPORT_DATA` | `{ format }` | Export as 'json' or 'csv' |
| `TRIGGER_EXTRACTION` | `{ tabId }` | Trigger extraction on tab |

### Content Script Messages

| Action | Response | Description |
|--------|----------|-------------|
| `EXTRACT_CURRENT_MODULE` | `{ success, module, count }` | Extract current page |
| `GET_CURRENT_MODULE` | `{ module, viewType }` | Detect current module |
| `PING` | `{ success, loaded }` | Check if script is loaded |

## Troubleshooting

### "Content script not loaded"
- Refresh the Zoho CRM page
- Make sure you're on a `zoho.com/crm` or `zohocrm.com` URL

### "No records found"
- Make sure records are visible on the page (not loading)
- Wait for the page to fully load before extracting
- Try scrolling down to load more records

### Extraction misses some fields
- Some fields may not be visible in list view
- Try extracting from detail view for complete data
- Check if fields are collapsed/hidden in the UI

## License

MIT License - Feel free to modify and use.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Test with Zoho CRM free trial
4. Submit a pull request

---

Built for Swades Assignment
