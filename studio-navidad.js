/* ═══════════════════════════════════════════════════
 * MÓDULO SUPABASE REALTIME & LLAVERO MULTI-TV
 * ═══════════════════════════════════════════════════ */

const SUPABASE_URL = 'https://xtohtuzuprnwzpkzymmw.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Myryk4dqepifq905PTK3LQ_sIg5LQMK';

const supabaseClient = (window.supabase && SUPABASE_URL.startsWith('http'))
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

const TV_STORAGE_KEY = 'aura_historial_tvs';
let canalAura = null;
let codigoTvActiva = null;

let controlDeckOriginalParent = null;
let controlDeckNextSibling = null;

function obtenerLlavero() {
    try {
        return JSON.parse(localStorage.getItem(TV_STORAGE_KEY)) || [];
    } catch {
        return [];
    }
}

function guardarEnLlavero(codigo, nombre = null) {
    const code = codigo.trim().toUpperCase();
    let lista = obtenerLlavero();
    const existente = lista.find(item => item.codigo === code);

    if (existente) {
        if (nombre) existente.nombre = nombre;
        lista = [existente, ...lista.filter(item => item.codigo !== code)];
    } else {
        lista.unshift({ codigo: code, nombre: nombre || `TV ${code}` });
    }

    if (lista.length > 3) lista = lista.slice(0, 3);
    localStorage.setItem(TV_STORAGE_KEY, JSON.stringify(lista));
    renderizarLlavero();
}

function actualizarEstadoUI(conectado, texto) {
    const dot = document.getElementById('tv-status-dot');
    const txt = document.getElementById('tv-status-text');
    const btnTv = document.getElementById('btn-tv');

    if (dot) dot.classList.toggle('online', conectado);
    if (txt) txt.textContent = texto;
    if (btnTv) btnTv.classList.toggle('active', conectado);
}

function emitirEventoTV(event, payload = {}) {
    if (!canalAura || !codigoTvActiva) return;
    canalAura.send({
        type: 'broadcast',
        event,
        payload
    });
}

function enviarSyncTotal() {
    emitirEventoTV('SYNC_TOTAL', {
        brightness: Math.round(brilloActual * 100),
        fire: Math.round(nivelFuego * 100),
        wind: Math.round(nivelViento * 100),
        color: colorActivo,
        pixelMode: modoPixel
    });
}

function activarModoControlRemotoLaptop(codigo) {
    const deck = document.getElementById('control-deck');
    const host = document.getElementById('remote-controls-host');
    const modal = document.getElementById('modal-tv-overlay');
    const titulo = document.getElementById('remote-tv-title');
    const remoteSection = document.getElementById('aura-tv-remote');

    if (deck && host && !controlDeckOriginalParent) {
        controlDeckOriginalParent = deck.parentElement;
        controlDeckNextSibling = deck.nextSibling;
        host.appendChild(deck);
    }

    if (titulo) {
        const tvGuardada = obtenerLlavero().find(t => t.codigo === codigo);
        titulo.textContent = tvGuardada ? `${tvGuardada.nombre} (${codigo})` : `TV ${codigo}`;
    }

    if (fireGain && audioCtx) {
        fireGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
    }
    if (windGain && audioCtx) {
        windGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
    }

    modal?.classList.remove('open');
    remoteSection?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('tv-remote-active');
}

function desactivarModoControlRemotoLaptop() {
    const deck = document.getElementById('control-deck');
    const remoteSection = document.getElementById('aura-tv-remote');

    if (deck && controlDeckOriginalParent) {
        controlDeckOriginalParent.insertBefore(deck, controlDeckNextSibling);
        controlDeckOriginalParent = null;
        controlDeckNextSibling = null;
    }

    remoteSection?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('tv-remote-active');

    if (fireGain && audioCtx) {
        fireGain.gain.setTargetAtTime(nivelFuego || 0, audioCtx.currentTime, 0.15);
    }
    if (windGain && audioCtx) {
        windGain.gain.setTargetAtTime((nivelViento || 0) * 0.35, audioCtx.currentTime, 0.15);
    }
}

