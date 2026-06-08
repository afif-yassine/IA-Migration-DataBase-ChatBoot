"""
schema.py — SQL schema and migrations for the intelligent import wizard.

Tables are prefixed `imp_` to avoid colliding with the legacy
`import_sessions` / `staging_rows` / `import_conflicts` tables used by
`smart_importer`.
"""
from app.database import get_db


WIZARD_STATES = (
    "DRAFT",
    "UPLOADED",
    "SCANNED",
    "MAPPED",
    "SUPPLIER_RESOLVED",
    "CATEGORIES_PROPOSED",
    "CATEGORIES_VALIDATED",
    "PRODUCTS_STAGED",
    "CONFLICTS_RESOLVED",
    "PRODUCTS_VALIDATED",
    "REPORT_GENERATED",
    "COMMITTED",
    "CANCELLED",
    "FAILED",
)


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS imp_sessions (
    id TEXT PRIMARY KEY,                     -- uuid4
    state TEXT NOT NULL DEFAULT 'DRAFT',
    fournisseur_id INTEGER,
    fournisseur_detected_name TEXT,
    fournisseur_resolution TEXT,             -- new|existing|fuzzy|null
    file_id INTEGER,
    active_sheet TEXT,
    stats_json TEXT,                         -- aggregated counts
    created_by TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    committed_at DATETIME,
    FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_imp_sessions_state ON imp_sessions(state);
CREATE INDEX IF NOT EXISTS idx_imp_sessions_fournisseur ON imp_sessions(fournisseur_id);

CREATE TABLE IF NOT EXISTS imp_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime TEXT,
    sha256 TEXT,
    uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_sheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    header_row INTEGER,
    data_start_row INTEGER,
    data_end_row INTEGER,
    n_columns INTEGER,
    n_rows INTEGER,
    scan_summary_json TEXT,
    FOREIGN KEY (file_id) REFERENCES imp_files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_column_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    sheet_id INTEGER,
    excel_column_index INTEGER NOT NULL,
    excel_column_label TEXT,
    target_field TEXT,                       -- reference|designation|tarif|...|ignorer
    confidence REAL DEFAULT 0,
    source TEXT DEFAULT 'rule',              -- rule|ai|user|profile
    validated INTEGER DEFAULT 0,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (sheet_id) REFERENCES imp_sheets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_imp_column_mappings_session ON imp_column_mappings(session_id);

CREATE TABLE IF NOT EXISTS imp_supplier_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fournisseur_id INTEGER NOT NULL UNIQUE,
    mappings_json TEXT,
    rules_json TEXT,
    version INTEGER DEFAULT 1,
    last_used_at DATETIME,
    FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_staging_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    sheet_id INTEGER,
    row_number INTEGER NOT NULL,
    raw_json TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_imp_staging_rows_session ON imp_staging_rows(session_id);

CREATE TABLE IF NOT EXISTS imp_staging_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    staging_row_id INTEGER,
    reference TEXT,
    designation TEXT,
    tarif REAL,
    prix_vente REAL,
    reduction REAL,
    prix_remise REAL,
    uq_prix TEXT,
    unite_prix REAL,
    min_commande INTEGER,
    ean TEXT,
    conditionnement TEXT,
    notes TEXT,
    source_categorie TEXT,
    proposed_sous_famille_id INTEGER,
    proposed_category_proposal_id INTEGER,
    match_product_id INTEGER,
    status TEXT DEFAULT 'new',               -- new|update|conflict|incomplete|ignored|validated
    confidence REAL DEFAULT 0,
    ai_reasoning TEXT,
    errors_json TEXT,
    warnings_json TEXT,
    user_overrides_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (staging_row_id) REFERENCES imp_staging_rows(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_imp_staging_products_session ON imp_staging_products(session_id, status);
CREATE INDEX IF NOT EXISTS idx_imp_staging_products_ref ON imp_staging_products(reference);
CREATE INDEX IF NOT EXISTS idx_imp_staging_products_ean ON imp_staging_products(ean);

CREATE TABLE IF NOT EXISTS imp_category_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    source_label TEXT,
    proposed_action TEXT,                    -- create|use_existing|merge|ambiguous
    target_univers_id INTEGER,
    target_famille_id INTEGER,
    target_sous_famille_id INTEGER,
    proposed_univers_name TEXT,
    proposed_famille_name TEXT,
    proposed_sous_famille_name TEXT,
    similar_existing_json TEXT,
    confidence REAL DEFAULT 0,
    ai_reasoning TEXT,
    user_decision TEXT,
    user_decision_payload_json TEXT,
    decided_at DATETIME,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_imp_category_proposals_session ON imp_category_proposals(session_id);

CREATE TABLE IF NOT EXISTS imp_product_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staging_product_id INTEGER NOT NULL,
    produit_id INTEGER NOT NULL,
    match_type TEXT,                         -- ref|ean|designation|fuzzy
    similarity REAL,
    fields_diff_json TEXT,
    FOREIGN KEY (staging_product_id) REFERENCES imp_staging_products(id) ON DELETE CASCADE,
    FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_conflicts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    staging_product_id INTEGER NOT NULL,
    conflict_type TEXT,
    details_json TEXT,
    resolution TEXT,
    resolved_at DATETIME,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (staging_product_id) REFERENCES imp_staging_products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    source TEXT,                             -- chat|preset|profile
    type TEXT,                               -- APPLY_DISCOUNT|SET_DEFAULT_VALUE|...
    payload_json TEXT,
    scope_json TEXT,
    active INTEGER DEFAULT 1,
    impact_count INTEGER DEFAULT 0,
    applied_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS imp_ai_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    rule_id INTEGER,
    user_message TEXT,
    action_type TEXT,
    action_payload_json TEXT,
    status TEXT DEFAULT 'proposed',          -- proposed|applied|rejected
    impact_count INTEGER DEFAULT 0,
    risk_level TEXT,
    confidence REAL,
    preview_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    decided_at DATETIME,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (rule_id) REFERENCES imp_rules(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS imp_decision_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    actor TEXT,                              -- user|ai|system
    entity_type TEXT,
    entity_id TEXT,
    action TEXT,
    before_json TEXT,
    after_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_imp_decision_logs_session ON imp_decision_logs(session_id, created_at);

CREATE TABLE IF NOT EXISTS imp_session_custom_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    field_key TEXT NOT NULL,                 -- snake_case identifier
    label TEXT NOT NULL,
    field_type TEXT NOT NULL DEFAULT 'text', -- text|number|integer
    ordre INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE,
    UNIQUE(session_id, field_key)
);

CREATE TABLE IF NOT EXISTS imp_ai_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,                       -- 'user' | 'assistant' | 'system'
    content TEXT NOT NULL,
    actions_json TEXT,                        -- attached AI action ids (assistant only)
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_imp_ai_messages_session ON imp_ai_messages(session_id, id);

CREATE TABLE IF NOT EXISTS imp_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    summary_json TEXT,
    full_report_json TEXT,
    pdf_path TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES imp_sessions(id) ON DELETE CASCADE
);
"""


def _migrate_add_column(conn, table: str, col: str, ddl: str) -> None:
    cur = conn.execute(f"PRAGMA table_info({table})")
    cols = [r[1] for r in cur.fetchall()]
    if col not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def init_wizard_schema() -> None:
    conn = get_db()
    try:
        conn.executescript(SCHEMA_SQL)
        # Idempotent column additions for evolving schema
        _migrate_add_column(conn, "imp_staging_products", "source_sheet", "TEXT")
        _migrate_add_column(conn, "imp_staging_products", "extra_fields", "TEXT")
        _migrate_add_column(conn, "imp_category_proposals", "source_sheet", "TEXT")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_imp_staging_products_sheet "
            "ON imp_staging_products(session_id, source_sheet)"
        )
        conn.commit()
    finally:
        conn.close()
