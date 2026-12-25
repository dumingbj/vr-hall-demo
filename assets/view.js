/* VR 展厅播放页逻辑（Pannellum） */
(function () {
  'use strict';

  function getTourId() {
    const q = new URLSearchParams(location.search).get('id');
    if (q) return q;
    const m = location.pathname.match(/\/t\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const tourId = getTourId();
  const el = {
    loading: document.getElementById('loading'),
    loadingText: document.getElementById('loadingText'),
    strip: document.getElementById('strip'),
    tourTitle: document.getElementById('tourTitle'),
    sceneTitle: document.getElementById('sceneTitle'),
    intro: document.getElementById('intro'),
    introTitle: document.getElementById('introTitle'),
    introDesc: document.getElementById('introDesc'),
    enterBtn: document.getElementById('enterBtn'),
    infoModal: document.getElementById('infoModal'),
    infoTitle: document.getElementById('infoTitle'),
    infoBody: document.getElementById('infoBody'),
    infoClose: document.getElementById('infoClose'),
    fatal: document.getElementById('fatal'),
    fatalTitle: document.getElementById('fatalTitle'),
    fatalMsg: document.getElementById('fatalMsg'),
  };

  let tour = null;
  let viewer = null;
  let currentSceneId = null;
  let entryPlanet = null;

  function showFatal(title, msg) {
    el.fatalTitle.textContent = title || '展厅无法打开';
    el.fatalMsg.textContent = msg || '链接可能有误，或展厅已被删除。';
    el.fatal.classList.add('on');
    el.loading.classList.remove('on');
  }

  function setLoading(on, text) {
    el.loading.classList.toggle('on', !!on);
    if (text) el.loadingText.textContent = text;
  }

  // 供 Pannellum 热点点击调用
  window.__vrHotspotClick = function (evt, args) {
    if (!tour || !args || !args.hid) return;
    const scene = tour.scenes.find((s) => s.id === currentSceneId);
    if (!scene) return;
    const h = (scene.hotspots || []).find((x) => x.id === args.hid);
    if (!h) return;
    if (h.type === 'scene' && h.target) {
      const target = tour.scenes.find((s) => s.id === h.target);
      if (target && viewer) {
        setLoading(true, `正在前往「${target.title}」…`);
        viewer.loadScene(h.target);
      }
    } else if (h.type === 'info') {
      el.infoTitle.textContent = h.title || h.label || '展品介绍';
      el.infoBody.textContent = h.body || '（暂无详细介绍）';
      el.infoModal.classList.add('on');
    }
  };

  el.infoClose.addEventListener('click', () => el.infoModal.classList.remove('on'));
  el.infoModal.addEventListener('click', (e) => { if (e.target === el.infoModal) el.infoModal.classList.remove('on'); });

  function buildConfig(tourData) {
    const scenes = {};
    tourData.scenes.forEach((s) => {
      const hotSpots = (s.hotspots || [])
        .filter((h) => h.type !== 'scene' || tourData.scenes.some((x) => x.id === h.target))
        .map((h) => ({
          id: h.id,
          yaw: Number(h.yaw) || 0,
          pitch: Number(h.pitch) || 0,
          cssClass: h.type === 'scene' ? 'vr-hotspot vr-hs-scene' : 'vr-hotspot vr-hs-info',
          text: h.type === 'scene' ? (h.label || '切换展区') : (h.label || h.title || '查看介绍'),
          clickHandlerFunc: window.__vrHotspotClick,
          clickHandlerArgs: { hid: h.id },
        }));

      scenes[s.id] = {
        title: s.title,
        panorama: s.image,
        yaw: Number(s.yaw) || 0,
        pitch: Number(s.pitch) || 0,
        hfov: 100,
        hotSpots,
      };
    });

    return {
      default: {
        firstScene: tourData.scenes[0].id,
        sceneFadeDuration: 650,
        autoLoad: true,
        type: 'equirectangular',
        hfov: 100,
        minHfov: 45,
        maxHfov: 125,
        showZoomCtrl: false,
        showFullscreenCtrl: false,
        showControls: true,
        mouseZoom: true,
        draggable: true,
        keyboardZoom: true,
        friction: 0.12,
      },
      scenes,
    };
  }

  function renderStrip() {
    el.strip.innerHTML = tour.scenes.map((s, i) => `
      <div class="vr-thumb" data-id="${esc(s.id)}">
        ${s.thumb ? `<img src="${esc(s.thumb)}" alt="${esc(s.title)}" loading="lazy">` : '<div style="height:52px;display:grid;place-items:center;color:#40548a">🌐</div>'}
        <span>${i + 1}. ${esc(s.title)}</span>
      </div>`).join('');
    el.strip.querySelectorAll('.vr-thumb').forEach((node) => {
      node.addEventListener('click', () => {
        const id = node.dataset.id;
        if (id === currentSceneId || !viewer) return;
        const s = tour.scenes.find((x) => x.id === id);
        setLoading(true, `正在前往「${s ? s.title : ''}」…`);
        viewer.loadScene(id);
      });
    });
  }

  function setActiveThumb(id) {
    el.strip.querySelectorAll('.vr-thumb').forEach((node) => {
      node.classList.toggle('active', node.dataset.id === id);
    });
    const node = el.strip.querySelector(`.vr-thumb[data-id="${CSS.escape(id)}"]`);
    if (node) node.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const scene = tour.scenes.find((s) => s.id === id);
    if (scene) el.sceneTitle.textContent = scene.title;
  }

  function bindControls() {
    document.getElementById('zoomIn').addEventListener('click', () => {
      if (viewer) viewer.setHfov(Math.max(45, viewer.getHfov() - 12), 220);
    });
    document.getElementById('zoomOut').addEventListener('click', () => {
      if (viewer) viewer.setHfov(Math.min(125, viewer.getHfov() + 12), 220);
    });
    const planetBtn = document.getElementById('planetBtn');
    if (planetBtn) planetBtn.addEventListener('click', replayPlanet);
    document.getElementById('fsBtn').addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      document.getElementById('fsBtn').textContent = document.fullscreenElement ? '🗗' : '⛶';
    });
    // 兜底开场卡片的进入按钮（圆球动画不可用时使用）
    el.enterBtn.addEventListener('click', () => {
      el.intro.classList.add('hide');
      settleIntoPano(currentSceneId);
    });
    // 键盘左右切换场景
    document.addEventListener('keydown', (e) => {
      if (!viewer || !tour) return;
      const idx = tour.scenes.findIndex((s) => s.id === currentSceneId);
      if (e.key === 'ArrowRight' && idx < tour.scenes.length - 1) viewer.loadScene(tour.scenes[idx + 1].id);
      if (e.key === 'ArrowLeft' && idx > 0) viewer.loadScene(tour.scenes[idx - 1].id);
      if (e.key === 'Escape') el.infoModal.classList.remove('on');
    });
  }

  function toggleFullscreen() {
    const node = document.getElementById('panoContainer');
    if (!document.fullscreenElement) {
      (node.requestFullscreen || node.webkitRequestFullscreen || document.documentElement.requestFullscreen).call(node);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
  }

  // 圆球动画结束后，让 Pannellum 从当前视角缓慢推近到场景默认机位，
  // 与圆球推进末帧衔接成「穿入照片 → 镜头继续呼吸推近」的完整动效（无瞬间跳变）
  function settleIntoPano(sceneId) {
    if (!viewer || !tour) return;
    const s = tour.scenes.find((x) => x.id === sceneId) || tour.scenes[0];
    if (!s) return;
    try {
      const pitch = Number(s.pitch) || 0;
      const yaw = Number(s.yaw) || 0;
      viewer.lookAt(pitch, yaw, 94, 1800);
    } catch (e) { /* 动画异常不阻塞，全景仍可手动浏览 */ }
  }

  // 🌍 重播：以当前场景的全景图重新播放「圆球 → 近景」
  function replayPlanet() {
    if (!window.VRPlanet || !tour || !tour.scenes.length) return;
    const s = tour.scenes.find((x) => x.id === currentSceneId) || tour.scenes[0];
    if (!s) return;
    if (entryPlanet) { try { entryPlanet.destroy(); } catch (e) {} entryPlanet = null; }
    entryPlanet = window.VRPlanet.play({
      gate: false,
      image: s.image,
      title: s.title || tour.title,
      subtitle: tour.title,
      duration: 4000,
      onDone: () => { entryPlanet = null; settleIntoPano(s.id); },
    });
  }
  // 静态导出包左上角返回键通过它重新呼出圆球（动态页返回键仍回首页）
  window.__vrReplayPlanet = replayPlanet;

  // 打开链接即播放圆球开场门；WebGL/THREE 不可用时回退到普通封面卡片
  function launchEntryPlanet() {
    const first = tour.scenes[0];
    if (!window.VRPlanet || !window.THREE) {
      el.intro.classList.remove('hide');
      return;
    }
    el.intro.classList.add('hide');
    entryPlanet = window.VRPlanet.play({
      gate: true,
      image: first.image,
      title: tour.title,
      subtitle: first.title || '360° 全景场景',
      ctaText: '进入展厅 · 开始漫游',
      onDone: () => {
        entryPlanet = null;
        settleIntoPano(currentSceneId || first.id);
      },
      onError: () => {
        entryPlanet = null;
        el.intro.classList.remove('hide');
      },
    });
    // play 在环境不支持时返回 null（onError 已处理），双保险
    if (!entryPlanet) el.intro.classList.remove('hide');
  }

  async function init() {
    // 静态发布包会在 data.js 中注入 window.__VR_TOUR_DATA__；存在时直接离线渲染
    const embedded = window.__VR_TOUR_DATA__ || null;
    if (!embedded && !tourId) { showFatal('链接不完整', '网址中缺少展厅编号（?id=... 或 /t/编号）。'); return; }
    try {
      if (embedded) {
        tour = embedded;
      } else {
        const r = await fetch('/api/tours/' + encodeURIComponent(tourId));
        if (r.status === 404) { showFatal('展厅不存在', '该展厅可能已被删除，或链接复制不完整。'); return; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        tour = data.tour;
      }
      if (!tour.scenes || !tour.scenes.length) {
        showFatal('展厅还没有全景场景', '制作者尚未上传全景图片，请稍后再来。');
        return;
      }

      document.title = tour.title + ' · VR 展厅';
      el.tourTitle.textContent = tour.title;
      el.introTitle.textContent = tour.title;
      el.introDesc.textContent = tour.description || '拖动画面环顾四周，点击发光箭头在展厅之间穿梭，点击金色光点查看展品介绍。';

      renderStrip();
      bindControls();
      setLoading(true, '全景高清画面加载中…');

      viewer = window.pannellum.viewer('panoContainer', buildConfig(tour));

      viewer.on('load', () => { setLoading(false); });
      viewer.on('scenechange', (id) => {
        currentSceneId = id;
        setActiveThumb(id);
        el.infoModal.classList.remove('on');
      });
      viewer.on('error', (msg) => {
        setLoading(false);
        el.loadingText.textContent = '当前场景加载失败：' + (msg || '图片错误');
        el.loading.classList.add('on');
      });

      currentSceneId = tour.scenes[0].id;
      setActiveThumb(currentSceneId);

      // 打开链接即进入「圆球全景」开场门（WebGL 不可用时自动回退到封面卡片）
      launchEntryPlanet();

      // 若 8 秒后仍未触发 load（例如缓存事件顺序差异），也收起 loading
      setTimeout(() => setLoading(false), 9000);
    } catch (err) {
      showFatal('网络或服务器错误', '展厅数据加载失败：' + (err && err.message ? err.message : err) + '。请确认服务正在运行。');
    }
  }

  init();
})();
