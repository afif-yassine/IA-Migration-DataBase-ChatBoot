import openpyxl
from app.smart_importer import SmartExcelImporter
importer = SmartExcelImporter()
importer.fournisseur_info = {'key': 'fischer'}
wb = openpyxl.load_workbook('LISTES DE NOS GAMMES (1).xlsx', data_only=True, read_only=True)
ws = wb['ANCRAGE BETON']
header_idx, headers = importer._find_header_row(ws)

# Simulate build_import_report sample_rows extraction
sample_rows = []
for row in ws.iter_rows(min_row=header_idx + 2, max_row=header_idx + 6, values_only=True):
    sample_rows.append(list(row))

importer.mappings = importer._map_columns_hybrid(headers, sample_rows)
print(f"Mappings for ANCRAGE BETON: {[m.db_field for m in importer.mappings]}")

count = 0
for i, row in enumerate(ws.iter_rows(min_row=header_idx + 2, values_only=True)):
    product = importer.parse_row_smart(row, i + header_idx + 2, 'ANCRAGE BETON')
    if product is not None:
        count += 1

print(f"Total valid products: {count}")
wb.close()
