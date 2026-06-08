"""
scanner.py — Deterministic Excel structural analysis.

Detects, for each sheet:
  - the most likely header row (heuristic, no AI)
  - the data range (start/end row)
  - per-column metadata: label, samples, non-null ratio, inferred type

The output is a pure JSON-serializable dict — no DB writes here. The
route layer is responsible for persisting it into `imp_sheets`.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, asdict
from typing import Any, Optional

import openpyxl
from openpyxl.utils import get_column_letter


MAX_HEADER_SCAN_ROWS = 30      # rows to scan looking for the header
MAX_SAMPLES_PER_COLUMN = 5
MAX_DATA_ROWS_FOR_STATS = 5000  # cap for non-null ratio computation


@dataclass
class ColumnInfo:
    index: int                # 0-based column index
    letter: str               # A, B, C...
    label: str                # text from header row, or "" if blank
    samples: list             # up to MAX_SAMPLES_PER_COLUMN distinct non-null values
    non_null_ratio: float     # 0..1
    inferred_type: str        # 'number' | 'text' | 'date' | 'mixed' | 'empty'


@dataclass
class SheetScan:
    name: str
    header_row: Optional[int]      # 1-based, None if not found
    data_start_row: Optional[int]
    data_end_row: Optional[int]
    n_columns: int
    n_rows: int
    columns: list                  # list[ColumnInfo dicts]
    issues: list                   # list[{row, type, message}]
    detected_sections: list        # rows that look like section headers


# ─────────────────────────────────────────────────────────────────────

def _is_text(v: Any) -> bool:
    return isinstance(v, str) and bool(v.strip())


def _is_numeric(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _cell_type(v: Any) -> str:
    if v is None or (isinstance(v, str) and not v.strip()):
        return "empty"
    if isinstance(v, bool):
        return "text"
    if _is_numeric(v):
        return "number"
    if hasattr(v, "isoformat"):  # datetime/date
        return "date"
    return "text"


def _row_signature(row: list) -> dict:
    """Lightweight stats on a single row of cell values."""
    n = len(row)
    n_text = sum(1 for v in row if _is_text(v))
    n_num = sum(1 for v in row if _is_numeric(v))
    n_empty = sum(1 for v in row if v is None or (isinstance(v, str) and not v.strip()))
    return {"n": n, "text": n_text, "num": n_num, "empty": n_empty}


def _detect_header_row(rows: list) -> Optional[int]:
    """Pick the most likely header row index (0-based, into the sample slice).

    Heuristic:
      - The header row has at least 3 non-empty text cells.
      - The next row is mostly NOT all-text (contains numeric/mixed data).
      - Prefer the first such row encountered; fall back to row with the
        highest text density if no follow-up data is found.
    """
    candidates: list[tuple[int, int]] = []  # (row_idx, score)
    for i, row in enumerate(rows):
        sig = _row_signature(row)
        if sig["text"] < 3:
            continue
        # Header should have a high text/non-empty ratio
        non_empty = sig["n"] - sig["empty"]
        if non_empty == 0:
            continue
        text_ratio = sig["text"] / non_empty
        if text_ratio < 0.6:
            continue
        # Look at the following row
        if i + 1 < len(rows):
            nxt = _row_signature(rows[i + 1])
            if nxt["num"] >= 1 or nxt["text"] >= 1:
                # Score: prefer earlier rows with more text columns
                score = sig["text"] * 10 - i
                candidates.append((i, score))
    if not candidates:
        # Fallback: row with the most text cells in the first 20
        best = max(
            (i for i in range(min(20, len(rows)))),
            key=lambda i: _row_signature(rows[i])["text"],
            default=None,
        )
        if best is None:
            return None
        if _row_signature(rows[best])["text"] < 2:
            return None
        return best
    candidates.sort(key=lambda x: -x[1])
    return candidates[0][0]


def _infer_column_type(values: list) -> str:
    if not values:
        return "empty"
    types = {_cell_type(v) for v in values if v is not None and v != ""}
    types.discard("empty")
    if not types:
        return "empty"
    if len(types) == 1:
        return next(iter(types))
    return "mixed"


def _detect_sections(rows: list, header_idx: int) -> list:
    """Rows below the header that look like section titles (single-cell rows)."""
    sections: list = []
    for i in range(header_idx + 1, len(rows)):
        row = rows[i]
        sig = _row_signature(row)
        non_empty = sig["n"] - sig["empty"]
        # Single non-empty text cell = likely a section title
        if non_empty == 1 and sig["text"] == 1:
            label = next((v for v in row if _is_text(v)), None)
            if label and len(label.strip()) <= 80:
                sections.append({"row": i + 1, "label": label.strip()})
    # Limit to 50 to avoid noise
    return sections[:50]


def _expand_merged_cells(ws, probe_rows: list) -> list:
    """Propagate top-left value across all cells of every merged range that
    intersects our probe area. openpyxl returns the value only in the
    top-left cell of a merge; the rest are None — which makes header
    detection misalign on files that merge column titles across columns."""
    try:
        ranges = list(ws.merged_cells.ranges)
    except (AttributeError, TypeError):
        return probe_rows
    if not ranges:
        return probe_rows

    # Work on a deep-ish copy so we don't mutate the caller's list of tuples
    rows = [list(r) for r in probe_rows]
    n_rows = len(rows)
    for rng in ranges:
        min_r = rng.min_row - 1  # 0-based
        max_r = rng.max_row - 1
        min_c = rng.min_col - 1
        max_c = rng.max_col - 1
        if min_r >= n_rows:
            continue
        # Top-left value
        if min_r >= len(rows) or min_c >= len(rows[min_r]):
            continue
        v = rows[min_r][min_c]
        if v is None or (isinstance(v, str) and not v.strip()):
            continue
        for r in range(min_r, min(max_r + 1, n_rows)):
            if r >= len(rows):
                continue
            # Pad row if shorter than max_c
            while len(rows[r]) <= max_c:
                rows[r].append(None)
            for c in range(min_c, max_c + 1):
                if rows[r][c] is None or (isinstance(rows[r][c], str) and not rows[r][c].strip()):
                    rows[r][c] = v
    return rows


def scan_sheet(ws) -> SheetScan:
    name = ws.title
    # Read the header probe area into memory (rows are 1-based in openpyxl)
    probe_rows: list = []
    for row in ws.iter_rows(min_row=1, max_row=MAX_HEADER_SCAN_ROWS, values_only=True):
        probe_rows.append(list(row))
    probe_rows = _expand_merged_cells(ws, probe_rows)

    header_idx = _detect_header_row(probe_rows) if probe_rows else None
    n_columns = max((len(r) for r in probe_rows), default=0)

    if header_idx is None:
        return SheetScan(
            name=name,
            header_row=None,
            data_start_row=None,
            data_end_row=None,
            n_columns=n_columns,
            n_rows=ws.max_row or 0,
            columns=[],
            issues=[{"row": 1, "type": "no_header", "message": "Aucune ligne d'en-tête détectée"}],
            detected_sections=[],
        )

    header_row_1based = header_idx + 1
    data_start = header_row_1based + 1
    sheet_max_row = ws.max_row or data_start

    header_cells = probe_rows[header_idx]
    columns: list[ColumnInfo] = []
    n_columns = len(header_cells)

    # Collect samples + stats per column from data rows
    rows_seen = 0
    col_non_null = [0] * n_columns
    col_samples: list[list] = [[] for _ in range(n_columns)]
    col_seen_values: list[set] = [set() for _ in range(n_columns)]

    last_data_row = data_start - 1
    for r_idx, row in enumerate(
        ws.iter_rows(min_row=data_start, max_row=sheet_max_row, values_only=True),
        start=data_start,
    ):
        if rows_seen >= MAX_DATA_ROWS_FOR_STATS:
            break
        # Skip fully empty rows from stats but keep counting position
        all_empty = all(v is None or (isinstance(v, str) and not v.strip()) for v in row)
        if all_empty:
            continue
        rows_seen += 1
        last_data_row = r_idx
        for c_idx in range(min(n_columns, len(row))):
            v = row[c_idx]
            if v is None or (isinstance(v, str) and not v.strip()):
                continue
            col_non_null[c_idx] += 1
            if len(col_samples[c_idx]) < MAX_SAMPLES_PER_COLUMN:
                key = str(v)[:60]
                if key not in col_seen_values[c_idx]:
                    col_seen_values[c_idx].add(key)
                    col_samples[c_idx].append(v if not isinstance(v, str) else v.strip())

    for c_idx in range(n_columns):
        label_cell = header_cells[c_idx]
        if label_cell is None:
            label = ""
        else:
            # Normalize whitespace: collapse newlines and runs of spaces
            label = " ".join(str(label_cell).split())
        ratio = (col_non_null[c_idx] / rows_seen) if rows_seen else 0.0
        # Convert non-JSON-friendly samples (datetime) to strings
        samples_json = []
        for s in col_samples[c_idx]:
            if isinstance(s, (int, float, str)):
                samples_json.append(s)
            else:
                samples_json.append(str(s))
        columns.append(
            ColumnInfo(
                index=c_idx,
                letter=get_column_letter(c_idx + 1),
                label=label,
                samples=samples_json,
                non_null_ratio=round(ratio, 3),
                inferred_type=_infer_column_type(col_samples[c_idx]),
            )
        )

    sections = _detect_sections(probe_rows, header_idx)

    issues: list = []
    if rows_seen == 0:
        issues.append({"row": data_start, "type": "no_data", "message": "Aucune ligne de données trouvée"})

    return SheetScan(
        name=name,
        header_row=header_row_1based,
        data_start_row=data_start,
        data_end_row=last_data_row,
        n_columns=n_columns,
        n_rows=rows_seen,
        columns=[asdict(c) for c in columns],
        issues=issues,
        detected_sections=sections,
    )


def _score_sheet(scan: SheetScan) -> float:
    """Score a sheet to recommend the most likely 'main' sheet."""
    if scan.header_row is None:
        return -1.0
    return scan.n_rows + scan.n_columns * 2 + len(
        [c for c in scan.columns if c["non_null_ratio"] > 0.5]
    ) * 5


def rescan_sheet_with_header(filepath: str, sheet_name: str, header_row: int) -> dict:
    """Rescan a single sheet using a user-supplied header row (1-based).

    Returns the SheetScan dict; raises ValueError on bad input.
    """
    if header_row < 1:
        raise ValueError("header_row must be >= 1")
    wb = openpyxl.load_workbook(filepath, read_only=False, data_only=True)
    try:
        if sheet_name not in wb.sheetnames:
            raise ValueError(f"Sheet '{sheet_name}' not found")
        ws = wb[sheet_name]
        # Read enough rows to cover the chosen header
        probe_max = max(MAX_HEADER_SCAN_ROWS, header_row + 2)
        probe_rows = []
        for row in ws.iter_rows(min_row=1, max_row=probe_max, values_only=True):
            probe_rows.append(list(row))
        probe_rows = _expand_merged_cells(ws, probe_rows)

        idx = header_row - 1
        if idx >= len(probe_rows):
            raise ValueError(f"header_row {header_row} is past the end of the sheet")

        header_cells = probe_rows[idx]
        n_columns = len(header_cells)
        data_start = header_row + 1
        sheet_max_row = ws.max_row or data_start

        rows_seen = 0
        col_non_null = [0] * n_columns
        col_samples: list[list] = [[] for _ in range(n_columns)]
        col_seen_values: list[set] = [set() for _ in range(n_columns)]
        last_data_row = data_start - 1

        for r_idx, row in enumerate(
            ws.iter_rows(min_row=data_start, max_row=sheet_max_row, values_only=True),
            start=data_start,
        ):
            if rows_seen >= MAX_DATA_ROWS_FOR_STATS:
                break
            all_empty = all(v is None or (isinstance(v, str) and not v.strip()) for v in row)
            if all_empty:
                continue
            rows_seen += 1
            last_data_row = r_idx
            for c_idx in range(min(n_columns, len(row))):
                v = row[c_idx]
                if v is None or (isinstance(v, str) and not v.strip()):
                    continue
                col_non_null[c_idx] += 1
                if len(col_samples[c_idx]) < MAX_SAMPLES_PER_COLUMN:
                    key = str(v)[:60]
                    if key not in col_seen_values[c_idx]:
                        col_seen_values[c_idx].add(key)
                        col_samples[c_idx].append(v if not isinstance(v, str) else v.strip())

        columns = []
        for c_idx in range(n_columns):
            label_cell = header_cells[c_idx]
            label = " ".join(str(label_cell).split()) if label_cell is not None else ""
            ratio = (col_non_null[c_idx] / rows_seen) if rows_seen else 0.0
            samples_json = []
            for s in col_samples[c_idx]:
                if isinstance(s, (int, float, str)):
                    samples_json.append(s)
                else:
                    samples_json.append(str(s))
            columns.append(
                asdict(
                    ColumnInfo(
                        index=c_idx,
                        letter=get_column_letter(c_idx + 1),
                        label=label,
                        samples=samples_json,
                        non_null_ratio=round(ratio, 3),
                        inferred_type=_infer_column_type(col_samples[c_idx]),
                    )
                )
            )

        sections = _detect_sections(probe_rows, idx)
        scan = SheetScan(
            name=sheet_name,
            header_row=header_row,
            data_start_row=data_start,
            data_end_row=last_data_row,
            n_columns=n_columns,
            n_rows=rows_seen,
            columns=columns,
            issues=[] if rows_seen > 0 else [{"row": data_start, "type": "no_data", "message": "Aucune ligne de données"}],
            detected_sections=sections,
        )
        return asdict(scan)
    finally:
        wb.close()


def scan_workbook(filepath: str) -> dict:
    """Open the .xlsx and return structured scan info for all sheets."""
    if not os.path.exists(filepath):
        raise FileNotFoundError(filepath)

    # NOTE: read_only=False so we can access ws.merged_cells.ranges and
    # propagate header values across merged column titles. For very large
    # files this is heavier; we cap stats at MAX_DATA_ROWS_FOR_STATS anyway.
    wb = openpyxl.load_workbook(filepath, read_only=False, data_only=True)
    try:
        scans: list[SheetScan] = []
        for ws in wb.worksheets:
            try:
                scans.append(scan_sheet(ws))
            except Exception as e:  # robustness: never crash whole scan
                scans.append(
                    SheetScan(
                        name=ws.title,
                        header_row=None,
                        data_start_row=None,
                        data_end_row=None,
                        n_columns=0,
                        n_rows=0,
                        columns=[],
                        issues=[{"row": 0, "type": "scan_error", "message": str(e)[:200]}],
                        detected_sections=[],
                    )
                )
    finally:
        wb.close()

    # Recommend the sheet with the highest score
    scored = [(s, _score_sheet(s)) for s in scans]
    scored.sort(key=lambda x: -x[1])
    recommended = scored[0][0].name if scored and scored[0][1] > 0 else None

    return {
        "sheets": [asdict(s) for s in scans],
        "recommended_sheet": recommended,
    }
