"""
main.py — Fischer Catalog Desktop App
Launches the FastAPI server and opens the browser.
"""
import os
import sys
import webbrowser
import threading
import uvicorn
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware

from app.database import init_db
from app.routes import router
from app.importer import import_excel
from app.import_wizard.schema import init_wizard_schema
from app.import_wizard.routes import router as import_wizard_router, meta_router as import_wizard_meta_router

# ─── App Setup ─────────────────────────────────────────────────────────

app = FastAPI(title="Fischer Catalog", version="1.0.0")

# ─── CORS — allow React dev server (Vite on port 5173) ─────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(import_wizard_router)
app.include_router(import_wizard_meta_router)

# Serve static files
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def serve_index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.on_event("startup")
def startup():
    """Initialize DB and auto-import Excel on first run."""
    init_db()
    init_wizard_schema()

    # Check if database is empty → auto-import
    from app.database import query_db
    count = query_db("SELECT COUNT(*) as c FROM produits", one=True)["c"]
    if count == 0:
        # Look for Excel file in parent directory
        parent_dir = os.path.dirname(os.path.dirname(__file__))
        for fname in os.listdir(parent_dir):
            if fname.endswith(".xlsx") and "GAMMES" in fname.upper():
                excel_path = os.path.join(parent_dir, fname)
                print(f"\n📥 Auto-importing: {fname}")
                stats = import_excel(excel_path)
                print(f"✅ Import complete: {stats['imported']} products imported, "
                      f"{stats['duplicates']} duplicates, {stats['skipped']} skipped, "
                      f"{stats['errors']} errors\n")
                break


def open_browser():
    """Open browser after a short delay."""
    import time
    time.sleep(1.5)
    webbrowser.open("http://localhost:8001")


if __name__ == "__main__":
    print("\n" + "=" * 50)
    print("  🔩 Fischer Catalog — Desktop App")
    print("  📍 http://localhost:8001")
    print("=" * 50 + "\n")

    # Open browser in background thread
    threading.Thread(target=open_browser, daemon=True).start()

    uvicorn.run(app, host="0.0.0.0", port=8001, log_level="info")
