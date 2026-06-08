"""
routes.py — FastAPI endpoints for the intelligent import wizard (Phase 0).

Phase 0 scope: create session, upload Excel file, list & inspect sessions.
Subsequent phases extend this router with scan, mapping, categories,
products, chat, commit, etc.
"""
import os
import re
import uuid
import hashlib
import json
import unicodedata
from typing import Optional

from fastapi import APIRouter, UploadFile, File, HTTPException
from pydantic import BaseModel

from app.database import query_db, execute_db, get_db
from app.import_wizard.scanner import scan_workbook, rescan_sheet_with_header
from app.import_wizard.mapping import auto_map_columns, target_fields_metadata, TARGET_FIELDS
from app.import_wizard.categories import (
    extract_source_categories,
    load_tree,
    propose_categories,
)
from app.import_wizard.products import structure_products, staging_product_to_dict
from app.import_wizard import ai_service


router = APIRouter(prefix="/api/imports/sessions", tags=["import-wizard"])
meta_router = APIRouter(prefix="/api/imports", tags=["import-wizard"])


# ─── Storage ──────────────────────────────────────────────────────────

STORAGE_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "import_uploads")
STORAGE_DIR = os.path.abspath(STORAGE_DIR)
os.makedirs(STORAGE_DIR, exist_ok=True)

ALLOWED_EXT = {".xlsx", ".xls", ".xlsm"}
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB

# OLE2 / Compound Document magic (means the file is encrypted at Office level)
_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


def _is_office_encrypted(blob: bytes) -> bool:
    return len(blob) >= 8 and blob[:8] == _OLE_MAGIC


def _try_decrypt_office(blob: bytes, password: Optional[str]) -> bytes:
    """If `blob` is an OLE-wrapped encrypted Office file, decrypt it with
    `password` and return the inner .xlsx bytes. Raises HTTPException on
    bad password / missing dependency."""
    if not _is_office_encrypted(blob):
        return blob
    if not password:
        raise HTTPException(
            status_code=400,
            detail="file_password_required",
        )
    try:
        import msoffcrypto  # type: ignore
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="Le déchiffrement Office nécessite `pip install msoffcrypto-tool` côté serveur.",
        )
    import io
    src = io.BytesIO(blob)
    dst = io.BytesIO()
    try:
        of = msoffcrypto.OfficeFile(src)
        of.load_key(password=password)
        of.decrypt(dst)
    except msoffcrypto.exceptions.InvalidKeyError:
        raise HTTPException(status_code=400, detail="bad_password")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Décryptage échoué : {e}")
    return dst.getvalue()


# ─── Helpers ──────────────────────────────────────────────────────────

def _strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def _normalize(s: str) -> str:
    return _strip_accents((s or "").lower()).strip()


_SUPPLIER_NOISE = re.compile(
    r"\b(tarif|tarifs|catalogue|catalog|gamme|gammes|prix|price|pricelist|"
    r"\d{4}|copie|copy|final|draft|new|nouveau|export|liste|listes|export)\b",
    re.IGNORECASE,
)


def detect_supplier_from_filename(filename: str) -> str:
    """Best-effort supplier name extraction from the uploaded filename."""
    base = os.path.splitext(os.path.basename(filename))[0]
    # Replace common separators with spaces
    base = re.sub(r"[_\-–—.]+", " ", base)
    base = _SUPPLIER_NOISE.sub(" ", base)
    # Drop standalone numbers and short noise tokens
    tokens = [t for t in base.split() if t and not t.isdigit() and len(t) > 1]
    if not tokens:
        return os.path.splitext(os.path.basename(filename))[0].strip()
    # Heuristic: keep the first 1-3 tokens; usually the brand sits at the start
    candidate = " ".join(tokens[:3]).strip()
    return candidate.title()


def _match_existing_supplier(name: str) -> Optional[dict]:
    """Look up an existing supplier by normalized name (exact-ish match)."""
    if not name:
        return None
    target = _normalize(name)
    rows = query_db("SELECT id, nom FROM fournisseurs")
    best: Optional[dict] = None
    for r in rows:
        if _normalize(r["nom"]) == target:
            return {"id": r["id"], "nom": r["nom"], "confidence": 1.0}
        # Substring fallback (cheap heuristic; fuzzy matching arrives in Phase 1)
        n = _normalize(r["nom"])
        if target in n or n in target:
            score = min(len(target), len(n)) / max(len(target), len(n))
            if not best or score > best["confidence"]:
                best = {"id": r["id"], "nom": r["nom"], "confidence": round(score, 3)}
    if best and best["confidence"] >= 0.8:
        return best
    return None


def _session_or_404(session_id: str) -> dict:
    row = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not row:
        raise HTTPException(status_code=404, detail="Import session not found")
    return row


def _touch_session(session_id: str) -> None:
    execute_db(
        "UPDATE imp_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )


def _hydrate_session(row: dict) -> dict:
    """Return a session row enriched with file info for the API."""
    out = dict(row)
    if out.get("file_id"):
        f = query_db("SELECT * FROM imp_files WHERE id = ?", (out["file_id"],), one=True)
        if f:
            out["file"] = {
                "id": f["id"],
                "original_name": f["original_name"],
                "size": f["size"],
                "uploaded_at": f["uploaded_at"],
            }
    if out.get("stats_json"):
        try:
            out["stats"] = json.loads(out["stats_json"])
        except Exception:
            out["stats"] = None
    return out


# ─── Models ───────────────────────────────────────────────────────────

class CreateSessionBody(BaseModel):
    created_by: Optional[str] = ""


# ─── Endpoints ────────────────────────────────────────────────────────

@router.post("")
def create_session(body: Optional[CreateSessionBody] = None):
    """Create a new DRAFT import session. The actual file is uploaded next."""
    sid = str(uuid.uuid4())
    created_by = (body.created_by if body else "") or ""
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO imp_sessions (id, state, created_by) VALUES (?, 'DRAFT', ?)",
            (sid, created_by),
        )
        conn.commit()
    finally:
        conn.close()
    row = query_db("SELECT * FROM imp_sessions WHERE id = ?", (sid,), one=True)
    return _hydrate_session(row)


@router.get("")
def list_sessions(limit: int = 50, state: Optional[str] = None):
    sql = "SELECT * FROM imp_sessions"
    params: tuple = ()
    if state:
        sql += " WHERE state = ?"
        params = (state,)
    sql += " ORDER BY datetime(updated_at) DESC LIMIT ?"
    params = params + (limit,)
    rows = query_db(sql, params)
    return [_hydrate_session(r) for r in rows]


@router.get("/{session_id}")
def get_session(session_id: str):
    row = _session_or_404(session_id)
    return _hydrate_session(row)


@router.delete("/{session_id}")
def delete_session(session_id: str):
    sess = _session_or_404(session_id)
    if sess["state"] == "COMMITTED":
        raise HTTPException(status_code=400, detail="Cannot delete a committed session")
    # Remove uploaded file from disk if any
    if sess.get("file_id"):
        f = query_db("SELECT storage_path FROM imp_files WHERE id = ?", (sess["file_id"],), one=True)
        if f and f.get("storage_path") and os.path.exists(f["storage_path"]):
            try:
                os.remove(f["storage_path"])
            except OSError:
                pass
    execute_db("DELETE FROM imp_sessions WHERE id = ?", (session_id,))
    return {"deleted": True}


@router.post("/{session_id}/upload")
async def upload_file(session_id: str, file: UploadFile = File(...)):
    sess = _session_or_404(session_id)
    if sess["state"] not in ("DRAFT", "UPLOADED"):
        raise HTTPException(
            status_code=400,
            detail=f"Session in state {sess['state']} cannot accept a new upload",
        )

    original_name = file.filename or "upload.xlsx"
    ext = os.path.splitext(original_name)[1].lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(status_code=415, detail=f"Unsupported file extension: {ext}")

    # Read with size cap
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 50 MB limit")
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    sha = hashlib.sha256(content).hexdigest()
    safe_name = f"{session_id}{ext}"
    storage_path = os.path.join(STORAGE_DIR, safe_name)
    with open(storage_path, "wb") as fp:
        fp.write(content)

    # Replace any prior file for this session
    if sess.get("file_id"):
        prior = query_db("SELECT storage_path FROM imp_files WHERE id = ?", (sess["file_id"],), one=True)
        if prior and prior["storage_path"] != storage_path and os.path.exists(prior["storage_path"]):
            try:
                os.remove(prior["storage_path"])
            except OSError:
                pass
        execute_db("DELETE FROM imp_files WHERE id = ?", (sess["file_id"],))

    file_id = execute_db(
        """
        INSERT INTO imp_files (session_id, original_name, storage_path, size, mime, sha256)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (session_id, original_name, storage_path, len(content), file.content_type or "", sha),
    )

    detected = detect_supplier_from_filename(original_name)
    matched = _match_existing_supplier(detected)
    fournisseur_id = matched["id"] if matched else None
    resolution = "existing" if matched and matched["confidence"] >= 0.99 else (
        "fuzzy" if matched else "new"
    )

    execute_db(
        """
        UPDATE imp_sessions
        SET file_id = ?,
            state = 'UPLOADED',
            fournisseur_detected_name = ?,
            fournisseur_id = ?,
            fournisseur_resolution = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        """,
        (file_id, detected, fournisseur_id, resolution, session_id),
    )

    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'file', ?, 'upload', ?)
        """,
        (
            session_id,
            str(file_id),
            json.dumps({
                "original_name": original_name,
                "size": len(content),
                "detected_supplier": detected,
                "supplier_match": matched,
            }),
        ),
    )

    row = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    return {
        "session": _hydrate_session(row),
        "supplier_match": matched,
    }


# ─── Scan ─────────────────────────────────────────────────────────────

@router.post("/{session_id}/scan")
def run_scan(session_id: str):
    sess = _session_or_404(session_id)
    if not sess.get("file_id"):
        raise HTTPException(status_code=400, detail="No file uploaded for this session")
    if sess["state"] not in ("UPLOADED", "SCANNED", "MAPPED"):
        # Allow re-scan when the user is still upstream of categories
        raise HTTPException(
            status_code=400,
            detail=f"Cannot scan in state {sess['state']}",
        )

    file_row = query_db("SELECT * FROM imp_files WHERE id = ?", (sess["file_id"],), one=True)
    if not file_row or not os.path.exists(file_row["storage_path"]):
        raise HTTPException(status_code=410, detail="Uploaded file is missing on disk")

    try:
        result = scan_workbook(file_row["storage_path"])
    except Exception as e:
        execute_db(
            "UPDATE imp_sessions SET state = 'FAILED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (session_id,),
        )
        raise HTTPException(status_code=500, detail=f"Excel scan failed: {e}")

    # Replace any previous sheets for this file
    execute_db("DELETE FROM imp_sheets WHERE file_id = ?", (file_row["id"],))

    sheet_id_by_name: dict = {}
    for sh in result["sheets"]:
        sid = execute_db(
            """
            INSERT INTO imp_sheets
              (file_id, name, header_row, data_start_row, data_end_row,
               n_columns, n_rows, scan_summary_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                file_row["id"],
                sh["name"],
                sh["header_row"],
                sh["data_start_row"],
                sh["data_end_row"],
                sh["n_columns"],
                sh["n_rows"],
                json.dumps(sh, ensure_ascii=False),
            ),
        )
        sheet_id_by_name[sh["name"]] = sid

    active = result.get("recommended_sheet")
    execute_db(
        """
        UPDATE imp_sessions
        SET state = 'SCANNED',
            active_sheet = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        """,
        (active, session_id),
    )

    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'scan', 'run', ?)
        """,
        (
            session_id,
            json.dumps(
                {
                    "n_sheets": len(result["sheets"]),
                    "recommended_sheet": active,
                },
                ensure_ascii=False,
            ),
        ),
    )

    return _scan_response(session_id)


