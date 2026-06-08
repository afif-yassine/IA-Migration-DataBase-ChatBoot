import openpyxl

wb = openpyxl.load_workbook(r'c:\Users\yassi\Desktop\exel_Tvis\Klimas\Soudal\SOUDAL.xlsx', data_only=True)
ws = wb['BAT SOUDAL']

# Print specific row 6 raw cell values for columns 1 to 20
print("=== ROW 6 RAW CELLS ===")
for c in range(1, 21):
    val = ws.cell(6, c).value
    header = ws.cell(4, c).value
    print(f"Col {c:2d} ({str(header)[:20]:20s}): {val}")
