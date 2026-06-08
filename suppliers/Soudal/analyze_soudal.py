import openpyxl

wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\SOUDAL.xlsx', data_only=True)

print(f"=== SOUDAL SHEETS ({len(wb.sheetnames)}) ===")
for name in wb.sheetnames:
    ws = wb[name]
    print(f"\n====== Sheet: [{name}] ({ws.max_row} rows x {ws.max_column} cols) ======")
    
    # Try to find header
    header_row = None
    for r in range(1, min(25, ws.max_row+1)):
        row_vals = []
        for c in range(1, min(20, ws.max_column+1)):
            v = ws.cell(r, c).value
            if v is not None:
                row_vals.append((c, str(v).strip()))
        
        if row_vals:
            text = ' '.join([v for _, v in row_vals]).lower()
            if any(kw in text for kw in ['référence', 'reference', 'article', 'description', 'prix']):
                header_row = r
                print(f"  HEADER ROW {r}:")
                for c, v in row_vals:
                    print(f"    Col {c}: {v[:60]}")
                break
                
    if not header_row:
        print("  NO HEADER FOUND in first 25 rows")
        # Print first few rows with data
        for r in range(1, 10):
            row_vals = [str(ws.cell(r, c).value) for c in range(1, min(10, ws.max_column+1)) if ws.cell(r, c).value is not None]
            if row_vals:
                print(f"  Row {r}: {row_vals}")
    else:
        # Show first 3 data rows
        data_count = 0
        for r in range(header_row+1, min(header_row+15, ws.max_row+1)):
            row_vals = []
            for c in range(1, min(15, ws.max_column+1)):
                v = ws.cell(r, c).value
                if v is not None:
                    row_vals.append(str(v).strip()[:40])
            if len(row_vals) >= 2:
                data_count += 1
                if data_count <= 5:
                    print(f"  DATA R{r}: {row_vals}")