async function conectarATv(codigoRaw) {
    const codigo = (codigoRaw || '').trim().toUpperCase();
    if (!codigo || codigo.length < 4) {
        mostrarToast('Ingresa un código válido');
        return;
    }

    if (!supabaseClient) {
        mostrarToast('Configura SUPABASE_URL y SUPABASE_ANON_KEY en studio-navidad.js');
        return;
    }

    if (canalAura) {
        emitirEventoTV('DESVINCULAR_TV', { codigo: codigoTvActiva });
        await supabaseClient.removeChannel(canalAura);
        canalAura = null;
    }

    actualizarEstadoUI(false, `Conectando a ${codigo}...`);

    canalAura = supabaseClient.channel(`aura_${codigo}`, {
        config: { broadcast: { self: false } }
    });

    canalAura
        .on('broadcast', { event: 'AURA_HANDSHAKE_PONG' }, () => {
            codigoTvActiva = codigo;
            guardarEnLlavero(codigo);
            actualizarEstadoUI(true, `Conectado a TV ${codigo}`);
            mostrarToast(`TV ${codigo} vinculada`);
            emitirEventoTV('VINCULACION_EXITOSA', { codigo });
            activarModoControlRemotoLaptop(codigo);
            enviarSyncTotal();
        })
        .on('broadcast', { event: 'DESVINCULAR_TV' }, () => {
            desconectarTvActual('La TV cerró la sesión');
        })
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
                canalAura.send({
                    type: 'broadcast',
                    event: 'AURA_HANDSHAKE_PING',
                    payload: { origen: 'desktop', ts: Date.now() }
                });

                setTimeout(() => {
                    if (!codigoTvActiva) {
                        actualizarEstadoUI(false, `Sin respuesta de ${codigo}`);
                    }
                }, 3500);
            }
        });
}

async function desconectarTvActual(mensaje = 'TV desvinculada', enviarAviso = true) {
    if (canalAura && codigoTvActiva && enviarAviso) {
        emitirEventoTV('DESVINCULAR_TV', { codigo: codigoTvActiva });
        await supabaseClient.removeChannel(canalAura);
    } else if (canalAura) {
        await supabaseClient.removeChannel(canalAura);
    }
    canalAura = null;
    codigoTvActiva = null;
    actualizarEstadoUI(false, 'Sin TV vinculada');
    desactivarModoControlRemotoLaptop();
    renderizarLlavero();
    mostrarToast(mensaje);
}

function renderizarLlavero() {
    const contenedor = document.getElementById('lista-llavero-tvs');
    if (!contenedor) return;
    const lista = obtenerLlavero();

    if (lista.length === 0) {
        contenedor.innerHTML = `<span style="font-size:12px;color:rgba(255,255,255,0.35);">Aún no hay TVs guardadas.</span>`;
        return;
    }

    contenedor.innerHTML = '';
    lista.forEach((tv) => {
        const esActiva = tv.codigo === codigoTvActiva;
        const row = document.createElement('div');
        row.className = `tv-item ${esActiva ? 'active-tv' : ''}`;
        row.innerHTML = `
            <div class="tv-item-info">
                <span class="tv-item-name">${tv.nombre}</span>
                <span class="tv-item-code">${tv.codigo}</span>
            </div>
            <div class="tv-item-actions">
                <button class="tv-mini-btn" data-action="edit" title="Renombrar">✎</button>
                <button class="tv-mini-btn" data-action="${esActiva ? 'disconnect' : 'connect'}">
                    ${esActiva ? 'SALIR' : 'USAR'}
                </button>
                <button class="tv-mini-btn danger" data-action="delete" title="Eliminar">✕</button>
            </div>
        `;

        row.querySelector('[data-action="edit"]').addEventListener('click', () => {
            const nuevo = prompt('Nombre para esta TV:', tv.nombre);
            if (nuevo && nuevo.trim()) {
                guardarEnLlavero(tv.codigo, nuevo.trim());
            }
        });

        const btnConn = row.querySelector('[data-action="connect"], [data-action="disconnect"]');
        btnConn.addEventListener('click', () => {
            if (esActiva) desconectarTvActual();
            else conectarATv(tv.codigo);
        });

        row.querySelector('[data-action="delete"]').addEventListener('click', () => {
            const filtrada = obtenerLlavero().filter(item => item.codigo !== tv.codigo);
            localStorage.setItem(TV_STORAGE_KEY, JSON.stringify(filtrada));
            if (esActiva) desconectarTvActual();
            else renderizarLlavero();
        });

        contenedor.appendChild(row);
    });
}

