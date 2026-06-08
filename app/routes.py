"""
routes.py — FastAPI API endpoints for the Fischer Catalog app.
"""
import os
import io
import tempfile
from fastapi import APIRouter, Query, Form, UploadFile, File, HTTPException, Body
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
from typing import Optional
from app.database import query_db, execute_db, get_db
from app.importer import import_excel
from app.smart_importer import import_excel_smart, analyze_excel_structure, SmartExcelImporter, get_target_fields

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
    reduction: float = 75.0
    notes: str = ""
    alias_of: Optional[int] = None  # product ID to link as alias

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
    reduction: Optional[float] = None
    notes: Optional[str] = None
    remove_image: Optional[bool] = False
    alias_of: Optional[int] = None  # product ID to link as alias
    unlink_alias: Optional[bool] = False  # remove from alias group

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

class SousFamilleBulkCreate(BaseModel):
    noms: list[str]
    famille_id: int

class SousFamilleUpdate(BaseModel):
    nom: Optional[str] = None
    famille_id: Optional[int] = None

class FamilleCreate(BaseModel):
    nom: str
    univers_id: int

class FamilleBulkCreate(BaseModel):
    noms: list[str]
    univers_id: int

class FamilleUpdate(BaseModel):
    nom: Optional[str] = None
    univers_id: Optional[int] = None

class UniversCreate(BaseModel):
    nom: str
    icone: str = "📦"
    ordre: int = 99

class UniversBulkCreate(BaseModel):
    noms: list[str]
    icone: str = "📦"

class UniversUpdate(BaseModel):
    nom: Optional[str] = None
    icone: Optional[str] = None
    ordre: Optional[int] = None

class ImportAction(BaseModel):
    type: str # 'univers', 'famille', 'sous_famille'
    id: Optional[int] = None
    nom: Optional[str] = None
    icone: Optional[str] = None
    ordre: Optional[int] = None
    univers_id: Optional[int] = None
    famille_id: Optional[int] = None

class ImportSelectiveApply(BaseModel):
    adds: list[ImportAction]
    updates: list[ImportAction]
    deletes: list[ImportAction]

class PackItemCreate(BaseModel):
    produit_id: int
    quantity: int = 1