@router.get("/{session_id}/scan-result")
def get_scan_result(session_id: str):
    _session_or_404(session_id)
    return _scan_response(session_id)


class ActiveSheetBody(BaseModel):
    sheet_name: str


@router.put("/{session_id}/active-sheet")
def set_active_sheet(session_id: str, body: ActiveSheetBody):
    sess = _session_or_404(session_id)
    if not sess.get("file_id"):
        raise HTTPException(status_code=400, detail="No file uploaded")
    sheet = query_db(
        "SELECT * FROM imp_sheets WHERE file_id = ? AND name = ?",
        (sess["file_id"], body.sheet_name),
        one=True,
    )
    if not sheet:
        raise HTTPException(status_code=404, detail=f"Sheet '{body.sheet_name}' not found in scan")
    execute_db(
        "UPDATE imp_sessions SET active_sheet = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (body.sheet_name, session_id),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'user', 'scan', 'set_active_sheet', ?)
        """,
        (session_id, json.dumps({"sheet": body.sheet_name})),
    )
    return _scan_response(session_id)


class HeaderRowBody(BaseModel):
    header_row: int


@router.put("/{session_id}/sheets/{sheet_id}/header-row")
def override_header_row(session_id: str, sheet_id: int, body: HeaderRowBody):
    sess = _session_or_404(session_id)
    sheet = query_db("SELECT * FROM imp_sheets WHERE id = ?", (sheet_id,), one=True)
    if not sheet or sheet["file_id"] != sess.get("file_id"):
        raise HTTPException(status_code=404, detail="Sheet not found in this session")
    file_row = query_db("SELECT * FROM imp_files WHERE id = ?", (sheet["file_id"],), one=True)
    if not file_row or not os.path.exists(file_row["storage_path"]):
        raise HTTPException(status_code=410, detail="Uploaded file is missing on disk")
    try:
        new_scan = rescan_sheet_with_header(
            file_row["storage_path"], sheet["name"], body.header_row
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Rescan failed: {e}")

    execute_db(
        """
        UPDATE imp_sheets
        SET header_row = ?, data_start_row = ?, data_end_row = ?,
            n_columns = ?, n_rows = ?, scan_summary_json = ?
        WHERE id = ?
        """,
        (
            new_scan["header_row"],
            new_scan["data_start_row"],
            new_scan["data_end_row"],
            new_scan["n_columns"],
            new_scan["n_rows"],
            json.dumps(new_scan, ensure_ascii=False),
            sheet_id,
        ),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'sheet', ?, 'override_header_row', ?)
        """,
        (session_id, str(sheet_id), json.dumps({"header_row": body.header_row})),
    )
    _touch_session(session_id)
    return _scan_response(session_id)


class ColumnLabelBody(BaseModel):
    label: str


@router.put("/{session_id}/sheets/{sheet_id}/columns/{column_index}")
def override_column_label(
    session_id: str, sheet_id: int, column_index: int, body: ColumnLabelBody
):
    sess = _session_or_404(session_id)
    sheet = query_db("SELECT * FROM imp_sheets WHERE id = ?", (sheet_id,), one=True)
    if not sheet or sheet["file_id"] != sess.get("file_id"):
        raise HTTPException(status_code=404, detail="Sheet not found in this session")
    if not sheet["scan_summary_json"]:
        raise HTTPException(status_code=400, detail="Sheet has no scan summary yet")
    try:
        summary = json.loads(sheet["scan_summary_json"])
    except Exception:
        raise HTTPException(status_code=500, detail="Corrupt scan summary JSON")
    cols = summary.get("columns", [])
    if column_index < 0 or column_index >= len(cols):
        raise HTTPException(status_code=404, detail="Column index out of range")
    new_label = " ".join((body.label or "").split())
    cols[column_index]["label"] = new_label
    summary["columns"] = cols
    execute_db(
        "UPDATE imp_sheets SET scan_summary_json = ? WHERE id = ?",
        (json.dumps(summary, ensure_ascii=False), sheet_id),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'column', ?, 'rename', ?)
        """,
        (
            session_id,
            f"{sheet_id}:{column_index}",
            json.dumps({"label": new_label, "letter": cols[column_index].get("letter")}),
        ),
    )
    _touch_session(session_id)
    return _scan_response(session_id)


# ─── Mapping ──────────────────────────────────────────────────────────

@meta_router.get("/target-fields")
def list_target_fields():
    """Static catalog of target fields the wizard can map columns to."""
    return target_fields_metadata()


def _active_sheet_or_400(sess: dict) -> dict:
    if not sess.get("file_id"):
        raise HTTPException(status_code=400, detail="No file uploaded")
    if not sess.get("active_sheet"):
        raise HTTPException(status_code=400, detail="No active sheet selected")
    sheet = query_db(
        "SELECT * FROM imp_sheets WHERE file_id = ? AND name = ?",
        (sess["file_id"], sess["active_sheet"]),
        one=True,
    )
    if not sheet:
        raise HTTPException(status_code=404, detail="Active sheet not found in scan")
    return sheet


def _mapping_response(session_id: str) -> dict:
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    rows = query_db(
        """
        SELECT * FROM imp_column_mappings
        WHERE session_id = ?
        ORDER BY excel_column_index
        """,
        (session_id,),
    )
    # Hydrate each mapping row with column metadata from the active sheet
    sheet = None
    summary = None
    if sess.get("active_sheet") and sess.get("file_id"):
        sheet = query_db(
            "SELECT * FROM imp_sheets WHERE file_id = ? AND name = ?",
            (sess["file_id"], sess["active_sheet"]),
            one=True,
        )
        if sheet and sheet.get("scan_summary_json"):
            try:
                summary = json.loads(sheet["scan_summary_json"])
            except Exception:
                summary = None

    cols_by_idx: dict = {}
    if summary:
        for c in summary.get("columns", []):
            cols_by_idx[c["index"]] = c

    out = []
    for r in rows:
        meta = cols_by_idx.get(r["excel_column_index"], {}) or {}
        out.append({
            "id": r["id"],
            "excel_column_index": r["excel_column_index"],
            "excel_column_label": r["excel_column_label"] or meta.get("label", ""),
            "excel_column_letter": meta.get("letter", ""),
            "inferred_type": meta.get("inferred_type"),
            "non_null_ratio": meta.get("non_null_ratio", 0.0),
            "samples": meta.get("samples", []),
            "target_field": r["target_field"],
            "confidence": r["confidence"] or 0.0,
            "source": r["source"] or "",
            "validated": bool(r["validated"]),
        })

    # Stats
    total = len(out)
    low_conf = sum(1 for m in out if m["target_field"] != "ignorer" and m["confidence"] < 0.85)
    mapped = sum(1 for m in out if m["target_field"] != "ignorer")
    validated = sum(1 for m in out if m["validated"])
    return {
        "session": _hydrate_session(sess),
        "sheet": {
            "id": sheet["id"],
            "name": sheet["name"],
            "header_row": sheet["header_row"],
        } if sheet else None,
        "mappings": out,
        "stats": {
            "total_columns": total,
            "mapped": mapped,
            "low_confidence": low_conf,
            "validated": validated,
        },
    }


@router.post("/{session_id}/auto-map")
def run_auto_map(session_id: str):
    """Compute the deterministic column mapping for the active sheet and
    persist suggestions in `imp_column_mappings`. Transitions state to MAPPED."""
    sess = _session_or_404(session_id)
    if sess["state"] not in ("SCANNED", "MAPPED"):
        raise HTTPException(status_code=400, detail=f"Cannot auto-map in state {sess['state']}")
    sheet = _active_sheet_or_400(sess)
    try:
        summary = json.loads(sheet["scan_summary_json"]) if sheet.get("scan_summary_json") else None
    except Exception:
        summary = None
    if not summary or not summary.get("columns"):
        raise HTTPException(status_code=400, detail="Active sheet has no scanned columns")

    suggestions = auto_map_columns(summary["columns"])

    # Replace existing mappings for this session
    execute_db("DELETE FROM imp_column_mappings WHERE session_id = ?", (session_id,))
    for s in suggestions:
        execute_db(
            """
            INSERT INTO imp_column_mappings
              (session_id, sheet_id, excel_column_index, excel_column_label,
               target_field, confidence, source, validated)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (
                session_id,
                sheet["id"],
                s["excel_column_index"],
                s["excel_column_label"],
                s["target_field"],
                s["confidence"],
                s["source"],
            ),
        )

    execute_db(
        "UPDATE imp_sessions SET state = 'MAPPED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'mapping', 'auto_map', ?)
        """,
        (
            session_id,
            json.dumps(
                {
                    "n_columns": len(suggestions),
                    "n_mapped": sum(1 for x in suggestions if x["target_field"] != "ignorer"),
                },
                ensure_ascii=False,
            ),
        ),
    )
    return _mapping_response(session_id)


@router.get("/{session_id}/column-mappings")
def get_column_mappings(session_id: str):
    _session_or_404(session_id)
    return _mapping_response(session_id)


class MappingUpdateBody(BaseModel):
    target_field: Optional[str] = None
    validated: Optional[bool] = None


@router.put("/{session_id}/column-mappings/{mapping_id}")
def update_column_mapping(session_id: str, mapping_id: int, body: MappingUpdateBody):
    _session_or_404(session_id)
    row = query_db(
        "SELECT * FROM imp_column_mappings WHERE id = ? AND session_id = ?",
        (mapping_id, session_id),
        one=True,
    )
    if not row:
        raise HTTPException(status_code=404, detail="Mapping not found")
    fields = []
    params: list = []
    if body.target_field is not None:
        if body.target_field not in TARGET_FIELDS:
            raise HTTPException(status_code=400, detail=f"Unknown target field: {body.target_field}")
        fields.append("target_field = ?")
        params.append(body.target_field)
        # User-edited mappings are implicitly validated and source becomes 'user'
        fields.append("source = ?")
        params.append("user")
        fields.append("confidence = ?")
        params.append(1.0)
        fields.append("validated = ?")
        params.append(1)
    if body.validated is not None:
        fields.append("validated = ?")
        params.append(1 if body.validated else 0)
    if not fields:
        raise HTTPException(status_code=400, detail="Nothing to update")
    params.extend([mapping_id])
    execute_db(
        f"UPDATE imp_column_mappings SET {', '.join(fields)} WHERE id = ?",
        tuple(params),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, before_json, after_json)
        VALUES (?, 'user', 'mapping', ?, 'update', ?, ?)
        """,
        (
            session_id,
            str(mapping_id),
            json.dumps({"target_field": row["target_field"], "validated": bool(row["validated"])}),
            json.dumps({"target_field": body.target_field, "validated": body.validated}),
        ),
    )
    _touch_session(session_id)
    return _mapping_response(session_id)