/* ═══════════════════════════════════════════════════
 * AURA STUDIO DESKTOP — MOTOR DE FUEGO, AUDIO Y CONTROLES
 * ═══════════════════════════════════════════════════ */

let audioCtx = null;
let fireGain = null;
let windGain = null;
let audioIniciado = false;

let colorActivo = 'naranja';
let modoPixel = false;
let brilloActual = 0.80;
let nivelFuego = 0.50;
let nivelViento = 0.30;
let sleepTimerId = null;

const PALETAS_FUEGO = {
    rojo: {
        core: (a) => `rgba(255, 195, 185, ${a})`,
        body: (a) => `rgba(235, 30, 15, ${a * 0.92})`,
        edge: 'rgba(130, 0, 0, 0)',
        macro1: (a) => `rgba(180, 15, 10, ${0.20 * a})`,
        macro2: 'rgba(120, 10, 5, 0.06)',
        pocket1: (a) => `rgba(255, 35, 20, ${0.44 * a})`,
        pocket2: (a) => `rgba(180, 15, 10, ${0.15 * a})`
    },
    naranja: {
        core: (a) => `rgba(255, 250, 210, ${a})`,
        body: (a) => `rgba(255, 110, 15, ${a * 0.90})`,
        edge: 'rgba(180, 30, 0, 0)',
        macro1: (a) => `rgba(180, 55, 0, ${0.18 * a})`,
        macro2: 'rgba(140, 35, 0, 0.05)',
        pocket1: (a) => `rgba(255, 120, 0, ${0.42 * a})`,
        pocket2: (a) => `rgba(200, 50, 0, ${0.14 * a})`
    },
    azul: {
        core: (a) => `rgba(95, 200, 255, ${a * 0.92})`,
        body: (a) => `rgba(0, 115, 255, ${a * 0.92})`,
        edge: 'rgba(0, 25, 140, 0)',
        macro1: (a) => `rgba(0, 75, 195, ${0.18 * a})`,
        macro2: 'rgba(0, 30, 120, 0.05)',
        pocket1: (a) => `rgba(10, 145, 255, ${0.42 * a})`,
        pocket2: (a) => `rgba(0, 60, 195, ${0.15 * a})`
    }
};

function mostrarToast(texto) {
    const t = document.getElementById('aura-toast');
    if (!t) return;
    t.textContent = texto;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2600);
}

const ASSETS_ESCENA = {
    normal: {
        fachada: 'assets/fachada-ladrillo-navidad.png',
        lena: 'assets/leña-navidad.png'
    },
    pixel: {
        fachada: 'assets/fachada-pixel-navidad.png',
        lena: 'assets/lena-pixel-navidad.png'
    }
};

function aplicarAssetsPixel(activo) {
    const fachada = document.getElementById('capa-fachada-ladrillo');
    const lena = document.getElementById('img-leña-real');
    const target = activo ? ASSETS_ESCENA.pixel : ASSETS_ESCENA.normal;

    if (fachada && fachada.getAttribute('src') !== target.fachada) {
        fachada.onerror = () => { fachada.src = ASSETS_ESCENA.normal.fachada; };
        fachada.src = target.fachada;
    }
    if (lena && lena.getAttribute('src') !== target.lena) {
        lena.onerror = () => { lena.src = ASSETS_ESCENA.normal.lena; };
        lena.src = target.lena;
    }
}

