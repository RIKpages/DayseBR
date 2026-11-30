const SUPABASE_URL = 'https://finmivasfcnnjntfaeei.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpbm1pdmFzZmNubmpudGZhZWVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIwNzY2MTIsImV4cCI6MjEwNzY1MjYxMn0.0IURfOPO9ExLv4D2VM03ENyPIBzG2iy9xEyE1gtlFd0';
const WHATSAPP_LOJA = '5531991096423'; // Número atual da loja; pode ser alterado pelo painel administrativo.
const ADMIN_EMAIL = 'kazin1324@gmail.com';
const CACHE_PRODUTOS_KEY = 'florenza_vitrine_cache_v4';

let _supabase = null;
try {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
        _supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
    }
} catch (e) {
    console.warn('SDK Supabase indisponível, usando REST direto:', e);
}

let listaProdutosGlobal = [];
let produtosVisiveis = [];
let indiceAtivo = 0;
let tamanhoRapidoSelecionado = 'P (14/15)';
let produtoSelecionadoCompra = null;
let carrinho = [];
let totalVendasConcluidas = 0;
let receitaTotalAcumulada = 0;
let usuarioAdmin = false;
let preloaderEncerrado = false;
let heroMediaRequestId = 0;

function formatarBRL(valor) {
    const num = Number(valor) || 0;
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function setModalDisplay(id, estado) {
    const el = document.getElementById(id);
    if (el) el.style.display = estado;
}

function esconderLogoCarregamento() {
    if (preloaderEncerrado) return;
    preloaderEncerrado = true;
    const preloader = document.getElementById('preloaderFlorenza');
    if (preloader) preloader.classList.add('is-hidden');
}

function getStorageSafe(chave) {
    try {
        return localStorage.getItem(chave);
    } catch (e) {
        return null;
    }
}

function setStorageSafe(chave, valor) {
    try {
        localStorage.setItem(chave, valor);
    } catch (e) {}
}

function lerCacheVitrine() {
    try {
        const raw = sessionStorage.getItem(CACHE_PRODUTOS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
        return null;
    }
}

function salvarCacheVitrine(produtos) {
    try {
        sessionStorage.setItem(CACHE_PRODUTOS_KEY, JSON.stringify(produtos));
    } catch (e) {}
}

async function buscarProdutosRapido(timeoutMs = 8000) {
    // Não solicitar colunas opcionais pelo nome: modelo_3d_url e carrinho_count
    // podem não existir no schema atual. select=* retorna somente as colunas reais.
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const endpoint = `${SUPABASE_URL}/rest/v1/tarefas?select=*&order=id.desc`;

    try {
        const res = await fetch(endpoint, {
            method: 'GET',
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
                Accept: 'application/json'
            },
            signal: controller.signal,
            cache: 'no-store'
        });
        const body = await res.text();
        if (!res.ok) {
            let detail = body;
            try {
                const parsed = JSON.parse(body);
                detail = parsed.message || parsed.details || parsed.hint || parsed.code || body;
            } catch (_) {}
            throw new Error(`Supabase HTTP ${res.status}: ${detail}`);
        }
        let rows;
        try { rows = body ? JSON.parse(body) : []; }
        catch (_) { throw new Error('A resposta do catálogo não é um JSON válido.'); }
        if (!Array.isArray(rows)) throw new Error('O catálogo retornou um formato inesperado.');
        return rows;
    } catch (err) {
        if (err && err.name === 'AbortError') {
            throw new Error(`Tempo esgotado ao consultar o catálogo após ${timeoutMs} ms.`);
        }
        throw err;
    } finally {
        window.clearTimeout(timer);
    }
}


// Movimento editorial sutil: parallax leve no destaque e brilho flutuante.
// Respeita a preferência de movimento reduzido e não depende de WebGL/GSAP.
function iniciarMovimentoFlorenza() {
    const stage = document.getElementById('showcaseModeloAtivo');
    const media = document.querySelector('.model-hero-media');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobileOrCoarse = window.matchMedia && window.matchMedia('(max-width: 820px), (pointer: coarse)').matches;
    if (!stage || !media || reduced || mobileOrCoarse) return;

    let raf = 0;
    let targetX = 0, targetY = 0, currentX = 0, currentY = 0;
    stage.addEventListener('pointermove', (event) => {
        const rect = stage.getBoundingClientRect();
        targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 5;
        targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 5;
        if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    stage.addEventListener('pointerleave', () => {
        targetX = 0; targetY = 0;
        if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    function tick() {
        currentX += (targetX - currentX) * 0.09;
        currentY += (targetY - currentY) * 0.09;
        media.style.setProperty('--tilt-x', `${currentX}deg`);
        media.style.setProperty('--tilt-y', `${-currentY}deg`);
        if (Math.abs(targetX-currentX) > 0.02 || Math.abs(targetY-currentY) > 0.02) {
            raf = requestAnimationFrame(tick);
        } else {
            raf = 0;
        }
    }
}

function animarTrocaDeProduto() {
    const stage = document.getElementById('showcaseModeloAtivo');
    if (!stage || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    stage.classList.remove('product-switching', 'product-revealing');
    void stage.offsetWidth;
    stage.classList.add('product-switching');
    window.setTimeout(() => {
        stage.classList.remove('product-switching');
        stage.classList.add('product-revealing');
        window.setTimeout(() => stage.classList.remove('product-revealing'), 680);
    }, 220);
}

// --- Inicialização com Logo de Carregamento ---
function init() {
    // Garantia de segurança: fecha a logo de carregamento no máximo em 1.5s mesmo em rede lenta
    const fallbackLogoTimer = setTimeout(esconderLogoCarregamento, 1500);

    const emCache = lerCacheVitrine();
    if (emCache && emCache.length) {
        listaProdutosGlobal = emCache;
        produtosVisiveis = [...emCache];
        indiceAtivo = 0;
        renderTrilho(produtosVisiveis);
        clearTimeout(fallbackLogoTimer);
        setTimeout(esconderLogoCarregamento, 450);
    } else {
        const trilho = document.getElementById('trilhoProdutos');
        if (trilho) {
            trilho.innerHTML = '<p style="color: var(--text-muted); margin: 0 auto;">Carregando vitrine...</p>';
        }
    }

    iniciarMovimentoFlorenza();
    Promise.resolve(verificarSessao()).catch((err) => {
        console.warn('[Florenza] Não foi possível verificar a sessão administrativa.', err);
        renderHeader(null);
    });
    carregarProdutos(Boolean(emCache && emCache.length)).catch((err) => {
        console.warn('[Florenza] Catálogo indisponível.', err);
    }).finally(() => {
        clearTimeout(fallbackLogoTimer);
        setTimeout(esconderLogoCarregamento, 350);
    });

    const clienteLogado = getStorageSafe('florenza_cliente_email');
    if (!clienteLogado) {
        setTimeout(() => setModalDisplay('modalCliente', 'flex'), 1600);
    }
}

// --- Barra de Pesquisa com Lupa + Expansão no Topo ---
function abrirBuscaTopo() {
    const navbar = document.getElementById('navbar');
    const input = document.getElementById('inputBusca');
    if (navbar) navbar.classList.add('search-active');
    if (input) input.focus();
}

function fecharBuscaTopo() {
    const navbar = document.getElementById('navbar');
    const input = document.getElementById('inputBusca');
    if (navbar) navbar.classList.remove('search-active');
    if (input) {
        input.value = '';
        filtrarProdutos();
    }
}

// --- Cliente & Ofertas ---
function fecharModalCliente() {
    setModalDisplay('modalCliente', 'none');
    setStorageSafe('florenza_cliente_email', 'visitante@florenza.com');
}

async function salvarIdentificacaoCliente() {
    const input = document.getElementById('emailClienteInput');
    const aceita = document.getElementById('aceitaOfertas');
    if (!input) return;

    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        alert('Por favor, informe um e-mail válido.');
        return;
    }

    setModalDisplay('modalCliente', 'none');
    setStorageSafe('florenza_cliente_email', email);

    if (aceita && aceita.checked) {
        fetch(`${SUPABASE_URL}/rest/v1/leads`, {
            method: 'POST',
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal'
            },
            body: JSON.stringify([{ email }])
        }).catch(() => {});
    }
}

// --- Admin ---
async function verificarSessao() {
    if (!_supabase) { usuarioAdmin = false; renderHeader(null); return; }
    try {
        const { data, error } = await _supabase.auth.getSession();
        if (error) throw error;
        const session = data?.session || null;
        const email = String(session?.user?.email || '').trim().toLowerCase();
        if (session && email !== ADMIN_EMAIL.toLowerCase()) { await _supabase.auth.signOut(); usuarioAdmin = false; renderHeader(null); return; }
        usuarioAdmin = !!session; renderHeader(session);
    } catch (e) { console.warn('[Florenza] Falha ao validar sessão admin.', e); usuarioAdmin = false; renderHeader(null); }
}

async function obterHeadersAdmin(extra = {}) {
    if (!_supabase) throw new Error('Autenticação indisponível. Atualize a página e tente novamente.');
    const { data, error } = await _supabase.auth.getSession();
    if (error) throw error;
    const session = data?.session;
    const email = String(session?.user?.email || '').trim().toLowerCase();
    if (!session?.access_token || email !== ADMIN_EMAIL.toLowerCase()) { usuarioAdmin = false; renderHeader(null); throw new Error('Acesso administrativo não autorizado. Entre com a conta administrativa correta.'); }
    return { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, ...extra };
}

function renderHeader(session) {
    const statusDiv = document.getElementById('statusLogin');
    const formLoginView = document.getElementById('formLoginView');
    const formCadastroView = document.getElementById('formCadastroView');
    if (!statusDiv || !formLoginView || !formCadastroView) return;

    if (session) {
        statusDiv.innerHTML = `<button type="button" onclick="abrirModalAdmin()" class="btn btn-dark">Painel Admin</button>`;
        formLoginView.style.display = 'none';
        formCadastroView.style.display = 'block';
        atualizarDashboardVendas();
        const waInput = document.getElementById('adminWhatsappLoja');
        if (waInput) waInput.value = getStorageSafe('florenza_whatsapp_loja') || WHATSAPP_LOJA;
        renderizarListaAdmin();
        preencherSeletorMidias();
    } else {
        statusDiv.innerHTML = `<button type="button" onclick="abrirModalAdmin()" class="btn btn-outline">Admin</button>`;
        formLoginView.style.display = 'block';
        formCadastroView.style.display = 'none';
    }
}

function abrirModalAdmin() { setModalDisplay('modalAdmin', 'flex'); }
function fecharModalAdmin() { setModalDisplay('modalAdmin', 'none'); }
function abrirCarrinho() { setModalDisplay('modalCarrinho', 'flex'); renderizarCarrinho(); }
function fecharCarrinho() { setModalDisplay('modalCarrinho', 'none'); }

async function fazerLogin() {
    if (!_supabase) {
        alert('Cliente de autenticação ainda carregando, tente novamente em 1 segundo.');
        return;
    }
    const email = document.getElementById('emailLogin')?.value.trim();
    const password = document.getElementById('senhaLogin')?.value;
    if (!email || !password) {
        alert('Preencha e-mail e senha.');
        return;
    }

    if (email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) { alert('Esta conta não tem autorização para acessar o painel administrativo.'); return; }
    const { data, error } = await _supabase.auth.signInWithPassword({ email, password });
    if (error) alert('Erro ao entrar: ' + error.message);
    else { usuarioAdmin = true; renderHeader(data.session); fecharModalAdmin(); }
}

async function fazerLogout() {
    if (_supabase) await _supabase.auth.signOut().catch(() => {});
    usuarioAdmin = false;
    renderHeader(null);
    fecharModalAdmin();
}

// --- Carregamento & Apresentação do Modelo ---
async function carregarProdutos(jaTemCache = false) {
    const trilho = document.getElementById('trilhoProdutos');
    if (!trilho) return;

    try {
        const data = await buscarProdutosRapido(5000);
        const lista = Array.isArray(data) ? data : [];
        // Uma resposta vazia não apaga um cache anterior válido (ex.: leitura pública
        // temporariamente sem linhas por configuração de acesso no Supabase).
        if (!lista.length && jaTemCache && listaProdutosGlobal.length) {
            renderTrilho(produtosVisiveis);
            return;
        }
        listaProdutosGlobal = lista;
        salvarCacheVitrine(lista);

        const termo = (document.getElementById('inputBusca')?.value || '').toLowerCase().trim();
        produtosVisiveis = termo
            ? lista.filter((p) => p.texto && p.texto.toLowerCase().includes(termo))
            : [...lista];

        if (indiceAtivo >= produtosVisiveis.length) indiceAtivo = 0;

        const totalAdminEl = document.getElementById('totalProdutosAdmin');
        if (totalAdminEl) totalAdminEl.textContent = `${listaProdutosGlobal.length} peças`;

        renderTrilho(produtosVisiveis);
        if (usuarioAdmin) renderizarListaAdmin();
    } catch (err) {
        if (!jaTemCache) {
            trilho.innerHTML = `
                <div style="text-align:center; margin: 0 auto; padding: 12px;">
                    <p style="color: var(--accent-red); margin-bottom: 8px;">Não foi possível conectar à vitrine neste momento.</p>
                    <small style="display:block;color:var(--text-muted);margin-bottom:10px;">A apresentação da Florenza continua disponível. Tente atualizar as peças em instantes.</small>
                    <button type="button" class="btn btn-dark btn-sm" onclick="carregarProdutos(false)">Tentar novamente</button>
                </div>
            `;
        }
    }
}

function renderTrilho(produtos) {
    const trilho = document.getElementById('trilhoProdutos');
    if (!trilho) return;

    trilho.innerHTML = '';

    if (!produtos.length) {
        trilho.innerHTML = '<p style="color: var(--text-muted); margin: 0 auto;">Nenhuma peça encontrada.</p>';
        return;
    }

    if (indiceAtivo >= produtos.length) indiceAtivo = 0;

    const fragment = document.createDocumentFragment();

    produtos.forEach((p, idx) => {
        const nome = p.texto || 'Acessório Florenza';
        const precoNum = parseFloat(p.preco) || 0;
        const precoStr = p.preco ? formatarBRL(precoNum) : 'Sob consulta';
        const imagem = p.imagem || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=600';
        const temTamanho = p.anel_pulseira_ativo === true;

        const item = document.createElement('article');
        item.className = `rail-item ${idx === indiceAtivo ? 'is-active' : ''}`;
        item.onclick = () => selecionarIndiceTrilho(idx);

        const imgWrap = document.createElement('div');
        imgWrap.className = 'rail-img-wrap';

        if (p.preco_antigo) {
            const badge = document.createElement('span');
            badge.className = 'promo-badge-tag';
            badge.textContent = 'OFERTA';
            imgWrap.appendChild(badge);
        }

        if (temTamanho) {
            const tamTag = document.createElement('span');
            tamTag.className = 'size-tag-mini';
            tamTag.textContent = 'Anel/Pulseira';
            imgWrap.appendChild(tamTag);
        }

        const img = document.createElement('img');
        img.src = imagem;
        img.alt = nome;
        img.decoding = 'async';
        img.loading = idx < 4 ? 'eager' : 'lazy';
        img.onerror = () => {
            img.onerror = null;
            img.classList.add('rail-img-unavailable');
            img.src = 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=600';
            img.alt = `Imagem ilustrativa: ${nome}`;
        };
        imgWrap.appendChild(img);

        const meta = document.createElement('div');
        meta.className = 'rail-item-meta';

        const spanNome = document.createElement('span');
        spanNome.className = 'rail-item-name';
        spanNome.textContent = nome;

        const spanPreco = document.createElement('span');
        spanPreco.className = 'rail-item-price';
        spanPreco.textContent = precoStr;

        meta.appendChild(spanNome);
        meta.appendChild(spanPreco);

        item.appendChild(imgWrap);
        item.appendChild(meta);
        fragment.appendChild(item);
    });

    trilho.appendChild(fragment);

    // Complementa as miniaturas do trilho com as fotos da tabela de mídias.
    // Isso evita depender apenas de produtos.imagem, que em alguns cadastros
    // pode conter a imagem genérica de demonstração.
    const railRenderId = (window.__florenzaRailRenderId || 0) + 1;
    window.__florenzaRailRenderId = railRenderId;
    const ids = produtos.map(p => p.id).filter(id => id !== undefined && id !== null);
    if (ids.length) {
        const idsQuery = ids.map(id => String(id)).join(',');
        fetch(`${SUPABASE_URL}/rest/v1/produto_midias?produto_id=in.(${idsQuery})&ativo=eq.true&select=produto_id,tipo,url,thumbnail_url,ordem&order=ordem.asc`, {
            headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Accept: 'application/json' },
            cache: 'no-store'
        }).then(response => {
            if (!response.ok) throw new Error(`Mídias do trilho HTTP ${response.status}`);
            return response.json();
        }).then(rows => {
            if (window.__florenzaRailRenderId !== railRenderId) return;
            const porProduto = new Map();
            rows.forEach(midia => {
                if (midia.tipo !== 'imagem' || !midia.url) return;
                const url = midia.thumbnail_url || midia.url;
                if (/\.gif(?:$|[?#])/i.test(url)) return;
                if (!porProduto.has(String(midia.produto_id))) porProduto.set(String(midia.produto_id), url);
            });
            produtos.forEach((produto, idx) => {
                const url = porProduto.get(String(produto.id));
                if (!url) return;
                const imagemEl = trilho.querySelectorAll('.rail-item .rail-img-wrap img')[idx];
                if (!imagemEl) return;
                imagemEl.onerror = () => {
                    imagemEl.onerror = null;
                    imagemEl.src = produto.imagem || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=600';
                };
                imagemEl.src = url;
            });
        }).catch(error => console.warn('Não foi possível atualizar as fotos do trilho:', error));
    }

    atualizarApresentacaoModelo(produtos[indiceAtivo]);
    centralizarItemAtivo();
}

function selecionarIndiceTrilho(novoIndice) {
    if (!produtosVisiveis.length) return;
    animarTrocaDeProduto();
    indiceAtivo = (novoIndice + produtosVisiveis.length) % produtosVisiveis.length;

    const itens = document.querySelectorAll('.rail-item');
    itens.forEach((el, i) => {
        el.classList.toggle('is-active', i === indiceAtivo);
    });

    atualizarApresentacaoModelo(produtosVisiveis[indiceAtivo]);
    centralizarItemAtivo();
}

function moverTrilho(passo) {
    selecionarIndiceTrilho(indiceAtivo + passo);
}

function centralizarItemAtivo() {
    const trilho = document.getElementById('trilhoProdutos');
    const ativoEl = trilho?.querySelector('.rail-item.is-active');
    if (!trilho || !ativoEl) return;

    const targetScroll = ativoEl.offsetLeft - (trilho.clientWidth - ativoEl.clientWidth) / 2;
    trilho.scrollLeft = Math.max(0, targetScroll);
}

function atualizarApresentacaoModelo(produto) {
    if (!produto) return;

    const precoNum = parseFloat(produto.preco) || 0;
    const precoAntigoNum = produto.preco_antigo ? parseFloat(produto.preco_antigo) : null;
    const imagemFallback = 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=800';
    const requestId = ++heroMediaRequestId;

    const heroImg = document.getElementById('heroModeloImg');
    const heroGif = document.getElementById('heroModeloGif');
    const heroVideo = document.getElementById('heroModeloVideo');
    const heroVideoEmpty = document.getElementById('heroModeloVideoEmpty');
    const hero3DWrap = document.getElementById('heroModelo3DWrap');
    const heroToggle3D = document.getElementById('heroModeloToggle3D');
    const tituloEl = document.getElementById('heroModeloTitulo');
    const precoEl = document.getElementById('heroModeloPreco');
    const antigoEl = document.getElementById('heroModeloPrecoAntigo');
    const likesEl = document.getElementById('focoLikes');
    const sizesBox = document.getElementById('focoTamanhosRapidos');
    const btnCurtir = document.getElementById('btnCurtirAtivo');
    const btnComprar = document.getElementById('btnAbrirCompraAtivo');

    // A vitrine principal usa o GIF do cadastro de mídias, sem alterar a galeria
    // da tela de compra (onde foto e modelo 3D continuam independentes).
    if (hero3DWrap) { hero3DWrap.replaceChildren(); hero3DWrap.style.display = 'none'; }
    if (heroImg) heroImg.hidden = true;
    if (heroToggle3D) heroToggle3D.style.display = 'none';
    if (heroGif) {
        heroGif.hidden = true;
        heroGif.removeAttribute('src');
        heroGif.alt = `Animação de apresentação: ${produto.texto || 'produto Florenza'}`;
    }
    if (heroVideo) {
        heroVideo.pause();
        heroVideo.removeAttribute('src');
        heroVideo.load();
        heroVideo.hidden = true;
    }
    if (heroVideoEmpty) heroVideoEmpty.hidden = false;

    (async () => {
        try {
            const endpoint = `${SUPABASE_URL}/rest/v1/produto_midias?produto_id=eq.${encodeURIComponent(produto.id)}&ativo=eq.true&select=url,tipo,capa,ordem&order=capa.desc,ordem.asc`;
            const response = await fetch(endpoint, {
                headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Accept: 'application/json' },
                cache: 'no-store'
            });
            if (!response.ok) throw new Error(`Mídias HTTP ${response.status}`);
            const rows = await response.json();
            if (requestId !== heroMediaRequestId) return;

            // Reconhece GIF pelo endereço, independentemente do campo "tipo"
            // (no cadastro atual ele está classificado como imagem).
            const gif = rows.find(item => item.url && /\.gif(?:$|[?#])/i.test(item.url));
            const video = rows.find(item => item.tipo === 'video' && item.url);

            if (gif && heroGif) {
                heroGif.onload = () => {
                    if (requestId !== heroMediaRequestId) return;
                    heroGif.hidden = false;
                    if (heroVideoEmpty) heroVideoEmpty.hidden = true;
                };
                heroGif.onerror = () => {
                    if (requestId !== heroMediaRequestId) return;
                    heroGif.hidden = true;
                    if (heroVideoEmpty) heroVideoEmpty.hidden = false;
                    console.error('Falha ao carregar o GIF da apresentação:', gif.url);
                };
                heroGif.src = gif.url;
            } else if (video && heroVideo) {
                heroVideo.src = video.url;
                heroVideo.muted = true;
                heroVideo.defaultMuted = true;
                heroVideo.loop = true;
                heroVideo.autoplay = true;
                heroVideo.playsInline = true;
                heroVideo.controls = false;
                heroVideo.hidden = false;
                if (heroVideoEmpty) heroVideoEmpty.hidden = true;
                heroVideo.load();
                const playAttempt = heroVideo.play();
                if (playAttempt?.catch) playAttempt.catch(error => console.info('Reprodução automática aguardando interação:', error));
            }
        } catch (error) {
            console.error('Não foi possível carregar a animação da vitrine:', error);
        }
    })();

    if (tituloEl) {
        const nome = produto.texto || 'Acessório Florenza';
        tituloEl.textContent = nome;
    }
    if (precoEl) precoEl.textContent = produto.preco ? formatarBRL(precoNum) : 'Sob consulta';
    if (antigoEl) {
        if (precoAntigoNum) {
            antigoEl.textContent = formatarBRL(precoAntigoNum);
            antigoEl.style.display = 'inline';
        } else {
            antigoEl.style.display = 'none';
        }
    }
    if (likesEl) likesEl.textContent = produto.likes || 0;

    if (sizesBox) {
        if (produto.anel_pulseira_ativo === true) {
            const opcoes = ['P (14/15)', 'M (16/17)', 'G (18/20)', 'Ajustável'];
            sizesBox.style.display = 'flex';
            sizesBox.innerHTML = opcoes.map((tam) => `
                <button type="button" class="focus-size-pill ${tam === tamanhoRapidoSelecionado ? 'active' : ''}" onclick="escolherTamanhoRapido('${tam}')">${tam}</button>
            `).join('');
        } else {
            sizesBox.style.display = 'none';
            sizesBox.innerHTML = '';
        }
    }

    if (btnCurtir) btnCurtir.onclick = () => darLike(produto.id);
    if (btnComprar) btnComprar.onclick = () => abrirTelaCompra(produto.id);
}

function alternarHeroModelo(modo) {
    const produto = produtosVisiveis[indiceAtivo];
    const heroImg = document.getElementById('heroModeloImg');
    const hero3DWrap = document.getElementById('heroModelo3DWrap');
    if (!produto || !heroImg || !hero3DWrap) return;

    if (modo === '3d' && produto.modelo_3d_url) {
        heroImg.style.display = 'none';
        hero3DWrap.style.display = 'block';
        if (!hero3DWrap.querySelector('iframe')) {
            const iframe = document.createElement('iframe');
            iframe.src = produto.modelo_3d_url;
            iframe.allow = 'autoplay; fullscreen; xr-spatial-tracking';
            hero3DWrap.appendChild(iframe);
        }
    } else {
        hero3DWrap.style.display = 'none';
        heroImg.style.display = 'block';
    }
}

function escolherTamanhoRapido(tam) {
    tamanhoRapidoSelecionado = tam;
    atualizarApresentacaoModelo(produtosVisiveis[indiceAtivo]);
}

function filtrarProdutos() {
    const termo = (document.getElementById('inputBusca')?.value || '').toLowerCase().trim();
    produtosVisiveis = listaProdutosGlobal.filter((p) => p.texto && p.texto.toLowerCase().includes(termo));
    indiceAtivo = 0;
    renderTrilho(produtosVisiveis);
}

async function darLike(id) {
    const produto = listaProdutosGlobal.find((p) => p.id === id);
    if (!produto) return;

    const novosLikes = (produto.likes || 0) + 1;
    produto.likes = novosLikes;

    const focoLikesEl = document.getElementById('focoLikes');
    if (focoLikesEl && produtosVisiveis[indiceAtivo]?.id === id) {
        focoLikesEl.textContent = novosLikes;
    }

    // Likes ficam locais até existir um fluxo público protegido contra abuso.
}

// --- Tela de Personalização & Compra ---
async function carregarGaleriaPublica(produto) {
    const thumbs = document.getElementById('compraGaleriaMiniaturas');
    const stage = document.getElementById('compraMediaStage');
    if (!thumbs || !produto) return;
    thumbs.replaceChildren();
    try {
        const url = `${SUPABASE_URL}/rest/v1/produto_midias?produto_id=eq.${encodeURIComponent(produto.id)}&ativo=eq.true&select=id,tipo,url,thumbnail_url,capa,ordem&order=capa.desc,ordem.asc`;
        const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
        if (!res.ok) throw new Error(`Galeria HTTP ${res.status}: ${await res.text()}`);
        const midias = await res.json();
        midias.forEach((midia) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'purchase-gallery-thumb';
            button.setAttribute('aria-label', midia.tipo === 'imagem' ? 'Ver foto do produto' : midia.tipo === 'video' ? 'Reproduzir vídeo do produto' : 'Abrir modelo 3D');
            if (midia.tipo === 'imagem') {
                const thumb = document.createElement('img');
                thumb.src = midia.thumbnail_url || midia.url;
                thumb.alt = '';
                thumb.loading = 'lazy';
                button.appendChild(thumb);
            } else {
                const icon = document.createElement('span');
                icon.textContent = midia.tipo === 'video' ? '▶ Vídeo' : '◇ 3D';
                button.appendChild(icon);
            }
            button.addEventListener('click', () => mostrarMidiaCompra(midia, produto));
            thumbs.appendChild(button);
        });

        // A mídia marcada como capa é a principal, inclusive quando for um modelo 3D.
        // Só recorre à imagem quando não houver nenhuma capa definida.
        const principal = midias.find(m => m.capa)
            || midias.find(m => m.tipo === 'modelo_3d')
            || midias.find(m => m.tipo === 'imagem')
            || midias[0];
        if (principal) mostrarMidiaCompra(principal, produto);
        else if (stage) {
            const img = document.getElementById('compraImagem');
            if (img && produto.imagem) mostrarMidiaCompra({ tipo: 'imagem', url: produto.imagem }, produto);
        }
    } catch (err) {
        console.error('Erro ao carregar galeria pública:', err);
        // Mesmo se a consulta da galeria falhar, mantém a foto cadastrada no produto visível.
        const img = document.getElementById('compraImagem');
        if (img && produto.imagem) mostrarMidiaCompra({ tipo: 'imagem', url: produto.imagem }, produto);
    }
}

function mostrarMidiaCompra(midia, produto) {
    const img = document.getElementById('compraImagem');
    const embed = document.getElementById('containerGetLayers');
    if (!img || !embed || !midia) return;
    embed.replaceChildren();
    embed.style.display = 'none';
    img.onerror = () => {
        console.error('Não foi possível carregar a imagem principal:', img.src);
        img.alt = 'Não foi possível carregar a foto deste produto';
        img.style.setProperty('display', 'block', 'important');
        img.style.setProperty('visibility', 'visible', 'important');
        img.style.setProperty('opacity', '1', 'important');
    };
    img.onload = () => {
        img.style.setProperty('display', 'block', 'important');
        img.style.setProperty('visibility', 'visible', 'important');
        img.style.setProperty('opacity', '1', 'important');
    };
    img.style.removeProperty('display');
    img.style.setProperty('width', '100%', 'important');
    img.style.setProperty('height', '100%', 'important');
    img.style.setProperty('object-fit', 'contain', 'important');
    img.style.setProperty('visibility', 'visible', 'important');
    img.style.setProperty('opacity', '1', 'important');

    if (midia.tipo === 'imagem') {
        img.src = midia.url;
        img.alt = produto.texto || 'Foto do produto Florenza';
        img.style.setProperty('display', 'block', 'important');
        return;
    }
    img.style.setProperty('display', 'none', 'important');
    if (midia.tipo === 'video') {
        const video = document.createElement('video');
        video.src = midia.url;
        video.controls = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.setAttribute('aria-label', 'Vídeo do produto');
        embed.appendChild(video);
        embed.style.display = 'block';
        return;
    }
    let modelUrl;
    try { modelUrl = new URL(midia.url); } catch (_) { return; }
    if (modelUrl.protocol !== 'https:') return;
    if (/\.(glb|gltf)(?:$|\?)/i.test(modelUrl.href)) {
        const viewer = document.createElement('model-viewer');
        viewer.setAttribute('src', modelUrl.href);
        viewer.setAttribute('alt', produto.texto || 'Modelo 3D do produto');
        viewer.setAttribute('camera-controls', '');
        viewer.setAttribute('auto-rotate', '');
        viewer.setAttribute('ar', '');
        viewer.style.width = '100%';
        viewer.style.height = '100%';
        embed.appendChild(viewer);
    } else {
        const iframe = document.createElement('iframe');
        iframe.src = modelUrl.href;
        iframe.title = 'Visualização 3D do produto';
        iframe.loading = 'lazy';
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        iframe.allow = 'autoplay; fullscreen; xr-spatial-tracking';
        embed.appendChild(iframe);
    }
    embed.style.display = 'block';
}

function abrirTelaCompra(id) {
    const produto = listaProdutosGlobal.find((p) => p.id === id);
    if (!produto) return;

    produtoSelecionadoCompra = produto;
    const precoNum = parseFloat(produto.preco) || 0;
    const precoAntigoNum = produto.preco_antigo ? parseFloat(produto.preco_antigo) : null;

    const imgEl = document.getElementById('compraImagem');
    const tituloEl = document.getElementById('compraTitulo');
    const precoEl = document.getElementById('compraPreco');
    const antigoEl = document.getElementById('compraPrecoAntigo');
    const blocoTamanho = document.getElementById('blocoTamanhoAnelPulseira');
    const controles3D = document.getElementById('controlesModelo3D');
    const container3D = document.getElementById('containerGetLayers');

    if (container3D) {
        container3D.innerHTML = '';
        container3D.style.display = 'none';
    }
    if (imgEl) {
        imgEl.src = produto.imagem || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=700';
        imgEl.style.display = 'block';
    }
    if (controles3D) {
        controles3D.style.display = produto.modelo_3d_url ? 'flex' : 'none';
    }
    carregarGaleriaPublica(produto);

    if (tituloEl) tituloEl.textContent = produto.texto || 'Acessório Florenza';
    if (precoEl) precoEl.textContent = produto.preco ? formatarBRL(precoNum) : 'Sob consulta';

    if (antigoEl) {
        if (precoAntigoNum) {
            antigoEl.textContent = formatarBRL(precoAntigoNum);
            antigoEl.style.display = 'inline';
        } else {
            antigoEl.style.display = 'none';
        }
    }

    if (blocoTamanho) {
        blocoTamanho.style.display = produto.anel_pulseira_ativo === true ? 'block' : 'none';
        if (produto.anel_pulseira_ativo === true) {
            document.querySelectorAll('input[name="tamanhoItem"]').forEach((r) => {
                r.checked = (r.value === tamanhoRapidoSelecionado);
            });
        }
    }

    const stageRail = document.getElementById('stageTrilho');
    const stagePurchase = document.getElementById('stageCompra');
    if (stageRail) stageRail.classList.add('is-leaving');
    window.setTimeout(() => {
        setModalDisplay('stageTrilho', 'none');
        if (stageRail) stageRail.classList.remove('is-leaving');
        setModalDisplay('stageCompra', 'block');
        if (stagePurchase) {
            stagePurchase.classList.remove('is-entering');
            void stagePurchase.offsetWidth;
            stagePurchase.classList.add('is-entering');
        }
    }, 190);
}

function alternarVisualizacaoMedia(modo) {
    const imgEl = document.getElementById('compraImagem');
    const container3D = document.getElementById('containerGetLayers');
    if (!imgEl || !container3D || !produtoSelecionadoCompra) return;

    if (modo === '3d' && produtoSelecionadoCompra.modelo_3d_url) {
        let modeloUrl;
        try { modeloUrl = new URL(produtoSelecionadoCompra.modelo_3d_url); } catch (_) {
            alert('O endereço do modelo 3D é inválido.');
            return;
        }
        if (modeloUrl.protocol !== 'https:') {
            alert('O modelo 3D precisa utilizar um endereço HTTPS seguro.');
            return;
        }
        imgEl.style.display = 'none';
        container3D.style.display = 'block';
        if (!container3D.querySelector('iframe')) {
            const iframe = document.createElement('iframe');
            iframe.src = modeloUrl.href;
            iframe.title = 'Visualização 3D do produto';
            iframe.loading = 'lazy';
            iframe.referrerPolicy = 'strict-origin-when-cross-origin';
            iframe.allow = 'autoplay; fullscreen; xr-spatial-tracking';
            container3D.appendChild(iframe);
        }
    } else {
        container3D.style.display = 'none';
        imgEl.style.display = 'block';
    }
}

function voltarAoTrilho() {
    produtoSelecionadoCompra = null;
    const container3D = document.getElementById('containerGetLayers');
    if (container3D) container3D.innerHTML = '';
    const stagePurchase = document.getElementById('stageCompra');
    if (stagePurchase) stagePurchase.classList.add('is-leaving');
    window.setTimeout(() => {
        setModalDisplay('stageCompra', 'none');
        if (stagePurchase) stagePurchase.classList.remove('is-leaving', 'is-entering');
        setModalDisplay('stageTrilho', 'flex');
        const stageRail = document.getElementById('stageTrilho');
        if (stageRail) {
            stageRail.classList.remove('is-leaving');
            void stageRail.offsetWidth;
            stageRail.style.animation = 'florenzaHeroEnter .65s cubic-bezier(.16,1,.3,1) both';
            window.setTimeout(() => { if (stageRail) stageRail.style.animation = ''; }, 700);
        }
        centralizarItemAtivo();
    }, 180);
}

function adicionarProdutoAtualAoCarrinho() {
    if (!produtoSelecionadoCompra) return;

    const p = produtoSelecionadoCompra;
    const nomeBase = p.texto || 'Acessório Florenza';
    const preco = parseFloat(p.preco) || 0;

    const tipoEmbalagem = document.querySelector('input[name="tipoEmbalagem"]:checked')?.value || 'Caixinha Personalizada';
    const cor = document.querySelector('input[name="corEmbalagem"]:checked')?.value || 'Rosa';
    const tamanho = p.anel_pulseira_ativo === true
        ? (document.querySelector('input[name="tamanhoItem"]:checked')?.value || tamanhoRapidoSelecionado)
        : null;

    const detalhesTexto = `${tipoEmbalagem} · Cor: ${cor}${tamanho ? ` · Tam: ${tamanho}` : ''}`;
    const itemKey = `${p.id}-${tipoEmbalagem}-${cor}-${tamanho || 'unico'}`;

    const existente = carrinho.find((item) => item.key === itemKey);
    if (existente) {
        existente.quantidade += 1;
    } else {
        carrinho.push({ key: itemKey, id: p.id, nome: nomeBase, detalhes: detalhesTexto, preco, quantidade: 1 });
    }

    atualizarContadorSacola();

    // Contadores não são gravados com a chave pública, evitando alterações anônimas no catálogo.

    abrirCarrinho();
}

// --- Sacola Lateral & WhatsApp ---
function atualizarContadorSacola() {
    const total = carrinho.reduce((acc, item) => acc + item.quantidade, 0);
    const el = document.getElementById('contadorCarrinho');
    if (el) el.textContent = total;
}

function removerItemCarrinho(index) {
    carrinho.splice(index, 1);
    atualizarContadorSacola();
    renderizarCarrinho();
}

function adicionarSugestaoRapida(id) {
    const p = listaProdutosGlobal.find((item) => item.id === id);
    if (!p) return;

    const preco = parseFloat(p.preco) || 0;
    const detalhesTexto = 'Caixinha Personalizada · Cor: Rosa';
    const itemKey = `${p.id}-Caixinha Personalizada-Rosa-unico`;

    const existente = carrinho.find((item) => item.key === itemKey);
    if (existente) {
        existente.quantidade += 1;
    } else {
        carrinho.push({ key: itemKey, id: p.id, nome: p.texto || 'Acessório Florenza', detalhes: detalhesTexto, preco, quantidade: 1 });
    }

    atualizarContadorSacola();
    renderizarCarrinho();
}

function renderizarSugestoesSacola() {
    const box = document.getElementById('sugestoesSacola');
    if (!box) return;

    const extras = listaProdutosGlobal.filter((p) => !carrinho.some((c) => c.id === p.id)).slice(0, 2);
    if (!extras.length) {
        box.innerHTML = '';
        return;
    }

    box.replaceChildren();
    const heading = document.createElement('strong');
    heading.textContent = 'Complete seu pedido:';
    box.appendChild(heading);
    extras.forEach((p) => {
        const row = document.createElement('div');
        row.className = 'suggestion-row';
        const label = document.createElement('span');
        label.append(document.createTextNode(`${p.texto || 'Peça Florenza'} — `));
        const price = document.createElement('strong');
        price.textContent = formatarBRL(parseFloat(p.preco) || 0);
        label.appendChild(price);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-outline btn-sm';
        button.textContent = '+ Add';
        button.addEventListener('click', () => adicionarSugestaoRapida(p.id));
        row.append(label, button);
        box.appendChild(row);
    });
}

function renderizarCarrinho() {
    const lista = document.getElementById('listaItensCarrinho');
    const totalEl = document.getElementById('carrinhoTotalPreco');
    if (!lista || !totalEl) return;

    lista.innerHTML = '';
    if (!carrinho.length) {
        lista.innerHTML = '<p style="color: var(--text-muted); text-align: center; margin-top: 40px;">Sua sacola está vazia.</p>';
        totalEl.textContent = 'R$ 0,00';
        renderizarSugestoesSacola();
        return;
    }

    let totalGeral = 0;
    carrinho.forEach((item, index) => {
        const subtotal = item.preco * item.quantidade;
        totalGeral += subtotal;

        const row = document.createElement('div');
        row.className = 'cart-item-row';
        const description = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = item.nome;
        const quantity = document.createElement('span');
        quantity.textContent = ` x${item.quantidade}`;
        const details = document.createElement('span');
        details.className = 'cart-item-meta';
        details.textContent = item.detalhes;
        description.append(name, quantity, details);

        const actions = document.createElement('div');
        actions.style.textAlign = 'right';
        actions.style.whiteSpace = 'nowrap';
        const subtotalEl = document.createElement('strong');
        subtotalEl.textContent = formatarBRL(subtotal);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'cart-remove-btn';
        remove.title = 'Remover';
        remove.setAttribute('aria-label', `Remover ${item.nome} da sacola`);
        remove.textContent = '✕';
        remove.addEventListener('click', () => removerItemCarrinho(index));
        actions.append(subtotalEl, remove);
        row.append(description, actions);
        lista.appendChild(row);
    });

    totalEl.textContent = formatarBRL(totalGeral);
    renderizarSugestoesSacola();
}

function finalizarCompra() {
    if (!carrinho.length) {
        alert('Sua sacola está vazia!');
        return;
    }

    const emailCliente = getStorageSafe('florenza_cliente_email') || 'Cliente Vitrine';
    const linhasMensagem = [
        'Olá, *Florenza Bijouterias*! ✨',
        'Gostaria de finalizar o pedido:',
        `E-mail: ${emailCliente}`,
        ''
    ];
    let totalGeral = 0;

    carrinho.forEach((item) => {
        const subtotal = item.preco * item.quantidade;
        totalGeral += subtotal;
        linhasMensagem.push(`• *${item.nome}* x${item.quantidade}`, `  _${item.detalhes}_ — ${formatarBRL(subtotal)}`);
    });
    linhasMensagem.push('', `*Total do Pedido: ${formatarBRL(totalGeral)}*`);
    const mensagem = encodeURIComponent(linhasMensagem.join('\n'));

    totalVendasConcluidas += 1;
    receitaTotalAcumulada += totalGeral;
    atualizarDashboardVendas();

    const whatsappDestino = (getStorageSafe('florenza_whatsapp_loja') || WHATSAPP_LOJA).replace(/\D/g, '');
    window.open(`https://wa.me/${whatsappDestino}?text=${mensagem}`, '_blank', 'noopener');

    carrinho = [];
    atualizarContadorSacola();
    fecharCarrinho();
}

function atualizarDashboardVendas() {
    const elVendas = document.getElementById('adminTotalVendas');
    const elReceita = document.getElementById('adminReceitaTotal');
    if (elVendas) elVendas.textContent = totalVendasConcluidas;
    if (elReceita) elReceita.textContent = formatarBRL(receitaTotalAcumulada);
}

// --- CRUD Admin ---
async function adicionarProduto() {
    const nome = document.getElementById('nomeProduto')?.value.trim();
    const preco = (document.getElementById('precoProduto')?.value || '').trim().replace(',', '.');
    const precoAntigo = (document.getElementById('precoAntigoProduto')?.value || '').trim().replace(',', '.');
    const imagem = (document.getElementById('imagemProduto')?.value || '').trim();
    const modelo3d = (document.getElementById('modelo3dProduto')?.value || '').trim();
    const anelPulseiraAtivo = Boolean(document.getElementById('adminAtivoAnelPulseira')?.checked);

    if (!nome) {
        alert('Informe o nome da peça.');
        return;
    }

    const novoItem = { texto: nome };
    if (preco) novoItem.preco = preco;
    if (precoAntigo) novoItem.preco_antigo = precoAntigo;
    if (imagem) novoItem.imagem = imagem;
    if (modelo3d) novoItem.modelo_3d_url = modelo3d;
    novoItem.anel_pulseira_ativo = anelPulseiraAtivo;

    const postProduto = async (payload) => {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/tarefas`, {
            method: 'POST',
            headers: {
                ...(await obterHeadersAdmin()),
                'Content-Type': 'application/json',
                Prefer: 'return=minimal'
            },
            body: JSON.stringify([payload])
        });
        if (!res.ok) {
            const errTxt = await res.text();
            throw new Error(errTxt || ('HTTP ' + res.status));
        }
    };

    try {
        await postProduto(novoItem);
    } catch (err) {
        alert('Erro ao publicar: ' + err.message);
        return;
    }

    document.getElementById('nomeProduto').value = '';
    document.getElementById('precoProduto').value = '';
    document.getElementById('precoAntigoProduto').value = '';
    document.getElementById('imagemProduto').value = '';
    document.getElementById('modelo3dProduto').value = '';
    document.getElementById('adminAtivoAnelPulseira').checked = false;
    cancelarEdicaoProduto();
    fecharModalAdmin();
    carregarProdutos();
}


// --- Ferramentas administrativas adicionais (usam somente colunas já conhecidas) ---
function escaparHTMLAdmin(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function renderizarListaAdmin() {
    preencherSeletorMidias();
    const listaEl = document.getElementById('adminListaProdutos');
    const countEl = document.getElementById('adminCatalogCount');
    if (!listaEl) return;
    const termo = (document.getElementById('adminBuscaProduto')?.value || '').trim().toLocaleLowerCase('pt-BR');
    const filtrados = listaProdutosGlobal.filter(p => String(p.texto || '').toLocaleLowerCase('pt-BR').includes(termo));
    if (countEl) countEl.textContent = `${filtrados.length} de ${listaProdutosGlobal.length} itens`;
    if (!filtrados.length) {
        listaEl.innerHTML = '<p class="admin-empty">Nenhum produto encontrado.</p>';
        return;
    }
    listaEl.innerHTML = filtrados.map(p => `
        <article class="admin-product-row">
            <img src="${escaparHTMLAdmin(p.imagem || '')}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="admin-product-copy">
                <strong>${escaparHTMLAdmin(p.texto || 'Produto sem nome')}</strong>
                <span>${escaparHTMLAdmin(formatarBRL(p.preco))}${p.preco_antigo ? ` · De ${escaparHTMLAdmin(formatarBRL(p.preco_antigo))}` : ''}</span>
                <small>ID: ${escaparHTMLAdmin(p.id ?? 'sem ID')}</small>
            </div>
            <div class="admin-product-actions">
                <button type="button" class="btn btn-secondary btn-sm" onclick="editarProdutoAdmin('${escaparHTMLAdmin(p.id)}')">Editar</button>
                <button type="button" class="btn btn-danger-soft btn-sm" onclick="excluirProdutoAdmin('${escaparHTMLAdmin(p.id)}')">Excluir</button>
            </div>
        </article>
    `).join('');
}

function editarProdutoAdmin(id) {
    const produto = listaProdutosGlobal.find(p => String(p.id) === String(id));
    if (!produto) return;
    document.getElementById('adminProdutoEditando').value = String(produto.id);
    const seletorMidias = document.getElementById('adminMediaProduto');
    if (seletorMidias) { seletorMidias.value = String(produto.id); carregarMidiasProduto(); }
    document.getElementById('nomeProduto').value = produto.texto || '';
    document.getElementById('precoProduto').value = produto.preco ?? '';
    document.getElementById('precoAntigoProduto').value = produto.preco_antigo ?? '';
    document.getElementById('imagemProduto').value = produto.imagem || '';
    document.getElementById('modelo3dProduto').value = produto.modelo_3d_url || '';
    document.getElementById('adminAtivoAnelPulseira').checked = produto.anel_pulseira_ativo === true;
    document.getElementById('btnSalvarProdutoAdmin').textContent = 'Salvar alterações';
    document.getElementById('btnCancelarEdicaoAdmin').style.display = 'block';
    document.getElementById('nomeProduto').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function cancelarEdicaoProduto() {
    ['nomeProduto','precoProduto','precoAntigoProduto','imagemProduto','modelo3dProduto'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    const tamanho = document.getElementById('adminAtivoAnelPulseira');
    if (tamanho) tamanho.checked = false;
    const editando = document.getElementById('adminProdutoEditando');
    if (editando) editando.value = '';
    const salvar = document.getElementById('btnSalvarProdutoAdmin');
    if (salvar) salvar.textContent = 'Publicar no Trilho';
    const cancelar = document.getElementById('btnCancelarEdicaoAdmin');
    if (cancelar) cancelar.style.display = 'none';
}

async function salvarProdutoAdmin() {
    const id = document.getElementById('adminProdutoEditando')?.value;
    if (!id) return adicionarProduto();
    const nome = document.getElementById('nomeProduto')?.value.trim();
    const preco = (document.getElementById('precoProduto')?.value || '').trim().replace(',', '.');
    const precoAntigo = (document.getElementById('precoAntigoProduto')?.value || '').trim().replace(',', '.');
    const imagem = (document.getElementById('imagemProduto')?.value || '').trim();
    if (!nome) return alert('Informe o nome da peça.');
    const modelo3d = (document.getElementById('modelo3dProduto')?.value || '').trim();
    const anelPulseiraAtivo = Boolean(document.getElementById('adminAtivoAnelPulseira')?.checked);
    const payload = { texto: nome, preco: preco || null, preco_antigo: precoAntigo || null, imagem: imagem || null, modelo_3d_url: modelo3d || null, anel_pulseira_ativo: anelPulseiraAtivo };
    const endpoint = `${SUPABASE_URL}/rest/v1/tarefas?id=eq.${encodeURIComponent(id)}`;
    const enviar = async (body) => {
        const res = await fetch(endpoint, {
            method: 'PATCH',
            headers: await obterHeadersAdmin({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
            body: JSON.stringify(body)
        });
        if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
    };
    try {
        await enviar(payload);
        cancelarEdicaoProduto();
        await carregarProdutos(false);
        alert('Produto atualizado com sucesso.');
    } catch (err) {
        alert('Não foi possível atualizar o produto: ' + err.message);
    }
}

async function excluirProdutoAdmin(id) {
    const produto = listaProdutosGlobal.find(p => String(p.id) === String(id));
    if (!produto || !confirm(`Excluir "${produto.texto || 'este produto'}" do catálogo? Esta ação não pode ser desfeita.`)) return;
    try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/tarefas?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: await obterHeadersAdmin({ Prefer: 'return=minimal' })
        });
        if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
        cancelarEdicaoProduto();
        await carregarProdutos(false);
        alert('Produto removido do catálogo.');
    } catch (err) {
        alert('Não foi possível excluir o produto: ' + err.message);
    }
}

// --- Galeria de mídias do catálogo ---
const BUCKET_MIDIAS_FLORENZA = 'product-models';
let midiasProdutoAtual = [];

function preencherSeletorMidias() {
    const select = document.getElementById('adminMediaProduto');
    if (!select) return;
    const selecionado = select.value;
    select.replaceChildren(new Option('Selecione um produto cadastrado', ''));
    listaProdutosGlobal.forEach((produto) => {
        select.add(new Option(produto.texto || ('Produto #' + produto.id), String(produto.id)));
    });
    if (selecionado && listaProdutosGlobal.some(p => String(p.id) === selecionado)) select.value = selecionado;
}

function definirStatusMidias(mensagem, erro = false) {
    const el = document.getElementById('adminMediaStatus');
    if (!el) return;
    el.textContent = mensagem;
    el.classList.toggle('is-error', erro);
}

async function carregarMidiasProduto() {
    const select = document.getElementById('adminMediaProduto');
    const lista = document.getElementById('adminListaMidias');
    const produtoId = select?.value;
    midiasProdutoAtual = [];
    if (!produtoId) {
        if (lista) lista.innerHTML = '<p class="admin-empty">Selecione um produto para visualizar suas mídias.</p>';
        definirStatusMidias('');
        return;
    }
    try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/produto_midias?produto_id=eq.${encodeURIComponent(produtoId)}&select=*&order=ordem.asc,created_at.asc`, {
            headers: await obterHeadersAdmin()
        });
        if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
        midiasProdutoAtual = await res.json();
        renderizarMidiasAdmin();
        definirStatusMidias(`${midiasProdutoAtual.length} mídia(s) cadastrada(s).`);
    } catch (err) {
        definirStatusMidias('Não foi possível carregar as mídias: ' + err.message, true);
    }
}

function renderizarMidiasAdmin() {
    const lista = document.getElementById('adminListaMidias');
    if (!lista) return;
    lista.replaceChildren();
    if (!midiasProdutoAtual.length) {
        const empty = document.createElement('p');
        empty.className = 'admin-empty';
        empty.textContent = 'Este produto ainda não possui mídias adicionais.';
        lista.appendChild(empty);
        return;
    }
    midiasProdutoAtual.forEach((midia, index) => {
        const row = document.createElement('article');
        row.className = 'admin-media-row';
        const preview = document.createElement('div');
        preview.className = 'admin-media-preview';
        if (midia.tipo === 'imagem') {
            const img = document.createElement('img');
            img.src = midia.thumbnail_url || midia.url;
            img.alt = 'Prévia da mídia';
            img.loading = 'lazy';
            preview.appendChild(img);
        } else {
            const icon = document.createElement('span');
            icon.textContent = midia.tipo === 'video' ? '▶' : '◇';
            preview.appendChild(icon);
        }
        const details = document.createElement('div');
        details.className = 'admin-media-details';
        const title = document.createElement('strong');
        title.textContent = midia.tipo.replace('_', ' ').toUpperCase();
        const url = document.createElement('a');
        url.href = midia.url;
        url.target = '_blank';
        url.rel = 'noopener noreferrer';
        url.textContent = midia.url.split('/').pop().slice(0, 38);
        const flags = document.createElement('small');
        flags.textContent = [midia.capa ? 'Capa' : '', midia.ativo ? 'Ativa' : 'Inativa'].filter(Boolean).join(' · ');
        details.append(title, url, flags);
        const actions = document.createElement('div');
        actions.className = 'admin-media-actions';
        const cover = document.createElement('button');
        cover.type = 'button'; cover.className = 'btn btn-secondary btn-sm';
        cover.textContent = midia.capa ? 'Capa atual' : 'Definir capa';
        cover.disabled = Boolean(midia.capa) || !midia.ativo;
        cover.dataset.action = 'definir-capa-midia';
        cover.dataset.midiaId = String(midia.id);
        cover.setAttribute('aria-label', 'Definir como capa deste produto');
        const toggle = document.createElement('button');
        toggle.type = 'button'; toggle.className = 'btn btn-outline btn-sm';
        toggle.textContent = midia.ativo ? 'Desativar' : 'Ativar';
        toggle.onclick = () => alternarAtivoMidia(midia.id, !midia.ativo);
        const remove = document.createElement('button');
        remove.type = 'button'; remove.className = 'btn btn-danger-soft btn-sm';
        remove.textContent = 'Excluir';
        remove.onclick = () => excluirMidiaProduto(midia.id);
        const order = document.createElement('div');
        order.className = 'admin-media-order';
        const up = document.createElement('button');
        up.type = 'button'; up.textContent = '↑'; up.title = 'Mover para cima'; up.disabled = index === 0;
        up.onclick = () => moverMidia(index, -1);
        const down = document.createElement('button');
        down.type = 'button'; down.textContent = '↓'; down.title = 'Mover para baixo'; down.disabled = index === midiasProdutoAtual.length - 1;
        down.onclick = () => moverMidia(index, 1);
        order.append(up, down);
        actions.append(cover, toggle, remove, order);
        row.append(preview, details, actions);
        lista.appendChild(row);
    });
}

function identificarTipoMidia(file) {
    const nome = file.name.toLowerCase();
    if (file.type.startsWith('image/')) return 'imagem';
    if (file.type.startsWith('video/')) return 'video';
    if (/\.(glb|gltf)$/.test(nome)) return 'modelo_3d';
    return null;
}

async function enviarMidiasProduto() {
    const produtoId = document.getElementById('adminMediaProduto')?.value;
    const input = document.getElementById('adminMediaArquivos');
    const files = Array.from(input?.files || []);
    if (!produtoId) return alert('Selecione um produto antes de enviar arquivos.');
    if (!files.length) return alert('Escolha pelo menos um arquivo.');
    const invalidos = files.filter(file => !identificarTipoMidia(file) || file.size > 50 * 1024 * 1024);
    if (invalidos.length) return alert('Arquivos não suportados ou maiores que 50 MB: ' + invalidos.map(f => f.name).join(', '));
    const botao = document.querySelector('.admin-media-upload button');
    if (botao) { botao.disabled = true; botao.textContent = 'Enviando...'; }
    let enviados = 0;
    try {
        await obterHeadersAdmin();
        for (const file of files) {
            const tipo = identificarTipoMidia(file);
            const nomeSeguro = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-90);
            const caminho = `${produtoId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${nomeSeguro}`;
            const { data: upload, error: uploadError } = await _supabase.storage.from(BUCKET_MIDIAS_FLORENZA).upload(caminho, file, {
                cacheControl: '3600', contentType: file.type || 'application/octet-stream', upsert: false
            });
            if (uploadError) throw uploadError;
            const { data: publicData } = _supabase.storage.from(BUCKET_MIDIAS_FLORENZA).getPublicUrl(upload.path);
            const url = publicData?.publicUrl;
            if (!url) throw new Error('Não foi possível obter a URL pública de ' + file.name);
            const insert = await fetch(`${SUPABASE_URL}/rest/v1/produto_midias`, {
                method: 'POST',
                headers: await obterHeadersAdmin({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
                body: JSON.stringify({
                    produto_id: Number(produtoId), tipo, url,
                    ordem: midiasProdutoAtual.length + enviados,
                    capa: midiasProdutoAtual.length === 0 && enviados === 0,
                    ativo: true
                })
            });
            if (!insert.ok) {
                await _supabase.storage.from(BUCKET_MIDIAS_FLORENZA).remove([upload.path]);
                throw new Error(await insert.text() || 'Falha ao registrar a mídia no catálogo.');
            }
            enviados++;
        }
        input.value = '';
        await carregarMidiasProduto();
        definirStatusMidias(`${enviados} arquivo(s) enviado(s) com sucesso.`);
    } catch (err) {
        definirStatusMidias(`Envio interrompido após ${enviados} arquivo(s): ${err.message}`, true);
    } finally {
        if (botao) { botao.disabled = false; botao.textContent = 'Enviar mídias selecionadas'; }
    }
}

// Expõe explicitamente a ação da galeria para o onclick do HTML.
window.enviarMidiasProduto = enviarMidiasProduto;

async function atualizarRegistroMidia(id, payload) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/produto_midias?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: await obterHeadersAdmin({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
    const atualizados = await res.json();
    if (!Array.isArray(atualizados) || atualizados.length === 0) {
        throw new Error('O Supabase não atualizou nenhum registro. Verifique se a mídia ainda existe e se a política de acesso do administrador permite editar produto_midias.');
    }
    return atualizados[0];
}

async function definirCapaMidia(id) {
    definirStatusMidias('Definindo capa...');
    const botoes = document.querySelectorAll('#adminListaMidias .admin-media-actions button');
    botoes.forEach(botao => { botao.disabled = true; });
    try {
        const atual = midiasProdutoAtual.find(m => String(m.id) === String(id));
        if (!atual) throw new Error('Não encontrei essa mídia na lista atual. Recarregue as mídias do produto.');
        for (const midia of midiasProdutoAtual) {
            if (midia.capa && String(midia.id) !== String(id)) await atualizarRegistroMidia(midia.id, { capa: false });
        }
        await atualizarRegistroMidia(id, { capa: true, ativo: true });
        await carregarMidiasProduto();
        definirStatusMidias('Capa do produto atualizada com sucesso.');
    } catch (err) {
        definirStatusMidias('Não foi possível alterar a capa: ' + err.message, true);
    } finally {
        botoes.forEach(botao => { botao.disabled = false; });
    }
}
window.definirCapaMidia = definirCapaMidia;

async function alternarAtivoMidia(id, ativo) {
    try {
        await atualizarRegistroMidia(id, { ativo, ...(ativo ? {} : { capa: false }) });
        await carregarMidiasProduto();
    } catch (err) { definirStatusMidias('Não foi possível atualizar a mídia: ' + err.message, true); }
}

async function moverMidia(index, delta) {
    const destino = index + delta;
    if (destino < 0 || destino >= midiasProdutoAtual.length) return;
    const a = midiasProdutoAtual[index], b = midiasProdutoAtual[destino];
    try {
        await atualizarRegistroMidia(a.id, { ordem: Number(b.ordem || 0) });
        await atualizarRegistroMidia(b.id, { ordem: Number(a.ordem || 0) });
        await carregarMidiasProduto();
    } catch (err) { definirStatusMidias('Não foi possível reordenar as mídias: ' + err.message, true); }
}

async function excluirMidiaProduto(id) {
    const midia = midiasProdutoAtual.find(m => String(m.id) === String(id));
    if (!midia || !confirm('Excluir esta mídia permanentemente?')) return;
    try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/produto_midias?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: await obterHeadersAdmin({ Prefer: 'return=minimal' })
        });
        if (!res.ok) throw new Error(await res.text() || `HTTP ${res.status}`);
        const marker = `/storage/v1/object/public/${BUCKET_MIDIAS_FLORENZA}/`;
        const pos = midia.url.indexOf(marker);
        if (pos >= 0) {
            const objectPath = decodeURIComponent(midia.url.slice(pos + marker.length));
            const { error: removeError } = await _supabase.storage.from(BUCKET_MIDIAS_FLORENZA).remove([objectPath]);
            if (removeError) console.warn('Registro removido, mas o arquivo não pôde ser excluído do Storage:', removeError);
        }
        await carregarMidiasProduto();
        definirStatusMidias('Mídia excluída.');
    } catch (err) { definirStatusMidias('Não foi possível excluir a mídia: ' + err.message, true); }
}

function exportarCatalogo(formato) {
    if (!listaProdutosGlobal.length) return alert('Não há produtos carregados para exportar.');
    let conteudo, tipo, nome;
    if (formato === 'csv') {
        const colunas = ['id','texto','preco','preco_antigo','imagem','modelo_3d_url','anel_pulseira_ativo','likes'];
        const linhas = [colunas.join(';'), ...listaProdutosGlobal.map(p => colunas.map(c =>
            `"${String(p[c] ?? '').replace(/"/g, '""')}"`).join(';'))];
        conteudo = '\ufeff' + linhas.join('\r\n'); tipo = 'text/csv;charset=utf-8'; nome = 'florenza-catalogo.csv';
    } else {
        conteudo = JSON.stringify({ exportado_em: new Date().toISOString(), produtos: listaProdutosGlobal }, null, 2);
        tipo = 'application/json'; nome = 'florenza-backup-catalogo.json';
    }
    const blob = new Blob([conteudo], { type: tipo });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function salvarConfigWhatsApp() {
    const campo = document.getElementById('adminWhatsappLoja');
    const numero = (campo?.value || '').replace(/\D/g, '');
    if (numero.length < 10 || numero.length > 15) return alert('Informe um número válido com DDI + DDD + número.');
    setStorageSafe('florenza_whatsapp_loja', numero);
    alert('WhatsApp salvo neste navegador.');
}

document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) {
        e.target.style.display = 'none';
        if (e.target.id === 'modalCliente') {
            setStorageSafe('florenza_cliente_email', 'visitante@florenza.com');
        }
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        fecharBuscaTopo();
    }
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Ação delegada em capture: continua funcionando mesmo quando os botões da galeria
// são recriados dinamicamente e permite registrar o clique antes de outros listeners.
document.addEventListener('click', (event) => {
    const alvo = event.target instanceof Element
        ? event.target.closest('#adminListaMidias [data-action="definir-capa-midia"]')
        : null;
    if (!alvo) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const id = alvo.dataset.midiaId;
    console.info('[Florenza] Clique em Definir capa recebido.', { id });
    definirStatusMidias('Clique recebido. Atualizando capa...');
    if (typeof window.definirCapaMidia !== 'function') {
        definirStatusMidias('A ação de capa não foi carregada. Atualize a página (Ctrl+F5) e tente novamente.', true);
        console.error('[Florenza] window.definirCapaMidia não está disponível.');
        return;
    }
    window.definirCapaMidia(id);
}, true);

// Fundo reativo: acompanha o cursor com suavidade, sem interferir no trilho ou no toque.
(function iniciarFundoReativoFlorenza() {
    const reduzir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduzir) return;
    let x = 50, y = 45, tx = 50, ty = 45, raf = 0;
    window.addEventListener('pointermove', (event) => {
        tx = (event.clientX / Math.max(1, window.innerWidth)) * 100;
        ty = (event.clientY / Math.max(1, window.innerHeight)) * 100;
        if (!raf) raf = requestAnimationFrame(animar);
    }, { passive: true });
    function animar() {
        x += (tx - x) * .075;
        y += (ty - y) * .075;
        document.body.style.setProperty('--pointer-x', `${x.toFixed(2)}%`);
        document.body.style.setProperty('--pointer-y', `${y.toFixed(2)}%`);
        if (Math.abs(tx - x) > .08 || Math.abs(ty - y) > .08) raf = requestAnimationFrame(animar);
        else raf = 0;
    }
})();


// Borda luminosa que acompanha o cursor — delegação robusta para cards dinâmicos.
(() => {
    const selector = '.model-hero-stage, .rail-item';
    const isFinePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!isFinePointer) return;
    let activeSurface = null;
    const getSurface = (target) => {
        const element = target && target.nodeType === 1 ? target : target && target.parentElement;
        return element && typeof element.closest === 'function' ? element.closest(selector) : null;
    };
    const update = (event) => {
        if (event.pointerType && event.pointerType !== 'mouse') return;
        const surface = getSurface(event.target);
        if (!surface) {
            if (activeSurface) activeSurface.classList.remove('cursor-border-active');
            activeSurface = null;
            return;
        }
        if (activeSurface && activeSurface !== surface) activeSurface.classList.remove('cursor-border-active');
        activeSurface = surface;
        const rect = surface.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        surface.style.setProperty('--cursor-x', ((event.clientX - rect.left) / rect.width * 100) + '%');
        surface.style.setProperty('--cursor-y', ((event.clientY - rect.top) / rect.height * 100) + '%');
        surface.classList.add('cursor-border-active');
    };
    document.addEventListener('pointermove', update, { passive: true });
    document.addEventListener('mousemove', update, { passive: true });
    document.addEventListener('pointerleave', () => {
        if (activeSurface) activeSurface.classList.remove('cursor-border-active');
        activeSurface = null;
    });
})();
