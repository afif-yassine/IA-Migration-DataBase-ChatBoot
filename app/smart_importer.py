"""
smart_importer.py — Universal Supplier Excel Import System

Supports: Fischer, Soudal, TVIS, and unknown supplier formats.

Architecture:
  1. Supplier detection from filename/content
  2. Adaptive sheet layout detection:
     - multi-sheet-per-category (Fischer, TVIS)
     - single-sheet-with-sections (Soudal)
     - flat-table (generic)
  3. Hybrid column mapping (rules → similarity → AI fallback)
  4. Category extraction from context (replaces hardcoded classify_product for non-Fischer)
  5. Full pre-import report generation

TARGET_FIELDS provides metadata to guide the AI and validate mappings.
"""
import openpyxl
import re
import json
import os
import uuid
from typing import Dict, List, Optional, Tuple, Any, Callable
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from app.database import get_db, init_db
from app.importer import (
    classify_product, extract_images_from_excel,
    extract_images_from_sheet, SOUS_FAMILLE_MAP, SHEET_FALLBACK
)

# ─────────────────────────────────────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────────────────────────────────────

CONFIG_DIR = os.path.join(os.path.dirname(__file__), "config")
SMART_MAPPINGS_FILE = os.path.join(CONFIG_DIR, "smart_mappings.json")

# Confidence thresholds
CONFIDENCE_HIGH = 0.85      # No AI needed
CONFIDENCE_MEDIUM = 0.60    # Classical mapping acceptable
CONFIDENCE_LOW = 0.40       # Needs AI or manual confirmation
MIN_SIMILARITY_SCORE = 0.60

# Required and numeric fields (for validation)
REQUIRED_FIELDS = {"reference", "designation"}
NUMERIC_FIELDS = {"min_commande", "unite_prix", "tarif"}

# Known supplier fingerprints for auto-detection
KNOWN_SUPPLIERS = {
    "fischer": {
        "name": "Fischer",
        "filename_patterns": ["gammes", "fischer", "listes de nos gammes"],
        "sheet_patterns": ["cheville", "vis torx", "vis pz", "goujon", "collier",
                           "mousse", "cartouche", "foret", "embout"],
        "header_patterns": ["références", "familles", "designation sap",
                            "désignation gr art 2", "tarif 01-2026 uvc"],
    },
    "soudal": {
        "name": "Soudal",
        "filename_patterns": ["soudal", "bat_soudal", "bat soudal"],
        "sheet_patterns": ["bat soudal"],
        "header_patterns": ["code article sap", "désignation article",
                            "produit : ean 13", "unités / carton",
                            "carton : itf 14"],
    },
    "tvis": {
        "name": "TVIS",
        "filename_patterns": ["tvis"],
        "sheet_patterns": ["chevilles mécaniques", "chevilles légères", "ite",
                           "vis bardage", "vis bois", "vis béton",
                           "scellement chimique", "forets et embouts"],
        "header_patterns": ["code article", "prix catalogue", "page catalogue",
                            "ean code", "qté par boîte", "description de l'article"],
    },
}


# ─────────────────────────────────────────────────────────────────────────────
# UTILITY FUNCTIONS
# ─────────────────────────────────────────────────────────────────────────────

def normalize_uq_prix(val):
    """Normalize quantity unit."""
    if not val:
        return "PCE"
    val_str = str(val).strip().upper()
    if val_str in ("PCE", "PCS", "PIECE", "PIECES", "PC", "U", "UNIT", "UNITE", "EA"):
        return "PCE"
    if val_str in ("M", "ML", "METRE", "METRES", "METER", "MTR"):
        return "ML"
    if val_str in ("KG", "KGS", "KILO", "KILOS", "KILOGRAMME", "KILOGRAM"):
        return "KG"
    if val_str in ("L", "LT", "LITRE", "LITRES", "LITER", "LTR"):
        return "L"
    if val_str in ("M²", "M2", "M CARRE", "METRE CARRE", "M²", "SQ M"):
        return "M²"
    if val_str in ("M³", "M3", "METRE CUBE", "CBM"):
        return "M³"
    if val_str in ("BTE", "BOITE", "BOX"):
        return "BTE"
    return val_str[:10]


def normalize_reference(val):
    """Normalize a reference (number or text). Now supports text-based refs."""
    if val is None:
        return ""
    val_str = str(val).strip()
    if not val_str:
        return ""
    # Try converting to integer if it's a pure number
    try:
        return str(int(float(val_str)))
    except (ValueError, TypeError):
        # Keep text references as-is (e.g., TVIS: KPS-FAST-08080K)
        return val_str


def normalize_header(header):
    """Normalize a header name for comparison."""
    if not header:
        return ""
    normalized = str(header).lower().strip()
    # Collapse whitespace and newlines
    normalized = re.sub(r'[\n\r]+', ' ', normalized)
    normalized = re.sub(r'\s+', ' ', normalized)
    normalized = re.sub(r'[\*\s]+$', '', normalized)
    return normalized


def similarity_score(a, b):
    """Calculate similarity between two strings (0.0 - 1.0)."""
    return SequenceMatcher(None, a.lower(), b.lower()).ratio()


def infer_type_from_values(values):
    """Infer data type from a sample of values."""
    non_empty = [str(v).strip() for v in values if v is not None and str(v).strip()]
    if not non_empty:
        return "unknown"

    numeric_count = 0
    integer_count = 0

    for val in non_empty:
        cleaned = re.sub(r'[^\d,.\-]', '', val.replace(',', '.'))
        try:
            float(cleaned)
            numeric_count += 1
            if '.' not in cleaned and '-' not in val[1:]:
                integer_count += 1
        except ValueError:
            pass

    ratio = numeric_count / len(non_empty)
    if ratio > 0.8:
        if integer_count == numeric_count:
            return "integer"
        return "float"
    return "string"


def is_section_header_row(row_values, header_indices=None):
    """
    Detect if a row is a section header (Soudal pattern).
    Section headers have a short code in the reference/code column (e.g., '1', '2.1')
    and a category name, but no price.
    """
    vals = [v for v in row_values if v is not None]
    if len(vals) < 2:
        return False

    # Check if any value looks like a section number
    for v in row_values[:8]:
        if v is None:
            continue
        s = str(v).strip()
        if re.match(r'^\d{1,3}(\.\d{1,2})?$', s) and len(s) <= 5:
            # Check there's no price-like value in the row
            price_count = 0
            for pv in row_values[8:]:
                if pv is not None:
                    try:
                        f = float(str(pv).replace(',', '.'))
                        if f > 0:
                            price_count += 1
                    except (ValueError, TypeError):
                        pass
            if price_count == 0:
                return True
    return False


def extract_section_name(row_values):
    """Extract the section/category name from a section header row."""
    # The category name is usually in the longest text cell
    best = ""
    for v in row_values:
        if v is None:
            continue
        s = str(v).strip()
        if len(s) > len(best) and not re.match(r'^\d{1,3}(\.\d{1,2})?$', s):
            best = s
    return best


# ─────────────────────────────────────────────────────────────────────────────
# TARGET FIELD METADATA
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class TargetField:
    """Complete description of a target database field."""
    name: str                           # Technical DB name
    description: str                    # Human description
    field_type: str                     # Type: string, integer, float, boolean
    required: bool                      # Required field?
    examples: List[str]                 # Example expected values
    aliases: List[str]                  # Known name variants
    validator: Optional[Callable] = None # Optional validation function
    transformer: Optional[Callable] = None # Optional transformation function