async function iniciarAudio() {
    if (audioIniciado) {
        if (audioCtx && audioCtx.state === 'suspended') await audioCtx.resume();
        return;
    }
    audioIniciado = true;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();

    fireGain = audioCtx.createGain();
    windGain = audioCtx.createGain();
    fireGain.connect(audioCtx.destination);
    windGain.connect(audioCtx.destination);

    const enModoRemoto = document.body.classList.contains('tv-remote-active');
    fireGain.gain.setValueAtTime(enModoRemoto ? 0 : nivelFuego, audioCtx.currentTime);
    windGain.gain.setValueAtTime(enModoRemoto ? 0 : nivelViento * 0.35, audioCtx.currentTime);

    try {
        const res = await fetch('./assets/fire_loop.mp3');
        const buf = await audioCtx.decodeAudioData(await res.arrayBuffer());
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(fireGain);
        src.start(0);
    } catch {
        const bufferSize = audioCtx.sampleRate * 2;
        const noiseBuf = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 380;
        src.connect(filter);
        filter.connect(fireGain);
        src.start();
    }
}

document.addEventListener('click', iniciarAudio, { once: true });

function cambiarColor(color) {
    colorActivo = color;
    document.body.classList.remove('modo-rojo', 'modo-azul');
    if (color === 'rojo') document.body.classList.add('modo-rojo');
    if (color === 'azul') document.body.classList.add('modo-azul');

    const pill = document.getElementById('color-pill-bg');
    if (pill) {
        if (color === 'rojo') pill.style.left = '5px';
        if (color === 'naranja') pill.style.left = 'calc(33.33% + 2px)';
        if (color === 'azul') pill.style.left = 'calc(66.66% - 1px)';
    }

    document.querySelectorAll('.btn-color').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.color === color);
    });
    emitirEventoTV('SET_COLOR_SPECTRUM', { color });
}

class FireParticle {
    constructor(canvasW, canvasH) {
        this.canvasW = canvasW;
        this.canvasH = canvasH;
        const actor = Math.random();
        this.actor = actor < 0.15 ? 'hero' : (actor < 0.40 ? 'support' : 'fill');

        const selectorCapa = Math.random();
        const centroCanvas = this.canvasW * 0.50;
        const dispersionLeña = this.canvasW * 0.72;

        if (selectorCapa < 0.40) {
            this.rol = 'base';
            this.x = centroCanvas + (Math.random() - 0.5) * dispersionLeña;
            this.y = this.canvasH - 14;
            this.vy = -(Math.random() * 2.2 + 1.4);
            this.vx = (Math.random() * 0.2 - 0.10);
            this.baseWidth = Math.random() * 11 + 7;
            this.decay = Math.random() * 0.020 + 0.015;
        } else if (selectorCapa < 0.80) {
            this.rol = 'cuerpo';
            this.x = centroCanvas + (Math.random() - 0.5) * (dispersionLeña * 0.8);
            this.y = this.canvasH - 18;
            this.vy = -(Math.random() * 1.6 + 1.1);
            this.vx = (Math.random() * 0.4 - 0.20);
            this.baseWidth = Math.random() * 10 + 6;
            this.decay = Math.random() * 0.017 + 0.011;
        } else {
            this.rol = 'punta';
            this.x = centroCanvas + (Math.random() - 0.5) * (dispersionLeña * 0.6);
            this.y = this.canvasH - 22;
            this.vy = -(Math.random() * 1.8 + 1.2);
            this.vx = (Math.random() * 0.4 - 0.20);
            this.baseWidth = Math.random() * 7 + 3;
            this.decay = Math.random() * 0.023 + 0.016;
        }

        if (this.actor === 'hero') {
            this.baseWidth *= 1.2;
            this.vy *= 0.85;
            this.decay *= 0.7;
        }
        this.life = 1.0;
    }

