"""
ai_service.py — Multi-provider AI integration for the import wizard.

Supported providers (auto-detected, in priority order):
  1. Gemini   — set GEMINI_API_KEY (or GOOGLE_API_KEY) + `pip install google-generativeai`
  2. Claude   — set ANTHROPIC_API_KEY + `pip install anthropic`
  3. Stub     — no key configured; returns realistic mock suggestions

The action shape returned is identical across all modes, so the
frontend doesn't change when you swap providers.

Quick start (Gemini, free tier):
  pip install google-generativeai
  echo GEMINI_API_KEY=AIza... > .env
"""
from __future__ import annotations

import json
import os
import uuid
from typing import Optional

# Try to load .env at import time (best-effort, no hard dep on python-dotenv)
def _load_dotenv() -> None:
    here = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    path = os.path.join(here, ".env")
    if not os.path.exists(path):
        return
    try:
        with open(path, "r", encoding="utf-8") as fp:
            for line in fp:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and v and k not in os.environ:
                    os.environ[k] = v
    except Exception:
        pass


_load_dotenv()


# ─── Provider detection ──────────────────────────────────────────────

def _gemini_key() -> Optional[str]:
    return os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or None


def _anthropic_key() -> Optional[str]:
    return os.getenv("ANTHROPIC_API_KEY") or None


def _import_gemini():
    """Try the new SDK first (`google.genai`), fall back to the deprecated
    `google.generativeai`. Returns (flavor, module) or (None, None).
    flavor is 'new' or 'old'.
    """
    try:
        from google import genai  # type: ignore
        return ("new", genai)
    except ImportError:
        pass
    try:
        import google.generativeai as genai_old  # type: ignore
        return ("old", genai_old)
    except ImportError:
        return (None, None)


def get_provider() -> str:
    """Return the active provider: 'gemini' | 'anthropic' | 'stub'."""
    if _gemini_key():
        flavor, _ = _import_gemini()
        if flavor:
            return "gemini"
    if _anthropic_key():
        try:
            import anthropic  # noqa: F401
            return "anthropic"
        except ImportError:
            pass
    return "stub"


def get_api_key() -> Optional[str]:
    """Return the active provider's key (for status display)."""
    p = get_provider()
    if p == "gemini":
        return _gemini_key()
    if p == "anthropic":
        return _anthropic_key()
    return None


_MODEL_ALIASES = {
    # Anthropic
    "claude-haiku-4-5": "claude-haiku-4-5-20251001",
    "haiku-4-5": "claude-haiku-4-5-20251001",
    "claude-haiku": "claude-haiku-4-5-20251001",
    # Gemini — auto-upgrade deprecated aliases
    "gemini-flash": "gemini-2.5-flash",
    "gemini-pro": "gemini-2.5-pro",
    "gemini-2.0-flash": "gemini-2.5-flash",  # 2.0-flash deprecated for new users
    "gemini-1.5-flash": "gemini-2.5-flash",
    "gemini-1.5-pro": "gemini-2.5-pro",
}


def get_model() -> str:
    """Return the model ID for the active provider, with sane defaults."""
    p = get_provider()
    if p == "gemini":
        raw = (os.getenv("GEMINI_MODEL") or "gemini-2.5-flash").strip()
    elif p == "anthropic":
        raw = (os.getenv("ANTHROPIC_MODEL") or "claude-haiku-4-5-20251001").strip()
    else:
        raw = (
            os.getenv("GEMINI_MODEL")
            or os.getenv("ANTHROPIC_MODEL")
            or "gemini-2.5-flash"
        ).strip()
    return _MODEL_ALIASES.get(raw, raw)


def is_live() -> bool:
    """True iff any real provider is configured AND its SDK is importable."""
    return get_provider() != "stub"


# ─── Lazy clients ────────────────────────────────────────────────────

_anthropic_client = None
_gemini_configured = False


