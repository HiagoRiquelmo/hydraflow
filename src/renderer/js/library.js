// Partes da biblioteca de mídia usadas por mais de uma tela (Papel de Parede e Watercooler):
// miniaturas paradas, tamanho em texto, importação e exclusão com aviso de uso.
import { h, toast, confirmDialog, prompt, moreButton, searchBox, requiredName, emptyState, icon as ico } from './ui.js';
import { t, fmtNumber } from './i18n.js';

/** "230 MB", "1,2 GB" no formato do idioma. */
export function fmtBytes(n) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = n || 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${fmtNumber(v, { maximumFractionDigits: v < 10 && i ? 1 : 0 })} ${units[i]}`;
}

// Miniatura PNG parada, gerada uma vez pelo processo principal (miniaturas do próprio Windows: vídeo, GIF e imagem)
// e guardada pela biblioteca: a grade não fica tocando GIFs e vídeos (isso gastava CPU com a aba aberta).
let thumbQueue = Promise.resolve();
/** URL da miniatura (gera e guarda se ainda não existe). Uma por vez. */
function thumbFor(item) {
  if (item.thumb) return Promise.resolve(item.thumb);
  const job = thumbQueue.then(() => window.api.library.thumb(item.id));
  thumbQueue = job.catch(() => null);
  return job.then(url => { if (url) item.thumb = url; return url; });
}

/** Resumo de uma importação, em um aviso. */
export function importToast(r) {
  const parts = [];
  if (r.added.length) parts.push(t('library.added', { n: r.added.length }));
  if (r.duplicates.length) parts.push(t('library.duplicates', { n: r.duplicates.length }));
  if (r.skipped.length) parts.push(t('library.skipped', { n: r.skipped.length }));
  if (parts.length) toast(parts.join(' · '), r.skipped.length && !r.added.length ? 'err' : '');
}

/** Exclui um item, avisando antes; se estiver em uso, explica o que vai desligar. Devolve a resposta da biblioteca ou null. */
export async function removeItem(item, scope) {
  if (!await confirmDialog(t('library.removeTitle'), t('library.removeText', { name: item.name }), t('common.delete'), true)) return null;
  let r = await window.api.library.remove(item.id, false, scope);
  if (!r.ok && r.inUse) {
    const where = r.inUse.map(u => t(`library.usedBy.${u}`)).join(t('library.and'));
    if (!await confirmDialog(t('library.inUseTitle'), t('library.inUseText', { where }), t('library.removeAnyway'), true)) return null;
    r = await window.api.library.remove(item.id, true, scope);
  }
  if (!r.ok) { toast(r.error || t('library.removeFailed'), 'err'); return null; }
  toast(t('library.removed'));
  return r;
}

/** Aceita arquivos arrastados do Explorer para `el`; onImported recebe a resposta da biblioteca. */
export function dropZone(el, onImported, scope) {
  let depth = 0;
  el.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { depth++; el.classList.add('dropping'); } });
  el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('dropping'); } });
  el.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  el.addEventListener('drop', async e => {
    e.preventDefault(); depth = 0; el.classList.remove('dropping');
    const paths = [...(e.dataTransfer?.files || [])].map(f => window.api.library.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    toast(t('library.importing'));
    const r = await window.api.library.importPaths(paths, scope);
    importToast(r);
    onImported(r);
  });
}

/** Cartão de um item: miniatura, nome, tipo/tamanho, selos de uso e o menu de ações. */
export function mediaCard(item, { usage, onClick, menu, active }) {
  const thumb = h('div', { class: 'lib-thumb wp-thumb' });
  const setImg = url => { if (url) Object.assign(thumb.style, { backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center' }); };
  setImg(item.thumb);
  if (!item.thumb) thumbFor(item).then(setImg);
  const badges = [];
  if (usage?.wallpaper === item.id && usage.wallpaperOn) badges.push(h('span', { class: 'chip ok live' }, t('library.badgeWallpaper')));
  if (usage?.cooler === item.id && usage.coolerOn) badges.push(h('span', { class: 'chip ok live' }, t('library.badgeCooler')));
  if (badges.length) thumb.append(h('div', { class: 'state', style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, badges));
  if (item.kind === 'video') thumb.append(h('span', { class: 'lib-kind', 'aria-hidden': 'true' }, ico('play', 'fill')));
  if (menu) thumb.append(h('div', { class: 'thumb-tools' }, menu));
  const card = h('div', { class: `card lib-card clickable ${active ? 'active' : ''}`, role: 'button', tabindex: '0', 'aria-label': item.name,
    onclick: onClick, onkeydown: e => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick?.(); } } },
    thumb,
    h('div', { class: 'lib-body' }, h('div', { class: 'lib-title' }, item.name),
      h('div', { class: 'lib-desc' }, `${t(`library.kind.${item.kind}`)} · ${fmtBytes(item.size)}`)));
  return card;
}

const KINDS = ['video', 'animated', 'image'];

/**
 * A biblioteca de uma prateleira (Papel de Parede ou Watercooler): filtros por tipo, busca, espaço ocupado, a grade
 * e o menu de cada item. A tela diz o que está "em uso", como usar, para onde mover e o texto de vazio.
 *   scope        'wallpaper' | 'cooler'
 *   page         elemento que aceita arquivos arrastados
 *   isActive(lib, item), use(item) → promessa, useLabel, emptyText
 *   moveTo       { scope, label, done } (o item só oferece se a outra prateleira o aceita)
 *   onChange(lib) depois de cada carga (a tela pode redesenhar o que depende da lista)
 * Devolve { el, add, refresh, dispose }.
 */
export function libraryPanel({ scope, page, isActive, use, useLabel, emptyText, moveTo, onChange }) {
  let lib = null, filter = 'all', q = '', disposed = false;
  const el = h('div');
  const show = r => { lib = r; render(); onChange?.(lib); };
  const add = async () => { const r = await window.api.library.import(scope); importToast(r); show(r); };
  const refresh = async () => show(await window.api.library.list(scope));
  dropZone(page, show, scope);

  function render() {
    if (disposed || !lib) return;
    // só os tipos que a prateleira tem como aceitar (o cooler não tem "Vídeos")
    const filters = ['all', ...KINDS.filter(k => k !== 'video' || scope !== 'cooler')];
    const counts = Object.fromEntries(filters.map(f => [f, f === 'all' ? lib.items.length : lib.items.filter(i => i.kind === f).length]));
    const grid = h('div', { class: 'lib-grid' });
    el.replaceChildren(h('div', { class: 'toolbar compact', style: { alignItems: 'center' } },
      h('h3', { style: { margin: 0 } }, t('library.title')),
      h('div', { class: 'tabs' }, filters.map(f => h('button', { class: `tab ${filter === f ? 'active' : ''}`, 'aria-pressed': String(filter === f),
        onclick: () => { filter = f; render(); } }, t(`library.filter.${f}`), h('span', { class: 'n' }, counts[f])))),
      searchBox(q, t('library.search'), v => { q = v; drawGrid(); }),
      h('span', { class: 'grow' }),
      h('span', { class: 'dim', title: t('library.storageHint') }, t('library.storage', { n: lib.items.length, size: fmtBytes(lib.totalBytes) })),
      moreButton([{ label: t('library.openFolder'), action: () => window.api.library.openFolder() }], { cls: 'btn icon ghost', alignRight: true })), grid);

    function drawGrid() {
      if (!lib.items.length) {
        grid.replaceChildren(emptyState(t('library.emptyTitle'), emptyText, h('button', { class: 'btn primary', onclick: add }, ico('plus'), t('common.add'))));
        return;
      }
      const ql = q.trim().toLowerCase();
      const items = lib.items.filter(i => (filter === 'all' || i.kind === filter) && (!ql || i.name.toLowerCase().includes(ql)));
      if (!items.length) { grid.replaceChildren(emptyState(null, t('library.nothingFound'))); return; }
      grid.replaceChildren(...items.map(item => {
        const active = isActive(lib, item);
        const apply = async () => { if (!active) await use(item); };
        return mediaCard(item, {
          usage: lib.usage, active, onClick: apply,
          menu: moreButton(() => [
            { label: useLabel, disabled: active, action: apply },
            item.canGoTo?.includes(moveTo.scope) ? { label: moveTo.label, disabled: active, action: async () => { lib = await window.api.library.move(item.id, scope, moveTo.scope); toast(moveTo.done); render(); } } : null,
            { label: t('library.rename'), action: async () => { const n = await prompt(t('library.renameTitle'), { value: item.name, validate: requiredName }); if (n) show(await window.api.library.rename(item.id, n, scope)); } },
            '-',
            { label: t('library.removeMenu'), action: async () => { const r = await removeItem(item, scope); if (r) show(r); } }
          ], { cls: 'star more' })
        });
      }));
    }
    drawGrid();
  }

  const offLib = window.api.library.onChanged(refresh); // entrou mídia que vem com o app
  refresh();
  return { el, add, refresh, dispose: () => { disposed = true; offLib(); } };
}
