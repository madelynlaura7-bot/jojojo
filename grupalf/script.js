/* ==========================================================
   Spa Warmi – script.js
   PWA + Zero-Scroll + Supabase (con respaldo local offline)
   Bitácora de la página web visible exclusivamente para Administrador.
   ========================================================== */

/* ---------- 1) CONFIGURACIÓN (EDITA ESTAS 3 LÍNEAS) ---------- */
const SUPABASE_URL = "https://heorqvjyzvkrqqfdovmc.supabase.co/";
const SUPABASE_ANON_KEY = "sb_publishable_cbwrGbO72K3Au-AYvC9_Zg_I7pWxzzf";
const NUMERO_WHATSAPP_SPA = "59172778863";

/* ==========================================================
   SQL PARA SUPABASE (SQL Editor → pegar y ejecutar una vez)
   ----------------------------------------------------------
   create table usuarios (
     id bigint generated always as identity primary key,
     email text unique not null,
     password text not null,
     nombre text,
     rol text not null default 'cliente' check (rol in ('cliente','admin'))
   );
   insert into usuarios (email,password,nombre,rol) values
     ('cliente@spawarmi.bo','cliente123','Cliente Spa Warmi','cliente'),
     ('admin@spawarmi.bo','admin123','Administradora Warmi','admin');

   create table servicios (
     id bigint generated always as identity primary key,
     nombre text not null, categoria text not null,
     precio numeric not null default 0, cupos int not null default 5,
     emoji text default '🌸', duracion text, beneficios text, descripcion text,
     activo boolean not null default true
   );

   create table reservas_spa (
     id bigint generated always as identity primary key,
     created_at timestamptz not null default now(),
     cliente_nombre text, cliente_telefono text, cliente_email text,
     items jsonb, total numeric, fecha_turno text, notas text,
     estado text not null default 'Pendiente'
   );

   create table bitacora (
     id bigint generated always as identity primary key,
     created_at timestamptz not null default now(),
     hora text, usuario text, rol text, tipo text, accion text
   );

   grant usage on schema public to anon, authenticated;
   grant all on all tables in schema public to anon, authenticated;
   grant all on all sequences in schema public to anon, authenticated;

   alter table usuarios enable row level security;
   alter table servicios enable row level security;
   alter table reservas_spa enable row level security;
   alter table bitacora enable row level security;
   create policy demo_all on usuarios for all to anon, authenticated using (true) with check (true);
   create policy demo_all on servicios for all to anon, authenticated using (true) with check (true);
   create policy demo_all on reservas_spa for all to anon, authenticated using (true) with check (true);
   create policy demo_all on bitacora for all to anon, authenticated using (true) with check (true);

   alter publication supabase_realtime add table reservas_spa, bitacora;
   ========================================================== */