@router.post("/{session_id}/column-mappings/validate-all")
def validate_all_mappings(session_id: str):
    """Mark every mapping as user-validated (after user reviewed them all)."""
    _session_or_404(session_id)
    execute_db(
        "UPDATE imp_column_mappings SET validated = 1 WHERE session_id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action)
        VALUES (?, 'user', 'mapping', 'validate_all')
        """,
        (session_id,),
    )
    _touch_session(session_id)
    return _mapping_response(session_id)


# ─── Supplier resolution ──────────────────────────────────────────────

def _fuzzy_supplier_matches(name: str, top_n: int = 5) -> list:
    """Top-N existing suppliers by simple similarity to `name`."""
    from difflib import SequenceMatcher
    if not name:
        return []
    target = _normalize(name)
    rows = query_db("SELECT id, nom FROM fournisseurs ORDER BY nom")
    scored = []
    for r in rows:
        n = _normalize(r["nom"])
        if not n:
            continue
        score = SequenceMatcher(None, target, n).ratio()
        if target == n:
            score = 1.0
        elif target in n or n in target:
            score = max(score, 0.85)
        scored.append({"id": r["id"], "nom": r["nom"], "confidence": round(score, 3)})
    scored.sort(key=lambda x: -x["confidence"])
    return scored[:top_n]


@router.get("/{session_id}/supplier-resolution")
def get_supplier_resolution(session_id: str):
    sess = _session_or_404(session_id)
    detected = sess.get("fournisseur_detected_name") or ""
    matches = _fuzzy_supplier_matches(detected)
    selected = None
    if sess.get("fournisseur_id"):
        selected = query_db(
            "SELECT * FROM fournisseurs WHERE id = ?",
            (sess["fournisseur_id"],),
            one=True,
        )
    all_suppliers = query_db("SELECT id, nom FROM fournisseurs ORDER BY nom")
    return {
        "session": _hydrate_session(sess),
        "detected_name": detected,
        "matches": matches,
        "selected_supplier": selected,
        "all_suppliers": all_suppliers,
    }


class ResolveSupplierBody(BaseModel):
    action: str  # 'use_existing' | 'create_new'
    supplier_id: Optional[int] = None
    nom: Optional[str] = None
    contact: Optional[str] = ""
    telephone: Optional[str] = ""
    email: Optional[str] = ""
    adresse: Optional[str] = ""
    notes: Optional[str] = ""


@router.post("/{session_id}/resolve-supplier")
def resolve_supplier(session_id: str, body: ResolveSupplierBody):
    sess = _session_or_404(session_id)
    if sess["state"] not in (
        "UPLOADED", "SCANNED", "MAPPED", "SUPPLIER_RESOLVED",
    ):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot resolve supplier in state {sess['state']}",
        )

    fournisseur_id: Optional[int] = None
    resolution: str
    created = False

    if body.action == "use_existing":
        if not body.supplier_id:
            raise HTTPException(status_code=400, detail="supplier_id is required for use_existing")
        existing = query_db(
            "SELECT id, nom FROM fournisseurs WHERE id = ?",
            (body.supplier_id,),
            one=True,
        )
        if not existing:
            raise HTTPException(status_code=404, detail="Supplier not found")
        fournisseur_id = existing["id"]
        resolution = "existing"

    elif body.action == "create_new":
        nom = (body.nom or sess.get("fournisseur_detected_name") or "").strip()
        if not nom:
            raise HTTPException(status_code=400, detail="Supplier name is required")
        # Avoid duplicates by name (case-insensitive)
        clash = query_db(
            "SELECT id FROM fournisseurs WHERE LOWER(nom) = LOWER(?)",
            (nom,),
            one=True,
        )
        if clash:
            raise HTTPException(
                status_code=409,
                detail=f"Un fournisseur nommé '{nom}' existe déjà (id={clash['id']})",
            )
        fournisseur_id = execute_db(
            """
            INSERT INTO fournisseurs (nom, contact, telephone, email, adresse, notes)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                nom,
                body.contact or "",
                body.telephone or "",
                body.email or "",
                body.adresse or "",
                body.notes or "",
            ),
        )
        resolution = "new"
        created = True

    else:
        raise HTTPException(status_code=400, detail=f"Unknown action: {body.action}")

    execute_db(
        """
        UPDATE imp_sessions
        SET fournisseur_id = ?,
            fournisseur_resolution = ?,
            state = 'SUPPLIER_RESOLVED',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        """,
        (fournisseur_id, resolution, session_id),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'supplier', ?, 'resolve', ?)
        """,
        (
            session_id,
            str(fournisseur_id),
            json.dumps(
                {
                    "action": body.action,
                    "supplier_id": fournisseur_id,
                    "resolution": resolution,
                    "created": created,
                },
                ensure_ascii=False,
            ),
        ),
    )
    return get_supplier_resolution(session_id)


# ─── Categories ───────────────────────────────────────────────────────

def _category_response(session_id: str) -> dict:
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    rows = query_db(
        """
        SELECT * FROM imp_category_proposals
        WHERE session_id = ?
        ORDER BY id
        """,
        (session_id,),
    )
    out = []
    for r in rows:
        try:
            similar = json.loads(r["similar_existing_json"]) if r.get("similar_existing_json") else []
        except Exception:
            similar = []
        try:
            payload = json.loads(r["user_decision_payload_json"]) if r.get("user_decision_payload_json") else None
        except Exception:
            payload = None
        out.append({
            "id": r["id"],
            "source_label": r["source_label"],
            "count": (payload or {}).get("count") if payload else None,
            "proposed_action": r["proposed_action"],
            "target_univers_id": r["target_univers_id"],
            "target_famille_id": r["target_famille_id"],
            "target_sous_famille_id": r["target_sous_famille_id"],
            "proposed_univers_name": r["proposed_univers_name"],
            "proposed_famille_name": r["proposed_famille_name"],
            "proposed_sous_famille_name": r["proposed_sous_famille_name"],
            "similar_existing": similar,
            "confidence": r["confidence"] or 0.0,
            "ai_reasoning": r["ai_reasoning"] or "",
            "user_decision": r["user_decision"],
            "user_decision_payload": payload,
            "decided_at": r["decided_at"],
        })

    stats = {
        "total": len(out),
        "use_existing": sum(1 for p in out if p["proposed_action"] == "use_existing"),
        "ambiguous": sum(1 for p in out if p["proposed_action"] == "ambiguous"),
        "create": sum(1 for p in out if p["proposed_action"] == "create"),
        "decided": sum(1 for p in out if p["user_decision"]),
    }
    return {
        "session": _hydrate_session(sess),
        "proposals": out,
        "stats": stats,
        "tree": [
            {
                "univers_id": r["univers_id"],
                "univers_nom": r["univers_nom"],
                "familles": json.loads(r["familles"]) if r["familles"] else [],
            }
            for r in query_db(
                """
                SELECT u.id AS univers_id, u.nom AS univers_nom,
                       (
                         SELECT json_group_array(json_object(
                           'famille_id', f.id,
                           'famille_nom', f.nom,
                           'sous_familles', (
                             SELECT json_group_array(json_object('id', sf.id, 'nom', sf.nom))
                             FROM sous_familles sf WHERE sf.famille_id = f.id
                           )
                         ))
                         FROM familles f WHERE f.univers_id = u.id
                       ) AS familles
                FROM univers u ORDER BY u.ordre
                """
            )
        ],
    }


@router.post("/{session_id}/analyze-categories")
def run_analyze_categories(session_id: str):
    sess = _session_or_404(session_id)
    if sess["state"] not in (
        "SUPPLIER_RESOLVED", "CATEGORIES_PROPOSED", "CATEGORIES_VALIDATED",
    ):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot analyze categories in state {sess['state']}",
        )
    sources = extract_source_categories(sess)
    tree = load_tree()
    proposals = propose_categories(sources, tree)

    active_sheet_name = sess.get("active_sheet")
    execute_db(
        "DELETE FROM imp_category_proposals WHERE session_id = ? "
        "AND (source_sheet = ? OR (source_sheet IS NULL AND ? = ?))",
        (session_id, active_sheet_name, active_sheet_name, active_sheet_name),
    )
    for p in proposals:
        execute_db(
            """
            INSERT INTO imp_category_proposals
              (session_id, source_sheet, source_label, proposed_action,
               target_univers_id, target_famille_id, target_sous_famille_id,
               proposed_univers_name, proposed_famille_name, proposed_sous_famille_name,
               similar_existing_json, confidence, ai_reasoning,
               user_decision_payload_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                active_sheet_name,
                p["source_label"],
                p["proposed_action"],
                p["target_univers_id"],
                p["target_famille_id"],
                p["target_sous_famille_id"],
                p["proposed_univers_name"],
                p["proposed_famille_name"],
                p["proposed_sous_famille_name"],
                json.dumps(p["similar_existing_json"], ensure_ascii=False),
                p["confidence"],
                p["ai_reasoning"],
                json.dumps({"count": p.get("count", 0)}, ensure_ascii=False),
            ),
        )

    execute_db(
        "UPDATE imp_sessions SET state = 'CATEGORIES_PROPOSED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'categories', 'analyze', ?)
        """,
        (
            session_id,
            json.dumps(
                {
                    "n_sources": len(sources),
                    "n_use_existing": sum(1 for p in proposals if p["proposed_action"] == "use_existing"),
                    "n_ambiguous": sum(1 for p in proposals if p["proposed_action"] == "ambiguous"),
                    "n_create": sum(1 for p in proposals if p["proposed_action"] == "create"),
                },
                ensure_ascii=False,
            ),
        ),
    )
    return _category_response(session_id)


@router.get("/{session_id}/category-proposals")
def get_category_proposals(session_id: str):
    _session_or_404(session_id)
    return _category_response(session_id)


class CategoryDecisionBody(BaseModel):
    decision: str  # 'use_existing' | 'create' | 'skip'
    sous_famille_id: Optional[int] = None       # for use_existing
    new_sous_famille_name: Optional[str] = None  # for create
    new_famille_id: Optional[int] = None         # for create (existing parent)
    new_famille_name: Optional[str] = None       # for create (new parent name)
    new_univers_id: Optional[int] = None         # for create


@router.put("/{session_id}/category-proposals/{proposal_id}")
def update_category_decision(session_id: str, proposal_id: int, body: CategoryDecisionBody):
    _session_or_404(session_id)
    row = query_db(
        "SELECT * FROM imp_category_proposals WHERE id = ? AND session_id = ?",
        (proposal_id, session_id),
        one=True,
    )
    if not row:
        raise HTTPException(status_code=404, detail="Proposal not found")
    if body.decision not in ("use_existing", "create", "skip"):
        raise HTTPException(status_code=400, detail=f"Unknown decision: {body.decision}")

    payload: dict = {"decision": body.decision}

    if body.decision == "use_existing":
        if not body.sous_famille_id:
            raise HTTPException(status_code=400, detail="sous_famille_id is required")
        sf = query_db(
            """
            SELECT sf.id AS sf_id, sf.nom AS sf_nom,
                   f.id AS f_id, f.nom AS f_nom,
                   u.id AS u_id, u.nom AS u_nom
            FROM sous_familles sf
            JOIN familles f ON sf.famille_id = f.id
            JOIN univers u  ON f.univers_id  = u.id
            WHERE sf.id = ?
            """,
            (body.sous_famille_id,),
            one=True,
        )
        if not sf:
            raise HTTPException(status_code=404, detail="sous_famille not found")
        payload.update({
            "sous_famille_id": sf["sf_id"],
            "sous_famille_nom": sf["sf_nom"],
            "famille_id": sf["f_id"],
            "famille_nom": sf["f_nom"],
            "univers_id": sf["u_id"],
            "univers_nom": sf["u_nom"],
        })
    elif body.decision == "create":
        name = (body.new_sous_famille_name or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="new_sous_famille_name is required")
        if body.new_famille_id:
            f = query_db(
                "SELECT f.id AS f_id, f.nom AS f_nom, u.id AS u_id, u.nom AS u_nom "
                "FROM familles f JOIN univers u ON f.univers_id = u.id WHERE f.id = ?",
                (body.new_famille_id,),
                one=True,
            )
            if not f:
                raise HTTPException(status_code=404, detail="famille not found")
            payload.update({
                "new_sous_famille_name": name,
                "famille_id": f["f_id"],
                "famille_nom": f["f_nom"],
                "univers_id": f["u_id"],
                "univers_nom": f["u_nom"],
            })
        else:
            if not body.new_univers_id or not body.new_famille_name:
                raise HTTPException(
                    status_code=400,
                    detail="new_famille_id, or (new_univers_id + new_famille_name), is required",
                )
            u = query_db("SELECT id, nom FROM univers WHERE id = ?", (body.new_univers_id,), one=True)
            if not u:
                raise HTTPException(status_code=404, detail="univers not found")
            payload.update({
                "new_sous_famille_name": name,
                "new_famille_name": body.new_famille_name.strip(),
                "univers_id": u["id"],
                "univers_nom": u["nom"],
            })
    # 'skip' has no extra payload

    execute_db(
        """
        UPDATE imp_category_proposals
        SET user_decision = ?, user_decision_payload_json = ?,
            decided_at = CURRENT_TIMESTAMP
        WHERE id = ?
        """,
        (body.decision, json.dumps(payload, ensure_ascii=False), proposal_id),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'category_proposal', ?, 'decide', ?)
        """,
        (session_id, str(proposal_id), json.dumps(payload, ensure_ascii=False)),
    )
    _touch_session(session_id)
    return _category_response(session_id)


