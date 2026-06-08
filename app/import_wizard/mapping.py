"""
mapping.py — Deterministic column mapping (Excel column → target field).

Pipeline (no AI):
  1. Normalize the Excel label.
  2. Exact alias hit → confidence ≈ 0.99
  3. Substring/token hit → 0.85+
  4. SequenceMatcher similarity ≥ MIN_FUZZY_RATIO → graded confidence
  5. Otherwise → 'ignorer' with confidence 0

Sample-based hints (numeric vs text) act as tie-breakers, e.g. 'tarif'
must look numeric.
"""
from __future__ import annotations

import unicodedata
import re
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Optional


@dataclass
class TargetField:
    key: str
    label: str           # human display name
    description: str
    expected_type: str   # 'number' | 'text' | 'either'
    aliases: tuple[str, ...]
    is_required: bool = False


# ─── Target field catalog ────────────────────────────────────────────

TARGET_FIELDS: dict[str, TargetField] = {
    "reference": TargetField(
        key="reference",
        label="Référence",
        description="Code article fournisseur unique",
        expected_type="text",
        aliases=(
            "reference", "ref", "référence", "code article", "code produit",
            "code art", "code", "sku", "item code", "article", "art",
            "n° article", "no article", "code article sap", "code article client",
            "code sap",
        ),
        is_required=True,
    ),
    "designation": TargetField(
        key="designation",
        label="Désignation",
        description="Nom / libellé du produit",
        expected_type="text",
        aliases=(
            "designation", "désignation", "produit", "libelle", "libellé",
            "description", "description article", "description de l'article",
            "nom article", "nom", "designation article", "désignation article",
            "désignation sap", "designation sap", "désignation gr art",
            "produit name", "label",
        ),
        is_required=True,
    ),
    "tarif": TargetField(
        key="tarif",
        label="Tarif",
        description="Prix tarif catalogue HT",
        expected_type="number",
        aliases=(
            "tarif", "prix", "pu", "prix ht", "prix net", "unit price",
            "prix unitaire", "tarif ht", "prix catalogue", "prix tarif",
            "tarif catalogue", "tarif client", "tarif 2026", "tarif 01-2026",
            "prix public",
        ),
    ),
    "prix_vente": TargetField(
        key="prix_vente",
        label="Prix de vente",
        description="Prix de vente recommandé / appliqué",
        expected_type="number",
        aliases=(
            "prix vente", "prix de vente", "prix client", "selling price",
            "pv", "price",
        ),
    ),
    "reduction": TargetField(
        key="reduction",
        label="Remise (%)",
        description="Pourcentage de remise appliqué",
        expected_type="number",
        aliases=(
            "remise", "réduction", "reduction", "discount", "rabais",
            "remise %", "remise pct", "%remise", "% remise",
        ),
    ),
    "uq_prix": TargetField(
        key="uq_prix",
        label="Unité",
        description="Unité du prix (PCE, ML, KG, …)",
        expected_type="text",
        aliases=(
            "unite", "unité", "uq", "unité prix", "unite prix", "uq prix",
            "unit", "unite vente", "u", "unité de vente",
        ),
    ),
    "unite_prix": TargetField(
        key="unite_prix",
        label="Quantité unité",
        description="Quantité par unité (multiple)",
        expected_type="number",
        aliases=(
            "quantite unite", "quantité unité", "qty unit", "qte unit",
            "unités / carton", "unites / carton",
        ),
    ),
    "min_commande": TargetField(
        key="min_commande",
        label="Min commande",
        description="Quantité minimum de commande",
        expected_type="number",
        aliases=(
            "min commande", "min", "minimum commande", "qte min", "qté min",
            "minimum order", "moq", "qte par boite", "qté par boîte",
            "qty per box", "qty box", "unités / carton", "qté par palette",
        ),
    ),
    "ean": TargetField(
        key="ean",
        label="EAN",
        description="Code-barres EAN13 produit",
        expected_type="either",
        aliases=(
            "ean", "ean13", "ean 13", "code barre", "code-barre", "barcode",
            "produit : ean 13", "ean code", "gtin",
        ),
    ),
    "conditionnement": TargetField(
        key="conditionnement",
        label="Conditionnement",
        description="Description du conditionnement / packaging",
        expected_type="text",
        aliases=(
            "conditionnement", "cond", "packaging", "carton", "boite",
            "carton : itf 14", "itf", "itf 14",
        ),
    ),
    "categorie_source": TargetField(
        key="categorie_source",
        label="Catégorie source",
        description="Catégorie / famille telle que présente dans le fichier",
        expected_type="text",
        aliases=(
            "categorie", "catégorie", "famille", "sous famille", "sous-famille",
            "groupe", "rayon", "type produit", "categorie produit",
            "category", "section", "familles",
        ),
    ),
    "notes": TargetField(
        key="notes",
        label="Notes",
        description="Notes / commentaires libres",
        expected_type="text",
        aliases=("notes", "remarques", "commentaire", "comment", "info"),
    ),
    "ignorer": TargetField(
        key="ignorer",
        label="Ignorer",
        description="Colonne à ne pas importer",
        expected_type="either",
        aliases=(),
    ),
}