# Complete catalog of target fields with metadata
TARGET_FIELDS: Dict[str, TargetField] = {
    "reference": TargetField(
        name="reference",
        description="Code unique identifiant le produit (référence article)",
        field_type="string",
        required=True,
        examples=["519737", "1002001", "ABC-123", "KPS-FAST-08080K"],
        aliases=[
            "référence", "réf", "ref", "ref.", "art", "article", "code",
            "code article", "sku", "id", "numéro", "numero", "no", "n°",
            "identifiant", "product code", "item number", "part number",
            "code article sap", "références", "code article client",
        ],
        transformer=normalize_reference
    ),

    "designation": TargetField(
        name="designation",
        description="Nom ou description du produit",
        field_type="string",
        required=True,
        examples=[
            "Cheville nylon UX 8x50mm",
            "Vis autoforeuse TX 4.2x38mm",
            "SILIRUB NEO5 — Transparent",
        ],
        aliases=[
            "désignation", "designation", "désignation gr art 2",
            "designation sap", "description", "libellé", "libelle",
            "nom", "produit", "intitulé", "intitule", "label", "titre",
            "article name", "product name", "item description", "title",
            "désignation article", "description de l'article",
        ]
    ),

    "sous_famille": TargetField(
        name="sous_famille",
        description="Catégorie ou famille du produit pour classification",
        field_type="string",
        required=False,
        examples=["Chevilles Nylon", "Vis Torx", "Cartouches Résine"],
        aliases=[
            "famille", "familles", "catégorie", "categorie", "type",
            "groupe", "class", "classification", "sous-famille",
            "sous famille", "sous_famille", "sous-famille sap",
            "category", "subcategory", "product type", "family", "group",
        ]
    ),

    "min_commande": TargetField(
        name="min_commande",
        description="Quantité minimum par commande (conditionnement)",
        field_type="integer",
        required=False,
        examples=["1", "10", "50", "100", "500"],
        aliases=[
            "minimum de commande", "minimum\nde commande", "min commande",
            "min. commande", "min", "minimum", "quantité minimum",
            "quantite minimum", "qté min", "qty min", "moq",
            "conditionnement", "pack size", "min order", "minimum order qty",
            "qté par boîte", "unités / carton",
        ]
    ),

    "unite_prix": TargetField(
        name="unite_prix",
        description="Nombre d'unités incluses dans le prix (colisage)",
        field_type="float",
        required=False,
        examples=["1", "10", "50", "100", "500"],
        aliases=[
            "unite prix", "unité prix", "uv", "unité de vente",
            "unite de vente", "colisage", "nb piece par colis",
            "nb pièces par colis", "pieces par colis", "pièces par colis",
            "quantité par colis", "quantite par colis", "qte par colis",
            "par colis", "unit price qty", "price unit", "per pack",
            "prix par qté",
        ]
    ),

    "uq_prix": TargetField(
        name="uq_prix",
        description="Unité de mesure de la quantité (PCE, KG, ML, L, M²...)",
        field_type="string",
        required=False,
        examples=["PCE", "KG", "ML", "L", "M²", "M³"],
        aliases=[
            "uq prix", "unité", "unite", "unité de quantité",
            "unite de quantite", "conditionnement unit", "type de colis",
            "emballage", "unité de vente", "unite de vente",
            "unit of measure", "uom", "packaging", "unit type",
        ],
        transformer=normalize_uq_prix
    ),

    "tarif": TargetField(
        name="tarif",
        description="Prix unitaire hors taxes en euros",
        field_type="float",
        required=False,
        examples=["12.50", "0.89", "150.00", "2450.99"],
        aliases=[
            "tarif", "tarif 01-2026 uvc", "prix", "prix unitaire",
            "prix ht", "tarif ht", "cout", "coût", "valeur",
            "amount", "price", "unit price", "prix catalogue",
            "tarif public", "tarif std", "cost", "price eur",
            "tarif unitaire h.t. en €", "tarif\nunitaire\nh.t. en €",
            "tarif unitaire ht", "prix catalogue",
        ]
    ),

    "fournisseur": TargetField(
        name="fournisseur",
        description="Nom du fournisseur ou fabricant du produit",
        field_type="string",
        required=False,
        examples=["Fischer", "Bosch", "Makita", "Hilti", "Soudal", "TVIS"],
        aliases=[
            "fournisseur", "supplier", "vendor", "marque", "brand",
            "fabriquant", "fabricant", "manufacturer", "maker", "oem",
        ]
    ),

    "prix_vente": TargetField(
        name="prix_vente",
        description="Prix de vente conseillé au client final",
        field_type="float",
        required=False,
        examples=["25.00", "1.50", "299.99"],
        aliases=[
            "prix vente", "prix de vente", "pv", "selling price",
            "retail price", "customer price", "sale price",
        ]
    ),

    "ean": TargetField(
        name="ean",
        description="Code barre EAN-13 / ITF-14 du produit",
        field_type="string",
        required=False,
        examples=["5411183179165", "5902622314846", "4006209012345"],
        aliases=[
            "ean", "ean13", "ean 13", "ean-13", "ean code", "code barre",
            "barcode", "code ean", "gtin", "upc",
            "produit : ean 13", "carton : itf 14",
        ]
    ),

    "conditionnement": TargetField(
        name="conditionnement",
        description="Type de conditionnement (Cartouche, Boîte, Sachet...)",
        field_type="string",
        required=False,
        examples=["Cartouche", "Boîte", "Sachet", "Seau", "300ml"],
        aliases=[
            "conditionnement", "conditioning", "packaging type",
            "type conditionnement", "emballage", "format",
            "sur boitage", "sur\nboitage",
        ]
    ),

    "notes": TargetField(
        name="notes",
        description="Commentaires ou notes additionnelles sur le produit",
        field_type="string",
        required=False,
        examples=["Nouveau modèle 2024", "Remplacer par réf XYZ"],
        aliases=[
            "notes", "commentaire", "commentaires", "remarque", "remarques",
            "observations", "description complémentaire",
            "comments", "remarks", "additional info", "memo",
        ]
    ),
}


# ─────────────────────────────────────────────────────────────────────────────
# GENERATED MAPPINGS FROM TARGET_FIELDS
# ─────────────────────────────────────────────────────────────────────────────

DEFAULT_COLUMN_MAPPINGS: Dict[str, str] = {}
for field_name, field_meta in TARGET_FIELDS.items():
    for alias in field_meta.aliases:
        DEFAULT_COLUMN_MAPPINGS[alias.lower().strip()] = field_name

# Default transformers
VALUE_TRANSFORMERS: Dict[str, Callable] = {
    field.name: field.transformer
    for field in TARGET_FIELDS.values()
    if field.transformer
}


# ─────────────────────────────────────────────────────────────────────────────
# SUPPLIER DETECTION
# ─────────────────────────────────────────────────────────────────────────────

def detect_fournisseur(filepath: str, wb=None) -> Dict[str, Any]:
    """
    Detect the supplier from filename, sheet names, and header content.

    Returns:
        {
            "name": str,        # Detected supplier name
            "key": str | None,  # Known supplier key or None
            "confidence": float,# Detection confidence 0-1
            "method": str,      # "filename", "sheets", "headers", "unknown"
        }
    """
    filename = os.path.basename(filepath).lower()
    scores = {}

    for key, profile in KNOWN_SUPPLIERS.items():
        score = 0.0

        # 1. Filename matching (strongest signal)
        for pattern in profile["filename_patterns"]:
            if pattern in filename:
                score += 0.5
                break

        # 2. Sheet name matching
        if wb:
            sheet_names_lower = [s.lower().strip() for s in wb.sheetnames]
            matches = 0
            for sp in profile["sheet_patterns"]:
                for sn in sheet_names_lower:
                    if sp in sn:
                        matches += 1
                        break
            if matches > 0:
                score += min(matches * 0.1, 0.3)

        scores[key] = score

    # Find best match
    if scores:
        best_key = max(scores, key=scores.get)
        best_score = scores[best_key]
        if best_score >= 0.3:
            return {
                "name": KNOWN_SUPPLIERS[best_key]["name"],
                "key": best_key,
                "confidence": min(best_score, 1.0),
                "method": "filename" if best_score >= 0.5 else "sheets",
            }

    # Fallback: try to extract supplier name from filename
    # e.g., "TARIF 2026_04 - BAT_SOUDAL" → "SOUDAL"
    name_guess = os.path.splitext(os.path.basename(filepath))[0]
    # Clean up common prefixes
    name_guess = re.sub(r'(?i)(tarif|catalogue|prix|liste)', '', name_guess)
    name_guess = re.sub(r'[\d_\-–—\.]+', ' ', name_guess).strip()
    # Take the longest word as a guess
    words = [w for w in name_guess.split() if len(w) > 2]
    if words:
        # Pick the most "name-like" word (uppercase, not common)
        common_words = {"bat", "copie", "envoi", "client", "aub", "uvc"}
        candidates = [w for w in words if w.lower() not in common_words]
        if candidates:
            name = candidates[-1].title()
            return {
                "name": name,
                "key": None,
                "confidence": 0.3,
                "method": "filename_guess",
            }

    return {
        "name": "Inconnu",
        "key": None,
        "confidence": 0.0,
        "method": "unknown",
    }