@router.post("/{session_id}/validate-categories")
def validate_categories(session_id: str):
    _session_or_404(session_id)
    pending = query_db(
        """
        SELECT COUNT(*) AS c FROM imp_category_proposals
        WHERE session_id = ? AND user_decision IS NULL
        """,
        (session_id,),
        one=True,
    )
    if pending and pending["c"] > 0:
        raise HTTPException(
            status_code=400,
            detail=f"{pending['c']} catégorie(s) sans décision — décidez ou ignorez avant de valider",
        )
    execute_db(
        "UPDATE imp_sessions SET state = 'CATEGORIES_VALIDATED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action)
        VALUES (?, 'user', 'categories', 'validate')
        """,
        (session_id,),
    )
    return _category_response(session_id)


# ─── Products staging ─────────────────────────────────────────────────

PRODUCT_STATUSES = {"new", "update", "conflict", "incomplete", "ignored", "validated"}


def _staging_summary(session_id: str) -> dict:
    rows = query_db(
        """
        SELECT status, COUNT(*) AS c FROM imp_staging_products
        WHERE session_id = ? GROUP BY status
        """,
        (session_id,),
    )
    counts = {s: 0 for s in PRODUCT_STATUSES}
    for r in rows:
        if r["status"] in counts:
            counts[r["status"]] = r["c"]
    counts["total"] = sum(counts[s] for s in PRODUCT_STATUSES)
    return counts


def _staging_row_to_dict(r: dict) -> dict:
    try:
        errors = json.loads(r["errors_json"]) if r.get("errors_json") else []
    except Exception:
        errors = []
    try:
        warnings = json.loads(r["warnings_json"]) if r.get("warnings_json") else []
    except Exception:
        warnings = []
    extra_fields = {}
    if "extra_fields" in r.keys() and r["extra_fields"]:
        try:
            parsed = json.loads(r["extra_fields"])
            if isinstance(parsed, dict):
                extra_fields = parsed
        except Exception:
            extra_fields = {}
    return {
        "id": r["id"],
        "source_sheet": r["source_sheet"] if "source_sheet" in r.keys() else None,
        "extra_fields": extra_fields,
        "reference": r["reference"],
        "designation": r["designation"],
        "tarif": r["tarif"],
        "prix_vente": r["prix_vente"],
        "reduction": r["reduction"],
        "prix_remise": r["prix_remise"],
        "uq_prix": r["uq_prix"],
        "unite_prix": r["unite_prix"],
        "min_commande": r["min_commande"],
        "ean": r["ean"],
        "conditionnement": r["conditionnement"],
        "notes": r["notes"],
        "source_categorie": r["source_categorie"],
        "proposed_sous_famille_id": r["proposed_sous_famille_id"],
        "match_product_id": r["match_product_id"],
        "status": r["status"],
        "confidence": r["confidence"] or 0.0,
        "ai_reasoning": r["ai_reasoning"],
        "errors": errors,
        "warnings": warnings,
    }


@router.post("/{session_id}/structure-products")
def run_structure_products(session_id: str):
    sess = _session_or_404(session_id)
    if sess["state"] not in (
        "CATEGORIES_VALIDATED", "PRODUCTS_STAGED", "CONFLICTS_RESOLVED",
    ):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot structure products in state {sess['state']}",
        )

    try:
        result = structure_products(sess)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except FileNotFoundError as e:
        raise HTTPException(status_code=410, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Structuration failed: {e}")

    # Replace prior staging FOR THIS SHEET ONLY — keeps products from other
    # sheets intact when running the multi-sheet pilot.
    active_sheet_name = sess.get("active_sheet")
    execute_db(
        "DELETE FROM imp_staging_products WHERE session_id = ? "
        "AND (source_sheet = ? OR (source_sheet IS NULL AND ? = ?))",
        (session_id, active_sheet_name, active_sheet_name, active_sheet_name),
    )
    for sp in result["staged"]:
        d = staging_product_to_dict(sp)
        execute_db(
            """
            INSERT INTO imp_staging_products
              (session_id, source_sheet, reference, designation, tarif, prix_vente, reduction,
               prix_remise, uq_prix, unite_prix, min_commande, ean, conditionnement,
               notes, source_categorie, proposed_sous_famille_id, match_product_id,
               status, confidence, ai_reasoning, errors_json, warnings_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id, active_sheet_name,
                d["reference"], d["designation"], d["tarif"], d["prix_vente"],
                d["reduction"], d["prix_remise"], d["uq_prix"], d["unite_prix"],
                d["min_commande"], d["ean"], d["conditionnement"], d["notes"],
                d["source_categorie"], d["proposed_sous_famille_id"], d["match_product_id"],
                d["status"], d["confidence"], d["ai_reasoning"],
                d["errors_json"], d["warnings_json"],
            ),
        )

    execute_db(
        "UPDATE imp_sessions SET state = 'PRODUCTS_STAGED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'products', 'structure', ?)
        """,
        (session_id, json.dumps(result["summary"], ensure_ascii=False)),
    )
    return _products_response(session_id, page=1, page_size=50)


def _products_response(
    session_id: str,
    status: Optional[str] = None,
    q: Optional[str] = None,
    sheet: Optional[str] = None,
    page: int = 1,
    page_size: int = 50,
) -> dict:
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")

    where = ["session_id = ?"]
    params: list = [session_id]
    if status and status in PRODUCT_STATUSES:
        where.append("status = ?")
        params.append(status)
    if sheet:
        where.append("source_sheet = ?")
        params.append(sheet)
    if q:
        where.append("(reference LIKE ? OR designation LIKE ? OR ean LIKE ?)")
        like = f"%{q}%"
        params.extend([like, like, like])

    sql_base = " FROM imp_staging_products WHERE " + " AND ".join(where)
    total_row = query_db("SELECT COUNT(*) AS c" + sql_base, tuple(params), one=True)
    total = total_row["c"] if total_row else 0

    page = max(1, page)
    page_size = max(1, min(page_size, 500))
    offset = (page - 1) * page_size
    rows = query_db(
        "SELECT *" + sql_base + " ORDER BY id LIMIT ? OFFSET ?",
        tuple(params) + (page_size, offset),
    )

    return {
        "session": _hydrate_session(sess),
        "summary": _staging_summary(session_id),
        "products": [_staging_row_to_dict(r) for r in rows],
        "page": page,
        "page_size": page_size,
        "total": total,
        "filter": {"status": status, "q": q},
    }


@router.get("/{session_id}/products")
def get_products(
    session_id: str,
    status: Optional[str] = None,
    q: Optional[str] = None,
    sheet: Optional[str] = None,
    page: int = 1,
    page_size: int = 50,
):
    _session_or_404(session_id)
    return _products_response(
        session_id, status=status, q=q, sheet=sheet, page=page, page_size=page_size
    )


# ─── Custom session fields ────────────────────────────────────────────

_FIELD_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}$")
_VALID_FIELD_TYPES = {"text", "number", "integer"}


class CustomFieldCreate(BaseModel):
    field_key: str
    label: str
    field_type: str = "text"


class CustomFieldUpdate(BaseModel):
    label: Optional[str] = None
    field_type: Optional[str] = None
    ordre: Optional[int] = None


def _custom_field_row_to_dict(r: dict) -> dict:
    return {
        "id": r["id"],
        "field_key": r["field_key"],
        "label": r["label"],
        "field_type": r["field_type"] or "text",
        "ordre": r["ordre"] or 0,
        "created_at": r["created_at"],
    }


@router.get("/{session_id}/custom-fields")
def list_custom_fields(session_id: str):
    _session_or_404(session_id)
    rows = query_db(
        """
        SELECT * FROM imp_session_custom_fields
        WHERE session_id = ?
        ORDER BY ordre, id
        """,
        (session_id,),
    )
    return {"fields": [_custom_field_row_to_dict(r) for r in rows]}


@router.post("/{session_id}/custom-fields")
def create_custom_field(session_id: str, body: CustomFieldCreate):
    _session_or_404(session_id)
    key = (body.field_key or "").strip().lower()
    if not _FIELD_KEY_RE.match(key):
        raise HTTPException(
            status_code=400,
            detail="field_key must be snake_case, start with a letter, ≤40 chars",
        )
    if body.field_type not in _VALID_FIELD_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"field_type must be one of {sorted(_VALID_FIELD_TYPES)}",
        )
    label = (body.label or "").strip() or key
    try:
        new_id = execute_db(
            """
            INSERT INTO imp_session_custom_fields
              (session_id, field_key, label, field_type, ordre)
            VALUES (?, ?, ?, ?,
              (SELECT COALESCE(MAX(ordre), -1) + 1
               FROM imp_session_custom_fields WHERE session_id = ?))
            """,
            (session_id, key, label, body.field_type, session_id),
        )
    except Exception as e:
        msg = str(e)
        if "UNIQUE" in msg.upper():
            raise HTTPException(
                status_code=409,
                detail=f"Une colonne « {key} » existe déjà pour cette session",
            )
        raise HTTPException(status_code=500, detail=f"DB error: {msg}")
    row = query_db("SELECT * FROM imp_session_custom_fields WHERE id = ?", (new_id,), one=True)
    _touch_session(session_id)
    return _custom_field_row_to_dict(row)


@router.put("/{session_id}/custom-fields/{field_id}")
def update_custom_field(session_id: str, field_id: int, body: CustomFieldUpdate):
    _session_or_404(session_id)
    existing = query_db(
        "SELECT * FROM imp_session_custom_fields WHERE id = ? AND session_id = ?",
        (field_id, session_id),
        one=True,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Custom field not found")
    sets: list = []
    params: list = []
    if body.label is not None:
        sets.append("label = ?")
        params.append(body.label.strip() or existing["label"])
    if body.field_type is not None:
        if body.field_type not in _VALID_FIELD_TYPES:
            raise HTTPException(status_code=400, detail="Invalid field_type")
        sets.append("field_type = ?")
        params.append(body.field_type)
    if body.ordre is not None:
        sets.append("ordre = ?")
        params.append(body.ordre)
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")
    params.append(field_id)
    execute_db(
        f"UPDATE imp_session_custom_fields SET {', '.join(sets)} WHERE id = ?",
        tuple(params),
    )
    _touch_session(session_id)
    row = query_db("SELECT * FROM imp_session_custom_fields WHERE id = ?", (field_id,), one=True)
    return _custom_field_row_to_dict(row)


@router.delete("/{session_id}/custom-fields/{field_id}")
def delete_custom_field(session_id: str, field_id: int):
    _session_or_404(session_id)
    existing = query_db(
        "SELECT field_key FROM imp_session_custom_fields WHERE id = ? AND session_id = ?",
        (field_id, session_id),
        one=True,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Custom field not found")
    execute_db("DELETE FROM imp_session_custom_fields WHERE id = ?", (field_id,))
    # Remove the field from every staging product's extra_fields JSON
    rows = query_db(
        "SELECT id, extra_fields FROM imp_staging_products "
        "WHERE session_id = ? AND extra_fields IS NOT NULL",
        (session_id,),
    )
    key = existing["field_key"]
    for r in rows:
        try:
            data = json.loads(r["extra_fields"])
        except Exception:
            continue
        if isinstance(data, dict) and key in data:
            del data[key]
            execute_db(
                "UPDATE imp_staging_products SET extra_fields = ? WHERE id = ?",
                (json.dumps(data, ensure_ascii=False) if data else None, r["id"]),
            )
    _touch_session(session_id)
    return {"deleted": True}


@router.get("/{session_id}/products/sheets")
def list_product_sheets(session_id: str):
    """Return distinct source_sheet values with counts (for filter chips)."""
    _session_or_404(session_id)
    rows = query_db(
        """
        SELECT source_sheet AS sheet, COUNT(*) AS n,
               SUM(CASE WHEN status = 'incomplete' THEN 1 ELSE 0 END) AS n_incomplete,
               SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS n_conflict
        FROM imp_staging_products
        WHERE session_id = ?
        GROUP BY source_sheet
        ORDER BY n DESC
        """,
        (session_id,),
    )
    return {
        "sheets": [
            {
                "sheet": r["sheet"],
                "count": r["n"],
                "incomplete": r["n_incomplete"],
                "conflict": r["n_conflict"],
            }
            for r in rows
        ]
    }


class ProductPatchBody(BaseModel):
    reference: Optional[str] = None
    designation: Optional[str] = None
    tarif: Optional[float] = None
    prix_vente: Optional[float] = None
    reduction: Optional[float] = None
    uq_prix: Optional[str] = None
    min_commande: Optional[int] = None
    ean: Optional[str] = None
    conditionnement: Optional[str] = None
    notes: Optional[str] = None
    source_categorie: Optional[str] = None
    proposed_sous_famille_id: Optional[int] = None
    status: Optional[str] = None  # ignored | validated | new | update | conflict
    match_product_id: Optional[int] = None  # set or unset link to existing product
    # Patch-merge a partial dict into the row's extra_fields JSON column.
    extra_fields: Optional[dict] = None


_ALLOWED_PATCH_STATUSES = {"new", "update", "conflict", "incomplete", "ignored", "validated"}


@router.put("/{session_id}/products/{product_id}")
def update_product(session_id: str, product_id: int, body: ProductPatchBody):
    _session_or_404(session_id)
    row = query_db(
        "SELECT * FROM imp_staging_products WHERE id = ? AND session_id = ?",
        (product_id, session_id),
        one=True,
    )
    if not row:
        raise HTTPException(status_code=404, detail="Staging product not found")

    fields: list[str] = []
    params: list = []
    patch = body.model_dump(exclude_unset=True)

    # extra_fields requires a JSON-merge, not a plain SET
    extra_patch = patch.pop("extra_fields", None)
    if extra_patch is not None:
        if not isinstance(extra_patch, dict):
            raise HTTPException(status_code=400, detail="extra_fields must be an object")
        # Validate all keys against this session's declared custom fields
        declared = query_db(
            "SELECT field_key, field_type FROM imp_session_custom_fields WHERE session_id = ?",
            (session_id,),
        )
        allowed_keys = {d["field_key"]: (d["field_type"] or "text") for d in declared}
        unknown = [k for k in extra_patch if k not in allowed_keys]
        if unknown:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown custom field(s): {', '.join(unknown)}",
            )
        # Coerce by declared type
        for k, v in list(extra_patch.items()):
            if v is None or v == "":
                extra_patch[k] = None
                continue
            ftype = allowed_keys[k]
            if ftype == "number":
                try:
                    extra_patch[k] = float(v)
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail=f"{k} must be a number")
            elif ftype == "integer":
                try:
                    extra_patch[k] = int(float(v))
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail=f"{k} must be an integer")
            else:
                extra_patch[k] = str(v)
        # Merge with existing JSON
        try:
            current = json.loads(row["extra_fields"]) if "extra_fields" in row.keys() and row["extra_fields"] else {}
            if not isinstance(current, dict):
                current = {}
        except Exception:
            current = {}
        for k, v in extra_patch.items():
            if v is None:
                current.pop(k, None)
            else:
                current[k] = v
        fields.append("extra_fields = ?")
        params.append(json.dumps(current, ensure_ascii=False) if current else None)

    for key, val in patch.items():
        if key == "status" and val not in _ALLOWED_PATCH_STATUSES:
            raise HTTPException(status_code=400, detail=f"Bad status: {val}")
        fields.append(f"{key} = ?")
        params.append(val)

    # Recompute prix_remise if tarif or reduction was patched
    will_have_tarif = patch.get("tarif", row["tarif"])
    will_have_red = patch.get("reduction", row["reduction"])
    if (("tarif" in patch) or ("reduction" in patch)) and will_have_tarif is not None and will_have_red is not None:
        fields.append("prix_remise = ?")
        params.append(round(will_have_tarif * (1 - will_have_red / 100), 4))

    if not fields:
        raise HTTPException(status_code=400, detail="Nothing to update")

    fields.append("updated_at = CURRENT_TIMESTAMP")
    params.append(product_id)
    execute_db(
        f"UPDATE imp_staging_products SET {', '.join(fields)} WHERE id = ?",
        tuple(params),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'staging_product', ?, 'update', ?)
        """,
        (session_id, str(product_id), json.dumps(patch, ensure_ascii=False, default=str)),
    )
    _touch_session(session_id)
    fresh = query_db("SELECT * FROM imp_staging_products WHERE id = ?", (product_id,), one=True)
    return _staging_row_to_dict(fresh)