class PackCreate(BaseModel):
    fournisseur_id: int
    name: str
    description: str = ""
    reduction: float = 0.0
    active: int = 1
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    items: list[PackItemCreate] = []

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

    # Recent products (exclude image blob)
    stats["recents"] = query_db("""
        SELECT p.id, p.reference, p.designation, p.tarif, p.prix_remise, p.reduction,
               sf.nom as sous_famille_nom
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
    """List products with search, filters, pagination. Search also matches alias groups."""
    conditions = []
    params = []

    # Track alias groups to include when searching
    alias_groups_to_include = []

    if search:
        # First, find all products that match the search
        s = f"%{search}%"
        # Find matching products and their alias groups
        matching_products = query_db("""
            SELECT p.id, p.alias_group_id
            FROM produits p
            LEFT JOIN sous_familles sf ON sf.id = p.sous_famille_id
            LEFT JOIN familles f ON f.id = sf.famille_id
            WHERE (p.reference LIKE ? OR p.designation LIKE ? OR sf.nom LIKE ? OR p.ean LIKE ?)
        """, [s, s, s, s])

        # Collect all alias_group_ids from matching products
        for mp in matching_products:
            if mp["alias_group_id"] and mp["alias_group_id"] not in alias_groups_to_include:
                alias_groups_to_include.append(mp["alias_group_id"])

        # Now build the main query conditions
        # Include products that match directly OR belong to an alias group with a match
        if alias_groups_to_include:
            # Search matches products directly OR products in matching alias groups
            placeholders = ",".join("?" * len(alias_groups_to_include))
            conditions.append(f"""
                ((p.reference LIKE ? OR p.designation LIKE ? OR sf.nom LIKE ? OR p.ean LIKE ?)
                 OR p.alias_group_id IN ({placeholders}))
            """)
            params.extend([s, s, s, s] + alias_groups_to_include)
        else:
            # No alias groups, just do regular search
            conditions.append("""
                (p.reference LIKE ? OR p.designation LIKE ? OR sf.nom LIKE ? OR p.ean LIKE ?)
            """)
            params.extend([s, s, s, s])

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
    valid_sorts = {"reference", "designation", "tarif", "min_commande", "uq_prix", "created_at", "reduction", "prix_remise"}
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
               p.tarif, p.prix_vente, p.reduction, p.prix_remise,
               p.alias_group_id, p.ean, p.conditionnement,
               p.notes, p.created_at, p.updated_at,
               sf.nom as sous_famille_nom,
               f.nom as famille_nom,
               u.nom as univers_nom,
               u.icone as univers_icone,
               fo.nom as fournisseur_nom,
               CASE WHEN p.image_data IS NOT NULL THEN 1 ELSE 0 END as has_image,
               (SELECT COUNT(*) FROM produits p3
                WHERE p3.alias_group_id = p.alias_group_id
                  AND p.alias_group_id IS NOT NULL
                  AND p3.id != p.id) as alias_count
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

    # Batch-load aliases for products that belong to alias groups
    alias_group_ids = set()
    product_ids_in_results = set()
    for p in produits:
        if p.get("alias_group_id"):
            alias_group_ids.add(p["alias_group_id"])
        product_ids_in_results.add(p["id"])

    aliases_by_group = {}
    if alias_group_ids:
        placeholders = ",".join("?" * len(alias_group_ids))
        all_aliases = query_db(f"""
            SELECT p.id, p.reference, p.designation, p.tarif, p.prix_remise,
                   p.reduction, p.alias_group_id, fo.nom as fournisseur_nom,
                   CASE WHEN p.image_data IS NOT NULL THEN 1 ELSE 0 END as has_image
            FROM produits p
            LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
            WHERE p.alias_group_id IN ({placeholders})
            ORDER BY fo.nom
        """, list(alias_group_ids))
        for a in all_aliases:
            gid = a["alias_group_id"]
            if gid not in aliases_by_group:
                aliases_by_group[gid] = []
            aliases_by_group[gid].append(a)

    # Attach aliases to each product (exclude self)
    enriched = []
    for p in produits:
        p_dict = dict(p)
        gid = p_dict.get("alias_group_id")
        if gid and gid in aliases_by_group:
            p_dict["aliases"] = [a for a in aliases_by_group[gid] if a["id"] != p_dict["id"]]
        else:
            p_dict["aliases"] = []
        enriched.append(p_dict)

    return {
        "produits": enriched,
        "total": total,
        "page": page,
        "per_page": per_page,
        "total_pages": (total + per_page - 1) // per_page
    }


@router.get("/produits/{product_id}")
def get_produit(product_id: int):
    """Get a single product with its aliases."""
    p = query_db("""
        SELECT p.id, p.reference, p.designation, p.sous_famille_id,
               p.fournisseur_id, p.min_commande, p.unite_prix, p.uq_prix,
               p.tarif, p.prix_vente, p.reduction, p.prix_remise,
               p.alias_group_id, p.notes, p.created_at, p.updated_at,
               sf.nom as sous_famille_nom,
               f.nom as famille_nom, f.id as famille_id,
               u.nom as univers_nom, u.id as univers_id, u.icone as univers_icone,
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

    # Attach aliases if this product belongs to a group
    result = dict(p)
    result["aliases"] = []
    if p["alias_group_id"]:
        result["aliases"] = query_db("""
            SELECT p.id, p.reference, p.designation, p.tarif, p.prix_remise,
                   p.reduction, fo.nom as fournisseur_nom
            FROM produits p
            LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
            WHERE p.alias_group_id = ? AND p.id != ?
            ORDER BY fo.nom
        """, (p["alias_group_id"], product_id))
    return result


@router.get("/produits/{product_id}/similar")
def get_similar_products(product_id: int):
    """Find similar products from other suppliers based on EAN, reference, sous-famille, designation."""
    source = query_db("""
        SELECT p.id, p.reference, p.designation, p.sous_famille_id, p.fournisseur_id, p.ean,
               fo.nom as fournisseur_nom
        FROM produits p
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        WHERE p.id = ?
    """, (product_id,), one=True)
    if not source:
        raise HTTPException(404, "Produit non trouvé")

    results = []
    seen_ids = {product_id}

    # 1. Exact EAN match (strongest)
    if source["ean"]:
        ean_matches = query_db("""
            SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente, p.prix_remise,
                   p.reduction, p.ean, p.sous_famille_id,
                   fo.nom as fournisseur_nom
            FROM produits p
            LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
            WHERE p.ean = ? AND p.id != ?
        """, (source["ean"], product_id))
        for m in ean_matches:
            if m["id"] not in seen_ids:
                seen_ids.add(m["id"])
                results.append({**dict(m), "confidence": "fort", "match_reason": "EAN identique"})

    # 2. Same reference match (strong)
    if source["reference"]:
        ref_matches = query_db("""
            SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente, p.prix_remise,
                   p.reduction, p.ean, p.sous_famille_id,
                   fo.nom as fournisseur_nom
            FROM produits p
            LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
            WHERE p.reference = ? AND p.id != ?
        """, (source["reference"], product_id))
        for m in ref_matches:
            if m["id"] not in seen_ids:
                seen_ids.add(m["id"])
                results.append({**dict(m), "confidence": "fort", "match_reason": "Référence identique"})

    # 3. Same sous-famille + similar designation (medium)
    if source["sous_famille_id"] and source["designation"]:
        # Use first 3 significant words of designation for matching
        words = [w for w in source["designation"].split() if len(w) > 2][:3]
        if words:
            like_conditions = " AND ".join(["p.designation LIKE ?" for _ in words])
            like_params = [f"%{w}%" for w in words]
            sf_matches = query_db(f"""
                SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente, p.prix_remise,
                       p.reduction, p.ean, p.sous_famille_id,
                       fo.nom as fournisseur_nom
                FROM produits p
                LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
                WHERE p.sous_famille_id = ? AND p.id != ?
                  AND {like_conditions}
                LIMIT 20
            """, [source["sous_famille_id"], product_id] + like_params)
            for m in sf_matches:
                if m["id"] not in seen_ids:
                    seen_ids.add(m["id"])
                    results.append({**dict(m), "confidence": "moyen", "match_reason": "Même sous-famille + désignation similaire"})

    # 4. Same sous-famille only (weak)
    if source["sous_famille_id"] and len(results) < 15:
        sf_only = query_db("""
            SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente, p.prix_remise,
                   p.reduction, p.ean, p.sous_famille_id,
                   fo.nom as fournisseur_nom
            FROM produits p
            LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
            WHERE p.sous_famille_id = ? AND p.id != ?
            LIMIT 20
        """, (source["sous_famille_id"], product_id))
        for m in sf_only:
            if m["id"] not in seen_ids:
                seen_ids.add(m["id"])
                results.append({**dict(m), "confidence": "faible", "match_reason": "Même sous-famille"})

    return results[:20]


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
    """Create a new product with optional image upload and alias linking."""
    import json

    # Parse JSON data
    product_data = json.loads(data)

    image_data = None
    image_type = None

    # Handle image upload
    if image:
        image_data = await image.read()
        image_type = image.content_type or 'image/png'

    # Compute prix_remise
    tarif = float(product_data.get("tarif", 0))
    reduction = float(product_data.get("reduction", 75.0))
    prix_remise = round(tarif * (1 - reduction / 100), 2)

    # Handle alias linking
    alias_of = product_data.get("alias_of")
    alias_group_id = None
    if alias_of:
        # Get the target product's alias_group_id
        target = query_db("SELECT id, alias_group_id FROM produits WHERE id = ?", (alias_of,), one=True)
        if target:
            if target["alias_group_id"]:
                alias_group_id = target["alias_group_id"]
            else:
                # Create a new group using the target product's id
                alias_group_id = target["id"]
                execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?",
                           (alias_group_id, target["id"]))

    pid = execute_db("""
        INSERT INTO produits (reference, designation, sous_famille_id, fournisseur_id,
                              min_commande, unite_prix, uq_prix, tarif, prix_vente,
                              reduction, prix_remise, alias_group_id, ean, conditionnement, notes,
                              image_data, image_type)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        product_data.get("reference"),
        product_data.get("designation"),
        product_data.get("sous_famille_id"),
        product_data.get("fournisseur_id", 1),
        product_data.get("min_commande", 1),
        product_data.get("unite_prix", 1),
        product_data.get("uq_prix", "PCE"),
        tarif,
        float(product_data.get("prix_vente", 0)),
        reduction,
        prix_remise,
        alias_group_id,
        product_data.get("ean"),
        product_data.get("conditionnement"),
        product_data.get("notes", ""),
        image_data,
        image_type
    ))

    # If this product created a new alias group, set its own alias_group_id
    if alias_of and alias_group_id:
        execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?",
                   (alias_group_id, pid))

    return {"id": pid, "message": "Produit créé avec succès"}


@router.put("/produits/{product_id}")
def update_produit(
    product_id: int,
    data: str = Form(...),  # JSON string from form data
    image: UploadFile = File(None)
):
    """Update a product with optional image upload and alias management."""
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
        'reduction': 'reduction',
        'ean': 'ean',
        'conditionnement': 'conditionnement',
        'notes': 'notes',
    }

    for json_field, db_field in field_mapping.items():
        if json_field in update_data and update_data[json_field] is not None:
            fields.append(f"{db_field} = ?")
            params.append(update_data[json_field])

    # Recompute prix_remise if tarif or reduction changed
    new_tarif = update_data.get('tarif', existing['tarif'])
    new_reduction = update_data.get('reduction', existing['reduction'])
    if new_tarif is not None and new_reduction is not None:
        prix_remise = round(float(new_tarif) * (1 - float(new_reduction) / 100), 2)
        fields.append("prix_remise = ?")
        params.append(prix_remise)

    # Handle alias linking
    if update_data.get('unlink_alias'):
        # Remove from alias group
        fields.append("alias_group_id = NULL")
        # Check if the old group has only 1 member left → remove that too
        if existing['alias_group_id']:
            remaining = query_db(
                "SELECT id FROM produits WHERE alias_group_id = ? AND id != ?",
                (existing['alias_group_id'], product_id)
            )
            if len(remaining) == 1:
                execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?",
                           (remaining[0]['id'],))
    elif 'alias_of' in update_data and update_data['alias_of']:
        alias_of = update_data['alias_of']
        target = query_db("SELECT id, alias_group_id FROM produits WHERE id = ?",
                          (alias_of,), one=True)
        if target:
            if target['alias_group_id']:
                alias_group_id = target['alias_group_id']
            else:
                alias_group_id = target['id']
                execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?",
                           (alias_group_id, target['id']))
            fields.append("alias_group_id = ?")
            params.append(alias_group_id)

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
    """Delete a product and clean up alias group if needed."""
    existing = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (product_id,), one=True)
    execute_db("DELETE FROM produits WHERE id = ?", (product_id,))

    # Clean up alias group if only 1 member remains
    if existing and existing['alias_group_id']:
        remaining = query_db(
            "SELECT id FROM produits WHERE alias_group_id = ?",
            (existing['alias_group_id'],)
        )
        if len(remaining) == 1:
            execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?",
                       (remaining[0]['id'],))

    return {"message": "Produit supprimé"}


@router.get("/produits/{product_id}/aliases")
def get_produit_aliases(product_id: int):
    """Get all aliases for a product."""
    p = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (product_id,), one=True)
    if not p:
        raise HTTPException(404, "Produit non trouvé")
    if not p['alias_group_id']:
        return []
    return query_db("""
        SELECT p.id, p.reference, p.designation, p.tarif, p.prix_remise,
               p.reduction, fo.nom as fournisseur_nom
        FROM produits p
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        WHERE p.alias_group_id = ? AND p.id != ?
        ORDER BY fo.nom
    """, (p['alias_group_id'], product_id))


@router.post("/produits/{product_id}/unlink")
def unlink_produit(product_id: int, payload: Optional[dict] = Body(None)):
    """Remove a product from its link group.
    If payload contains target_id, unlink only that target (not the source product).
    """
    existing = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (product_id,), one=True)
    if not existing:
        raise HTTPException(404, "Produit non trouvé")
    if not existing['alias_group_id']:
        return {"message": "Produit n'est pas dans un groupe de liaison"}

    old_group = existing['alias_group_id']
    to_unlink = product_id
    if payload and payload.get("target_id"):
        to_unlink = int(payload["target_id"])
        target = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (to_unlink,), one=True)
        if not target or target['alias_group_id'] != old_group:
            raise HTTPException(400, "Le produit cible n'est pas dans le même groupe")

    execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?", (to_unlink,))

    # Clean up: if only 1 member remains, remove the group
    remaining = query_db("SELECT id FROM produits WHERE alias_group_id = ?", (old_group,))
    if len(remaining) == 1:
        execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?",
                   (remaining[0]['id'],))

    return {"message": "Produit retiré du groupe de liaison"}


@router.get("/produits/{product_id}/linked")
def get_produit_linked(product_id: int):
    """Return all products linked (alias group) with full details."""
    p = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (product_id,), one=True)
    if not p:
        raise HTTPException(404, "Produit non trouvé")
    if not p['alias_group_id']:
        return []
    return query_db("""
        SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente,
               p.prix_remise, p.reduction, p.ean, p.conditionnement,
               p.fournisseur_id, fo.nom as fournisseur_nom
        FROM produits p
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        WHERE p.alias_group_id = ? AND p.id != ?
        ORDER BY fo.nom, p.reference
    """, (p['alias_group_id'], product_id))


@router.get("/produits/{product_id}/link-candidates")
def get_link_candidates(
    product_id: int,
    search: Optional[str] = None,
    fournisseur_id: Optional[int] = None,
    limit: int = 30,
):
    """Search candidates that can be linked to this product (other suppliers, not already in group)."""
    src = query_db("SELECT id, fournisseur_id, alias_group_id FROM produits WHERE id = ?",
                   (product_id,), one=True)
    if not src:
        raise HTTPException(404, "Produit non trouvé")

    # Suppliers already represented in the current group (cannot have duplicates)
    blocked_supplier_ids = {src['fournisseur_id']}
    if src['alias_group_id']:
        members = query_db(
            "SELECT fournisseur_id FROM produits WHERE alias_group_id = ?",
            (src['alias_group_id'],),
        )
        for m in members:
            if m['fournisseur_id']:
                blocked_supplier_ids.add(m['fournisseur_id'])

    sql = """
        SELECT p.id, p.reference, p.designation, p.tarif, p.prix_vente,
               p.prix_remise, p.reduction, p.ean, p.conditionnement,
               p.fournisseur_id, p.alias_group_id, fo.nom as fournisseur_nom
        FROM produits p
        LEFT JOIN fournisseurs fo ON fo.id = p.fournisseur_id
        WHERE p.id != ?
          AND p.fournisseur_id IS NOT NULL
    """
    params: list = [product_id]

    if blocked_supplier_ids:
        placeholders = ",".join("?" * len(blocked_supplier_ids))
        sql += f" AND p.fournisseur_id NOT IN ({placeholders})"
        params.extend(list(blocked_supplier_ids))

    # Exclude products already in the same group
    if src['alias_group_id']:
        sql += " AND (p.alias_group_id IS NULL OR p.alias_group_id != ?)"
        params.append(src['alias_group_id'])

    if fournisseur_id:
        sql += " AND p.fournisseur_id = ?"
        params.append(fournisseur_id)

    if search:
        like = f"%{search}%"
        sql += " AND (p.reference LIKE ? OR p.designation LIKE ? OR p.ean LIKE ?)"
        params.extend([like, like, like])

    sql += " ORDER BY fo.nom, p.designation LIMIT ?"
    params.append(limit)

    return query_db(sql, params)


@router.post("/produits/{product_id}/link")
def link_produits(product_id: int, payload: dict = Body(...)):
    """Link multiple products to this product's group.
    Rejects same-supplier conflicts. Merges groups when needed.
    """
    target_ids = payload.get("target_product_ids") or []
    if not isinstance(target_ids, list) or not target_ids:
        raise HTTPException(400, "target_product_ids requis (liste non vide)")
    target_ids = [int(t) for t in target_ids if t and int(t) != product_id]
    if not target_ids:
        raise HTTPException(400, "Aucune cible valide")

    src = query_db("SELECT id, fournisseur_id, alias_group_id FROM produits WHERE id = ?",
                   (product_id,), one=True)
    if not src:
        raise HTTPException(404, "Produit source non trouvé")
    if not src['fournisseur_id']:
        raise HTTPException(400, "Le produit source n'a pas de fournisseur")

    # Load all targets
    placeholders = ",".join("?" * len(target_ids))
    targets = query_db(
        f"SELECT id, fournisseur_id, alias_group_id, reference, designation FROM produits WHERE id IN ({placeholders})",
        target_ids,
    )
    if len(targets) != len(target_ids):
        raise HTTPException(404, "Un ou plusieurs produits cibles n'existent pas")

    # Build the working set of supplier_ids and group_ids that will be merged
    supplier_set = {src['fournisseur_id']}
    groups_to_merge: set = set()
    if src['alias_group_id']:
        groups_to_merge.add(src['alias_group_id'])

    # Validate targets: must be other suppliers, no duplicate suppliers in batch
    for t in targets:
        if not t['fournisseur_id']:
            raise HTTPException(400, f"Produit cible {t['reference']} sans fournisseur")
        if t['fournisseur_id'] in supplier_set:
            raise HTTPException(
                400,
                f"Conflit fournisseur: «{t['reference']} — {t['designation']}» partage le fournisseur d'un produit déjà dans le groupe.",
            )
        supplier_set.add(t['fournisseur_id'])
        if t['alias_group_id']:
            groups_to_merge.add(t['alias_group_id'])

    # If merging existing groups, ensure no supplier conflicts across them
    if groups_to_merge:
        gph = ",".join("?" * len(groups_to_merge))
        all_members = query_db(
            f"SELECT id, fournisseur_id, reference FROM produits WHERE alias_group_id IN ({gph})",
            list(groups_to_merge),
        )
        seen: dict = {}
        # seed with already-validated suppliers (src + new targets)
        for sid in supplier_set:
            seen[sid] = "déjà dans le groupe"
        for m in all_members:
            sid = m['fournisseur_id']
            if sid in seen and seen[sid] != m['id']:
                # OK if it's the same product; conflict if a *different* product shares supplier
                # We don't track per-product here, so just block when supplier seen twice
                pass
        # Robust check: count distinct (supplier, product) pairs and ensure each supplier appears once
        from collections import Counter
        sup_counts: Counter = Counter()
        for m in all_members:
            sup_counts[m['fournisseur_id']] += 1
        # Add src + targets to count
        sup_counts[src['fournisseur_id']] = sup_counts.get(src['fournisseur_id'], 0)
        # Count effective products per supplier in the merged group
        merged_products = list(all_members)
        # src is already counted if it had a group; otherwise add it
        if not src['alias_group_id']:
            merged_products.append({"id": src['id'], "fournisseur_id": src['fournisseur_id']})
        for t in targets:
            if not t['alias_group_id']:
                merged_products.append({"id": t['id'], "fournisseur_id": t['fournisseur_id']})
        # Deduplicate by id
        unique = {m['id']: m for m in merged_products}
        sup_final: Counter = Counter(m['fournisseur_id'] for m in unique.values())
        dups = [s for s, c in sup_final.items() if c > 1]
        if dups:
            raise HTTPException(400, "Conflit fournisseur lors de la fusion des groupes existants.")

    # Decide the target group_id
    if src['alias_group_id']:
        group_id = src['alias_group_id']
    elif any(t['alias_group_id'] for t in targets):
        group_id = next(t['alias_group_id'] for t in targets if t['alias_group_id'])
    else:
        group_id = src['id']

    # Apply: all involved products become group_id; collapse any other groups in groups_to_merge
    execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?", (group_id, src['id']))
    for t in targets:
        execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?", (group_id, t['id']))
    other_groups = [g for g in groups_to_merge if g != group_id]
    for og in other_groups:
        execute_db("UPDATE produits SET alias_group_id = ? WHERE alias_group_id = ?", (group_id, og))

    return {"message": "Produits liés", "group_id": group_id, "linked_count": len(target_ids)}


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


@router.get("/fournisseurs/{fournisseur_id}/products-count")
def get_fournisseur_products_count(fournisseur_id: int):
    """Get the number of products linked to this supplier"""
    result = query_db("SELECT COUNT(*) as count FROM produits WHERE fournisseur_id = ?", (fournisseur_id,), one=True)
    return {"count": result["count"] if result else 0}

@router.delete("/fournisseurs/{fournisseur_id}")
def delete_fournisseur(fournisseur_id: int,
                       new_fournisseur_id: Optional[int] = Query(None, alias="new_fournisseur_id"),
                       delete_products: Optional[str] = Query(None, alias="delete_products")):
    """Delete a supplier. Options: transfer products to another supplier OR delete all products."""
    # Check if products are linked
    products = query_db("SELECT id FROM produits WHERE fournisseur_id = ?", (fournisseur_id,))
    if len(products) > 0:
        if delete_products == "true":
            # Delete all products linked to this supplier
            execute_db("DELETE FROM produits WHERE fournisseur_id = ?", (fournisseur_id,))
        elif new_fournisseur_id is not None:
            # Reassign products to new supplier
            execute_db("UPDATE produits SET fournisseur_id = ? WHERE fournisseur_id = ?", (new_fournisseur_id, fournisseur_id))
        else:
            raise HTTPException(status_code=400, detail={"has_products": True, "count": len(products)})
    execute_db("DELETE FROM fournisseurs WHERE id = ?", (fournisseur_id,))
    return {"message": "Fournisseur supprimé"}


# ─── Categories Management ────────────────────────────────────────────

@router.get("/univers")
def get_univers():
    return query_db("SELECT * FROM univers ORDER BY ordre")


@router.post("/univers")
def create_univers(data: UniversCreate):
    uid = execute_db("INSERT INTO univers (nom, icone, ordre) VALUES (?, ?, ?)", (data.nom, data.icone, data.ordre))
    return {"id": uid, "message": "Univers créé"}

@router.post("/univers/bulk")
def create_univers_bulk(data: UniversBulkCreate):
    conn = get_db()
    cursor = conn.cursor()
    max_ordre = cursor.execute("SELECT MAX(ordre) as m FROM univers").fetchone()["m"]
    current_ordre = (max_ordre or 0) + 1
    ids = []
    try:
        for nom in data.noms:
            if not nom.strip(): continue
            cursor.execute("INSERT INTO univers (nom, icone, ordre) VALUES (?, ?, ?)", (nom.strip(), data.icone, current_ordre))
            ids.append(cursor.lastrowid)
            current_ordre += 1
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(400, str(e))
    finally:
        conn.close()
    return {"ids": ids, "message": f"{len(ids)} univers créés"}


@router.put("/univers/{uid}")
def update_univers(uid: int, data: UniversUpdate):
    fields = []
    params = []
    if data.nom is not None:
        fields.append("nom = ?")
        params.append(data.nom)
    if data.icone is not None:
        fields.append("icone = ?")
        params.append(data.icone)
    if data.ordre is not None:
        fields.append("ordre = ?")
        params.append(data.ordre)
    if not fields:
        return {"message": "Aucune modification fournie"}
    
    params.append(uid)
    execute_db(f"UPDATE univers SET {', '.join(fields)} WHERE id = ?", params)
    return {"message": "Univers mis à jour"}

@router.delete("/univers/{uid}")
def delete_univers(uid: int):
    execute_db("DELETE FROM univers WHERE id = ?", (uid,))
    return {"message": "Univers supprimé"}

@router.get("/univers/{uid}/impact")
def get_univers_impact(uid: int):
    """Returns the number of dependent items that will be affected by deleting this univers."""
    familles = query_db("SELECT COUNT(*) as count FROM familles WHERE univers_id = ?", (uid,), one=True)["count"]
    sous_familles = query_db("""
        SELECT COUNT(*) as count FROM sous_familles 
        WHERE famille_id IN (SELECT id FROM familles WHERE univers_id = ?)
    """, (uid,), one=True)["count"]
    produits = query_db("""
        SELECT COUNT(*) as count FROM produits 
        WHERE sous_famille_id IN (
            SELECT id FROM sous_familles WHERE famille_id IN (SELECT id FROM familles WHERE univers_id = ?)
        )
    """, (uid,), one=True)["count"]
    return {
        "familles": familles,
        "sous_familles": sous_familles,
        "produits": produits,
        "message": f"La suppression de cet univers entraînera la suppression en cascade de {familles} familles et {sous_familles} sous-familles. {produits} produits perdront leur catégorie."
    }

@router.get("/familles")
def get_familles(univers_id: Optional[int] = None):
    if univers_id:
        return query_db("SELECT * FROM familles WHERE univers_id = ? ORDER BY nom", (univers_id,))
    return query_db("SELECT * FROM familles ORDER BY nom")


@router.post("/familles")
def create_famille(data: FamilleCreate):
    fid = execute_db("INSERT INTO familles (nom, univers_id) VALUES (?, ?)", (data.nom, data.univers_id))
    return {"id": fid, "message": "Famille créée"}

@router.post("/familles/bulk")
def create_familles_bulk(data: FamilleBulkCreate):
    conn = get_db()
    cursor = conn.cursor()
    ids = []
    try:
        for nom in data.noms:
            if not nom.strip(): continue
            cursor.execute("INSERT INTO familles (nom, univers_id) VALUES (?, ?)", (nom.strip(), data.univers_id))
            ids.append(cursor.lastrowid)
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(400, str(e))
    finally:
        conn.close()
    return {"ids": ids, "message": f"{len(ids)} familles créées"}

@router.put("/familles/{fid}")
def update_famille(fid: int, data: FamilleUpdate):
    fields = []
    params = []
    if data.nom is not None:
        fields.append("nom = ?")
        params.append(data.nom)
    if data.univers_id is not None:
        fields.append("univers_id = ?")
        params.append(data.univers_id)
    if not fields:
        return {"message": "Aucune modification fournie"}
    
    params.append(fid)
    execute_db(f"UPDATE familles SET {', '.join(fields)} WHERE id = ?", params)
    return {"message": "Famille mise à jour"}

@router.delete("/familles/{fid}")
def delete_famille(fid: int):
    execute_db("DELETE FROM familles WHERE id = ?", (fid,))
    return {"message": "Famille supprimée"}

@router.get("/familles/{fid}/impact")
def get_famille_impact(fid: int):
    sous_familles = query_db("SELECT COUNT(*) as count FROM sous_familles WHERE famille_id = ?", (fid,), one=True)["count"]
    produits = query_db("SELECT COUNT(*) as count FROM produits WHERE sous_famille_id IN (SELECT id FROM sous_familles WHERE famille_id = ?)", (fid,), one=True)["count"]
    return {
        "sous_familles": sous_familles,
        "produits": produits,
        "message": f"La suppression entraînera la suppression de {sous_familles} sous-familles. {produits} produits perdront leur catégorie."
    }

@router.get("/sous-familles")
def get_sous_familles(famille_id: Optional[int] = None):
    if famille_id:
        return query_db("SELECT * FROM sous_familles WHERE famille_id = ? ORDER BY nom", (famille_id,))
    return query_db("SELECT * FROM sous_familles ORDER BY nom")


@router.post("/sous-familles")
def create_sous_famille(data: SousFamilleCreate):
    sfid = execute_db("INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)", (data.nom, data.famille_id))
    return {"id": sfid, "message": "Sous-famille créée"}

@router.post("/sous-familles/bulk")
def create_sous_familles_bulk(data: SousFamilleBulkCreate):
    conn = get_db()
    cursor = conn.cursor()
    ids = []
    try:
        for nom in data.noms:
            if not nom.strip(): continue
            cursor.execute("INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)", (nom.strip(), data.famille_id))
            ids.append(cursor.lastrowid)
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(400, str(e))
    finally:
        conn.close()
    return {"ids": ids, "message": f"{len(ids)} sous-familles créées"}

@router.put("/sous-familles/{sfid}")
def update_sous_famille(sfid: int, data: SousFamilleUpdate):
    fields = []
    params = []
    if data.nom is not None:
        fields.append("nom = ?")
        params.append(data.nom)
    if data.famille_id is not None:
        fields.append("famille_id = ?")
        params.append(data.famille_id)
    if not fields:
        return {"message": "Aucune modification fournie"}
    
    params.append(sfid)
    execute_db(f"UPDATE sous_familles SET {', '.join(fields)} WHERE id = ?", params)
    return {"message": "Sous-famille mise à jour"}

@router.delete("/sous-familles/{sfid}")
def delete_sous_famille(sfid: int):
    execute_db("DELETE FROM sous_familles WHERE id = ?", (sfid,))
    return {"message": "Sous-famille supprimée"}

@router.get("/sous-familles/{sfid}/impact")
def get_sous_famille_impact(sfid: int):
    produits = query_db("SELECT COUNT(*) as count FROM produits WHERE sous_famille_id = ?", (sfid,), one=True)["count"]
    return {
        "produits": produits,
        "message": f"{produits} produits perdront leur catégorie."
    }

# ─── Category Export/Import ────────────────────────────────────────────

@router.get("/categories/export")
def export_categories():
    """Export the category tables to a flat JSON."""
    return {
        "univers": [dict(r) for r in query_db("SELECT id, nom, icone, ordre FROM univers")],
        "familles": [dict(r) for r in query_db("SELECT id, nom, univers_id FROM familles")],
        "sous_familles": [dict(r) for r in query_db("SELECT id, nom, famille_id FROM sous_familles")]
    }

@router.post("/categories/import/analyze")
async def analyze_category_import(file: UploadFile = File(...)):
    """Analyze a flat JSON file against current categories and return a diff."""
    import json
    if not file.filename.endswith(".json"):
        raise HTTPException(400, "Le fichier doit être un JSON")
    
    try:
        content = await file.read()
        imported_data = json.loads(content)
    except Exception as e:
        raise HTTPException(400, f"Erreur de lecture du JSON: {str(e)}")

    if not isinstance(imported_data, dict) or "univers" not in imported_data:
        raise HTTPException(400, "Format invalide. Le JSON doit contenir 'univers', 'familles' et 'sous_familles'.")

    # Fetch current DB state
    db_univers = {r["id"]: dict(r) for r in query_db("SELECT id, nom, icone, ordre FROM univers")}
    db_fam = {r["id"]: dict(r) for r in query_db("SELECT id, nom, univers_id FROM familles")}
    db_sfam = {r["id"]: dict(r) for r in query_db("SELECT id, nom, famille_id FROM sous_familles")}

    diff = {
        "univers": {"added": [], "modified": [], "deleted": []},
        "familles": {"added": [], "modified": [], "deleted": []},
        "sous_familles": {"added": [], "modified": [], "deleted": []}
    }

    imported_u_ids = set()
    imported_f_ids = set()
    imported_sf_ids = set()

    # Analyze Univers
    for u in imported_data.get("univers", []):
        uid = u.get("id")
        if uid: imported_u_ids.add(uid)
        
        if uid and uid in db_univers:
            db_u = db_univers[uid]
            changes = []
            if db_u["nom"] != u["nom"]: changes.append(f"Nom: {db_u['nom']} ➔ {u['nom']}")
            if db_u["icone"] != u.get("icone", "📦"): changes.append(f"Icône: {db_u['icone']} ➔ {u.get('icone', '📦')}")
            if db_u["ordre"] != u.get("ordre", 99): changes.append(f"Ordre: {db_u['ordre']} ➔ {u.get('ordre', 99)}")
            
            if changes:
                diff["univers"]["modified"].append({
                    "id": uid, 
                    "nom": u["nom"], 
                    "changes": changes, 
                    "type": "Univers",
                    "new_data": u
                })
        else:
            diff["univers"]["added"].append({
                "nom": u["nom"], 
                "type": "Univers",
                "icone": u.get("icone", "📦"),
                "ordre": u.get("ordre", 99)
            })

    # Detect deleted Univers
    for uid, db_u in db_univers.items():
        if uid not in imported_u_ids:
            # Impact analysis for deletion
            nb_prod = query_db("""
                SELECT COUNT(*) as c FROM produits 
                WHERE sous_famille_id IN (
                    SELECT id FROM sous_familles WHERE famille_id IN (
                        SELECT id FROM familles WHERE univers_id = ?
                    )
                )
            """, (uid,), one=True)["c"]
            diff["univers"]["deleted"].append({"id": uid, "nom": db_u["nom"], "nb_produits": nb_prod, "type": "Univers"})

    # Analyze Familles
    for f in imported_data.get("familles", []):
        fid = f.get("id")
        if fid: imported_f_ids.add(fid)
        
        if fid and fid in db_fam:
            db_f = db_fam[fid]
            changes = []
            if db_f["nom"] != f["nom"]: changes.append(f"Nom: {db_f['nom']} ➔ {f['nom']}")
            if db_f["univers_id"] != f["univers_id"]: changes.append(f"Parent Univers: {db_f['univers_id']} ➔ {f['univers_id']}")
            
            if changes:
                diff["familles"]["modified"].append({
                    "id": fid, 
                    "nom": f["nom"], 
                    "changes": changes, 
                    "type": "Famille",
                    "new_data": f
                })
        else:
            diff["familles"]["added"].append({
                "nom": f["nom"], 
                "type": "Famille",
                "univers_id": f["univers_id"]
            })

    # Detect deleted Familles
    for fid, db_f in db_fam.items():
        if fid not in imported_f_ids:
            nb_prod = query_db("""
                SELECT COUNT(*) as c FROM produits 
                WHERE sous_famille_id IN (SELECT id FROM sous_familles WHERE famille_id = ?)
            """, (fid,), one=True)["c"]
            diff["familles"]["deleted"].append({"id": fid, "nom": db_f["nom"], "nb_produits": nb_prod, "type": "Famille"})

    # Analyze Sous-Familles
    for sf in imported_data.get("sous_familles", []):
        sfid = sf.get("id")
        if sfid: imported_sf_ids.add(sfid)
        
        if sfid and sfid in db_sfam:
            db_sf = db_sfam[sfid]
            changes = []
            if db_sf["nom"] != sf["nom"]: changes.append(f"Nom: {db_sf['nom']} ➔ {sf['nom']}")
            if db_sf["famille_id"] != sf["famille_id"]: changes.append(f"Parent Famille: {db_sf['famille_id']} ➔ {sf['famille_id']}")
            
            if changes:
                diff["sous_familles"]["modified"].append({
                    "id": sfid, 
                    "nom": sf["nom"], 
                    "changes": changes, 
                    "type": "Sous-famille",
                    "new_data": sf
                })
        else:
            diff["sous_familles"]["added"].append({
                "nom": sf["nom"], 
                "type": "Sous-famille",
                "famille_id": sf["famille_id"]
            })

    # Detect deleted Sous-Familles
    for sfid, db_sf in db_sfam.items():
        if sfid not in imported_sf_ids:
            nb_prod = query_db("SELECT COUNT(*) as c FROM produits WHERE sous_famille_id = ?", (sfid,), one=True)["c"]
            diff["sous_familles"]["deleted"].append({"id": sfid, "nom": db_sf["nom"], "nb_produits": nb_prod, "type": "Sous-famille"})

    return {
        "db_stats": {"univers": len(db_univers), "familles": len(db_fam), "sous_familles": len(db_sfam)},
        "import_stats": {
            "univers": len(imported_data.get("univers", [])),
            "familles": len(imported_data.get("familles", [])),
            "sous_familles": len(imported_data.get("sous_familles", []))
        },
        "diff": diff,
        "message": "Analyse terminée. L'import va mettre à jour la base selon les changements détectés ci-dessous."
    }

@router.post("/categories/import/apply")
def apply_category_import_selective(data: ImportSelectiveApply):
    """Apply specific category actions selected by the user."""
    conn = get_db()
    cursor = conn.cursor()
    
    stats = {"created": 0, "updated": 0, "deleted": 0}
             
    try:
        # 1. Handle Deletions first
        for d in data.deletes:
            if d.type == 'univers':
                cursor.execute("DELETE FROM univers WHERE id = ?", (d.id,))
            elif d.type == 'famille':
                cursor.execute("DELETE FROM familles WHERE id = ?", (d.id,))
            elif d.type == 'sous_famille':
                cursor.execute("DELETE FROM sous_familles WHERE id = ?", (d.id,))
            stats["deleted"] += 1

        # 2. Handle Updates
        for u in data.updates:
            if u.type == 'univers':
                cursor.execute("UPDATE univers SET nom = ?, icone = ?, ordre = ? WHERE id = ?", 
                               (u.nom, u.icone or "📦", u.ordre or 99, u.id))
            elif u.type == 'famille':
                cursor.execute("UPDATE familles SET nom = ?, univers_id = ? WHERE id = ?", 
                               (u.nom, u.univers_id, u.id))
            elif u.type == 'sous_famille':
                cursor.execute("UPDATE sous_familles SET nom = ?, famille_id = ? WHERE id = ?", 
                               (u.nom, u.famille_id, u.id))
            stats["updated"] += 1

        # 3. Handle Additions
        # We need to be careful with parent IDs for new families/sub-families.
        # This implementation assumes parent IDs for 'adds' are already known (from file) or correctly passed.
        for a in data.adds:
            if a.type == 'univers':
                cursor.execute("INSERT INTO univers (nom, icone, ordre) VALUES (?, ?, ?)", 
                               (a.nom, a.icone or "📦", a.ordre or 99))
            elif a.type == 'famille':
                cursor.execute("INSERT INTO familles (nom, univers_id) VALUES (?, ?)", 
                               (a.nom, a.univers_id))
            elif a.type == 'sous_famille':
                cursor.execute("INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)", 
                               (a.nom, a.famille_id))
            stats["created"] += 1

        conn.commit()
        return {"message": "Synchronisation sélective réussie", "stats": stats}
    except Exception as e:
        conn.rollback()
        raise HTTPException(500, f"Erreur lors de l'application: {str(e)}")
    finally:
        conn.close()

# ─── Excel Import / Export ─────────────────────────────────────────────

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


@router.post("/import/smart/analyze")
async def analyze_import_file(file: UploadFile = File(...)):
    """Analyze an Excel file structure before import - returns detected mappings."""
    if not file.filename.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Format non supporté. Utilisez .xlsx")

    content = await file.read()
    tmp_path = os.path.join(tempfile.gettempdir(), "import_analyze.xlsx")
    with open(tmp_path, "wb") as f:
        f.write(content)

    try:
        analysis = analyze_excel_structure(tmp_path)
        return analysis
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@router.get("/import/smart/fields")
def get_import_fields():
    """Get metadata about target import fields."""
    return get_target_fields()


@router.post("/import/smart")
async def import_file_smart(
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Form(None),
    custom_mappings: Optional[str] = Form(None)
):
    """
    Smart import an Excel file with automatic column detection.
    Optionally accepts custom_mappings as JSON string.
    """
    if not file.filename.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Format non supporté. Utilisez .xlsx")

    content = await file.read()
    tmp_path = os.path.join(tempfile.gettempdir(), "import_smart.xlsx")
    with open(tmp_path, "wb") as f:
        f.write(content)

    try:
        importer = SmartExcelImporter()

        # Parse custom mappings if provided
        mappings = None
        if custom_mappings:
            import json
            mappings = json.loads(custom_mappings)

        stats = importer.import_excel_smart(
            tmp_path,
            sheet_name=sheet_name,
            custom_mappings=mappings
        )
        return stats
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

# ─── Packs & Offers ───────────────────────────────────────────────────

@router.get("/packs")
def get_packs(fournisseur_id: Optional[int] = None, product_ids: Optional[str] = None):
    """List packs with their product counts. Optionally filter by product_ids (comma-separated)."""
    query = "SELECT p.*, f.nom as fournisseur_nom, (SELECT COUNT(*) FROM pack_items pi WHERE pi.pack_id = p.id) as item_count FROM packs p JOIN fournisseurs f ON p.fournisseur_id = f.id"
    conditions = []
    params = []
    if fournisseur_id:
        conditions.append("p.fournisseur_id = ?")
        params.append(fournisseur_id)
    if product_ids:
        ids = [int(x) for x in product_ids.split(",") if x.strip().isdigit()]
        if ids:
            placeholders = ",".join("?" * len(ids))
            conditions.append(f"p.id IN (SELECT DISTINCT pi2.pack_id FROM pack_items pi2 WHERE pi2.produit_id IN ({placeholders}))")
            params.extend(ids)
    if conditions:
        query += " WHERE " + " AND ".join(conditions)
    query += " ORDER BY p.created_at DESC"
    return query_db(query, params)

@router.get("/packs/{pack_id}")
def get_pack(pack_id: int):
    """Get a pack and its items."""
    pack = query_db("SELECT * FROM packs WHERE id = ?", (pack_id,), one=True)
    if not pack:
        raise HTTPException(404, "Pack non trouvé")
    
    items = query_db("""
        SELECT pi.*, p.reference, p.designation, p.tarif, p.prix_vente, p.prix_remise, p.fournisseur_id
        FROM pack_items pi
        JOIN produits p ON pi.produit_id = p.id
        WHERE pi.pack_id = ?
    """, (pack_id,))
    
    pack["items"] = items
    return pack

@router.post("/packs")
def create_pack(pack: PackCreate):
    """Create a new pack with items."""
    pack_id = execute_db("""
        INSERT INTO packs (fournisseur_id, name, description, reduction, active, start_date, end_date)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (pack.fournisseur_id, pack.name, pack.description, pack.reduction, pack.active, pack.start_date, pack.end_date))
    
    for item in pack.items:
        execute_db("INSERT INTO pack_items (pack_id, produit_id, quantity) VALUES (?, ?, ?)",
                   (pack_id, item.produit_id, item.quantity))
    
    return {"id": pack_id, "message": "Pack créé"}