    update() {
        const windPower = nivelViento * 0.9;
        const multiplicadorCaos = this.rol === 'punta' ? 1.2 : 0.4;
        const microCaos = (Math.random() * 2 - 1) * multiplicadorCaos;

        this.x += this.vx + (windPower * 1.1) + microCaos;
        this.y += this.vy * (0.7 + nivelFuego * 0.6);
        this.x += Math.sin(this.y * 0.02 + this.life * 3.5) * 0.35;

        const limiteDerecho = this.canvasW * 0.90;
        const limiteIzquierdo = this.canvasW * 0.10;
        if (this.x > limiteDerecho) { this.x = limiteDerecho; this.life -= 0.15; }
        else if (this.x < limiteIzquierdo) { this.x = limiteIzquierdo; this.life -= 0.15; }

        this.life -= this.decay;
    }

    draw(ctx) {
        if (this.life <= 0) return;
        const paleta = PALETAS_FUEGO[colorActivo] || PALETAS_FUEGO.naranja;

        if (modoPixel) {
            const g = 6;
            const px = Math.floor(this.x / g) * g;
            const py = Math.floor(this.y / g) * g;
            const w = Math.max(g, Math.floor((this.baseWidth * this.life * 1.2) / g) * g);
            const h = Math.floor((w * 2.1) / g) * g;
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.fillStyle = paleta.core(this.life * brilloActual);
            ctx.fillRect(px, py + h * 0.5, w, h * 0.5);
            ctx.fillStyle = paleta.body(this.life * brilloActual);
            ctx.fillRect(px, py, w, h * 0.55);
            ctx.restore();
            return;
        }

        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const radioX = Math.max(1.5, this.baseWidth * this.life * (this.actor === 'hero' ? 1.0 : 0.85));
        const radioY = radioX * (this.actor === 'hero' ? 3.0 : 2.3);
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radioY);
        gradient.addColorStop(0, paleta.core(this.life));
        gradient.addColorStop(0.25, paleta.body(this.life));
        gradient.addColorStop(1, paleta.edge);

