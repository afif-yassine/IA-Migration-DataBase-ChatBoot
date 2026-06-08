"""
Klimas XLSX → tvis_produits_v1 JSON converter v4
==================================================
Reads ALL 16 sheets, extracts products with proper descriptions.
Appends differentiating features (reference suffix, color, sub-description) 
directly to the designation so each product has a unique name.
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
FOURNISSEUR_ID = 130  # Klimas

SHEET_TO_FAMILLE = {
    'Chevilles Mécaniques ':        1097,
    'Chevilles légères':            1099,
    'ITE':                          1112,
    'WKTHERM':                      1112,
    'Fixation toit plat':           1156,
    'Vis bardage':                  1156,
    'Vis bois NOUVEAUTE':           1115,
    'Vis Bois':                     1115,
    'Connecteurs Bois':             1157,
    'Vis Béton':                    1128,
    'Scellement chimique':          1100,
    'Fixations plaques de platre':  1105,
    'Produits chimiques constru':   1106,
    'Disques diamant':              1155,
    'Forets et embouts':            1113,
    'Blisters et sachets':          1103,
}

def get_default_sf_for_famille(famille_id):
    for sf in cats['sous_familles']:
        if sf['famille_id'] == famille_id:
            return sf['id']
    return None

SHEET_SF = {sn: get_default_sf_for_famille(fid) for sn, fid in SHEET_TO_FAMILLE.items()}

# ─── Helper Functions ──────────────────────────────────────────────────
def get_prefix(ref_str):
    """Extracts the base prefix of a reference (e.g. LE-ZN from LE-ZN-08060)."""
    parts = str(ref_str).split('-')
    prefix_parts = []
    for p in parts:
        clean_p = re.sub(r'\(.*?\)', '', p)
        if not clean_p or clean_p[0].isdigit():
            break
        prefix_parts.append(p)
    return '-'.join(prefix_parts) if prefix_parts else parts[0]

# ─── Parse Excel ──────────────────────────────────────────────────────
wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\KLIMAS.xlsx', data_only=True)

products = []
errors = []
stats = {}
seen_refs = set()

for sheet_name in wb.sheetnames:
    ws = wb[sheet_name]
    sheet_products = 0
    sheet_errors = 0
    header_row = 12
    sf_id = SHEET_SF.get(sheet_name)
    
    col_desc = 10
    for c in [10, 11]:
        v = ws.cell(header_row, c).value
        if v and 'description' in str(v).lower():
            col_desc = c
            break
    
    col_couleur = None
    for c in range(10, min(25, ws.max_column+1)):
        v = ws.cell(header_row, c).value
        if v and 'couleur' in str(v).lower():
            col_couleur = c
            break

    # We will build product descriptions by tracking the active prefix
    prefix_designations = {}
    
    # Pre-pass: Find the best designation for each prefix
    for r in range(header_row + 1, ws.max_row + 1):
        ref = ws.cell(r, 1).value
        desc = ws.cell(r, col_desc).value
        if desc is None and col_desc + 1 <= ws.max_column:
            desc = ws.cell(r, col_desc + 1).value
        
        if not ref:
            continue
            
        ref_str = str(ref).strip()
        if not ref_str or ref_str.lower() in ('code article', 'référence', 'total'):
            continue
            
        prefix = get_prefix(ref_str)
        if desc and prefix not in prefix_designations:
            desc_text = str(desc).strip()
            # If it looks like a real description (not just a feature)
            if len(desc_text) > 5 and not desc_text.startswith('Option') and not desc_text.startswith('Ø'):
                prefix_designations[prefix] = desc_text
                
    # Main extraction pass
    for r in range(header_row + 1, ws.max_row + 1):
        ref = ws.cell(r, 1).value
        prix = ws.cell(r, 3).value
        pv = ws.cell(r, 4).value
        
        desc_val = ws.cell(r, col_desc).value
        if desc_val is None and col_desc + 1 <= ws.max_column:
            desc_val = ws.cell(r, col_desc + 1).value
            
        if not ref:
            continue
            
        ref_str = str(ref).strip()
        if not ref_str or ref_str.lower() in ('code article', 'référence', 'total'):
            continue
            
        prefix = get_prefix(ref_str)
        
        # Prices
        tarif = 0.0
        if prix is not None:
            try: tarif = float(prix)
            except: pass
            
        prix_v = 0.0
        if pv is not None:
            try: prix_v = float(pv)
            except: pass
            
        if prix_v == 0.0 and tarif > 0:
            prix_v = tarif
            
        if tarif == 0.0 and prix_v == 0.0:
            sheet_errors += 1
            errors.append(f"[{sheet_name}] R{r}: {ref_str} - prix=0, ignoré")
            continue
            
        if ref_str in seen_refs:
            errors.append(f"[{sheet_name}] R{r}: {ref_str} - doublon, ignoré")
            sheet_errors += 1
            continue
        seen_refs.add(ref_str)

        # Base Designation
        main_designation = prefix_designations.get(prefix)
        if not main_designation:
            main_designation = f"Produit Klimas {prefix}"
            
        # Build unique designation by appending differences
        designation_parts = [main_designation]
        
        # 1. Append the suffix of the reference (usually contains dimensions)
        suffix = ref_str[len(prefix):].strip('-')
        if suffix:
            designation_parts.append(suffix)
            
        # 2. Append sub-description if present (e.g. Option 7)
        notes_parts = [f"Klimas - {sheet_name}"]
        if desc_val:
            d_str = str(desc_val).strip()
            # Don't duplicate if it's the same as main designation
            if d_str != main_designation and len(d_str) > 0:
                designation_parts.append(d_str)
                
        # 3. Append Color if present
        if col_couleur:
            c_val = ws.cell(r, col_couleur).value
            if c_val:
                c_str = str(c_val).strip()
                designation_parts.append(c_str)
                notes_parts.append(f"Couleur: {c_str}")
                
        # Combine parts for final unique designation
        final_designation = " - ".join(designation_parts)
        
        # EAN
        ean_clean = None
        ean_raw = ws.cell(r, 9).value
        if ean_raw:
            ean_str = str(ean_raw).strip()
            if '.' in ean_str: ean_str = ean_str.split('.')[0]
            if len(ean_str) >= 8 and ean_str.isdigit():
                ean_clean = ean_str
                
        # UQ & Cond
        uq = 'PCE'
        uq_raw = ws.cell(r, 5).value
        if uq_raw:
            uq_str = str(uq_raw).strip().lower()
            if 'kg' in uq_str: uq = 'KG'
            elif 'seau' in uq_str: uq = 'PCE'
            elif 'bte' in uq_str: uq = 'BTE'
            elif 'm²' in uq_str or 'm2' in uq_str: uq = 'M2'
            
        min_cmd = 1
        qte = ws.cell(r, 6).value
        if qte:
            try: min_cmd = int(float(str(qte)))
            except: pass

        product = {
            "reference": ref_str,
            "designation": final_designation,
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
            "notes": " | ".join(notes_parts),
            "image_base64": None,
            "image_type": None,
        }
        
        products.append(product)
        sheet_products += 1
        
    stats[sheet_name] = {"products": sheet_products, "errors": sheet_errors}

# ─── Validation ──────────────────────────────────────────────────────
valid_products = []
for p in products:
    if p['sous_famille_id'] in sf_by_id:
        valid_products.append(p)

print(f"\nTotal extracted: {len(valid_products)} produits")
print(f"Errors (prix=0, doublons): {len(errors)}")

# ─── Output ──────────────────────────────────────────────────────────
now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
output = {
    "_format": "tvis_produits_v1",
    "_exported_at": now,
    "_source": "Klimas KLIMAS.xlsx - conversion v4 (differentiating designations)",
    "_fournisseur": f"Klimas (id={FOURNISSEUR_ID})",
    "total": len(valid_products),
    "produits": valid_products,
}

output_path = r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\produits_Klimas.json'
with open(output_path, 'w', encoding='utf-8') as f:
    json.dump(output, f, ensure_ascii=False, indent=2, default=str)

print(f"✅ {output_path}")