@router.put("/packs/{pack_id}")
def update_pack(pack_id: int, pack: PackCreate):
    """Update a pack and its items."""
    existing = query_db("SELECT * FROM packs WHERE id = ?", (pack_id,), one=True)
    if not existing:
        raise HTTPException(404, "Pack non trouvé")
    
    execute_db("""
        UPDATE packs SET fournisseur_id = ?, name = ?, description = ?, reduction = ?, active = ?, start_date = ?, end_date = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    """, (pack.fournisseur_id, pack.name, pack.description, pack.reduction, pack.active, pack.start_date, pack.end_date, pack_id))
    
    execute_db("DELETE FROM pack_items WHERE pack_id = ?", (pack_id,))
    
    for item in pack.items:
        execute_db("INSERT INTO pack_items (pack_id, produit_id, quantity) VALUES (?, ?, ?)",
                   (pack_id, item.produit_id, item.quantity))
    
    return {"message": "Pack mis à jour"}

@router.delete("/packs/{pack_id}")
def delete_pack(pack_id: int):
    """Delete a pack (cascades to pack_items, but leaves products intact)."""
    execute_db("DELETE FROM packs WHERE id = ?", (pack_id,))
    return {"message": "Pack supprimé"}

# --- NEW STAGING IMPORT ENDPOINTS ---

