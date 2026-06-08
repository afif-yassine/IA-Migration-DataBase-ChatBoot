# 📊 Rapport Complet — Système d'Import Universel Excel + Web Scraping

## 1. Vue d'Ensemble du Projet

### Ce que tu veux construire
Un système intelligent capable de :
1. **Importer n'importe quel fichier Excel fournisseur** (Fischer, Soudal, TVIS, ou tout autre futur fournisseur)
2. **Détecter automatiquement** le fournisseur, les colonnes, et la structure
3. **Classifier les produits** dans ta hiérarchie existante (Univers → Famille → Sous-Famille)
4. **Générer un rapport complet** avant import pour validation manuelle
5. **Migrer des données depuis des sites web** d'autres projets existants

### Base de données actuelle

```mermaid
graph TD
    U[Univers<br/>6 catégories] --> F[Familles]
    F --> SF[Sous-Familles]
    SF --> P[Produits]
    FO[Fournisseurs] --> P
    P --- |alias_group_id| P2[Produits liés]
```

| Table | Contenu actuel |
|-------|---------------|
| `univers` | 6 catégories fixes (Chevilles, Visserie, Chimie, Supportage, Outillage, Accessoires) |
| `familles` | ~30 familles |
| `sous_familles` | ~150 sous-familles |
| `produits` | ~2600 produits (Fischer uniquement) |
| `fournisseurs` | 1 (Fischer) |

---

## 2. Les 3 Approches Comparées

### Approche A : 🤖 100% Automatique avec LLM

> Le système utilise un modèle IA pour analyser chaque fichier Excel, mapper les colonnes, et classifier les produits automatiquement.

**Comment ça marche :**
1. Upload Excel → LLM analyse les en-têtes + échantillons de données
2. LLM retourne un mapping JSON `{ "colonne_excel": "champ_db" }`
3. LLM classifie chaque produit dans l'univers approprié
4. Rapport généré → validation humaine → import

**Avantages :**
- ✅ Zéro code spécifique par fournisseur
- ✅ Fonctionne avec n'importe quel format inconnu
- ✅ S'améliore si le modèle s'améliore

**Inconvénients :**
- ❌ Coût récurrent (API) ou hardware (local)
- ❌ Résultats parfois incohérents (hallucinations)
- ❌ Lent (2-5 sec par appel LLM)
- ❌ Dépendance à un service externe (API) ou un setup technique (local)

---

### Approche B : ⚙️ Hybride (Règles + LLM Fallback) — ⭐ RECOMMANDÉE

> Le système utilise des règles pattern-matching en priorité, et ne fait appel au LLM **que** pour les cas ambigus ou inconnus.

**Comment ça marche :**
1. Upload Excel → Règles analysent les en-têtes (aliases, similarité)
2. Si confiance > 85% → mapping automatique (0 coût IA)
3. Si confiance < 60% → LLM appelé uniquement pour ces colonnes
4. Classification par mots-clés + LLM fallback
5. Rapport généré → validation humaine → import

**Avantages :**
- ✅ Rapide pour les formats connus (0 latence IA)
- ✅ Coût IA minimal (seulement les cas ambigus)
- ✅ Fiable et prévisible pour 90% des cas
- ✅ Le LLM gère les 10% de cas edge
- ✅ Apprend : les mappings manuels sont sauvegardés pour la prochaine fois

**Inconvénients :**
- ❌ Nécessite de maintenir les listes d'aliases
- ❌ Premier import d'un nouveau fournisseur = plus de travail

---

### Approche C : 📝 100% Manuel (Script Python par fournisseur)

> Tu écris un script Python dédié pour chaque fournisseur, avec les colonnes codées en dur.

**Comment ça marche :**
1. Tu reçois un nouveau fichier Excel
2. Tu analyses manuellement la structure
3. Tu écris/modifies un script Python spécifique
4. Tu lances le script

**Avantages :**
- ✅ Zéro coût IA
- ✅ 100% contrôle et prévisibilité
- ✅ Pas de dépendance externe

**Inconvénients :**
- ❌ ~2-4h de travail par nouveau fournisseur
- ❌ Maintenance : si un fournisseur change son format → refaire le script
- ❌ Ne scale pas (20 fournisseurs = 20 scripts à maintenir)
- ❌ Pas d'interface utilisateur — tout en ligne de commande

---

