"""
products.py — Read the active sheet through the column mapping and
produce normalized staging products with match status.

Pipeline:
  1. Stream rows from the active sheet, skipping empties and section titles.
  2. Apply column mapping → structured fields.
  3. Normalize: text trim, numeric parse (commas/€/%), ean cleanup.
  4. Compute prix_remise = tarif * (1 - reduction/100) if missing.
  5. Resolve source_categorie → proposed_sous_famille_id via decisions.
  6. Match against existing produits: ean exact → reference exact → designation fuzzy.
  7. Compute status: new | update | conflict | incomplete.

The IA layer can later refine matching (semantic similarity on designation)
and field cleanup (e.g., normalizing units, splitting designation+brand).
"""
from __future__ import annotations

import json
import os
import re
import unicodedata
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Optional, Any

import openpyxl

from app.database import query_db


# ─── Normalization helpers ───────────────────────────────────────────

_DECIMAL_RE = re.compile(r"[^\d.\-]")
_EAN_RE = re.compile(r"\D")


def _to_text(v: Any) -> str:
    if v is None:
        return ""
    return " ".join(str(v).split())


def _to_number(v: Any) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    s = str(v).strip()
    if not s:
        return None
    s = s.replace(" ", "").replace(" ", "").replace(",", ".").replace("€", "")
    s = s.replace("%", "")
    s = _DECIMAL_RE.sub("", s)
    if s in ("", "-", "."):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _to_int(v: Any) -> Optional[int]:
    n = _to_number(v)
    if n is None:
        return None
    try:
        return int(round(n))
    except (ValueError, OverflowError):
        return None


def _clean_ean(v: Any) -> Optional[str]:
    if v is None:
        return None
    s = str(v).strip()
    if not s:
        return None
    digits = _EAN_RE.sub("", s)
    if not digits:
        return None
    # Accept 8, 12, 13, 14 digits; drop other lengths but keep raw if short
    if len(digits) in (8, 12, 13, 14):
        return digits
    return digits  # keep raw — validation is informational, not blocking


def _strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def _norm_designation(s: str) -> str:
    if not s:
        return ""
    return " ".join(_strip_accents(s).lower().split())


# ─── Line classifier ──────────────────────────────────────────────────

# Lines whose "reference" cell looks like a SOUDAL hierarchical numbering
# (e.g., "1.1", "2.2.3") — these are section markers, not real refs.
# Plain integers without dots are NOT section markers (a real ref like
# "119302" would otherwise be misclassified). For dotless cases we only
# accept short 1-2 digit numbers like "1" or "12" combined with the
# absence of other data — handled by the no-numeric-data branch below.
_HIERARCHY_RE = re.compile(r"^\s*\d{1,3}(\.\d+){1,4}\s*$")
_SHORT_INT_RE = re.compile(r"^\s*\d{1,2}\s*$")


def classify_row(
    row_values: list,
    target_to_col: dict,
    decoration_keywords: tuple = ("tableau ral", "couleurs selon", "ral standard"),
) -> str:
    """Classify a data row as 'product' | 'section_title' | 'decoration' | 'empty'.

    `target_to_col` maps a target_field name (e.g., 'reference', 'tarif') to
    its column index. We use this rather than positions because each sheet
    has its own mapping.
    """
    # Empty row?
    if all(v is None or (isinstance(v, str) and not v.strip()) for v in row_values):
        return "empty"

    def cell(target: str):
        idx = target_to_col.get(target)
        if idx is None or idx >= len(row_values):
            return None
        v = row_values[idx]
        if isinstance(v, str):
            return v.strip() or None
        return v

    ref = cell("reference")
    designation = cell("designation")
    tarif = cell("tarif")
    ean = cell("ean")
    source_cat = cell("categorie_source")

    # Decoration: contains a known noisy keyword in any text column
    flat_text = " ".join(
        str(v).lower() for v in row_values if isinstance(v, str) and v.strip()
    )
    if flat_text and any(kw in flat_text for kw in decoration_keywords):
        return "decoration"

    # Hierarchical section marker (SOUDAL): ref-like cell is "2.1", "2.2.3"…
    if ref and isinstance(ref, str) and _HIERARCHY_RE.match(ref):
        return "section_title"
    # Short integer (1-2 digits) AND no other identifying data → section marker
    # (catches SOUDAL's flat "1", "2", "10" section numbers without breaking
    # genuine references like "119302" or "5907704").
    if (
        ref and isinstance(ref, str) and _SHORT_INT_RE.match(ref)
        and not (ean is not None and str(ean).strip())
        and not (tarif is not None and (not isinstance(tarif, str) or tarif.strip()))
    ):
        return "section_title"

    # No reference + no EAN + no tarif but has a designation → section title
    has_numeric_data = (
        (tarif is not None and not (isinstance(tarif, str) and not tarif.strip()))
        or (ean is not None and str(ean).strip() != "")
    )
    has_ref = ref is not None and str(ref).strip() != ""

    if not has_ref and not has_numeric_data and designation:
        return "section_title"

    if not has_ref and not has_numeric_data and source_cat:
        # Block label that lives only in a "category" column (Soudal-style)
        return "section_title"

    # Has a real reference OR EAN OR tarif → it's a product
    if has_ref or has_numeric_data:
        return "product"

    # Everything else (only stray text, no ref, no price) → decoration
    return "decoration"