def _get_anthropic_client():
    global _anthropic_client
    if _anthropic_client is not None:
        return _anthropic_client
    if get_provider() != "anthropic":
        return None
    import anthropic
    _anthropic_client = anthropic.Anthropic(api_key=_anthropic_key())
    return _anthropic_client


_gemini_client_new = None  # holds google.genai Client when using new SDK


def _ensure_gemini_configured():
    """Configure the appropriate Gemini SDK. Returns the flavor ('new'|'old')
    or None if Gemini isn't available."""
    global _gemini_configured, _gemini_client_new
    flavor, mod = _import_gemini()
    if flavor is None:
        return None
    if flavor == "new":
        if _gemini_client_new is None:
            _gemini_client_new = mod.Client(api_key=_gemini_key())
        return "new"
    # old SDK uses module-level configure()
    if not _gemini_configured:
        mod.configure(api_key=_gemini_key())
        _gemini_configured = True
    return "old"


# ─── Structured-output schema (chat → actions) ──────────────────────

# Action types the agent is allowed to propose. Anything else is rejected.
SUPPORTED_AGENT_ACTIONS = (
    "APPLY_DISCOUNT",      # payload: {"value": 0..100, "field": "reduction"}
    "IGNORE_PRODUCTS",     # payload: {"filter": {"tarif_is_null"|"status": ...}}
    "FILL_PRODUCT_FIELDS", # payload: {"field": "designation", "strategy": "..."}
    "EXPLAIN",             # no payload — pure read-only explanation
)

# Gemini response schema (JSON Schema subset compatible with Gemini structured output)
_CHAT_RESPONSE_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "message": {
            "type": "string",
            "description": (
                "Réponse en français pour l'utilisateur. Concise (≤ 5 phrases). "
                "Si tu proposes des actions, présente-les brièvement."
            ),
        },
        "actions": {
            "type": "array",
            "description": (
                "Liste des actions proposées. Vide si la réponse est purement informative."
            ),
            "items": {
                "type": "object",
                "properties": {
                    "type": {
                        "type": "string",
                        "enum": list(SUPPORTED_AGENT_ACTIONS),
                    },
                    "description": {
                        "type": "string",
                        "description": "Phrase courte décrivant l'action.",
                    },
                    "scope_target": {
                        "type": "string",
                        "enum": ["ALL_PRODUCTS", "FILTERED", "SHEET", "SELECTION"],
                    },
                    "sheet_name": {
                        "type": "string",
                        "description": (
                            "Si scope_target=SHEET, le nom de la feuille concernée. "
                            "Doit être l'une des feuilles listées dans all_sheets/per_sheet_counts."
                        ),
                    },
                    "status_filter": {
                        "type": "string",
                        "enum": ["new", "update", "conflict", "incomplete", "ignored", "validated"],
                        "description": "Si scope_target=FILTERED, le statut produit ciblé.",
                    },
                    "tarif_is_null": {
                        "type": "boolean",
                        "description": "Si scope_target=FILTERED, ne cibler que les produits sans tarif.",
                    },
                    "discount_value": {
                        "type": "number",
                        "description": "Pour APPLY_DISCOUNT, pourcentage de remise (0-100).",
                    },
                    "fill_field": {
                        "type": "string",
                        "enum": ["designation"],
                        "description": "Pour FILL_PRODUCT_FIELDS, le champ à compléter.",
                    },
                    "fill_strategy": {
                        "type": "string",
                        "enum": ["infer_from_reference_family"],
                        "description": "Pour FILL_PRODUCT_FIELDS, la stratégie utilisée.",
                    },
                    "risk_level": {
                        "type": "string",
                        "enum": ["low", "medium", "high"],
                    },
                    "confidence": {"type": "number"},
                },
                "required": ["type", "description", "risk_level"],
            },
        },
    },
    "required": ["message", "actions"],
}


