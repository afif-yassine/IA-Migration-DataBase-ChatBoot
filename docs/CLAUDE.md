# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Fischer Catalog** is a desktop web application for managing a construction/hardware product catalog. It provides a FastAPI backend with a vanilla JavaScript frontend, packaged as a self-contained desktop app that launches a local server and opens a browser.

## Development Commands

```bash
# Run the application (launches server + opens browser)
python app/main.py

# The server runs on http://localhost:8001
```

No build step, test suite, or linting is configured. The app runs directly with Python.

## Architecture

### Tech Stack
- **Backend**: FastAPI + SQLite (WAL mode)
- **Frontend**: Vanilla JavaScript, HTML, CSS (no framework)
- **Excel Processing**: openpyxl with zipfile-based image extraction

### Key Files

| File | Purpose |
|------|---------|
| `app/main.py` | Entry point - starts uvicorn server and opens browser |
| `app/routes.py` | FastAPI API endpoints (CRUD, import/export, dashboard) |
| `app/database.py` | SQLite schema, connection management, migrations |
| `app/importer.py` | Excel import with hardcoded classification mappings |
| `app/smart_importer.py` | Hybrid rule-based/AI column detection for flexible Excel imports |
| `app/static/` | Frontend assets (SPA-style JS app) |

### Data Model

Hierarchy: **Univers → Familles → Sous-Familles → Produits**

- `univers` - 6 fixed categories (Chevilles & Fixations, Visserie, Chimie du Bâtiment, Supportage & Tuyauterie, Outillage & Perçage, Accessoires & Divers)
- `familles` - Product families within a universe
- `sous_familles` - Sub-families within a family
- `produits` - Products with reference, designation, pricing, images, and optional `alias_group_id` for linking variants
- `fournisseurs` - Suppliers

### Import System

Two importers exist:

1. **`importer.py`** - Classic importer with hardcoded `SOUS_FAMILLE_MAP` and `SHEET_FALLBACK` mappings for known Fischer Excel formats. Extracts images from Excel using zipfile parsing.

2. **`smart_importer.py`** - Hybrid importer that:
   - Uses rule-based column matching (aliases, similarity scoring)
   - Falls back to AI-style heuristic analysis for unknown columns
   - Learns and saves manual mappings to `app/config/smart_mappings.json`
   - Exports analysis via `/api/import/smart/analyze` endpoint

### Key Features to Know

- **Auto-import**: On startup, if DB is empty, searches parent directory for `.xlsx` files containing "GAMMES" and auto-imports
- **Alias groups**: Products can be linked as aliases (variants) via `alias_group_id`; searching finds all aliases in a group
- **Image storage**: Images are extracted from Excel and stored as BLOBs in SQLite
- **Pricing**: `prix_remise` is auto-calculated as `tarif * (1 - reduction/100)`
- **Export**: Products can be exported to Excel with styling

### Frontend

Single-page application in `app/static/`:
- `index.html` - Main layout with tab navigation
- `app.js` - Vanilla JS with fetch-based API calls, modular view system
- `style.css` - Custom CSS with responsive design

Views: Dashboard, Tree (hierarchical browser), Products (search/grid), Fournisseurs, Import/Export

### Database

SQLite file at `app/data/catalog.db` with WAL mode enabled. Migrations are handled ad-hoc in `database.py` (check columns exist, add if missing).

## File Locations

- Database: `app/data/catalog.db`
- Smart mappings config: `app/config/smart_mappings.json`
- Excel files for auto-import: Place in repo root with "GAMMES" in filename