@router.post("/import/v2/session")
async def import_file_session(
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Form(None),
    custom_mappings: Optional[str] = Form(None),
    fournisseur_id: Optional[int] = Form(None)
):
    """
    Step 1: Upload and stage the Excel file. Returns a session ID.
    """
    if not file.filename.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Format non supporté. Utilisez .xlsx")

    content = await file.read()
    # CRITICAL: preserve original filename so detect_fournisseur can match patterns
    safe_name = file.filename.replace("/", "_").replace("\\", "_")
    tmp_path = os.path.join(tempfile.gettempdir(), safe_name)
    with open(tmp_path, "wb") as f:
        f.write(content)

    try:
        importer = SmartExcelImporter()
        mappings = None
        if custom_mappings:
            import json
            mappings = json.loads(custom_mappings)

        session_id = importer.stage_excel_import(
            tmp_path,
            sheet_name=sheet_name,
            custom_mappings=mappings,
            fournisseur_id=fournisseur_id
        )
        return {"session_id": session_id}
    except ValueError as ve:
        raise HTTPException(400, str(ve))
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(500, f"Erreur d'importation: {str(e)}")
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@router.get("/import/sessions/{session_id}")
def get_import_session(session_id: str):
    """
    Step 2: Get session details, category extraction, and conflicts.
    """
    import json
    session = query_db("SELECT * FROM import_sessions WHERE id = ?", (session_id,), one=True)
    if not session:
        raise HTTPException(404, "Session introuvable")
    
    session_dict = dict(session)
    if session_dict["nouvelles_categories"]:
        session_dict["nouvelles_categories"] = json.loads(session_dict["nouvelles_categories"])
        
    if session_dict.get("mapping_report"):
        session_dict["mapping_report"] = json.loads(session_dict["mapping_report"])

    # Get conflicts
    conflicts_raw = query_db("""
        SELECT c.id as conflict_id, c.type_conflit, c.resolution, 
               sr.raw_data as staging_data, sr.ligne_excel,
               p.reference as ex_reference, p.designation as ex_designation,
               p.id as ex_produit_id, fo.nom as ex_fournisseur
        FROM import_conflicts c
        JOIN staging_rows sr ON c.staging_row_id = sr.id
        JOIN produits p ON c.produit_existant_id = p.id
        LEFT JOIN fournisseurs fo ON p.fournisseur_id = fo.id
        WHERE c.session_id = ?
    """, (session_id,))
    
    conflicts = []
    for c in conflicts_raw:
        c_dict = dict(c)
        c_dict["staging_data"] = json.loads(c_dict["staging_data"])
        conflicts.append(c_dict)
    
    session_dict["conflicts"] = conflicts
    
    # Get top valid rows for preview
    preview_raw = query_db("""
        SELECT ligne_excel, raw_data 
        FROM staging_rows 
        WHERE session_id = ? AND status = 'valid' 
        LIMIT 10
    """, (session_id,))
    
    preview = []
    for p in preview_raw:
        preview.append({
            "ligne_excel": p["ligne_excel"],
            "data": json.loads(p["raw_data"])
        })
    session_dict["preview"] = preview

    # Check unresolvable conflicts? Actually, we'll let UI choose.
    return session_dict