## 3. Comparaison des Coûts IA

### Scénario typique : Import d'1 fichier Excel
- **~1000 produits** par fichier
- **~15 colonnes** à mapper
- **~5 appels LLM** nécessaires (mapping + classification)
- **~2000 tokens input + ~500 tokens output** par appel

| Tokens par import | Input | Output | Total |
|-------------------|-------|--------|-------|
| 5 appels × 2000 input | 10,000 | 2,500 | 12,500 tokens |

### Prix par import (1 fichier)

| Fournisseur IA | Modèle | Coût / import | Coût / mois (10 imports) |
|:---|:---|---:|---:|
| **Ollama Local** | Llama 3 8B | **0.00 €** | **0.00 €** |
| **Groq** (free tier) | Llama 3.1 8B | **0.00 €** | **0.00 €** |
| **Mistral API** | Mistral Small | **~0.001 €** | **~0.01 €** |
| **OpenAI** | GPT-4o Mini | **~0.002 €** | **~0.02 €** |
| **Anthropic** | Claude Haiku 4.5 | **~0.02 €** | **~0.20 €** |
| **OpenAI** | GPT-4o | **~0.05 €** | **~0.50 €** |
| **Anthropic** | Claude Sonnet 4.6 | **~0.08 €** | **~0.80 €** |

> [!TIP]
> **Conclusion prix** : Pour ton usage (quelques imports par mois), le coût IA est **négligeable** quelle que soit l'option. Même Claude Sonnet coûterait moins d'1€/mois. Groq ou Ollama = 0€.

### Coût hardware local (Ollama)

| Config | Modèle supporté | Coût hardware |
|:---|:---|---:|
| Ton PC actuel (8-16GB RAM) | Llama 3 8B | **0 €** (déjà inclus) |
| Upgrade RAM 32GB | Llama 3 8B (rapide) | ~60-100 € |
| GPU RTX 3060 12GB | Llama 3 8B (très rapide) | ~250-350 € |
| GPU RTX 4090 24GB | Llama 3 70B | ~1500-2000 € |

> [!NOTE]
> **Llama 3 8B** est largement suffisant pour du mapping de colonnes Excel. Pas besoin d'un modèle 70B.

---

## 4. Tableau Décisionnel Final

| Critère | A. 100% IA | B. Hybride ⭐ | C. 100% Manuel |
|:---|:---:|:---:|:---:|
| **Coût IA** | ~0.50€/mois | ~0.05€/mois | 0€ |
| **Temps de dev initial** | 3-4 jours | 2-3 jours | 1 jour/fournisseur |
| **Temps par nouveau fournisseur** | ~0 min | ~5-15 min | 2-4 heures |
| **Fiabilité (formats connus)** | 85% | 98% | 100% |
| **Fiabilité (formats inconnus)** | 75% | 80% | 0% (pas supporté) |
| **Maintenance** | Faible | Faible | Élevée |
| **Scalabilité** | ⭐⭐⭐ | ⭐⭐⭐ | ⭐ |
| **Offline possible** | ❌ (sauf Ollama) | ✅ (Ollama) | ✅ |
| **Rapport pré-import** | ✅ | ✅ | ❌ |

---

## 5. ⭐ Ma Recommandation : Approche B Hybride

### Stack technique recommandé

```
┌──────────────────────────────────────────┐
│         Frontend (HTML/JS/CSS)           │
│  Upload → Rapport → Validation → Import  │
├──────────────────────────────────────────┤
│         Backend (FastAPI/Python)          │
│                                          │
│  1. Détection fournisseur (règles)       │
│  2. Mapping colonnes (aliases + fuzzy)   │
│  3. LLM Fallback (Ollama local / Groq)   │
│  4. Classification produits (mots-clés)  │
│  5. Staging + rapport + import final     │
├──────────────────────────────────────────┤
│         SQLite Database                   │
│  univers → familles → sous_familles      │
│  → produits (+ ean, conditionnement)     │
└──────────────────────────────────────────┘
```

### Ordre de priorité LLM (cascade)