class BulkProductBody(BaseModel):
    ids: list[int]
    action: str  # 'ignore' | 'validate' | 'unignore' | 'mark_new'


@router.post("/{session_id}/products/bulk")
def bulk_update_products(session_id: str, body: BulkProductBody):
    _session_or_404(session_id)
    if not body.ids:
        raise HTTPException(status_code=400, detail="ids is empty")
    if body.action == "ignore":
        new_status = "ignored"
    elif body.action == "validate":
        new_status = "validated"
    elif body.action == "unignore":
        new_status = "new"
    elif body.action == "mark_new":
        new_status = "new"
    else:
        raise HTTPException(status_code=400, detail=f"Unknown action: {body.action}")

    placeholders = ",".join(["?"] * len(body.ids))
    execute_db(
        f"UPDATE imp_staging_products SET status = ?, updated_at = CURRENT_TIMESTAMP "
        f"WHERE session_id = ? AND id IN ({placeholders})",
        (new_status, session_id, *body.ids),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'user', 'staging_product', 'bulk_update', ?)
        """,
        (session_id, json.dumps({"ids": body.ids, "action": body.action, "new_status": new_status})),
    )
    _touch_session(session_id)
    return _products_response(session_id, page=1, page_size=50)


@router.post("/{session_id}/validate-products")
def validate_products(session_id: str):
    _session_or_404(session_id)
    summary = _staging_summary(session_id)
    if summary["total"] == 0:
        raise HTTPException(status_code=400, detail="No staged products to validate")
    if summary["incomplete"] > 0:
        raise HTTPException(
            status_code=400,
            detail=f"{summary['incomplete']} produit(s) incomplet(s) — corrigez ou ignorez avant de valider",
        )
    if summary["conflict"] > 0:
        raise HTTPException(
            status_code=400,
            detail=f"{summary['conflict']} conflit(s) non résolu(s)",
        )
    execute_db(
        "UPDATE imp_sessions SET state = 'PRODUCTS_VALIDATED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'user', 'products', 'validate', ?)
        """,
        (session_id, json.dumps(summary, ensure_ascii=False)),
    )
    return _products_response(session_id, page=1, page_size=50)


# ─── AI Copilot ───────────────────────────────────────────────────────

def _ai_context(session_id: str, target_sheet: Optional[str] = None) -> dict:
    """Build a rich context blob so the AI can actually reason about the
    file's contents — not just the session state.

    If `target_sheet` is provided, product samples + category sources are
    scoped to that sheet so the agent answers questions about it
    specifically (not the whole file).
    """
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess:
        return {}
    summary = _staging_summary(session_id)

    # Supplier
    fournisseur = None
    if sess.get("fournisseur_id"):
        fournisseur = query_db(
            "SELECT id, nom FROM fournisseurs WHERE id = ?",
            (sess["fournisseur_id"],),
            one=True,
        )

    # File + active sheet + complete sheets overview
    file_info = None
    sheet_info = None
    all_sheets: list = []
    if sess.get("file_id"):
        f = query_db("SELECT original_name, size FROM imp_files WHERE id = ?", (sess["file_id"],), one=True)
        if f:
            file_info = {"name": f["original_name"], "size": f["size"]}
        if sess.get("active_sheet"):
            sh = query_db(
                "SELECT name, header_row, n_columns, n_rows FROM imp_sheets WHERE file_id = ? AND name = ?",
                (sess["file_id"], sess["active_sheet"]),
                one=True,
            )
            if sh:
                sheet_info = dict(sh)
        # Full list of scanned sheets (so the agent knows the file globally)
        sheet_rows = query_db(
            """
            SELECT name, header_row, n_rows, n_columns FROM imp_sheets
            WHERE file_id = ? ORDER BY id
            """,
            (sess["file_id"],),
        )
        all_sheets = [dict(r) for r in sheet_rows]

    # Per-sheet staging counts (multi-sheet view)
    sheet_counts_rows = query_db(
        """
        SELECT source_sheet,
               COUNT(*) AS total,
               SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS n_new,
               SUM(CASE WHEN status = 'update' THEN 1 ELSE 0 END) AS n_update,
               SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS n_conflict,
               SUM(CASE WHEN status = 'incomplete' THEN 1 ELSE 0 END) AS n_incomplete
        FROM imp_staging_products
        WHERE session_id = ?
        GROUP BY source_sheet
        ORDER BY total DESC
        """,
        (session_id,),
    )
    per_sheet_counts = [dict(r) for r in sheet_counts_rows]

    # Column mappings (target_field -> label)
    mappings_rows = query_db(
        """
        SELECT excel_column_label, target_field, confidence
        FROM imp_column_mappings
        WHERE session_id = ? AND target_field != 'ignorer'
        ORDER BY excel_column_index
        """,
        (session_id,),
    )
    mappings = [
        {"label": m["excel_column_label"], "field": m["target_field"], "confidence": m["confidence"]}
        for m in mappings_rows
    ]

    # Counts
    products_without_price = query_db(
        "SELECT COUNT(*) AS c FROM imp_staging_products WHERE session_id = ? AND tarif IS NULL",
        (session_id,),
        one=True,
    )

    # Product samples per status — small but representative.
    # When a target_sheet is given, scope to that sheet only.
    def _sample(status: str, n: int = 8) -> list:
        if target_sheet:
            rows = query_db(
                """
                SELECT reference, designation, tarif, prix_remise, ean, source_categorie,
                       match_product_id, errors_json, warnings_json
                FROM imp_staging_products
                WHERE session_id = ? AND status = ? AND source_sheet = ?
                ORDER BY id LIMIT ?
                """,
                (session_id, status, target_sheet, n),
            )
        else:
            rows = query_db(
                """
                SELECT reference, designation, tarif, prix_remise, ean, source_categorie,
                       match_product_id, errors_json, warnings_json
                FROM imp_staging_products
                WHERE session_id = ? AND status = ?
                ORDER BY id LIMIT ?
                """,
                (session_id, status, n),
            )
        out = []
        for r in rows:
            try:
                errs = json.loads(r["errors_json"]) if r["errors_json"] else []
            except Exception:
                errs = []
            out.append({
                "ref": r["reference"],
                "designation": r["designation"],
                "tarif": r["tarif"],
                "ean": r["ean"],
                "categorie_source": r["source_categorie"],
                "errors": errs,
            })
        return out

    samples = {
        "incomplete": _sample("incomplete", 10),
        "conflict": _sample("conflict", 6),
        "new": _sample("new", 6),
        "update": _sample("update", 4),
    }

    # Source categories (distinct values seen in staging) — scoped per sheet
    if target_sheet:
        cat_rows = query_db(
            """
            SELECT source_categorie AS label, COUNT(*) AS c
            FROM imp_staging_products
            WHERE session_id = ? AND source_categorie IS NOT NULL
              AND source_sheet = ?
            GROUP BY source_categorie ORDER BY c DESC LIMIT 20
            """,
            (session_id, target_sheet),
        )
    else:
        cat_rows = query_db(
            """
            SELECT source_categorie AS label, COUNT(*) AS c
            FROM imp_staging_products
            WHERE session_id = ? AND source_categorie IS NOT NULL
            GROUP BY source_categorie ORDER BY c DESC LIMIT 20
            """,
            (session_id,),
        )
    source_categories = [{"label": r["label"], "count": r["c"]} for r in cat_rows]

    # Existing tree (light)
    tree_rows = query_db(
        """
        SELECT u.nom AS univers, f.nom AS famille, sf.nom AS sous_famille
        FROM sous_familles sf
        JOIN familles f ON sf.famille_id = f.id
        JOIN univers u ON f.univers_id = u.id
        ORDER BY u.ordre LIMIT 80
        """
    )
    tree = [f"{r['univers']} > {r['famille']} > {r['sous_famille']}" for r in tree_rows]

    return {
        "state": sess["state"],
        "fournisseur": fournisseur,
        "file": file_info,
        "active_sheet": sheet_info,
        "all_sheets": all_sheets,
        "per_sheet_counts": per_sheet_counts,
        # Sheet the agent is **focused on** for this turn (set via API param).
        # Distinct from active_sheet, which is the wizard's overall step.
        "focused_sheet": target_sheet,
        "column_mappings": mappings,
        "products_total": summary.get("total", 0),
        "products_new": summary.get("new", 0),
        "products_update": summary.get("update", 0),
        "products_conflict": summary.get("conflict", 0),
        "products_incomplete": summary.get("incomplete", 0),
        "products_ignored": summary.get("ignored", 0),
        "products_validated": summary.get("validated", 0),
        "products_without_price": products_without_price["c"] if products_without_price else 0,
        "product_samples": samples,
        "source_categories": source_categories,
        "existing_categories_tree": tree,
    }