        ctx.translate(this.x, this.y);
        ctx.scale(radioX / radioY, 1.0);
        ctx.beginPath();
        ctx.arc(0, 0, radioY, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.restore();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('fireCanvasModular');
    const ctx = canvas.getContext('2d');
    let particles = [];
    let combustionPulse = 0;
    let auraBaseThermalTime = 0;

    const AURA_POCKETS_CONFIG = [
        { xPct: 0.32, rMin: 22, rMax: 36, speed: 0.035, intensity: 0.85 },
        { xPct: 0.50, rMin: 32, rMax: 48, speed: 0.022, intensity: 1.00 },
        { xPct: 0.68, rMin: 24, rMax: 38, speed: 0.041, intensity: 0.80 }
    ];

    function resizeCanvas() {
        canvas.width = canvas.clientWidth || 720;
        canvas.height = canvas.clientHeight || 420;
        particles = [];
    }
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    function renderBaseCombustionLayer(width, height) {
        const paleta = PALETAS_FUEGO[colorActivo] || PALETAS_FUEGO.naranja;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        auraBaseThermalTime += 0.02;

        const respiracion = 0.92 + Math.sin(combustionPulse) * 0.08;
        const gradienteMacro = ctx.createRadialGradient(width / 2, height - 5, 5, width / 2, height, height * 0.85);
        gradienteMacro.addColorStop(0, paleta.macro1(respiracion));
        gradienteMacro.addColorStop(0.5, paleta.macro2);
        gradienteMacro.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradienteMacro;
        ctx.fillRect(0, 0, width, height);

        AURA_POCKETS_CONFIG.forEach((pocket, index) => {
            const x = width * pocket.xPct;
            const factor = Math.sin(auraBaseThermalTime * pocket.speed * 80 + index * 1.5);
            const ry = pocket.rMin + (factor + 1) * 0.5 * (pocket.rMax - pocket.rMin);
            const rx = pocket.rMin * 2.2;
            const grad = ctx.createRadialGradient(x, height - 2, 0, x, height, rx);
            const variacion = 0.96 + Math.sin(combustionPulse + index * 0.9) * 0.10;
            grad.addColorStop(0, paleta.pocket1(pocket.intensity * variacion));
            grad.addColorStop(0.3, paleta.pocket2(pocket.intensity * variacion));
            grad.addColorStop(1, 'rgba(0,0,0,0)');

            ctx.save();
            ctx.translate(x, height);
            ctx.scale(1, ry / rx);
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fillStyle = grad;
            ctx.fill();
            ctx.restore();
        });
        ctx.restore();
    }

    function animateFire() {
        combustionPulse += 0.018;
        if (combustionPulse > Math.PI * 2) combustionPulse = 0;

        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();

        renderBaseCombustionLayer(canvas.width, canvas.height);

        const maxParticles = Math.floor(80 + nivelFuego * 120);
        if (particles.length < maxParticles) {
            particles.push(new FireParticle(canvas.width, canvas.height));
            particles.push(new FireParticle(canvas.width, canvas.height));
        }

        for (let i = particles.length - 1; i >= 0; i--) {
            particles[i].update();
            particles[i].draw(ctx);
            if (particles[i].life <= 0) particles.splice(i, 1);
        }
        requestAnimationFrame(animateFire);
    }
    animateFire();

    const lucesContainer = document.getElementById('luces-guirnalda');
    const coords = [
        [15, 11], [22, 9], [29, 12], [36, 10], [43, 12], [50, 9], [57, 11], [64, 10], [72, 12], [79, 9], [85, 11],
        [11, 22], [9, 34], [10, 46], [8, 58], [10, 70],
        [89, 23], [91, 35], [90, 47], [92, 60], [89, 72]
    ];
    coords.forEach(([x, y], i) => {
        const led = document.createElement('span');
        led.className = 'led-calido';
        led.style.left = `${x}%`;
        led.style.top = `${y}%`;
        led.style.setProperty('--dur', `${1.4 + (i % 5) * 0.4}s`);
        lucesContainer.appendChild(led);
    });

    const bindSlider = (id, valId, cb) => {
        const el = document.getElementById(id);
        const out = document.getElementById(valId);
        if (!el) return;
        const updateTrack = (v) => {
            el.style.background = `linear-gradient(to right, #d4af37 ${v}%, rgba(255,255,255,0.12) ${v}%)`;
            if (out) out.textContent = `${v}%`;
        };
        updateTrack(el.value);
        el.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            updateTrack(v);
            cb(v);
        });
    };

    bindSlider('slider-bright', 'val-bright', (v) => {
        brilloActual = v / 100;
        document.documentElement.style.setProperty('--brillo-usuario', brilloActual);
        emitirEventoTV('BRIGHTNESS', { value: v });
    });

    bindSlider('slider-fire', 'val-fire', (v) => {
        nivelFuego = v / 100;
        if (!document.body.classList.contains('tv-remote-active') && fireGain && audioCtx) {
            fireGain.gain.setTargetAtTime(nivelFuego, audioCtx.currentTime, 0.05);
        }
        emitirEventoTV('SET_AUDIO_FIRE', { value: v });
    });

    bindSlider('slider-wind', 'val-wind', (v) => {
        nivelViento = v / 100;
        if (!document.body.classList.contains('tv-remote-active') && windGain && audioCtx) {
            windGain.gain.setTargetAtTime(nivelViento * 0.35, audioCtx.currentTime, 0.05);
        }
        emitirEventoTV('SET_AUDIO_WIND', { value: v });
    });

    document.querySelectorAll('.btn-color').forEach(btn => {
        btn.addEventListener('click', () => cambiarColor(btn.dataset.color));
    });

    document.addEventListener('keydown', (e) => {
        const k = e.key.toLowerCase();
        if (k === '1') cambiarColor('rojo');
        else if (k === '2') cambiarColor('naranja');
        else if (k === '3') cambiarColor('azul');
        else if (k === 'b') cambiarColor(colorActivo === 'azul' ? 'naranja' : 'azul');
        else if (k === 'escape' && document.body.classList.contains('modo-expandido')) {
            document.body.classList.remove('modo-expandido');
            setTimeout(resizeCanvas, 200);
        }
    });

    const btnTimer = document.getElementById('btn-timer');
    const timerPopup = document.getElementById('timer-popup');
    const lblTimer = document.getElementById('lbl-timer');

    btnTimer?.addEventListener('click', (e) => {
        e.stopPropagation();
        timerPopup.classList.toggle('open');
    });

    document.querySelectorAll('.timer-opt').forEach(opt => {
        opt.addEventListener('click', (e) => {
            e.stopPropagation();
            const mins = opt.dataset.mins;
            timerPopup.classList.remove('open');
            clearTimeout(sleepTimerId);

            if (mins === 'off') {
                btnTimer.classList.remove('active');
                lblTimer.textContent = 'TIMER';
                mostrarToast('Temporizador desactivado');
            } else {
                btnTimer.classList.add('active');
                lblTimer.textContent = `${mins}M`;
                mostrarToast(`Apagado programado en ${mins} min`);
                sleepTimerId = setTimeout(() => {
                    nivelFuego = 0;
                    if (fireGain && audioCtx) fireGain.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 3);
                    document.documentElement.style.setProperty('--brillo-usuario', 0.1);
                    mostrarToast('Temporizador finalizado');
                }, parseInt(mins, 10) * 60 * 1000);
            }
        });
    });

    document.addEventListener('click', () => timerPopup?.classList.remove('open'));

    const btnPixel = document.getElementById('btn-pixel');
    btnPixel?.addEventListener('click', () => {
        modoPixel = !modoPixel;
        btnPixel.classList.toggle('active', modoPixel);
        document.body.classList.toggle('aura-pixel-mode-active', modoPixel);
        aplicarAssetsPixel(modoPixel);
        emitirEventoTV('SET_PIXEL_MODE', { active: modoPixel });
        mostrarToast(modoPixel ? 'Modo Pixel Art activado' : 'Modo Fuego Suave activado');
    });

    const modalTv = document.getElementById('modal-tv-overlay');
    const btnTv = document.getElementById('btn-tv');
    const btnCerrarTv = document.getElementById('btn-cerrar-modal-tv');
    const btnConectarTv = document.getElementById('btn-conectar-tv');
    const inputCodigoTv = document.getElementById('input-codigo-tv');

    if (btnTv && modalTv) {
        btnTv.addEventListener('click', (e) => {
            e.stopPropagation();
            renderizarLlavero();
            modalTv.classList.add('open');
            inputCodigoTv?.focus();
        });

        btnCerrarTv?.addEventListener('click', () => modalTv.classList.remove('open'));
        modalTv.addEventListener('click', (e) => {
            if (e.target === modalTv) modalTv.classList.remove('open');
        });

        btnConectarTv?.addEventListener('click', () => conectarATv(inputCodigoTv?.value));
        inputCodigoTv?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') conectarATv(inputCodigoTv.value);
        });
    }

    document.getElementById('btn-remote-desvincular')?.addEventListener('click', () => {
        desconectarTvActual();
    });

    document.getElementById('btn-expandir')?.addEventListener('click', (e) => {
        e.stopPropagation();
        document.body.classList.add('modo-expandido');
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
        }
        mostrarToast('Toca la pantalla o presiona ESC para volver');
        setTimeout(resizeCanvas, 200);
    });

    document.getElementById('escena-superior')?.addEventListener('click', () => {
        if (document.body.classList.contains('modo-expandido')) {
            document.body.classList.remove('modo-expandido');
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
            setTimeout(resizeCanvas, 200);
        }
    });
});