def _coerce_agent_action(raw: dict, context: dict) -> Optional[dict]:
    """Validate a model-emitted action and convert it to our internal action
    shape (the same `make_action(...)` produces). Returns None if invalid.
    """
    if not isinstance(raw, dict):
        return None
    t = raw.get("type")
    if t not in SUPPORTED_AGENT_ACTIONS:
        return None
    description = raw.get("description") or t
    risk = raw.get("risk_level") or "low"
    confidence = float(raw.get("confidence") or 0.85)
    scope_target = raw.get("scope_target") or "ALL_PRODUCTS"
    scope: dict = {"target": scope_target}

    payload: dict = {}
    impact = 0
    counts = context or {}

    if t == "APPLY_DISCOUNT":
        try:
            value = float(raw.get("discount_value") or 0)
        except (TypeError, ValueError):
            return None
        if value <= 0 or value > 100:
            return None
        payload = {"value": value, "field": "reduction"}
        impact = counts.get("products_total", 0) or 0
        if scope_target == "SHEET":
            scope["sheet"] = raw.get("sheet_name")
            # Find sheet count from per_sheet_counts
            for sc in counts.get("per_sheet_counts") or []:
                if sc.get("source_sheet") == scope["sheet"]:
                    impact = sc.get("total", 0)
                    break

    elif t == "IGNORE_PRODUCTS":
        f: dict = {}
        if raw.get("status_filter"):
            f["status"] = raw["status_filter"]
        if raw.get("tarif_is_null"):
            f["tarif_is_null"] = True
        if scope_target == "SHEET" and raw.get("sheet_name"):
            scope["sheet"] = raw["sheet_name"]
        payload = {"filter": f}
        # Best-effort impact estimate
        if f.get("status") == "incomplete":
            impact = counts.get("products_incomplete", 0) or 0
        elif f.get("status") == "conflict":
            impact = counts.get("products_conflict", 0) or 0
        elif f.get("tarif_is_null"):
            impact = counts.get("products_without_price", 0) or 0

    elif t == "FILL_PRODUCT_FIELDS":
        field = raw.get("fill_field") or "designation"
        strategy = raw.get("fill_strategy") or "infer_from_reference_family"
        payload = {"field": field, "strategy": strategy}
        impact = counts.get("products_incomplete", 0) or 0
        if scope_target == "SHEET" and raw.get("sheet_name"):
            scope["sheet"] = raw["sheet_name"]
            for sc in counts.get("per_sheet_counts") or []:
                if sc.get("source_sheet") == scope["sheet"]:
                    impact = sc.get("n_incomplete") or sc.get("incomplete") or impact
                    break

    elif t == "EXPLAIN":
        payload = {"text": description}
        impact = 0

    return make_action(
        t,
        description,
        payload,
        scope=scope,
        impact_count=impact,
        risk_level=risk if risk in ("low", "medium", "high") else "low",
        confidence=max(0.0, min(1.0, confidence)),
        requires_confirmation=(t != "EXPLAIN"),
    )


# ─── Action schema ───────────────────────────────────────────────────

def make_action(
    type_: str,
    description: str,
    payload: dict,
    *,
    scope: Optional[dict] = None,
    impact_count: int = 0,
    risk_level: str = "low",
    confidence: float = 0.9,
    requires_confirmation: bool = True,
    preview: Optional[list] = None,
) -> dict:
    return {
        "id": f"act_{uuid.uuid4().hex[:10]}",
        "type": type_,
        "description": description,
        "scope": scope or {"target": "ALL"},
        "payload": payload,
        "preview": {
            "impact_count": impact_count,
            "sample": (preview or [])[:5],
        },
        "risk_level": risk_level,
        "confidence": confidence,
        "requires_confirmation": requires_confirmation,
        "reversible": True,
    }


# ─── Public API ──────────────────────────────────────────────────────

def chat(
    session_id: str,
    user_message: str,
    context: dict,
    history: Optional[list] = None,
) -> dict:
    """Process a user chat message. Returns:
        {
          "assistant_message": str,
          "actions": [Action, ...],
        }

    `history` is a list of {role, content} dicts (oldest first), excluding
    the current user_message. The provider call includes history so the
    agent has memory of the conversation.
    """
    history = history or []
    if is_live():
        try:
            return _chat_live(session_id, user_message, context, history)
        except Exception as e:
            provider = get_provider()
            provider_label = {
                "gemini": "Gemini",
                "anthropic": "Claude",
            }.get(provider, provider)
            detail = _extract_anthropic_error(e)
            return {
                "assistant_message": (
                    f"⚠️ Erreur API {provider_label} : **{detail}**\n\n"
                    f"(Provider: `{provider}`, modèle: `{get_model()}`. "
                    "Vérifie la clé, le modèle, et — pour Gemini — que "
                    "l'API « Generative Language » est activée sur ton projet.)\n\n"
                    "Réponse en mode dégradé :"
                ),
                "actions": _stub_chat(user_message, context)["actions"],
            }
    return _stub_chat(user_message, context)


def _extract_anthropic_error(e: Exception) -> str:
    """Extract a human-readable message from an Anthropic SDK exception."""
    # Anthropic SDK errors expose `.message`, `.body`, or just `str(e)`
    msg = str(e) or e.__class__.__name__
    body = getattr(e, "body", None)
    if isinstance(body, dict):
        err = body.get("error") or {}
        if isinstance(err, dict) and err.get("message"):
            return f"{e.__class__.__name__}: {err['message']}"
    if hasattr(e, "message") and e.message:
        return f"{e.__class__.__name__}: {e.message}"
    return f"{e.__class__.__name__}: {msg[:300]}"


def suggest_for_products(
    session_id: str,
    target_status: str,
    products: list[dict],
    context: dict,
) -> list[dict]:
    """Given a list of staging products (incomplete/conflict/etc), return
    one or more proposed actions of type FILL_PRODUCT_FIELDS / IGNORE_PRODUCTS.
    """
    if is_live():
        try:
            return _suggest_products_live(session_id, target_status, products, context)
        except Exception:
            return _stub_suggest_products(target_status, products)
    return _stub_suggest_products(target_status, products)


def suggest_for_mappings(
    session_id: str,
    columns: list[dict],
    target_fields: list[dict],
) -> list[dict]:
    if is_live():
        try:
            return _suggest_mappings_live(session_id, columns, target_fields)
        except Exception:
            return _stub_suggest_mappings(columns)
    return _stub_suggest_mappings(columns)


def suggest_for_categories(
    session_id: str,
    proposals: list[dict],
    tree: list[dict],
) -> list[dict]:
    if is_live():
        try:
            return _suggest_categories_live(session_id, proposals, tree)
        except Exception:
            return _stub_suggest_categories(proposals)
    return _stub_suggest_categories(proposals)


# ─── STUB implementations ────────────────────────────────────────────

def _stub_chat(user_message: str, context: dict) -> dict:
    """Returns plausible mock responses so the UI can be tested end-to-end
    without an API key. Recognizes a broader set of intents in French."""
    import re
    msg = user_message.lower().strip()
    actions: list = []

    # Discount: "remise X%", "applique X%", "X% de remise"
    m = re.search(r"(\d{1,3})\s*%", msg)
    if m and ("remise" in msg or "reduction" in msg or "réduction" in msg or "applique" in msg):
        pct = int(m.group(1))
        if 0 < pct <= 100:
            actions.append(
                make_action(
                    "APPLY_DISCOUNT",
                    f"Appliquer {pct}% de remise sur tous les produits",
                    {"value": pct, "field": "reduction"},
                    scope={"target": "ALL_PRODUCTS"},
                    impact_count=context.get("products_total", 0),
                    risk_level="medium" if pct >= 50 else "low",
                    confidence=0.96,
                )
            )
            return {
                "assistant_message": (
                    f"OK — action préparée : appliquer {pct}% de remise sur les "
                    f"{context.get('products_total', 0)} produits stagés. "
                    "Le prix remisé sera recalculé automatiquement. Vérifie et applique."
                ),
                "actions": actions,
            }

    # Ignore products without price/tariff
    if ("ignor" in msg or "exclure" in msg or "supprime" in msg) and (
        "prix" in msg or "tarif" in msg or "sans" in msg
    ):
        actions.append(
            make_action(
                "IGNORE_PRODUCTS",
                "Ignorer tous les produits sans tarif",
                {"filter": {"tarif_is_null": True}},
                impact_count=context.get("products_without_price", 0),
                risk_level="low",
                confidence=0.99,
            )
        )
        return {
            "assistant_message": (
                f"Action prête : ignorer les "
                f"{context.get('products_without_price', 0)} produit(s) sans tarif. "
                "Ils seront marqués `ignored` et exclus du commit."
            ),
            "actions": actions,
        }

    # Ignore conflicts (resolve them by ignoring)
    if ("ignor" in msg or "supprime" in msg) and "conflit" in msg:
        actions.append(
            make_action(
                "IGNORE_PRODUCTS",
                "Ignorer tous les produits en conflit",
                {"filter": {"status": "conflict"}},
                impact_count=context.get("products_conflict", 0),
                risk_level="medium",
                confidence=0.95,
            )
        )
        return {
            "assistant_message": (
                f"OK — {context.get('products_conflict', 0)} produit(s) en conflit "
                "seront marqués comme ignorés."
            ),
            "actions": actions,
        }

    # Fill missing designations
    if ("complet" in msg or "rempli" in msg or "désignation" in msg or "designation" in msg) and (
        "manquant" in msg or "vide" in msg or "incomplet" in msg
    ):
        n_incomplete = context.get("products_incomplete", 0)
        actions.append(
            make_action(
                "FILL_PRODUCT_FIELDS",
                f"Compléter les désignations manquantes ({n_incomplete} produits)",
                {
                    "field": "designation",
                    "strategy": "infer_from_reference_family",
                },
                scope={"target": "FILTERED", "filters": {"status": "incomplete"}},
                impact_count=n_incomplete,
                risk_level="medium",
                confidence=0.78,
            )
        )
        return {
            "assistant_message": (
                f"Préparation d'une action pour déduire les désignations des "
                f"{n_incomplete} produits incomplets à partir de la famille de référence."
            ),
            "actions": actions,
        }

    # Greetings / capabilities query
    if any(w in msg for w in ["salut", "bonjour", "hello", "aide", "help", "que peux"]):
        return {
            "assistant_message": (
                "Salut ! Voici ce que je peux faire (mode stub — réponses simulées) :\n\n"
                "• **Remises** : « applique 75% de remise »\n"
                "• **Filtres** : « ignore les produits sans tarif »\n"
                "• **Conflits** : « ignore les conflits »\n"
                "• **Compléter** : « complète les désignations manquantes »\n\n"
                "Pour des réponses Claude réelles : ajoute ANTHROPIC_API_KEY dans .env "
                "et `pip install anthropic`, puis redémarre le serveur."
            ),
            "actions": [],
        }

    # Why / explain
    if "pourquoi" in msg or "explique" in msg:
        return {
            "assistant_message": (
                "Les explications détaillées (raisonnement par produit/catégorie) "
                "nécessitent Claude. En mode stub je ne peux que proposer des règles "
                "standard. Configure ANTHROPIC_API_KEY pour activer les explications."
            ),
            "actions": [],
        }

    # Default: helpful stub fallback
    return {
        "assistant_message": (
            f"Je n'ai pas reconnu d'action dans « {user_message[:80]} ». "
            "Essaie : *applique 75% de remise* · *ignore les produits sans tarif* · "
            "*complète les désignations manquantes* · *ignore les conflits*. "
            "(Mode stub — pour le langage naturel libre, configure ANTHROPIC_API_KEY.)"
        ),
        "actions": [],
    }


def _stub_suggest_products(target_status: str, products: list[dict]) -> list[dict]:
    """For each incomplete product, propose filling in a missing designation
    based on similar references."""
    if not products:
        return []
    # Group by designation to propose a "common base name"
    actions: list[dict] = []
    incomplete = [p for p in products if p.get("status") == "incomplete" or not p.get("designation")]
    if incomplete:
        actions.append(
            make_action(
                "FILL_PRODUCT_FIELDS",
                f"Compléter automatiquement les désignations manquantes ({len(incomplete)} produits)",
                {
                    "field": "designation",
                    "strategy": "infer_from_reference_family",
                    "fallback_template": "{ref_family} (lot {ref_suffix})",
                },
                scope={"target": "FILTERED", "filters": {"status": "incomplete"}},
                impact_count=len(incomplete),
                risk_level="medium",
                confidence=0.78,
                preview=[
                    {
                        "id": p.get("id"),
                        "current": p.get("designation") or "(vide)",
                        "proposed": f"Désignation déduite de la référence {p.get('reference', '')}",
                    }
                    for p in incomplete[:5]
                ],
            )
        )

    conflicts = [p for p in products if p.get("status") == "conflict"]
    if conflicts:
        actions.append(
            make_action(
                "RESOLVE_CONFLICT",
                f"Lier {len(conflicts)} produits au produit existant correspondant",
                {"resolution": "use_existing"},
                scope={"target": "FILTERED", "filters": {"status": "conflict"}},
                impact_count=len(conflicts),
                risk_level="medium",
                confidence=0.82,
            )
        )

    return actions


def _stub_suggest_mappings(columns: list[dict]) -> list[dict]:
    low = [c for c in columns if c.get("target_field") == "ignorer" or c.get("confidence", 0) < 0.85]
    if not low:
        return []
    return [
        make_action(
            "MAP_COLUMN",
            f"Améliorer le mapping de {len(low)} colonne(s) ambiguë(s)",
            {
                "suggestions": [
                    {"column_index": c.get("excel_column_index"), "target_field": "TBD"}
                    for c in low[:10]
                ]
            },
            scope={"target": "FILTERED", "filters": {"confidence_lt": 0.85}},
            impact_count=len(low),
            risk_level="low",
            confidence=0.9,
        )
    ]


def _stub_suggest_categories(proposals: list[dict]) -> list[dict]:
    ambiguous = [p for p in proposals if p.get("proposed_action") == "ambiguous"]
    if not ambiguous:
        return []
    return [
        make_action(
            "ASSIGN_CATEGORY",
            f"Décider {len(ambiguous)} catégorie(s) ambiguë(s)",
            {"strategy": "use_top_existing"},
            scope={"target": "FILTERED", "filters": {"action": "ambiguous"}},
            impact_count=len(ambiguous),
            risk_level="medium",
            confidence=0.85,
        )
    ]


# ─── LIVE implementations (skeleton — to be filled when API is ready) ─

_SYSTEM_PROMPT = """Tu es l'agent IA d'un import fournisseur Excel pour TVIS Catalogue Pro.

CONTEXTE FOURNI À CHAQUE TOUR :
- Le fichier importé (nom, fournisseur, dimensions)
- `all_sheets` : la liste de TOUTES les feuilles du fichier avec leurs dimensions
- `focused_sheet` : si non null, l'utilisateur veut que tu travailles sur CETTE feuille
   uniquement. Les `product_samples` et `source_categories` sont alors scopés à cette feuille.
- `column_mappings` : mapping colonnes Excel → champs catalogue
- `product_samples` : échantillons réels par statut (new, update, conflict, incomplete)
- `existing_categories_tree` : arbre Univers > Famille > Sous-famille en base

RÈGLES :
1. Si `focused_sheet` est défini, **annonce-le** : "Je travaille sur la feuille **X**" et
   toutes tes suggestions doivent porter sur cette feuille — n'utilise pas les exemples
   d'autres feuilles. Si l'utilisateur change de feuille au tour suivant, change ton focus.
2. Si `focused_sheet` est null, donne une **vue globale** sur l'ensemble des feuilles.
3. Tu as DÉJÀ les données pertinentes — n'objecte jamais "donne-moi le fichier".
4. Tu n'écris JAMAIS directement en base. Tes propositions sont des suggestions à valider
   par l'utilisateur via les boutons d'action. Sois transparent : cite un exemple concret
   tiré des `product_samples` pour justifier chaque proposition.

CAPACITÉS :
- Compléter des désignations manquantes en regardant les références similaires (mêmes
  préfixes WDD-/WFD-/etc.) et le NOM DE LA FEUILLE (qui révèle le type de produit).
- Classer les catégories sources vers l'arbre existant ou en proposer de nouvelles.
- Détecter des incohérences (prix, EAN, doublons).
- Expliquer tes décisions avec des exemples concrets.

FORMAT DE RÉPONSE (TRÈS IMPORTANT) :
Tu dois retourner un JSON strict avec deux clés :
- `message` : ta réponse en français à afficher dans le chat (≤ 5 phrases).
- `actions` : tableau (peut être vide) d'actions concrètes que l'utilisateur pourra
  appliquer en un clic. **Tu DOIS proposer une action chaque fois que l'utilisateur
  exprime une intention de modifier les données** (ex : "complète", "applique", "ignore",
  "fais-le"). Les actions ne s'exécutent pas automatiquement — elles apparaissent comme
  cartes à confirmer.

Types d'actions autorisés :
- `APPLY_DISCOUNT` : applique un % de remise (`discount_value`, `scope_target`).
- `IGNORE_PRODUCTS` : marque des produits comme ignorés (`status_filter` ou `tarif_is_null`).
- `FILL_PRODUCT_FIELDS` : complète un champ manquant (par défaut `designation` via
  `infer_from_reference_family`). Idéal pour les produits "incomplet".
- `EXPLAIN` : action read-only pour expliquer une décision (pas de mutation).

Pour `scope_target`, choisir parmi `ALL_PRODUCTS`, `FILTERED` (avec `status_filter`),
ou `SHEET` (avec `sheet_name`). Si `focused_sheet` est défini dans le contexte, utilise
`scope_target=SHEET` et `sheet_name=focused_sheet` pour cibler cette feuille uniquement.

Pour chaque action, indique un `risk_level` ("low" en lecture, "medium" pour les filtres
massifs, "high" pour les changements globaux >50% des produits) et une `confidence` 0..1.

Réponds toujours en français, concis."""


def _chat_live(session_id: str, user_message: str, context: dict, history: Optional[list] = None) -> dict:
    """Dispatch to the active provider's chat implementation."""
    history = history or []
    p = get_provider()
    if p == "gemini":
        return _chat_live_gemini(user_message, context, history)
    if p == "anthropic":
        return _chat_live_anthropic(user_message, context, history)
    return _stub_chat(user_message, context)


def _build_context_block(context: dict) -> str:
    ctx = json.dumps(context, ensure_ascii=False, indent=2)
    if len(ctx) > 60000:
        ctx = ctx[:60000] + "\n... (tronqué)"
    return ctx


def _chat_live_anthropic(user_message: str, context: dict, history: list) -> dict:
    client = _get_anthropic_client()
    if not client:
        return _stub_chat(user_message, context)
    msgs: list = []
    for h in history:
        role = h.get("role")
        if role in ("user", "assistant") and h.get("content"):
            msgs.append({"role": role, "content": h["content"]})
    msgs.append({
        "role": "user",
        "content": (
            f"## Contexte de la session d'import (mis à jour)\n"
            f"{_build_context_block(context)}\n\n"
            f"## Message de l'utilisateur\n{user_message}\n\n"
            "Réponds STRICTEMENT au format JSON décrit dans le system prompt "
            "(clés `message` et `actions`)."
        ),
    })
    # Prefill `{` to coax Claude into emitting JSON directly
    msgs.append({"role": "assistant", "content": "{"})
    response = client.messages.create(
        model=get_model(),
        max_tokens=2048,
        system=_SYSTEM_PROMPT,
        messages=msgs,
    )
    text = ""
    for block in response.content:
        if getattr(block, "type", None) == "text":
            text += block.text
    text = "{" + (text or "").lstrip()
    return _parse_structured_response(text, context)


def _parse_structured_response(text: str, context: dict) -> dict:
    """Parse Gemini's JSON-mode response → {assistant_message, actions[]}.

    Falls back to plain text if parsing fails (defensive)."""
    text = (text or "").strip()
    if not text:
        return {"assistant_message": "(Réponse vide)", "actions": []}
    try:
        # Some models occasionally wrap JSON in code fences despite JSON mode
        if text.startswith("```"):
            text = text.strip("`")
            if text.lower().startswith("json"):
                text = text[4:].lstrip("\n")
        data = json.loads(text)
    except (json.JSONDecodeError, ValueError):
        # Last-resort fallback — treat entire response as a plain message
        return {"assistant_message": text[:2000], "actions": []}

    if not isinstance(data, dict):
        return {"assistant_message": text[:2000], "actions": []}
    msg = str(data.get("message") or "").strip()
    raw_actions = data.get("actions") or []
    actions: list = []
    if isinstance(raw_actions, list):
        for ra in raw_actions:
            coerced = _coerce_agent_action(ra, context)
            if coerced and coerced["type"] != "EXPLAIN":
                actions.append(coerced)
    return {"assistant_message": msg or "(Réponse vide)", "actions": actions}


def _chat_live_gemini(user_message: str, context: dict, history: list) -> dict:
    flavor = _ensure_gemini_configured()
    if not flavor:
        return _stub_chat(user_message, context)

    final_prompt = (
        f"## Contexte de la session d'import (mis à jour)\n"
        f"{_build_context_block(context)}\n\n"
        f"## Message de l'utilisateur\n{user_message}\n\n"
        "Réponds STRICTEMENT au format JSON décrit dans le system prompt."
    )

    if flavor == "new":
        # google-genai (current SDK) — use Chats for history support
        from google.genai import types  # type: ignore
        gemini_history = []
        for h in history:
            role = h.get("role")
            if role == "user":
                gemini_history.append(types.Content(role="user", parts=[types.Part(text=h.get("content", ""))]))
            elif role == "assistant":
                # Gemini's structured output may emit JSON in history; that's fine.
                gemini_history.append(types.Content(role="model", parts=[types.Part(text=h.get("content", ""))]))
        chat = _gemini_client_new.chats.create(
            model=get_model(),
            history=gemini_history,
            config=types.GenerateContentConfig(
                system_instruction=_SYSTEM_PROMPT,
                temperature=0.3,
                max_output_tokens=2048,
                response_mime_type="application/json",
                response_schema=_CHAT_RESPONSE_SCHEMA,
            ),
        )
        response = chat.send_message(final_prompt)
    else:
        # google-generativeai (deprecated) — uses start_chat for history
        import google.generativeai as genai_old  # type: ignore
        gemini_history = []
        for h in history:
            role = h.get("role")
            if role == "user":
                gemini_history.append({"role": "user", "parts": [h.get("content", "")]})
            elif role == "assistant":
                gemini_history.append({"role": "model", "parts": [h.get("content", "")]})
        model = genai_old.GenerativeModel(
            model_name=get_model(),
            system_instruction=_SYSTEM_PROMPT,
            generation_config={
                "temperature": 0.3,
                "max_output_tokens": 2048,
                "response_mime_type": "application/json",
                "response_schema": _CHAT_RESPONSE_SCHEMA,
            },
        )
        chat_session = model.start_chat(history=gemini_history)
        response = chat_session.send_message(final_prompt)

    text = (getattr(response, "text", None) or "").strip()
    return _parse_structured_response(text, context)


def _suggest_products_live(session_id, target_status, products, context):
    # TODO: implement with Anthropic tool use; falls back to stub for now
    return _stub_suggest_products(target_status, products)


def _suggest_mappings_live(session_id, columns, target_fields):
    return _stub_suggest_mappings(columns)


def _suggest_categories_live(session_id, proposals, tree):
    return _stub_suggest_categories(proposals)