HIGH_CONFIDENCE = 0.85
MIN_FUZZY_RATIO = 0.60


# ─── Helpers ──────────────────────────────────────────────────────────

def _strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


_NORMALIZE_RE = re.compile(r"[^a-z0-9]+")


def normalize(label: str) -> str:
    if not label:
        return ""
    s = _strip_accents(label).lower().strip()
    s = _NORMALIZE_RE.sub(" ", s).strip()
    return s


def _ratio(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


# ─── Core mapping ────────────────────────────────────────────────────

@dataclass
class MappingSuggestion:
    target_field: str           # may be 'ignorer'
    confidence: float           # 0..1
    source: str                 # 'rule' | 'fuzzy' | 'fallback'
    reason: str                 # short human explanation


def suggest_target_field(
    label: str,
    inferred_type: str = "",
) -> MappingSuggestion:
    """Suggest the best target field for a single column label."""
    norm = normalize(label)
    if not norm:
        return MappingSuggestion("ignorer", 0.0, "fallback", "libellé vide")

    # 1) Exact alias match
    for tf in TARGET_FIELDS.values():
        if tf.key == "ignorer":
            continue
        for alias in tf.aliases:
            if normalize(alias) == norm:
                return MappingSuggestion(tf.key, 0.99, "rule", f"alias exact « {alias} »")

    # 2) Substring / token containment (>= HIGH_CONFIDENCE)
    # Require alias length >= 3 to avoid "u", "no", etc. matching anything.
    best_sub: Optional[tuple[str, float, str]] = None  # (key, conf, alias)
    for tf in TARGET_FIELDS.values():
        if tf.key == "ignorer":
            continue
        for alias in tf.aliases:
            na = normalize(alias)
            if not na or len(na) < 3:
                continue
            # Token-boundary aware match: avoid 'art' inside 'partage'
            tokens = norm.split()
            alias_tokens = na.split()
            hit = False
            if na in norm:
                # Reject if alias is a substring inside a longer word
                if all(at in tokens for at in alias_tokens) or len(na) >= len(norm):
                    hit = True
            elif norm in na and len(norm) >= 3:
                hit = True
            if not hit:
                continue
                # Score by length-ratio of overlap
                conf = min(len(na), len(norm)) / max(len(na), len(norm))
                conf = max(conf, 0.85)
                # Type-mismatch penalty
                if tf.expected_type == "number" and inferred_type == "text":
                    conf -= 0.15
                if tf.expected_type == "text" and inferred_type == "number":
                    conf -= 0.10
                if best_sub is None or conf > best_sub[1]:
                    best_sub = (tf.key, conf, alias)
    if best_sub and best_sub[1] >= HIGH_CONFIDENCE:
        key, conf, alias = best_sub
        return MappingSuggestion(key, round(conf, 3), "rule", f"sous-chaîne « {alias} »")

    # 3) Fuzzy (SequenceMatcher) on best alias
    best_fuzzy: Optional[tuple[str, float, str]] = None
    for tf in TARGET_FIELDS.values():
        if tf.key == "ignorer":
            continue
        for alias in tf.aliases:
            r = _ratio(norm, normalize(alias))
            if r < MIN_FUZZY_RATIO:
                continue
            if tf.expected_type == "number" and inferred_type == "text":
                r -= 0.10
            if tf.expected_type == "text" and inferred_type == "number":
                r -= 0.05
            if best_fuzzy is None or r > best_fuzzy[1]:
                best_fuzzy = (tf.key, r, alias)
    if best_fuzzy and best_fuzzy[1] >= MIN_FUZZY_RATIO:
        key, conf, alias = best_fuzzy
        return MappingSuggestion(key, round(conf, 3), "fuzzy", f"similarité avec « {alias} »")

    # 4) Fallback: ignorer
    return MappingSuggestion("ignorer", 0.0, "fallback", "aucune correspondance fiable")


def auto_map_columns(
    columns: list[dict],
) -> list[dict]:
    """Apply suggest_target_field across a list of column dicts (from scanner).

    Resolves duplicate target fields by keeping the highest-confidence pick
    per field; the loser falls back to its second-best non-conflicting target,
    then to 'ignorer'.

    Returns a list of dicts: {index, letter, label, target_field, confidence,
    source, reason}.
    """
    # Compute top suggestion + a few alternates per column
    candidates_per_col: list[list[MappingSuggestion]] = []
    for col in columns:
        label = col.get("label") or ""
        itype = col.get("inferred_type") or ""
        # Compute scores against every target field; keep top 3
        scored: list[MappingSuggestion] = []
        # Always include the top heuristic
        top = suggest_target_field(label, itype)
        scored.append(top)
        # Compute brute-force alternatives (cheap; ~12 targets)
        norm = normalize(label)
        for tf in TARGET_FIELDS.values():
            if tf.key in ("ignorer",):
                continue
            best_r = 0.0
            best_alias = ""
            for alias in tf.aliases:
                r = _ratio(norm, normalize(alias))
                if r > best_r:
                    best_r = r
                    best_alias = alias
            if best_r >= MIN_FUZZY_RATIO and tf.key != top.target_field:
                scored.append(
                    MappingSuggestion(tf.key, round(best_r, 3), "fuzzy",
                                      f"similarité avec « {best_alias} »")
                )
        scored.sort(key=lambda s: -s.confidence)
        candidates_per_col.append(scored)

    # Resolve conflicts greedily for required-style fields
    assignments: dict[str, int] = {}  # target_key -> col_idx
    final: list[Optional[MappingSuggestion]] = [None] * len(columns)
    UNIQUE_TARGETS = {
        "reference", "designation", "tarif", "prix_vente", "reduction",
        "ean", "categorie_source", "uq_prix", "min_commande", "conditionnement",
        "unite_prix", "notes",
    }
    # Sort columns by their top confidence, descending
    order = sorted(range(len(columns)), key=lambda i: -candidates_per_col[i][0].confidence)
    for idx in order:
        for cand in candidates_per_col[idx]:
            tgt = cand.target_field
            if tgt == "ignorer":
                continue
            if tgt in UNIQUE_TARGETS and tgt in assignments:
                continue  # conflict; try next
            assignments[tgt] = idx
            final[idx] = cand
            break
        if final[idx] is None:
            final[idx] = MappingSuggestion("ignorer", 0.0, "fallback", "ignoré (conflit ou aucune piste)")

    out: list[dict] = []
    for i, col in enumerate(columns):
        sg = final[i] or MappingSuggestion("ignorer", 0.0, "fallback", "")
        out.append({
            "excel_column_index": col["index"],
            "excel_column_label": col.get("label") or "",
            "excel_column_letter": col.get("letter") or "",
            "inferred_type": col.get("inferred_type"),
            "non_null_ratio": col.get("non_null_ratio", 0.0),
            "samples": col.get("samples", []),
            "target_field": sg.target_field,
            "confidence": sg.confidence,
            "source": sg.source,
            "reason": sg.reason,
        })
    return out


def target_fields_metadata() -> list[dict]:
    return [
        {
            "key": tf.key,
            "label": tf.label,
            "description": tf.description,
            "expected_type": tf.expected_type,
            "is_required": tf.is_required,
        }
        for tf in TARGET_FIELDS.values()
    ]
