from app.smart_importer import build_import_report
import traceback
try:
    r = build_import_report('LISTES DE NOS GAMMES (1).xlsx')
    print('Valid:', r['stats']['valid_products'])
    print('Total:', r['stats']['total_products'])
    print('Errors:', r['stats']['errors'])
except Exception as e:
    traceback.print_exc()
