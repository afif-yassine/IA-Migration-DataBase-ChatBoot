from app.smart_importer import build_import_report, SmartExcelImporter

orig_parse = SmartExcelImporter.parse_row_smart

def patched_parse(self, row, row_num, sn, **kwargs):
    res = orig_parse(self, row, row_num, sn, **kwargs)
    if res is not None:
        print(f"PROD {sn}:{row_num} = {res.data.get('reference')}")
    else:
        # Check if it was supposed to be a valid row
        if len(row) > 2 and row[0] not in (None, "") and sn == 'ANCRAGE BETON':
            if str(row[0]).strip().isdigit():
                print(f"FAILED {sn}:{row_num} = {row[:3]}")
                print(f"MAPPINGS = {[m.db_field for m in self.mappings]}")
    return res

SmartExcelImporter.parse_row_smart = patched_parse

print("Running...")
r = build_import_report("LISTES DE NOS GAMMES (1).xlsx")
print(f"Valid: {r['stats']['valid_products']}")
print(f"Total: {r['stats']['total_products']}")
print(f"Errors: {r['stats']['errors']}")
