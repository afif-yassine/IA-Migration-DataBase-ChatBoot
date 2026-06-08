import openpyxl
import re

wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\KLIMAS.xlsx', data_only=True)

for sheet_name in ['Chevilles Mécaniques ', 'Scellement chimique', 'Fixations plaques de platre', 'Vis bardage']:
    ws = wb[sheet_name]
    print(f"\n=== {sheet_name} ===")
    
    col_desc = 10
    if ws.cell(12, 11).value and 'description' in str(ws.cell(12, 11).value).lower():
        col_desc = 11

    current_prefix = None
    for r in range(13, min(50, ws.max_row + 1)):
        ref = ws.cell(r, 1).value
        desc = ws.cell(r, col_desc).value
        if desc is None and col_desc + 1 <= ws.max_column:
            desc = ws.cell(r, col_desc + 1).value
        
        if not ref:
            if desc:
                print(f"  [Header/Note] R{r}: {str(desc).strip()}")
            continue
            
        ref_str = str(ref).strip()
        # Extract prefix: split by hyphen, take parts that don't start with a digit
        parts = ref_str.split('-')
        prefix_parts = []
        for p in parts:
            # removing (X100) etc for check
            clean_p = re.sub(r'\(.*?\)', '', p)
            if not clean_p or clean_p[0].isdigit():
                break
            prefix_parts.append(p)
        prefix = '-'.join(prefix_parts) if prefix_parts else ref_str.split('-')[0]
        
        if prefix != current_prefix:
            current_prefix = prefix
            print(f"\n  [NEW PREFIX: {prefix}]")
            
        if desc:
            print(f"    R{r} {ref_str:20s}: {str(desc).strip()}")