def _persist_ai_action(session_id: str, action: dict, user_message: Optional[str] = None) -> int:
    """Persist a proposed action into imp_ai_actions."""
    return execute_db(
        """
        INSERT INTO imp_ai_actions
          (session_id, user_message, action_type, action_payload_json,
           status, impact_count, risk_level, confidence, preview_json)
        VALUES (?, ?, ?, ?, 'proposed', ?, ?, ?, ?)
        """,
        (
            session_id,
            user_message,
            action["type"],
            json.dumps(action, ensure_ascii=False),
            action.get("preview", {}).get("impact_count", 0),
            action.get("risk_level", "low"),
            action.get("confidence", 0.8),
            json.dumps(action.get("preview", {}), ensure_ascii=False),
        ),
    )


def _ai_action_row_to_dict(r: dict) -> dict:
    try:
        action = json.loads(r["action_payload_json"]) if r["action_payload_json"] else {}
    except Exception:
        action = {}
    try:
        preview = json.loads(r["preview_json"]) if r["preview_json"] else {}
    except Exception:
        preview = {}
    return {
        "id": r["id"],
        "session_id": r["session_id"],
        "user_message": r["user_message"],
        "action": action,
        "status": r["status"],
        "impact_count": r["impact_count"] or 0,
        "risk_level": r["risk_level"] or "low",
        "confidence": r["confidence"] or 0.0,
        "preview": preview,
        "created_at": r["created_at"],
        "decided_at": r["decided_at"],
    }


class AIChatBody(BaseModel):
    message: str
    sheet: Optional[str] = None  # focus the agent on a specific sheet


def _load_chat_history(session_id: str, limit: int = 30) -> list:
    """Load the most recent N messages (oldest first) for context."""
    rows = query_db(
        """
        SELECT role, content FROM imp_ai_messages
        WHERE session_id = ? AND role IN ('user', 'assistant')
        ORDER BY id DESC LIMIT ?
        """,
        (session_id, limit),
    )
    return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]


def _persist_chat_message(
    session_id: str,
    role: str,
    content: str,
    action_ids: Optional[list] = None,
) -> int:
    return execute_db(
        """
        INSERT INTO imp_ai_messages (session_id, role, content, actions_json)
        VALUES (?, ?, ?, ?)
        """,
        (
            session_id,
            role,
            content,
            json.dumps(action_ids) if action_ids else None,
        ),
    )


def _ai_message_row_to_dict(r: dict) -> dict:
    try:
        action_ids = json.loads(r["actions_json"]) if r.get("actions_json") else []
    except Exception:
        action_ids = []
    actions: list = []
    if action_ids:
        placeholders = ",".join(["?"] * len(action_ids))
        action_rows = query_db(
            f"SELECT * FROM imp_ai_actions WHERE id IN ({placeholders})",
            tuple(action_ids),
        )
        actions = [_ai_action_row_to_dict(ar) for ar in action_rows]
    return {
        "id": r["id"],
        "role": r["role"],
        "content": r["content"],
        "created_at": r["created_at"],
        "actions": actions,
    }


@router.get("/{session_id}/ai/messages")
def get_ai_messages(session_id: str):
    _session_or_404(session_id)
    rows = query_db(
        "SELECT * FROM imp_ai_messages WHERE session_id = ? ORDER BY id",
        (session_id,),
    )
    return {
        "messages": [_ai_message_row_to_dict(r) for r in rows],
        "live": ai_service.is_live(),
        "provider": ai_service.get_provider(),
    }


def _auto_resolve_supplier(session_id: str) -> dict:
    """If no supplier is linked, link to the best fuzzy match (>=0.85) or
    create a new one from the detected name. Returns {action, supplier_id}."""
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess:
        return {"action": "skip", "supplier_id": None}
    if sess.get("fournisseur_id"):
        return {"action": "already", "supplier_id": sess["fournisseur_id"]}
    detected = sess.get("fournisseur_detected_name") or ""
    matches = _fuzzy_supplier_matches(detected, top_n=3)
    if matches and matches[0]["confidence"] >= 0.85:
        chosen = matches[0]
        execute_db(
            """
            UPDATE imp_sessions
            SET fournisseur_id = ?, fournisseur_resolution = 'existing',
                state = 'SUPPLIER_RESOLVED', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (chosen["id"], session_id),
        )
        return {"action": "linked_existing", "supplier_id": chosen["id"]}
    if not detected:
        return {"action": "skip", "supplier_id": None}
    new_id = execute_db(
        "INSERT INTO fournisseurs (nom, notes) VALUES (?, ?)",
        (detected, "Créé automatiquement par l'agent IA"),
    )
    execute_db(
        """
        UPDATE imp_sessions
        SET fournisseur_id = ?, fournisseur_resolution = 'new',
            state = 'SUPPLIER_RESOLVED', updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        """,
        (new_id, session_id),
    )
    return {"action": "created", "supplier_id": new_id}


def _auto_decide_categories(session_id: str) -> dict:
    """Auto-decide every category proposal: use_existing if confidence>=0.85,
    else create a new sub-family using the closest existing famille parent.
    Returns counts."""
    rows = query_db(
        "SELECT * FROM imp_category_proposals WHERE session_id = ?",
        (session_id,),
    )
    use_existing = 0
    created = 0
    for r in rows:
        if r["user_decision"]:
            continue
        if (r["confidence"] or 0) >= 0.85 and r["target_sous_famille_id"]:
            payload = {
                "decision": "use_existing",
                "sous_famille_id": r["target_sous_famille_id"],
                "sous_famille_nom": r["proposed_sous_famille_name"],
                "famille_id": r["target_famille_id"],
                "famille_nom": r["proposed_famille_name"],
                "univers_id": r["target_univers_id"],
                "univers_nom": r["proposed_univers_name"],
            }
            execute_db(
                """
                UPDATE imp_category_proposals
                SET user_decision = 'use_existing',
                    user_decision_payload_json = ?, decided_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (json.dumps(payload, ensure_ascii=False), r["id"]),
            )
            use_existing += 1
        else:
            # Create — pick parent: target_famille_id from suggestion if any,
            # else the first famille of any existing univers.
            famille_id = r["target_famille_id"]
            univers_id = r["target_univers_id"]
            if not famille_id:
                fallback = query_db(
                    "SELECT f.id, f.univers_id FROM familles f LIMIT 1",
                    one=True,
                )
                if fallback:
                    famille_id = fallback["id"]
                    univers_id = fallback["univers_id"]
            if not famille_id:
                continue  # no taxonomy at all — skip
            payload = {
                "decision": "create",
                "new_sous_famille_name": r["proposed_sous_famille_name"] or r["source_label"],
                "famille_id": famille_id,
                "famille_nom": r["proposed_famille_name"],
                "univers_id": univers_id,
                "univers_nom": r["proposed_univers_name"],
            }
            execute_db(
                """
                UPDATE imp_category_proposals
                SET user_decision = 'create',
                    user_decision_payload_json = ?, decided_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (json.dumps(payload, ensure_ascii=False), r["id"]),
            )
            created += 1
    # Transition state if any decision was made
    execute_db(
        "UPDATE imp_sessions SET state = 'CATEGORIES_VALIDATED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    return {"use_existing": use_existing, "created": created}


def _process_one_sheet(session_id: str, sheet_name: str) -> dict:
    """Process a single sheet through map → categorize → decide → structure.
    Assumes scan + supplier are already done at the session level."""
    steps: list = []
    errors: list = []
    # Switch active sheet (idempotent)
    execute_db(
        "UPDATE imp_sessions SET active_sheet = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (sheet_name, session_id),
    )
    # Reset state to MAPPED so we can re-run the pipeline for this sheet.
    # We bump it manually; the route handlers gate on state strictly.
    execute_db(
        "UPDATE imp_sessions SET state = 'SCANNED' WHERE id = ?",
        (session_id,),
    )
    # 1) Auto-map columns for THIS sheet
    try:
        run_auto_map(session_id)
        steps.append({"step": "map", "status": "ok"})
    except HTTPException as e:
        errors.append({"step": "map", "error": e.detail})
        return {"steps": steps, "errors": errors}

    # We need to be in a state that analyze_categories accepts:
    # 'SUPPLIER_RESOLVED', 'CATEGORIES_PROPOSED', 'CATEGORIES_VALIDATED'
    sess = query_db("SELECT state, fournisseur_id FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess.get("fournisseur_id"):
        # If fournisseur isn't set yet, auto-resolve once (session-level)
        _auto_resolve_supplier(session_id)
    execute_db(
        "UPDATE imp_sessions SET state = 'SUPPLIER_RESOLVED' WHERE id = ?",
        (session_id,),
    )

    # 2) Analyze categories for THIS sheet
    try:
        run_analyze_categories(session_id)
        steps.append({"step": "categorize", "status": "ok"})
    except HTTPException as e:
        errors.append({"step": "categorize", "error": e.detail})

    # 3) Auto-decide categories for THIS sheet
    try:
        counts = _auto_decide_categories(session_id)
        steps.append({"step": "decide", "status": "ok", **counts})
    except Exception as e:
        errors.append({"step": "decide", "error": str(e)})

    # 4) Structure products for THIS sheet
    try:
        run_structure_products(session_id)
        steps.append({"step": "structure", "status": "ok"})
    except HTTPException as e:
        errors.append({"step": "structure", "error": e.detail})

    return {"steps": steps, "errors": errors}


@router.post("/{session_id}/ai/multi-sheet-pilot")
def run_multi_sheet_pilot(session_id: str):
    """Process EVERY sheet of the file: scan once, then loop through each
    sheet running map + categorize + structure. The session ends in
    PRODUCTS_STAGED with products from all sheets accumulated, each tagged
    with its source_sheet."""
    sess = _session_or_404(session_id)
    if not sess.get("file_id"):
        raise HTTPException(status_code=400, detail="No file uploaded yet")

    overall_steps: list = []

    # 0) Scan if not done
    if sess["state"] == "UPLOADED":
        try:
            run_scan(session_id)
            overall_steps.append({"step": "scan", "status": "ok"})
        except HTTPException as e:
            overall_steps.append({"step": "scan", "status": "fail", "error": e.detail})
            return {"session": _hydrate_session(sess), "steps": overall_steps,
                    "per_sheet": [], "staging_summary": {}}

    # Wipe any prior multi-sheet staging to start fresh
    execute_db("DELETE FROM imp_staging_products WHERE session_id = ?", (session_id,))
    execute_db("DELETE FROM imp_category_proposals WHERE session_id = ?", (session_id,))

    # Resolve supplier ONCE at session level if needed
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    if not sess.get("fournisseur_id"):
        _auto_resolve_supplier(session_id)
        overall_steps.append({"step": "supplier", "status": "ok"})

    # Get the list of sheets to process (only those with a header row + data)
    file_id = sess["file_id"]
    sheet_rows = query_db(
        """
        SELECT name, header_row, n_rows FROM imp_sheets
        WHERE file_id = ? AND header_row IS NOT NULL AND n_rows > 0
        ORDER BY id
        """,
        (file_id,),
    )

    per_sheet: list = []
    for sh in sheet_rows:
        result = _process_one_sheet(session_id, sh["name"])
        per_sheet.append({
            "sheet": sh["name"],
            "n_rows": sh["n_rows"],
            "steps": result["steps"],
            "errors": result["errors"],
        })

    # Final state: PRODUCTS_STAGED so the user lands on the review step
    execute_db(
        "UPDATE imp_sessions SET state = 'PRODUCTS_STAGED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,),
    )
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    summary = _staging_summary(session_id)

    # Per-sheet breakdown for the summary chat message
    per_sheet_counts = query_db(
        """
        SELECT source_sheet, COUNT(*) AS n
        FROM imp_staging_products WHERE session_id = ?
        GROUP BY source_sheet ORDER BY n DESC
        """,
        (session_id,),
    )
    breakdown = " | ".join(
        f"{r['source_sheet']}: {r['n']}" for r in per_sheet_counts if r["source_sheet"]
    )

    parts = [
        f"**Pilote multi-feuilles terminé** — {len(sheet_rows)} feuilles traitées.",
        f"\n**Total** : {summary.get('total', 0)} produits stagés ({summary.get('new', 0)} nouveaux, "
        f"{summary.get('update', 0)} maj, {summary.get('conflict', 0)} conflits, "
        f"{summary.get('incomplete', 0)} incomplets).",
    ]
    if breakdown:
        parts.append(f"\n**Par feuille** : {breakdown}")
    parts.append(
        "\nTu peux maintenant relire chaque feuille via le filtre dans la table "
        "Produits, et corriger ce qui te plaît avant la migration."
    )
    _persist_chat_message(session_id, "assistant", "\n".join(parts))

    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'multi_sheet_pilot', 'run', ?)
        """,
        (session_id, json.dumps({"sheets": len(sheet_rows), "summary": summary}, ensure_ascii=False)),
    )

    return {
        "session": _hydrate_session(sess) if sess else None,
        "steps": overall_steps,
        "per_sheet": per_sheet,
        "staging_summary": summary,
    }


