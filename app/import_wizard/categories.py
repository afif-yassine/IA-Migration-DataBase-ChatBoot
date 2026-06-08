"""
categories.py — Deterministic category proposal pipeline.

Pipeline (no AI):
  1. Extract distinct source categories from the active sheet, using:
     - the column mapped to `categorie_source` if present, OR
     - the active sheet name as a single fallback category.
  2. For each source label, run similarity against the existing
     sous_familles tree (Univers > Famille > Sous-famille).
  3. Decide: use_existing (>= AUTO_USE) | ambiguous (>= AMBIG)
     | create (otherwise).

The IA layer can later replace step 3 (decide) for the AMBIG bucket.
"""
from __future__ import annotations

import json
import os
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Optional

import openpyxl

from app.database import query_db


AUTO_USE_THRESHOLD = 0.92
AMBIGUOUS_THRESHOLD = 0.70
TOP_N_CANDIDATES = 5


# ─── Normalization ────────────────────────────────────────────────────

def _strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def _normalize(s: str) -> str:
    if not s:
        return ""
    return " ".join(_strip_accents(str(s)).lower().split())


def _ratio(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


# ─── Extraction ───────────────────────────────────────────────────────

@dataclass
class SourceCategory:
    label: str
    count: int


def extract_source_categories(session: dict) -> list[SourceCategory]:
    """Return distinct source-category labels from the file with counts."""
    file_id = session.get("file_id")
    active_sheet = session.get("active_sheet")
    session_id = session["id"]
    if not file_id or not active_sheet:
        return []

    file_row = query_db("SELECT * FROM imp_files WHERE id = ?", (file_id,), one=True)
    if not file_row or not os.path.exists(file_row["storage_path"]):
        return []
    sheet_row = query_db(
        "SELECT * FROM imp_sheets WHERE file_id = ? AND name = ?",
        (file_id, active_sheet),
        one=True,
    )
    if not sheet_row or not sheet_row.get("data_start_row"):
        return []

    # Find the column mapped to categorie_source (if any)
    cat_mapping = query_db(
        """
        SELECT excel_column_index FROM imp_column_mappings
        WHERE session_id = ? AND target_field = 'categorie_source'
        LIMIT 1
        """,
        (session_id,),
        one=True,
    )

    if not cat_mapping:
        # Fallback: the whole sheet is one category named after the sheet
        # We can't know the row count without reading; do a cheap count below.
        wb = openpyxl.load_workbook(file_row["storage_path"], read_only=True, data_only=True)
        try:
            ws = wb[active_sheet]
            n = 0
            for row in ws.iter_rows(
                min_row=sheet_row["data_start_row"],
                max_row=sheet_row["data_end_row"] or ws.max_row or 0,
                values_only=True,
            ):
                if any(v is not None and (not isinstance(v, str) or v.strip()) for v in row):
                    n += 1
            return [SourceCategory(label=active_sheet, count=n)]
        finally:
            wb.close()

    col_idx = cat_mapping["excel_column_index"]
    counts: dict[str, int] = {}
    wb = openpyxl.load_workbook(file_row["storage_path"], read_only=True, data_only=True)
    try:
        ws = wb[active_sheet]
        for row in ws.iter_rows(
            min_row=sheet_row["data_start_row"],
            max_row=sheet_row["data_end_row"] or ws.max_row or 0,
            values_only=True,
        ):
            if col_idx >= len(row):
                continue
            v = row[col_idx]
            if v is None:
                continue
            if isinstance(v, str):
                v = v.strip()
                if not v:
                    continue
            else:
                v = str(v).strip()
            counts[v] = counts.get(v, 0) + 1
    finally:
        wb.close()

    # Also fall back to sheet name if no values found (e.g. column was empty)
    if not counts:
        return [SourceCategory(label=active_sheet, count=0)]

    return sorted(
        (SourceCategory(label=k, count=v) for k, v in counts.items()),
        key=lambda c: -c.count,
    )


# ─── Tree snapshot ────────────────────────────────────────────────────

@dataclass
class TreeNode:
    sous_famille_id: int
    sous_famille_nom: str
    famille_id: int
    famille_nom: str
    univers_id: int
    univers_nom: str
    norm: str  # normalized sous_famille name


def load_tree() -> list[TreeNode]:
    rows = query_db(
        """
        SELECT sf.id AS sf_id, sf.nom AS sf_nom,
               f.id AS f_id, f.nom AS f_nom,
               u.id AS u_id, u.nom AS u_nom
        FROM sous_familles sf
        JOIN familles f ON sf.famille_id = f.id
        JOIN univers  u ON f.univers_id  = u.id
        ORDER BY u.ordre, f.nom, sf.nom
        """
    )
    return [
        TreeNode(
            sous_famille_id=r["sf_id"],
            sous_famille_nom=r["sf_nom"],
            famille_id=r["f_id"],
            famille_nom=r["f_nom"],
            univers_id=r["u_id"],
            univers_nom=r["u_nom"],
            norm=_normalize(r["sf_nom"]),
        )
        for r in rows
    ]


# ─── Proposal building ────────────────────────────────────────────────

def _candidate_score(label_norm: str, node: TreeNode) -> float:
    if node.norm == label_norm:
        return 1.0
    # Substring match boost
    if label_norm in node.norm or node.norm in label_norm:
        if min(len(label_norm), len(node.norm)) >= 4:
            return max(0.85, _ratio(label_norm, node.norm))
    return _ratio(label_norm, node.norm)


def propose_categories(
    sources: list[SourceCategory],
    tree: list[TreeNode],
) -> list[dict]:
    """For each source label, build a category proposal dict matching
    the schema of the `imp_category_proposals` table.
    """
    proposals: list[dict] = []
    for src in sources:
        ln = _normalize(src.label)
        scored: list[tuple[TreeNode, float]] = []
        for node in tree:
            s = _candidate_score(ln, node)
            if s >= 0.40:  # noise floor
                scored.append((node, s))
        scored.sort(key=lambda x: -x[1])
        candidates = scored[:TOP_N_CANDIDATES]

        top = candidates[0] if candidates else None
        similar_json = [
            {
                "sous_famille_id": n.sous_famille_id,
                "sous_famille_nom": n.sous_famille_nom,
                "famille_id": n.famille_id,
                "famille_nom": n.famille_nom,
                "univers_id": n.univers_id,
                "univers_nom": n.univers_nom,
                "path": f"{n.univers_nom} > {n.famille_nom} > {n.sous_famille_nom}",
                "similarity": round(s, 3),
            }
            for (n, s) in candidates
        ]

        if top and top[1] >= AUTO_USE_THRESHOLD:
            n, s = top
            proposals.append({
                "source_label": src.label,
                "count": src.count,
                "proposed_action": "use_existing",
                "target_univers_id": n.univers_id,
                "target_famille_id": n.famille_id,
                "target_sous_famille_id": n.sous_famille_id,
                "proposed_univers_name": n.univers_nom,
                "proposed_famille_name": n.famille_nom,
                "proposed_sous_famille_name": n.sous_famille_nom,
                "similar_existing_json": similar_json,
                "confidence": round(s, 3),
                "ai_reasoning": f"Correspondance forte avec « {n.sous_famille_nom} » ({round(s*100)}%)",
            })
        elif top and top[1] >= AMBIGUOUS_THRESHOLD:
            n, s = top
            proposals.append({
                "source_label": src.label,
                "count": src.count,
                "proposed_action": "ambiguous",
                "target_univers_id": n.univers_id,
                "target_famille_id": n.famille_id,
                "target_sous_famille_id": n.sous_famille_id,
                "proposed_univers_name": n.univers_nom,
                "proposed_famille_name": n.famille_nom,
                "proposed_sous_famille_name": n.sous_famille_nom,
                "similar_existing_json": similar_json,
                "confidence": round(s, 3),
                "ai_reasoning": (
                    f"Correspondance possible avec « {n.sous_famille_nom} » "
                    f"({round(s*100)}%) — à valider"
                ),
            })
        else:
            proposals.append({
                "source_label": src.label,
                "count": src.count,
                "proposed_action": "create",
                "target_univers_id": None,
                "target_famille_id": None,
                "target_sous_famille_id": None,
                "proposed_univers_name": None,
                "proposed_famille_name": None,
                "proposed_sous_famille_name": src.label,
                "similar_existing_json": similar_json,
                "confidence": round(top[1], 3) if top else 0.0,
                "ai_reasoning": (
                    "Aucune correspondance fiable — sera créée comme nouvelle "
                    "sous-famille (parent à choisir)."
                ),
            })
    return proposals
