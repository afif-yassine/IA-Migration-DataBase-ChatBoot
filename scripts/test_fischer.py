import openpyxl
from app.smart_importer import SmartExcelImporter
from app.smart_importer import detect_fournisseur

importer = SmartExcelImporter()
importer.fournisseur_info = {"key": "fischer"}
wb = openpyxl.load_workbook("LISTES DE NOS GAMMES (1).xlsx", data_only=True, read_only=True)
ws = wb["ANCRAGE BETON"]

header_idx, headers = importer._find_header_row(ws)
print(f"Header index: {header_idx}")
print(f"Headers: {headers}")

mappings = importer._map_columns_hybrid(headers)
importer.mappings = mappings

print("\nParsing sheet manually...")
for i, row in enumerate(ws.iter_rows(min_row=header_idx + 2, max_row=header_idx + 20, values_only=True)):
    row_num = i + header_idx + 2
    row_list = list(row)
    product = importer.parse_row_smart(row_list, row_num, "ANCRAGE BETON")
    if product is None:
        print(f"Row {row_num}: Rejected (product is None). Data: {row_list[:5]}")
    elif product.errors:
        print(f"Row {row_num}: Parsed with ERRORS: {product.errors}. Data: {row_list[:5]}")
    else:
        print(f"Row {row_num}: OK! Ref: {product.data.get('reference')} Desig: {product.data.get('designation')}")

wb.close()
