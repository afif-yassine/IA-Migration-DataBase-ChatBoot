# 📝 TVIS B2B Catalog - Developer Handover Document

Bienvenue sur le projet TVIS B2B Catalog ! Ce document a pour but de te donner une vision claire de l'architecture, de ce qui a été accompli, et de la direction technique du projet pour te permettre de reprendre le flambeau efficacement.

## 🎯 Objectif du Projet
Le but est de créer un ERP/Gestionnaire de catalogue hyper-réactif capable de consolider les bases de données de multiples fournisseurs de matériel (Fischer, Klimas, Soudal). Le système doit permettre des mises à jour régulières (imports) tout en évitant les écrasements accidentels, d'où la création d'un workflow "Smart Sync / Selective Import".

## 🏗️ Architecture Globale

*   **Backend (`/app`) :** API REST en FastAPI. La base de données est SQLite (via SQLAlchemy).
    *   Fichier clé : `routes.py` contient la logique métier et les endpoints.
    *   Les modèles SQLAlchemy définissent les `produits`, `fournisseurs`, `categories` (univers, familles, sous_familles).
*   **Frontend (`/frontend`) :** React + TypeScript + Vite.
    *   UI basée sur Tailwind CSS.
    *   Fichiers clés : `src/pages/Products.tsx` (interface principale B2B) et `src/components/ui` (composants réutilisables).

## ✅ Ce qui a été accompli (Statut Actuel)

1.  **L'Interface Utilisateur B2B :**
    Une interface de type ERP très dense a été mise en place. Elle gère la pagination, le filtrage avancé par recherche et catégories, et l'affichage des conditionnements, tarifs et prix de vente.
2.  **Workflow d'Import Sélectif (Le cœur du système) :**
    Nous avons banni les imports destructeurs (qui vident et remplacent la DB). À la place, nous avons construit un système d'analyse diff :
    *   **Analyze (`/api/produits/import/analyze`) :** L'utilisateur upload un fichier JSON (`tvis_produits_v1`). Le backend compare chaque produit par ID ou Référence avec la BDD. Il retourne un diff classé en : *Ajouts*, *Modifications* (avec historique détaillé de ce qui change, ex: Prix `10.0 -> 12.5`), et *Suppressions*.
    *   **Apply (`/api/produits/import/apply`) :** L'UI affiche un tiroir (Drawer) avec des cases à cocher. L'utilisateur sélectionne chirurgicalement les actions à appliquer. Le backend exécute cela dans une transaction SQL sécurisée (`conn.rollback()` en cas d'échec).
3.  **Scripts de Normalisation Excel (Dossiers `Klimas/` et `Soudal/`) :**
    Les fournisseurs envoient des fichiers Excel chaotiques. Plutôt que de coder un import Excel direct monolithique, nous avons développé des scripts Python de "Staging" (ex: `convert_klimas_final.py`, `convert_soudal.py`).
    *   **Ce qu'ils font :** Ils lisent les fichiers Excel bruts, détectent les couleurs, dimensions et conditionnements pour les *concaténer dynamiquement dans la désignation* (afin de créer des noms de produits 100% uniques), lient les produits aux bonnes catégories Fischer, et génèrent le JSON standardisé prêt à être uploadé via l'UI.

## 🚧 Ce qu'il reste à faire (Next Steps)

1.  **Système d'Alias (Phase 4.4) :**
    Plusieurs fournisseurs peuvent vendre *exactement le même produit physique*. Il faut finaliser le système d'"Alias" permettant de lier ces références sous un même groupe de produits (Alias Group) pour pouvoir comparer les prix d'achat et calculer le meilleur tarif/remise automatiquement.
2.  **Optimisation des Images :**
    L'import gère actuellement les images encodées en Base64. À terme, si le catalogue devient énorme, il faudra migrer vers un stockage fichier classique (S3 ou local) et ne stocker que l'URL en base.
3.  **Refactoring Backend :**
    Le fichier `app/routes.py` est devenu assez volumineux. Une bonne pratique serait de le scinder en plusieurs routeurs (ex: `routers/products.py`, `routers/import.py`, `routers/categories.py`).

## 💡 Conseils Techniques
*   **Transactions DB :** Si tu modifies la logique d'import, assure-toi de toujours conserver le système de transaction (`db.begin()`) pour éviter d'avoir une base de données corrompue si une erreur survient au milieu de 3000 requêtes d'insertion.
*   **Format JSON :** Le format cible standard est toujours `tvis_produits_v1`. Regarde le script `convert_klimas_final.py` pour comprendre comment il est structuré.

Bon courage et bon code ! 🚀