(function ($) {
  "use strict";

  /* ---------- 2) CONSTANTES Y ESTADO ---------- */
  const LS = {
    sesion: "warmi_sesion",
    carrito: "warmi_carrito",
    servicios: "warmi_servicios_local",
    reservas: "warmi_reservas_local",
    bitacora: "warmi_bitacora_local"
  };
  const AROMAS = [
    { id: "Lavanda Relajante", color: "#B794F4" },
    { id: "Eucalipto & Menta", color: "#68D391" },
    { id: "Rosas & Vainilla", color: "#F687B3" }
  ];
  const ESTADOS = ["Pendiente", "Confirmada", "Atendida"];
  const USUARIOS_LOCALES = [
    { email: "cliente@spawarmi.bo", password: "cliente123", nombre: "Cliente Spa Warmi", rol: "cliente" },
    { email: "admin@spawarmi.bo", password: "admin123", nombre: "Administradora Warmi", rol: "admin" }
  ];
  const EVENTOS_WEB_DEMO = [
    "Navegación: Visitante exploró categoría Masajes",
    "Consulta: Revisión de Ritual Andino Warmi (90 min)",
    "Interacción: Filtro de precios aplicado en vitrina",
    "Sistema: Sincronización de disponibilidad de cabinas",
    "Vitrina: Selección de esencia Lavanda Relajante"
  ];

  const configuradoSupabase =
    !/TU-PROYECTO/.test(SUPABASE_URL) && !/TU_SUPABASE/.test(SUPABASE_ANON_KEY) && window.supabase;
  const db = configuradoSupabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

  const estado = {
    usuario: null,
    servicios: [],
    origen: "json",
    cat: "Todos",
    busqueda: "",
    pMin: 0,
    pMax: Infinity,
    carrito: [],
    reservas: [],
    logSesion: [],
    canal: null
  };

  /* ---------- 3) UTILIDADES ---------- */
  const leerLS = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } };
  const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const bs = (n) => "Bs " + Number(n || 0).toLocaleString("es-BO");
  const pad = (n) => String(n).padStart(2, "0");
  const horaActual = () => { const d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); };
  const fechaCorta = (iso) => { const d = iso ? new Date(iso) : new Date(); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
  const normalizar = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const slug = (s) => normalizar(s).replace(/\s+/g, "-");
  const esAdmin = () => estado.usuario && estado.usuario.rol === "admin";
  const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const esStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  function toast(msg, tipo) {
    const $t = $('<div class="warmi-toast"></div>').text(msg).addClass(tipo || "");
    $("#toasts").append($t);
    $t.hide().fadeIn(150).delay(2800).fadeOut(300, function () { $(this).remove(); });
  }

  /* ---------- 4) BITÁCORA (Date API, HH:MM:SS - Visible solo Admin) ---------- */
  async function registrar(tipo, accion) {
    const u = estado.usuario || { email: "anónimo", rol: "—" };
    const reg = { hora: horaActual(), usuario: u.email, rol: u.rol, tipo: tipo, accion: accion };
    estado.logSesion.unshift(Object.assign({ fecha: new Date().toISOString() }, reg));
    estado.logSesion = estado.logSesion.slice(0, 60);
    if (esAdmin()) renderBitacoraAdmin();

    let enviado = false;
    if (db && navigator.onLine) {
      try {
        const { error } = await db.from("bitacora").insert(reg);
        if (error) throw error;
        enviado = true;
      } catch (e) { /* respaldo local */ }
    }
    if (!enviado) {
      const l = leerLS(LS.bitacora, []);
      l.unshift(Object.assign({ fecha: new Date().toISOString(), _local: true }, reg));
      guardarLS(LS.bitacora, l.slice(0, 300));
    }
    if (esAdmin() && $("#tab-auditoria").hasClass("activo")) refrescarAuditoria();
  }

  function renderBitacoraAdmin() {
    const l = estado.logSesion;
    $("#bitacoraLista").html(
      l.length
        ? l.map((r) => '<li class="log-' + esc(r.tipo) + '"><time>' + esc(r.hora) + "</time><span>" + esc(r.accion) + "</span></li>").join("")
        : '<li class="vacio">Sin eventos recientes en la página web</li>'
    );
    $("#bitacoraConteo").text(l.length);
    $("#bitacoraUltimo").text(l[0] ? l[0].hora + " · " + l[0].accion : "");
  }

  /* ---------- 5) CAPA DE DATOS (Supabase con respaldo local) ---------- */
  async function cargarServicios() {
    if (db) {
      try {
        const { data, error } = await db.from("servicios").select("*").order("id");
        if (error) throw error;
        if (data && data.length) { estado.servicios = data; estado.origen = "supabase"; return; }
      } catch (e) { console.warn("[Spa Warmi] Supabase servicios:", e.message || e); }
    }
    const local = leerLS(LS.servicios, null);
    if (local && local.length) { estado.servicios = local; estado.origen = "local"; return; }
    try {
      const r = await fetch("./servicios.json");
      estado.servicios = await r.json();
      estado.origen = "json";
    } catch (e) { estado.servicios = []; toast("No se pudo cargar el catálogo", "warn"); }
  }

  function payloadServicio(s) {
    return {
      nombre: s.nombre, categoria: s.categoria, precio: Number(s.precio) || 0, cupos: parseInt(s.cupos, 10) || 0,
      emoji: s.emoji || "🌸", duracion: s.duracion || "", beneficios: s.beneficios || "", descripcion: s.descripcion || "",
      activo: s.activo !== false
    };
  }

  async function persistirServicio(s) {
    const payload = payloadServicio(s);
    if (db && estado.origen === "supabase") {
      try {
        const q = s.id ? db.from("servicios").update(payload).eq("id", s.id) : db.from("servicios").insert(payload);
        const { error } = await q;
        if (error) throw error;
        await cargarServicios();
        return "supabase";
      } catch (e) { toast("Supabase no respondió: guardado localmente", "warn"); }
    }
    if (s.id) {
      const i = estado.servicios.findIndex((x) => String(x.id) === String(s.id));
      if (i >= 0) estado.servicios[i] = Object.assign({}, estado.servicios[i], payload);
    } else {
      estado.servicios.push(Object.assign({ id: Date.now() }, payload));
    }
    if (estado.origen === "json") estado.origen = "local";
    guardarLS(LS.servicios, estado.servicios);
    return "local";
  }

  async function borrarServicio(id) {
    if (db && estado.origen === "supabase") {
      try {
        const { error } = await db.from("servicios").delete().eq("id", id);
        if (error) throw error;
        await cargarServicios();
        return;
      } catch (e) { toast("Supabase no respondió: eliminado localmente", "warn"); }
    }
    estado.servicios = estado.servicios.filter((x) => String(x.id) !== String(id));
    if (estado.origen === "json") estado.origen = "local";
    guardarLS(LS.servicios, estado.servicios);
  }

  async function sembrarCatalogo() {
    if (!db) return;
    try {
      const r = await fetch("./servicios.json");
      const base = (await r.json()).map(payloadServicio);
      const { error } = await db.from("servicios").insert(base);
      if (error) throw error;
      await cargarServicios();
      renderCatalogoAdmin();
      toast("Catálogo sembrado en Supabase ✅", "ok");
    } catch (e) { toast("No se pudo sembrar: " + (e.message || e), "warn"); }
  }

  async function crearReserva(r) {
    if (db && navigator.onLine) {
      try {
        const { error } = await db.from("reservas_spa").insert(r);
        if (error) throw error;
        return "supabase";
      } catch (e) { console.warn("[Spa Warmi] reserva offline:", e.message || e); }
    }
    const l = leerLS(LS.reservas, []);
    l.unshift(Object.assign({ id: Date.now(), created_at: new Date().toISOString(), _local: true }, r));
    guardarLS(LS.reservas, l);
    return "local";
  }

  async function cargarReservas() {
    let lista = [];
    if (db) {
      try {
        const { data, error } = await db.from("reservas_spa").select("*").order("created_at", { ascending: false }).limit(200);
        if (error) throw error;
        lista = data || [];
      } catch (e) { console.warn("[Spa Warmi] reservas:", e.message || e); }
    }
    estado.reservas = lista.concat(leerLS(LS.reservas, []));
  }

  async function cambiarEstadoReserva(id, nuevo) {
    const local = leerLS(LS.reservas, []);
    const i = local.findIndex((p) => String(p.id) === String(id));
    if (i >= 0) { local[i].estado = nuevo; guardarLS(LS.reservas, local); return; }
    if (db) {
      const { error } = await db.from("reservas_spa").update({ estado: nuevo }).eq("id", id);
      if (error) throw error;
    }
  }

  async function cargarBitacoraAdmin() {
    let lista = [];
    if (db) {
      try {
        const { data, error } = await db.from("bitacora").select("*").order("created_at", { ascending: false }).limit(200);
        if (error) throw error;
        lista = data || [];
      } catch (e) { console.warn("[Spa Warmi] bitácora:", e.message || e); }
    }
    return lista.concat(leerLS(LS.bitacora, [])).sort((a, b) => new Date(b.created_at || b.fecha) - new Date(a.created_at || a.fecha));
  }

  async function sincronizar() {
    if (!db || !navigator.onLine) return;
    const lb = leerLS(LS.bitacora, []).filter((x) => x._local);
    if (lb.length) {
      try {
        const { error } = await db.from("bitacora").insert(lb.map((r) => ({ hora: r.hora, usuario: r.usuario, rol: r.rol, tipo: r.tipo, accion: r.accion })));
        if (!error) guardarLS(LS.bitacora, []);
      } catch (e) { /* noop */ }
    }
    const lr = leerLS(LS.reservas, []).filter((x) => x._local);
    if (lr.length) {
      try {
        const rows = lr.map((p) => ({ cliente_nombre: p.cliente_nombre, cliente_telefono: p.cliente_telefono, cliente_email: p.cliente_email, items: p.items, total: p.total, fecha_turno: p.fecha_turno, notas: p.notas, estado: p.estado }));
        const { error } = await db.from("reservas_spa").insert(rows);
        if (!error) { guardarLS(LS.reservas, []); toast("Reservas offline sincronizadas ✅", "ok"); }
      } catch (e) { /* noop */ }
    }
  }

  /* ---------- 6) LOGIN / SESIÓN ---------- */
  async function validarLogin(email, pass) {
    email = email.trim().toLowerCase();
    if (db && navigator.onLine) {
      try {
        const { data, error } = await db.from("usuarios").select("email,nombre,rol").eq("email", email).eq("password", pass).maybeSingle();
        if (error) throw error;
        return data ? { email: data.email, nombre: data.nombre, rol: data.rol === "admin" ? "admin" : "cliente" } : null;
      } catch (e) { console.warn("[Spa Warmi] login fallback local:", e.message || e); }
    }
    const u = USUARIOS_LOCALES.find((x) => x.email === email && x.password === pass);
    return u ? { email: u.email, nombre: u.nombre, rol: u.rol } : null;
  }

  function mostrarLogin() {
    $("#vista-cliente, #vista-admin").prop("hidden", true);
    $("#vista-login").prop("hidden", false);
    $("#userChip, #btnLogout").prop("hidden", true);
    $("#loginError").prop("hidden", true);
    $("#formLogin")[0].reset();
    $("#modoDatos").text(db ? "● Conectado a Supabase" : "● Modo demostración offline (sin claves de Supabase)");
  }

  async function iniciarApp() {
    const u = estado.usuario;
    $("#vista-login").prop("hidden", true);
    $("#userChip").text((u.rol === "admin" ? "🛠️ " : "👤 ") + (u.nombre || u.email)).prop("hidden", false);
    $("#btnLogout").prop("hidden", false);
    await cargarServicios();

    if (esAdmin()) {
      $("#vista-cliente").prop("hidden", true);
      $("#vista-admin").prop("hidden", false);
      activarTab("admin", "catalogo");
      limpiarFormServicio();
      renderCatalogoAdmin();
      $("#bitacora").toggleClass("collapsed", window.innerWidth < 768);
      renderBitacoraAdmin();
      suscribirRealtime();
      refrescarReservas();
    } else {
      $("#vista-admin").prop("hidden", true);
      $("#vista-cliente").prop("hidden", false);
      estado.carrito = leerLS(LS.carrito, []);
      activarTab("cliente", "vitrina");
      configurarSlider();
      renderVitrina(true);
      renderCarrito();
      $("#pNombre").val(u.nombre || "");
    }
    registrar(esAdmin() ? "admin" : "cliente", "Inició sesión (" + u.rol + ")");
    sincronizar();
  }

  function cerrarSesion() {
    registrar(esAdmin() ? "admin" : "cliente", "Cerró sesión");
    if (db && estado.canal) { db.removeChannel(estado.canal); estado.canal = null; }
    estado.usuario = null;
    estado.logSesion = [];
    try { localStorage.removeItem(LS.sesion); } catch (e) { /* noop */ }
    mostrarLogin();
  }

  /* ---------- 7) NAVEGACIÓN POR PESTAÑAS ---------- */
  function activarTab(vista, tab) {
    const $v = $("#vista-" + vista);
    $v.find(".warmi-nav [data-tab]").removeClass("activo").attr("aria-selected", "false")
      .filter('[data-tab="' + tab + '"]').addClass("activo").attr("aria-selected", "true");
    $v.find(".panel").removeClass("activo");
    $("#tab-" + tab).addClass("activo");

    if (tab === "reservas") refrescarReservas();
    if (tab === "auditoria") refrescarAuditoria();
    if (tab === "reserva") renderCarrito();
  }

  /* ---------- 8) CLIENTE: VITRINA ---------- */
  function visibles() { return estado.servicios.filter((s) => s.activo !== false); }

  function filtrados() {
    const q = normalizar(estado.busqueda);
    return visibles().filter((s) =>
      (estado.cat === "Todos" || s.categoria === estado.cat) &&
      Number(s.precio) >= estado.pMin && Number(s.precio) <= estado.pMax &&
      (!q || normalizar(s.nombre + " " + s.descripcion + " " + s.beneficios + " " + s.categoria).includes(q))
    );
  }

  function tarjetaHTML(s) {
    const bajo = Number(s.cupos) <= 0;
    return '<article class="servicio-card cat-' + slug(s.categoria) + '" data-accion="detalle" data-id="' + esc(s.id) + '" tabindex="0" aria-label="Ver detalle de ' + esc(s.nombre) + '">' +
      '<div class="sc-visual" aria-hidden="true">' + esc(s.emoji || "🌸") + "</div>" +
      '<div class="sc-body">' +
      '<span class="sc-cat">' + esc(s.categoria) + (s.duracion ? " · " + esc(s.duracion) : "") + "</span>" +
      '<h3 class="sc-nombre">' + esc(s.nombre) + "</h3>" +
      '<span class="sc-precio">' + bs(s.precio) + "</span>" +
      '<span class="sc-cupos ' + (bajo ? "bajo" : "") + '">' + (bajo ? "Previa coordinación" : s.cupos + " cupos hoy") + "</span>" +
      '<div class="sc-acciones">' +
      '<button type="button" class="btn-mini" data-accion="detalle" data-id="' + esc(s.id) + '">Ver</button>' +
      '<button type="button" class="btn-mini primario" data-accion="agregar-rapido" data-id="' + esc(s.id) + '">+ Reservar</button>' +
      "</div></div></article>";
  }

  function renderVitrina(animar) {
    const lista = filtrados();
    const $g = $("#gridServicios");
    $g.html(lista.length ? lista.map(tarjetaHTML).join("") : '<div class="vacio-estado">🌸 No encontramos tratamientos con esos filtros.</div>');
    if (animar) $g.children().hide().each(function (i) { $(this).delay(i * 35).fadeIn(220); });
    $("#contador").text(lista.length + (lista.length === 1 ? " tratamiento" : " tratamientos"));
  }

  function configurarSlider() {
    const precios = visibles().map((s) => Number(s.precio) || 0);
    const max = Math.max(300, Math.ceil(Math.max.apply(null, precios.concat([0])) / 50) * 50);
    estado.pMin = 0; estado.pMax = max;
    const $s = $("#sliderPrecio");
    if ($s.hasClass("ui-slider")) $s.slider("destroy");
    $("#precioLbl").text(bs(0) + " – " + bs(max));
    $s.slider({
      range: true, min: 0, max: max, step: 10, values: [0, max],
      slide: function (e, ui) {
        estado.pMin = ui.values[0]; estado.pMax = ui.values[1];
        $("#precioLbl").text(bs(ui.values[0]) + " – " + bs(ui.values[1]));
        renderVitrina(false);
      },
      stop: function (e, ui) { registrar("cliente", "Filtró tarifa " + bs(ui.values[0]) + " – " + bs(ui.values[1])); }
    });
  }

  /* ---------- 9) CLIENTE: DETALLE (jQuery UI Dialog) ---------- */
  function abrirDetalle(id) {
    const s = estado.servicios.find((x) => String(x.id) === String(id));
    if (!s) return;
    registrar("cliente", "Consultó tratamiento: " + s.nombre);

    const aromas = AROMAS.map((a, i) =>
      '<div class="aroma-op"><input type="radio" name="aroma" id="ar' + i + '" value="' + esc(a.id) + '"' + (i === 0 ? " checked" : "") + ">" +
      '<label for="ar' + i + '"><span class="sw" style="background:' + a.color + '"></span>' + esc(a.id) + "</label></div>").join("");

    const html =
      '<div class="dlg-visual cat-' + slug(s.categoria) + '" aria-hidden="true">' + esc(s.emoji || "🌸") + "</div>" +
      '<div class="dlg-precio">' + bs(s.precio) + "</div>" +
      '<p class="mb-1">' + esc(s.descripcion) + "</p>" +
      '<ul class="dlg-specs">' +
      "<li><span>Categoría</span><span>" + esc(s.categoria) + "</span></li>" +
      "<li><span>Duración</span><span>" + esc(s.duracion || "60 min") + "</span></li>" +
      "<li><span>Beneficios</span><span>" + esc(s.beneficios || "Relajación integral") + "</span></li>" +
      "<li><span>Disponibilidad</span><span>" + (Number(s.cupos) > 0 ? s.cupos + " cupos hoy" : "Previa coordinación") + "</span></li></ul>" +
      '<strong style="font-size:.8rem">Esencia / Aromaterapia</strong><div class="aromas">' + aromas + "</div>" +
      '<label for="dlgCant" class="form-label">Personas / Sesiones</label>' +
      '<input id="dlgCant" type="number" min="1" max="10" value="1" class="form-control form-control-sm" style="max-width:90px">';

    $("#dlgDetalle").html(html).dialog({
      modal: true, title: s.nombre, resizable: false, draggable: false,
      width: Math.min(480, $(window).width() - 20),
      classes: { "ui-dialog": "warmi-dialog" },
      show: { effect: "fade", duration: 150 }, hide: { effect: "fade", duration: 100 },
      buttons: [
        {
          text: "Añadir a mi reserva",
          click: function () {
            const aroma = $('#dlgDetalle input[name="aroma"]:checked').val() || AROMAS[0].id;
            const cant = Math.min(10, Math.max(1, parseInt($("#dlgCant").val(), 10) || 1));
            agregarAlCarrito(s.id, aroma, cant);
            $(this).dialog("close");
          }
        },
        { text: "Cerrar", click: function () { $(this).dialog("close"); } }
      ],
      close: function () { $(this).dialog("destroy"); }
    });
  }

  /* ---------- 10) CLIENTE: RESERVA / CARRITO ---------- */
  function guardarCarrito() { guardarLS(LS.carrito, estado.carrito); renderCarrito(); }

  function agregarAlCarrito(id, aroma, cant) {
    const s = estado.servicios.find((x) => String(x.id) === String(id));
    if (!s) return;
    const clave = s.id + "|" + aroma;
    const ex = estado.carrito.find((i) => i.clave === clave);
    if (ex) ex.cant += cant;
    else estado.carrito.push({ clave: clave, id: s.id, nombre: s.nombre, emoji: s.emoji || "🌸", categoria: s.categoria, precio: Number(s.precio), aroma: aroma, cant: cant });
    guardarCarrito();
    registrar("cliente", "Agregó " + cant + " × " + s.nombre + " (" + aroma + ")");
    toast("✔ " + s.nombre + " añadido a tu reserva", "ok");
  }

  function renderCarrito() {
    const c = estado.carrito;
    const sesiones = c.reduce((s, i) => s + i.cant, 0);
    const total = c.reduce((s, i) => s + i.precio * i.cant, 0);
    $("#badgeCarrito").text(sesiones).prop("hidden", !sesiones);
    $("#carritoTotal").text(bs(total));

    $("#listaCarrito").html(c.length
      ? c.map((i) =>
        '<div class="item-cot"><div class="ic-emoji">' + esc(i.emoji) + "</div>" +
        '<div><div class="ic-nombre">' + esc(i.nombre) + '</div><div class="ic-aroma">' + esc(i.aroma) + " · " + bs(i.precio) + " c/u</div>" +
        '<div class="ic-ctrl"><button type="button" class="btn-icon" data-accion="cant-menos" data-clave="' + esc(i.clave) + '" aria-label="Menos">−</button>' +
        "<span>" + i.cant + '</span><button type="button" class="btn-icon" data-accion="cant-mas" data-clave="' + esc(i.clave) + '" aria-label="Más">+</button></div></div>' +
        '<div><div class="ic-precio">' + bs(i.precio * i.cant) + '</div><button type="button" class="ic-quitar" data-accion="quitar" data-clave="' + esc(i.clave) + '">Quitar</button></div></div>').join("")
      : '<div class="estado-vacio">Aún no elegiste tratamientos.<br><button type="button" class="btn-mini mt-2" data-accion="tab" data-vista="cliente" data-tab="vitrina">Explorar tratamientos</button></div>');
  }

  function mensajeWhatsApp(d, total) {
    const lineas = estado.carrito.map((i) => "• " + i.cant + " × " + i.nombre + " (" + i.aroma + ") — " + bs(i.precio * i.cant));
    return ["*Nueva reserva – Spa Warmi*", "", "Cliente: " + d.nombre, "Celular: " + d.telefono, "Fecha/Turno: " + d.fechaTurno, "", "*Tratamientos*"]
      .concat(lineas)
      .concat(["", "*Total estimado: " + bs(total) + "*", d.notas ? "Notas: " + d.notas : ""])
      .filter((l, idx, arr) => !(l === "" && arr[idx - 1] === ""))
      .join("\n");
  }

  async function enviarReserva(form) {
    if (!estado.carrito.length) { toast("Selecciona al menos un tratamiento", "warn"); return; }
    $(form).addClass("was-validated");
    if (!form.checkValidity()) { toast("Revisa los campos marcados", "warn"); return; }

    const d = {
      nombre: $("#pNombre").val().trim(), telefono: $("#pTelefono").val().trim(),
      fechaTurno: $("#pFechaTurno").val().trim(), notas: $("#pNotas").val().trim()
    };
    const total = estado.carrito.reduce((s, i) => s + i.precio * i.cant, 0);
    const msg = mensajeWhatsApp(d, total);

    if (/X{4,}/.test(NUMERO_WHATSAPP_SPA)) toast("Configura NUMERO_WHATSAPP_SPA en script.js", "warn");
    window.open("https://wa.me/" + NUMERO_WHATSAPP_SPA + "?text=" + encodeURIComponent(msg), "_blank", "noopener");

    const modo = await crearReserva({
      cliente_nombre: d.nombre, cliente_telefono: d.telefono, cliente_email: estado.usuario.email,
      items: estado.carrito.map((i) => ({ id: i.id, nombre: i.nombre, aroma: i.aroma, cant: i.cant, precio: i.precio })),
      total: total, fecha_turno: d.fechaTurno, notas: d.notas, estado: "Pendiente"
    });
    registrar("cliente", "Agendó reserva por " + bs(total) + " (" + (modo === "supabase" ? "Supabase" : "offline") + ")");
    toast(modo === "supabase" ? "Reserva registrada ✅" : "Sin conexión: guardada en tu dispositivo ✅", "ok");

    estado.carrito = [];
    guardarCarrito();
    form.reset();
    $(form).removeClass("was-validated");
    $("#pNombre").val(estado.usuario.nombre || "");
  }

  /* ---------- 11) ADMIN: CATÁLOGO (CRUD) ---------- */
  function renderCatalogoAdmin() {
    $("#avisoSembrar").prop("hidden", !(db && estado.origen !== "supabase"));
    const filas = estado.servicios.map((s) =>
      "<tr><td>" + esc(s.emoji || "🌸") + " <strong>" + esc(s.nombre) + "</strong></td>" +
      "<td>" + esc(s.categoria) + "</td>" +
      '<td><input type="number" min="0" step="10" class="form-control inline-edit" data-id="' + esc(s.id) + '" data-campo="precio" value="' + Number(s.precio) + '" aria-label="Precio de ' + esc(s.nombre) + '"></td>' +
      '<td><input type="number" min="0" step="1" class="form-control inline-edit" data-id="' + esc(s.id) + '" data-campo="cupos" value="' + Number(s.cupos) + '" aria-label="Cupos de ' + esc(s.nombre) + '"></td>' +
      '<td><span class="etiqueta ' + (s.activo !== false ? "ok" : "off") + '">' + (s.activo !== false ? "Visible" : "Oculto") + "</span></td>" +
      '<td class="acciones">' +
      '<button type="button" class="btn-mini" data-accion="editar-servicio" data-id="' + esc(s.id) + '">Editar</button> ' +
      '<button type="button" class="btn-mini" data-accion="toggle-servicio" data-id="' + esc(s.id) + '">' + (s.activo !== false ? "Ocultar" : "Mostrar") + "</button> " +
      '<button type="button" class="btn-mini" style="color:#B91C1C" data-accion="eliminar-servicio" data-id="' + esc(s.id) + '">Eliminar</button></td></tr>').join("");
    $("#tbodyServicios").html(filas || '<tr><td colspan="6" class="text-center text-muted py-3">Sin tratamientos</td></tr>');
  }

  function limpiarFormServicio() {
    const f = $("#formServicio")[0];
    f.reset();
    $("#fId").val("");
    $("#fEmoji").val("🌸");
    $("#fCupos").val(5);
    $("#fActivo").prop("checked", true);
    $(f).removeClass("was-validated");
    $("#formServicioTitulo").text("➕ Nuevo tratamiento");
  }

  function editarServicio(id) {
    const s = estado.servicios.find((x) => String(x.id) === String(id));
    if (!s) return;
    $("#fId").val(s.id); $("#fNombre").val(s.nombre); $("#fEmoji").val(s.emoji || "🌸");
    $("#fCategoria").val(s.categoria); $("#fPrecio").val(s.precio); $("#fCupos").val(s.cupos);
    $("#fDuracion").val(s.duracion || ""); $("#fBeneficios").val(s.beneficios || ""); $("#fDescripcion").val(s.descripcion || "");
    $("#fActivo").prop("checked", s.activo !== false);
    $("#formServicioTitulo").text("✏️ Editando: " + s.nombre);
    $("#fNombre").trigger("focus");
  }

  async function guardarFormServicio(form) {
    $(form).addClass("was-validated");
    if (!form.checkValidity()) { toast("Revisa los campos marcados", "warn"); return; }
    const id = $("#fId").val();
    const s = {
      id: id || null, nombre: $("#fNombre").val().trim(), emoji: $("#fEmoji").val().trim() || "🌸",
      categoria: $("#fCategoria").val(), precio: $("#fPrecio").val(), cupos: $("#fCupos").val(),
      duracion: $("#fDuracion").val().trim(), beneficios: $("#fBeneficios").val().trim(),
      descripcion: $("#fDescripcion").val().trim(), activo: $("#fActivo").is(":checked")
    };
    await persistirServicio(s);
    registrar("admin", (id ? "Editó" : "Creó") + " tratamiento: " + s.nombre + " (" + bs(s.precio) + ")");
    toast(id ? "Tratamiento actualizado ✅" : "Tratamiento creado ✅", "ok");
    limpiarFormServicio();
    renderCatalogoAdmin();
  }

  /* ---------- 12) ADMIN: RESERVAS ---------- */
  function telWhatsApp(t) {
    const n = String(t || "").replace(/\D/g, "");
    return n.length <= 8 ? "591" + n : n;
  }
  const claseEstado = (e) => (e === "Atendida" ? "est-atendida" : e === "Confirmada" ? "est-confirmada" : "est-pendiente");

  function actualizarBadgeReservas() {
    const n = estado.reservas.filter((p) => p.estado === "Pendiente").length;
    $("#badgeReservas").text(n).prop("hidden", !n);
  }

  function renderReservas() {
    const filas = estado.reservas.map((p) => {
      const items = (Array.isArray(p.items) ? p.items : []).map((i) => i.cant + "× " + i.nombre + " (" + i.aroma + ")").join(", ");
      const wa = "https://wa.me/" + telWhatsApp(p.cliente_telefono) + "?text=" +
        encodeURIComponent("Hola " + (p.cliente_nombre || "") + ", te escribimos de Spa Warmi para confirmar tu reserva #" + p.id + ".");
      return "<tr><td>" + esc(p.id) + "</td><td>" + esc(fechaCorta(p.created_at)) + "</td>" +
        "<td><strong>" + esc(p.cliente_nombre) + "</strong><br><small>" + esc(p.cliente_telefono) + "</small></td>" +
        '<td class="det-items">' + esc(items) + (p.fecha_turno ? "<br><em>Turno: " + esc(p.fecha_turno) + "</em>" : "") + (p.notas ? "<br><em>Notas: " + esc(p.notas) + "</em>" : "") + "</td>" +
        "<td><strong>" + bs(p.total) + "</strong></td>" +
        '<td><select class="form-select form-select-sm sel-estado ' + claseEstado(p.estado) + '" data-id="' + esc(p.id) + '" aria-label="Estado de reserva ' + esc(p.id) + '">' +
        ESTADOS.map((e) => "<option" + (e === p.estado ? " selected" : "") + ">" + e + "</option>").join("") + "</select></td>" +
        '<td><a class="btn-wa" data-accion="wa-cliente" data-id="' + esc(p.id) + '" href="' + wa + '" target="_blank" rel="noopener">WhatsApp</a></td></tr>';
    }).join("");
    $("#tbodyReservas").html(filas || '<tr><td colspan="7" class="text-center text-muted py-4">Aún no hay reservas.</td></tr>');
    actualizarBadgeReservas();
  }

  async function refrescarReservas() { await cargarReservas(); renderReservas(); }

  /* ---------- 13) ADMIN: AUDITORÍA ---------- */
  async function refrescarAuditoria() {
    const lista = await cargarBitacoraAdmin();
    $("#tbodyAudit").html(lista.slice(0, 200).map((r) =>
      "<tr><td><strong>" + esc(r.hora) + "</strong></td><td>" + esc(fechaCorta(r.created_at || r.fecha)) + "</td>" +
      "<td>" + esc(r.usuario) + '</td><td><span class="etiqueta ' + (r.rol === "admin" ? "admin" : "cliente") + '">' + esc(r.rol) + "</span></td>" +
      '<td><span class="etiqueta ' + (r.tipo === "web" ? "web" : r.tipo === "admin" ? "admin" : "cliente") + '">' + esc(r.tipo) + "</span></td>" +
      "<td>" + esc(r.accion) + "</td></tr>").join("") ||
      '<tr><td colspan="6" class="text-center text-muted py-4">Sin registros todavía.</td></tr>');
  }

  function suscribirRealtime() {
    if (db && !estado.canal) {
      try {
        estado.canal = db.channel("warmi-admin")
          .on("postgres_changes", { event: "*", schema: "public", table: "reservas_spa" }, () => {
            if ($("#tab-reservas").hasClass("activo")) refrescarReservas();
            else { cargarReservas().then(actualizarBadgeReservas); toast("📅 Nueva actividad en reservas"); }
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "bitacora" }, () => {
            if ($("#tab-auditoria").hasClass("activo")) refrescarAuditoria();
          })
          .subscribe();
      } catch (e) { console.warn("[Spa Warmi] realtime:", e.message || e); }
    }
  }
  window.addEventListener("storage", (e) => {
    if (!esAdmin()) return;
    if (e.key === LS.reservas && $("#tab-reservas").hasClass("activo")) refrescarReservas();
    if (e.key === LS.bitacora && $("#tab-auditoria").hasClass("activo")) refrescarAuditoria();
  });

  /* ---------- 14) DELEGACIÓN DE EVENTOS ---------- */
  $(document).on("click", "[data-accion]", function (e) {
    const $el = $(e.target).closest("[data-accion]");
    const accion = $el.data("accion");
    const id = $el.data("id");
    const clave = $el.data("clave");

    switch (accion) {
      case "login-demo":
        $("#loginEmail").val($el.data("email"));
        $("#loginPass").val($el.data("pass"));
        $("#formLogin").trigger("submit");
        break;
      case "logout": cerrarSesion(); break;
      case "instalar": instalarApp(); break;

      case "tab":
        activarTab($el.data("vista"), $el.data("tab"));
        registrar(esAdmin() ? "admin" : "cliente", "Abrió pestaña: " + $el.data("tab"));
        break;

      case "filtro":
        estado.cat = $el.data("cat");
        $(".chip").removeClass("activo");
        $el.addClass("activo");
        renderVitrina(true);
        registrar("cliente", "Filtró categoría: " + estado.cat);
        break;
      case "detalle": abrirDetalle(id); break;
      case "agregar-rapido": agregarAlCarrito(id, AROMAS[0].id, 1); break;

      case "cant-mas":
      case "cant-menos": {
        const it = estado.carrito.find((i) => i.clave === clave);
        if (it) {
          it.cant = Math.max(1, Math.min(10, it.cant + (accion === "cant-mas" ? 1 : -1)));
          guardarCarrito();
          registrar("cliente", "Cambió sesiones de " + it.nombre + " a " + it.cant);
        }
        break;
      }
      case "quitar": {
        const it = estado.carrito.find((i) => i.clave === clave);
        estado.carrito = estado.carrito.filter((i) => i.clave !== clave);
        guardarCarrito();
        if (it) registrar("cliente", "Quitó de la reserva: " + it.nombre);
        break;
      }
      case "vaciar-carrito":
        if (estado.carrito.length) { estado.carrito = []; guardarCarrito(); registrar("cliente", "Vació su selección"); }
        break;

      case "toggle-bitacora": {
        const $b = $("#bitacora").toggleClass("collapsed");
        $el.attr("aria-expanded", String(!$b.hasClass("collapsed")));
        break;
      }
      case "web-sim":
        registrar("web", "Bitácora Web › " + EVENTOS_WEB_DEMO[Math.floor(Math.random() * EVENTOS_WEB_DEMO.length)]);
        break;

      case "nuevo-servicio": limpiarFormServicio(); break;
      case "editar-servicio": editarServicio(id); break;
      case "toggle-servicio": {
        const s = estado.servicios.find((x) => String(x.id) === String(id));
        if (s) {
          persistirServicio(Object.assign({}, s, { activo: s.activo === false })).then(() => {
            registrar("admin", (s.activo === false ? "Mostró" : "Ocultó") + " tratamiento: " + s.nombre);
            renderCatalogoAdmin();
          });
        }
        break;
      }
      case "eliminar-servicio": {
        const s = estado.servicios.find((x) => String(x.id) === String(id));
        if (s && window.confirm("¿Eliminar definitivamente “" + s.nombre + "”?")) {
          borrarServicio(id).then(() => { registrar("admin", "Eliminó tratamiento: " + s.nombre); renderCatalogoAdmin(); });
        }
        break;
      }
      case "sembrar": sembrarCatalogo(); break;
      case "refrescar-reservas": refrescarReservas(); break;
      case "refrescar-audit": refrescarAuditoria(); break;
      case "wa-cliente": registrar("admin", "Contactó por WhatsApp la reserva #" + id); break;
      default: break;
    }
  });

  $(document).on("change", ".inline-edit", async function () {
    const $i = $(this);
    const s = estado.servicios.find((x) => String(x.id) === String($i.data("id")));
    const valor = Math.max(0, Number($i.val()) || 0);
    if (!s) return;
    await persistirServicio(Object.assign({}, s, { [$i.data("campo")]: valor }));
    registrar("admin", "Actualizó " + $i.data("campo") + " de " + s.nombre + " → " + valor);
    toast("Guardado ✔", "ok");
    renderCatalogoAdmin();
  });

  $(document).on("change", ".sel-estado", async function () {
    const $s = $(this);
    const id = $s.data("id");
    const nuevo = $s.val();
    try {
      await cambiarEstadoReserva(id, nuevo);
      $s.removeClass("est-pendiente est-confirmada est-atendida").addClass(claseEstado(nuevo));
      const p = estado.reservas.find((x) => String(x.id) === String(id));
      if (p) p.estado = nuevo;
      actualizarBadgeReservas();
      registrar("admin", "Reserva #" + id + " → " + nuevo);
    } catch (err) { toast("No se pudo cambiar el estado", "warn"); refrescarReservas(); }
  });

  $(document).on("keydown", ".servicio-card", function (e) {
    if (e.key === "Enter" && e.target === this) { e.preventDefault(); abrirDetalle($(this).data("id")); }
  });

  $(document).on("keydown", function (e) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if ($(e.target).is("input, textarea, select, [contenteditable]") || $(e.target).closest(".ui-slider").length) return;
    if ($(".ui-dialog:visible").length || $(".modal.show").length) return;
    const $tabs = $(".vista:not([hidden]) .warmi-nav [data-tab]");
    if (!$tabs.length) return;
    const i = $tabs.index($tabs.filter(".activo"));
    const n = (i + (e.key === "ArrowRight" ? 1 : -1) + $tabs.length) % $tabs.length;
    $tabs.eq(n).trigger("click").trigger("focus");
  });

  /* ---------- 15) FORMULARIOS Y BUSCADOR ---------- */
  $("#formLogin").on("submit", async function (e) {
    e.preventDefault();
    const email = $("#loginEmail").val();
    const pass = $("#loginPass").val();
    const $err = $("#loginError").prop("hidden", true);
    if (!email || !pass) { $err.text("Ingresa tu correo y contraseña.").prop("hidden", false); return; }

    const $btn = $("#btnLogin").prop("disabled", true).text("Verificando...");
    const u = await validarLogin(email, pass);
    $btn.prop("disabled", false).text("Ingresar");
    if (!u) {
      $err.text("Credenciales inválidas.").prop("hidden", false);
      return;
    }
    estado.usuario = u;
    guardarLS(LS.sesion, u);
    iniciarApp();
  });

  $("#formReserva").on("submit", function (e) { e.preventDefault(); enviarReserva(this); });
  $("#formServicio").on("submit", function (e) { e.preventDefault(); guardarFormServicio(this); });

  $("#formBitacoraWeb").on("submit", function (e) {
    e.preventDefault();
    const txt = $("#bitacoraWebInput").val().trim();
    if (!txt) return;
    registrar("web", "Bitácora Web › " + txt);
    $("#bitacoraWebInput").val("");
  });

  $("#buscador")
    .on("input", function () { estado.busqueda = $(this).val(); renderVitrina(false); })
    .on("change", function () { if ($(this).val().trim()) registrar("cliente", "Buscó: " + $(this).val().trim()); });

  /* ---------- 16) PWA: INSTALACIÓN, OFFLINE Y SERVICE WORKER ---------- */
  let promptInstalacion = null;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    promptInstalacion = e;
    $("#btnInstalar").prop("hidden", false);
  });
  window.addEventListener("appinstalled", () => {
    promptInstalacion = null;
    $("#btnInstalar").prop("hidden", true);
    toast("¡Spa Warmi instalada! 🌸", "ok");
    registrar(esAdmin() ? "admin" : "cliente", "Instaló la app (PWA)");
  });

  async function instalarApp() {
    if (promptInstalacion) {
      promptInstalacion.prompt();
      const r = await promptInstalacion.userChoice;
      registrar(esAdmin() ? "admin" : "cliente", "Instalación PWA: " + r.outcome);
      promptInstalacion = null;
      $("#btnInstalar").prop("hidden", true);
    } else if (esIOS()) {
      new bootstrap.Modal(document.getElementById("modalIOS")).show();
    } else {
      toast("Usa el menú del navegador → “Instalar aplicación”.");
    }
  }

  function actualizarRed() {
    const on = navigator.onLine;
    $("#estadoRed").toggleClass("online", on).toggleClass("offline", !on).text(on ? "● En línea" : "● Sin conexión");
  }
  window.addEventListener("online", () => { actualizarRed(); toast("Conexión restablecida", "ok"); sincronizar(); });
  window.addEventListener("offline", () => { actualizarRed(); toast("Sin conexión: modo offline activo", "warn"); });

  if ("serviceWorker" in navigator && (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname))) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js")
        .then((reg) => console.log("[Spa Warmi] Service Worker activo:", reg.scope))
        .catch((err) => console.warn("[Spa Warmi] Service Worker falló:", err));
    });
  }

  /* ---------- 17) ARRANQUE ---------- */
  $(function () {
    actualizarRed();
    if (esIOS() && !esStandalone()) $("#btnInstalar").prop("hidden", false);

    const s = leerLS(LS.sesion, null);
    if (s && s.email && (s.rol === "admin" || s.rol === "cliente")) {
      estado.usuario = s;
      iniciarApp();
    } else {
      mostrarLogin();
    }
  });
})(jQuery);
