"""
routes.py — FastAPI API endpoints for the Fischer Catalog app.
"""
import os
import io
import tempfile
from fastapi import APIRouter, Query, Form, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
from typing import Optional
from database import query_db, execute_db, get_db
from importer import import_excel

router = APIRouter(prefix="/api")


# ─── Pydantic Models ──────────────────────────────────────────────────

class ProductCreate(BaseModel):
    reference: str
    designation: str
    sous_famille_id: Optional[int] = None
    fournisseur_id: int = 1
    min_commande: int = 1
    unite_prix: float = 1
    uq_prix: str = "PCE"
    tarif: float = 0
    prix_vente: float = 0
    notes: str = ""

class ProductUpdate(BaseModel):
    reference: Optional[str] = None
    designation: Optional[str] = None
    sous_famille_id: Optional[int] = None
    fournisseur_id: Optional[int] = None
    min_commande: Optional[int] = None
    unite_prix: Optional[float] = None
    uq_prix: Optional[str] = None
    tarif: Optional[float] = None
    prix_vente: Optional[float] = None
    notes: Optional[str] = None
    remove_image: Optional[bool] = False

class FournisseurCreate(BaseModel):
    nom: str
    contact: str = ""
    telephone: str = ""
    email: str = ""
    adresse: str = ""
    notes: str = ""

class SousFamilleCreate(BaseModel):
    nom: str
    famille_id: int

class FamilleCreate(BaseModel):
    nom: str
    univers_id: int


# ─── Dashboard ─────────────────────────────────────────────────────────

@router.get("/dashboard")
def get_dashboard():
    """Return dashboard statistics."""
    stats = {}
    stats["total_produits"] = query_db("SELECT COUNT(*) as c FROM produits", one=True)["c"]
    stats["total_familles"] = query_db("SELECT COUNT(*) as c FROM familles", one=True)["c"]
    stats["total_sous_familles"] = query_db("SELECT COUNT(*) as c FROM sous_familles", one=True)["c"]
    stats["total_fournisseurs"] = query_db("SELECT COUNT(*) as c FROM fournisseurs", one=True)["c"]

    # Products per univers
    stats["par_univers"] = query_db("""
        SELECT u.nom, u.icone, COUNT(p.id) as total
        FROM univers u
        LEFT JOIN familles f ON f.univers_id = u.id
        LEFT JOIN sous_familles sf ON sf.famille_id = f.id
        LEFT JOIN produits p ON p.sous_famille_id = sf.id
        GROUP BY u.id
        ORDER BY u.ordre
    """)

    # Price range
    prix = query_db("SELECT MIN(tarif) as min_prix, MAX(tarif) as max_prix, AVG(tarif) as avg_prix FROM produits WHERE tarif > 0", one=True)
    stats["prix"] = prix

    # Recent products
    stats["recents"] = query_db("""
        SELECT p.*, sf.nom as sous_famille_nom
        FROM produits p
        LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
        ORDER BY p.created_at DESC LIMIT 10
    """)

    return stats


# ─── Tree Structure ────────────────────────────────────────────────────

@router.get("/tree")
def get_tree():
    """Return the full Univers → Famille → Sous-Famille tree."""
    univers_list = query_db("SELECT * FROM univers ORDER BY ordre")
    tree = []
    for u in univers_list:
        familles = query_db("""
            SELECT f.*, COUNT(DISTINCT sf.id) as nb_sous_familles,
                   (SELECT COUNT(*) FROM produits p
                    JOIN sous_familles sf2 ON sf2.id = p.sous_famille_id
                    WHERE sf2.famille_id = f.id) as nb_produits
            FROM familles f
            LEFT JOIN sous_familles sf ON sf.famille_id = f.id
            WHERE f.univers_id = ?
            GROUP BY f.id
            ORDER BY f.nom
        """, (u["id"],))

        for f in familles:
            sous_familles = query_db("""
                SELECT sf.*, COUNT(p.id) as nb_produits
                FROM sous_familles sf
                LEFT JOIN produits p ON p.sous_famille_id = sf.id
                WHERE sf.famille_id = ?
                GROUP BY sf.id
                ORDER BY sf.nom
            """, (f["id"],))
            f["sous_familles"] = sous_familles

        u_copy = dict(u)
        u_copy["familles"] = familles
        # Total products for this univers
        total = query_db("""
            SELECT COUNT(p.id) as total
            FROM produits p
            JOIN sous_familles sf ON sf.id = p.sous_famille_id
            JOIN familles f ON f.id = sf.famille_id
            WHERE f.univers_id = ?
        """, (u["id"],), one=True)
        u_copy["nb_produits"] = total["total"] if total else 0
        tree.append(u_copy)

    return tree


