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
    // Quick category filters for product creation
    quick_univers_id: null,
    quick_famille_id: null,
    quick_sf_id: null,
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
    const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };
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
                <span class="tree-icon">${u.icone || '📦'}</span>
                <span class="tree-label">${u.nom}</span>
                <span class="tree-arrow">▶</span>
                <span class="tree-count">${u.nb_produits}</span>
            </button>
            <div class="tree-children" data-parent-univers="${u.id}">
                ${(u.familles || []).map(f => `
                    <div>
                        <button class="tree-famille-btn" data-famille-id="${f.id}" onclick="toggleFamilleNode(this)">
                            <span class="tree-icon">📂</span>
                            <span class="tree-label">${escapeHtml(f.nom)}</span>
                            <span class="tree-arrow">▶</span>
                            <span class="tree-count">${f.nb_produits}</span>
                        </button>
                        <div class="tree-sf-children" data-parent-famille="${f.id}">
                            ${(f.sous_familles || []).map(sf => `
                                <button class="tree-sf-btn" data-sf-id="${sf.id}" onclick="selectSousFamille(${sf.id}, '${escapeHtml(sf.nom)}')">
                                    <span class="tree-icon">📄</span>
                                    <span class="tree-label">${escapeHtml(sf.nom)}</span>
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

    // If expanding (not collapsed before), open sidebar
    if (!isExpanded) {
        const sidebar = document.getElementById('sidebar');
        // Remember if sidebar was collapsed before opening
        const wasCollapsed = sidebar.classList.contains('collapsed');

        // Open sidebar temporarily when clicking a univers (only if it was collapsed)
        if (wasCollapsed) {
            sidebar.classList.add('was-collapsed-temp');
            sidebar.classList.remove('collapsed');
            document.getElementById('sidebar-toggle-btn').textContent = '◀';
        }
        document.getElementById('sidebar-overlay').style.display = 'block';
        // Do NOT filter by univers here - let user select famille/sous-famille first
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

    // Auto-close sidebar only if it was collapsed before
    const sidebar = document.getElementById('sidebar');
    if (sidebar.classList.contains('was-collapsed-temp')) {
        sidebar.classList.remove('was-collapsed-temp');
        sidebar.classList.add('collapsed');
        document.getElementById('sidebar-toggle-btn').textContent = '▶';
    }
    document.getElementById('sidebar-overlay').style.display = 'none';

    switchView('catalogue');
    loadProducts();
}

function filterByUnivers(universId) {
    state.univers_id = parseInt(universId);
    state.famille_id = null;
    state.sous_famille_id = null;
    state.page = 1;

    // Update active state
    document.querySelectorAll('.tree-univers-btn').forEach(b => b.classList.remove('active'));
    const btn = document.querySelector(`[data-univers-id="${universId}"]`);
    if (btn) btn.classList.add('active');

    const u = state.tree.find(t => t.id === state.univers_id);
    if (u) {
        document.getElementById('catalogue-title').textContent = `${u.icone} ${u.nom}`;
        document.getElementById('catalogue-subtitle').textContent = `${u.nb_produits} produits`;
    }

    // Auto-close sidebar only if it was collapsed before
    const sidebar = document.getElementById('sidebar');
    if (sidebar.classList.contains('was-collapsed-temp')) {
        sidebar.classList.remove('was-collapsed-temp');
        sidebar.classList.add('collapsed');
        document.getElementById('sidebar-toggle-btn').textContent = '▶';
    }
    document.getElementById('sidebar-overlay').style.display = 'none';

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

    // Auto-close sidebar only if it was collapsed before
    const sidebar = document.getElementById('sidebar');
    if (sidebar.classList.contains('was-collapsed-temp')) {
        sidebar.classList.remove('was-collapsed-temp');
        sidebar.classList.add('collapsed');
        document.getElementById('sidebar-toggle-btn').textContent = '▶';
    }
    document.getElementById('sidebar-overlay').style.display = 'none';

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
                <td colspan="12" style="padding: 0;">
                    <div class="empty-state">
                        <div class="empty-icon">📭</div>
                        <p>Aucun produit trouvé</p>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    const isSearching = !!state.search;
    const searchLower = isSearching ? state.search.toLowerCase() : '';

    // ── Step 1: Build a deduplication map by product ID ──
    const allProductsById = new Map();
    state.products.forEach(p => {
        if (!allProductsById.has(p.id)) allProductsById.set(p.id, p);
        (p.aliases || []).forEach(a => {
            if (!allProductsById.has(a.id)) allProductsById.set(a.id, a);
        });
    });

    // ── Step 2: Group products by alias_group_id ──
    const groups = new Map();
    const standalone = [];
    const processedIds = new Set();

    state.products.forEach(p => {
        if (processedIds.has(p.id)) return;
        const gid = p.alias_group_id;
        if (!gid) {
            standalone.push(p);
            processedIds.add(p.id);
        } else {
            if (!groups.has(gid)) groups.set(gid, []);
            if (!processedIds.has(p.id)) {
                groups.get(gid).push(p);
                processedIds.add(p.id);
            }
            (p.aliases || []).forEach(a => {
                if (!processedIds.has(a.id)) {
                    groups.get(gid).push(a);
                    processedIds.add(a.id);
                }
            });
        }
    });

    // ── Step 3: Build display list ──
    const displayList = [];

    groups.forEach((members, gid) => {
        if (isSearching) {
            members.sort((a, b) => {
                const aMatch = (a.designation && a.designation.toLowerCase().includes(searchLower)) ||
                               (a.reference && a.reference.toLowerCase().includes(searchLower));
                const bMatch = (b.designation && b.designation.toLowerCase().includes(searchLower)) ||
                               (b.reference && b.reference.toLowerCase().includes(searchLower));
                if (aMatch && !bMatch) return -1;
                if (!aMatch && bMatch) return 1;
                return 0;
            });
        }
        displayList.push({ main: members[0], linked: members.slice(1), totalLinked: members.length - 1 });
    });

    standalone.forEach(p => displayList.push({ main: p, linked: [], totalLinked: 0 }));

    // ── Step 4: Sort display list ──
    if (isSearching) {
        displayList.sort((a, b) => {
            const aMatch = (a.main.designation && a.main.designation.toLowerCase().includes(searchLower)) ||
                           (a.main.reference && a.main.reference.toLowerCase().includes(searchLower));
            const bMatch = (b.main.designation && b.main.designation.toLowerCase().includes(searchLower)) ||
                           (b.main.reference && b.main.reference.toLowerCase().includes(searchLower));
            if (aMatch && !bMatch) return -1;
            if (!aMatch && bMatch) return 1;
            return 0;
        });
    }

    // ── Step 5: Render ──
    let html = '';
    let rowIndex = 0;
    const autoExpand = isSearching;

    displayList.forEach(({ main: p, linked, totalLinked }) => {
        const hasLinked = totalLinked > 0;
        const isDirectMatch = isSearching && (
            (p.designation && p.designation.toLowerCase().includes(searchLower)) ||
            (p.reference && p.reference.toLowerCase().includes(searchLower))
        );

        html += `
        <tr data-id="${p.id}" class="product-main-row ${hasLinked ? 'has-linked-group' : ''} ${isDirectMatch ? 'search-match-row' : ''}"
            style="animation: productRowSlideIn 0.4s cubic-bezier(0.22, 1, 0.36, 1) ${rowIndex * 0.035}s both; cursor: pointer;"
            onclick="showProductDetail(${p.id})" >
            <td class="td-ref">${escapeHtml(p.reference || '')}</td>
            <td>
                <div class="product-cell">
                    ${p.has_image ? `<img src="/api/produits/${p.id}/image" class="product-thumb" alt="">` : '<div class="product-thumb-placeholder">📦</div>'}
                    <span title="${escapeHtml(p.designation)}">${escapeHtml(p.designation)}</span>
                </div>
            </td>
            <td><span class="td-fournisseur-pill">${escapeHtml(p.fournisseur_nom || '—')}</span></td>
            <td>${escapeHtml(p.sous_famille_nom || '—')}</td>
            <td><span class="td-univers">${p.univers_icone || '📦'} ${escapeHtml(p.univers_nom || '—')}</span></td>
            <td>${p.min_commande}</td>
            <td>${escapeHtml(p.uq_prix)}</td>
            <td class="td-price">${formatPrice(p.tarif)}</td>
            <td class="td-reduction">-${p.reduction || 75}%</td>
            <td class="td-price td-prix-remise">${formatPrice(p.prix_remise)}</td>
            <td>
                ${hasLinked
                    ? `<button class="linked-badge-btn" onclick="event.stopPropagation(); toggleLinkedRows(${p.id})" title="${totalLinked} produit(s) lié(s) de fournisseurs différents">
                         <span class="linked-badge-icon">🔗</span>
                         <span class="linked-badge-count">${totalLinked}</span>
                         <span class="linked-badge-label">lié${totalLinked > 1 ? 's' : ''}</span>
                         <span class="linked-badge-chevron" data-parent-id="${p.id}">${autoExpand ? '▾' : '▸'}</span>
                       </button>`
                    : '<span class="td-muted">—</span>'
                }
            </td>
            <td>
                <div class="td-actions">
                    <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); editProduct(${p.id})" title="Modifier">✏️</button>
                    <button class="btn btn-danger btn-sm" onclick="event.stopPropagation(); deleteProduct(${p.id})" title="Supprimer">🗑</button>
                </div>
            </td>
        </tr>`;
        rowIndex++;

        if (hasLinked) {
            linked.forEach((a, idx) => {
                const isLinkedMatch = isSearching && (
                    (a.designation && a.designation.toLowerCase().includes(searchLower)) ||
                    (a.reference && a.reference.toLowerCase().includes(searchLower))
                );
                html += `
                <tr class="linked-row" data-linked-parent="${p.id}"
                    style="${autoExpand ? '' : 'display:none;'} animation: linkedRowCascade 0.35s cubic-bezier(0.22, 1, 0.36, 1) ${(rowIndex * 0.035) + (idx * 0.06)}s both; cursor: pointer;"
                    onclick="showProductDetail(${a.id})">
                    <td class="td-ref linked-ref-cell">
                        <span class="linked-tree-line">${idx === linked.length - 1 ? '└' : '├'}</span>
                        ${escapeHtml(a.reference || '—')}
                    </td>
                    <td>
                        <div class="product-cell linked-product-cell">
                            <span class="linked-designation ${isLinkedMatch ? 'linked-match-highlight' : ''}">${escapeHtml(a.designation)}</span>
                        </div>
                    </td>
                    <td><span class="linked-supplier-pill">🏭 ${escapeHtml(a.fournisseur_nom || '—')}</span></td>
                    <td class="linked-dim-cell">${escapeHtml(a.sous_famille_nom || p.sous_famille_nom || '—')}</td>
                    <td class="linked-dim-cell"><span class="td-univers">${a.univers_icone || p.univers_icone || '📦'} ${escapeHtml(a.univers_nom || p.univers_nom || '—')}</span></td>
                    <td class="linked-dim-cell">${a.min_commande || p.min_commande || '—'}</td>
                    <td class="linked-dim-cell">${escapeHtml(a.uq_prix || p.uq_prix || '—')}</td>
                    <td class="td-price linked-price-cell">${formatPrice(a.tarif)}</td>
                    <td class="td-reduction linked-dim-cell">-${a.reduction || 75}%</td>
                    <td class="td-price td-prix-remise linked-price-cell">${formatPrice(a.prix_remise)}</td>
                    <td><span class="linked-chain-icon">⛓️</span></td>
                    <td>
                        <div class="td-actions">
                            <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); editProduct(${a.id})" title="Modifier">✏️</button>
                            <button class="btn btn-danger btn-sm" onclick="event.stopPropagation(); deleteProduct(${a.id})" title="Supprimer">🗑</button>
                        </div>
                    </td>
                </tr>`;
            });
            rowIndex += linked.length;
        }
    });

    tbody.innerHTML = html;
}

function toggleLinkedRows(parentId) {
    const rows = document.querySelectorAll(`[data-linked-parent="${parentId}"]`);
    if (rows.length === 0) return;

    const chevron = document.querySelector(`.linked-badge-chevron[data-parent-id="${parentId}"]`);
    const isCurrentlyVisible = rows[0].style.display !== 'none';

    rows.forEach((row, index) => {
        if (isCurrentlyVisible) {
            // Collapse with staggered fade
            row.style.animation = `linkedRowFadeOut 0.2s cubic-bezier(0.4, 0, 0.2, 1) ${index * 0.03}s forwards`;
            setTimeout(() => {
                row.style.display = 'none';
            }, 200 + (index * 30));
        } else {
            // Expand with staggered cascade
            row.style.display = '';
            row.style.animation = `linkedRowCascade 0.35s cubic-bezier(0.22, 1, 0.36, 1) ${index * 0.06}s both`;
        }
    });

    if (chevron) {
        chevron.textContent = isCurrentlyVisible ? '▸' : '▾';
        chevron.style.transform = isCurrentlyVisible ? 'rotate(0deg)' : 'rotate(0deg)';
    }
}

// Legacy compat — old alias toggle function redirects to new one
function toggleAliasRows(productId) {
    toggleLinkedRows(productId);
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

// ─── Quick Category Filters ─────────────────────────────────────

async function loadQuickCategoryFilters() {
    const univers = await api('/api/univers');
    const sel = document.getElementById('quick-univers');
    sel.innerHTML = '<option value="">Tous les univers</option>' +
        univers.map(u => `<option value="${u.id}">${u.icone} ${u.nom}</option>`).join('');
}

function onQuickUniversChange() {
    const universId = document.getElementById('quick-univers').value;
    const familleSel = document.getElementById('quick-famille');
    const sfSel = document.getElementById('quick-sf');

    if (universId) {
        familleSel.disabled = false;
        sfSel.disabled = false;
        loadFamillesForQuickFilter(universId);
    } else {
        familleSel.disabled = true;
        sfSel.disabled = true;
        familleSel.innerHTML = '<option value="">Toutes les familles</option>';
        sfSel.innerHTML = '<option value="">Toutes les sous-familles</option>';
        state.quick_univers_id = null;
        state.quick_famille_id = null;
        state.quick_sf_id = null;
    }
    applyQuickFilters();
}

async function loadFamillesForQuickFilter(universId) {
    const familles = await api(`/api/familles?univers_id=${universId}`);
    const sel = document.getElementById('quick-famille');
    sel.innerHTML = '<option value="">Toutes les familles</option>' +
        familles.map(f => `<option value="${f.id}">${f.nom}</option>`).join('');
}

function onQuickFamilleChange() {
    const familleId = document.getElementById('quick-famille').value;
    const sfSel = document.getElementById('quick-sf');

    if (familleId) {
        sfSel.disabled = false;
        loadSousFamillesForQuickFilter(familleId);
    } else {
        sfSel.disabled = true;
        sfSel.innerHTML = '<option value="">Toutes les sous-familles</option>';
        state.quick_famille_id = null;
        state.quick_sf_id = null;
    }
    applyQuickFilters();
}

async function loadSousFamillesForQuickFilter(familleId) {
    const sfs = await api(`/api/sous-familles?famille_id=${familleId}`);
    const sel = document.getElementById('quick-sf');
    sel.innerHTML = '<option value="">Toutes les sous-familles</option>' +
        sfs.map(sf => `<option value="${sf.id}">${sf.nom}</option>`).join('');
}

function onQuickSFChange() {
    const sfId = document.getElementById('quick-sf').value;
    state.quick_sf_id = sfId || null;
    applyQuickFilters();
}

function applyQuickFilters() {
    const universId = document.getElementById('quick-univers').value;
    const familleId = document.getElementById('quick-famille').value;

    state.quick_univers_id = universId ? parseInt(universId) : null;
    state.quick_famille_id = familleId ? parseInt(familleId) : null;

    // Apply filters to products
    state.univers_id = state.quick_univers_id;
    state.famille_id = state.quick_famille_id;
    state.sous_famille_id = state.quick_sf_id;

    // Update title
    if (state.quick_sf_id) {
        const sfName = document.getElementById('quick-sf').selectedOptions[0]?.text;
        document.getElementById('catalogue-title').textContent = sfName || 'Sous-famille';
        document.getElementById('catalogue-subtitle').textContent = 'Filtrage pour création';
    } else if (state.quick_famille_id) {
        const fName = document.getElementById('quick-famille').selectedOptions[0]?.text;
        document.getElementById('catalogue-title').textContent = fName || 'Famille';
        document.getElementById('catalogue-subtitle').textContent = 'Filtrage pour création';
    } else if (state.quick_univers_id) {
        const uName = document.getElementById('quick-univers').selectedOptions[0]?.text;
        document.getElementById('catalogue-title').textContent = uName || 'Univers';
        document.getElementById('catalogue-subtitle').textContent = 'Filtrage pour création';
    } else {
        document.getElementById('catalogue-title').textContent = 'Catalogue';
        document.getElementById('catalogue-subtitle').textContent = 'Tous les produits';
    }

    state.page = 1;
    loadProducts();
}

function clearQuickFilters() {
    document.getElementById('quick-univers').value = '';
    document.getElementById('quick-famille').value = '';
    document.getElementById('quick-sf').value = '';
    document.getElementById('quick-famille').disabled = true;
    document.getElementById('quick-sf').disabled = true;

    state.quick_univers_id = null;
    state.quick_famille_id = null;
    state.quick_sf_id = null;
    state.univers_id = null;
    state.famille_id = null;
    state.sous_famille_id = null;

    document.getElementById('catalogue-title').textContent = 'Catalogue';
    document.getElementById('catalogue-subtitle').textContent = 'Tous les produits';

    loadProducts();
}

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

document.getElementById('btn-add-product').addEventListener('click', async () => {
    // Check if there are any suppliers
    const fournisseurs = await api('/api/fournisseurs');
    if (!fournisseurs || fournisseurs.length === 0) {
        showToast('⚠️ Vous devez d\'abord créer un fournisseur', 'warning');
        // Redirect to fournisseurs page
        switchView('fournisseurs');
        return;
    }
    // Pre-select category if quick filters are active
    if (state.quick_univers_id || state.quick_famille_id || state.quick_sf_id) {
        // The modal will use these pre-selected values
    }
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
    document.getElementById('modal').classList.add('modal-large');

    // Pre-select category if quick filters are active (for new product creation)
    const preSelectedUnivers = !isEdit && state.quick_univers_id ? state.quick_univers_id : (product ? product.univers_id : null);
    const preSelectedFamille = !isEdit && state.quick_famille_id ? state.quick_famille_id : (product ? product.famille_id : null);
    const preSelectedSF = !isEdit && state.quick_sf_id ? state.quick_sf_id : (product ? product.sous_famille_id : null);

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

    // Existing aliases for this product
    const existingAliases = (product && product.aliases) ? product.aliases : [];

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
                    <label>Univers *</label>
                    <div class="form-field-with-action">
                        <select id="pf-univers" onchange="loadFamillesForSelect(this.value)" required>
                            <option value="">— Sélectionner —</option>
                            ${univers.map(u => `
                                <option value="${u.id}" ${preSelectedUnivers === u.id ? 'selected' : ''}>${u.icone} ${u.nom}</option>
                            `).join('')}
                        </select>
                        <button type="button" class="btn btn-ghost btn-sm btn-inline-add" onclick="showInlineCreate('univers')" title="Créer un nouvel univers">+</button>
                    </div>
                    <div class="inline-create-form" id="inline-create-univers" style="display:none">
                        <input type="text" id="new-univers-name" placeholder="Nom du nouvel univers">
                        <button type="button" class="btn btn-primary btn-sm" onclick="createInlineUnivers()">Créer</button>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="hideInlineCreate('univers')">✕</button>
                    </div>
                </div>
                <div class="form-group">
                    <label>Famille *</label>
                    <div class="form-field-with-action">
                        <select id="pf-famille" onchange="loadSousFamillesForSelect(this.value)" required>
                            <option value="">— Sélectionner univers d'abord —</option>
                        </select>
                        <button type="button" class="btn btn-ghost btn-sm btn-inline-add" onclick="showInlineCreate('famille')" title="Créer une nouvelle famille">+</button>
                    </div>
                    <div class="inline-create-form" id="inline-create-famille" style="display:none">
                        <input type="text" id="new-famille-name" placeholder="Nom de la nouvelle famille">
                        <button type="button" class="btn btn-primary btn-sm" onclick="createInlineFamille()">Créer</button>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="hideInlineCreate('famille')">✕</button>
                    </div>
                </div>
            </div>

            <div class="form-group">
                <label>Sous-Famille *</label>
                <div class="form-field-with-action">
                    <select id="pf-sous-famille" required>
                        <option value="">— Sélectionner famille d'abord —</option>
                    </select>
                    <button type="button" class="btn btn-ghost btn-sm btn-inline-add" onclick="showInlineCreate('sousfamille')" title="Créer une nouvelle sous-famille">+</button>
                </div>
                <div class="inline-create-form" id="inline-create-sousfamille" style="display:none">
                    <input type="text" id="new-sousfamille-name" placeholder="Nom de la nouvelle sous-famille">
                    <button type="button" class="btn btn-primary btn-sm" onclick="createInlineSousFamille()">Créer</button>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="hideInlineCreate('sousfamille')">✕</button>
                </div>
            </div>

            <div class="form-row-3">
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
                <div class="form-group">
                    <label>Prix de vente (€)</label>
                    <input type="number" id="pf-prix-vente" step="0.01" value="${product ? product.prix_vente : 0}">
                </div>
            </div>

            <div class="form-row-3">
                <div class="form-group">
                    <label>Tarif (€)</label>
                    <input type="number" id="pf-tarif" step="0.01" value="${product ? product.tarif : 0}" oninput="computePrixRemise()">
                </div>
                <div class="form-group">
                    <label>Réduction (%)</label>
                    <input type="number" id="pf-reduction" step="0.1" min="0" max="100" value="${product ? product.reduction : 75}" oninput="computePrixRemise()">
                </div>
                <div class="form-group">
                    <label>Prix après remise (€)</label>
                    <input type="text" id="pf-prix-remise" value="${product ? formatPrice(product.prix_remise) : '—'}" readonly class="input-readonly">
                </div>
            </div>

            <!-- ─── Alias Linking Section ─── -->
            <div class="form-section-divider">
                <span>🔗 Lier comme alias d'un autre produit</span>
            </div>

            ${existingAliases.length > 0 ? `
                <div class="alias-existing-list">
                    <label>Alias existants :</label>
                    ${existingAliases.map(a => `
                        <div class="alias-existing-item">
                            <span class="alias-fournisseur">🏭 ${escapeHtml(a.fournisseur_nom || '—')}</span>
                            <span class="alias-designation">${escapeHtml(a.designation)}</span>
                            <span class="alias-ref">(${escapeHtml(a.reference || '—')})</span>
                            <span class="alias-price">${formatPrice(a.tarif)}</span>
                        </div>
                    `).join('')}
                </div>
            ` : ''}

            <div class="form-group alias-search-group">
                <label>${existingAliases.length > 0 ? 'Ajouter un autre alias :' : 'Rechercher un produit existant pour le lier :'}</label>
                <div class="alias-search-container">
                    <input type="text" id="pf-alias-search" placeholder="Tapez pour rechercher par nom ou référence..." autocomplete="off">
                    <div class="alias-search-results" id="alias-search-results"></div>
                </div>
                <input type="hidden" id="pf-alias-of" value="">
                <div class="alias-selected" id="alias-selected" style="display:none">
                    <span id="alias-selected-text"></span>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="clearAliasSelection()">✕ Retirer</button>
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

    // Setup alias search functionality
    setupAliasSearch(product ? product.id : null);

    // Pre-load famille and sous-famille selects
    if (preSelectedUnivers) {
        await loadFamillesForSelect(preSelectedUnivers, preSelectedFamille);
        if (preSelectedFamille) {
            await loadSousFamillesForSelect(preSelectedFamille, preSelectedSF);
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
            reduction: parseFloat(document.getElementById('pf-reduction').value) || 75,
            notes: document.getElementById('pf-notes').value,
        };

        // Handle alias linking
        const aliasOf = document.getElementById('pf-alias-of').value;
        if (aliasOf) {
            payload.alias_of = parseInt(aliasOf);
        }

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

// ═══════════════════════════════════════════════════════════════════════
// INLINE CATEGORY CREATION (from product form)
// ═══════════════════════════════════════════════════════════════════════

function showInlineCreate(type) {
    document.getElementById(`inline-create-${type}`).style.display = 'flex';
}
function hideInlineCreate(type) {
    document.getElementById(`inline-create-${type}`).style.display = 'none';
}

async function createInlineUnivers() {
    const name = document.getElementById('new-univers-name').value.trim();
    if (!name) return showToast('Nom requis', 'error');
    try {
        const res = await api('/api/univers', { method: 'POST', body: JSON.stringify({ nom: name, icone: '📦', ordre: 99 }) });
        showToast(`Univers "${name}" créé`, 'success');
        hideInlineCreate('univers');
        // Reload univers list in select
        const univers = await api('/api/univers');
        const sel = document.getElementById('pf-univers');
        sel.innerHTML = `<option value="">— Sélectionner —</option>` +
            univers.map(u => `<option value="${u.id}">${u.icone} ${u.nom}</option>`).join('');
        // Auto-select the new one
        if (res.id) sel.value = res.id;
        loadTree();
    } catch { showToast('Erreur création univers', 'error'); }
}

async function createInlineFamille() {
    const name = document.getElementById('new-famille-name').value.trim();
    const universId = document.getElementById('pf-univers').value;
    if (!name) return showToast('Nom requis', 'error');
    if (!universId) return showToast('Sélectionnez un univers d\'abord', 'error');
    try {
        const res = await api('/api/familles', { method: 'POST', body: JSON.stringify({ nom: name, univers_id: parseInt(universId) }) });
        showToast(`Famille "${name}" créée`, 'success');
        hideInlineCreate('famille');
        await loadFamillesForSelect(universId);
        const sel = document.getElementById('pf-famille');
        if (res.id) sel.value = res.id;
        loadTree();
    } catch { showToast('Erreur création famille', 'error'); }
}

async function createInlineSousFamille() {
    const name = document.getElementById('new-sousfamille-name').value.trim();
    const familleId = document.getElementById('pf-famille').value;
    if (!name) return showToast('Nom requis', 'error');
    if (!familleId) return showToast('Sélectionnez une famille d\'abord', 'error');
    try {
        const res = await api('/api/sous-familles', { method: 'POST', body: JSON.stringify({ nom: name, famille_id: parseInt(familleId) }) });
        showToast(`Sous-famille "${name}" créée`, 'success');
        hideInlineCreate('sousfamille');
        await loadSousFamillesForSelect(familleId);
        const sel = document.getElementById('pf-sous-famille');
        if (res.id) sel.value = res.id;
        loadTree();
    } catch { showToast('Erreur création sous-famille', 'error'); }
}

// ═══════════════════════════════════════════════════════════════════════
// PRODUCT DETAIL MODAL
// ═══════════════════════════════════════════════════════════════════════

async function showProductDetail(productId) {
    try {
        const product = await api(`/api/produits/${productId}`);
        const aliases = product.aliases || [];

        document.getElementById('modal-title').textContent = '📋 Détails du produit';
        document.getElementById('modal').classList.add('modal-large');
        const body = document.getElementById('modal-body');

        // Compute stats
        const savings = product.tarif - product.prix_remise;
        const savingsPercent = product.tarif > 0 ? ((savings / product.tarif) * 100).toFixed(1) : 0;

        // Build linked products comparison
        let linkedHtml = '';
        if (aliases.length > 0) {
            // Find best price among linked
            const allPrices = [product, ...aliases].map(p => ({ ...p, effective: p.prix_remise || p.tarif }));
            const bestPrice = Math.min(...allPrices.map(p => p.effective).filter(p => p > 0));

            linkedHtml = `
                <div class="detail-section">
                    <div class="detail-section-title">
                        <span>🔗</span>
                        <span>Produits liés — ${aliases.length} fournisseur${aliases.length > 1 ? 's' : ''}</span>
                    </div>
                    <div class="detail-linked-grid">
                        ${aliases.map((a, i) => {
                            const isBest = (a.prix_remise || a.tarif) === bestPrice;
                            return `
                            <div class="detail-linked-card ${isBest ? 'detail-linked-best' : ''}"
                                 style="animation: detailCardSlideIn 0.3s cubic-bezier(0.22, 1, 0.36, 1) ${i * 0.08}s both;">
                                ${isBest ? '<span class="detail-best-badge">⭐ Meilleur prix</span>' : ''}
                                <div class="detail-linked-supplier">🏭 ${escapeHtml(a.fournisseur_nom || '—')}</div>
                                <div class="detail-linked-name">${escapeHtml(a.designation)}</div>
                                <div class="detail-linked-ref">Réf: ${escapeHtml(a.reference || '—')}</div>
                                <div class="detail-linked-prices">
                                    <span class="detail-linked-tarif">Tarif: ${formatPrice(a.tarif)}</span>
                                    <span class="detail-linked-arrow">→</span>
                                    <span class="detail-linked-remise">-${a.reduction || 75}% = ${formatPrice(a.prix_remise)}</span>
                                </div>
                                <div class="detail-linked-actions">
                                    <button class="btn btn-ghost btn-sm" onclick="closeModal(); editProduct(${a.id})">✏️ Modifier</button>
                                    <button class="btn btn-ghost btn-sm" onclick="closeModal(); showProductDetail(${a.id})">👁 Détails</button>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>
                </div>
            `;
        }

        body.innerHTML = `
            <div class="product-detail-view" style="animation: fadeIn 0.3s ease;">
                <!-- Header with image -->
                <div class="detail-header">
                    <div class="detail-image-wrap">
                        ${product.has_image
                            ? `<img src="/api/produits/${product.id}/image" class="detail-product-image" alt="">`
                            : '<div class="detail-image-placeholder">📦</div>'}
                    </div>
                    <div class="detail-header-info">
                        <div class="detail-ref">Réf: ${escapeHtml(product.reference || '—')}</div>
                        <h3 class="detail-title">${escapeHtml(product.designation)}</h3>
                        <div class="detail-meta-row">
                            <span class="td-fournisseur-pill">🏭 ${escapeHtml(product.fournisseur_nom || '—')}</span>
                            <span class="td-univers">${product.univers_icone || '📦'} ${escapeHtml(product.univers_nom || '—')}</span>
                        </div>
                        <div class="detail-meta-row">
                            <span class="detail-meta-tag">📁 ${escapeHtml(product.famille_nom || '—')}</span>
                            <span class="detail-meta-tag">📂 ${escapeHtml(product.sous_famille_nom || '—')}</span>
                        </div>
                    </div>
                </div>

                <!-- Stats Cards Row -->
                <div class="detail-stats-row">
                    <div class="detail-stat-card">
                        <div class="detail-stat-label">Tarif catalogue</div>
                        <div class="detail-stat-value" style="color: var(--text-primary);">${formatPrice(product.tarif)}</div>
                    </div>
                    <div class="detail-stat-card detail-stat-accent">
                        <div class="detail-stat-label">Réduction</div>
                        <div class="detail-stat-value" style="color: var(--warning);">-${product.reduction || 75}%</div>
                    </div>
                    <div class="detail-stat-card detail-stat-success">
                        <div class="detail-stat-label">Prix remisé</div>
                        <div class="detail-stat-value" style="color: #22d3ee;">${formatPrice(product.prix_remise)}</div>
                    </div>
                    <div class="detail-stat-card">
                        <div class="detail-stat-label">Économie</div>
                        <div class="detail-stat-value" style="color: var(--success);">${formatPrice(savings)}</div>
                    </div>
                </div>

                <!-- Product Info Grid -->
                <div class="detail-info-grid">
                    <div class="detail-info-item">
                        <span class="detail-info-label">Min. Commande</span>
                        <span class="detail-info-value">${product.min_commande} ${product.uq_prix}</span>
                    </div>
                    <div class="detail-info-item">
                        <span class="detail-info-label">Prix de vente</span>
                        <span class="detail-info-value">${formatPrice(product.prix_vente)}</span>
                    </div>
                    <div class="detail-info-item">
                        <span class="detail-info-label">Liens produits</span>
                        <span class="detail-info-value">${aliases.length > 0 ? `🔗 ${aliases.length} lié${aliases.length > 1 ? 's' : ''}` : '—'}</span>
                    </div>
                    <div class="detail-info-item">
                        <span class="detail-info-label">Créé le</span>
                        <span class="detail-info-value">${product.created_at ? new Date(product.created_at).toLocaleDateString('fr-FR') : '—'}</span>
                    </div>
                </div>

                ${product.notes ? `
                    <div class="detail-section">
                        <div class="detail-section-title"><span>📝</span><span>Notes</span></div>
                        <p class="detail-notes">${escapeHtml(product.notes)}</p>
                    </div>
                ` : ''}

                <!-- Linked Products -->
                ${linkedHtml}

                <!-- Actions -->
                <div class="detail-actions-bar">
                    <button class="btn btn-primary" onclick="closeModal(); editProduct(${product.id})">✏️ Modifier</button>
                    <button class="btn btn-danger" onclick="closeModal(); deleteProduct(${product.id})">🗑 Supprimer</button>
                    <button class="btn btn-ghost" onclick="closeModal()">Fermer</button>
                </div>
            </div>
        `;

        openModal();
    } catch(err) {
        console.error('showProductDetail error:', err);
        showToast('Erreur chargement produit', 'error');
    }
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
// CATEGORY MANAGER (Tree Workflow Modal)
// ═══════════════════════════════════════════════════════════════════════

async function showCategoryManager() {
    document.getElementById('modal-title').textContent = '📁 Gestion des Catégories';
    document.getElementById('modal').classList.add('modal-large');
    const body = document.getElementById('modal-body');
    body.innerHTML = '<div style="text-align:center; padding:40px;"><div class="spinner"></div></div>';
    openModal();

    await renderCategoryTreeManager();
}

async function renderCategoryTreeManager() {
    const treeData = await api('/api/tree');
    const body = document.getElementById('modal-body');

    let html = `
        <div class="category-tree-manager" style="animation: fadeIn 0.3s ease;">
            <div class="tree-root">
    `;

    treeData.forEach(u => {
        html += `
            <div class="tree-node univers-node">
                <div class="tree-node-header" onclick="toggleTreeNodeManager(this)">
                    <span class="tree-icon">${u.icone || '📦'}</span>
                    <span class="tree-label">${escapeHtml(u.nom)}</span>
                    <span class="tree-badge">${u.familles ? u.familles.length : 0} Familles</span>
                    <span class="tree-chevron">▼</span>
                </div>
                <div class="tree-node-children collapsed">
        `;

        if (u.familles && u.familles.length > 0) {
            u.familles.forEach(f => {
                html += `
                    <div class="tree-node famille-node">
                        <div class="tree-node-header" onclick="toggleTreeNodeManager(this)">
                            <span class="tree-icon">📂</span>
                            <span class="tree-label">${escapeHtml(f.nom)}</span>
                            <span class="tree-badge">${f.sous_familles ? f.sous_familles.length : 0} S-Fam</span>
                            <span class="tree-chevron">▼</span>
                        </div>
                        <div class="tree-node-children collapsed">
                `;

                if (f.sous_familles && f.sous_familles.length > 0) {
                    f.sous_familles.forEach(sf => {
                        html += `
                            <div class="tree-node sf-node">
                                <div class="tree-node-header no-chevron">
                                    <span class="tree-icon">📄</span>
                                    <span class="tree-label">${escapeHtml(sf.nom)}</span>
                                </div>
                            </div>
                        `;
                    });
                }

                // Inline form to create Sous-Famille (hidden by default, shown when expanded)
                html += `
                            <div class="tree-inline-form" style="display:none">
                                <input type="text" id="new-sf-${f.id}" placeholder="Nouvelle sous-famille dans ${escapeHtml(f.nom)}" onkeydown="if(event.key==='Enter') catCreateSousFamille(${f.id})">
                                <button class="btn btn-primary btn-sm" onclick="catCreateSousFamille(${f.id})">+</button>
                            </div>
                        </div>
                    </div>
                `;
            });
        }

        // Inline form to create Famille - inside tree-node-children so it shows when expanded
        html += `
                    <div class="tree-inline-form" id="inline-famille-${u.id}" style="display:none">
                        <input type="text" id="new-famille-${u.id}" placeholder="Nouvelle famille dans ${escapeHtml(u.nom)}" onkeydown="if(event.key==='Enter') catCreateFamille(${u.id})">
                        <button class="btn btn-primary btn-sm" onclick="catCreateFamille(${u.id})">+</button>
                    </div>
                </div>
            </div>
        `;
    });

    // Root form to create an Univers
    html += `
            </div> <!-- end tree root -->
            <div class="tree-root-form">
                <input type="text" id="cat-new-univers" placeholder="Créer un nouvel Univers complet...">
                <button class="btn btn-accent" onclick="catCreateUnivers()">+ Nouvel Univers</button>
            </div>
            
            <div class="form-actions" style="margin-top: 24px;">
                <button class="btn btn-ghost" onclick="closeModal()">Fermer</button>
            </div>
        </div>
    `;

    body.innerHTML = html;
}

// Toggle for category tree manager (expand/collapse only)
function toggleTreeNodeManager(el) {
    const children = el.nextElementSibling;
    if (children && children.classList.contains('tree-node-children')) {
        const isCollapsed = children.classList.contains('collapsed');
        children.classList.toggle('collapsed');
        el.classList.toggle('open');

        // Show all inline forms inside when expanded
        const inlineForms = children.querySelectorAll('.tree-inline-form');
        inlineForms.forEach(form => {
            form.style.display = isCollapsed ? 'flex' : 'none';
        });
    }
}

// Toggle for main sidebar tree (expand + filter)
function toggleTreeNode(btn) {
    const universId = btn.dataset.universId;
    const children = document.querySelector(`[data-parent-univers="${universId}"]`);
    const isExpanded = children.classList.contains('expanded');
    children.classList.toggle('expanded');
    btn.classList.toggle('expanded');

    if (!isExpanded) {
        filterByUnivers(universId);
    }
}

async function catCreateUnivers() {
    const name = document.getElementById('cat-new-univers').value.trim();
    if (!name) return showToast('Nom requis', 'error');
    try {
        await api('/api/univers', { method: 'POST', body: JSON.stringify({ nom: name, icone: '📦', ordre: 99 }) });
        showToast(`Univers "${name}" créé`, 'success');
        loadTree(); // refresh main sidebar tree
        await renderCategoryTreeManager();
    } catch { showToast('Erreur création (Redémarrez le serveur si 405)', 'error'); }
}

async function catCreateFamille(universId) {
    const inputEl = document.getElementById(`new-famille-${universId}`);
    const name = inputEl.value.trim();
    if (!name) return showToast('Nom requis', 'error');
    try {
        await api('/api/familles', { method: 'POST', body: JSON.stringify({ nom: name, univers_id: parseInt(universId) }) });
        showToast(`Famille "${name}" créée`, 'success');
        loadTree();
        await renderCategoryTreeManager();
        // Optional: Re-open the specific univers node
    } catch { showToast('Erreur création famille', 'error'); }
}

async function catCreateSousFamille(familleId) {
    const inputEl = document.getElementById(`new-sf-${familleId}`);
    const name = inputEl.value.trim();
    if (!name) return showToast('Nom requis', 'error');
    try {
        await api('/api/sous-familles', { method: 'POST', body: JSON.stringify({ nom: name, famille_id: parseInt(familleId) }) });
        showToast(`Sous-famille "${name}" créée`, 'success');
        loadTree();
        await renderCategoryTreeManager();
    } catch { showToast('Erreur création sous-famille', 'error'); }
}

// ═══════════════════════════════════════════════════════════════════════
// ALIAS SEARCH & LINKING
// ═══════════════════════════════════════════════════════════════════════

function computePrixRemise() {
    const tarif = parseFloat(document.getElementById('pf-tarif')?.value) || 0;
    const reduction = parseFloat(document.getElementById('pf-reduction')?.value) || 0;
    const remise = tarif * (1 - reduction / 100);
    const el = document.getElementById('pf-prix-remise');
    if (el) el.value = formatPrice(remise);
}

function setupAliasSearch(currentProductId) {
    const searchInput = document.getElementById('pf-alias-search');
    const resultsDiv = document.getElementById('alias-search-results');
    if (!searchInput || !resultsDiv) return;

    let timeout;
    searchInput.addEventListener('input', () => {
        clearTimeout(timeout);
        const q = searchInput.value.trim();
        if (q.length < 2) {
            resultsDiv.innerHTML = '';
            resultsDiv.style.display = 'none';
            return;
        }
        timeout = setTimeout(async () => {
            try {
                const data = await api(`/api/produits?search=${encodeURIComponent(q)}&per_page=10`);
                const results = data.produits.filter(p => p.id !== currentProductId);
                if (results.length === 0) {
                    resultsDiv.innerHTML = '<div class="alias-no-result">Aucun produit trouvé</div>';
                } else {
                    resultsDiv.innerHTML = results.map(p => `
                        <div class="alias-result-item" onclick="selectAlias(${p.id}, '${escapeHtml(p.designation).replace(/'/g, "\\'") }', '${escapeHtml(p.reference || '').replace(/'/g, "\\'")}', '${escapeHtml(p.fournisseur_nom || '').replace(/'/g, "\\'")}')">
                            <span class="alias-result-fournisseur">🏭 ${escapeHtml(p.fournisseur_nom || '—')}</span>
                            <span class="alias-result-name">${escapeHtml(p.designation)}</span>
                            <span class="alias-result-ref">${escapeHtml(p.reference || '')}</span>
                            <span class="alias-result-price">${formatPrice(p.tarif)}</span>
                        </div>
                    `).join('');
                }
                resultsDiv.style.display = 'block';
            } catch {
                resultsDiv.innerHTML = '<div class="alias-no-result">Erreur de recherche</div>';
                resultsDiv.style.display = 'block';
            }
        }, 300);
    });

    // Close results when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.alias-search-container')) {
            resultsDiv.style.display = 'none';
        }
    });
}

function selectAlias(id, designation, reference, fournisseur) {
    document.getElementById('pf-alias-of').value = id;
    document.getElementById('pf-alias-search').style.display = 'none';
    document.getElementById('alias-search-results').style.display = 'none';

    const selectedDiv = document.getElementById('alias-selected');
    const selectedText = document.getElementById('alias-selected-text');
    selectedText.innerHTML = `🏭 <strong>${fournisseur}</strong> — ${designation} <span class="alias-ref">(${reference})</span>`;
    selectedDiv.style.display = 'flex';
}

function clearAliasSelection() {
    document.getElementById('pf-alias-of').value = '';
    const searchInput = document.getElementById('pf-alias-search');
    if (searchInput) {
        searchInput.style.display = '';
        searchInput.value = '';
    }
    document.getElementById('alias-selected').style.display = 'none';
}

async function showAliases(productId) {
    try {
        const product = await api(`/api/produits/${productId}`);
        const aliases = product.aliases || [];

        document.getElementById('modal-title').textContent = `🔗 Alias de "${product.designation}"`;
        const body = document.getElementById('modal-body');

        body.innerHTML = `
            <div class="alias-detail-card alias-detail-current">
                <div class="alias-detail-header">Produit principal</div>
                <div class="alias-detail-row">
                    <span class="alias-fournisseur">🏭 ${escapeHtml(product.fournisseur_nom || '—')}</span>
                    <span class="alias-designation"><strong>${escapeHtml(product.designation)}</strong></span>
                </div>
                <div class="alias-detail-row">
                    <span class="alias-ref">Réf: ${escapeHtml(product.reference || '—')}</span>
                    <span class="alias-price">Tarif: ${formatPrice(product.tarif)}</span>
                    <span class="alias-remise">Remise: -${product.reduction}% → ${formatPrice(product.prix_remise)}</span>
                </div>
            </div>

            ${aliases.length > 0 ? `
                <div class="alias-detail-header" style="margin-top: 16px;">Alias liés (${aliases.length})</div>
                ${aliases.map(a => `
                    <div class="alias-detail-card">
                        <div class="alias-detail-row">
                            <span class="alias-fournisseur">🏭 ${escapeHtml(a.fournisseur_nom || '—')}</span>
                            <span class="alias-designation"><strong>${escapeHtml(a.designation)}</strong></span>
                        </div>
                        <div class="alias-detail-row">
                            <span class="alias-ref">Réf: ${escapeHtml(a.reference || '—')}</span>
                            <span class="alias-price">Tarif: ${formatPrice(a.tarif)}</span>
                            <span class="alias-remise">Remise: -${a.reduction}% → ${formatPrice(a.prix_remise)}</span>
                        </div>
                        <div class="alias-detail-actions">
                            <button class="btn btn-ghost btn-sm" onclick="editProduct(${a.id}); closeModal();">✏️ Modifier</button>
                            <button class="btn btn-danger btn-sm" onclick="unlinkAlias(${a.id})">Délier</button>
                        </div>
                    </div>
                `).join('')}
            ` : '<p class="alias-no-result">Aucun alias lié</p>'}

            <div class="form-actions" style="margin-top:20px">
                <button class="btn btn-ghost" onclick="closeModal()">Fermer</button>
            </div>
        `;
        openModal();
    } catch {
        showToast('Erreur lors du chargement des alias', 'error');
    }
}

async function unlinkAlias(productId) {
    if (!confirm('Retirer ce produit du groupe d\'alias ?')) return;
    try {
        await api(`/api/produits/${productId}/unlink`, { method: 'POST' });
        showToast('Produit retiré du groupe d\'alias', 'success');
        closeModal();
        loadProducts();
    } catch {
        showToast('Erreur', 'error');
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

    const smartSel = document.getElementById('smart-fournisseur-select');
    if (smartSel) {
        const currentSmart = smartSel.value;
        smartSel.innerHTML = `<option value="">🚀 Détection Automatique (Llama AI / Config)</option>` + 
            state.fournisseurs.map(f => `<option value="${f.id}">${f.nom}</option>`).join('');
        smartSel.value = currentSmart;
    }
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
    // Check if this supplier has products
    try {
        const { count } = await api(`/api/fournisseurs/${id}/products-count`);

        if (count > 0) {
            // Show confirmation dialog with options
            const otherFournisseurs = state.fournisseurs.filter(f => f.id !== id);

            // Build supplier selection options
            const options = otherFournisseurs.length > 0
                ? otherFournisseurs.map(f => `<option value="${f.id}">${f.nom}</option>`).join('')
                : '<option value="" disabled>Aucun autre fournisseur disponible</option>';

            const result = await showDeleteSupplierDialog(count, options, otherFournisseurs.length > 0);

            if (!result) return; // User cancelled

            if (result.action === 'delete_all') {
                // Delete supplier AND all its products
                await api(`/api/fournisseurs/${id}?delete_products=true`, { method: 'DELETE' });
                showToast(`Fournisseur et ${count} produit(s) supprimés`, 'success');
            } else if (result.action === 'transfer') {
                // Delete with reassignment
                await api(`/api/fournisseurs/${id}?new_fournisseur_id=${result.newSupplierId}`, { method: 'DELETE' });
                showToast('Fournisseur supprimé et produits transférés', 'success');
            }
        } else {
            // No products, simple confirmation
            if (!await showConfirmDialog('Supprimer ce fournisseur ?', 'Aucun produit n\'est lié à ce fournisseur.', 'Supprimer', 'Annuler')) {
                return;
            }
            await api(`/api/fournisseurs/${id}`, { method: 'DELETE' });
            showToast('Fournisseur supprimé', 'success');
        }

        loadFournisseurs();
    } catch (err) {
        console.error(err);
        showToast('Erreur lors de la suppression', 'error');
    }
}

// Custom dialog for supplier deletion with two options
function showDeleteSupplierDialog(productCount, options, hasOtherSuppliers) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.innerHTML = `
            <div class="modal" style="max-width: 550px;">
                <div class="modal-header">
                    <h3>⚠️ Fournisseur avec produits liés</h3>
                    <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                </div>
                <div class="modal-body">
                    <p style="margin-bottom:16px;">
                        Ce fournisseur est lié à <strong style="color: var(--accent);">${productCount} produit(s)</strong>.<br><br>
                        Que voulez-vous faire ?
                    </p>

                    <div style="display: flex; flex-direction: column; gap: 12px; margin-top: 20px;">
                        <div style="padding: 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-tertiary);">
                            <strong style="color: var(--danger);">🗑️ Option 1 : Tout supprimer</strong>
                            <p style="font-size: 12px; color: var(--text-secondary); margin: 8px 0 12px;">
                                Supprime le fournisseur et tous ses produits (${productCount} produits seront perdus).
                            </p>
                            <button class="btn btn-danger btn-sm" id="btn-delete-all">Supprimer tout</button>
                        </div>

                        <div style="padding: 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-tertiary); ${!hasOtherSuppliers ? 'opacity: 0.5;' : ''}">
                            <strong style="color: var(--info);">🔄 Option 2 : Transférer les produits</strong>
                            <p style="font-size: 12px; color: var(--text-secondary); margin: 8px 0 12px;">
                                Transfère les produits vers un autre fournisseur, puis supprime ce fournisseur.
                            </p>
                            ${hasOtherSuppliers ? `
                                <select id="new-fournisseur-select" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-input); color: var(--text-primary); margin-bottom: 8px;">
                                    ${options}
                                </select>
                                <button class="btn btn-primary btn-sm" id="btn-transfer">Transférer et supprimer</button>
                            ` : '<p style="font-size: 11px; color: var(--danger);">Aucun autre fournisseur disponible</p>'}
                        </div>
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-ghost" id="btn-cancel">Annuler</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        overlay.querySelector('#btn-cancel').addEventListener('click', () => {
            overlay.remove();
            resolve(null);
        });

        overlay.querySelector('#btn-delete-all').addEventListener('click', () => {
            overlay.remove();
            resolve({ action: 'delete_all' });
        });

        if (hasOtherSuppliers) {
            overlay.querySelector('#btn-transfer').addEventListener('click', () => {
                const select = document.getElementById('new-fournisseur-select');
                overlay.remove();
                resolve({ action: 'transfer', newSupplierId: select.value });
            });
        }

        overlay.querySelector('.modal-close').addEventListener('click', () => {
            overlay.remove();
            resolve(null);
        });
    });
}

// Custom confirmation dialog with HTML content
function showConfirmDialog(title, message, confirmText, cancelText) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.innerHTML = `
            <div class="modal" style="max-width: 450px;">
                <div class="modal-header">
                    <h3>${title}</h3>
                    <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                </div>
                <div class="modal-body">
                    <p style="margin-bottom:16px;">${message}</p>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-ghost" id="confirm-dialog-cancel">${cancelText}</button>
                    <button class="btn btn-danger" id="confirm-dialog-confirm">${confirmText}</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        overlay.querySelector('#confirm-dialog-cancel').addEventListener('click', () => {
            overlay.remove();
            resolve(null);
        });

        overlay.querySelector('#confirm-dialog-confirm').addEventListener('click', () => {
            const select = document.getElementById('new-fournisseur-select');
            overlay.remove();
            resolve(select ? select.value : true);
        });

        overlay.querySelector('.modal-close').addEventListener('click', () => {
            overlay.remove();
            resolve(null);
        });
    });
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
// SMART IMPORT
// ═══════════════════════════════════════════════════════════════════════

let smartImportFile = null;
let smartImportAnalysis = null;

// Smart upload zone
const uploadZoneSmart = document.getElementById('upload-zone-smart');
const fileInputSmart = document.getElementById('file-input-smart');

document.getElementById('upload-link-smart')?.addEventListener('click', (e) => {
    e.preventDefault();
    fileInputSmart.click();
});

uploadZoneSmart?.addEventListener('click', () => fileInputSmart.click());

uploadZoneSmart?.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZoneSmart.classList.add('drag-over');
});

uploadZoneSmart?.addEventListener('dragleave', () => {
    uploadZoneSmart.classList.remove('drag-over');
});

uploadZoneSmart?.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZoneSmart.classList.remove('drag-over');
    if (e.dataTransfer.files.length) {
        handleSmartUpload(e.dataTransfer.files[0]);
    }
});

fileInputSmart?.addEventListener('change', () => {
    if (fileInputSmart.files.length) {
        handleSmartUpload(fileInputSmart.files[0]);
    }
});

async function handleSmartUpload(file) {
    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls')) {
        showToast('Format non supporté. Utilisez .xlsx ou .xls', 'error');
        return;
    }

    smartImportFile = file;

    const previewEl = document.getElementById('smart-import-preview');
    const resultEl = document.getElementById('smart-import-result');

    previewEl.style.display = 'none';
    resultEl.style.display = 'block';
    resultEl.className = 'import-result';
    resultEl.innerHTML = '<h4>🔍 Analyse en cours...</h4><p>Détection automatique de la structure du fichier...</p>';

    const formData = new FormData();
    formData.append('file', file);

    try {
        // Step 1: Analyze the file
        const analyzeRes = await fetch('/api/import/smart/analyze', { method: 'POST', body: formData });
        smartImportAnalysis = await analyzeRes.json();

        // Step 2: Show preview with detected mappings
        renderSmartImportPreview(smartImportAnalysis);

        resultEl.style.display = 'none';
        previewEl.style.display = 'block';

    } catch (err) {
        console.error('Smart import analysis error:', err);
        resultEl.className = 'import-result error';
        resultEl.innerHTML = '<h4>❌ Erreur d\'analyse</h4><p>Impossible d\'analyser le fichier. Vérifiez le format.</p>';
    }
}

function renderSmartImportPreview(analysis) {
    const mappingList = document.getElementById('mapping-list');
    const recommendedSheet = analysis.sheets.find(s => s.name === analysis.recommended_sheet);

    if (!recommendedSheet || !recommendedSheet.mappings.length) {
        mappingList.innerHTML = '<p style="color: var(--danger)">Aucune colonne reconnue trouvée dans ce fichier.</p>';
        document.getElementById('btn-confirm-smart-import').style.display = 'none';
        return;
    }

    // Badge colors for methods
    const methodBadges = {
        'rules': '📋 Règles',
        'ai': '🤖 IA',
        'learned': '🧠 Appris',
        'manual': '✋ Manuel'
    };

    mappingList.innerHTML = `
        <div style="grid-column: 1 / -1; margin-bottom: 8px;">
            <strong>Feuille sélectionnée:</strong> ${recommendedSheet.name} (ligne ${recommendedSheet.header_row})
            <br><small style="color: var(--text-secondary)">${recommendedSheet.columns_mapped} colonnes mappées sur ${recommendedSheet.columns_found} trouvées</small>
        </div>
        ${recommendedSheet.mappings.map(m => `
            <div class="mapping-item">
                <span class="excel-header">"${m.excel}"</span>
                <span class="arrow">→</span>
                <span class="db-field">${m.database}</span>
                <span class="method-badge" data-method="${m.method}" title="Méthode: ${methodBadges[m.method] || m.method}">
                    ${methodBadges[m.method] || m.method}
                </span>
                <span class="confidence ${m.confidence < 0.8 ? 'low' : ''}">${Math.round(m.confidence * 100)}%</span>
            </div>
        `).join('')}
    `;

    document.getElementById('btn-confirm-smart-import').style.display = 'inline-block';
}

document.getElementById('btn-confirm-smart-import')?.addEventListener('click', async () => {
    if (!smartImportFile) return;

    const previewEl = document.getElementById('smart-import-preview');
    const resultEl = document.getElementById('smart-import-result');

    previewEl.style.display = 'none';
    resultEl.style.display = 'block';
    resultEl.className = 'import-result';
    resultEl.innerHTML = '<h4>⏳ Traitement initial...</h4><p>Envoi des données vers le SAS de Staging...</p>';

    const formData = new FormData();
    formData.append('file', smartImportFile);

    if (smartImportAnalysis?.recommended_sheet) {
        formData.append('sheet_name', smartImportAnalysis.recommended_sheet);
    }
    
    const targetFournisseur = document.getElementById('smart-fournisseur-select').value;
    if (targetFournisseur) {
        formData.append('fournisseur_id', targetFournisseur);
    }

    try {
        // Step 1: Push to staging
        const res = await fetch('/api/import/v2/session', { method: 'POST', body: formData });
        const data = await res.json();
        
        if (!res.ok) {
            // Show the backend error message (e.g. "Please select a supplier")
            resultEl.className = 'import-result error';
            resultEl.innerHTML = `<h4>⚠️ Action requise</h4><p>${data.detail || 'Erreur inconnue'}</p>`;
            return;
        }
        
        const session_id = data.session_id;
        
        // Hide smart import prompt and reset form
        resultEl.style.display = 'none';
        smartImportFile = null;
        smartImportAnalysis = null;
        fileInputSmart.value = '';
        
        // Step 2: Open Staging Modal
        await openStagingModal(session_id);
    } catch (err) {
        console.error('Smart import error:', err);
        resultEl.className = 'import-result error';
        resultEl.innerHTML = '<h4>❌ Erreur d\'import</h4><p>Impossible d\'importer le fichier.</p>';
    }
});

let currentStagingSession = null;
let currentWizardStep = 1;

async function openStagingModal(session_id) {
    currentStagingSession = session_id;
    currentWizardStep = 1;
    updateWizardUI();
    
    // Fetch session data
    const res = await fetch(`/api/import/sessions/${session_id}`);
    const sessionData = await res.json();
    
    // Populate Step 1: Structure & Stats
    document.getElementById('detected-supplier-badge').textContent = sessionData.detected_fournisseur_nom || 'Inconnu';
    document.getElementById('st-lignes').textContent = sessionData.total_lignes;
    document.getElementById('st-valides').textContent = sessionData.lignes_valides;
    document.getElementById('st-erreurs').textContent = sessionData.lignes_erreurs;
    document.getElementById('st-doublons').textContent = sessionData.doublons_detectes;

    // Mapping Report
    const mappingGrid = document.getElementById('mapping-report-grid');
    if (sessionData.mapping_report) {
        mappingGrid.innerHTML = sessionData.mapping_report.map(m => `
            <div style="background: rgba(255,255,255,0.05); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center;">
                <span style="font-size:0.85em; max-width: 130px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${escapeHtml(m.excel_header)}">${escapeHtml(m.excel_header)}</span>
                <span style="color:var(--text-color-muted);">→</span>
                <span class="badge" style="font-size:0.8em; background:var(--accent-color);">${escapeHtml(m.db_field)}</span>
            </div>
        `).join('');
    } else {
        mappingGrid.innerHTML = '<p>Aucune donnée de mapping.</p>';
    }
    
    // Step 2: Conflicts
    document.getElementById('staging-conflict-count').textContent = sessionData.conflicts.length;
    let confHtml = '';
    for (const c of sessionData.conflicts) {
         confHtml += `<tr>
             <td><strong style="color:var(--danger)">${escapeHtml(c.staging_data.reference)}</strong></td>
             <td style="max-width: 180px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;" title="${escapeHtml(c.staging_data.designation)}">${escapeHtml(c.staging_data.designation)}</td>
             <td>${escapeHtml(c.ex_reference)} (${escapeHtml(c.ex_fournisseur || 'Existant')})</td>
             <td>
                <select class="staging-resolution-sel" data-conflict="${c.conflict_id}" onchange="updateConflictResolution(${c.conflict_id}, this.value)" style="padding:4px; border-radius:4px; max-width: 140px; border: 1px solid var(--border);">
                    <option value="ignore" ${c.resolution == 'ignore' ? 'selected' : ''}>Ignorer</option>
                    <option value="update" ${c.resolution == 'update' ? 'selected' : ''}>Mettre à jour</option>
                    <option value="create_alias" ${c.resolution == 'create_alias' ? 'selected' : ''}>Créer alias lié</option>
                </select>
             </td>
         </tr>`;
    }
    if (!confHtml) confHtml = '<tr><td colspan="4" style="text-align:center;">Aucun conflit ou doublon détecté.</td></tr>';
    document.getElementById('staging-conflicts-tbody').innerHTML = confHtml;

    // Step 3: Categories & Preview
    document.getElementById('staging-cat-count').textContent = (sessionData.nouvelles_categories || []).length;
    let catHtml = '';
    for (const c of (sessionData.nouvelles_categories || [])) {
        catHtml += `<tr><td>${escapeHtml(c.type)}</td><td><span class="badge ${c.type}">${escapeHtml(c.nom)}</span></td><td>${c.parent ? escapeHtml(c.parent) : '-'}</td></tr>`;
    }
    if (!catHtml) catHtml = '<tr><td colspan="3" style="text-align:center;">Aucune nouvelle catégorie.</td></tr>';
    document.getElementById('staging-categories-tbody').innerHTML = catHtml;
    
    document.getElementById('staging-preview-data').textContent = JSON.stringify(sessionData.preview, null, 2);
    
    // Show Modal
    document.getElementById('staging-modal-overlay').style.display = 'flex';
    document.getElementById('staging-modal-overlay').classList.add('active');
}

function updateWizardUI() {
    // Steppers
    document.querySelectorAll('.neon-step').forEach((el, index) => {
        if (index + 1 === currentWizardStep) {
            el.classList.add('active');
        } else {
            el.classList.remove('active');
        }
    });

    // Panes
    document.querySelectorAll('.wizard-pane').forEach((el, index) => {
        el.style.display = (index + 1 === currentWizardStep) ? 'block' : 'none';
        if (index + 1 === currentWizardStep) {
            el.classList.add('active');
        } else {
            el.classList.remove('active');
        }
    });

    // Buttons
    document.getElementById('wiz-btn-prev').style.display = currentWizardStep > 1 ? 'block' : 'none';
    
    if (currentWizardStep === 3) {
        document.getElementById('wiz-btn-next').style.display = 'none';
        document.getElementById('staging-btn-commit').style.display = 'block';
    } else {
        document.getElementById('wiz-btn-next').style.display = 'block';
        document.getElementById('staging-btn-commit').style.display = 'none';
    }
}

document.getElementById('wiz-btn-next')?.addEventListener('click', () => {
    if (currentWizardStep < 3) {
        currentWizardStep++;
        updateWizardUI();
    }
});

document.getElementById('wiz-btn-prev')?.addEventListener('click', () => {
    if (currentWizardStep > 1) {
        currentWizardStep--;
        updateWizardUI();
    }
});

async function updateConflictResolution(conflictId, resolutionValue) {
    if (!currentStagingSession) return;
    try {
        await api(`/api/import/sessions/${currentStagingSession}/conflicts/${conflictId}`, {
            method: 'POST',
            body: JSON.stringify({ resolution: resolutionValue })
        });
    } catch(err) {
        showToast('Erreur de mise à jour du conflit', 'error');
    }
}

document.getElementById('staging-btn-commit')?.addEventListener('click', async () => {
    if (!currentStagingSession) return;
    try {
        document.getElementById('staging-btn-commit').textContent = '⏳ Import en cours...';
        document.getElementById('staging-btn-commit').disabled = true;
        
        const res = await api(`/api/import/sessions/${currentStagingSession}/commit`, { method: 'POST' });
        
        showToast(`${res.imported} produits insérés, ${res.ignored} ignorés, ${res.updated} mis à jour.`, 'success');
        
        // Close modal
        document.getElementById('staging-modal-overlay').classList.remove('active');
        document.getElementById('staging-modal-overlay').style.display = 'none';
        
        // Refresh UI
        loadTree();
        loadDashboard();
        loadFournisseurs();
    } catch(err) {
        showToast('Erreur lors du commit.', 'error');
    } finally {
        currentStagingSession = null;
        document.getElementById('staging-btn-commit').textContent = '✅ Confirmer & Importer';
        document.getElementById('staging-btn-commit').disabled = false;
    }
});

document.getElementById('staging-btn-cancel')?.addEventListener('click', () => {
    document.getElementById('staging-modal-overlay').classList.remove('active');
    document.getElementById('staging-modal-overlay').style.display = 'none';
    currentStagingSession = null;
});

document.getElementById('staging-modal-close')?.addEventListener('click', () => {
    document.getElementById('staging-modal-overlay').classList.remove('active');
    currentStagingSession = null;
});

document.getElementById('btn-cancel-smart-import')?.addEventListener('click', () => {
    smartImportFile = null;
    smartImportAnalysis = null;
    document.getElementById('smart-import-preview').style.display = 'none';
    document.getElementById('smart-import-result').style.display = 'none';
});

// ═══════════════════════════════════════════════════════════════════════
// MODAL
// ═══════════════════════════════════════════════════════════════════════

function openModal() {
    document.getElementById('modal-overlay').classList.add('active');
}

function closeModal() {
    document.getElementById('modal-overlay').classList.remove('active');
    document.getElementById('modal').classList.remove('modal-large');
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
// SIDEBAR TOGGLE
// ═══════════════════════════════════════════════════════════════════════

function initSidebarToggle() {
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('sidebar-toggle-btn');

    if (toggleBtn && sidebar) {
        toggleBtn.addEventListener('click', () => {
            sidebar.classList.toggle('collapsed');
            const isCollapsed = sidebar.classList.contains('collapsed');
            toggleBtn.textContent = isCollapsed ? '▶' : '◀';
            toggleBtn.title = isCollapsed ? 'Agrandir le menu' : 'Réduire le menu';
        });
    }
}

// ═══════════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════════

async function init() {
    initSidebarToggle();
    await loadTree();
    await loadDashboard();
    await loadFournisseurs();
    await loadQuickCategoryFilters();
}

// ═══════════════════════════════════════════════════════════════════════
// THEME MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════

const ThemeManager = {
    defaults: { theme: 'purple', font: 'inter' },

    init() {
        const saved = localStorage.getItem('theme-settings');
        const settings = saved ? JSON.parse(saved) : this.defaults;

        this.applyTheme(settings.theme);
        this.applyFont(settings.font);
        this.updateUI(settings.theme, settings.font);
        this.bindEvents();
    },

    applyTheme(theme) {
        document.documentElement.removeAttribute('data-theme');
        if (theme && theme !== 'purple') {
            document.documentElement.setAttribute('data-theme', theme);
        }
    },

    applyFont(font) {
        document.documentElement.removeAttribute('data-font');
        if (font && font !== 'inter') {
            document.documentElement.setAttribute('data-font', font);
        }
    },

    updateUI(theme, font) {
        document.querySelectorAll('[data-theme]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.theme === theme);
        });
        document.querySelectorAll('[data-font]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.font === font);
        });
    },

    save(theme, font) {
        localStorage.setItem('theme-settings', JSON.stringify({ theme, font }));
    },

    togglePanel() {
        const panel = document.getElementById('theme-settings-panel');
        panel.classList.toggle('active');
    },

    bindEvents() {
        // Toggle button
        document.getElementById('theme-toggle-btn')?.addEventListener('click', () => this.togglePanel());

        // Close button
        document.getElementById('theme-settings-close')?.addEventListener('click', () => {
            document.getElementById('theme-settings-panel').classList.remove('active');
        });

        // Theme buttons
        document.querySelectorAll('[data-theme]').forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.dataset.theme;
                const currentFont = localStorage.getItem('theme-settings')
                    ? JSON.parse(localStorage.getItem('theme-settings')).font
                    : this.defaults.font;

                this.save(theme, currentFont);
                this.applyTheme(theme);
                this.updateUI(theme, currentFont);
            });
        });

        // Font buttons
        document.querySelectorAll('[data-font]').forEach(btn => {
            btn.addEventListener('click', () => {
                const font = btn.dataset.font;
                const currentTheme = localStorage.getItem('theme-settings')
                    ? JSON.parse(localStorage.getItem('theme-settings')).theme
                    : this.defaults.theme;

                this.save(currentTheme, font);
                this.applyFont(font);
                this.updateUI(currentTheme, font);
            });
        });

        // Close panel when clicking outside
        document.addEventListener('click', (e) => {
            const panel = document.getElementById('theme-settings-panel');
            const toggle = document.getElementById('theme-toggle-btn');
            if (panel && !panel.contains(e.target) && !toggle.contains(e.target)) {
                panel.classList.remove('active');
            }
        });
    }
};

// Initialize theme manager
ThemeManager.init();

// Start the app
init();
