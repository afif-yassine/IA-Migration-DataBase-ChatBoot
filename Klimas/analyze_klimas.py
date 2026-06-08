import openpyxl
wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\KLIMAS.xlsx', data_only=True)

# Inspect sheet 1 (Chevilles Mécaniques) rows 12-30 in detail
ws = wb['Chevilles Mécaniques ']
print("=== Chevilles Mécaniques - rows 12-35 ===")
for r in range(12, 36):
    vals = {}
    for c in range(1, 18):
        v = ws.cell(r, c).value
        if v is not None:
            vals[c] = str(v).strip()[:60]
    if vals:
        print(f"R{r:3d}: {vals}")
    else:
        print(f"R{r:3d}: (empty)")