@router.post("/import/sessions/{session_id}/conflicts/{conflict_id}")
def resolve_conflict(session_id: str, conflict_id: int, request: dict):
    """
    Update the resolution of a specific conflict: 'ignore', 'update', 'create_alias'.
    """
    resolution = request.get("resolution", "ignore")
    # Actually saving it so the commit phase picks it up
    execute_db("UPDATE import_conflicts SET resolution = ? WHERE id = ? AND session_id = ?", 
               (resolution, conflict_id, session_id))
    return {"status": "ok"}


@router.post("/import/sessions/{session_id}/commit")
def commit_import_session(session_id: str):
    """
    Step 3: Commit all valid rows and applying resolved conflicts to database.
    """
    import json
    session = query_db("SELECT * FROM import_sessions WHERE id = ?", (session_id,), one=True)
    if not session:
        raise HTTPException(404, "Session introuvable")
    if session["status"] == "completed":
        raise HTTPException(400, "Session déjà validée")

    fournisseur_id = session["fournisseur_id"]

    # All rows to process
    rows = query_db("SELECT * FROM staging_rows WHERE session_id = ?", (session_id,))
    
    # Map conflicts to staging_row_id
    conflicts_raw = query_db("SELECT * FROM import_conflicts WHERE session_id = ?", (session_id,))
    conflicts_by_row = {c["staging_row_id"]: c for c in conflicts_raw}

    stats = {"imported": 0, "ignored": 0, "updated": 0, "errors": 0}

    # Helper function from importer (recreated here briefly)
    from app.smart_importer import extract_category_from_context, KNOWN_SUPPLIERS

    # Try mapping supplier name to supplier key
    supplier_name = session["detected_fournisseur_nom"]
    supplier_key = "unknown"
    for k, v in KNOWN_SUPPLIERS.items():
        if v["name"] == supplier_name:
            supplier_key = k
            break

    # Initialize stats for creating categories implicitly if needed.
    # Note: We assume the UI didn't block new categories, we just create them.

    for row in rows:
        if row["status"] != "valid":
             if row["status"] == "error": stats["errors"] += 1
             continue
        
        # Check if row has conflict and what resolution is
        resolution = "insert"
        produit_existant_id = None
        if row["id"] in conflicts_by_row:
             c = conflicts_by_row[row["id"]]
             if c["resolution"] == "pending" or c["resolution"] == "ignore":
                 stats["ignored"] += 1
                 continue # Ignore insertion
             resolution = c["resolution"]
             produit_existant_id = c["produit_existant_id"]
             
        # Parse data
        data = json.loads(row["raw_data"])
        
        # Get target ids
        sf_id = None
        sheet_name = row["sheet_name"]
        cat_source = row["source_categorie"] or sheet_name

        if cat_source:
            univers_name, famille_name, sf_name = extract_category_from_context(
                data, sheet_name, supplier_key, cat_source
            )
            row_u = query_db("SELECT id FROM univers WHERE nom = ?", (univers_name,), one=True)
            u_id = row_u["id"] if row_u else execute_db("INSERT INTO univers (nom) VALUES (?)", (univers_name,))
            
            row_f = query_db("SELECT id FROM familles WHERE nom = ? AND univers_id = ?", (famille_name, u_id), one=True)
            f_id = row_f["id"] if row_f else execute_db("INSERT INTO familles (nom, univers_id) VALUES (?, ?)", (famille_name, u_id))
            
            row_sf = query_db("SELECT id FROM sous_familles WHERE nom = ? AND famille_id = ?", (sf_name, f_id), one=True)
            sf_id = row_sf["id"] if row_sf else execute_db("INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)", (sf_name, f_id))

        tarif = float(data.get("tarif", 0) or 0)
        reduction = 75.0
        prix_remise = round(tarif * (1 - reduction / 100), 2)
        
        if resolution == "insert":
            execute_db("""
                INSERT INTO produits
                    (reference, designation, sous_famille_id, fournisseur_id,
                     min_commande, unite_prix, uq_prix, tarif, prix_vente,
                     reduction, prix_remise, ean, conditionnement, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                data.get("reference", ""), data.get("designation", ""), sf_id, fournisseur_id,
                int(data.get("min_commande", 1) or 1), float(data.get("unite_prix", 1) or 1),
                data.get("uq_prix", "PCE") or "PCE", tarif, 0, reduction, prix_remise,
                data.get("ean", "") or "", data.get("conditionnement", "") or "", ""
            ))
            stats["imported"] += 1

        elif resolution == "update":
            execute_db("""
                UPDATE produits
                SET tarif = ?, prix_remise = ?, designation = ?
                WHERE id = ?
            """, (tarif, prix_remise, data.get("designation", ""), produit_existant_id))
            stats["updated"] += 1

        elif resolution == "create_alias":
            # The new target product gets the alias group of the existing one
            target_p = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (produit_existant_id,), one=True)
            group_id = target_p["alias_group_id"] if target_p and target_p["alias_group_id"] else produit_existant_id
            
            # Ensure the target itself has group_id assigned if it didn't
            if target_p and not target_p["alias_group_id"]:
                execute_db("UPDATE produits SET alias_group_id = ? WHERE id = ?", (group_id, produit_existant_id))
                
            execute_db("""
                INSERT INTO produits
                    (reference, designation, sous_famille_id, fournisseur_id,
                     min_commande, unite_prix, uq_prix, tarif, prix_vente,
                     reduction, prix_remise, ean, conditionnement, notes, alias_group_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                data.get("reference", ""), data.get("designation", ""), sf_id, fournisseur_id,
                int(data.get("min_commande", 1) or 1), float(data.get("unite_prix", 1) or 1),
                data.get("uq_prix", "PCE") or "PCE", tarif, 0, reduction, prix_remise,
                data.get("ean", "") or "", data.get("conditionnement", "") or "", "", group_id
            ))
            stats["imported"] += 1

    execute_db("UPDATE import_sessions SET status = 'completed' WHERE id = ?", (session_id,))
    
    return stats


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

