"""
Soudal XLSX → tvis_produits_v1 JSON converter
==================================================
Reads SOUDAL.xlsx, extracts products with proper descriptions.
Appends differentiating features (color, capacity) directly 
to the designation so each product has a unique name.
"""

import openpyxl
import json
from datetime import datetime

# ─── Load categories ──────────────────────────────────────────────────
with open(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\categories.json', 'r', encoding='utf-8') as f:
    cats = json.load(f)

sf_by_id = {sf['id']: sf for sf in cats['sous_familles']}

# ─── Configuration ────────────────────────────────────────────────────
FOURNISSEUR_ID = 131  # Soudal

# Default categories
SF_COLLES_MASTICS = 1144  # Colles & Mastics
SF_MOUSSES = 1106         # Mousses
SF_OUTILLAGE = 1120       # Pistolets

# ─── Parse Excel ──────────────────────────────────────────────────────
wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\SOUDAL.xlsx', data_only=True)
ws = wb['BAT SOUDAL']

products = []
errors = []
seen_refs = set()

header_row = 4

# Identify columns
col_ean = 2
col_ref = 5
col_base_desc = 8
col_couleur = 9
col_cond = 10
col_cont = 11
col_min_cmd = 12
col_prix = 13

# Keep track of group headers
current_group_desc = "Soudal Produit"

for r in range(header_row + 1, ws.max_row + 1):
    ref_raw = ws.cell(r, col_ref).value
    desc_raw = ws.cell(r, col_base_desc).value
    prix_raw = ws.cell(r, col_prix).value
    
    # If it's a section header (description but no reference or price)
    if desc_raw and not ref_raw and not prix_raw:
        current_group_desc = str(desc_raw).strip()
        continue
        
    if not ref_raw:
        continue
        
    ref_str = str(ref_raw).strip()
    
    # Skip non-references (like "2", "2.1" which are group numbers)
    if len(ref_str) < 4 and '.' in ref_str:
        if desc_raw:
            current_group_desc = str(desc_raw).strip()
        continue
        
    if not ref_str or ref_str.lower() in ('code article sap', 'total'):
        continue
        
    # Price
    tarif = 0.0
    if prix_raw is not None:
        try:
            # Handle comma if present
            p_str = str(prix_raw).replace(',', '.')
            tarif = float(p_str)
        except ValueError:
            pass
            
    if tarif <= 0:
        errors.append(f"R{r}: {ref_str} - prix invalide ({prix_raw}), ignoré")
        continue
        
    # Duplicate check
    if ref_str in seen_refs:
        errors.append(f"R{r}: {ref_str} - doublon, ignoré")
        continue
    seen_refs.add(ref_str)
    
    # Designation
    main_desc = current_group_desc
    if desc_raw:
        d_val = str(desc_raw).strip()
        if len(d_val) > 3:
            main_desc = d_val
            
    designation_parts = [main_desc]
    notes_parts = ["Soudal"]
    
    # Color
    couleur = ws.cell(r, col_couleur).value
    if couleur:
        c_str = str(couleur).strip()
        if c_str and c_str.lower() != 'none':
            designation_parts.append(c_str)
            notes_parts.append(f"Couleur: {c_str}")
            
    # Conditionnement / Contenance
    cond_str = ""
    cond_raw = ws.cell(r, col_cond).value
    if cond_raw:
        cond_str = str(cond_raw).strip()
        
    cont_str = ""
    cont_raw = ws.cell(r, col_cont).value
    if cont_raw:
        cont_str = str(cont_raw).strip()
        
    if cont_str and cond_str:
        cap = f"{cond_str} {cont_str}"
        designation_parts.append(cap)
        notes_parts.append(cap)
    elif cond_str:
        notes_parts.append(cond_str)
        
    final_designation = " - ".join(designation_parts)
    
    # EAN
    ean_clean = None
    ean_raw = ws.cell(r, col_ean).value
    if ean_raw:
        ean_str = str(ean_raw).strip()
        if '.' in ean_str: ean_str = ean_str.split('.')[0]
        if len(ean_str) >= 8 and ean_str.isdigit():
            ean_clean = ean_str
            
    # UQ
    uq = 'PCE'
    if cond_str:
        c_low = cond_str.lower()
        if 'cartouche' in c_low or 'aerosol' in c_low or 'poche' in c_low or 'seau' in c_low or 'pc' in c_low:
            uq = 'PCE'
        elif 'kg' in c_low:
            uq = 'KG'
            
    # Min Commande
    min_cmd = 1
    mc_raw = ws.cell(r, col_min_cmd).value
    if mc_raw:
        try: min_cmd = int(float(str(mc_raw)))
        except: pass
        
    # Determine Category
    # Default is Colles & Mastics
    sf_id = SF_COLLES_MASTICS
    desc_lower = final_designation.lower()
    if 'mousse' in desc_lower:
        sf_id = SF_MOUSSES
    elif 'pistolet' in desc_lower or 'gun' in desc_lower:
        sf_id = SF_OUTILLAGE
        
    product = {
        "reference": ref_str,
        "designation": final_designation,
        "sous_famille_id": sf_id,
        "fournisseur_id": FOURNISSEUR_ID,
        "min_commande": min_cmd,
        "unite_prix": 1.0,
        "uq_prix": uq,
        "tarif": round(tarif, 2),
        "prix_vente": round(tarif, 2),
        "reduction": 0.0,
        "prix_remise": 0.0,
        "alias_group_id": None,
        "ean": ean_clean,
        "conditionnement": f"{min_cmd} {uq}" if min_cmd > 1 else None,
        "notes": " | ".join(notes_parts),
        "image_base64": None,
        "image_type": None,
    }
    
    products.append(product)

print(f"\nTotal extracted: {len(products)} produits")
print(f"Errors (prix invalide, doublons): {len(errors)}")

if errors:
    print("\n--- FIRST 10 ERRORS ---")
    for e in errors[:10]:
        print(f"  {e}")

# ─── Output ──────────────────────────────────────────────────────────
now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
output = {
    "_format": "tvis_produits_v1",
    "_exported_at": now,
    "_source": "Soudal SOUDAL.xlsx - conversion automatique",
    "_fournisseur": f"Soudal (id={FOURNISSEUR_ID})",
    "total": len(products),
    "produits": products,
}

output_path = r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\produits_Soudal.json'
with open(output_path, 'w', encoding='utf-8') as f:
    json.dump(output, f, ensure_ascii=False, indent=2, default=str)

print(f"\n✅ Fichier généré: {output_path}")