```python
# 1. Gratuit et rapide — essayer en premier
OLLAMA_LOCAL  = "http://localhost:11434"   # Llama 3 8B — 0€, offline

# 2. Gratuit cloud — fallback si Ollama pas installé
GROQ_FREE    = "https://api.groq.com"     # Llama 3.1 8B — 0€, rate-limited

# 3. Très cheap — fallback si Groq limité
MISTRAL_API  = "https://api.mistral.ai"   # Mistral Small — 0.001€/import

# 4. Dernier recours — jamais nécessaire pour du mapping
OPENAI_API   = "https://api.openai.com"   # GPT-4o Mini — 0.002€/import
```

---

## 6. Migration depuis un Site Web

### Ce que tu as mentionné
Tu as un autre projet avec un site web dont tu veux migrer les données.

### Approches possibles

| Méthode | Quand l'utiliser | Complexité |
|:---|:---|:---:|
| **Export DB direct** | Si tu as accès à la base de données du site | ⭐ Facile |
| **API du site** | Si le site a une API REST | ⭐⭐ Moyen |
| **Web scraping (Python)** | Si pas d'accès DB ni API | ⭐⭐⭐ Complexe |
| **Export CSV/Excel du site** | Si le site permet l'export | ⭐ Facile |

### Recommandation
1. **D'abord** : Vérifie si le site a un export (CSV, Excel, JSON)
2. **Ensuite** : Vérifie si tu as accès à la base de données
3. **Dernier recours** : Web scraping avec `requests` + `BeautifulSoup` ou `Playwright`

> [!IMPORTANT]
> Pour que je puisse t'aider avec la migration web, j'aurais besoin de :
> - L'URL du site web
> - Le type de données à migrer (produits, fournisseurs, catégories ?)
> - Si tu as accès à la base de données du site
> - La technologie du site (WordPress, Shopify, custom ?)

---

## 7. Plan d'Action Recommandé

### Phase 1 — Import Excel Universel (En cours ✅)
- [x] Analyse des 3 fichiers Excel (Fischer, Soudal, TVIS)
- [x] Rewrite du `smart_importer.py` avec détection fournisseur
- [x] Migrations database (EAN, conditionnement, etc.)
- [ ] Mise à jour des routes API
- [ ] Mise à jour du frontend (wizard 3 étapes)
- [ ] Tests avec les 3 fichiers

### Phase 2 — LLM Fallback
- [ ] Intégrer cascade Ollama → Groq → Mistral
- [ ] Cache des mappings appris pour éviter les appels répétés
- [ ] Test avec un fichier Excel totalement inconnu

### Phase 3 — Migration Web
- [ ] Identifier la source de données web
- [ ] Écrire le script de migration adapté
- [ ] Mapper les données vers la même DB

### Estimation temps total
| Phase | Effort |
|:---|:---|
| Phase 1 | ~1-2 jours |
| Phase 2 | ~0.5 jour |
| Phase 3 | Dépend de la source web |

---

## 8. Résumé Exécutif

> [!IMPORTANT]
> ### Décisions clés
> 
> 1. **Approche** : Hybride (règles + LLM fallback) ⭐
> 2. **LLM principal** : Ollama local (Llama 3 8B) — **gratuit, offline**
> 3. **LLM backup** : Groq free tier — **gratuit, cloud**
> 4. **Coût mensuel estimé** : **0€** (tout en local/gratuit)
> 5. **Le LLM n'est utilisé que pour les cas ambigus** (~10% des colonnes)
> 6. **Rapport pré-import obligatoire** avant toute insertion en DB
> 7. **Migration web** : à analyser selon la source

### Ce que le système fera concrètement

```
📁 Tu uploades "TARIF_NOUVEAU_FOURNISSEUR.xlsx"
    │
    ▼
🔍 Détection automatique : "Nouveau Fournisseur" (créé si besoin)
    │
    ▼
📋 Mapping des colonnes :
    "Réf Article" → reference (95% confiance)
    "Libellé"     → designation (90% confiance)
    "PU HT"       → tarif (88% confiance)
    "??KOLAX??"   → ❓ LLM appelé → "conditionnement" (75%)
    │
    ▼
📊 RAPPORT COMPLET :
    ┌─────────────────────────────────────┐
    │ 📦 842 produits détectés            │
    │ 🆕 3 nouvelles catégories           │
    │ ⚠️  12 doublons avec Fischer        │
    │ ✅ 830 prêts à importer             │
    │                                     │
    │ [Voir détails] [Modifier] [Valider] │
    └─────────────────────────────────────┘
    │
    ▼
✅ Tu valides → Import en base de données
```