# ─── Decisions index ──────────────────────────────────────────────────

@dataclass
class CategoryDecisionIndex:
    """Maps source_categorie label → decision payload from imp_category_proposals."""
    by_label: dict


def load_category_decisions(session_id: str) -> CategoryDecisionIndex:
    rows = query_db(
        """
        SELECT source_label, user_decision, user_decision_payload_json,
               proposed_sous_famille_name, target_sous_famille_id
        FROM imp_category_proposals
        WHERE session_id = ?
        """,
        (session_id,),
    )
    by_label: dict = {}
    for r in rows:
        try:
            payload = json.loads(r["user_decision_payload_json"]) if r["user_decision_payload_json"] else {}
        except Exception:
            payload = {}
        by_label[r["source_label"]] = {
            "decision": r["user_decision"],
            "payload": payload,
            "fallback_sous_famille_id": r["target_sous_famille_id"],
        }
    return CategoryDecisionIndex(by_label=by_label)


# ─── Produits index for matching ─────────────────────────────────────

@dataclass
class ProductIndex:
    by_ean: dict           # ean -> produit row
    by_ref: dict           # (fournisseur_id, ref) -> row
    rows_for_fuzzy: list   # list of (id, designation_normalized, designation, ref)


def load_product_index(fournisseur_id: Optional[int]) -> ProductIndex:
    rows = query_db(
        "SELECT id, reference, designation, ean, fournisseur_id, tarif, sous_famille_id FROM produits"
    )
    by_ean: dict = {}
    by_ref: dict = {}
    fuzzy: list = []
    for r in rows:
        if r["ean"]:
            by_ean.setdefault(str(r["ean"]).strip(), r)
        if r["reference"]:
            key = (r["fournisseur_id"], str(r["reference"]).strip())
            by_ref.setdefault(key, r)
        if r["designation"]:
            fuzzy.append((r["id"], _norm_designation(r["designation"]), r["designation"], r["reference"], r))
    return ProductIndex(by_ean=by_ean, by_ref=by_ref, rows_for_fuzzy=fuzzy)


# ─── Core structuration ──────────────────────────────────────────────

@dataclass
class StagingProduct:
    raw_json: dict
    reference: Optional[str] = None
    designation: Optional[str] = None
    tarif: Optional[float] = None
    prix_vente: Optional[float] = None
    reduction: Optional[float] = None
    prix_remise: Optional[float] = None
    uq_prix: Optional[str] = None
    unite_prix: Optional[float] = None
    min_commande: Optional[int] = None
    ean: Optional[str] = None
    conditionnement: Optional[str] = None
    notes: Optional[str] = None
    source_categorie: Optional[str] = None
    proposed_sous_famille_id: Optional[int] = None
    proposed_category_proposal_id: Optional[int] = None
    match_product_id: Optional[int] = None
    status: str = "new"
    confidence: float = 0.0
    ai_reasoning: Optional[str] = None
    errors: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    row_number: int = 0


