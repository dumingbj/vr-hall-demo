/* ============================================================
 * VR 圆球全景开场（Little Planet Intro）
 * 把任意一张 2:1 全景图包裹成一颗旋转的「照片圆球」，
 * 点击进入后镜头推进、穿入圆球，淡出落入正常全景近景。
 *
 * 通用模板：不针对任何具体图片，换图后自动作用于新图。
 * 依赖本地 THREE（UMD r149，window.THREE）；WebGL 不可用或
 * 资源异常时通过 onError/onDone 兜底，绝不阻塞展厅进入。
 * ============================================================ */
(function () {
  'use strict';

  let current = null;

  function webglOK() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext &&
        (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  const easeOutBack = (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  /**
   * 播放圆球开场
   * @param {Object} opts
   * @param {string} opts.image 全景图地址（同源，自动带缓存版本号）
   * @param {string} [opts.title] 主标题（展厅名）
   * @param {string} [opts.subtitle] 副标题（场景名）
   * @param {boolean} [opts.gate=false] true=作为开场门，持续旋转直到用户点 CTA；false=自动播放完整段
   * @param {string} [opts.ctaText] gate 模式按钮文字
   * @param {number} [opts.duration=4300] 自动模式总时长 ms
   * @param {Function} [opts.onDone] 动画结束、遮罩移除后回调（用于落入全景）
   * @param {Function} [opts.onError] 环境不支持时回调（调用方应回退到普通开场卡片）
   * @returns {{dive:Function,destroy:Function}|null}
   */
  function play(opts) {
    opts = opts || {};
    if (current) { try { current.destroy(); } catch (e) {} current = null; }
    if (!window.THREE || !webglOK()) {
      if (typeof opts.onError === 'function') opts.onError(new Error('WebGL/THREE unavailable'));
      return null;
    }

    const gate = !!opts.gate;
    const DURATION = Math.max(2200, opts.duration || 4300);
    const DIVE_MS = 1750;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- DOM 结构 ----------
    const overlay = document.createElement('div');
    overlay.className = 'vr-planet-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', '圆球全景开场');
    overlay.innerHTML =
      '<div class="vr-planet-rings" aria-hidden="true"><i class="r1"></i><i class="r2"></i><i class="r3"></i></div>' +
      '<div class="vr-planet-stage"><canvas class="vr-planet-canvas"></canvas></div>' +
      '<div class="vr-planet-meta">' +
        '<div class="vr-planet-badge">360° LITTLE PLANET</div>' +
        '<div class="vr-planet-title"></div>' +
        '<div class="vr-planet-sub"></div>' +
        (gate ? '<button class="vr-planet-cta" type="button"></button>' : '') +
        '<div class="vr-planet-hint">' + (gate ? '拖动可环顾 · 点击按钮进入展厅' : '圆球全景 → 照片近景') + '</div>' +
      '</div>' +
      (gate ? '' : '<button class="vr-planet-skip" type="button">跳过 ›</button>');
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector('.vr-planet-canvas');
    const titleEl = overlay.querySelector('.vr-planet-title');
    const subEl = overlay.querySelector('.vr-planet-sub');
    const metaEl = overlay.querySelector('.vr-planet-meta');
    const cta = overlay.querySelector('.vr-planet-cta');
    const skipBtn = overlay.querySelector('.vr-planet-skip');
    titleEl.textContent = opts.title || 'VR 全景展厅';
    subEl.textContent = opts.subtitle || '';
    if (cta) cta.textContent = opts.ctaText || '进入展厅 · 开始漫游';

    // ---------- Three.js 场景 ----------
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      overlay.remove();
      if (typeof opts.onError === 'function') opts.onError(e);
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0, 3.15);

    const globe = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 48),
      new THREE.MeshBasicMaterial({ color: 0x1b2a55 }),
    );
    globe.rotation.set(0.08, -0.6, 0.12);
    scene.add(globe);

    // 大气光晕（背面菲涅尔壳）
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 48, 32),
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: { c1: { value: new THREE.Color(0x38e1ff) }, c2: { value: new THREE.Color(0x3b6bff) } },
        vertexShader:
          'varying vec3 vN; varying vec3 vP;' +
          'void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader:
          'varying vec3 vN; varying vec3 vP; uniform vec3 c1; uniform vec3 c2;' +
          'void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(-vP))), 2.4); gl_FragColor = vec4(mix(c2,c1,f), f*0.55); }',
      }),
    );
    scene.add(glow);

    // 贴图异步加载：先显示深色占位球，成功后替换；失败/超时也不卡住
    let textureReady = false;
    try {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(
        opts.image,
        (tex) => {
          tex.encoding = THREE.sRGBEncoding;
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          globe.material.map = tex;
          globe.material.color.set(0xffffff);
          globe.material.needsUpdate = true;
          textureReady = true;
        },
        undefined,
        () => { /* 贴图失败：保留发光占位球，动画照常结束 */ },
      );
    } catch (e) { /* 忽略，走占位球 */ }

    // 画布 CSS 盒子就是圆形舞台（桌面为正方形，手机按 vmin 缩放）；
    // 绘图缓冲必须与它同宽高比，否则正方形显示盒会把画面挤压成椭圆。
    function resize() {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width) || overlay.clientWidth || window.innerWidth);
      const h = Math.max(1, Math.round(rect.height) || overlay.clientHeight || window.innerHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    // 竖屏窗口更高，镜头略拉远，让圆球与光晕在舞台内保留留白
    function baseCamZ() {
      return window.innerWidth < window.innerHeight
        ? 3.15 + Math.max(0, window.innerHeight / window.innerWidth - 1.6) * 0.55
        : 3.15;
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    // ---------- 时间线 ----------
    let destroyed = false;
    let raf = 0;
    const start = performance.now();
    let diveStart = 0;
    let finishing = false;
    let finishedCalled = false;
    let last = start;

    // 拖动圆球环顾的交互状态（鼠标 / 触摸统一 Pointer Events）
    let dragging = false;
    let lastPX = 0;
    let lastPY = 0;
    let dragVelY = 0;
    let targetTiltX = globe.rotation.x;

    function cleanup() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      clearTimeout(safetyTimer);
      try {
        globe.geometry.dispose();
        if (globe.material.map) globe.material.map.dispose();
        globe.material.dispose();
        glow.geometry.dispose();
        glow.material.dispose();
        renderer.dispose();
        renderer.forceContextLoss && renderer.forceContextLoss();
      } catch (e) {}
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (current === controller) current = null;
    }

    function finish() {
      if (finishedCalled) return;
      finishedCalled = true;
      cleanup();
      if (typeof opts.onDone === 'function') opts.onDone();
    }

    function startDive(fast) {
      if (finishing || destroyed) return;
      finishing = true;
      dragging = false;
      canvas.style.pointerEvents = 'none';
      diveStart = performance.now() - (fast ? DIVE_MS - 420 : 0);
      if (cta) cta.disabled = true;
      if (skipBtn) skipBtn.style.display = 'none';
    }

    if (cta) cta.addEventListener('click', () => startDive(false));
    if (skipBtn) skipBtn.addEventListener('click', () => startDive(true));

    // 拖动圆球环顾：横向旋转 + 纵向倾角，松手带一点惯性
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => {
      if (finishing) return;
      dragging = true;
      lastPX = e.clientX;
      lastPY = e.clientY;
      dragVelY = 0;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging || finishing) return;
      const dx = e.clientX - lastPX;
      const dy = e.clientY - lastPY;
      lastPX = e.clientX;
      lastPY = e.clientY;
      globe.rotation.y += dx * 0.0062;
      targetTiltX = Math.max(-0.55, Math.min(0.72, targetTiltX + dy * 0.0038));
      dragVelY = dx * 0.0062;
    });
    const endDrag = () => { dragging = false; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // 兜底：自动模式 10 秒未结束则快速推进，避免异常时卡住；gate 模式等待用户点击，不自动跳
    const safetyTimer = setTimeout(() => {
      if (destroyed || finishing) return;
      if (!gate) startDive(true);
    }, 10000);

    function frame(now) {
      if (destroyed) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const elapsed = now - start;

      const enterP = clamp01(elapsed / (reduced ? 250 : 950));
      const enterScale = reduced ? 1 : (0.22 + 0.78 * easeOutBack(enterP));

      let camZ = camera.position.z;
      let fov = 42;
      let scale = enterScale;
      let rotSpeed = reduced ? 0.05 : 0.22;
      let metaOpacity = 1;
      let overlayOpacity = 1;

      if (!gate && !finishing && elapsed > DURATION - DIVE_MS) startDive(false);

      if (finishing) {
        const p = clamp01((now - diveStart) / DIVE_MS);
        const e = easeInOutCubic(p);
        scale = enterScale * (1 + 0.28 * e);
        camZ = baseCamZ() - 2.15 * e;
        fov = 42 + 30 * e;
        rotSpeed = 0.22 + 2.1 * e;
        metaOpacity = 1 - clamp01(p * 1.7);
        if (p > 0.5) overlayOpacity = 1 - clamp01((p - 0.5) / 0.5);
        overlay.style.opacity = String(overlayOpacity);
        if (p >= 1) { finish(); return; }
      }

      globe.scale.setScalar(scale);
      if (!dragging) {
        globe.rotation.y += dt * rotSpeed + dragVelY;
        dragVelY *= 0.93;
      }
      globe.rotation.x += (targetTiltX - globe.rotation.x) * 0.12;
      globe.position.y = Math.sin(now / 1150) * 0.055 * scale;
      glow.scale.setScalar(1 + Math.sin(now / 900) * 0.015);
      camera.position.z += (camZ - camera.position.z) * 0.18;
      camera.fov += (fov - camera.fov) * 0.18;
      camera.updateProjectionMatrix();
      if (metaEl) metaEl.style.opacity = String(metaOpacity);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    const controller = { dive: () => startDive(false), destroy: cleanup };
    current = controller;
    return controller;
  }

  window.VRPlanet = { play };
})();