def get_or_create_fournisseur(name: str) -> int:
    """Get existing fournisseur ID or create a new one. Returns the ID."""
    conn = get_db()
    cursor = conn.cursor()

    row = cursor.execute(
        "SELECT id FROM fournisseurs WHERE LOWER(nom) = LOWER(?)", (name,)
    ).fetchone()
    if row:
        fournisseur_id = row["id"]
    else:
        cursor.execute(
            "INSERT INTO fournisseurs (nom, notes) VALUES (?, ?)",
            (name, f"Auto-détecté lors de l'importation")
        )
        fournisseur_id = cursor.lastrowid
        conn.commit()

    conn.close()
    return fournisseur_id


# ─────────────────────────────────────────────────────────────────────────────
# AI SUGGESTION (Fallback when classical rules fail)
# ─────────────────────────────────────────────────────────────────────────────

def call_ollama(prompt: str, target_fields_meta: str) -> str:
    import urllib.request
    url = "http://localhost:11434/api/generate"
    data = {
        "model": "llama3",
        "prompt": (
            f"You are a data schema mapper. Map the given Excel column headers "
            f"to our database fields.\nOur database fields are:\n{target_fields_meta}\n\n"
            f"Task: Map the following column headers. Return ONLY valid JSON in format "
            f'{{ "header_name": "db_field_name" }}.\nPrompt:\n{prompt}'
        ),
        "stream": False,
        "format": "json"
    }
    req = urllib.request.Request(
        url, json.dumps(data).encode("utf-8"),
        headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            result = json.loads(response.read().decode("utf-8"))
            return result.get("response", "")
    except Exception:
        return ""


def suggest_ai_mapping(
    headers: List[str],
    sample_rows: List[List[Any]],
    target_fields: Dict[str, TargetField]
) -> List[Tuple[int, str, float]]:
    """
    Suggest mappings using a local LLM (Ollama) or advanced heuristics
    as fallback when classical rules are insufficient.

    Returns:
        List of tuples (column_index, db_field_name, confidence_score)
    """
    suggestions = []

    # Try Ollama first
    try:
        target_meta = ", ".join(
            [f"'{k}' ({v.description})" for k, v in target_fields.items()]
        )
        valid_headers = [h for h in headers if normalize_header(h)]
        if valid_headers:
            prompt_req = "Headers to map:\n"
            prompt_req += ", ".join([f'"{h}"' for h in valid_headers])
            ollama_resp = call_ollama(prompt_req, target_meta)
            if ollama_resp:
                mapped_json = json.loads(ollama_resp)
                for idx, header in enumerate(headers):
                    if header in mapped_json and mapped_json[header] in target_fields:
                        suggestions.append((idx, mapped_json[header], 0.85))
                if suggestions:
                    return suggestions
    except Exception:
        pass  # Fallback to heuristic

    # Heuristic fallback: transpose for column data
    columns_data = list(zip(*sample_rows)) if sample_rows else [[] for _ in headers]

    for idx, header in enumerate(headers):
        header_norm = normalize_header(header)
        if not header_norm:
            continue

        col_values = columns_data[idx] if idx < len(columns_data) else []
        inferred_type = infer_type_from_values(col_values)

        best_match = None
        best_score = 0.0

        for field_name, field_meta in target_fields.items():
            score = 0.0

            # 1. Similarity with aliases
            header_scores = [similarity_score(header_norm, alias)
                           for alias in field_meta.aliases]
            max_header_sim = max(header_scores) if header_scores else 0
            score += max_header_sim * 0.5

            # 2. Similarity with description
            desc_words = field_meta.description.lower().split()
            header_words = header_norm.split()
            desc_matches = sum(1 for w in header_words if any(
                similarity_score(w, dw) > 0.8 for dw in desc_words))
            if desc_matches > 0:
                score += min(desc_matches * 0.1, 0.2)

            # 3. Type compatibility
            type_compat = 0.0
            if inferred_type == field_meta.field_type:
                type_compat = 0.2
            elif inferred_type == "integer" and field_meta.field_type == "float":
                type_compat = 0.15
            elif inferred_type == "string" and field_meta.field_type in ("string", "unknown"):
                type_compat = 0.1
            score += type_compat

            # 4. Example validation
            if col_values:
                sample_val = str(col_values[0]) if col_values[0] is not None else ""
                for example in field_meta.examples:
                    if similarity_score(sample_val, example) > 0.7:
                        score += 0.1
                        break

            if score > best_score:
                best_score = score
                best_match = field_name

        if best_match and best_score >= CONFIDENCE_LOW:
            suggestions.append((idx, best_match, round(best_score, 3)))

    return suggestions


# ─────────────────────────────────────────────────────────────────────────────
# DATA CLASSES
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class ColumnMapping:
    """Mapping of an Excel column to a DB field."""
    excel_index: int
    excel_header: str
    db_field: str
    confidence: float
    method: str = "rules"  # "rules", "ai", "manual", "learned"
    transformer: Optional[Callable] = None

    def to_dict(self) -> Dict:
        return {
            "excel_index": self.excel_index,
            "excel_header": self.excel_header,
            "db_field": self.db_field,
            "confidence": self.confidence,
            "method": self.method,
        }


@dataclass
class ParsedProduct:
    """Parsed product with metadata."""
    data: Dict[str, Any]
    raw_values: Dict[str, Any]
    row_number: int
    sheet_name: str
    source_category: str = ""
    warnings: List[str] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)


@dataclass
class MappingDecision:
    """Mapping decision with justification."""
    column_idx: int
    header: str
    target_field: str
    confidence: float
    method: str
    reason: str


# ─────────────────────────────────────────────────────────────────────────────
# CATEGORY EXTRACTION
# ─────────────────────────────────────────────────────────────────────────────

def extract_category_from_context(
    product_data: Dict[str, Any],
    sheet_name: str,
    supplier_key: Optional[str],
    section_category: str = ""
) -> Tuple[str, str, str]:
    """
    Extract (univers, famille, sous_famille) from context.

    Strategy varies by supplier:
    - Fischer: Use existing SOUS_FAMILLE_MAP (backward compatible)
    - Soudal: Use section header as category
    - TVIS: Use sheet name as category
    - Unknown: Use sheet name as category, supplier as famille
    """
    sous_famille_raw = product_data.get("sous_famille", "")

    # Fischer: use existing classification system
    if supplier_key == "fischer":
        return classify_product(sous_famille_raw, sheet_name)

    # For other suppliers, build categories from available context
    category_name = section_category or sous_famille_raw or sheet_name or "Non classé"
    category_name = category_name.strip()

    if supplier_key == "soudal":
        univers = "Chimie du Bâtiment"
        famille = "Produits Soudal"
        sf = category_name
        return univers, famille, sf

    if supplier_key == "tvis":
        # TVIS sheet names are category names (e.g., "Chevilles Mécaniques")
        # Try to map to existing univers
        sheet_lower = sheet_name.lower() if sheet_name else ""
        if any(k in sheet_lower for k in ["cheville", "ite", "fixation toit"]):
            univers = "Chevilles & Fixations"
        elif any(k in sheet_lower for k in ["vis", "connecteur"]):
            univers = "Visserie"
        elif any(k in sheet_lower for k in ["scellement", "chimique", "produits chimiques"]):
            univers = "Chimie du Bâtiment"
        elif any(k in sheet_lower for k in ["foret", "embout", "disque"]):
            univers = "Outillage & Perçage"
        elif any(k in sheet_lower for k in ["plaque", "platre"]):
            univers = "Accessoires & Divers"
        else:
            univers = "Accessoires & Divers"
        famille = "Produits TVIS"
        sf = sheet_name.strip() if sheet_name else "Non classé"
        return univers, famille, sf

    # Generic: use sheet name
    univers = "Accessoires & Divers"
    famille = f"Import {product_data.get('fournisseur', 'Inconnu')}"
    sf = category_name
    return univers, famille, sf


# ─────────────────────────────────────────────────────────────────────────────
# HYBRID IMPORTER
# ─────────────────────────────────────────────────────────────────────────────

