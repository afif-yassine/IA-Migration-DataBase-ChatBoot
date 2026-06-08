"""Test smart_importer against all 3 Excel files."""
import json
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.smart_importer import build_import_report, analyze_excel_structure

FILES = [
    "LISTES DE NOS GAMMES (1).xlsx",
    "TARIF 2026_04 - BAT_SOUDAL _ D8 #01 AuB - Envoi Client.xlsx",
]

# Check if TVIS file exists with special char
for f in os.listdir("."):
    if "TVIS" in f and f.endswith(".xlsx"):
        FILES.append(f)
        break

for filepath in FILES:
    if not os.path.exists(filepath):
        print(f"SKIP: {filepath} not found")
        continue

    print("=" * 70)
    print(f"FILE: {filepath}")
    print("=" * 70)

    try:
        r = build_import_report(filepath)

        print(f"  Supplier: {r['detected_supplier']['name']} "
              f"(conf={r['detected_supplier']['confidence']:.2f}, "
              f"method={r['detected_supplier']['method']})")

        print(f"\n  Stats:")
        for k, v in r["stats"].items():
            print(f"    {k}: {v}")

        print(f"\n  Column Mappings:")
        for m in r["column_mappings"]:
            print(f"    Col {m['excel_index']:2d}: {m['excel_header'][:35]:35s} -> "
                  f"{m['db_field']:18s} (conf={m['confidence']:.2f}, {m['method']})")

        print(f"\n  New Categories ({len(r['new_categories'])}):")
        for c in r["new_categories"][:8]:
            parent = c.get("parent", "")
            print(f"    [{c['type']}] {c['nom']}" + (f" (in {parent})" if parent else ""))

        print(f"\n  Conflicts: {len(r['conflicts'])}")

        if r["sample_products"]:
            p = r["sample_products"][0]
            print(f"\n  Sample Product (row {p['row']}, sheet={p['sheet']}):")
            for k, v in p["data"].items():
                print(f"    {k}: {v}")
            print(f"    -> Category: {p['category']}")

        print()

    except Exception as e:
        import traceback
        print(f"  ERROR: {e}")
        traceback.print_exc()
        print()