# ─── Products CRUD ─────────────────────────────────────────────────────

@router.get("/produits")
def get_produits(
    search: str = "",
    univers_id: Optional[int] = None,
    famille_id: Optional[int] = None,
    sous_famille_id: Optional[int] = None,
    fournisseur_id: Optional[int] = None,
    prix_min: Optional[float] = None,
    prix_max: Optional[float] = None,
    page: int = 1,
    per_page: int = 50,
    sort_by: str = "reference",
    sort_dir: str = "asc"
):
    """List products with search, filters, pagination."""
    conditions = []
    params = []

    if search:
        conditions.append("(p.reference LIKE ? OR p.designation LIKE ? OR sf.nom LIKE ?)")
        s = f"%{search}%"
        params.extend([s, s, s])

    if sous_famille_id:
        conditions.append("p.sous_famille_id = ?")
        params.append(sous_famille_id)
    elif famille_id:
        conditions.append("sf.famille_id = ?")
        params.append(famille_id)
    elif univers_id:
        conditions.append("f.univers_id = ?")
        params.append(univers_id)

    if fournisseur_id:
        conditions.append("p.fournisseur_id = ?")
        params.append(fournisseur_id)

    if prix_min is not None:
        conditions.append("p.tarif >= ?")
        params.append(prix_min)
    if prix_max is not None:
        conditions.append("p.tarif <= ?")
        params.append(prix_max)

    where = "WHERE " + " AND ".join(conditions) if conditions else ""

    # Validate sort
    valid_sorts = {"reference", "designation", "tarif", "min_commande", "uq_prix", "created_at"}
    if sort_by not in valid_sorts:
        sort_by = "reference"
    if sort_dir not in ("asc", "desc"):
        sort_dir = "asc"

    # Count
    count_sql = f"""
        SELECT COUNT(*) as total
        FROM produits p
        LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
        LEFT JOIN familles f ON f.id = sf.famille_id
        {where}
    """
    total = query_db(count_sql, params, one=True)["total"]

    # Fetch - exclude image_data from the response
    offset = (page - 1) * per_page
    data_sql = f"""
        SELECT p.id, p.reference, p.designation, p.sous_famille_id,
               p.fournisseur_id, p.min_commande, p.unite_prix, p.uq_prix,
               p.tarif, p.prix_vente, p.notes, p.created_at, p.updated_at,
               sf.nom as sous_famille_nom,
               f.nom as famille_nom,
               u.nom as univers_nom,
               u.icone as univers_icone,
               fo.nom as fournisseur_nom,
               CASE WHEN p.image_data IS NOT NULL THEN 1 ELSE 0 END as has_image
        FROM produits p
        LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
        LEFT JOIN familles f ON f.id = sf.famille_id
        LEFT JOIN univers u ON u.id = f.univers_id
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        {where}
        ORDER BY p.{sort_by} {sort_dir}
        LIMIT ? OFFSET ?
    """
    params.extend([per_page, offset])
    produits = query_db(data_sql, params)

    return {
        "produits": produits,
        "total": total,
        "page": page,
        "per_page": per_page,
        "total_pages": (total + per_page - 1) // per_page
    }


@router.get("/produits/{product_id}")
def get_produit(product_id: int):
    """Get a single product."""
    p = query_db("""
        SELECT p.id, p.reference, p.designation, p.sous_famille_id,
               p.fournisseur_id, p.min_commande, p.unite_prix, p.uq_prix,
               p.tarif, p.prix_vente, p.notes, p.created_at, p.updated_at,
               sf.nom as sous_famille_nom,
               f.nom as famille_nom, f.id as famille_id,
               u.nom as univers_nom, u.id as univers_id,
               fo.nom as fournisseur_nom,
               CASE WHEN p.image_data IS NOT NULL THEN 1 ELSE 0 END as has_image
        FROM produits p
        LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
        LEFT JOIN familles f ON f.id = sf.famille_id
        LEFT JOIN univers u ON u.id = f.univers_id
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        WHERE p.id = ?
    """, (product_id,), one=True)
    if not p:
        raise HTTPException(404, "Produit non trouvé")
    return p


@router.get("/produits/{product_id}/image")
def get_produit_image(product_id: int):
    """Get product image."""
    p = query_db("SELECT image_data, image_type FROM produits WHERE id = ?", (product_id,), one=True)
    if not p or not p["image_data"]:
        raise HTTPException(404, "Image non trouvée")

    content_type = p["image_type"] or "image/png"
    return Response(content=p["image_data"], media_type=content_type)