# ─── JSON Export / Import (Produits only) ─────────────────────────────

import json as _json
import base64 as _b64
from datetime import datetime as _dt


@router.get("/export/products")
def export_products_json():
    """Export the produits table as a downloadable JSON file.

    Every column and ID is preserved exactly as in the DB.
    Re-importing this file via POST /api/import/json restores the products.
    """

    produits = query_db("""
        SELECT id, reference, designation, sous_famille_id, fournisseur_id,
               min_commande, unite_prix, uq_prix, tarif, prix_vente,
               reduction, prix_remise, alias_group_id, ean, conditionnement,
               notes, image_data, image_type, created_at, updated_at
        FROM produits ORDER BY id
    """)

    produits_out = []
    for p in produits:
        row = dict(p)
        # Encode image as base64 string (or null)
        if row.get("image_data") and isinstance(row["image_data"], (bytes, bytearray)):
            row["image_base64"] = _b64.b64encode(row["image_data"]).decode("ascii")
        else:
            row["image_base64"] = None
        del row["image_data"]
        produits_out.append(row)

    now = _dt.now().strftime("%Y-%m-%d %H:%M:%S")
    payload = {
        "_format": "tvis_produits_v1",
        "_exported_at": now,
        "total": len(produits_out),
        "produits": produits_out,
    }

    content = _json.dumps(payload, ensure_ascii=False, indent=2, default=str)
    ts = _dt.now().strftime("%Y%m%d_%H%M%S")
    filename = f"produits_{ts}.json"

    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.post("/import/json")
