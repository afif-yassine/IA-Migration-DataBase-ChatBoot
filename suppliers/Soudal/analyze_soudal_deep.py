import openpyxl

wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\SOUDAL.xlsx', data_only=True)
ws = wb['BAT SOUDAL']

print("=== SOUDAL HEADER & FIRST ROWS ===")
headers = {}
for c in range(1, 20):
    v = ws.cell(4, c).value
    if v:
        v_str = str(v).replace('\n', ' ').strip()
        headers[c] = v_str
        print(f"Col {c:2d}: {v_str}")

print("\n=== FIRST 10 DATA ROWS ===")
for r in range(5, 15):
    vals = {}
    for c in headers.keys():
        v = ws.cell(r, c).value
        if v is not None:
            vals[c] = str(v).strip()
    if vals:
        print(f"R{r:2d}: {vals}")
