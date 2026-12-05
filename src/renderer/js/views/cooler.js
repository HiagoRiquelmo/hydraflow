// Aba Liquid Cooler: imagem (parada ou animada) na tela do cooler. Quem manda os quadros é coolerStream.js
// (funciona com a aba fechada); o driver fica no processo principal (src/main/coolerLcd.js).
// Layout (2.1), como a aba Papel de Parede: barra de ajustes no topo (com o estado da conexão numa pílula pequena —
// o texto completo aparece ao passar o mouse), a prévia da tela e a biblioteca própria do cooler (prateleira 'cooler').
import { app, on } from '../state.js';
import { h, slider, switchEl, toast, prompt, moreButton, searchBox, requiredName, icon as ico } from '../ui.js';
import { t, has } from '../i18n.js';
import { fmtBytes, importToast, removeItem, dropZone, mediaCard } from '../library.js';
import { setCooler } from '../coolerStream.js';

const SCOPE = 'cooler';
const FILTERS = ['all', 'animated', 'image'];

const fileUrl = f => 'file:///' + f.replace(/\\/g, '/').split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/');

// estados vindos de cooler:status (src/main/main.js): título em cooler.state.<estado>, texto em cooler.text.<estado>;
// os de falha trazem o detalhe em status.error (já no idioma escolhido)
const stateText = s => (has(`cooler.state.${s}`) ? s : 'missing');

/** Linhas de informação da tela conectada (modelo, porta, firmware). */
function deviceLines(d) {
  if (!d) return [];
  const kind = d.kind === 'hid' ? 'USB HID' : d.kind === 'serial' ? t('cooler.serial') : 'USB';
  return [
    d.name && t(d.untested ? 'cooler.modelUntested' : 'cooler.model', { name: d.name }),
    d.port && t('cooler.connection', { kind, port: d.port }),
    d.firmware && t('cooler.firmware', { firmware: d.firmware, hardware: d.hardware || '?', app: d.app || '?' }),
    d.width && t('cooler.resolution', { w: d.width, h: d.height })
  ].filter(Boolean);
}

