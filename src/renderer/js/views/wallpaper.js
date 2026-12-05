// Aba Papel de Parede: ajustes do papel de parede animado + a biblioteca de mídia do Hydraflow (imagens, GIFs e
// vídeos copiados para dentro do app — ver src/main/library.js). Quem desenha o fundo é um processo à parte
// (src/wallpaper); aqui só se escolhe o arquivo e os ajustes. Só a prateleira 'wallpaper' da biblioteca aparece aqui:
// as imagens da tela do watercooler moram na aba Liquid Cooler (views/cooler.js).
import { h, switchEl, toast, icon as ico } from '../ui.js';
import { t } from '../i18n.js';
import { libraryPanel } from '../library.js';

export function renderWallpaper(root) {
  let w = null, disposed = false;
  const settings = h('div');
  const libBody = h('div');
  const page = h('div', { class: 'page' },
    h('div', { class: 'page-head compact' }, h('h1', {}, t('wallpaper.title')), h('div', { class: 'grow' }),
      h('button', { class: 'btn sm primary', onclick: () => panel.add() }, ico('plus'), t('library.addFiles'))),
    h('div', { class: 'page-sub', style: { padding: '0 28px 4px' } }, t('wallpaper.subtitle')),
    h('div', { class: 'page-body' }, settings, libBody));
  root.append(page);

  async function patch(p) { w = await window.api.wallpaper.set(p); renderSettings(); }
  const panel = libraryPanel({
    scope: 'wallpaper', page, emptyText: t('wallpaper.emptyText'), useLabel: t('library.useWallpaper'),
    isActive: (lib, item) => lib.usage.wallpaper === item.id && lib.usage.wallpaperOn,
    use: async item => { await patch({ item: item.id, enabled: true }); toast(t('wallpaper.applied')); panel.refresh(); },
    moveTo: { scope: 'cooler', label: t('library.moveToCooler'), done: t('library.movedToCooler') },
    // o papel de parede em uso pode ter sido excluído: os ajustes mostram o estado novo
    onChange: () => { if (w) window.api.wallpaper.get().then(x => { w = x; renderSettings(); }); }
  });
  libBody.append(panel.el);

  function renderSettings() {
    if (disposed || !w) return;
    settings.replaceChildren(h('div', { class: 'panel wp-bar' },
      h('div', { class: 'param' }, h('label', {}, t('wallpaper.enabled')),
        switchEl(!!(w.enabled && w.file), v => {
          if (v && !w.file) { toast(t('wallpaper.pickFirst')); renderSettings(); return; }
          patch({ enabled: v }).then(panel.refresh);
        }, t('wallpaper.enabledLabel'))),
      h('div', { class: 'param' }, h('label', {}, t('wallpaper.fit')),
        h('select', { class: 'input', 'aria-label': t('wallpaper.fit'), onchange: e => patch({ fit: e.target.value }) },
          [['cover', t('wallpaper.fitCover')], ['fill', t('wallpaper.fitFill')], ['contain', t('wallpaper.fitContain')]]
            .map(([v, l]) => h('option', { value: v, selected: (w.fit || 'cover') === v }, l)))),
      h('div', { class: 'param' }, h('label', {}, t('wallpaper.pauseFullscreen')),
        switchEl(!!w.pauseFullscreen, v => patch({ pauseFullscreen: v }), t('wallpaper.pauseFullscreen'))),
      w.pauseFullscreen ? h('div', { class: 'param', title: t('wallpaper.pauseMaximizedHint') },
        h('label', {}, t('wallpaper.pauseMaximized')),
        switchEl(!!w.pauseMaximized, v => patch({ pauseMaximized: v }), t('wallpaper.pauseMaximized'))) : null,
      w.error ? h('div', { class: 'banner err', role: 'alert' }, ico('error'), h('span', { class: 'grow' }, w.error)) : null));
  }

  const off = window.api.wallpaper.onStatus(s => { if (w) { w = { ...w, ...s }; renderSettings(); } });
  window.api.wallpaper.get().then(x => { w = x; renderSettings(); });
  return () => { disposed = true; off(); panel.dispose(); };
}