@router.post("/{session_id}/ai/auto-pilot")
def run_auto_pilot(session_id: str):
    """Run the agent through every preparatory step in sequence: scan,
    auto-map, supplier resolution, category analysis + decisions, and
    product structuration. The user lands directly on the products
    review step, ready to validate."""
    sess = _session_or_404(session_id)
    if not sess.get("file_id"):
        raise HTTPException(status_code=400, detail="No file uploaded yet")

    steps: list = []
    errors: list = []

    def _refresh():
        return query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)

    # 1) Scan if needed
    if sess["state"] == "UPLOADED":
        try:
            run_scan(session_id)
            steps.append({"step": "scan", "status": "ok"})
        except HTTPException as e:
            errors.append({"step": "scan", "error": e.detail})
        sess = _refresh()

    # 2) Auto-map columns
    if sess and sess["state"] in ("SCANNED", "MAPPED"):
        try:
            run_auto_map(session_id)
            steps.append({"step": "auto_map", "status": "ok"})
        except HTTPException as e:
            errors.append({"step": "auto_map", "error": e.detail})
        sess = _refresh()

    # 3) Supplier resolution
    if sess and sess["state"] in ("MAPPED",) and not sess.get("fournisseur_id"):
        try:
            res = _auto_resolve_supplier(session_id)
            steps.append({"step": "supplier", "status": "ok", **res})
        except Exception as e:
            errors.append({"step": "supplier", "error": str(e)})
        sess = _refresh()
    elif sess and sess["state"] == "MAPPED" and sess.get("fournisseur_id"):
        # Mapping done + supplier already set at upload → just bump state
        execute_db(
            "UPDATE imp_sessions SET state = 'SUPPLIER_RESOLVED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (session_id,),
        )
        sess = _refresh()

    # 4) Analyze categories
    if sess and sess["state"] in ("SUPPLIER_RESOLVED", "CATEGORIES_PROPOSED"):
        try:
            run_analyze_categories(session_id)
            steps.append({"step": "analyze_categories", "status": "ok"})
        except HTTPException as e:
            errors.append({"step": "analyze_categories", "error": e.detail})
        sess = _refresh()

    # 5) Auto-decide categories
    if sess and sess["state"] == "CATEGORIES_PROPOSED":
        try:
            counts = _auto_decide_categories(session_id)
            steps.append({"step": "decide_categories", "status": "ok", **counts})
        except Exception as e:
            errors.append({"step": "decide_categories", "error": str(e)})
        sess = _refresh()

    # 6) Structure products
    if sess and sess["state"] == "CATEGORIES_VALIDATED":
        try:
            run_structure_products(session_id)
            steps.append({"step": "structure_products", "status": "ok"})
        except HTTPException as e:
            errors.append({"step": "structure_products", "error": e.detail})
        sess = _refresh()

    summary = _staging_summary(session_id) if sess else {}

    # Drop a chat message so the user sees what the agent did
    parts = ["**Pilote automatique terminé.**"]
    for s in steps:
        parts.append(f"- ✅ {s.get('step')}")
    for e in errors:
        parts.append(f"- ❌ {e.get('step')} : {e.get('error')}")
    if summary:
        parts.append(
            f"\n**Résumé staging** : {summary.get('total', 0)} produits — "
            f"{summary.get('new', 0)} nouveaux, {summary.get('update', 0)} maj, "
            f"{summary.get('conflict', 0)} conflits, {summary.get('incomplete', 0)} incomplets."
        )
    parts.append("\nTu peux maintenant relire chaque étape via la barre de progression et corriger ce qui te plaît.")
    _persist_chat_message(session_id, "assistant", "\n".join(parts))

    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'system', 'auto_pilot', 'run', ?)
        """,
        (
            session_id,
            json.dumps({"steps": steps, "errors": errors}, ensure_ascii=False),
        ),
    )

    return {
        "session": _hydrate_session(sess) if sess else None,
        "steps": steps,
        "errors": errors,
        "staging_summary": summary,
    }


@router.post("/{session_id}/ai/welcome")
def ai_welcome(session_id: str):
    """Generate the agent's introductory message if none exists yet.

    Idempotent: if there's already at least one message in the thread,
    it returns the existing thread without calling the AI."""
    _session_or_404(session_id)
    existing = query_db(
        "SELECT COUNT(*) AS c FROM imp_ai_messages WHERE session_id = ?",
        (session_id,),
        one=True,
    )
    if existing and existing["c"] > 0:
        return get_ai_messages(session_id)

    ctx = _ai_context(session_id)
    seed = (
        "Présente-toi en 2-3 phrases : tu es l'agent IA de cet import. "
        "Donne ensuite une **vue globale du fichier complet** (toutes les feuilles) : "
        "pour chaque feuille listée dans `all_sheets`, indique son nom, son nombre de lignes, "
        "et déduis la **catégorie probable** (univers > famille > sous-famille) à partir "
        "du nom de la feuille et de l'arbre `existing_categories_tree`. "
        "Termine par 2-3 actions concrètes — par exemple lancer le pilote multi-feuilles "
        "pour traiter tout le fichier en un coup."
    )
    result = ai_service.chat(session_id, seed, ctx, history=[])
    msg = result.get("assistant_message") or (
        "Bonjour ! Je suis l'agent IA. Configure une clé API pour activer mes "
        "réponses contextuelles."
    )
    _persist_chat_message(session_id, "assistant", msg)
    return get_ai_messages(session_id)


@router.post("/{session_id}/ai/chat")
def ai_chat(session_id: str, body: AIChatBody):
    _session_or_404(session_id)
    if not body.message.strip():
        raise HTTPException(status_code=400, detail="Empty message")

    # Persist the user message FIRST (so it shows up in history even if AI fails)
    _persist_chat_message(session_id, "user", body.message)

    history = _load_chat_history(session_id, limit=30)
    # Drop the last entry — that's the just-persisted user message; the
    # provider implementation appends it as the live prompt.
    if history and history[-1]["role"] == "user" and history[-1]["content"] == body.message:
        history = history[:-1]

    ctx = _ai_context(session_id, target_sheet=body.sheet)
    result = ai_service.chat(session_id, body.message, ctx, history=history)

    actions_persisted = []
    for a in result.get("actions", []):
        aid = _persist_ai_action(session_id, a, user_message=body.message)
        row = query_db("SELECT * FROM imp_ai_actions WHERE id = ?", (aid,), one=True)
        actions_persisted.append(_ai_action_row_to_dict(row))

    assistant_text = result.get("assistant_message", "")
    _persist_chat_message(
        session_id,
        "assistant",
        assistant_text,
        action_ids=[a["id"] for a in actions_persisted],
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, action, after_json)
        VALUES (?, 'user', 'ai_chat', 'message', ?)
        """,
        (session_id, json.dumps({"message": body.message[:500]}, ensure_ascii=False)),
    )
    return {
        "assistant_message": assistant_text,
        "actions": actions_persisted,
        "live": ai_service.is_live(),
    }


class AISuggestBody(BaseModel):
    target: str  # 'mappings' | 'categories' | 'products'
    status_filter: Optional[str] = None  # for products: 'incomplete'|'conflict'|...
    sheet: Optional[str] = None  # focus on one sheet
    limit: Optional[int] = 50