class SmartExcelImporter:
    """
    Universal Excel importer with:
      1. Supplier auto-detection
      2. Adaptive sheet layout parsing
      3. Hybrid column mapping (rules + AI fallback)
      4. Category extraction from context
      5. Full pre-import report generation
    """

    def __init__(self, use_ai_fallback: bool = True):
        self.mappings: List[ColumnMapping] = []
        self.header_row_index: int = 0
        self.header_row: List[str] = []
        self.learned_mappings: Dict[str, str] = self._load_learned_mappings()
        self.use_ai_fallback = use_ai_fallback
        self.mapping_decisions: List[MappingDecision] = []
        self.detected_supplier: Optional[Dict] = None

    def _load_learned_mappings(self) -> Dict[str, str]:
        """Load learned mappings from disk."""
        try:
            if os.path.exists(SMART_MAPPINGS_FILE):
                with open(SMART_MAPPINGS_FILE, 'r', encoding='utf-8') as f:
                    return json.load(f)
        except Exception as e:
            print(f"Erreur chargement mappings: {e}")
        return {}

    def _save_learned_mappings(self):
        """Save learned mappings to disk."""
        try:
            os.makedirs(CONFIG_DIR, exist_ok=True)
            with open(SMART_MAPPINGS_FILE, 'w', encoding='utf-8') as f:
                json.dump(self.learned_mappings, f, indent=2, ensure_ascii=False)
        except Exception as e:
            print(f"Erreur sauvegarde mappings: {e}")

    # ─── Header Detection ─────────────────────────────────────────────

    def _find_header_row(self, ws) -> Tuple[int, List[str]]:
        """
        Detect the header row in a worksheet.
        Searches up to 20 rows, handles multi-line headers.
        """
        max_rows_to_check = min(20, ws.max_row or 20)
        best_row_idx = 0
        best_row_headers = []
        best_score = 0

        for row_idx in range(max_rows_to_check):
            try:
                row = list(ws.iter_rows(
                    min_row=row_idx + 1, max_row=row_idx + 1, values_only=True
                ))[0]
            except (IndexError, StopIteration):
                continue

            headers = [normalize_header(str(cell)) if cell else "" for cell in row]

            score = 0
            valid_headers = [h for h in headers if h]

            for header in valid_headers:
                # Exact match in aliases
                for tf in TARGET_FIELDS.values():
                    if header in [a.lower() for a in tf.aliases]:
                        score += 2
                        break
                # Learned mappings
                if header in self.learned_mappings:
                    score += 1.5
                # Partial match (for multi-line headers like "tarif\nunitaire\nh.t. en €")
                for tf in TARGET_FIELDS.values():
                    for alias in tf.aliases:
                        if alias.lower() in header or header in alias.lower():
                            score += 0.5
                            break

            if len(valid_headers) >= 3:
                score += 1

            if score > best_score:
                best_score = score
                best_row_idx = row_idx
                best_row_headers = headers

        # Fallback if no exact headers matched: pick the first row with at least 2 non-empty values
        if best_score == 0:
            for row_idx in range(max_rows_to_check):
                try:
                    row = list(ws.iter_rows(
                        min_row=row_idx + 1, max_row=row_idx + 1, values_only=True
                    ))[0]
                    headers = [normalize_header(str(cell)) if cell else "" for cell in row]
                    valid_headers = [h for h in headers if h]
                    if len(valid_headers) >= 2:
                        best_row_idx = row_idx
                        best_row_headers = headers
                        break
                except (IndexError, StopIteration):
                    continue

        return best_row_idx, best_row_headers

    # ─── Column Mapping ──────────────────────────────────────────────

    def _classical_mapping(self, headers: List[str],
                           sample_rows: Optional[List[List[Any]]] = None
                           ) -> List[ColumnMapping]:
        """
        Step 1: Classical rule-based mapping.
        Uses a 2-pass approach:
          Pass 1: Collect exact matches (learned + DEFAULT_COLUMN_MAPPINGS)
                  Resolve conflicts by preferring columns with actual data.
          Pass 2: For remaining unmapped columns, try containment/similarity
        """
        mappings = []
        mapped_fields = set()
        mapped_indices = set()

        # ── Pass 1: Collect all exact match candidates ───────────────
        # Multiple columns may map to the same field (e.g., "code article client"
        # and "code article sap" both → reference). We collect all candidates,
        # then pick the best one per field by checking which has actual data.
        candidates_by_field = {}  # field_name -> [(idx, header, confidence, method)]

        for idx, header in enumerate(headers):
            if not header:
                continue

            target_field = None
            confidence = 0.0
            method = "rules"

            # 1a. Learned mappings
            if header in self.learned_mappings:
                target_field = self.learned_mappings[header]
                confidence = 0.95
                method = "learned"

            # 1b. Exact match in DEFAULT_COLUMN_MAPPINGS
            if target_field is None and header in DEFAULT_COLUMN_MAPPINGS:
                target_field = DEFAULT_COLUMN_MAPPINGS[header]
                confidence = 0.9
                method = "rules"

            if target_field:
                if target_field not in candidates_by_field:
                    candidates_by_field[target_field] = []
                candidates_by_field[target_field].append(
                    (idx, header, confidence, method)
                )

        # Resolve: for each field, pick the best candidate
        for field_name, candidates in candidates_by_field.items():
            if len(candidates) == 1:
                idx, header, confidence, method = candidates[0]
            else:
                # Multiple candidates — pick the one with most non-empty sample data
                best_candidate = candidates[0]
                best_data_count = 0
                for cand in candidates:
                    c_idx = cand[0]
                    data_count = 0
                    if sample_rows:
                        for row in sample_rows:
                            if c_idx < len(row) and row[c_idx] is not None:
                                val = str(row[c_idx]).strip()
                                if val and val != "None":
                                    data_count += 1
                    if data_count > best_data_count:
                        best_data_count = data_count
                        best_candidate = cand
                idx, header, confidence, method = best_candidate

            # Mark all competing indices as handled (prevents fuzzy fallback)
            for cand in candidates:
                mapped_indices.add(cand[0])

            transformer = VALUE_TRANSFORMERS.get(field_name)
            mappings.append(ColumnMapping(
                excel_index=idx,
                excel_header=header,
                db_field=field_name,
                confidence=confidence,
                method=method,
                transformer=transformer
            ))
            mapped_fields.add(field_name)

        # ── Pass 2: Fuzzy / containment for remaining columns ────────
        for idx, header in enumerate(headers):
            if not header or idx in mapped_indices:
                continue

            best_match = None
            best_score = 0.0
            method = "rules"

            # 2a. Substring / containment check (min alias length 4)
            for field_name, field_meta in TARGET_FIELDS.items():
                if field_name in mapped_fields:
                    continue
                for alias in field_meta.aliases:
                    alias_lower = alias.lower()
                    if len(alias_lower) < 4:
                        continue
                    if alias_lower in header or header in alias_lower:
                        candidate_score = 0.80
                        if candidate_score > best_score:
                            best_score = candidate_score
                            best_match = field_name

            # 2b. Similarity with aliases (fuzzy)
            if best_match is None:
                for field_name, field_meta in TARGET_FIELDS.items():
                    if field_name in mapped_fields:
                        continue
                    for alias in field_meta.aliases:
                        score = similarity_score(header, alias)
                        if score > best_score and score >= MIN_SIMILARITY_SCORE:
                            best_score = score
                            best_match = field_name

            if best_match and best_score >= CONFIDENCE_LOW:
                transformer = VALUE_TRANSFORMERS.get(best_match)
                mappings.append(ColumnMapping(
                    excel_index=idx,
                    excel_header=header,
                    db_field=best_match,
                    confidence=best_score,
                    method=method,
                    transformer=transformer
                ))
                mapped_fields.add(best_match)
                mapped_indices.add(idx)

        return mappings

    def _ai_fallback_mapping(
        self,
        headers: List[str],
        sample_rows: List[List[Any]]
    ) -> List[ColumnMapping]:
        """Step 2: AI fallback for unmapped columns."""
        if not self.use_ai_fallback or not sample_rows:
            return []

        mapped_indices = {m.excel_index for m in self.mappings}
        mapped_fields = {m.db_field for m in self.mappings}

        remaining_headers = [
            (idx, h) for idx, h in enumerate(headers)
            if h and idx not in mapped_indices
        ]

        if not remaining_headers:
            return []

        remaining_indices = [idx for idx, _ in remaining_headers]
        remaining_names = [h for _, h in remaining_headers]

        filtered_samples = [
            [row[idx] if idx < len(row) else None for idx in remaining_indices]
            for row in sample_rows[:20]
        ]

        ai_suggestions = suggest_ai_mapping(
            remaining_names, filtered_samples, TARGET_FIELDS
        )

        ai_mappings = []
        for col_idx, field_name, confidence in ai_suggestions:
            if field_name in mapped_fields:
                continue
            original_idx = remaining_indices[col_idx]
            header = headers[original_idx]

            transformer = VALUE_TRANSFORMERS.get(field_name)
            ai_mappings.append(ColumnMapping(
                excel_index=original_idx,
                excel_header=header,
                db_field=field_name,
                confidence=confidence * 0.9,
                method="ai",
                transformer=transformer
            ))
            mapped_fields.add(field_name)

        return ai_mappings

    def _map_columns_hybrid(
        self,
        headers: List[str],
        sample_rows: Optional[List[List[Any]]] = None
    ) -> List[ColumnMapping]:
        """
        Hybrid pipeline:
          1. Classical mapping
          2. If columns remain and confidence is low → AI fallback
        """
        self._last_designation = ""
        classical = self._classical_mapping(headers, sample_rows)

        mapped_fields = {m.db_field for m in classical if m.confidence >= CONFIDENCE_MEDIUM}
        missing_required = REQUIRED_FIELDS - mapped_fields

        ai_fallback = []
        if self.use_ai_fallback and sample_rows:
            if missing_required or any(m.confidence < CONFIDENCE_MEDIUM for m in classical):
                self.mappings = classical  # Temporarily set for AI fallback
                ai_fallback = self._ai_fallback_mapping(headers, sample_rows)

        classical_indices = {m.excel_index for m in classical}
        combined = classical + [m for m in ai_fallback if m.excel_index not in classical_indices]

        # FAILSAFE: If 'reference' is STILL not mapped, abruptly map it to the first column (0)
        # Because without a reference, the entire importer drops 100% of rows.
        final_mapped_fields = {m.db_field for m in combined}
        if "reference" not in final_mapped_fields and len(headers) > 0:
            # Let's see if 0 is taken
            idx_0_taken = any(m.excel_index == 0 for m in combined)
            if not idx_0_taken:
                combined.append(ColumnMapping(
                    excel_index=0,
                    excel_header=headers[0],
                    db_field="reference",
                    confidence=0.5,
                    method="rules",
                    transformer=str
                ))

        if "designation" not in final_mapped_fields and len(headers) > 1:
            idx_1_taken = any(m.excel_index == 1 for m in combined)
            if not idx_1_taken:
                combined.append(ColumnMapping(
                    excel_index=1,
                    excel_header=headers[1],
                    db_field="designation",
                    confidence=0.5,
                    method="rules",
                    transformer=str
                ))

        return sorted(combined, key=lambda x: x.excel_index)

    # ─── Soudal Color Column Detection ────────────────────────────────

    def _find_color_column(self, headers: List[str], mappings: List[ColumnMapping]) -> Optional[int]:
        """
        For Soudal-type files, find the color/variant column
        (typically right after the designation column, unnamed).
        """
        desig_mapping = None
        for m in mappings:
            if m.db_field == "designation":
                desig_mapping = m
                break

        if not desig_mapping:
            return None

        # Check the column right after designation
        next_idx = desig_mapping.excel_index + 1
        if next_idx < len(headers):
            # If next column is unmapped and header is empty or generic
            next_header = headers[next_idx] if next_idx < len(headers) else ""
            is_unmapped = all(m.excel_index != next_idx for m in mappings)
            if is_unmapped:
                return next_idx

        return None

    # ─── Row Parsing ─────────────────────────────────────────────────

    def parse_row_smart(
        self,
        row: tuple,
        row_num: int,
        sheet_name: str,
        color_col_idx: Optional[int] = None,
        source_category: str = ""
    ) -> Optional[ParsedProduct]:
        """Parse an Excel row using detected mappings."""
        values = list(row)
        product_data = {}
        raw_values = {}
        warnings = []
        errors = []

        for mapping in self.mappings:
            if mapping.excel_index >= len(values):
                continue

            raw_value = values[mapping.excel_index]
            raw_values[mapping.db_field] = raw_value

            # Transform
            if mapping.transformer and raw_value is not None:
                try:
                    raw_value = mapping.transformer(raw_value)
                except Exception as e:
                    warnings.append(f"Erreur transformation {mapping.db_field}: {e}")

            # Numeric conversion
            if mapping.db_field in NUMERIC_FIELDS and raw_value is not None:
                try:
                    if isinstance(raw_value, str):
                        cleaned = re.sub(r'[^\d,.\-]', '', raw_value.replace(',', '.'))
                        raw_value = float(cleaned) if cleaned else 0
                    raw_value = float(raw_value) if raw_value else 0
                except (ValueError, TypeError):
                    warnings.append(f"Valeur numérique invalide: {raw_value}")
                    raw_value = 0

            product_data[mapping.db_field] = raw_value

        # Append color to designation if Soudal-type
        if color_col_idx is not None and color_col_idx < len(values):
            color = values[color_col_idx]
            if color and str(color).strip():
                color_str = str(color).strip()
                desig = str(product_data.get("designation", "") or "")
                if desig and color_str.lower() not in desig.lower():
                    product_data["designation"] = f"{desig} — {color_str}"

        # Carry-over designation for TVIS-like pattern (variants grouped under one description)
        current_desig = str(product_data.get("designation", "") or "").strip()
        if not current_desig and hasattr(self, "_last_designation") and self._last_designation:
            product_data["designation"] = self._last_designation
        elif current_desig:
            self._last_designation = current_desig

        # Validate required fields
        for f in REQUIRED_FIELDS:
            if f not in product_data or not product_data[f]:
                if row_num <= self.header_row_index + 1:
                    return None
                errors.append(f"Champ obligatoire manquant: {f}")

        # Validate reference
        ref = product_data.get("reference", "")
        if not ref or not str(ref).strip():
            return None

        ref_str = str(ref).strip()
        # Check if this looks like a header row (skip it)
        header_like = ["réf", "ref", "art", "code", "article",
                       "désignation", "designation", "références"]
        if ref_str.lower() in header_like:
            return None
        for hw in header_like:
            if ref_str.lower() == hw:
                return None

        # Set source category
        product_data["source_category"] = source_category

        return ParsedProduct(
            data=product_data,
            raw_values=raw_values,
            row_number=row_num,
            sheet_name=sheet_name,
            source_category=source_category,
            warnings=warnings,
            errors=errors
        )

    # ─── File Analysis ───────────────────────────────────────────────

    def analyze_file(self, filepath: str) -> Dict[str, Any]:
        """Analyze an Excel file and return its structure."""
        wb = openpyxl.load_workbook(filepath, data_only=True)

        # Detect supplier
        self.detected_supplier = detect_fournisseur(filepath, wb)

        analysis = {
            "file": os.path.basename(filepath),
            "detected_supplier": self.detected_supplier,
            "sheets": [],
            "recommended_sheet": None,
            "detected_mappings": {},
            "target_fields": {k: {
                "description": v.description,
                "type": v.field_type,
                "required": v.required
            } for k, v in TARGET_FIELDS.items()}
        }

        best_sheet = None
        best_score = 0
        skip_sheets = {"imane", "2.0 imane", "sommaire", "index", "readme", "paramètres"}

        for sheet_name in wb.sheetnames:
            if sheet_name.lower().strip() in skip_sheets:
                continue

            ws = wb[sheet_name]
            header_row_idx, headers = self._find_header_row(ws)

            sample_rows = []
            try:
                for row in ws.iter_rows(
                    min_row=header_row_idx + 2,
                    max_row=min(header_row_idx + 7, ws.max_row or 1),
                    values_only=True
                ):
                    sample_rows.append(list(row))
            except Exception:
                pass

            mappings = self._map_columns_hybrid(headers, sample_rows)

            mapped_fields = {m.db_field for m in mappings}
            required_found = len(REQUIRED_FIELDS & mapped_fields)

            sheet_info = {
                "name": sheet_name,
                "header_row": header_row_idx + 1,
                "total_rows": ws.max_row or 0,
                "columns_found": len([h for h in headers if h]),
                "columns_mapped": len(mappings),
                "required_fields_found": required_found,
                "mappings": [
                    {
                        "excel": m.excel_header,
                        "database": m.db_field,
                        "confidence": round(m.confidence, 2),
                        "method": m.method
                    }
                    for m in mappings
                ]
            }
            analysis["sheets"].append(sheet_info)

            score = required_found * 10 + len(mappings)
            if score > best_score:
                best_score = score
                best_sheet = sheet_name
                analysis["detected_mappings"] = {
                    m.excel_header: {
                        "field": m.db_field,
                        "confidence": round(m.confidence, 2),
                        "method": m.method
                    }
                    for m in mappings
                }

        analysis["recommended_sheet"] = best_sheet
        wb.close()
        return analysis

    # ─── Full Report Generation ──────────────────────────────────────

    def build_full_report(
        self,
        filepath: str,
        sheet_name: Optional[str] = None,
        fournisseur_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Generate a comprehensive pre-import report without modifying the DB.

        Returns a report dict with:
        - detected_supplier
        - column_mappings
        - sheets_summary
        - sample_products (first 20)
        - new_categories
        - conflicts
        - stats
        """
        init_db()
        wb = openpyxl.load_workbook(filepath, data_only=True)

        # Detect supplier
        self.detected_supplier = detect_fournisseur(filepath, wb)
        supplier_key = self.detected_supplier.get("key")
        supplier_name = self.detected_supplier.get("name", "Inconnu")

        # Resolve fournisseur_id
        if fournisseur_id is None:
            fournisseur_id = get_or_create_fournisseur(supplier_name)

        # Determine which sheets to process
        skip_sheets = {"imane", "2.0 imane", "sommaire", "index", "readme", "paramètres"}
        sheets_to_process = []

        if sheet_name:
            sheets_to_process = [sheet_name]
        else:
            for sn in wb.sheetnames:
                if sn.lower().strip() not in skip_sheets:
                    sheets_to_process.append(sn)

        # Load existing data for conflict detection
        conn = get_db()
        cursor = conn.cursor()
        existing_refs_supplier = {}
        for row in cursor.execute(
            "SELECT id, reference FROM produits WHERE fournisseur_id = ?",
            (fournisseur_id,)
        ):
            existing_refs_supplier[row["reference"]] = row["id"]

        cross_supplier_refs = {}
        for row in cursor.execute(
            "SELECT id, reference, fournisseur_id FROM produits WHERE fournisseur_id != ?",
            (fournisseur_id,)
        ):
            cross_supplier_refs[row["reference"]] = row["id"]
        conn.close()

        # Process all sheets
        report = {
            "detected_supplier": self.detected_supplier,
            "fournisseur_id": fournisseur_id,
            "column_mappings": [],
            "sheets_summary": [],
            "sample_products": [],
            "new_categories": [],
            "conflicts": [],
            "stats": {
                "total_rows": 0,
                "total_products": 0,
                "valid_products": 0,
                "errors": 0,
                "duplicates_same_supplier": 0,
                "duplicates_cross_supplier": 0,
                "new_categories_count": 0,
                "sheets_processed": 0,
            }
        }

        all_categories = set()
        all_products = []
        seen_refs_in_file = set()
        mappings_recorded = False

        for sn in sheets_to_process:
            ws = wb[sn]
            report["stats"]["sheets_processed"] += 1

            # Find header row
            self.header_row_index, self.header_row = self._find_header_row(ws)

            # Extract sample rows for mapping
            sample_rows = []
            try:
                for row in ws.iter_rows(
                    min_row=self.header_row_index + 2,
                    max_row=min(self.header_row_index + 6, ws.max_row or 1),
                    values_only=True
                ):
                    sample_rows.append(list(row))
            except Exception:
                pass

            # Map columns
            self.mappings = self._map_columns_hybrid(self.header_row, sample_rows)

            # Record mappings (from first processed sheet)
            if not mappings_recorded:
                report["column_mappings"] = [m.to_dict() for m in self.mappings]
                mappings_recorded = True

            # Detect color column (Soudal pattern)
            color_col = self._find_color_column(self.header_row, self.mappings)

            # Detect sheet layout type
            current_section_category = ""
            sheet_products = 0
            sheet_errors = 0

            try:
                for i, row in enumerate(ws.iter_rows(
                    min_row=self.header_row_index + 2, values_only=True
                )):
                    report["stats"]["total_rows"] += 1
                    row_num = i + self.header_row_index + 2
                    row_list = list(row)

                    # Check if this is a section header row (Soudal pattern)
                    if supplier_key == "soudal" and is_section_header_row(row_list):
                        current_section_category = extract_section_name(row_list)
                        continue

                    # Parse the row
                    product = self.parse_row_smart(
                        row, row_num, sn,
                        color_col_idx=color_col,
                        source_category=current_section_category or sn
                    )

                    if product is None:
                        continue

                    report["stats"]["total_products"] += 1

                    if product.errors:
                        report["stats"]["errors"] += 1
                        sheet_errors += 1
                        continue

                    ref = product.data.get("reference", "")

                    # Check duplicates within file
                    if ref in seen_refs_in_file:
                        print(f"DEBUG: DUPLICATE ref {ref} at {sn}:{row_num}")
                        continue
                    seen_refs_in_file.add(ref)

                    # Check conflicts with existing DB
                    if ref in existing_refs_supplier:
                        report["stats"]["duplicates_same_supplier"] += 1
                        report["conflicts"].append({
                            "type": "exact_match",
                            "reference": ref,
                            "designation": product.data.get("designation", ""),
                            "existing_product_id": existing_refs_supplier[ref],
                            "sheet": sn,
                            "row": row_num,
                        })
                    elif ref in cross_supplier_refs:
                        report["stats"]["duplicates_cross_supplier"] += 1
                        report["conflicts"].append({
                            "type": "cross_supplier",
                            "reference": ref,
                            "designation": product.data.get("designation", ""),
                            "existing_product_id": cross_supplier_refs[ref],
                            "sheet": sn,
                            "row": row_num,
                        })

                    report["stats"]["valid_products"] += 1
                    sheet_products += 1

                    # Collect categories
                    cat_source = product.source_category or sn
                    univers, famille, sf = extract_category_from_context(
                        product.data, sn, supplier_key, cat_source
                    )
                    all_categories.add((univers, famille, sf))

                    # Sample products (first 20 across all sheets)
                    if len(report["sample_products"]) < 20:
                        report["sample_products"].append({
                            "row": row_num,
                            "sheet": sn,
                            "data": product.data,
                            "category": f"{univers} → {famille} → {sf}",
                        })

                    all_products.append(product)

            except Exception as e:
                print(f"Error processing sheet {sn}: {e}")

            report["sheets_summary"].append({
                "name": sn,
                "header_row": self.header_row_index + 1,
                "total_rows": ws.max_row or 0,
                "products_found": sheet_products,
                "errors": sheet_errors,
            })

        # Check which categories are new
        conn = get_db()
        cursor = conn.cursor()
        for u_nom, f_nom, sf_nom in all_categories:
            row_u = cursor.execute(
                "SELECT id FROM univers WHERE nom = ?", (u_nom,)
            ).fetchone()
            if not row_u:
                report["new_categories"].append({
                    "type": "univers", "nom": u_nom
                })
            else:
                row_f = cursor.execute(
                    "SELECT id FROM familles WHERE nom = ? AND univers_id = ?",
                    (f_nom, row_u["id"])
                ).fetchone()
                if not row_f:
                    report["new_categories"].append({
                        "type": "famille", "nom": f_nom, "parent": u_nom
                    })
                else:
                    row_sf = cursor.execute(
                        "SELECT id FROM sous_familles WHERE nom = ? AND famille_id = ?",
                        (sf_nom, row_f["id"])
                    ).fetchone()
                    if not row_sf:
                        report["new_categories"].append({
                            "type": "sous_famille", "nom": sf_nom, "parent": f_nom
                        })
        conn.close()

        report["stats"]["new_categories_count"] = len(report["new_categories"])

        # Limit conflicts in report to first 50
        if len(report["conflicts"]) > 50:
            report["conflicts"] = report["conflicts"][:50]
            report["stats"]["conflicts_truncated"] = True

        wb.close()
        return report

    # ─── Direct Import (legacy) ──────────────────────────────────────

    def import_excel_smart(
        self,
        filepath: str,
        sheet_name: Optional[str] = None,
        custom_mappings: Optional[Dict[str, str]] = None,
        fournisseur_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """Import an Excel file with hybrid pipeline (legacy direct import)."""
        init_db()
        conn = get_db()
        cursor = conn.cursor()

        wb = openpyxl.load_workbook(filepath, data_only=True)
        images_by_sheet = extract_images_from_excel(filepath)

        # Detect supplier
        self.detected_supplier = detect_fournisseur(filepath, wb)
        supplier_key = self.detected_supplier.get("key")

        # Get fournisseur_id
        if fournisseur_id is None:
            supplier_name = self.detected_supplier.get("name", "Fischer")
            fournisseur_id = get_or_create_fournisseur(supplier_name)

        # Determine sheets to process
        skip_sheets = {"imane", "2.0 imane", "sommaire", "index", "readme", "paramètres"}
        sheets_to_process = []

        if sheet_name:
            sheets_to_process = [sheet_name]
        else:
            analysis = self.analyze_file(filepath)
            if analysis["recommended_sheet"]:
                # For multi-sheet suppliers (Fischer, TVIS), process all sheets
                if supplier_key in ("fischer", "tvis") or len(wb.sheetnames) > 3:
                    sheets_to_process = [
                        s for s in wb.sheetnames
                        if s.lower().strip() not in skip_sheets
                    ]
                else:
                    sheets_to_process = [analysis["recommended_sheet"]]

        if not sheets_to_process:
            raise ValueError("Impossible de détecter la feuille à importer")

        # Stats
        stats = {
            "total": 0, "imported": 0, "skipped": 0, "duplicates": 0,
            "errors": 0, "images": 0, "warnings": [],
            "mappings_used": {}, "mapping_methods": {},
            "detected_supplier": self.detected_supplier,
        }

        seen_refs = set()
        existing = cursor.execute("SELECT reference FROM produits").fetchall()
        for row in existing:
            seen_refs.add(row["reference"])

        for sn in sheets_to_process:
            ws = wb[sn]

            self.header_row_index, self.header_row = self._find_header_row(ws)

            sample_rows = []
            for row in ws.iter_rows(
                min_row=self.header_row_index + 2,
                max_row=min(self.header_row_index + 6, ws.max_row or 1),
                values_only=True
            ):
                sample_rows.append(list(row))

            self.mappings = self._map_columns_hybrid(self.header_row, sample_rows)

            # Apply custom mappings
            if custom_mappings:
                for header, db_field in custom_mappings.items():
                    norm_header = normalize_header(header)
                    for idx, h in enumerate(self.header_row):
                        if normalize_header(h) == norm_header:
                            existing_m = [m for m in self.mappings if m.excel_index == idx]
                            if existing_m:
                                existing_m[0].db_field = db_field
                                existing_m[0].confidence = 1.0
                                existing_m[0].method = "manual"
                            else:
                                self.mappings.append(ColumnMapping(
                                    excel_index=idx, excel_header=h,
                                    db_field=db_field, confidence=1.0, method="manual"
                                ))
                            self.learned_mappings[norm_header] = db_field

            stats["mappings_used"] = {m.excel_header: m.db_field for m in self.mappings}
            for m in self.mappings:
                stats["mapping_methods"][m.method] = stats["mapping_methods"].get(m.method, 0) + 1

            # Detect color column
            color_col = self._find_color_column(self.header_row, self.mappings)

            images_map = extract_images_from_sheet(ws, wb, filepath, images_by_sheet)
            current_section = ""

            for i, row in enumerate(ws.iter_rows(
                min_row=self.header_row_index + 2, values_only=True
            )):
                stats["total"] += 1
                row_num = i + self.header_row_index + 2
                row_list = list(row)

                # Section header detection
                if is_section_header_row(row_list):
                    current_section = extract_section_name(row_list)
                    stats["skipped"] += 1
                    continue

                product = self.parse_row_smart(
                    row, row_num, sn,
                    color_col_idx=color_col,
                    source_category=current_section or sn
                )
                if product is None:
                    stats["skipped"] += 1
                    continue

                if product.errors:
                    stats["errors"] += 1
                    stats["warnings"].extend(product.errors)
                    continue

                stats["warnings"].extend(product.warnings)

                ref = product.data.get("reference", "")
                if ref in seen_refs:
                    stats["duplicates"] += 1
                    continue
                seen_refs.add(ref)

                # Classify with context-aware category extraction
                cat_source = product.source_category or sn
                univers_name, famille_name, sf_name = extract_category_from_context(
                    product.data, sn, supplier_key, cat_source
                )

                try:
                    # Get or create univers
                    row_u = cursor.execute(
                        "SELECT id FROM univers WHERE nom = ?", (univers_name,)
                    ).fetchone()
                    univers_id = row_u["id"] if row_u else (
                        cursor.execute(
                            "INSERT INTO univers (nom) VALUES (?)", (univers_name,)
                        ).lastrowid or cursor.lastrowid
                    )

                    # Get or create famille
                    row_f = cursor.execute(
                        "SELECT id FROM familles WHERE nom = ? AND univers_id = ?",
                        (famille_name, univers_id)
                    ).fetchone()
                    famille_id = row_f["id"] if row_f else (
                        cursor.execute(
                            "INSERT INTO familles (nom, univers_id) VALUES (?, ?)",
                            (famille_name, univers_id)
                        ).lastrowid or cursor.lastrowid
                    )

                    # Get or create sous-famille
                    row_sf = cursor.execute(
                        "SELECT id FROM sous_familles WHERE nom = ? AND famille_id = ?",
                        (sf_name, famille_id)
                    ).fetchone()
                    sf_id = row_sf["id"] if row_sf else (
                        cursor.execute(
                            "INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)",
                            (sf_name, famille_id)
                        ).lastrowid or cursor.lastrowid
                    )

                    # Image
                    image_data = None
                    image_type = None
                    if row_num in images_map:
                        image_data, image_type = images_map[row_num]
                        stats["images"] += 1

                    # Price calculation
                    tarif = float(product.data.get("tarif", 0) or 0)
                    reduction = 75.0
                    prix_remise = round(tarif * (1 - reduction / 100), 2)

                    cursor.execute("""
                        INSERT INTO produits
                            (reference, designation, sous_famille_id, fournisseur_id,
                             min_commande, unite_prix, uq_prix, tarif, prix_vente,
                             reduction, prix_remise, ean, conditionnement,
                             notes, image_data, image_type)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        product.data.get("reference", ""),
                        product.data.get("designation", ""),
                        sf_id, fournisseur_id,
                        int(product.data.get("min_commande", 1) or 1),
                        float(product.data.get("unite_prix", 1) or 1),
                        product.data.get("uq_prix", "PCE") or "PCE",
                        tarif, 0, reduction, prix_remise,
                        product.data.get("ean", "") or "",
                        product.data.get("conditionnement", "") or "",
                        "", image_data, image_type,
                    ))

                    stats["imported"] += 1

                except Exception as e:
                    stats["errors"] += 1
                    stats["warnings"].append(f"Erreur ligne {product.row_number}: {e}")

        conn.commit()
        conn.close()
        wb.close()
        self._save_learned_mappings()

        return stats

    # ─── Staging Import ──────────────────────────────────────────────

    def stage_excel_import(
        self,
        filepath: str,
        sheet_name: Optional[str] = None,
        custom_mappings: Optional[Dict[str, str]] = None,
        fournisseur_id: Optional[int] = None
    ) -> str:
        """
        Stage an Excel import — parse and store in staging tables without
        modifying the products table. Returns a session_id.
        """
        init_db()
        conn = get_db()
        cursor = conn.cursor()

        wb = openpyxl.load_workbook(filepath, data_only=True)

        # Detect supplier
        self.detected_supplier = detect_fournisseur(filepath, wb)
        supplier_key = self.detected_supplier.get("key")
        supplier_name = self.detected_supplier.get("name", "Inconnu")

        # Get or create fournisseur
        if fournisseur_id is None:
            confidence = self.detected_supplier.get("confidence", 0)
            print(f"  🔍 Détection fournisseur: {supplier_name} (confiance={confidence}, méthode={self.detected_supplier.get('method')})")
            # DO NOT blindly create ghost suppliers. If AI is uncertain, we demand a user-selected ID
            if supplier_name == "Inconnu" or supplier_name == "Smart" or confidence < 0.4:
                raise ValueError(f"Veuillez sélectionner le fournisseur cible dans le menu déroulant. (Détecté: {supplier_name}, confiance: {confidence})")
            fournisseur_id = get_or_create_fournisseur(supplier_name)

        # Determine sheets to process
        skip_sheets = {"imane", "2.0 imane", "sommaire", "index", "readme", "paramètres"}
        sheets_to_process = []

        if sheet_name:
            sheets_to_process = [sheet_name]
        else:
            # For multi-sheet suppliers, process all meaningful sheets
            if supplier_key in ("fischer", "tvis") or len(wb.sheetnames) > 3:
                sheets_to_process = [
                    s for s in wb.sheetnames
                    if s.lower().strip() not in skip_sheets
                ]
            else:
                analysis = self.analyze_file(filepath)
                rec = analysis.get("recommended_sheet")
                sheets_to_process = [rec] if rec else wb.sheetnames[:1]

        if not sheets_to_process:
            raise ValueError("Impossible de détecter la feuille à importer")

        # Create session
        session_id = str(uuid.uuid4())
        fichier_nom = os.path.basename(filepath)

        cursor.execute("""
            INSERT INTO import_sessions
                (id, fournisseur_id, detected_fournisseur_nom, fichier_nom, status)
            VALUES (?, ?, ?, ?, 'pending')
        """, (session_id, fournisseur_id, supplier_name, fichier_nom))

        total_lignes = 0
        lignes_valides = 0
        lignes_erreurs = 0
        doublons_detectes = 0

        # Load existing products for conflict detection
        existing_refs_supplier = {}
        for row in cursor.execute(
            "SELECT id, reference FROM produits WHERE fournisseur_id = ?",
            (fournisseur_id,)
        ):
            existing_refs_supplier[row["reference"]] = row["id"]

        cross_supplier_refs = {}
        for row in cursor.execute(
            "SELECT id, reference FROM produits WHERE fournisseur_id != ?",
            (fournisseur_id,)
        ):
            cross_supplier_refs[row["reference"]] = row["id"]

        categories_to_check = set()
        mapping_report_data = []

        for sn in sheets_to_process:
            ws = wb[sn]

            self.header_row_index, self.header_row = self._find_header_row(ws)

            sample_rows = []
            for row in ws.iter_rows(
                min_row=self.header_row_index + 2,
                max_row=min(self.header_row_index + 6, ws.max_row or 1),
                values_only=True
            ):
                sample_rows.append(list(row))

            self.mappings = self._map_columns_hybrid(self.header_row, sample_rows)

            # Apply custom mappings
            if custom_mappings:
                for header, db_field in custom_mappings.items():
                    norm_header = normalize_header(header)
                    for idx, h in enumerate(self.header_row):
                        if normalize_header(h) == norm_header:
                            existing_m = [m for m in self.mappings if m.excel_index == idx]
                            if existing_m:
                                existing_m[0].db_field = db_field
                                existing_m[0].confidence = 1.0
                                existing_m[0].method = "manual"
                            else:
                                self.mappings.append(ColumnMapping(
                                    excel_index=idx, excel_header=h,
                                    db_field=db_field, confidence=1.0, method="manual"
                                ))
                            self.learned_mappings[norm_header] = db_field

            # Save mapping report (once)
            if not mapping_report_data:
                mapping_report_data = [m.to_dict() for m in self.mappings]

            # Detect color column
            color_col = self._find_color_column(self.header_row, self.mappings)

            current_section = ""

            for i, row in enumerate(ws.iter_rows(
                min_row=self.header_row_index + 2, values_only=True
            )):
                total_lignes += 1
                row_num = i + self.header_row_index + 2
                row_list = list(row)

                # Section header detection
                if is_section_header_row(row_list):
                    current_section = extract_section_name(row_list)
                    continue

                product = self.parse_row_smart(
                    row, row_num, sn,
                    color_col_idx=color_col,
                    source_category=current_section or sn
                )

                if product is None:
                    continue

                ref = product.data.get("reference", "")
                designation = product.data.get("designation", "")
                sous_famille = product.data.get("sous_famille", "")
                source_cat = product.source_category

                status = "valid"
                message_erreur = ""
                if product.errors:
                    status = "error"
                    message_erreur = "; ".join(product.errors)
                    lignes_erreurs += 1
                else:
                    lignes_valides += 1
                    # Collect categories
                    univers_name, famille_name, sf_name = extract_category_from_context(
                        product.data, sn, supplier_key, source_cat
                    )
                    categories_to_check.add((univers_name, famille_name, sf_name))

                raw_data_json = json.dumps(product.data, ensure_ascii=False)

                cursor.execute("""
                    INSERT INTO staging_rows
                    (session_id, ligne_excel, sheet_name, raw_data, status,
                     message_erreur, reference, designation, sous_famille_nom,
                     source_categorie)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    session_id, row_num, sn, raw_data_json, status,
                    message_erreur, ref, designation,
                    sous_famille or source_cat, source_cat
                ))
                staging_row_id = cursor.lastrowid

                # Conflict detection
                if status == "valid" and ref:
                    if ref in existing_refs_supplier:
                        produit_existant_id = existing_refs_supplier[ref]
                        cursor.execute("""
                            INSERT INTO import_conflicts
                                (session_id, staging_row_id, produit_existant_id, type_conflit)
                            VALUES (?, ?, ?, ?)
                        """, (session_id, staging_row_id, produit_existant_id, 'exact_match'))
                        cursor.execute(
                            "UPDATE staging_rows SET status = 'conflict' WHERE id = ?",
                            (staging_row_id,)
                        )
                        doublons_detectes += 1

                    elif ref in cross_supplier_refs:
                        produit_existant_id = cross_supplier_refs[ref]
                        cursor.execute("""
                            INSERT INTO import_conflicts
                                (session_id, staging_row_id, produit_existant_id, type_conflit)
                            VALUES (?, ?, ?, ?)
                        """, (session_id, staging_row_id, produit_existant_id, 'cross_supplier'))
                        cursor.execute(
                            "UPDATE staging_rows SET status = 'conflict' WHERE id = ?",
                            (staging_row_id,)
                        )
                        doublons_detectes += 1

        # Check for new categories
        nouvelles_categories = []
        for u_nom, f_nom, sf_nom in categories_to_check:
            row_u = cursor.execute(
                "SELECT id FROM univers WHERE nom = ?", (u_nom,)
            ).fetchone()
            if not row_u:
                nouvelles_categories.append({"type": "univers", "nom": u_nom})
            else:
                row_f = cursor.execute(
                    "SELECT id FROM familles WHERE nom = ? AND univers_id = ?",
                    (f_nom, row_u["id"])
                ).fetchone()
                if not row_f:
                    nouvelles_categories.append({
                        "type": "famille", "nom": f_nom, "parent": u_nom
                    })
                else:
                    row_sf = cursor.execute(
                        "SELECT id FROM sous_familles WHERE nom = ? AND famille_id = ?",
                        (sf_nom, row_f["id"])
                    ).fetchone()
                    if not row_sf:
                        nouvelles_categories.append({
                            "type": "sous_famille", "nom": sf_nom, "parent": f_nom
                        })

        nouvelles_categories_json = json.dumps(nouvelles_categories, ensure_ascii=False)
        mapping_report_json = json.dumps(mapping_report_data, ensure_ascii=False)

        cursor.execute("""
            UPDATE import_sessions
            SET status = 'reviewing',
                total_lignes = ?, lignes_valides = ?, lignes_erreurs = ?,
                doublons_detectes = ?, nouvelles_categories = ?,
                mapping_report = ?
            WHERE id = ?
        """, (
            total_lignes, lignes_valides, lignes_erreurs,
            doublons_detectes, nouvelles_categories_json,
            mapping_report_json, session_id
        ))

        conn.commit()
        conn.close()
        wb.close()
        self._save_learned_mappings()

        return session_id


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC FUNCTIONS
# ─────────────────────────────────────────────────────────────────────────────

def import_excel_smart(filepath: str, sheet_name: Optional[str] = None) -> Dict[str, Any]:
    """Utility function to import an Excel file."""
    importer = SmartExcelImporter(use_ai_fallback=True)
    return importer.import_excel_smart(filepath, sheet_name)


def analyze_excel_structure(filepath: str) -> Dict[str, Any]:
    """Analyze an Excel file structure without importing."""
    importer = SmartExcelImporter(use_ai_fallback=True)
    return importer.analyze_file(filepath)


def build_import_report(filepath: str, sheet_name: Optional[str] = None) -> Dict[str, Any]:
    """Build a full pre-import report without modifying the database."""
    importer = SmartExcelImporter(use_ai_fallback=True)
    return importer.build_full_report(filepath, sheet_name=sheet_name)


def get_target_fields() -> Dict[str, Dict]:
    """Return target field metadata."""
    return {
        k: {
            "name": v.name,
            "description": v.description,
            "field_type": v.field_type,
            "required": v.required,
            "examples": v.examples,
            "aliases": v.aliases[:10]  # Limit for response
        }
        for k, v in TARGET_FIELDS.items()
    }


if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1:
        filepath = sys.argv[1]
        print("Analyse du fichier:")
        analysis = analyze_excel_structure(filepath)
        print(json.dumps(analysis, indent=2, ensure_ascii=False))

        print("\nChamps cibles disponibles:")
        print(json.dumps(get_target_fields(), indent=2, ensure_ascii=False))
