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

class FamilleCreate(BaseModel):
    nom: str
    univers_id: int

class UniversCreate(BaseModel):
    nom: str
    icone: str = "📦"
    ordre: int = 99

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
            WHERE p.ean = ? AND p.id != ? AND p.fournisseur_id != ?
        """, (source["ean"], product_id, source["fournisseur_id"]))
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
            WHERE p.reference = ? AND p.id != ? AND p.fournisseur_id != ?
        """, (source["reference"], product_id, source["fournisseur_id"]))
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
                WHERE p.sous_famille_id = ? AND p.id != ? AND p.fournisseur_id != ?
                  AND {like_conditions}
                LIMIT 20
            """, [source["sous_famille_id"], product_id, source["fournisseur_id"]] + like_params)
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
            WHERE p.sous_famille_id = ? AND p.id != ? AND p.fournisseur_id != ?
            LIMIT 20
        """, (source["sous_famille_id"], product_id, source["fournisseur_id"]))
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
def unlink_produit(product_id: int):
    """Remove a product from its alias group."""
    existing = query_db("SELECT alias_group_id FROM produits WHERE id = ?", (product_id,), one=True)
    if not existing:
        raise HTTPException(404, "Produit non trouvé")
    if not existing['alias_group_id']:
        return {"message": "Produit n'est pas dans un groupe d'alias"}

    old_group = existing['alias_group_id']
    execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?", (product_id,))

    # Clean up: if only 1 member remains, remove the group
    remaining = query_db("SELECT id FROM produits WHERE alias_group_id = ?", (old_group,))
    if len(remaining) == 1:
        execute_db("UPDATE produits SET alias_group_id = NULL WHERE id = ?",
                   (remaining[0]['id'],))

    return {"message": "Produit retiré du groupe d'alias"}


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
