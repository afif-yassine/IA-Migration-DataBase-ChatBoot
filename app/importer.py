"""
importer.py — Excel parser that reads the Fischer catalog and structures it
into the Univers → Famille → Sous-Famille → Produit hierarchy.
"""
import openpyxl
from openpyxl.drawing.image import Image
from app.database import get_db, init_db
import zipfile
import xml.etree.ElementTree as ET
import io
import os
import re

# ─── Classification Map ───────────────────────────────────────────────
# Maps each DESIGNATION (sous-famille) to (Univers, Famille)
# If a designation is not found here, it falls back to sheet-name-based rules.

SOUS_FAMILLE_MAP = {
    # ── Chevilles & Fixations ──────────────────────────────────────
    "DUOPOWER":              ("Chevilles & Fixations", "Chevilles Nylon"),
    "DUOPOWER / K":          ("Chevilles & Fixations", "Chevilles Nylon"),
    "SX, SX Plus":           ("Chevilles & Fixations", "Chevilles Nylon"),
    "SX, SX Plus / K":      ("Chevilles & Fixations", "Chevilles Nylon"),
    "SX, SX Plus / S K":    ("Chevilles & Fixations", "Chevilles Nylon"),
    "UX":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "UX/K,  UX-S/K":        ("Chevilles & Fixations", "Chevilles Nylon"),
    "GK":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "GK/K, GKM/K":          ("Chevilles & Fixations", "Chevilles Nylon"),
    "GKM":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "N-Z":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "N-F":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "N/K":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "N INOX":                ("Chevilles & Fixations", "Chevilles Nylon"),
    "S STANDARD":            ("Chevilles & Fixations", "Chevilles Nylon"),
    "S-H-R":                 ("Chevilles & Fixations", "Chevilles Nylon"),
    "S-K":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "S-R,  S-RL":            ("Chevilles & Fixations", "Chevilles Nylon"),
    "S-C":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "M":                     ("Chevilles & Fixations", "Chevilles Nylon"),
    "M-S":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "MS":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "GM":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "GM/K":                  ("Chevilles & Fixations", "Chevilles Nylon"),
    "FU":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "PA4":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "SXR":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "SXR INOX":              ("Chevilles & Fixations", "Chevilles Nylon"),
    "SXR/K":                 ("Chevilles & Fixations", "Chevilles Nylon"),
    "DUOXPAND":              ("Chevilles & Fixations", "Chevilles Nylon"),
    "DUOXPAND / K":          ("Chevilles & Fixations", "Chevilles Nylon"),
    "DUOXPAND Inox":         ("Chevilles & Fixations", "Chevilles Nylon"),
    "HybridPower":           ("Chevilles & Fixations", "Chevilles Nylon"),
    "GREENLINE PRO":         ("Chevilles & Fixations", "Chevilles Nylon"),

    "HM-S,  HM-PV":         ("Chevilles & Fixations", "Chevilles Métal"),
    "HM/K":                  ("Chevilles & Fixations", "Chevilles Métal"),
    "HM/K + PITONNERIE":    ("Chevilles & Fixations", "Chevilles Métal"),
    "DuoHM Blister":         ("Chevilles & Fixations", "Chevilles Métal"),
    "DuoHM Boites":          ("Chevilles & Fixations", "Chevilles Métal"),
    "DuoHM Sachets":         ("Chevilles & Fixations", "Chevilles Métal"),
    "PINCES HM PRO.":       ("Chevilles & Fixations", "Chevilles Métal"),
    "PINCES HM/K":           ("Chevilles & Fixations", "Chevilles Métal"),
    "FNA II":                ("Chevilles & Fixations", "Chevilles Métal"),
    "FNA II INOX":           ("Chevilles & Fixations", "Chevilles Métal"),

    "DUOTEC":                ("Chevilles & Fixations", "Chevilles Spéciales"),
    "DUOTEC K":              ("Chevilles & Fixations", "Chevilles Spéciales"),
    "DUOSEAL":               ("Chevilles & Fixations", "Chevilles Spéciales"),
    "DUOSEAL K":             ("Chevilles & Fixations", "Chevilles Spéciales"),
    "DUOBLADE - 01":         ("Chevilles & Fixations", "Chevilles Spéciales"),
    "DUOBLADE/K - 03":       ("Chevilles & Fixations", "Chevilles Spéciales"),
    "THERMAX":               ("Chevilles & Fixations", "Chevilles Spéciales"),
    "FILL & FIX":            ("Chevilles & Fixations", "Chevilles Spéciales"),
    "FPX":                   ("Chevilles & Fixations", "Chevilles Spéciales"),

    "FZA":                   ("Chevilles & Fixations", "Ancrages Béton"),
    "FZA INOX":              ("Chevilles & Fixations", "Ancrages Béton"),
    "FH-B":                  ("Chevilles & Fixations", "Ancrages Béton"),
    "FH-H":                  ("Chevilles & Fixations", "Ancrages Béton"),
    "FH-S":                  ("Chevilles & Fixations", "Ancrages Béton"),
    "FH-S INOX":             ("Chevilles & Fixations", "Ancrages Béton"),
    "FH-SK":                 ("Chevilles & Fixations", "Ancrages Béton"),
    "FSA B":                 ("Chevilles & Fixations", "Ancrages Béton"),
    "FSA S":                 ("Chevilles & Fixations", "Ancrages Béton"),

    "EA II, FZEA II":        ("Chevilles & Fixations", "Douilles Zykon"),
    "EA II, FZEA II INOX":   ("Chevilles & Fixations", "Douilles Zykon"),
    "EAWH":                  ("Chevilles & Fixations", "Douilles Zykon"),
    "FZE,  FZUB,  FZUE":    ("Chevilles & Fixations", "Douilles Zykon"),

    "FIT/K DT/K TT/K":      ("Chevilles & Fixations", "Fixations Prêtes"),
    "PD/K, PR/K":            ("Chevilles & Fixations", "Fixations Prêtes"),
    "WD/K,  BOH/K":          ("Chevilles & Fixations", "Fixations Prêtes"),
    "WL/K, S8RD/K":          ("Chevilles & Fixations", "Fixations Prêtes"),
    "KD/K,  KDH/K":          ("Chevilles & Fixations", "Fixations Prêtes"),
    "KD/K, KDH/K":           ("Chevilles & Fixations", "Fixations Prêtes"),
    "K,KD,KDH,KB, DUOTEC":  ("Chevilles & Fixations", "Fixations Prêtes"),
    "TAM/K":                 ("Chevilles & Fixations", "Fixations Prêtes"),

    "GB8/K, FPX-I/K":       ("Chevilles & Fixations", "Isolation"),
    "ETICS":                 ("Chevilles & Fixations", "Isolation"),
    "WDVS / EWI":            ("Chevilles & Fixations", "Isolation"),
    "LS/PRO ISOLANT":        ("Chevilles & Fixations", "Isolation"),
    "LS/PRO NYLON":          ("Chevilles & Fixations", "Isolation"),

    "E FIX":                 ("Chevilles & Fixations", "Fixations Électriques"),

    "F10S":                  ("Chevilles & Fixations", "Chevilles Nylon"),
    "P/C":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "ET":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "ETR":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "DT":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "DHK":                   ("Chevilles & Fixations", "Chevilles Nylon"),
    "CP":                    ("Chevilles & Fixations", "Chevilles Nylon"),
    "BOX HM":                ("Chevilles & Fixations", "Chevilles Métal"),

    # ── Visserie ───────────────────────────────────────────────────
    "POWER FAST TX ZB TF":       ("Visserie", "Vis Torx (TX)"),
    "POWER FAST TX ZB TR":       ("Visserie", "Vis Torx (TX)"),
    "POWER FAST II TX A2 TF":    ("Visserie", "Vis Torx (TX)"),
    "POWER FAST II TX A2/A4 TR": ("Visserie", "Vis Torx (TX)"),
    "POWER FAST II TX A4 TF":    ("Visserie", "Vis Torx (TX)"),
    "CLASSIC FAST TX ZB TF":     ("Visserie", "Vis Torx (TX)"),
    "ClassicFast II":            ("Visserie", "Vis Torx (TX)"),
    "VFM, VFP, ACCESS.":        ("Visserie", "Vis Torx (TX)"),
    "VFM/K + VFP/K":             ("Visserie", "Vis Torx (TX)"),

    "POWER FAST PZ ZB TF":      ("Visserie", "Vis Pozidrive (PZ)"),
    "POWER FAST PZ ZB TR":       ("Visserie", "Vis Pozidrive (PZ)"),
    "POWER FAST PZ A2 TF":       ("Visserie", "Vis Pozidrive (PZ)"),
    "POWER FAST PZ TFB":         ("Visserie", "Vis Pozidrive (PZ)"),
    "CLASSIC FAST PZ ZB TF":     ("Visserie", "Vis Pozidrive (PZ)"),
    "POWERFAST II DIY":          ("Visserie", "Vis Pozidrive (PZ)"),

    "FBS II ULTRACUT CP":        ("Visserie", "Vis à Béton"),
    "FBS II ULTRACUT A4":        ("Visserie", "Vis à Béton"),
    "FBS II Ultracut":           ("Visserie", "Vis à Béton"),
    "VIS FBS":                   ("Visserie", "Vis à Béton"),

    "VIS DE CHARPENTE FPFII STP BC": ("Visserie", "Vis Bois & Charpente"),
    "VIS DE CHARPENTE FPFII WTP BC": ("Visserie", "Vis Bois & Charpente"),
    "Vis de charpente FPF II CTP BC": ("Visserie", "Vis Bois & Charpente"),
    "VIS DE CONSTRUCTION FPF II WT A2": ("Visserie", "Vis Bois & Charpente"),
    "VIS PLANCHER MASSIF":       ("Visserie", "Vis Bois & Charpente"),
    "VIS POUR PANNEAUX MDF":     ("Visserie", "Vis Bois & Charpente"),
    "VIS POWER FULL ISO SARKING FPF ST ZB": ("Visserie", "Vis Bois & Charpente"),
    "VIS RENFORT POWER FULL FPF ST ZB": ("Visserie", "Vis Bois & Charpente"),
    "VIS RENFORT POWER FULL FPF ZT ZB": ("Visserie", "Vis Bois & Charpente"),
    "VIS POUR FACADE INOX":     ("Visserie", "Vis Bois & Charpente"),
    "VIS TERRASSE INOX":        ("Visserie", "Vis Bois & Charpente"),
    "VIS PIEDS DE POTEAUX INOX A2": ("Visserie", "Vis Bois & Charpente"),
    "VIS POUR CONNECTEUR FPF PT ZP": ("Visserie", "Vis Bois & Charpente"),
    "VIS PVB BICHROM.":          ("Visserie", "Vis Bois & Charpente"),
    "VIS TOSS":                  ("Visserie", "Vis Bois & Charpente"),
    "ACCESSOIRES TERRASSE TERRADEC": ("Visserie", "Vis Bois & Charpente"),

    "SOLAR-FIX":                 ("Visserie", "Vis Double Filetage"),

    "TIREFONDS":                 ("Visserie", "Tirefonds"),
    "Tirefond FPF II HWTF BC":  ("Visserie", "Tirefonds"),

    "F8M,  F10M,  TC":          ("Visserie", "Clous"),
    "Cloueurs – accessoires cloueurs": ("Visserie", "Clous"),

    "FAZ, FAZ II, FAZ II Plus":  ("Visserie", "Goujons d'Ancrage"),
    "FAZ INOX, FAZ II Plus R":   ("Visserie", "Goujons d'Ancrage"),
    "FBN, FBN II":               ("Visserie", "Goujons d'Ancrage"),
    "FBN INOX":                  ("Visserie", "Goujons d'Ancrage"),
    "FBN/K":                     ("Visserie", "Goujons d'Ancrage"),
    "Goujons FBNII HDG":         ("Visserie", "Goujons d'Ancrage"),
    "FA-G":                      ("Visserie", "Goujons d'Ancrage"),
    "FAR":                       ("Visserie", "Goujons d'Ancrage"),

    # ── Chimie du Bâtiment ─────────────────────────────────────────
    "FIP CARTOUCHES":            ("Chimie du Bâtiment", "Cartouches Résine"),
    "CIMENT EXPRESS":            ("Chimie du Bâtiment", "Cartouches Résine"),
    "CHIMIQUE FIRESTOP":         ("Chimie du Bâtiment", "Cartouches Résine"),
    "FIP ACCESS.":               ("Chimie du Bâtiment", "Accessoires Chimie"),
    "FIP PISTOLETS":             ("Chimie du Bâtiment", "Pistolets"),
    "FIP TAMIS":                 ("Chimie du Bâtiment", "Tamis"),
    "FIS A":                     ("Chimie du Bâtiment", "Tiges d'Ancrage"),
    "FIS A INOX":                ("Chimie du Bâtiment", "Tiges d'Ancrage"),
    "AMPOULES RM, FHB, FHP":    ("Chimie du Bâtiment", "Ampoules"),
    "SLM, FHY, TAM":             ("Chimie du Bâtiment", "Ampoules"),
    "SLM, FHY, TAM INOX":        ("Chimie du Bâtiment", "Ampoules"),
    "TAM VS, TAM O":             ("Chimie du Bâtiment", "Ampoules"),
    "FHB II":                    ("Chimie du Bâtiment", "Ampoules"),
    "FHB II INOX":               ("Chimie du Bâtiment", "Ampoules"),
    "MOUSSES":                   ("Chimie du Bâtiment", "Mousses"),
    "MOUSSE/MASTIC ACC.":        ("Chimie du Bâtiment", "Mousses"),
    "COLLES":                    ("Chimie du Bâtiment", "Colles & Mastics"),
    "MASTICS":                   ("Chimie du Bâtiment", "Colles & Mastics"),
    "LS/PRO CHIMIE":             ("Chimie du Bâtiment", "Kits Chimie"),

    # ── Supportage & Tuyauterie ────────────────────────────────────
    "FGRS":                      ("Supportage & Tuyauterie", "Colliers Simples"),
    "COLLIERS SIMPLES":          ("Supportage & Tuyauterie", "Colliers Simples"),
    "COLLIERS NUS FRSN":         ("Supportage & Tuyauterie", "Colliers Simples"),
    "FC COLLIERS":               ("Supportage & Tuyauterie", "Colliers Simples"),
    "FRS":                       ("Supportage & Tuyauterie", "Colliers Simples"),
    "FRS L":                     ("Supportage & Tuyauterie", "Colliers Simples"),
    "COLLIERS DOUBLES":          ("Supportage & Tuyauterie", "Colliers Doubles"),
    "COLLIERS DOUBL. ISO.":      ("Supportage & Tuyauterie", "Colliers Doubles"),
    "COLLIERS SIMPL. ISO.":      ("Supportage & Tuyauterie", "Colliers Isolation"),
    'COLLIERS "FROID"':          ("Supportage & Tuyauterie", "Colliers Isolation"),
    "Collier FIRESTOP":          ("Supportage & Tuyauterie", "Colliers Coupe-Feu"),
    "COLLIERS GOUTTIERE":        ("Supportage & Tuyauterie", "Colliers Gouttière"),
    "COLLIERS LGS":              ("Supportage & Tuyauterie", "Colliers LGS"),
    "SUPPORTAGE RAILS":          ("Supportage & Tuyauterie", "Rails & Consoles"),
    "SUPPORTAGE CONSOLES":       ("Supportage & Tuyauterie", "Rails & Consoles"),
    "Rails inserts":             ("Supportage & Tuyauterie", "Rails & Consoles"),
    "RGM":                       ("Supportage & Tuyauterie", "Tiges Filetées"),
    "RGM INOX":                  ("Supportage & Tuyauterie", "Tiges Filetées"),
    "RGM I, IST INOX":           ("Supportage & Tuyauterie", "Tiges Filetées"),
    "RGM II, IST":               ("Supportage & Tuyauterie", "Tiges Filetées"),
    "RODFORCE":                  ("Supportage & Tuyauterie", "Tiges Filetées"),
    "SUPPORTAGE ACCESS.":        ("Supportage & Tuyauterie", "Accessoires Supportage"),
    "SUPPORTAGE BRIDES":         ("Supportage & Tuyauterie", "Brides"),
    "SUPPORTAGE GALVA":          ("Supportage & Tuyauterie", "Supportage Galvanisé"),
    "SUPPORTAGE INOX":           ("Supportage & Tuyauterie", "Supportage Inox"),
    "ETV":                       ("Supportage & Tuyauterie", "Entretoises"),
    "LM/K, ETV/K":               ("Supportage & Tuyauterie", "Entretoises"),
    "FLS":                       ("Supportage & Tuyauterie", "Accessoires Supportage"),
    "FVC":                       ("Supportage & Tuyauterie", "Accessoires Supportage"),
    "FTP":                       ("Supportage & Tuyauterie", "Accessoires Supportage"),

    # ── Outillage & Perçage ────────────────────────────────────────
    "FSS":                       ("Outillage & Perçage", "Outillage Électroportatif"),
    "FORETS SDS PLUS II":        ("Outillage & Perçage", "Forets SDS Plus"),
    "FORETS SDS PLUS IV":        ("Outillage & Perçage", "Forets SDS Plus"),
    "FORETS SDS MAX IV":         ("Outillage & Perçage", "Forets SDS Max"),
    "FORETS HSS":                ("Outillage & Perçage", "Forets HSS"),
    "FORETS HSS-G":              ("Outillage & Perçage", "Forets HSS"),
    "FORETS HSS-Co5%":           ("Outillage & Perçage", "Forets HSS"),
    "FORETS CTS":                ("Outillage & Perçage", "Forets Béton"),
    "FORETS MULTI-MATERIAUX":    ("Outillage & Perçage", "Forets Multi-Matériaux"),
    "FORET ASPIRANT":            ("Outillage & Perçage", "Forets Spéciaux"),
    "FORET POINTER M":           ("Outillage & Perçage", "Forets Spéciaux"),
    "ACCESSOIRES FORETS":        ("Outillage & Perçage", "Accessoires Forets"),
    "ASSORTIMENTS":              ("Outillage & Perçage", "Assortiments Forets"),
    "MECHES BOIS 3 POINTES":     ("Outillage & Perçage", "Mèches Bois"),
    "MECHES BOIS PLATES":        ("Outillage & Perçage", "Mèches Bois"),
    "MECHES BOIS SPIRALE":       ("Outillage & Perçage", "Mèches Bois"),
    "Mèche à façonner":          ("Outillage & Perçage", "Mèches Bois"),
    "SCIE CLOCHE HSS Co":        ("Outillage & Perçage", "Scies Cloches"),
    "ACCESSOIRES SCIE CLOCHE HSS": ("Outillage & Perçage", "Scies Cloches"),
    "EMBOUTS":                   ("Outillage & Perçage", "Embouts de Vissage"),

    # ── Accessoires & Divers ──────────────────────────────────────
    "CAPUCHONS ADK ADF AD":      ("Accessoires & Divers", "Capuchons"),
    "DHM, DTM INOX":             ("Accessoires & Divers", "Rondelles"),
    "FID-R,  FIB, DHM, DTM":    ("Accessoires & Divers", "Rondelles"),
    "RONDELLES A CUVETTE":       ("Accessoires & Divers", "Rondelles"),
    "ROSACES":                   ("Accessoires & Divers", "Rondelles"),
    "L-BOXX":                    ("Accessoires & Divers", "Kits & Assortiments"),
    "ROUNDBOX":                  ("Accessoires & Divers", "Kits & Assortiments"),
    "KITS GRAND PUBLIC":         ("Accessoires & Divers", "Kits & Assortiments"),
    "KIT DPT INDUSTRIE":         ("Accessoires & Divers", "Kits & Assortiments"),
    "PROMO BOOK":                ("Accessoires & Divers", "Kits & Assortiments"),
    "LS/PRO METAL":              ("Accessoires & Divers", "Kits & Assortiments"),
    "SANIT. ACCESS.":            ("Accessoires & Divers", "Sanitaire"),
    "SANIT. PETIT COND.":        ("Accessoires & Divers", "Sanitaire"),
    "SANIT. RACCORDS":           ("Accessoires & Divers", "Sanitaire"),
    "SANIT. RALLONGES":          ("Accessoires & Divers", "Sanitaire"),
    "SANIT. SACHETS":            ("Accessoires & Divers", "Sanitaire"),
    "ACCES. RADIATEUR LAVABO":   ("Accessoires & Divers", "Sanitaire"),
    "VIS VM, PITONS, CROHETS, GONDS": ("Accessoires & Divers", "Quincaillerie"),
    "ARRETS DE PORTE":           ("Accessoires & Divers", "Quincaillerie"),
    "VMVO":                      ("Accessoires & Divers", "Quincaillerie"),
    "PV METAUX":                 ("Accessoires & Divers", "Quincaillerie"),
    "UMV":                       ("Accessoires & Divers", "Quincaillerie"),
    "FDBB":                      ("Accessoires & Divers", "Divers"),
    "FFS":                       ("Accessoires & Divers", "Divers"),
    "GS":                        ("Accessoires & Divers", "Divers"),
    "SGS":                       ("Accessoires & Divers", "Divers"),
    "FUR":                       ("Accessoires & Divers", "Divers"),
    "P9K":                       ("Accessoires & Divers", "Divers"),
    "MS":                        ("Accessoires & Divers", "Divers"),
}

# Fallback: map sheet names to (Univers, Famille) when designation is unknown
SHEET_FALLBACK = {
    "ANCRAGE BETON":       ("Chevilles & Fixations", "Ancrages Béton"),
    "CHEVILLE":            ("Chevilles & Fixations", "Chevilles Nylon"),
    "FIXATIONS":           ("Chevilles & Fixations", "Fixations Prêtes"),
    "DOUILLE":             ("Chevilles & Fixations", "Douilles Zykon"),
    "isolation":           ("Chevilles & Fixations", "Isolation"),
    "VIS A BETON":         ("Visserie", "Vis à Béton"),
    "VIS TORX":            ("Visserie", "Vis Torx (TX)"),
    "VIS TX":              ("Visserie", "Vis Torx (TX)"),
    "VIS PZ Fraisée":      ("Visserie", "Vis Pozidrive (PZ)"),
    "VIS Double filetage": ("Visserie", "Vis Double Filetage"),
    "VIS HEXAGONALE":      ("Visserie", "Vis Hexagonale"),
    "VIS BOIS":            ("Visserie", "Vis Bois & Charpente"),
    "CLOU":                ("Visserie", "Clous"),
    "GOUJON":              ("Visserie", "Goujons d'Ancrage"),
    "TIGES":               ("Chimie du Bâtiment", "Tiges d'Ancrage"),
    "CARTOUCHE RESINE":    ("Chimie du Bâtiment", "Cartouches Résine"),
    "MOUSSE":              ("Chimie du Bâtiment", "Mousses"),
    "COLLIER":             ("Supportage & Tuyauterie", "Colliers Simples"),
    "ECROU":               ("Supportage & Tuyauterie", "Accessoires Supportage"),
    "ENTRETOISE":          ("Supportage & Tuyauterie", "Entretoises"),
    "RONDELLE":            ("Accessoires & Divers", "Rondelles"),
    "OUTILLAGES":          ("Outillage & Perçage", "Outillage Électroportatif"),
    "FORETS & MECHES":     ("Outillage & Perçage", "Forets Béton"),
    "EMBOUTS":             ("Outillage & Perçage", "Embouts de Vissage"),
    "DISQUE":              ("Visserie", "Vis à Béton"),
    "CAPUCHON":            ("Accessoires & Divers", "Capuchons"),
    "DIVERS 1":            ("Accessoires & Divers", "Divers"),
    "DIVERS 2":            ("Accessoires & Divers", "Divers"),
    "Feuil7":              ("Accessoires & Divers", "Divers"),
}

# Standard header columns we expect (normalized)
EXPECTED_HEADERS = {"références", "art", "familles", "designation", "désignation gr art 2",
                    "designation sap", "minimum de commande", "minimum\nde commande",
                    "unite prix", "unité prix", "uq prix", "uq prix", "tarif", "tarif 01-2026 uvc"}


def classify_product(designation, sheet_name=None):
    """
    Détermine (Univers, Famille, Sous-famille) via règles strictes basées sur la désignation.
    """
    desig = str(designation or "").strip()

    # Try exact match in the map
    if desig in SOUS_FAMILLE_MAP:
        univers, famille = SOUS_FAMILLE_MAP[desig]
        return univers, famille, desig if desig else "Non classé"

    # Fallback to sheet name
    if sheet_name in SHEET_FALLBACK:
        univers, famille = SHEET_FALLBACK[sheet_name]
        return univers, famille, desig if desig else "Non classé"

    # Ultimate fallback
    return "Accessoires & Divers", "Divers", desig if desig else "Non classé"


def parse_row(row, header_row_index=0):
    """
    Parse a single Excel row into a product dict.
    Returns None if the row is empty or is a header/description row.
    """
    vals = list(row)

    # Need at least reference (col A)
    if len(vals) < 7:
        return None

    ref = vals[0]
    famille_desc = vals[1]
    designation = vals[2]
    min_cmd = vals[3]
    unite_prix = vals[4]
    uq_prix = vals[5]
    tarif = vals[6]

    # Skip empty rows
    if ref is None and famille_desc is None:
        return None

    # Skip header rows
    if ref is not None and str(ref).strip().lower() in ("références", "art", "ref"):
        return None
    if famille_desc is not None and str(famille_desc).strip().lower() in ("familles", "designation sap"):
        return None

    # Skip description-only rows (no reference number)
    if ref is None:
        return None

    # Validate reference is numeric-ish
    try:
        ref_str = str(int(float(str(ref)))) if ref else ""
    except (ValueError, TypeError):
        # Some refs might be text — that's a description row
        return None

    if not ref_str:
        return None

    return {
        "reference": ref_str,
        "designation": str(famille_desc).strip() if famille_desc else "",
        "sous_famille": str(designation).strip() if designation else "",
        "min_commande": int(min_cmd) if min_cmd else 1,
        "unite_prix": float(unite_prix) if unite_prix else 1,
        "uq_prix": str(uq_prix).strip() if uq_prix else "PCE",
        "tarif": float(tarif) if tarif else 0,
    }


def extract_images_from_excel(filepath):
    """
    Extract all images from an Excel file using zipfile (most reliable method).
    Returns a dict: {sheet_name: {row_number: (image_data, image_type)}}
    """
    images_by_sheet = {}

    try:
        with zipfile.ZipFile(filepath, 'r') as z:
            # List all files in the xlsx
            all_files = z.namelist()
            print(f"Files in xlsx: {[f for f in all_files if 'image' in f.lower() or 'media' in f.lower()]}")

            # Extract drawing relationships to map rIds to image files
            rels_files = [f for f in all_files if f.startswith('xl/drawings/_rels/') and f.endswith('.rels')]
            drawing_rels = {}
            for rels_file in rels_files:
                try:
                    rels_content = z.read(rels_file)
                    root = ET.fromstring(rels_content)
                    # Register namespaces
                    namespaces = {
                        'r': 'http://schemas.openxmlformats.org/package/2006/relationships',
                        'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'
                    }

                    rels_dict = {}
                    for rel in root.findall('r:Relationship', namespaces):
                        r_id = rel.get('Id')
                        target = rel.get('Target')
                        rels_dict[r_id] = target
                    drawing_rels[rels_file] = rels_dict
                    print(f"  Parsed {rels_file}: {len(rels_dict)} relationships")
                except Exception as e:
                    print(f"  Error parsing {rels_file}: {e}")

            # Extract drawings to get image positions
            drawing_files = [f for f in all_files if f.startswith('xl/drawings/drawing') and f.endswith('.xml')]
            print(f"Found drawing files: {drawing_files}")

            for drawing_file in drawing_files:
                try:
                    # Get corresponding sheet by parsing the drawing number
                    drawing_num = re.search(r'drawing(\d+)\.xml', drawing_file)
                    if not drawing_num:
                        continue

                    drawing_idx = int(drawing_num.group(1))

                    # Get the rels file for this drawing
                    rels_path = f'xl/drawings/_rels/drawing{drawing_idx}.xml.rels'
                    rels_dict = drawing_rels.get(rels_path, {})

                    # Read drawing XML
                    drawing_content = z.read(drawing_file)
                    root = ET.fromstring(drawing_content)

                    # Register namespaces
                    namespaces = {
                        'xdr': 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
                        'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
                        'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
                    }

                    sheet_images = {}

                    # Find all two-cell anchors (image anchors)
                    for anchor in root.findall('.//xdr:twoCellAnchor', namespaces):
                        # Get from row
                        from_cell = anchor.find('xdr:from', namespaces)
                        if from_cell is not None:
                            row_elem = from_cell.find('xdr:row', namespaces)
                            if row_elem is not None:
                                row = int(row_elem.text) + 1  # 0-based to 1-based

                                # Find the picture/blip
                                pic = anchor.find('.//xdr:pic', namespaces)
                                if pic is not None:
                                    blip = pic.find('.//a:blip', namespaces)
                                    if blip is not None:
                                        # Get the rId
                                        embed = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
                                        if embed and embed in rels_dict:
                                            image_path = rels_dict[embed]
                                            # Image path is relative to xl/
                                            full_image_path = 'xl/' + image_path.replace('../', '')

                                            # Read the image
                                            if full_image_path in z.namelist():
                                                image_data = z.read(full_image_path)
                                                # Determine type from extension
                                                ext = image_path.split('.')[-1].lower()
                                                if ext in ('jpg', 'jpeg'):
                                                    image_type = 'image/jpeg'
                                                elif ext == 'png':
                                                    image_type = 'image/png'
                                                elif ext == 'gif':
                                                    image_type = 'image/gif'
                                                else:
                                                    image_type = f'image/{ext}'

                                                sheet_images[row] = (image_data, image_type)
                                                print(f"  Found image at row {row}: {full_image_path}, size={len(image_data)} bytes")

                    # Also try one-cell anchors
                    for anchor in root.findall('.//xdr:oneCellAnchor', namespaces):
                        from_cell = anchor.find('xdr:from', namespaces)
                        if from_cell is not None:
                            row_elem = from_cell.find('xdr:row', namespaces)
                            if row_elem is not None:
                                row = int(row_elem.text) + 1

                                pic = anchor.find('.//xdr:pic', namespaces)
                                if pic is not None:
                                    blip = pic.find('.//a:blip', namespaces)
                                    if blip is not None:
                                        embed = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
                                        if embed and embed in rels_dict:
                                            image_path = rels_dict[embed]
                                            full_image_path = 'xl/' + image_path.replace('../', '')

                                            if full_image_path in z.namelist():
                                                image_data = z.read(full_image_path)
                                                ext = image_path.split('.')[-1].lower()
                                                if ext in ('jpg', 'jpeg'):
                                                    image_type = 'image/jpeg'
                                                elif ext == 'png':
                                                    image_type = 'image/png'
                                                elif ext == 'gif':
                                                    image_type = 'image/gif'
                                                else:
                                                    image_type = f'image/{ext}'

                                                sheet_images[row] = (image_data, image_type)
                                                print(f"  Found image (oneCell) at row {row}: {full_image_path}, size={len(image_data)} bytes")

                    if sheet_images:
                        # Map drawing index to sheet name later
                        images_by_sheet[f'drawing{drawing_idx}'] = sheet_images
                        print(f"  Total images in {drawing_file}: {len(sheet_images)}")

                except Exception as e:
                    print(f"  Error parsing {drawing_file}: {e}")
                    import traceback
                    traceback.print_exc()

    except Exception as e:
        print(f"Error extracting images from Excel: {e}")

    return images_by_sheet


def get_sheet_drawing_mapping(wb):
    """
    Map sheet names to their drawing file numbers.
    Returns dict: {sheet_name: drawing_index}
    """
    mapping = {}

    try:
        # Get sheet IDs from workbook
        sheet_ids = {}
        for idx, sheet in enumerate(wb._sheets):
            sheet_ids[sheet.title] = idx + 1

        print(f"Sheets in workbook: {list(sheet_ids.keys())}")

        # For each sheet, try to find its drawing
        # In Excel, drawings are numbered consecutively, not necessarily matching sheet order
        for sheet in wb._sheets:
            # Try to access the sheet's drawing property
            # In openpyxl, this is stored in sheet._drawing
            drawing_idx = None
            if hasattr(sheet, '_drawing') and sheet._drawing:
                # The drawing object might have an id
                drawing_idx = getattr(sheet._drawing, 'id', None)
                if drawing_idx:
                    mapping[sheet.title] = drawing_idx

        print(f"Sheet-drawing mapping: {mapping}")
    except Exception as e:
        print(f"Error getting sheet-drawing mapping: {e}")

    return mapping


def extract_images_from_sheet(ws, wb, filepath=None, images_by_sheet=None):
    """
    Extract images from an Excel worksheet.
    Returns a dict mapping row numbers to (image_data, image_type) tuples.
    """
    images_map = {}

    # Try the zipfile method first if filepath is provided
    if filepath and images_by_sheet:
        try:
            # Find which drawing this sheet uses
            sheet_idx = None
            for idx, sheet in enumerate(wb._sheets):
                if sheet.title == ws.title:
                    sheet_idx = idx + 1
                    break

            if sheet_idx:
                drawing_key = f'drawing{sheet_idx}'
                if drawing_key in images_by_sheet:
                    images_map = images_by_sheet[drawing_key]
                    print(f"  Using pre-extracted images for {ws.title}: {len(images_map)} images")
                    return images_map
        except Exception as e:
            print(f"  Error using pre-extracted images: {e}")

    # Fallback to openpyxl method
    try:
        if hasattr(ws, '_images') and ws._images:
            for img in ws._images:
                try:
                    anchor = img.anchor
                    row = None

                    if hasattr(anchor, '_from'):
                        row = anchor._from.row + 1
                    elif hasattr(anchor, 'row'):
                        row = anchor.row + 1

                    if row is None:
                        continue

                    image_data = None
                    image_type = 'image/png'

                    if hasattr(img, '_data') and img._data:
                        image_data = img._data
                    elif hasattr(img, 'blob') and img.blob:
                        image_data = img.blob

                    if hasattr(img, 'format'):
                        fmt = img.format.lower() if img.format else 'png'
                        if fmt in ('jpeg', 'jpg'):
                            image_type = 'image/jpeg'
                        elif fmt == 'png':
                            image_type = 'image/png'

                    if image_data:
                        images_map[row] = (image_data, image_type)

                except Exception as e:
                    continue

    except Exception as e:
        print(f"Error in extract_images_from_sheet fallback: {e}")

    return images_map


