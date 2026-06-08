# 📦 TVIS B2B Catalog Manager

Bienvenue sur le gestionnaire de catalogue B2B TVIS. Ce projet est une application web performante de type ERP conçue pour gérer, importer, filtrer et mettre à jour de larges catalogues de produits (Fischer, Klimas, Soudal, etc.) avec une précision chirurgicale.

## ✨ Fonctionnalités Principales

*   **Interface B2B Haute Densité :** Une interface utilisateur optimisée pour la productivité, permettant la visualisation d'un grand nombre de références, prix, EAN, et conditionnements.
*   **Système d'Import Sélectif (Smart Sync) :** Un moteur de synchronisation de base de données avancé. Lors de l'import d'un fichier JSON, le système compare les données entrantes avec la base de données actuelle et génère un rapport de différences interactif (Ajouts, Modifications champ par champ, Suppressions). Vous pouvez choisir exactement quelles lignes appliquer.
*   **Moteur de Conversion Fournisseurs :** Des scripts Python sur-mesure capables de lire des formats Excel complexes et non-standardisés (comme les grilles tarifaires Klimas ou Soudal) pour les normaliser en un format unifié (`tvis_produits_v1`).
*   **Gestion Hiérarchique :** Arborescence complète (Univers > Familles > Sous-familles) pour une navigation fluide dans le catalogue.

## 🛠️ Stack Technique

*   **Backend :** Python 3.10+, FastAPI, SQLAlchemy (SQLite)
*   **Frontend :** React 18, TypeScript, Vite, Tailwind CSS
*   **Outils de parsing :** `openpyxl` (pour l'analyse Excel)

## 🚀 Démarrer le projet en local

### 1. Lancer le Backend (API)
Ouvrez un terminal à la racine du projet :
```bash
# Activer l'environnement virtuel (si applicable)
# Installation des dépendances
pip install -r requirements.txt

# Lancer le serveur FastAPI (port par défaut : 8001)
python -m app.main
```

### 2. Lancer le Frontend (UI)
Ouvrez un second terminal dans le dossier `frontend` :
```bash
cd frontend

# Installation des dépendances Node
npm install

# Lancer le serveur de développement Vite
npm run dev
```

L'application sera accessible sur `http://localhost:5173`.

## 📁 Structure du Projet

*   `/app` : Code source du backend FastAPI (routes, modèles de BDD, logique métier).
*   `/frontend` : Code source de l'application React.
*   `/Klimas` & `/Soudal` : Scripts de conversion spécialisés (`convert_*.py`) pour extraire et normaliser les fichiers Excel bruts des fournisseurs vers notre format JSON.

---
*Conçu et développé pour optimiser la gestion de catalogue B2B de TVIS.*