async def import_products_json(file: UploadFile = File(...)):
    """Import a previously exported products JSON file.

    This replaces ALL products in the database.
    The JSON must have the `_format: tvis_produits_v1` marker.
    """
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Fichier vide")

    try:
        data = _json.loads(content)
    except _json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"JSON invalide: {e}")

    fmt = data.get("_format")
    if fmt != "tvis_produits_v1":
        raise HTTPException(
            status_code=400,
            detail=f"Format non reconnu (attendu: tvis_produits_v1, reçu: {fmt})",
        )

    produits_list = data.get("produits", [])
    if not produits_list:
        raise HTTPException(status_code=400, detail="Aucun produit dans le fichier")

    conn = get_db()
    try:
        cur = conn.cursor()

        # Clear existing products (pack_items has FK on produits)
        cur.execute("DELETE FROM pack_items")
        cur.execute("DELETE FROM produits")

        count = 0
        for p in produits_list:
            # Decode image from base64 if present
            image_data = None
            if p.get("image_base64"):
                try:
                    image_data = _b64.b64decode(p["image_base64"])
                except Exception:
                    image_data = None

            cur.execute("""
                INSERT INTO produits (
                    id, reference, designation, sous_famille_id, fournisseur_id,
                    min_commande, unite_prix, uq_prix, tarif, prix_vente,
                    reduction, prix_remise, alias_group_id, ean, conditionnement,
                    notes, image_data, image_type, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                p["id"], p.get("reference"), p.get("designation"),
                p.get("sous_famille_id"), p.get("fournisseur_id"),
                p.get("min_commande", 1), p.get("unite_prix", 1),
                p.get("uq_prix", "PCE"), p.get("tarif", 0),
                p.get("prix_vente", 0), p.get("reduction", 75.0),
                p.get("prix_remise", 0), p.get("alias_group_id"),
                p.get("ean"), p.get("conditionnement"),
                p.get("notes", ""), image_data, p.get("image_type"),
                p.get("created_at"), p.get("updated_at"),
            ))
            count += 1

        # Reset autoincrement for produits
        cur.execute("DELETE FROM sqlite_sequence WHERE name = 'produits'")
        max_row = cur.execute("SELECT MAX(id) as m FROM produits").fetchone()
        max_id = max_row["m"] if max_row and max_row["m"] else 0
        if max_id:
            cur.execute("INSERT INTO sqlite_sequence (name, seq) VALUES ('produits', ?)", (max_id,))

        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Erreur d'import: {e}")
    finally:
        conn.close()

    return {
        "message": f"Import terminé : {count} produits restaurés",
        "stats": {"produits": count},
    }


# ─── Selective Product Import (Analyze + Apply) ──────────────────────

COMPARE_FIELDS = [
    "reference", "designation", "sous_famille_id", "fournisseur_id",
    "min_commande", "unite_prix", "uq_prix", "tarif", "prix_vente",
    "reduction", "prix_remise", "alias_group_id", "ean",
    "conditionnement", "notes",
]

FIELD_LABELS = {
    "reference": "Référence", "designation": "Désignation",
    "sous_famille_id": "Sous-famille", "fournisseur_id": "Fournisseur",
    "min_commande": "Min commande", "unite_prix": "Unité prix",
    "uq_prix": "UQ Prix", "tarif": "Tarif", "prix_vente": "Prix vente",
    "reduction": "Réduction %", "prix_remise": "Prix remisé",
    "alias_group_id": "Groupe alias", "ean": "EAN",
    "conditionnement": "Conditionnement", "notes": "Notes",
}


@router.post("/produits/import/analyze")
async def analyze_product_import(file: UploadFile = File(...)):
    """Analyze a tvis_produits_v1 JSON file against current products and return a diff."""
    if not file.filename.endswith(".json"):
        raise HTTPException(400, "Le fichier doit être un JSON")

    try:
        raw = await file.read()
        data = _json.loads(raw)
    except Exception as e:
        raise HTTPException(400, f"Erreur de lecture du JSON: {e}")

    fmt = data.get("_format")
    if fmt != "tvis_produits_v1":
        raise HTTPException(400, f"Format non reconnu (attendu: tvis_produits_v1, reçu: {fmt})")

    imported_products = data.get("produits", [])
    if not imported_products:
        raise HTTPException(400, "Aucun produit dans le fichier")

    # Fetch current DB state (exclude image blob for performance)
    db_rows = query_db("""
        SELECT id, reference, designation, sous_famille_id, fournisseur_id,
               min_commande, unite_prix, uq_prix, tarif, prix_vente,
               reduction, prix_remise, alias_group_id, ean, conditionnement,
               notes, image_type
        FROM produits ORDER BY id
    """)
    db_by_id = {r["id"]: dict(r) for r in db_rows}

    imported_ids = set()
    added = []
    modified = []
    unchanged = 0

    for p in imported_products:
        pid = p.get("id")
        if pid is None:
            # Product without ID = always new
            added.append({
                "id": None,
                "reference": p.get("reference", ""),
                "designation": p.get("designation", ""),
                "tarif": p.get("tarif", 0),
                "_data": p,
            })
            continue

        imported_ids.add(pid)

        if pid in db_by_id:
            db_p = db_by_id[pid]
            changes = []
            for field in COMPARE_FIELDS:
                old_val = db_p.get(field)
                new_val = p.get(field)
                # Normalize None vs empty string
                if old_val is None:
                    old_val = ""
                if new_val is None:
                    new_val = ""
                # Normalize numeric precision
                if isinstance(old_val, float) and isinstance(new_val, (int, float)):
                    if round(old_val, 4) == round(float(new_val), 4):
                        continue
                elif str(old_val) == str(new_val):
                    continue

                label = FIELD_LABELS.get(field, field)
                # Truncate long values for display
                old_disp = str(old_val)[:50]
                new_disp = str(new_val)[:50]
                changes.append({
                    "field": field,
                    "label": label,
                    "old": old_disp,
                    "new": new_disp,
                })

            if changes:
                modified.append({
                    "id": pid,
                    "reference": p.get("reference", db_p.get("reference", "")),
                    "designation": p.get("designation", db_p.get("designation", "")),
                    "changes": changes,
                    "_data": p,
                })
            else:
                unchanged += 1
        else:
            added.append({
                "id": pid,
                "reference": p.get("reference", ""),
                "designation": p.get("designation", ""),
                "tarif": p.get("tarif", 0),
                "_data": p,
            })

    # Detect deletions (in DB but not in JSON)
    deleted = []
    for pid, db_p in db_by_id.items():
        if pid not in imported_ids:
            deleted.append({
                "id": pid,
                "reference": db_p.get("reference", ""),
                "designation": db_p.get("designation", ""),
                "tarif": db_p.get("tarif", 0),
            })

    return {
        "db_stats": {"total": len(db_by_id)},
        "import_stats": {"total": len(imported_products)},
        "diff": {
            "added": added,
            "modified": modified,
            "deleted": deleted,
            "unchanged": unchanged,
        },
        "message": f"Analyse terminée : {len(added)} ajouts, {len(modified)} modifications, {len(deleted)} suppressions, {unchanged} inchangés.",
    }


class ProductImportApply(BaseModel):
    add_ids: list = []        # list of indexes into the 'added' array
    update_ids: list[int] = []    # list of product IDs to update
    delete_ids: list[int] = []    # list of product IDs to delete
    source_data: dict = {}    # the full import data (with _format + produits)


@router.post("/produits/import/apply")
def apply_product_import(payload: ProductImportApply):
    """Apply selected product import actions."""
    source = payload.source_data
    fmt = source.get("_format")
    if fmt != "tvis_produits_v1":
        raise HTTPException(400, "source_data doit contenir le JSON d'import original (tvis_produits_v1)")

    produits_list = source.get("produits", [])
    # Index by id for quick lookup
    by_id = {}
    no_id_list = []
    for p in produits_list:
        pid = p.get("id")
        if pid is not None:
            by_id[pid] = p
        else:
            no_id_list.append(p)

    conn = get_db()
    cur = conn.cursor()
    stats = {"created": 0, "updated": 0, "deleted": 0}

    try:
        # 1. Deletions
        for pid in payload.delete_ids:
            cur.execute("DELETE FROM pack_items WHERE produit_id = ?", (pid,))
            cur.execute("DELETE FROM produits WHERE id = ?", (pid,))
            stats["deleted"] += 1

        # 2. Updates
        for pid in payload.update_ids:
            p = by_id.get(pid)
            if not p:
                continue

            image_data = None
            if p.get("image_base64"):
                try:
                    image_data = _b64.b64decode(p["image_base64"])
                except Exception:
                    image_data = None

            # Only update image if a new one is provided
            if image_data is not None:
                cur.execute("""
                    UPDATE produits SET
                        reference=?, designation=?, sous_famille_id=?, fournisseur_id=?,
                        min_commande=?, unite_prix=?, uq_prix=?, tarif=?, prix_vente=?,
                        reduction=?, prix_remise=?, alias_group_id=?, ean=?, conditionnement=?,
                        notes=?, image_data=?, image_type=?, updated_at=CURRENT_TIMESTAMP
                    WHERE id=?
                """, (
                    p.get("reference"), p.get("designation"),
                    p.get("sous_famille_id"), p.get("fournisseur_id"),
                    p.get("min_commande", 1), p.get("unite_prix", 1),
                    p.get("uq_prix", "PCE"), p.get("tarif", 0),
                    p.get("prix_vente", 0), p.get("reduction", 75.0),
                    p.get("prix_remise", 0), p.get("alias_group_id"),
                    p.get("ean"), p.get("conditionnement"),
                    p.get("notes", ""), image_data, p.get("image_type"),
                    pid,
                ))
            else:
                cur.execute("""
                    UPDATE produits SET
                        reference=?, designation=?, sous_famille_id=?, fournisseur_id=?,
                        min_commande=?, unite_prix=?, uq_prix=?, tarif=?, prix_vente=?,
                        reduction=?, prix_remise=?, alias_group_id=?, ean=?, conditionnement=?,
                        notes=?, updated_at=CURRENT_TIMESTAMP
                    WHERE id=?
                """, (
                    p.get("reference"), p.get("designation"),
                    p.get("sous_famille_id"), p.get("fournisseur_id"),
                    p.get("min_commande", 1), p.get("unite_prix", 1),
                    p.get("uq_prix", "PCE"), p.get("tarif", 0),
                    p.get("prix_vente", 0), p.get("reduction", 75.0),
                    p.get("prix_remise", 0), p.get("alias_group_id"),
                    p.get("ean"), p.get("conditionnement"),
                    p.get("notes", ""),
                    pid,
                ))
            stats["updated"] += 1

        # 3. Additions
        for add_idx in payload.add_ids:
            # add_idx can be an int (index) or a product id
            p = None
            if isinstance(add_idx, int) and add_idx in by_id:
                p = by_id[add_idx]
            elif isinstance(add_idx, int) and 0 <= add_idx < len(no_id_list):
                p = no_id_list[add_idx]
            # Also try looking up directly
            if p is None:
                for prod in produits_list:
                    if prod.get("id") == add_idx:
                        p = prod
                        break
            if p is None:
                continue

            image_data = None
            if p.get("image_base64"):
                try:
                    image_data = _b64.b64decode(p["image_base64"])
                except Exception:
                    image_data = None

            pid = p.get("id")
            if pid:
                cur.execute("""
                    INSERT INTO produits (
                        id, reference, designation, sous_famille_id, fournisseur_id,
                        min_commande, unite_prix, uq_prix, tarif, prix_vente,
                        reduction, prix_remise, alias_group_id, ean, conditionnement,
                        notes, image_data, image_type, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    pid, p.get("reference"), p.get("designation"),
                    p.get("sous_famille_id"), p.get("fournisseur_id"),
                    p.get("min_commande", 1), p.get("unite_prix", 1),
                    p.get("uq_prix", "PCE"), p.get("tarif", 0),
                    p.get("prix_vente", 0), p.get("reduction", 75.0),
                    p.get("prix_remise", 0), p.get("alias_group_id"),
                    p.get("ean"), p.get("conditionnement"),
                    p.get("notes", ""), image_data, p.get("image_type"),
                    p.get("created_at"), p.get("updated_at"),
                ))
            else:
                cur.execute("""
                    INSERT INTO produits (
                        reference, designation, sous_famille_id, fournisseur_id,
                        min_commande, unite_prix, uq_prix, tarif, prix_vente,
                        reduction, prix_remise, alias_group_id, ean, conditionnement,
                        notes, image_data, image_type
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    p.get("reference"), p.get("designation"),
                    p.get("sous_famille_id"), p.get("fournisseur_id"),
                    p.get("min_commande", 1), p.get("unite_prix", 1),
                    p.get("uq_prix", "PCE"), p.get("tarif", 0),
                    p.get("prix_vente", 0), p.get("reduction", 75.0),
                    p.get("prix_remise", 0), p.get("alias_group_id"),
                    p.get("ean"), p.get("conditionnement"),
                    p.get("notes", ""), image_data, p.get("image_type"),
                ))
            stats["created"] += 1

        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(500, f"Erreur lors de l'application: {e}")
    finally:
        conn.close()

    return {
        "message": f"Synchronisation terminée : {stats['created']} créés, {stats['updated']} mis à jour, {stats['deleted']} supprimés",
        "stats": stats,
    }


@router.get("/export/imports")
def export_imports_json():
    """Export all wizard import sessions with staging data as JSON."""
    # Wizard sessions (imp_*)
    sessions = query_db("""
        SELECT s.id, s.state, s.fournisseur_detected_name, s.fournisseur_id,
               s.fournisseur_resolution, s.active_sheet, s.stats_json,
               s.created_by, s.created_at, s.updated_at
        FROM imp_sessions s
        ORDER BY datetime(s.updated_at) DESC
    """)

    result_sessions = []
    for sess in sessions:
        sid = sess["id"]

        # File info
        files = query_db("SELECT id, original_name, size, mime, sha256, uploaded_at FROM imp_files WHERE session_id = ?", (sid,))

        # Sheets
        sheets = query_db("SELECT id, name, header_row, data_start_row, data_end_row, n_columns, n_rows FROM imp_sheets WHERE file_id IN (SELECT id FROM imp_files WHERE session_id = ?)", (sid,))

        # Column mappings
        mappings = query_db("""
            SELECT id, excel_column_index, excel_column_label, target_field,
                   confidence, source, validated
            FROM imp_column_mappings WHERE session_id = ?
            ORDER BY excel_column_index
        """, (sid,))

        # Staging products
        staging = query_db("""
            SELECT id, reference, designation, tarif, prix_vente, reduction,
                   prix_remise, ean, conditionnement, source_categorie,
                   status, confidence, match_product_id, ai_reasoning,
                   errors_json, warnings_json
            FROM imp_staging_products WHERE session_id = ?
            ORDER BY id
        """, (sid,))

        # Category proposals
        cat_proposals = query_db("""
            SELECT id, source_label, proposed_action, proposed_sous_famille_name,
                   target_sous_famille_id, confidence, user_decision, ai_reasoning
            FROM imp_category_proposals WHERE session_id = ?
        """, (sid,))

        result_sessions.append({
            **dict(sess),
            "stats": _json.loads(sess["stats_json"]) if sess.get("stats_json") else None,
            "files": [dict(f) for f in files],
            "sheets": [dict(s) for s in sheets],
            "column_mappings": [dict(m) for m in mappings],
            "staging_products": [dict(p) for p in staging],
            "category_proposals": [dict(c) for c in cat_proposals],
        })

    # Legacy sessions (import_sessions table) — if any
    legacy_sessions = []
    try:
        legacy = query_db("""
            SELECT id, fournisseur_id, detected_fournisseur_nom, fichier_nom,
                   status, total_lignes, lignes_valides, lignes_erreurs,
                   created_at
            FROM import_sessions ORDER BY datetime(created_at) DESC
        """)
        for ls in legacy:
            staging_rows = query_db("""
                SELECT id, reference, designation, tarif, status, error_message
                FROM staging_rows WHERE session_id = ?
                ORDER BY id
            """, (ls["id"],))
            legacy_sessions.append({
                **dict(ls),
                "staging_rows": [dict(r) for r in staging_rows],
            })
    except Exception:
        pass  # table might not exist

    now = _dt.now().strftime("%Y-%m-%d %H:%M:%S")
    payload = {
        "export_type": "imports",
        "exported_at": now,
        "total_wizard_sessions": len(result_sessions),
        "total_legacy_sessions": len(legacy_sessions),
        "wizard_sessions": result_sessions,
        "legacy_sessions": legacy_sessions,
    }

    content = _json.dumps(payload, ensure_ascii=False, indent=2, default=str)
    ts = _dt.now().strftime("%Y%m%d_%H%M%S")
    filename = f"export_imports_{ts}.json"

    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )

