/**
 * Fischer Catalog — Frontend Application
 * Handles navigation, data fetching, CRUD, search, filters, pagination, tree browsing.
 */

// ─── State ────────────────────────────────────────────────────────────
const state = {
    currentView: 'dashboard',
    products: [],
    tree: [],
    fournisseurs: [],
    // Filters
    search: '',
    univers_id: null,
    famille_id: null,
    sous_famille_id: null,
    fournisseur_id: null,
    prix_min: null,
    prix_max: null,
    // Pagination
    page: 1,
    per_page: 50,
    total: 0,
    total_pages: 0,
    // Sort
    sort_by: 'reference',
    sort_dir: 'asc',
};

// ─── API Helpers ──────────────────────────────────────────────────────

async function api(url, options = {}) {
    try {
        const res = await fetch(url, {
            headers: { 'Content-Type': 'application/json', ...options.headers },
            ...options,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        console.error('API Error:', err);
        showToast('Erreur de connexion au serveur', 'error');
        throw err;
    }
}

// ─── Toast ────────────────────────────────────────────────────────────

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    toast.innerHTML = `<span>${icons[type] || '💬'}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ─── Navigation ───────────────────────────────────────────────────────

function switchView(viewName) {
    state.currentView = viewName;
    // Update nav buttons
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    // Update views
    document.querySelectorAll('.view').forEach(v => {
        v.classList.toggle('active', v.id === `view-${viewName}`);
    });
    // Load data for view
    if (viewName === 'dashboard') loadDashboard();
    if (viewName === 'catalogue') loadProducts();
    if (viewName === 'fournisseurs') loadFournisseurs();
}

document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// ═══════════════════════════════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════════════════════════════

async function loadDashboard() {
    try {
        const data = await api('/api/dashboard');
        renderDashboard(data);
    } catch { }
}

function renderDashboard(data) {
    // Stats cards
    const statsGrid = document.getElementById('stats-grid');
    statsGrid.innerHTML = `
        <div class="stat-card">
            <div class="stat-label">Produits</div>
            <div class="stat-value">${data.total_produits.toLocaleString('fr-FR')}</div>
            <span class="stat-icon">📦</span>
        </div>
        <div class="stat-card">
            <div class="stat-label">Familles</div>
            <div class="stat-value">${data.total_familles}</div>
            <span class="stat-icon">📁</span>
        </div>
        <div class="stat-card">
            <div class="stat-label">Sous-Familles</div>
            <div class="stat-value">${data.total_sous_familles}</div>
            <span class="stat-icon">📂</span>
        </div>
        <div class="stat-card">
            <div class="stat-label">Fournisseurs</div>
            <div class="stat-value">${data.total_fournisseurs}</div>
            <span class="stat-icon">🏭</span>
        </div>
    `;

    // Chart — products per univers
    const chartEl = document.getElementById('chart-univers');
    const maxTotal = Math.max(...data.par_univers.map(u => u.total), 1);
    chartEl.innerHTML = data.par_univers.map(u => `
        <div class="chart-bar-row">
            <span class="chart-bar-label">${u.icone} ${u.nom}</span>
            <div class="chart-bar-track">
                <div class="chart-bar-fill" style="width: ${(u.total / maxTotal) * 100}%">
                    <span class="chart-bar-value">${u.total.toLocaleString('fr-FR')}</span>
                </div>
            </div>
        </div>
    `).join('');

    // Price stats
    const priceEl = document.getElementById('price-stats');
    if (data.prix) {
        priceEl.innerHTML = `
            <div class="price-stat-item">
                <span class="label">Prix minimum</span>
                <span class="value">${formatPrice(data.prix.min_prix)}</span>
            </div>
            <div class="price-stat-item">
                <span class="label">Prix moyen</span>
                <span class="value">${formatPrice(data.prix.avg_prix)}</span>
            </div>
            <div class="price-stat-item">
                <span class="label">Prix maximum</span>
                <span class="value">${formatPrice(data.prix.max_prix)}</span>
            </div>
        `;
    }

    // Recent products
    const tbody = document.getElementById('recent-tbody');
    tbody.innerHTML = data.recents.map(p => `
        <tr>
            <td class="td-ref">${p.reference}</td>
            <td>${escapeHtml(p.designation)}</td>
            <td>${escapeHtml(p.sous_famille_nom || '—')}</td>
            <td class="td-price">${formatPrice(p.tarif)}</td>
        </tr>
    `).join('');
}

// ═══════════════════════════════════════════════════════════════════════
// TREE
// ═══════════════════════════════════════════════════════════════════════

async function loadTree() {
    try {
        state.tree = await api('/api/tree');
        renderTree();
    } catch { }
}

function renderTree() {
    const container = document.getElementById('tree-content');
    container.innerHTML = state.tree.map(u => `
        <div class="tree-univers">
            <button class="tree-univers-btn" data-univers-id="${u.id}" onclick="toggleTreeNode(this)">
                <span class="tree-arrow">▶</span>
                <span>${u.icone} ${u.nom}</span>
                <span class="tree-count">${u.nb_produits}</span>
            </button>
            <div class="tree-children" data-parent-univers="${u.id}">
                ${(u.familles || []).map(f => `
                    <div>
                        <button class="tree-famille-btn" data-famille-id="${f.id}" onclick="toggleFamilleNode(this)">
                            <span class="tree-arrow" style="font-size:8px">▶</span>
                            ${escapeHtml(f.nom)}
                            <span class="tree-count">${f.nb_produits}</span>
                        </button>
                        <div class="tree-sf-children" data-parent-famille="${f.id}">
                            ${(f.sous_familles || []).map(sf => `
                                <button class="tree-sf-btn" data-sf-id="${sf.id}" onclick="selectSousFamille(${sf.id}, '${escapeHtml(sf.nom)}')">
                                    ${escapeHtml(sf.nom)}
                                    <span class="tree-count">${sf.nb_produits}</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `).join('');
}

function toggleTreeNode(btn) {
    const universId = btn.dataset.universId;
    const children = document.querySelector(`[data-parent-univers="${universId}"]`);
    const isExpanded = children.classList.contains('expanded');
    children.classList.toggle('expanded');
    btn.classList.toggle('expanded');

    // If clicking on univers, filter by univers
    if (!isExpanded) {
        filterByUnivers(universId);
    }
}

function toggleFamilleNode(btn) {
    const familleId = btn.dataset.familleId;
    const children = document.querySelector(`[data-parent-famille="${familleId}"]`);
    children.classList.toggle('expanded');
    btn.querySelector('.tree-arrow').style.transform =
        children.classList.contains('expanded') ? 'rotate(90deg)' : '';

    filterByFamille(familleId, btn.textContent.trim().split('\n')[0].trim());
}

function selectSousFamille(sfId, sfName) {
    // Highlight active
    document.querySelectorAll('.tree-sf-btn').forEach(b => b.classList.remove('active'));
    const btn = document.querySelector(`[data-sf-id="${sfId}"]`);
    if (btn) btn.classList.add('active');

    state.sous_famille_id = sfId;
    state.famille_id = null;
    state.univers_id = null;
    state.page = 1;

    document.getElementById('catalogue-title').textContent = sfName;
    document.getElementById('catalogue-subtitle').textContent = 'Sous-famille';

    switchView('catalogue');
    loadProducts();
}

function filterByUnivers(universId) {
    state.univers_id = parseInt(universId);
    state.famille_id = null;
    state.sous_famille_id = null;
    state.page = 1;

    const u = state.tree.find(t => t.id === state.univers_id);
    if (u) {
        document.getElementById('catalogue-title').textContent = `${u.icone} ${u.nom}`;
        document.getElementById('catalogue-subtitle').textContent = `${u.nb_produits} produits`;
    }

    switchView('catalogue');
    loadProducts();
}

function filterByFamille(familleId, familleName) {
    state.famille_id = parseInt(familleId);
    state.univers_id = null;
    state.sous_famille_id = null;
    state.page = 1;

    document.getElementById('catalogue-title').textContent = familleName;
    document.getElementById('catalogue-subtitle').textContent = 'Famille';

    switchView('catalogue');
    loadProducts();
}

// Collapse all
document.getElementById('collapse-tree-btn').addEventListener('click', () => {
    document.querySelectorAll('.tree-children, .tree-sf-children').forEach(el => {
        el.classList.remove('expanded');
    });
    document.querySelectorAll('.tree-univers-btn').forEach(btn => {
        btn.classList.remove('expanded');
    });
    document.querySelectorAll('.tree-famille-btn .tree-arrow').forEach(a => {
        a.style.transform = '';
    });
});

// ═══════════════════════════════════════════════════════════════════════
// PRODUCTS
// ═══════════════════════════════════════════════════════════════════════

async function loadProducts() {
    const params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.univers_id) params.set('univers_id', state.univers_id);
    if (state.famille_id) params.set('famille_id', state.famille_id);
    if (state.sous_famille_id) params.set('sous_famille_id', state.sous_famille_id);
    if (state.fournisseur_id) params.set('fournisseur_id', state.fournisseur_id);
    if (state.prix_min !== null) params.set('prix_min', state.prix_min);
    if (state.prix_max !== null) params.set('prix_max', state.prix_max);
    params.set('page', state.page);
    params.set('per_page', state.per_page);
    params.set('sort_by', state.sort_by);
    params.set('sort_dir', state.sort_dir);

    try {
        const data = await api(`/api/produits?${params}`);
        state.products = data.produits;
        state.total = data.total;
        state.total_pages = data.total_pages;
        renderProducts();
        renderPagination();
    } catch { }
}

function renderProducts() {
    const tbody = document.getElementById('products-tbody');

    if (state.products.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="empty-state">
                        <div class="empty-icon">📭</div>
                        <p>Aucun produit trouvé</p>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = state.products.map(p => `
        <tr data-id="${p.id}">
            <td class="td-ref">${escapeHtml(p.reference || '')}</td>
            <td>
                <div class="product-cell">
                    ${p.has_image ? `<img src="/api/produits/${p.id}/image" class="product-thumb" alt="">` : '<div class="product-thumb-placeholder">📦</div>'}
                    <span title="${escapeHtml(p.designation)}">${escapeHtml(p.designation)}</span>
                </div>
            </td>
            <td>${escapeHtml(p.sous_famille_nom || '—')}</td>
            <td><span class="td-univers">${p.univers_icone || '📦'} ${escapeHtml(p.univers_nom || '—')}</span></td>
            <td>${p.min_commande}</td>
            <td>${escapeHtml(p.uq_prix)}</td>
            <td class="td-price">${formatPrice(p.tarif)}</td>
            <td>
                <div class="td-actions">
                    <button class="btn btn-ghost btn-sm" onclick="editProduct(${p.id})" title="Modifier">✏️</button>
                    <button class="btn btn-danger btn-sm" onclick="deleteProduct(${p.id})" title="Supprimer">🗑</button>
                </div>
            </td>
        </tr>
    `).join('');
}

function renderPagination() {
    document.getElementById('page-info').textContent =
        `Page ${state.page} / ${state.total_pages} — ${state.total.toLocaleString('fr-FR')} produits`;

    document.getElementById('btn-prev-page').disabled = state.page <= 1;
    document.getElementById('btn-next-page').disabled = state.page >= state.total_pages;
}

// Pagination events
document.getElementById('btn-prev-page').addEventListener('click', () => {
    if (state.page > 1) { state.page--; loadProducts(); }
});
document.getElementById('btn-next-page').addEventListener('click', () => {
    if (state.page < state.total_pages) { state.page++; loadProducts(); }
});

// Sort
document.querySelectorAll('.sortable').forEach(th => {
    th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (state.sort_by === col) {
            state.sort_dir = state.sort_dir === 'asc' ? 'desc' : 'asc';
        } else {
            state.sort_by = col;
            state.sort_dir = 'asc';
        }
        // Update visual
        document.querySelectorAll('.sortable').forEach(t => t.classList.remove('active'));
        th.classList.add('active');
        th.querySelector('.sort-icon').textContent = state.sort_dir === 'asc' ? '↑' : '↓';
        state.page = 1;
        loadProducts();
    });
});

// Search
let searchTimeout;
document.getElementById('search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        state.search = e.target.value.trim();
        state.page = 1;
        // Reset tree filters when searching
        if (state.search) {
            state.univers_id = null;
            state.famille_id = null;
            state.sous_famille_id = null;
            document.getElementById('catalogue-title').textContent = 'Recherche';
            document.getElementById('catalogue-subtitle').textContent = `"${state.search}"`;
        }
        loadProducts();
    }, 300);
});

// Filters
document.getElementById('filter-fournisseur').addEventListener('change', (e) => {
    state.fournisseur_id = e.target.value || null;
    state.page = 1;
    loadProducts();
});

document.getElementById('filter-prix-min').addEventListener('change', (e) => {
    state.prix_min = e.target.value ? parseFloat(e.target.value) : null;
    state.page = 1;
    loadProducts();
});

document.getElementById('filter-prix-max').addEventListener('change', (e) => {
    state.prix_max = e.target.value ? parseFloat(e.target.value) : null;
    state.page = 1;
    loadProducts();
});

document.getElementById('btn-clear-filters').addEventListener('click', () => {
    state.search = '';
    state.univers_id = null;
    state.famille_id = null;
    state.sous_famille_id = null;
    state.fournisseur_id = null;
    state.prix_min = null;
    state.prix_max = null;
    state.page = 1;
    document.getElementById('search-input').value = '';
    document.getElementById('filter-fournisseur').value = '';
    document.getElementById('filter-prix-min').value = '';
    document.getElementById('filter-prix-max').value = '';
    document.getElementById('catalogue-title').textContent = 'Catalogue';
    document.getElementById('catalogue-subtitle').textContent = 'Tous les produits';
    // Clear tree selection
    document.querySelectorAll('.tree-sf-btn, .tree-famille-btn').forEach(b => b.classList.remove('active'));
    loadProducts();
});

// ─── Product CRUD ─────────────────────────────────────────────────────

document.getElementById('btn-add-product').addEventListener('click', () => {
    showProductModal();
});

async function showProductModal(productId = null) {
    const isEdit = !!productId;
    let product = null;

    if (isEdit) {
        product = await api(`/api/produits/${productId}`);
    }

    // Load categories for dropdowns
    const univers = await api('/api/univers');
    const fournisseurs = await api('/api/fournisseurs');

    document.getElementById('modal-title').textContent = isEdit ? 'Modifier le produit' : 'Nouveau produit';

    const body = document.getElementById('modal-body');

    console.log('showProductModal called, isEdit:', isEdit, 'product:', product);

    // Image section - now shown for both create and edit
    const imageSection = `
        <div class="form-group image-section">
            <label>Image du produit</label>
            <div class="image-upload-area" id="image-upload-area">
                ${isEdit && product && product.has_image ? `
                    <img src="/api/produits/${product.id}/image" class="product-preview" id="product-preview" alt="">
                    <div class="image-actions">
                        <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('pf-image').click()">🔄 Changer</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="removeProductImage()">🗑 Supprimer</button>
                    </div>
                ` : `
                    <div class="image-placeholder" onclick="document.getElementById('pf-image').click()">
                        <span>📷</span>
                        <p>Cliquez pour ajouter une image</p>
                    </div>
                    <div class="image-actions" style="display:none">
                        <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('pf-image').click()">🔄 Changer</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="removeProductImage()">🗑 Supprimer</button>
                    </div>
                `}
            </div>
            <input type="file" id="pf-image" accept="image/*" hidden onchange="handleImagePreview(this)">
            <input type="hidden" id="pf-remove-image" value="false">
        </div>
    `;

    body.innerHTML = `
        <form id="product-form">
            ${imageSection}

            <div class="form-row">
                <div class="form-group">
                    <label>Référence *</label>
                    <input type="text" id="pf-reference" value="${product ? product.reference : ''}" required>
                </div>
                <div class="form-group">
                    <label>Fournisseur</label>
                    <select id="pf-fournisseur">
                        ${fournisseurs.map(f => `
                            <option value="${f.id}" ${product && product.fournisseur_id === f.id ? 'selected' : ''}>${f.nom}</option>
                        `).join('')}
                    </select>
                </div>
            </div>

            <div class="form-group">
                <label>Désignation *</label>
                <input type="text" id="pf-designation" value="${product ? escapeHtml(product.designation) : ''}" required>
            </div>

            <div class="form-row">
                <div class="form-group">
                    <label>Univers</label>
                    <select id="pf-univers" onchange="loadFamillesForSelect(this.value)">
                        <option value="">— Sélectionner —</option>
                        ${univers.map(u => `
                            <option value="${u.id}" ${product && product.univers_id === u.id ? 'selected' : ''}>${u.icone} ${u.nom}</option>
                        `).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label>Famille</label>
                    <select id="pf-famille" onchange="loadSousFamillesForSelect(this.value)">
                        <option value="">— Sélectionner univers d'abord —</option>
                    </select>
                </div>
            </div>

            <div class="form-group">
                <label>Sous-Famille</label>
                <select id="pf-sous-famille">
                    <option value="">— Sélectionner famille d'abord —</option>
                </select>
            </div>

            <div class="form-row">
                <div class="form-group">
                    <label>Min. Commande</label>
                    <input type="number" id="pf-min-cmd" value="${product ? product.min_commande : 1}" min="1">
                </div>
                <div class="form-group">
                    <label>Unité Quantité</label>
                    <select id="pf-uq">
                        ${['PCE', 'BTE', 'PCS', 'SAC'].map(u => `
                            <option value="${u}" ${product && product.uq_prix === u ? 'selected' : ''}>${u}</option>
                        `).join('')}
                    </select>
                </div>
            </div>

            <div class="form-row">
                <div class="form-group">
                    <label>Tarif (€)</label>
                    <input type="number" id="pf-tarif" step="0.01" value="${product ? product.tarif : 0}">
                </div>
                <div class="form-group">
                    <label>Prix de vente (€)</label>
                    <input type="number" id="pf-prix-vente" step="0.01" value="${product ? product.prix_vente : 0}">
                </div>
            </div>

            <div class="form-group">
                <label>Notes</label>
                <textarea id="pf-notes">${product ? escapeHtml(product.notes || '') : ''}</textarea>
            </div>

            <div class="form-actions">
                <button type="button" class="btn btn-ghost" onclick="closeModal()">Annuler</button>
                <button type="submit" class="btn btn-primary">
                    ${isEdit ? '💾 Enregistrer' : '+ Créer le produit'}
                </button>
            </div>
        </form>
    `;

    // If editing, pre-load famille and sous-famille selects
    if (product && product.univers_id) {
        await loadFamillesForSelect(product.univers_id, product.famille_id);
        if (product.famille_id) {
            await loadSousFamillesForSelect(product.famille_id, product.sous_famille_id);
        }
    }

    // Debug: Check if image section was inserted
    const imageUploadArea = document.getElementById('image-upload-area');
    console.log('Image upload area element:', imageUploadArea);

    // Form submit
    document.getElementById('product-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            reference: document.getElementById('pf-reference').value,
            designation: document.getElementById('pf-designation').value,
            sous_famille_id: parseInt(document.getElementById('pf-sous-famille').value) || null,
            fournisseur_id: parseInt(document.getElementById('pf-fournisseur').value) || 1,
            min_commande: parseInt(document.getElementById('pf-min-cmd').value) || 1,
            unite_prix: 1,
            uq_prix: document.getElementById('pf-uq').value,
            tarif: parseFloat(document.getElementById('pf-tarif').value) || 0,
            prix_vente: parseFloat(document.getElementById('pf-prix-vente').value) || 0,
            notes: document.getElementById('pf-notes').value,
        };

        // Handle image removal flag
        const removeImageEl = document.getElementById('pf-remove-image');
        if (removeImageEl && removeImageEl.value === 'true') {
            payload.remove_image = true;
        }

        try {
            const imageInput = document.getElementById('pf-image');
            const hasImage = imageInput && imageInput.files && imageInput.files[0];

            if (isEdit) {
                // For edit, use FormData
                const formData = new FormData();
                formData.append('data', JSON.stringify(payload));
                if (hasImage) {
                    formData.append('image', imageInput.files[0]);
                }

                const res = await fetch(`/api/produits/${productId}`, {
                    method: 'PUT',
                    body: formData
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                showToast('Produit mis à jour', 'success');
            } else {
                // For create, use FormData to support image upload
                const formData = new FormData();
                formData.append('data', JSON.stringify(payload));
                if (hasImage) {
                    formData.append('image', imageInput.files[0]);
                }

                const res = await fetch('/api/produits', {
                    method: 'POST',
                    body: formData
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                showToast('Produit créé avec succès', 'success');
            }
            closeModal();
            loadProducts();
            loadTree();
            loadDashboard();
        } catch(err) {
            console.error('Save error:', err);
            showToast('Erreur lors de la sauvegarde', 'error');
        }
    });

    openModal();
}

async function loadFamillesForSelect(universId, selectedId = null) {
    if (!universId) return;
    const familles = await api(`/api/familles?univers_id=${universId}`);
    const sel = document.getElementById('pf-famille');
    sel.innerHTML = `<option value="">— Sélectionner —</option>` +
        familles.map(f => `<option value="${f.id}" ${f.id === selectedId ? 'selected' : ''}>${f.nom}</option>`).join('');
}

async function loadSousFamillesForSelect(familleId, selectedId = null) {
    if (!familleId) return;
    const sfs = await api(`/api/sous-familles?famille_id=${familleId}`);
    const sel = document.getElementById('pf-sous-famille');
    sel.innerHTML = `<option value="">— Sélectionner —</option>` +
        sfs.map(sf => `<option value="${sf.id}" ${sf.id === selectedId ? 'selected' : ''}>${sf.nom}</option>`).join('');
}

async function editProduct(id) {
    await showProductModal(id);
}

async function deleteProduct(id) {
    if (!confirm('Supprimer ce produit ? Cette action est irréversible.')) return;
    try {
        await api(`/api/produits/${id}`, { method: 'DELETE' });
        showToast('Produit supprimé', 'success');
        loadProducts();
        loadTree();
    } catch {
        showToast('Erreur lors de la suppression', 'error');
    }
}

// ═══════════════════════════════════════════════════════════════════════
// FOURNISSEURS
// ═══════════════════════════════════════════════════════════════════════

async function loadFournisseurs() {
    try {
        state.fournisseurs = await api('/api/fournisseurs');
        renderFournisseurs();
        populateFournisseurFilter();
    } catch { }
}

function renderFournisseurs() {
    const grid = document.getElementById('fournisseurs-grid');

    if (state.fournisseurs.length === 0) {
        grid.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🏭</div>
                <p>Aucun fournisseur</p>
            </div>
        `;
        return;
    }

    grid.innerHTML = state.fournisseurs.map(f => `
        <div class="fournisseur-card">
            <h4>
                🏭 ${escapeHtml(f.nom)}
                <span class="fournisseur-badge">${f.nb_produits} produits</span>
            </h4>
            <div class="fournisseur-info">
                ${f.contact ? `<div class="fournisseur-info-row"><span>👤</span><span>${escapeHtml(f.contact)}</span></div>` : ''}
                ${f.telephone ? `<div class="fournisseur-info-row"><span>📞</span><span>${escapeHtml(f.telephone)}</span></div>` : ''}
                ${f.email ? `<div class="fournisseur-info-row"><span>📧</span><span>${escapeHtml(f.email)}</span></div>` : ''}
                ${f.adresse ? `<div class="fournisseur-info-row"><span>📍</span><span>${escapeHtml(f.adresse)}</span></div>` : ''}
                ${f.notes ? `<div class="fournisseur-info-row"><span>📝</span><span>${escapeHtml(f.notes)}</span></div>` : ''}
            </div>
            <div class="fournisseur-actions">
                <button class="btn btn-outline btn-sm" onclick="editFournisseur(${f.id})">✏️ Modifier</button>
                <button class="btn btn-danger btn-sm" onclick="deleteFournisseur(${f.id})">🗑 Supprimer</button>
            </div>
        </div>
    `).join('');
}

function populateFournisseurFilter() {
    const sel = document.getElementById('filter-fournisseur');
    const current = sel.value;
    sel.innerHTML = `<option value="">Tous fournisseurs</option>` +
        state.fournisseurs.map(f => `<option value="${f.id}">${f.nom} (${f.nb_produits})</option>`).join('');
    sel.value = current;
}

document.getElementById('btn-add-fournisseur').addEventListener('click', () => {
    showFournisseurModal();
});

function showFournisseurModal(fournisseur = null) {
    const isEdit = !!fournisseur;
    document.getElementById('modal-title').textContent = isEdit ? 'Modifier le fournisseur' : 'Nouveau fournisseur';

    const body = document.getElementById('modal-body');
    body.innerHTML = `
        <form id="fournisseur-form">
            <div class="form-group">
                <label>Nom *</label>
                <input type="text" id="ff-nom" value="${fournisseur ? escapeHtml(fournisseur.nom) : ''}" required>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>Contact</label>
                    <input type="text" id="ff-contact" value="${fournisseur ? escapeHtml(fournisseur.contact || '') : ''}">
                </div>
                <div class="form-group">
                    <label>Téléphone</label>
                    <input type="text" id="ff-telephone" value="${fournisseur ? escapeHtml(fournisseur.telephone || '') : ''}">
                </div>
            </div>
            <div class="form-group">
                <label>Email</label>
                <input type="email" id="ff-email" value="${fournisseur ? escapeHtml(fournisseur.email || '') : ''}">
            </div>
            <div class="form-group">
                <label>Adresse</label>
                <input type="text" id="ff-adresse" value="${fournisseur ? escapeHtml(fournisseur.adresse || '') : ''}">
            </div>
            <div class="form-group">
                <label>Notes</label>
                <textarea id="ff-notes">${fournisseur ? escapeHtml(fournisseur.notes || '') : ''}</textarea>
            </div>
            <div class="form-actions">
                <button type="button" class="btn btn-ghost" onclick="closeModal()">Annuler</button>
                <button type="submit" class="btn btn-primary">
                    ${isEdit ? '💾 Enregistrer' : '+ Créer'}
                </button>
            </div>
        </form>
    `;

    document.getElementById('fournisseur-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            nom: document.getElementById('ff-nom').value,
            contact: document.getElementById('ff-contact').value,
            telephone: document.getElementById('ff-telephone').value,
            email: document.getElementById('ff-email').value,
            adresse: document.getElementById('ff-adresse').value,
            notes: document.getElementById('ff-notes').value,
        };

        try {
            if (isEdit) {
                await api(`/api/fournisseurs/${fournisseur.id}`, { method: 'PUT', body: JSON.stringify(payload) });
                showToast('Fournisseur mis à jour', 'success');
            } else {
                await api('/api/fournisseurs', { method: 'POST', body: JSON.stringify(payload) });
                showToast('Fournisseur créé', 'success');
            }
            closeModal();
            loadFournisseurs();
        } catch {
            showToast('Erreur', 'error');
        }
    });

    openModal();
}

async function editFournisseur(id) {
    const f = state.fournisseurs.find(f => f.id === id);
    if (f) showFournisseurModal(f);
}

async function deleteFournisseur(id) {
    if (!confirm('Supprimer ce fournisseur ?')) return;
    try {
        await api(`/api/fournisseurs/${id}`, { method: 'DELETE' });
        showToast('Fournisseur supprimé', 'success');
        loadFournisseurs();
    } catch {
        showToast('Erreur', 'error');
    }
}

// ═══════════════════════════════════════════════════════════════════════
// IMPORT / EXPORT
// ═══════════════════════════════════════════════════════════════════════

// Upload zone
const uploadZone = document.getElementById('upload-zone');
const fileInput = document.getElementById('file-input');

document.getElementById('upload-link').addEventListener('click', (e) => {
    e.preventDefault();
    fileInput.click();
});

uploadZone.addEventListener('click', () => fileInput.click());

uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('drag-over');
});

uploadZone.addEventListener('dragleave', () => {
    uploadZone.classList.remove('drag-over');
});

uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) {
        handleUpload(e.dataTransfer.files[0]);
    }
});

fileInput.addEventListener('change', () => {
    if (fileInput.files.length) {
        handleUpload(fileInput.files[0]);
    }
});

async function handleUpload(file) {
    if (!file.name.endsWith('.xlsx')) {
        showToast('Format non supporté. Utilisez .xlsx', 'error');
        return;
    }

    const resultEl = document.getElementById('import-result');
    resultEl.style.display = 'block';
    resultEl.className = 'import-result';
    resultEl.innerHTML = '<h4>⏳ Import en cours...</h4><p>Veuillez patienter, cela peut prendre quelques secondes.</p>';

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/api/import', { method: 'POST', body: formData });
        const stats = await res.json();

        resultEl.innerHTML = `
            <h4>✅ Import terminé</h4>
            <p>📥 <strong>${stats.imported}</strong> produits importés</p>
            <p>🔄 <strong>${stats.duplicates}</strong> doublons ignorés</p>
            <p>⏭ <strong>${stats.skipped}</strong> lignes vides ignorées</p>
            ${stats.errors > 0 ? `<p>❌ <strong>${stats.errors}</strong> erreurs</p>` : ''}
        `;

        showToast(`${stats.imported} produits importés !`, 'success');

        // Reload everything
        loadTree();
        loadDashboard();
        loadFournisseurs();
    } catch {
        resultEl.className = 'import-result error';
        resultEl.innerHTML = '<h4>❌ Erreur d\'import</h4><p>Vérifiez le format du fichier.</p>';
    }
}

// Export buttons
document.getElementById('btn-export').addEventListener('click', exportFiltered);
document.getElementById('btn-export-full').addEventListener('click', () => {
    window.location.href = '/api/export';
});

function exportFiltered() {
    const params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.univers_id) params.set('univers_id', state.univers_id);
    if (state.famille_id) params.set('famille_id', state.famille_id);
    if (state.sous_famille_id) params.set('sous_famille_id', state.sous_famille_id);
    window.location.href = `/api/export?${params}`;
}

// ═══════════════════════════════════════════════════════════════════════
// MODAL
// ═══════════════════════════════════════════════════════════════════════

function openModal() {
    document.getElementById('modal-overlay').classList.add('active');
}

function closeModal() {
    document.getElementById('modal-overlay').classList.remove('active');
}

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
});

// Escape key to close modal
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
});

// ═══════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════

function formatPrice(val) {
    if (!val && val !== 0) return '—';
    return parseFloat(val).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }) + ' €';
}

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ═══════════════════════════════════════════════════════════════════════
// IMAGE HANDLING
// ═══════════════════════════════════════════════════════════════════════

function handleImagePreview(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            const uploadArea = document.getElementById('image-upload-area');
            const removeInput = document.getElementById('pf-remove-image');
            if (removeInput) removeInput.value = 'false';

            uploadArea.innerHTML = `
                <img src="${e.target.result}" class="product-preview" id="product-preview" alt="">
                <div class="image-actions">
                    <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('pf-image').click()">🔄 Changer</button>
                    <button type="button" class="btn btn-danger btn-sm" onclick="removeProductImage()">🗑 Supprimer</button>
                </div>
            `;
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function removeProductImage() {
    const removeInput = document.getElementById('pf-remove-image');
    if (removeInput) removeInput.value = 'true';

    const uploadArea = document.getElementById('image-upload-area');
    if (uploadArea) {
        uploadArea.innerHTML = `
            <div class="image-placeholder" onclick="document.getElementById('pf-image').click()">
                <span>📷</span>
                <p>Cliquez pour ajouter une image</p>
            </div>
            <div class="image-actions" style="display:none">
                <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('pf-image').click()">🔄 Changer</button>
                <button type="button" class="btn btn-danger btn-sm" onclick="removeProductImage()">🗑 Supprimer</button>
            </div>
        `;
    }

    const imageInput = document.getElementById('pf-image');
    if (imageInput) imageInput.value = '';
}

// ═══════════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════════

async function init() {
    await loadTree();
    await loadDashboard();
    await loadFournisseurs();
}

// Start the app
init();