def import_excel(filepath):
    """
    Import the full Excel workbook into the structured database.
    Returns stats dict.
    """
    init_db()
    conn = get_db()
    cursor = conn.cursor()

    print(f"\n{'='*60}")
    print(f"Importing Excel file: {filepath}")
    print(f"{'='*60}\n")

    # Load workbook with images (not read_only for image extraction)
    wb = openpyxl.load_workbook(filepath, data_only=True)

    # Extract all images from the Excel file first (using zipfile method)
    print("Extracting images from Excel file...")
    images_by_sheet = extract_images_from_excel(filepath)
    print(f"Total sheets with images: {len(images_by_sheet)}")
    for key, val in images_by_sheet.items():
        print(f"  {key}: {len(val)} images")

    stats = {"total": 0, "imported": 0, "skipped": 0, "duplicates": 0, "errors": 0, "images": 0}
    seen_refs = set()

    # Check existing references
    existing = cursor.execute("SELECT reference FROM produits").fetchall()
    for row in existing:
        seen_refs.add(row["reference"])

    skip_sheets = {"imane", "2.0 imane"}

    for sheet_name in wb.sheetnames:
        if sheet_name in skip_sheets:
            continue

        print(f"\nProcessing sheet: {sheet_name}")
        ws = wb[sheet_name]

        # Extract images from this sheet (maps row number -> image data)
        images_map = extract_images_from_sheet(ws, wb, filepath, images_by_sheet)
        print(f"  Images found in this sheet: {len(images_map)}")
        if images_map:
            print(f"  Image rows: {list(images_map.keys())}")

        for i, row in enumerate(ws.iter_rows(values_only=True)):
            stats["total"] += 1
            row_num = i + 1  # 1-based row number

            product = parse_row(row, i)
            if product is None:
                stats["skipped"] += 1
                continue

            # Check duplicate
            if product["reference"] in seen_refs:
                stats["duplicates"] += 1
                continue

            seen_refs.add(product["reference"])

            # Get image for this row if exists
            image_data = None
            image_type = None
            if row_num in images_map:
                image_data, image_type = images_map[row_num]
                stats["images"] += 1

            # Classify
            univers_name, famille_name, sf_name = classify_product(
                product["sous_famille"], sheet_name
            )

            try:
                # Get default fournisseur ID (Fischer)
                row_fo = cursor.execute(
                    "SELECT id FROM fournisseurs WHERE nom = ?", ("Fischer",)
                ).fetchone()
                fournisseur_id = row_fo["id"] if row_fo else 1

                # Get or create univers
                row_u = cursor.execute(
                    "SELECT id FROM univers WHERE nom = ?", (univers_name,)
                ).fetchone()
                if row_u:
                    univers_id = row_u["id"]
                else:
                    cursor.execute(
                        "INSERT INTO univers (nom) VALUES (?)", (univers_name,)
                    )
                    univers_id = cursor.lastrowid

                # Get or create famille
                row_f = cursor.execute(
                    "SELECT id FROM familles WHERE nom = ? AND univers_id = ?",
                    (famille_name, univers_id)
                ).fetchone()
                if row_f:
                    famille_id = row_f["id"]
                else:
                    cursor.execute(
                        "INSERT INTO familles (nom, univers_id) VALUES (?, ?)",
                        (famille_name, univers_id)
                    )
                    famille_id = cursor.lastrowid

                # Get or create sous-famille
                row_sf = cursor.execute(
                    "SELECT id FROM sous_familles WHERE nom = ? AND famille_id = ?",
                    (sf_name, famille_id)
                ).fetchone()
                if row_sf:
                    sf_id = row_sf["id"]
                else:
                    cursor.execute(
                        "INSERT INTO sous_familles (nom, famille_id) VALUES (?, ?)",
                        (sf_name, famille_id)
                    )
                    sf_id = cursor.lastrowid

                # Insert product with image if available
                cursor.execute("""
                    INSERT INTO produits
                        (reference, designation, sous_famille_id, fournisseur_id,
                         min_commande, unite_prix, uq_prix, tarif, image_data, image_type)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    product["reference"],
                    product["designation"],
                    sf_id,
                    fournisseur_id,
                    product["min_commande"],
                    product["unite_prix"],
                    product["uq_prix"],
                    product["tarif"],
                    image_data,
                    image_type,
                ))

                stats["imported"] += 1

            except Exception as e:
                stats["errors"] += 1
                print(f"Error importing {product['reference']}: {e}")

    conn.commit()
    conn.close()
    wb.close()

    return stats