export function renderCooler(root) {
  let disposed = false, status = { state: 'checking' }, lib = null, filter = 'all', q = '';
  const c = () => app.store.cooler;
  const bar = h('div');
  const previewBox = h('div');
  const libBody = h('div', { class: 'cooler-lib' });
  const page = h('div', { class: 'page' },
    h('div', { class: 'page-head compact' }, h('h1', {}, t('cooler.title')), h('div', { class: 'grow' }),
      h('button', { class: 'btn sm primary', title: t('cooler.addHint'), onclick: add }, ico('plus'), t('wallpaper.addFiles'))),
    h('div', { class: 'page-sub', style: { padding: '0 28px 4px' } }, t('cooler.subtitle')),
    h('div', { class: 'page-body' }, bar, h('div', { class: 'cooler-grid' }, previewBox, libBody)));
  root.append(page);
  dropZone(page, r => { lib = r; renderLibrary(); }, SCOPE);

  async function add() {
    const r = await window.api.library.import(true, SCOPE);
    importToast(r);
    lib = r; renderLibrary();
    if (r.added.length === 1 && !c().image) save({ item: r.added[0] }); // primeira imagem: já vai para a tela
  }
  async function refreshLibrary() { lib = await window.api.library.list(SCOPE); renderLibrary(); }

  async function check() {
    status = { state: 'checking' }; renderBar();
    status = await window.api.cooler.status().catch(e => ({ state: 'open', error: e.message }));
    renderBar();
  }
  async function save(p) {
    await setCooler(p); // a tela redesenha pelo evento 'cooler'
    if ('enabled' in p) check(); // ligar/desligar muda o estado da conexão
  }

  /** Pílula pequena com o estado da conexão; o texto inteiro (e o modelo, porta, firmware) vem no tooltip. */
  function connPill() {
    const s = stateText(status.state);
    const tone = status.state === 'connected' ? 'ok' : status.state === 'checking' || status.state === 'disabled' ? 'off' : 'err';
    const tip = [t('cooler.connectionTitle'), has(`cooler.text.${s}`) ? t(`cooler.text.${s}`) : '',
      status.error ? t('cooler.detail', { error: status.error }) : '', ...deviceLines(status.device),
      status.state === 'checking' ? '' : t('cooler.clickToCheck')].filter(Boolean).join('\n');
    return h('button', { class: `chip cooler-conn ${tone}`, title: tip, 'aria-label': `${t('cooler.connectionTitle')}: ${t(`cooler.state.${s}`)}`,
      disabled: status.state === 'checking', onclick: check },
      ico(status.state === 'connected' ? 'check' : status.state === 'checking' ? 'refresh' : 'error'), t(`cooler.state.${s}`));
  }

  function renderBar() {
    if (disposed) return;
    const cfg = c();
    bar.replaceChildren(h('div', { class: 'panel wp-bar cooler-bar' },
      h('div', { class: 'param' }, h('label', {}, t('cooler.show')),
        switchEl(cfg.enabled !== false, v => save({ enabled: v }), t('cooler.showLabel'))),
      h('div', { class: 'param', title: t('cooler.brightnessHint') }, h('label', {}, t('cooler.brightness')),
        slider({ min: 10, max: 100, value: cfg.brightness, suffix: '%', onChange: v => save({ brightness: v }) })),
      h('div', { class: 'row', style: { gap: '8px' } },
        h('button', { class: 'btn sm', title: t('cooler.rotateHint'), onclick: () => save({ rotation: (cfg.rotation + 90) % 360 }) }, ico('refresh'), t('cooler.rotate')),
        h('button', { class: 'btn sm', title: t('cooler.fitHint'), onclick: () => save({ fit: cfg.fit === 'contain' ? 'cover' : 'contain' }) }, cfg.fit === 'contain' ? t('cooler.fitCover') : t('cooler.fitContain'))),
      h('span', { class: 'grow' }),
      connPill()));
  }

  function renderPreview() {
    if (disposed) return;
    const cfg = c();
    const screen = h('div', { class: 'cooler-screen', style: { filter: `brightness(${cfg.brightness / 100})` } },
      cfg.image ? h('img', { src: fileUrl(cfg.image), alt: t('cooler.chosenImage'), style: { transform: `rotate(${cfg.rotation}deg)`, objectFit: cfg.fit } })
        : h('span', { class: 'dim' }, t('cooler.noImage')));
    previewBox.replaceChildren(h('div', { class: 'panel cooler-preview' }, h('h3', {}, t('cooler.preview')), screen));
  }

  function renderLibrary() {
    if (disposed || !lib) return;
    const counts = Object.fromEntries(FILTERS.map(f => [f, f === 'all' ? lib.items.length : lib.items.filter(i => i.kind === f).length]));
    const head = h('div', { class: 'toolbar compact', style: { alignItems: 'center' } },
      h('h3', { style: { margin: 0 } }, t('library.title')),
      h('div', { class: 'tabs' }, FILTERS.map(f => h('button', { class: `tab ${filter === f ? 'active' : ''}`, 'aria-pressed': String(filter === f),
        onclick: () => { filter = f; renderLibrary(); } }, t(`library.filter.${f}`), h('span', { class: 'n' }, counts[f])))),
      searchBox(q, t('effects.search'), v => { q = v; drawGrid(); }),
      h('span', { class: 'grow' }),
      h('span', { class: 'dim', title: t('library.storageHint') }, t('library.storage', { n: lib.items.length, size: fmtBytes(lib.totalBytes) })),
      moreButton([{ label: t('library.openFolder'), action: () => window.api.library.openFolder() }], { cls: 'btn icon ghost', alignRight: true }));
    const grid = h('div', { class: 'lib-grid' });
    libBody.replaceChildren(head, grid);
    function drawGrid() {
      const ql = q.trim().toLowerCase();
      const items = lib.items.filter(i => (filter === 'all' || i.kind === filter) && (!ql || i.name.toLowerCase().includes(ql)));
      if (!lib.items.length) {
        grid.replaceChildren(h('div', { class: 'empty' },
          h('div', { style: { fontSize: '18px', color: 'var(--text2)', marginBottom: '8px' } }, t('wallpaper.emptyTitle')),
          t('cooler.emptyText'),
          h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: add }, ico('plus'), t('common.add')))));
        return;
      }
      if (!items.length) { grid.replaceChildren(h('div', { class: 'empty' }, t('effects.nothingFound'))); return; }
      grid.replaceChildren(...items.map(item => {
        const onCooler = lib.usage.cooler === item.id;
        const use = async () => { if (onCooler) return; await save({ item: item.id }); toast(t('library.coolerSet')); refreshLibrary(); };
        return mediaCard(item, {
          usage: lib.usage, active: onCooler, onClick: use,
          menu: moreButton(() => [
            { label: t('library.useCooler'), disabled: onCooler, action: use },
            { label: t('library.moveToWallpaper'), disabled: onCooler, action: async () => { lib = await window.api.library.move(item.id, SCOPE, 'wallpaper'); toast(t('library.movedToWallpaper')); renderLibrary(); } },
            { label: t('effects.renameMenu'), action: async () => { const n = await prompt(t('library.renameTitle'), { value: item.name, validate: requiredName }); if (n) { lib = await window.api.library.rename(item.id, n, SCOPE); renderLibrary(); } } },
            '-',
            { label: t('library.removeMenu'), action: async () => { const r = await removeItem(item, SCOPE); if (r) { lib = r; renderLibrary(); } } }
          ], { cls: 'star more' })
        });
      }));
    }
    drawGrid();
  }

  // o principal avisa quando conecta ou cai (reconexão automática): a tela acompanha sem precisar clicar
  const off = window.api.cooler.onState(s => {
    if (s.connected && status.state !== 'connected') { status = { state: 'connected', device: s.device }; renderBar(); }
    else if (!s.connected && status.state === 'connected') { status = s.error && s.error.code !== 'missing' ? { state: s.error.code, device: s.device, error: s.error.message } : { state: 'missing' }; renderBar(); }
  });
  // ajustes mudados (aqui ou a imagem em uso foi excluída): barra, prévia e selo "No cooler" acompanham
  const offCooler = on('cooler', () => { renderBar(); renderPreview(); refreshLibrary(); });
  renderBar(); renderPreview(); check(); refreshLibrary();
  return () => { disposed = true; off(); offCooler(); };
}