@router.post("/produits")
async def create_produit(
    data: str = Form(...),  # JSON string from form data
    image: UploadFile = File(None)
):
    """Create a new product with optional image upload."""
    import json

    # Parse JSON data
    product_data = json.loads(data)

    image_data = None
    image_type = None

    # Handle image upload
    if image:
        image_data = await image.read()
        image_type = image.content_type or 'image/png'

    pid = execute_db("""
        INSERT INTO produits (reference, designation, sous_famille_id, fournisseur_id,
                              min_commande, unite_prix, uq_prix, tarif, prix_vente, notes,
                              image_data, image_type)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        product_data.get("reference"),
        product_data.get("designation"),
        product_data.get("sous_famille_id"),
        product_data.get("fournisseur_id", 1),
        product_data.get("min_commande", 1),
        product_data.get("unite_prix", 1),
        product_data.get("uq_prix", "PCE"),
        product_data.get("tarif", 0),
        product_data.get("prix_vente", 0),
        product_data.get("notes", ""),
        image_data,
        image_type
    ))
    return {"id": pid, "message": "Produit créé avec succès"}


@router.put("/produits/{product_id}")
def update_produit(
    product_id: int,
    data: str = Form(...),  # JSON string from form data
    image: UploadFile = File(None)
):
    """Update a product with optional image upload."""
    import json

    existing = query_db("SELECT * FROM produits WHERE id = ?", (product_id,), one=True)
    if not existing:
        raise HTTPException(404, "Produit non trouvé")

    # Parse JSON data
    update_data = json.loads(data)

    fields = []
    params = []

    # Handle regular fields
    field_mapping = {
        'reference': 'reference',
        'designation': 'designation',
        'sous_famille_id': 'sous_famille_id',
        'fournisseur_id': 'fournisseur_id',
        'min_commande': 'min_commande',
        'unite_prix': 'unite_prix',
        'uq_prix': 'uq_prix',
        'tarif': 'tarif',
        'prix_vente': 'prix_vente',
        'notes': 'notes',
    }

    for json_field, db_field in field_mapping.items():
        if json_field in update_data and update_data[json_field] is not None:
            fields.append(f"{db_field} = ?")
            params.append(update_data[json_field])

    # Handle image removal
    if update_data.get('remove_image'):
        fields.append("image_data = NULL")
        fields.append("image_type = NULL")

    # Handle image upload
    if image:
        image_data = image.file.read()
        image_type = image.content_type or 'image/png'
        fields.append("image_data = ?")
        fields.append("image_type = ?")
        params.append(image_data)
        params.append(image_type)

    if fields:
        fields.append("updated_at = CURRENT_TIMESTAMP")
        params.append(product_id)
        execute_db(f"UPDATE produits SET {', '.join(fields)} WHERE id = ?", params)

    return {"message": "Produit mis à jour"}


@router.delete("/produits/{product_id}")
def delete_produit(product_id: int):
    """Delete a product."""
    execute_db("DELETE FROM produits WHERE id = ?", (product_id,))
    return {"message": "Produit supprimé"}


# ─── Fournisseurs CRUD ────────────────────────────────────────────────

@router.get("/fournisseurs")
def get_fournisseurs():
    return query_db("""
        SELECT f.*, COUNT(p.id) as nb_produits
        FROM fournisseurs f
        LEFT JOIN produits p ON p.fournisseur_id = f.id
        GROUP BY f.id
        ORDER BY f.nom
    """)


@router.post("/fournisseurs")
def create_fournisseur(data: FournisseurCreate):
    fid = execute_db("""
        INSERT INTO fournisseurs (nom, contact, telephone, email, adresse, notes)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (data.nom, data.contact, data.telephone, data.email, data.adresse, data.notes))
    return {"id": fid, "message": "Fournisseur créé"}


@router.put("/fournisseurs/{fournisseur_id}")
def update_fournisseur(fournisseur_id: int, data: FournisseurCreate):
    execute_db("""
        UPDATE fournisseurs SET nom=?, contact=?, telephone=?, email=?, adresse=?, notes=?,
        updated_at=CURRENT_TIMESTAMP WHERE id=?
    """, (data.nom, data.contact, data.telephone, data.email, data.adresse, data.notes, fournisseur_id))
    return {"message": "Fournisseur mis à jour"}


@router.delete("/fournisseurs/{fournisseur_id}")
def delete_fournisseur(fournisseur_id: int):
    execute_db("DELETE FROM fournisseurs WHERE id = ?", (fournisseur_id,))
    return {"message": "Fournisseur supprimé"}


