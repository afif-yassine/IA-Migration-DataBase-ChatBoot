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
            reduction REAL DEFAULT 75.0,
            prix_remise REAL DEFAULT 0,
            alias_group_id INTEGER DEFAULT NULL,
            ean TEXT DEFAULT NULL,
            conditionnement TEXT DEFAULT NULL,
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
        CREATE INDEX IF NOT EXISTS idx_produits_alias_group ON produits(alias_group_id);

        CREATE TABLE IF NOT EXISTS import_sessions (
            id TEXT PRIMARY KEY, /* UUID */
            fournisseur_id INTEGER,
            detected_fournisseur_nom TEXT DEFAULT NULL,
            fichier_nom TEXT NOT NULL,
            status TEXT DEFAULT 'pending', /* pending, reviewing, completed, failed */
            total_lignes INTEGER DEFAULT 0,
            lignes_valides INTEGER DEFAULT 0,
            lignes_erreurs INTEGER DEFAULT 0,
            doublons_detectes INTEGER DEFAULT 0,
            nouvelles_categories TEXT, /* JSON array chars */
            mapping_report TEXT, /* JSON: column mappings with confidence */
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS staging_rows (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            ligne_excel INTEGER NOT NULL,
            sheet_name TEXT DEFAULT NULL,
            raw_data TEXT NOT NULL, /* JSON representation of the row */
            status TEXT DEFAULT 'valid', /* valid, error, conflict */
            message_erreur TEXT,
            reference TEXT,
            designation TEXT,
            sous_famille_nom TEXT,
            source_categorie TEXT DEFAULT NULL, /* Original category from source file */
            produit_id_match INTEGER, /* If match found */
            FOREIGN KEY (session_id) REFERENCES import_sessions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS import_conflicts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            staging_row_id INTEGER NOT NULL,
            produit_existant_id INTEGER NOT NULL,
            type_conflit TEXT, /* exact_match, cross_supplier, designation_similaire */
            resolution TEXT DEFAULT 'pending', /* pending, ignore, update, create_alias */
            FOREIGN KEY (session_id) REFERENCES import_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY (staging_row_id) REFERENCES staging_rows(id) ON DELETE CASCADE,
            FOREIGN KEY (produit_existant_id) REFERENCES produits(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS packs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fournisseur_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            reduction REAL DEFAULT 0,
            active INTEGER DEFAULT 1,
            start_date TEXT DEFAULT NULL,
            end_date TEXT DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS pack_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            pack_id INTEGER NOT NULL,
            produit_id INTEGER NOT NULL,
            quantity INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (pack_id) REFERENCES packs(id) ON DELETE CASCADE,
            FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE CASCADE
        );
    """)

    # N'insérer les données par défaut QUE si les tables sont vides
    # Cela évite de recréer les catégories Fischer si l'utilisateur les a supprimées ou renommées.
    
    # Check suppliers
    cursor.execute("SELECT COUNT(*) as c FROM fournisseurs")
    if cursor.fetchone()["c"] == 0:
        cursor.execute(
            "INSERT INTO fournisseurs (nom, notes) VALUES (?, ?)",
            ("Fischer", "Fournisseur principal — catalogue Fischer")
        )

    # Check univers
    cursor.execute("SELECT COUNT(*) as c FROM univers")
    if cursor.fetchone()["c"] == 0:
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
                "INSERT INTO univers (nom, icone, ordre) VALUES (?, ?, ?)",
                (nom, icone, ordre)
            )

    conn.commit()
    conn.close()

    # Migrate: add image columns if they don't exist
    migrate_add_image_columns()


def migrate_add_image_columns():
    """Add image columns and new feature columns to existing database."""
    conn = get_db()
    cursor = conn.cursor()

    # Check existing produits columns
    cursor.execute("PRAGMA table_info(produits)")
    columns = [col[1] for col in cursor.fetchall()]

    if 'image_data' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN image_data BLOB DEFAULT NULL")
    if 'image_type' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN image_type TEXT DEFAULT NULL")
    if 'reduction' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN reduction REAL DEFAULT 75.0")
    if 'prix_remise' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN prix_remise REAL DEFAULT 0")
    if 'alias_group_id' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN alias_group_id INTEGER DEFAULT NULL")
    if 'ean' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN ean TEXT DEFAULT NULL")
    if 'conditionnement' not in columns:
        cursor.execute("ALTER TABLE produits ADD COLUMN conditionnement TEXT DEFAULT NULL")

    # Create index for alias_group_id if not exists
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_produits_alias_group ON produits(alias_group_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_produits_ean ON produits(ean)")

    # Migrate import_sessions
    cursor.execute("PRAGMA table_info(import_sessions)")
    session_cols = [col[1] for col in cursor.fetchall()]
    if 'detected_fournisseur_nom' not in session_cols:
        cursor.execute("ALTER TABLE import_sessions ADD COLUMN detected_fournisseur_nom TEXT DEFAULT NULL")
    if 'mapping_report' not in session_cols:
        cursor.execute("ALTER TABLE import_sessions ADD COLUMN mapping_report TEXT DEFAULT NULL")

    # Migrate staging_rows
    cursor.execute("PRAGMA table_info(staging_rows)")
    staging_cols = [col[1] for col in cursor.fetchall()]
    if 'source_categorie' not in staging_cols:
        cursor.execute("ALTER TABLE staging_rows ADD COLUMN source_categorie TEXT DEFAULT NULL")
    if 'sheet_name' not in staging_cols:
        cursor.execute("ALTER TABLE staging_rows ADD COLUMN sheet_name TEXT DEFAULT NULL")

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