def _resolve_category(
    source_label: Optional[str],
    decisions: CategoryDecisionIndex,
) -> tuple[Optional[int], Optional[int], Optional[str]]:
    """Return (proposed_sous_famille_id, proposal_id_unused, reasoning)."""
    if not source_label:
        return None, None, None
    entry = decisions.by_label.get(source_label)
    if not entry:
        return None, None, None
    decision = entry.get("decision")
    payload = entry.get("payload") or {}
    if decision == "use_existing":
        sf_id = payload.get("sous_famille_id")
        if sf_id:
            return sf_id, None, f"Catégorie existante validée: {payload.get('sous_famille_nom')}"
    elif decision == "create":
        # The sub-family doesn't exist yet — it'll be created at commit.
        # Leave proposed_sous_famille_id as None; we annotate the reasoning.
        return None, None, f"Sera créée: {payload.get('new_sous_famille_name')}"
    elif decision == "skip":
        return None, None, "Catégorie ignorée"
    # No decision yet → fall back to top suggestion if any
    if entry.get("fallback_sous_famille_id"):
        return entry["fallback_sous_famille_id"], None, "Suggestion automatique (en attente de décision)"
    return None, None, None


def _match_existing(
    sp: StagingProduct,
    fournisseur_id: Optional[int],
    pidx: ProductIndex,
) -> tuple[Optional[int], str, float, str]:
    """Return (matched_produit_id, status, confidence, reasoning)."""
    # 1) EAN exact
    if sp.ean:
        hit = pidx.by_ean.get(sp.ean)
        if hit:
            return hit["id"], "update", 1.0, f"EAN identique au produit #{hit['id']}"
    # 2) (fournisseur, reference) exact
    if sp.reference and fournisseur_id:
        hit = pidx.by_ref.get((fournisseur_id, sp.reference))
        if hit:
            return hit["id"], "update", 0.99, f"Référence identique pour ce fournisseur (#{hit['id']})"
    # 3) Reference exact, different supplier → conflict
    if sp.reference:
        for (fid, ref), hit in pidx.by_ref.items():
            if ref == sp.reference and fid != fournisseur_id:
                return hit["id"], "conflict", 0.85, (
                    f"Référence existe déjà pour un autre fournisseur (#{hit['id']})"
                )
    # 4) Designation fuzzy
    if sp.designation:
        norm = _norm_designation(sp.designation)
        best = None
        best_score = 0.0
        for (pid, dnorm, dorig, dref, _row) in pidx.rows_for_fuzzy:
            if not dnorm:
                continue
            r = SequenceMatcher(None, norm, dnorm).ratio()
            if r > best_score:
                best = (pid, dorig, dref)
                best_score = r
        if best and best_score >= 0.92:
            return best[0], "update", best_score, (
                f"Désignation très similaire à #{best[0]} ({round(best_score*100)}%): {best[1]}"
            )
        if best and best_score >= 0.80:
            return best[0], "conflict", best_score, (
                f"Désignation proche de #{best[0]} ({round(best_score*100)}%) — à arbitrer"
            )
    return None, "new", 0.0, "Nouveau produit"