# ─── Categories Management ────────────────────────────────────────────

@router.get("/univers")
def get_univers():
    return query_db("SELECT * FROM univers ORDER BY ordre")


@router.get("/familles")
def get_familles(univers_id: Optional[int] = None):
    if univers_id:
        return query_db("SELECT * FROM familles WHERE univers_id = ? ORDER BY nom", (univers_id,))
    return query_db("SELECT * FROM familles ORDER BY nom")


@router.post("/familles")
def create_famille(data: FamilleCreate):
    fid = execute_db("INSERT INTO familles (nom, univers_id) VALUES (?, ?)", (data.nom, data.univers_id))
    return {"id": fid, "message": "Famille créée"}


@router.get("/sous-familles")
def get_sous_familles(famille_id: Optional[int] = None):
    if famille_id:
        return query_db("SELECT * FROM sous_familles WHERE famille_id = ? ORDER BY nom", (famille_id,))
    return query_db("SELECT * FROM sous_familles ORDER BY nom")


@router.post("/sous-familles")
def create_sous_famille(data: SousFamilleCreate):
    sfid = execute_db("INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)", (data.nom, data.famille_id))
    return {"id": sfid, "message": "Sous-famille créée"}


# ─── Import / Export ───────────────────────────────────────────────────

@router.post("/import")
async def import_file(file: UploadFile = File(...)):
    """Import an Excel file."""
    if not file.filename.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Format non supporté. Utilisez .xlsx")

    # Save temp file
    content = await file.read()
    tmp_path = os.path.join(tempfile.gettempdir(), "import_temp.xlsx")
    with open(tmp_path, "wb") as f:
        f.write(content)

    try:
        stats = import_excel(tmp_path)
        return stats
    finally:
        os.remove(tmp_path)


@router.get("/export")
def export_excel(
    search: str = "",
    univers_id: Optional[int] = None,
    famille_id: Optional[int] = None,
    sous_famille_id: Optional[int] = None,
):
    """Export filtered products to Excel."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

    conditions = []
    params = []

    if search:
        conditions.append("(p.reference LIKE ? OR p.designation LIKE ?)")
        s = f"%{search}%"
        params.extend([s, s])
    if sous_famille_id:
        conditions.append("p.sous_famille_id = ?")
        params.append(sous_famille_id)
    elif famille_id:
        conditions.append("sf.famille_id = ?")
        params.append(famille_id)
    elif univers_id:
        conditions.append("f.univers_id = ?")
        params.append(univers_id)

    where = "WHERE " + " AND ".join(conditions) if conditions else ""

    produits = query_db(f"""
        SELECT p.reference, p.designation, sf.nom as sous_famille,
               f.nom as famille, u.nom as univers,
               p.min_commande, p.unite_prix, p.uq_prix, p.tarif,
               p.prix_vente, fo.nom as fournisseur
        FROM produits p
        LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
        LEFT JOIN familles f ON f.id = sf.famille_id
        LEFT JOIN univers u ON u.id = f.univers_id
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        {where}
        ORDER BY u.nom, f.nom, sf.nom, p.reference
    """, params)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Catalogue"

    # Header styling
    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="1a1a2e", end_color="1a1a2e", fill_type="solid")
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin')
    )

    headers = ["Référence", "Désignation", "Sous-Famille", "Famille", "Univers",
               "Min. Commande", "Unité Prix", "UQ Prix", "Tarif (€)", "Prix Vente (€)", "Fournisseur"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")
        cell.border = thin_border

    for row_idx, p in enumerate(produits, 2):
        ws.cell(row=row_idx, column=1, value=p["reference"])
        ws.cell(row=row_idx, column=2, value=p["designation"])
        ws.cell(row=row_idx, column=3, value=p["sous_famille"])
        ws.cell(row=row_idx, column=4, value=p["famille"])
        ws.cell(row=row_idx, column=5, value=p["univers"])
        ws.cell(row=row_idx, column=6, value=p["min_commande"])
        ws.cell(row=row_idx, column=7, value=p["unite_prix"])
        ws.cell(row=row_idx, column=8, value=p["uq_prix"])
        ws.cell(row=row_idx, column=9, value=p["tarif"])
        ws.cell(row=row_idx, column=10, value=p["prix_vente"])
        ws.cell(row=row_idx, column=11, value=p["fournisseur"])

    # Auto-width
    for col in ws.columns:
        max_len = max(len(str(cell.value or "")) for cell in col)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 40)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=catalogue_fischer.xlsx"}
    )