@router.post("/{session_id}/ai/suggest")
def ai_suggest(session_id: str, body: AISuggestBody):
    _session_or_404(session_id)
    actions: list[dict] = []
    ctx = _ai_context(session_id, target_sheet=body.sheet)

    if body.target == "products":
        # Build WHERE clause dynamically based on optional filters
        where = ["session_id = ?"]
        params: list = [session_id]
        if body.status_filter:
            where.append("status = ?")
            params.append(body.status_filter)
        if body.sheet:
            where.append("source_sheet = ?")
            params.append(body.sheet)
        params.append(body.limit or 50)
        rows = query_db(
            f"SELECT * FROM imp_staging_products WHERE {' AND '.join(where)} "
            f"ORDER BY id LIMIT ?",
            tuple(params),
        )
        products = [_staging_row_to_dict(r) for r in rows]
        actions = ai_service.suggest_for_products(
            session_id, body.status_filter or "all", products, ctx
        )

    elif body.target == "mappings":
        maps = query_db(
            "SELECT * FROM imp_column_mappings WHERE session_id = ?",
            (session_id,),
        )
        cols = [
            {
                "id": m["id"],
                "excel_column_index": m["excel_column_index"],
                "excel_column_label": m["excel_column_label"],
                "target_field": m["target_field"],
                "confidence": m["confidence"] or 0.0,
            }
            for m in maps
        ]
        targets = target_fields_metadata()
        actions = ai_service.suggest_for_mappings(session_id, cols, targets)

    elif body.target == "categories":
        proposals_resp = _category_response(session_id)
        actions = ai_service.suggest_for_categories(
            session_id, proposals_resp["proposals"], proposals_resp["tree"]
        )

    else:
        raise HTTPException(status_code=400, detail=f"Unknown target: {body.target}")

    persisted: list = []
    for a in actions:
        aid = _persist_ai_action(session_id, a)
        row = query_db("SELECT * FROM imp_ai_actions WHERE id = ?", (aid,), one=True)
        persisted.append(_ai_action_row_to_dict(row))

    return {"actions": persisted, "live": ai_service.is_live()}


@router.get("/{session_id}/ai-actions")
def list_ai_actions(session_id: str, status: Optional[str] = None):
    _session_or_404(session_id)
    where = ["session_id = ?"]
    params: list = [session_id]
    if status:
        where.append("status = ?")
        params.append(status)
    rows = query_db(
        f"SELECT * FROM imp_ai_actions WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT 100",
        tuple(params),
    )
    return {
        "actions": [_ai_action_row_to_dict(r) for r in rows],
        "live": ai_service.is_live(),
    }


def _common_prefix_len(a: str, b: str) -> int:
    n = 0
    for i in range(min(len(a), len(b))):
        if a[i] == b[i]:
            n += 1
        else:
            break
    return n


def _strip_designation_missing_error(errors_json: Optional[str]) -> Optional[str]:
    """Remove the 'Désignation manquante' entry from a row's errors blob."""
    if not errors_json:
        return None
    try:
        arr = json.loads(errors_json)
    except Exception:
        return errors_json
    if not isinstance(arr, list):
        return errors_json
    arr = [
        e for e in arr
        if isinstance(e, str) and "designation" not in _normalize(e) and "désignation" not in _normalize(e)
    ]
    return json.dumps(arr, ensure_ascii=False) if arr else None


def _fill_designations(session_id: str, strategy: str, sheet: Optional[str] = None) -> int:
    """Fill missing designations on incomplete staging products.

    Currently only `infer_from_reference_family` is supported: for each
    product without a designation, find the complete product whose
    reference shares the longest common prefix (≥4 chars) and copy its
    designation, appending the variant suffix in parentheses.

    Returns the number of rows actually filled.
    """
    if strategy and strategy != "infer_from_reference_family":
        # Unknown strategy → no-op rather than misbehave
        return 0
    sheet_clause = " AND source_sheet = ?" if sheet else ""
    sheet_params: tuple = (sheet,) if sheet else ()
    targets = query_db(
        f"""
        SELECT id, reference, errors_json
        FROM imp_staging_products
        WHERE session_id = ?
          AND (designation IS NULL OR TRIM(designation) = '')
          AND reference IS NOT NULL AND TRIM(reference) != ''
          {sheet_clause}
        """,
        (session_id,) + sheet_params,
    )
    if not targets:
        return 0
    complete = query_db(
        f"""
        SELECT reference, designation
        FROM imp_staging_products
        WHERE session_id = ?
          AND designation IS NOT NULL AND TRIM(designation) != ''
          AND reference IS NOT NULL AND TRIM(reference) != ''
          {sheet_clause}
        """,
        (session_id,) + sheet_params,
    )
    # Pre-compute (ref, designation) tuples once, sorted longest-ref first
    # to slightly bias toward more specific matches.
    complete_pairs = sorted(
        ((c["reference"].strip(), c["designation"].strip()) for c in complete),
        key=lambda p: -len(p[0]),
    )

    if not complete_pairs:
        # Fall back: if no complete product exists, leave them.
        # (Future: AI fallback to generate from ref alone.)
        return 0

    filled = 0
    for tgt in targets:
        ref = (tgt["reference"] or "").strip()
        if not ref:
            continue
        best_pair = None
        best_n = 0
        for cref, cdesig in complete_pairs:
            n = _common_prefix_len(ref, cref)
            if n > best_n:
                best_n = n
                best_pair = (cref, cdesig)
        # Require at least 4 chars of common prefix to consider it a real family
        if not best_pair or best_n < 4:
            continue
        # Build a designation that conveys family + variant
        suffix = ref[best_n:].lstrip("-_ ")
        proposed = best_pair[1]
        if suffix and suffix not in proposed:
            proposed = f"{proposed} ({suffix})"
        new_errors = _strip_designation_missing_error(tgt.get("errors_json"))
        execute_db(
            """
            UPDATE imp_staging_products
            SET designation = ?,
                status = CASE WHEN status = 'incomplete' THEN 'new' ELSE status END,
                errors_json = ?,
                ai_reasoning = COALESCE(ai_reasoning, '') ||
                  CASE WHEN COALESCE(ai_reasoning, '') = '' THEN '' ELSE ' · ' END ||
                  ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (
                proposed,
                new_errors,
                f"Désignation déduite de la référence famille {best_pair[0]} ({best_n} caractères en commun)",
                tgt["id"],
            ),
        )
        filled += 1
    return filled


@router.post("/{session_id}/ai-actions/{action_id}/apply")
def apply_ai_action(session_id: str, action_id: int):
    """Apply an AI action against the staging area. Implementation is
    minimal for now — handles the common deterministic cases. The 'real'
    Claude actions are persisted but not yet executed for advanced types."""
    _session_or_404(session_id)
    row = query_db(
        "SELECT * FROM imp_ai_actions WHERE id = ? AND session_id = ?",
        (action_id, session_id),
        one=True,
    )
    if not row:
        raise HTTPException(status_code=404, detail="AI action not found")
    if row["status"] != "proposed":
        raise HTTPException(status_code=400, detail=f"Action already {row['status']}")
    try:
        action = json.loads(row["action_payload_json"])
    except Exception:
        raise HTTPException(status_code=500, detail="Corrupt action payload")

    applied_count = 0
    t = action.get("type", "")
    payload = action.get("payload", {}) or {}

    scope = action.get("scope") or {}
    scoped_sheet = scope.get("sheet")  # may be None

    if t == "APPLY_DISCOUNT":
        value = float(payload.get("value", 0))
        field = payload.get("field", "reduction")
        if field != "reduction":
            raise HTTPException(status_code=400, detail="Only 'reduction' field supported")
        if scoped_sheet:
            cur = query_db(
                "SELECT id, tarif FROM imp_staging_products WHERE session_id = ? AND source_sheet = ?",
                (session_id, scoped_sheet),
            )
        else:
            cur = query_db(
                "SELECT id, tarif FROM imp_staging_products WHERE session_id = ?",
                (session_id,),
            )
        for p in cur:
            new_remise = (p["tarif"] or 0) * (1 - value / 100)
            execute_db(
                "UPDATE imp_staging_products SET reduction = ?, prix_remise = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (value, round(new_remise, 4), p["id"]),
            )
            applied_count += 1

    elif t == "IGNORE_PRODUCTS":
        f = payload.get("filter", {}) or {}
        where = ["session_id = ?"]
        params: list = [session_id]
        if f.get("tarif_is_null"):
            where.append("tarif IS NULL")
        if f.get("status"):
            where.append("status = ?")
            params.append(f["status"])
        if scoped_sheet:
            where.append("source_sheet = ?")
            params.append(scoped_sheet)
        # Count BEFORE updating so we get the correct impact even after status change
        before = query_db(
            f"SELECT COUNT(*) AS c FROM imp_staging_products WHERE {' AND '.join(where)}",
            tuple(params),
            one=True,
        )
        execute_db(
            f"UPDATE imp_staging_products SET status = 'ignored', updated_at = CURRENT_TIMESTAMP "
            f"WHERE {' AND '.join(where)}",
            tuple(params),
        )
        applied_count = before["c"] if before else 0

    elif t == "FILL_PRODUCT_FIELDS":
        field = (payload.get("field") or "designation").lower()
        strategy = (payload.get("strategy") or "infer_from_reference_family").lower()
        if field == "designation":
            applied_count = _fill_designations(session_id, strategy, sheet=scoped_sheet)

    elif t in ("RESOLVE_CONFLICT", "ASSIGN_CATEGORY", "MAP_COLUMN"):
        applied_count = 0  # placeholders

    execute_db(
        """
        UPDATE imp_ai_actions
        SET status = 'applied', decided_at = CURRENT_TIMESTAMP, impact_count = ?
        WHERE id = ?
        """,
        (applied_count, action_id),
    )
    execute_db(
        """
        INSERT INTO imp_decision_logs (session_id, actor, entity_type, entity_id, action, after_json)
        VALUES (?, 'user', 'ai_action', ?, 'apply', ?)
        """,
        (session_id, str(action_id), json.dumps({"type": t, "applied": applied_count})),
    )
    fresh = query_db("SELECT * FROM imp_ai_actions WHERE id = ?", (action_id,), one=True)
    return _ai_action_row_to_dict(fresh)


@router.post("/{session_id}/ai-actions/{action_id}/reject")
def reject_ai_action(session_id: str, action_id: int):
    _session_or_404(session_id)
    execute_db(
        """
        UPDATE imp_ai_actions
        SET status = 'rejected', decided_at = CURRENT_TIMESTAMP
        WHERE id = ? AND session_id = ?
        """,
        (action_id, session_id),
    )
    fresh = query_db("SELECT * FROM imp_ai_actions WHERE id = ?", (action_id,), one=True)
    if not fresh:
        raise HTTPException(status_code=404, detail="AI action not found")
    return _ai_action_row_to_dict(fresh)


@meta_router.get("/ai/status")
def ai_status():
    """Return whether real AI calls are configured + which provider."""
    return {
        "live": ai_service.is_live(),
        "has_key": bool(ai_service.get_api_key()),
        "model": ai_service.get_model(),
        "provider": ai_service.get_provider(),
    }


def _scan_response(session_id: str) -> dict:
    sess = query_db("SELECT * FROM imp_sessions WHERE id = ?", (session_id,), one=True)
    file_id = sess.get("file_id") if sess else None
    sheets_raw = query_db(
        "SELECT * FROM imp_sheets WHERE file_id = ? ORDER BY id",
        (file_id,),
    ) if file_id else []
    sheets = []
    for sh in sheets_raw:
        try:
            summary = json.loads(sh["scan_summary_json"]) if sh["scan_summary_json"] else None
        except Exception:
            summary = None
        sheets.append(
            {
                "id": sh["id"],
                "name": sh["name"],
                "header_row": sh["header_row"],
                "data_start_row": sh["data_start_row"],
                "data_end_row": sh["data_end_row"],
                "n_columns": sh["n_columns"],
                "n_rows": sh["n_rows"],
                "summary": summary,
            }
        )
    return {
        "session": _hydrate_session(sess) if sess else None,
        "sheets": sheets,
        "active_sheet": sess.get("active_sheet") if sess else None,
    }
