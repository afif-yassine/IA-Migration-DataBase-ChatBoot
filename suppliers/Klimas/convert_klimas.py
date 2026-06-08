"""
Klimas XLSX → tvis_produits_v1 JSON converter v2
==================================================
Reads ALL 16 sheets, extracts products with proper descriptions,
maps to Fischer categories, outputs clean import-ready JSON.
"""

import openpyxl
import json
import re
from datetime import datetime

# ─── Load categories ──────────────────────────────────────────────────
with open(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\categories.json', 'r', encoding='utf-8') as f:
    cats = json.load(f)

sf_by_id = {sf['id']: sf for sf in cats['sous_familles']}
familles_by_id = {f['id']: f for f in cats['familles']}

# ─── Configuration ────────────────────────────────────────────────────
FOURNISSEUR_ID = 130  # Klimas (already exists in DB)

# Sheet → famille_id mapping (each sheet = one product family)
SHEET_TO_FAMILLE = {
    'Chevilles Mécaniques ':        1097,  # Ancrages Béton
    'Chevilles légères':            1099,  # Chevilles Nylon
    'ITE':                          1112,  # Isolation
    'WKTHERM':                      1112,  # Isolation
    'Fixation toit plat':           1156,  # Visserie Bardage & Toiture
    'Vis bardage':                  1156,  # Visserie Bardage & Toiture
    'Vis bois NOUVEAUTE':           1115,  # Vis Bois & Charpente
    'Vis Bois':                     1115,  # Vis Bois & Charpente
    'Connecteurs Bois':             1157,  # Connecteurs de Charpente
    'Vis Béton':                    1128,  # Vis à Béton
    'Scellement chimique':          1100,  # Cartouches Résine
    'Fixations plaques de platre':  1105,  # Chevilles Spéciales
    'Produits chimiques constru':   1106,  # Mousses
    'Disques diamant':              1155,  # Disques & Abrasifs
    'Forets et embouts':            1113,  # Forets SDS Plus
    'Blisters et sachets':          1103,  # Kits & Assortiments
}

def get_default_sf_for_famille(famille_id):
    for sf in cats['sous_familles']:
        if sf['famille_id'] == famille_id:
            return sf['id']
    return None

SHEET_SF = {sn: get_default_sf_for_famille(fid) for sn, fid in SHEET_TO_FAMILLE.items()}

# ─── Parse Excel ──────────────────────────────────────────────────────
wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\KLIMAS.xlsx', data_only=True)

products = []
errors = []
stats = {}
seen_refs = set()  # Detect duplicates

for sheet_name in wb.sheetnames:
    ws = wb[sheet_name]
    sheet_products = 0
    sheet_errors = 0
    header_row = 12
    sf_id = SHEET_SF.get(sheet_name)
    
    # Determine description column
    col_desc = 10
    for c in [10, 11]:
        v = ws.cell(header_row, c).value
        if v and 'description' in str(v).lower():
            col_desc = c
            break
    
    # Detect color column
    col_couleur = None
    for c in range(10, min(25, ws.max_column+1)):
        v = ws.cell(header_row, c).value
        if v and 'couleur' in str(v).lower():
            col_couleur = c
    
    # ─── First pass: collect ALL descriptions to build context ─────
    # In Klimas Excel, description appears once for a group of products.
    # Subsequent rows in the same group only have reference + price.
    # We need to carry forward the last real description.
    
    # Also detect section headers (bold text spanning entire row with no price)
    current_group_description = sheet_name  # Fallback
    
    for r in range(header_row + 1, ws.max_row + 1):
        ref = ws.cell(r, 1).value
        prix = ws.cell(r, 3).value
        desc_val = ws.cell(r, col_desc).value
        # Also check adjacent column
        if desc_val is None and col_desc + 1 <= ws.max_column:
            desc_val = ws.cell(r, col_desc + 1).value
        if desc_val is None and col_desc - 1 >= 10:
            desc_val = ws.cell(r, col_desc - 1).value
        
        # Skip empty
        if ref is None and prix is None and desc_val is None:
            continue
        
        # Detect section header (description without reference/price)
        if desc_val and ref is None and prix is None:
            current_group_description = str(desc_val).strip()
            continue
        
        if ref is None:
            continue
        
        ref = str(ref).strip()
        if not ref or ref.lower() in ('code article', 'référence', 'total', ''):
            continue
        
        # Update group description if this row has one
        if desc_val:
            desc_text = str(desc_val).strip()
            if len(desc_text) > 3 and not desc_text.replace('.','').replace(',','').isdigit():
                current_group_description = desc_text
        
        # Get tarif
        tarif = 0.0
        if prix is not None:
            try:
                tarif = float(prix)
            except (ValueError, TypeError):
                tarif = 0.0
        
        prix_v = 0.0
        pv = ws.cell(r, 4).value
        if pv is not None:
            try:
                prix_v = float(pv)
            except (ValueError, TypeError):
                prix_v = 0.0
        
        if prix_v == 0.0 and tarif > 0:
            prix_v = tarif
        
        # Skip products with no price at all
        if tarif == 0.0 and prix_v == 0.0:
            sheet_errors += 1
            errors.append(f"[{sheet_name}] R{r}: {ref} - prix=0, ignoré")
            continue
        
        # Build proper designation: use group description + ref details
        designation = current_group_description
        # If the ref contains dimensions (e.g. LE-ZN-08060), append them
        # Parse ref for useful info
        ref_parts = ref.replace('(', ' ').replace(')', ' ').split('-')
        # If designation is very short or same as sheet name, enrich it
        if len(designation) < 5:
            designation = f"{sheet_name} - {ref}"
        
        # Clean EAN
        ean_clean = None
        ean_raw = ws.cell(r, 9).value
        if ean_raw:
            ean_str = str(ean_raw).strip()
            # Remove .0 from float conversion
            if '.' in ean_str:
                ean_str = ean_str.split('.')[0]
            if len(ean_str) >= 8 and ean_str.isdigit():
                ean_clean = ean_str
        
        # Parse UQ
        uq = 'PCE'
        uq_raw = ws.cell(r, 5).value
        if uq_raw:
            uq_str = str(uq_raw).strip().lower()
            if 'kg' in uq_str: uq = 'KG'
            elif 'seau' in uq_str: uq = 'PCE'
            elif 'bte' in uq_str: uq = 'BTE'
            elif 'm²' in uq_str or 'm2' in uq_str: uq = 'M2'
        
        # Min commande
        min_cmd = 1
        qte = ws.cell(r, 6).value
        if qte:
            try: min_cmd = int(float(str(qte)))
            except: min_cmd = 1
        
        # Couleur
        couleur = None
        if col_couleur:
            c_val = ws.cell(r, col_couleur).value
            if c_val:
                couleur = str(c_val).strip()
        
        # Duplicate check
        if ref in seen_refs:
            errors.append(f"[{sheet_name}] R{r}: {ref} - doublon, ignoré")
            sheet_errors += 1
            continue
        seen_refs.add(ref)
        
        product = {
            "reference": ref,
            "designation": designation,
            "sous_famille_id": sf_id,
            "fournisseur_id": FOURNISSEUR_ID,
            "min_commande": min_cmd,
            "unite_prix": 1.0,
            "uq_prix": uq,
            "tarif": round(tarif, 2),
            "prix_vente": round(prix_v, 2),
            "reduction": 0.0,
            "prix_remise": 0.0,
            "alias_group_id": None,
            "ean": ean_clean,
            "conditionnement": f"{min_cmd} {uq}" if min_cmd > 1 else None,
            "notes": f"Klimas - {sheet_name}" + (f" | Couleur: {couleur}" if couleur else ""),
            "image_base64": None,
            "image_type": None,
        }
        
        products.append(product)
        sheet_products += 1
    
    stats[sheet_name] = {"products": sheet_products, "errors": sheet_errors}

# ─── Validation Pass ─────────────────────────────────────────────────
valid_products = []
validation_errors = []

for p in products:
    issues = []
    if not p['reference']:
        issues.append("référence manquante")
    if not p['designation'] or len(p['designation']) < 3:
        issues.append("désignation trop courte")
    if p['tarif'] <= 0:
        issues.append("tarif ≤ 0")
    if p['sous_famille_id'] is None:
        issues.append("sous_famille_id manquant")
    if p['sous_famille_id'] and p['sous_famille_id'] not in sf_by_id:
        issues.append(f"sous_famille_id {p['sous_famille_id']} inexistant")
    
    if issues:
        validation_errors.append({"ref": p['reference'], "issues": issues})
    else:
        valid_products.append(p)

# ─── Report ──────────────────────────────────────────────────────────
print(f"\n{'='*60}")
print(f"KLIMAS → JSON CONVERSION REPORT")
print(f"{'='*60}")
print(f"\nTotal extracted: {len(products)}")
print(f"Passed validation: {len(valid_products)}")
print(f"Failed validation: {len(validation_errors)}")
print(f"Parsing errors (prix=0, doublons): {len(errors)}")
print(f"Fournisseur ID: {FOURNISSEUR_ID} (Klimas)")

print(f"\n--- Per-sheet breakdown ---")
for sn, st in stats.items():
    fid = SHEET_TO_FAMILLE.get(sn)
    fname = familles_by_id[fid]['nom'] if fid and fid in familles_by_id else '???'
    sfid = SHEET_SF.get(sn)
    sfname = sf_by_id[sfid]['nom'] if sfid and sfid in sf_by_id else '???'
    print(f"  {sn:40s} → {fname}/{sfname}: {st['products']:4d} produits, {st['errors']:3d} erreurs")

if validation_errors:
    print(f"\n--- VALIDATION ERRORS ---")
    for ve in validation_errors[:10]:
        print(f"  {ve['ref']}: {', '.join(ve['issues'])}")

# ─── Output ──────────────────────────────────────────────────────────
now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
output = {
    "_format": "tvis_produits_v1",
    "_exported_at": now,
    "_source": "Klimas KLIMAS.xlsx - conversion automatique v2",
    "_fournisseur": "Klimas (id=130)",
    "total": len(valid_products),
    "produits": valid_products,
}

output_path = r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\produits_Klimas.json'
with open(output_path, 'w', encoding='utf-8') as f:
    json.dump(output, f, ensure_ascii=False, indent=2, default=str)

print(f"\n✅ {output_path}")
print(f"   {len(valid_products)} produits valides, prêts pour l'import")
print(f"   Format: tvis_produits_v1 — compatible avec /api/produits/import/analyze")