def structure_products(session: dict) -> dict:
    """Read the file end-to-end through the column mapping and return a dict
    with: list of StagingProduct dicts + summary."""
    file_id = session.get("file_id")
    active_sheet = session.get("active_sheet")
    session_id = session["id"]
    fournisseur_id = session.get("fournisseur_id")
    if not file_id or not active_sheet:
        raise ValueError("Session has no file or active sheet")

    file_row = query_db("SELECT * FROM imp_files WHERE id = ?", (file_id,), one=True)
    if not file_row or not os.path.exists(file_row["storage_path"]):
        raise FileNotFoundError("Uploaded file is missing on disk")

    sheet_row = query_db(
        "SELECT * FROM imp_sheets WHERE file_id = ? AND name = ?",
        (file_id, active_sheet),
        one=True,
    )
    if not sheet_row or not sheet_row.get("data_start_row"):
        raise ValueError("Active sheet has not been scanned")

    mappings = query_db(
        """
        SELECT excel_column_index, target_field
        FROM imp_column_mappings
        WHERE session_id = ? AND target_field != 'ignorer'
        """,
        (session_id,),
    )
    if not mappings:
        raise ValueError("No column mappings — run auto-map first")
    col_to_target: dict = {m["excel_column_index"]: m["target_field"] for m in mappings}
    # Reverse map for the classifier (target_field -> column index)
    target_to_col: dict = {tgt: idx for idx, tgt in col_to_target.items()}

    # Default reduction (%) from current product table heuristic — fallback 75
    decisions = load_category_decisions(session_id)
    pidx = load_product_index(fournisseur_id)

    sections: list = []
    try:
        sections = json.loads(sheet_row["scan_summary_json"])["detected_sections"] if sheet_row["scan_summary_json"] else []
    except Exception:
        sections = []
    section_rows = {s["row"] for s in sections}

    staged: list[StagingProduct] = []
    # Active section context — propagated forward to products without their
    # own designation. Reset at every new section_title.
    active_section_designation: Optional[str] = None
    active_section_label: Optional[str] = None
    section_rows_seen: list = []  # for telemetry / debug

    # Open in non-read-only mode so we can access merged_cells.ranges and
    # propagate vertical merges (descriptions that span many product rows).
    wb = openpyxl.load_workbook(file_row["storage_path"], read_only=False, data_only=True)
    try:
        ws = wb[active_sheet]
        end_row = sheet_row["data_end_row"] or ws.max_row or 0

        # Build a merge-value map: (row, col_index_0based) -> value, for every
        # cell that is part of a merged range whose top-left has a value.
        merge_map: dict[tuple[int, int], object] = {}
        try:
            for rng in ws.merged_cells.ranges:
                top_value = ws.cell(rng.min_row, rng.min_col).value
                if top_value is None or (isinstance(top_value, str) and not top_value.strip()):
                    continue
                for r in range(rng.min_row, rng.max_row + 1):
                    for c in range(rng.min_col, rng.max_col + 1):
                        merge_map[(r, c - 1)] = top_value
        except (AttributeError, TypeError):
            pass

        for r_idx, row in enumerate(
            ws.iter_rows(
                min_row=sheet_row["data_start_row"],
                max_row=end_row,
                values_only=True,
            ),
            start=sheet_row["data_start_row"],
        ):
            # Patch the row tuple with merged-cell values where applicable
            row = list(row)
            for c_idx in range(len(row)):
                if (row[c_idx] is None or (isinstance(row[c_idx], str) and not row[c_idx].strip())) \
                        and (r_idx, c_idx) in merge_map:
                    row[c_idx] = merge_map[(r_idx, c_idx)]
            if r_idx in section_rows:
                # Scanner already flagged this row as a section header — capture
                # any designation in it as the active context, but don't stage.
                designation_idx = target_to_col.get("designation")
                if designation_idx is not None and designation_idx < len(row):
                    v = row[designation_idx]
                    txt = _to_text(v)
                    if txt:
                        active_section_designation = txt
                        active_section_label = txt
                        section_rows_seen.append({"row": r_idx, "label": txt})
                continue

            # Skip fully empty rows
            if all(v is None or (isinstance(v, str) and not v.strip()) for v in row):
                continue

            # Classify this row before any further work
            line_kind = classify_row(row, target_to_col)

            if line_kind == "decoration":
                # RAL color tables and similar — drop silently
                continue

            if line_kind == "section_title":
                # Capture the designation/label as the active section context
                idx_des = target_to_col.get("designation")
                idx_cat = target_to_col.get("categorie_source")
                txt = None
                if idx_des is not None and idx_des < len(row):
                    txt = _to_text(row[idx_des])
                if not txt and idx_cat is not None and idx_cat < len(row):
                    txt = _to_text(row[idx_cat])
                if txt:
                    active_section_designation = txt
                    active_section_label = txt
                    section_rows_seen.append({"row": r_idx, "label": txt})
                continue

            if line_kind == "empty":
                continue

            # line_kind == "product" → stage it
            sp = StagingProduct(raw_json={}, row_number=r_idx)

            # Apply mapping
            for c_idx, target in col_to_target.items():
                if c_idx >= len(row):
                    continue
                v = row[c_idx]
                # Always store the raw value
                sp.raw_json[target] = v
                if target == "reference":
                    sp.reference = _to_text(v) or None
                elif target == "designation":
                    sp.designation = _to_text(v) or None
                elif target == "tarif":
                    sp.tarif = _to_number(v)
                elif target == "prix_vente":
                    sp.prix_vente = _to_number(v)
                elif target == "reduction":
                    sp.reduction = _to_number(v)
                elif target == "uq_prix":
                    sp.uq_prix = _to_text(v) or None
                elif target == "unite_prix":
                    sp.unite_prix = _to_number(v)
                elif target == "min_commande":
                    sp.min_commande = _to_int(v)
                elif target == "ean":
                    sp.ean = _clean_ean(v)
                elif target == "conditionnement":
                    sp.conditionnement = _to_text(v) or None
                elif target == "notes":
                    sp.notes = _to_text(v) or None
                elif target == "categorie_source":
                    sp.source_categorie = _to_text(v) or None

            # Defaults
            if sp.min_commande is None:
                sp.min_commande = 1
            if sp.uq_prix is None:
                sp.uq_prix = "PCE"
            if sp.reduction is None:
                sp.reduction = 75.0  # match current schema default
            if sp.tarif is not None and sp.reduction is not None:
                sp.prix_remise = round(sp.tarif * (1 - sp.reduction / 100), 4)

            # Description inheritance from the active section block.
            # If the row didn't carry its own designation, fall back to the
            # most recent section_title we encountered (Fischer/KLIMAS pattern).
            if not sp.designation and active_section_designation:
                sp.designation = active_section_designation

            # If the row didn't carry a category source either, inherit it too.
            if not sp.source_categorie and active_section_label:
                sp.source_categorie = active_section_label

            # Validation (errors/warnings)
            if not sp.designation:
                sp.errors.append("Désignation manquante")
            if not sp.reference:
                sp.warnings.append("Référence manquante")
            if sp.tarif is None:
                sp.warnings.append("Tarif manquant")
            if sp.ean and len(re.sub(r"\D", "", sp.ean)) not in (8, 12, 13, 14):
                sp.warnings.append("EAN de longueur inhabituelle")

            # Category resolution
            sf_id, _, cat_reasoning = _resolve_category(sp.source_categorie, decisions)
            sp.proposed_sous_famille_id = sf_id

            # Existing-product matching
            mid, status, conf, reasoning = _match_existing(sp, fournisseur_id, pidx)
            sp.match_product_id = mid
            sp.confidence = conf

            # Status synthesis
            if sp.errors:
                sp.status = "incomplete"
            elif status == "conflict":
                sp.status = "conflict"
            elif status == "update":
                sp.status = "update"
            else:
                sp.status = "new"

            reasons = []
            if cat_reasoning:
                reasons.append(cat_reasoning)
            if reasoning:
                reasons.append(reasoning)
            sp.ai_reasoning = " · ".join(reasons) or None

            staged.append(sp)
    finally:
        wb.close()

    summary = {
        "total": len(staged),
        "new": sum(1 for s in staged if s.status == "new"),
        "update": sum(1 for s in staged if s.status == "update"),
        "conflict": sum(1 for s in staged if s.status == "conflict"),
        "incomplete": sum(1 for s in staged if s.status == "incomplete"),
    }
    return {"staged": staged, "summary": summary}


def staging_product_to_dict(sp: StagingProduct) -> dict:
    """Map StagingProduct → row insert dict for imp_staging_products."""
    return {
        "reference": sp.reference,
        "designation": sp.designation,
        "tarif": sp.tarif,
        "prix_vente": sp.prix_vente,
        "reduction": sp.reduction,
        "prix_remise": sp.prix_remise,
        "uq_prix": sp.uq_prix,
        "unite_prix": sp.unite_prix,
        "min_commande": sp.min_commande,
        "ean": sp.ean,
        "conditionnement": sp.conditionnement,
        "notes": sp.notes,
        "source_categorie": sp.source_categorie,
        "proposed_sous_famille_id": sp.proposed_sous_famille_id,
        "match_product_id": sp.match_product_id,
        "status": sp.status,
        "confidence": sp.confidence,
        "ai_reasoning": sp.ai_reasoning,
        "errors_json": json.dumps(sp.errors, ensure_ascii=False) if sp.errors else None,
        "warnings_json": json.dumps(sp.warnings, ensure_ascii=False) if sp.warnings else None,
    }
