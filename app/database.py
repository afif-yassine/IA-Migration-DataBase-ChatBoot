"""
database.py — SQLite database models and setup for Fischer Catalog
"""
import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(__file__), "data", "catalog.db")


def get_db():
    """Get a database connection with row factory."""
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """Initialize the database schema."""
    conn = get_db()
    cursor = conn.cursor()

    cursor.executescript("""
        CREATE TABLE IF NOT EXISTS fournisseurs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nom TEXT NOT NULL UNIQUE,
            contact TEXT DEFAULT '',
            telephone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            adresse TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS univers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nom TEXT NOT NULL UNIQUE,
            icone TEXT DEFAULT '📦',
            ordre INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS familles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nom TEXT NOT NULL,
            univers_id INTEGER NOT NULL,
            FOREIGN KEY (univers_id) REFERENCES univers(id) ON DELETE CASCADE,
            UNIQUE(nom, univers_id)
        );

        CREATE TABLE IF NOT EXISTS sous_familles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nom TEXT NOT NULL,
            famille_id INTEGER NOT NULL,
            FOREIGN KEY (famille_id) REFERENCES familles(id) ON DELETE CASCADE,
            UNIQUE(nom, famille_id)
        );

        CREATE TABLE IF NOT EXISTS produits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reference TEXT,
            designation TEXT NOT NULL,
            sous_famille_id INTEGER,
            fournisseur_id INTEGER DEFAULT 1,
            min_commande INTEGER DEFAULT 1,
            unite_prix REAL DEFAULT 1,
            uq_prix TEXT DEFAULT 'PCE',
            tarif REAL DEFAULT 0,
            prix_vente REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            image_data BLOB DEFAULT NULL,
            image_type TEXT DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sous_famille_id) REFERENCES sous_familles(id) ON DELETE SET NULL,
            FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_produits_reference ON produits(reference);
        CREATE INDEX IF NOT EXISTS idx_produits_designation ON produits(designation);
        CREATE INDEX IF NOT EXISTS idx_produits_sous_famille ON produits(sous_famille_id);
        CREATE INDEX IF NOT EXISTS idx_produits_fournisseur ON produits(fournisseur_id);
    """)

    # Insert default supplier
    cursor.execute(
        "INSERT OR IGNORE INTO fournisseurs (nom, notes) VALUES (?, ?)",
        ("Fischer", "Fournisseur principal — catalogue Fischer")
    )

    # Insert the 6 Univers
    univers_data = [
        ("Chevilles & Fixations", "🔩", 1),
        ("Visserie", "🪛", 2),
        ("Chimie du Bâtiment", "🧪", 3),
        ("Supportage & Tuyauterie", "📐", 4),
        ("Outillage & Perçage", "🔧", 5),
        ("Accessoires & Divers", "🏗️", 6),
    ]
    for nom, icone, ordre in univers_data:
        cursor.execute(
            "INSERT OR IGNORE INTO univers (nom, icone, ordre) VALUES (?, ?, ?)",
            (nom, icone, ordre)
        )

    conn.commit()
    conn.close()

    # Migrate: add image columns if they don't exist
    migrate_add_image_columns()


def migrate_add_image_columns():
    """Add image columns to existing database."""
    conn = get_db()
    cursor = conn.cursor()

    # Check if image_data column exists
    cursor.execute("PRAGMA table_info(produits)")
    columns = [col[1] for col in cursor.fetchall()]

    if 'image_data' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN image_data BLOB DEFAULT NULL")
    if 'image_type' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN image_type TEXT DEFAULT NULL")

    conn.commit()
    conn.close()


def query_db(sql, params=(), one=False):
    """Execute a SELECT query and return results as list of dicts."""
    conn = get_db()
    cursor = conn.execute(sql, params)
    rows = cursor.fetchall()
    conn.close()
    if one:
        return dict(rows[0]) if rows else None
    return [dict(r) for r in rows]


def execute_db(sql, params=()):
    """Execute an INSERT/UPDATE/DELETE and return lastrowid."""
    conn = get_db()
    cursor = conn.execute(sql, params)
    conn.commit()
    lastrowid = cursor.lastrowid
    conn.close()
    return lastrowid
