import openpyxl
from app.smart_importer import SmartExcelImporter
importer = SmartExcelImporter()
importer.fournisseur_info = {'key': 'fischer'}
wb = openpyxl.load_workbook('LISTES DE NOS GAMMES (1).xlsx', data_only=True)
ws = wb['ANCRAGE BETON']
header_idx, headers = importer._find_header_row(ws)
importer.header_row_index = header_idx

sample_rows = []
for row in ws.iter_rows(min_row=header_idx + 2, max_row=header_idx + 6, values_only=True):
    sample_rows.append(list(row))

importer.mappings = importer._map_columns_hybrid(headers, sample_rows)

count = 0
for i, row in enumerate(ws.iter_rows(min_row=header_idx + 2, max_row=header_idx+15, values_only=True)):
    product = importer.parse_row_smart(row, i + header_idx + 2, 'ANCRAGE BETON')
    if product is not None:
        print(f"PROD: {product.data.get('reference')}")
        count += 1
print(count)
wb.close()
