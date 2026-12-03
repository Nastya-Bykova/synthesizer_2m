/* ===== АУДИО ===== */
/* ИЗМЕНЕНО: два зацикленных звука для 2-го и 3-го ползунков верхнего ряда.
   Пути к файлам прописаны в index.html (теги <audio id="loop1"> и <audio id="loop2">) */
const LOOP_IDS = ["loop1", "loop2"];
const LOOP_BOOST = [4.0, 1.6];   // усиление: 1-й файл тихий (пик ≈ -14 дБ) -> ×4, 2-й почти на максимуме -> ×1.6; компрессор страхует от хрипов
const loopSnd = [], loopLevel = [0, 0], loopTimer = [];
const PEAK = .16;   // ИЗМЕНЕНО: пик одного осциллятора (их теперь по 2 на голос — чуть тише)                                   // пик одного осциллятора
const levels = {triangle:.7, sine:.4, square:.2};   // уровни голосов
let masterLevel = .6;                               // общая громкость
let ctx, master, comp, keyFilter; const vGain = {};

// AudioContext создаётся и разблокируется при первом клике/нажатии
function initAudio(){
  if(!ctx){
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    comp = ctx.createDynamicsCompressor();
    master = ctx.createGain(); master.gain.value = masterLevel;
    master.connect(comp); comp.connect(ctx.destination);
    // ИЗМЕНЕНО: ноты клавиш идут через мягкий lowpass-фильтр и общий реверб (звуки верхних ползунков — мимо них)
    keyFilter = ctx.createBiquadFilter(); keyFilter.type = "lowpass";
    keyFilter.frequency.value = TIMBRE.cutoff; keyFilter.Q.value = TIMBRE.filterQ;
    const reverb = ctx.createConvolver(), wet = ctx.createGain(); reverb.buffer = makeImpulse(TIMBRE.reverbSeconds);
    wet.gain.value = TIMBRE.reverbWet;
    keyFilter.connect(master);                        // сухой сигнал
    keyFilter.connect(reverb); reverb.connect(wet); wet.connect(master);   // «пространство»
    for(const w in levels){ const g = ctx.createGain(); g.gain.value = levels[w]; g.connect(keyFilter); vGain[w] = g; }
    // ИЗМЕНЕНО: <audio> -> MediaElementSource -> GainNode(усиление) -> master,
    // поэтому горизонтальный ползунок общей громкости влияет и на эти два звука
    LOOP_IDS.forEach((id, n) => {
      const el = document.getElementById(id);
      if(location.protocol === "file:"){            // ИЗМЕНЕНО: при открытии файла двойным кликом браузер глушит Web Audio для <audio>,
        el.volume = 0; loopSnd[n] = {el, gain:null};  // поэтому включаем запасной режим: обычная громкость audio.volume (без усиления)
      } else {
        const g = ctx.createGain(); g.gain.value = 0;
        ctx.createMediaElementSource(el).connect(g); g.connect(master);
        loopSnd[n] = {el, gain:g};
      }
    });
  }
  if(ctx.state !== "running") ctx.resume();
}
["pointerdown","keydown"].forEach(ev => document.addEventListener(ev, initAudio));

// ИЗМЕНЕНО: нота = на каждый голос пара слегка расстроенных осцилляторов (sine +cents / triangle -cents):
// мягкая атака, длинное затухание, лёгкое «плавание» из-за расстройки
function playNote(freq, dur){
  const t = ctx.currentTime, hs = [];
  for(const w in vGain){
    const R = TIMBRE.voice[w];
    [["sine", R.sine, +TIMBRE.detune], ["triangle", R.tri, -TIMBRE.detune]].forEach(([type, amp, cents]) => {
      const o = ctx.createOscillator(), e = ctx.createGain();
      o.type = type; o.frequency.value = freq * R.mult; o.detune.value = cents;
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(PEAK * amp, t + TIMBRE.attack);          // плавная атака 40 мс
      e.gain.setValueAtTime(PEAK * amp, t + dur);
      e.gain.setTargetAtTime(0, t + dur, TIMBRE.release);                      // мягкое затухание ≈ 1.8–2.4 c
      o.connect(e).connect(vGain[w]); o.start(t); o.stop(t + dur + TIMBRE.release * 5);
      hs.push({o, e});
    });
  }
  return hs;
}
// ИЗМЕНЕНО: простой реверб — шумовой импульс, экспоненциально затухающий
function makeImpulse(sec){
  const len = (ctx.sampleRate * sec) | 0, buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for(let c = 0; c < 2; c++){ const d = buf.getChannelData(c);
    for(let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
  return buf;
}
function releaseNote(hs){
  const t = ctx.currentTime;
  hs.forEach(({o, e}) => { e.gain.cancelScheduledValues(t); e.gain.setValueAtTime(e.gain.value, t);
    e.gain.setTargetAtTime(0, t, .25); try{ o.stop(t + 1.5); }catch(_){} });   // ИЗМЕНЕНО: остановка цикла — мягкое затухание
}
function setVoice(w, v){ levels[w] = v; if(vGain[w]) vGain[w].gain.setTargetAtTime(v, ctx.currentTime, .02); }
/* ИЗМЕНЕНО: положение ползунка n (0..1) -> звук.
   <= 0.02: плавно в 0 и audio.pause(); > 0.02: audio.play() + громкость пропорциональна бегунку */
function setLoopGain(L, n, v){                      // ИЗМЕНЕНО: общий регулятор громкости для обоих режимов
  if(L.gain) L.gain.gain.setTargetAtTime(v * LOOP_BOOST[n], ctx.currentTime, .05);   // нормальный режим (Live Server / сайт)
  else L.el.volume = Math.min(1, v * masterLevel * 1.6);                              // запасной режим file://
}
function setLoopLevel(n, v){
  loopLevel[n] = v;
  const L = loopSnd[n]; if(!L) return;              // контекст ещё не создан (создаётся на первом касании)
  clearTimeout(loopTimer[n]);
  if(v <= .02){
    setLoopGain(L, n, 0);
    loopTimer[n] = setTimeout(() => { if(loopLevel[n] <= .02) L.el.pause(); }, 300);   // пауза после затухания
  } else {
    if(L.el.paused) L.el.play().catch(() => {});    // вызывается из жеста пользователя; catch гасит NotAllowedError
    setLoopGain(L, n, v);
  }
}
function setMaster(v){ masterLevel = v; if(master) master.gain.setTargetAtTime(v, ctx.currentTime, .02);
  loopSnd.forEach((L, n) => { if(L && !L.gain && loopLevel[n] > .02) setLoopGain(L, n, loopLevel[n]); }); }  // ИЗМЕНЕНО: общая громкость и в запасном режиме

/* ===== КЛАВИШИ И ЦИКЛЫ ===== */
/* ============ ИЗМЕНЕНО: НАСТРОЙКА ЧАСТОТ КЛАВИШ ============
   Анализ двух файлов (спектр по нотам): 131_fm… — звучат F, Ab, C (+G) = фа минор;
   137_bpm_-_gm — звучат D, C, A, Bb, G = соль минор. Общие ноты — C и G, F есть в соль миноре,
   поэтому клавиши строятся в соль-минорной пентатонике G–Bb–C–D–F: она не конфликтует с обоими звуками.
   Оба файла слегка «плывут» вниз (≈ -5…-10 центов от A=440), поэтому добавлен TUNE_CENTS. */
const TRANSPOSE  = 0;     // сдвиг строя в полутонах: +1 — вверх на полутон, -1 — вниз
const TUNE_CENTS = -8;    // подстройка под файлы (в центах); поставьте 0 для строгого A=440
const KEY_NOTES = [       // какая клавиша какую ноту играет (слева направо), Гц при A=440
  196.00,  // клавиша 1  — G3  (соль)
  233.08,  // клавиша 2  — B♭3 (си-бемоль)
  261.63,  // клавиша 3  — C4  (до)
  293.66,  // клавиша 4  — D4  (ре)
  349.23,  // клавиша 5  — F4  (фа)
  392.00,  // клавиша 6  — G4  (соль)
  466.16,  // клавиша 7  — B♭4
  523.25,  // клавиша 8  — C5
  587.33,  // клавиша 9  — D5
  698.46,  // клавиша 10 — F5
  783.99,  // клавиша 11 — G5
  932.33   // клавиша 12 — B♭5
];
const KEY_FREQUENCIES = KEY_NOTES.map(f => f * Math.pow(2, TRANSPOSE / 12 + TUNE_CENTS / 1200));
const LABELS = ["G","B♭","C","D","F","G","B♭","C","D","F","G","B♭"];

/* ============ ИЗМЕНЕНО: НАСТРОЙКА ТЕМБРА ============ */
const TIMBRE = {
  attack: .04,          // атака, сек (30–60 мс — мягкий вход)
  release: .6,          // постоянная затухания, сек (≈1.8 c до тишины на 3τ, ≈2.4 c на 4τ)
  detune: 5,            // расстройка пары осцилляторов, ± центов
  cutoff: 1000,         // lowpass-фильтр, Гц (800–1200: бархатный, тёплый звук)
  filterQ: .6,
  reverbSeconds: 2.8,   // длина «комнаты»
  reverbWet: .35,       // сколько реверба подмешивается
  // три голоса = три вертикальных ползунка нижнего ряда: mult — октава, sine/tri — доли двух осцилляторов
  voice: {
    triangle: {mult: 1,  sine: .4, tri: .6},   // 1-й ползунок (стихи): тело с треугольной волной
    sine:     {mult: 1,  sine: .8, tri: .2},   // 2-й ползунок: чистый «напевный» тон
    square:   {mult: .5, sine: .5, tri: .5}    // 3-й ползунок: октавой ниже, тёплая подложка (вместо резкого square)
  }
};
const PERIODS = [2.5,3,3.5,4];                      // интервал повтора цикла, сек
const KEYS = [                                      // p — фразы, s — кто говорит (boy / girl / any = по очереди)
  {p:["я тебя люблю"],s:"any"},{p:["а она меня любит?"],s:"boy"},{p:["хорошая погода"],s:"any"},
  {p:["как хорошо"],s:"any"},{p:["о чем она думает?"],s:"boy"},{p:["о чем он думает"],s:"girl"},
  {p:["что делать дальше?"],s:"any"},{p:["так спокойно"],s:"girl"},{p:["завтра экзамен"],s:"boy"},
  {p:["вернуться еще в этот момент"],s:"any"},
  {p:["так спокойно","как хорошо"],s:"girl"},{p:["что делать дальше?","завтра экзамен"],s:"boy"}
];
const loops = new Map(), keyEls = [];

/* ИЗМЕНЕНО: пастельные фоны из палитры иллюстрации; у каждой клавиши свой оттенок (по кругу).
   Плавность задаёт transition: background-color 1.2s в CSS */
const PASTELS = ["#DCD3E8","#F2DCD3","#EBD5DC","#D4E0EB","#EFE9E1","#DCE5DD"];
function setMood(i){ document.body.style.backgroundColor = PASTELS[i % PASTELS.length]; }

function startLoop(i){
  const period = PERIODS[i % 4], L = {};
  let first = true;
  const tick = () => { L.prev = L.h; L.h = playNote(KEY_FREQUENCIES[i], period * .7); L.timer = setTimeout(tick, period * 1000);
    if(!first) showPhrase(i, .3);   // ИЗМЕНЕНО: на повторах цикла фразы тоже иногда всплывают
    first = false; };
  loops.set(i, L); tick();
}
function stopLoop(i){
  const L = loops.get(i); if(!L) return;
  clearTimeout(L.timer); releaseNote(L.h); if(L.prev) releaseNote(L.prev); loops.delete(i);
  keyEls[i].classList.remove("active");
}
function toggle(i){                                 // первое нажатие — цикл on, второе — off
  initAudio();
  if(loops.has(i)){ stopLoop(i); return; }
  startLoop(i); keyEls[i].classList.add("active"); setMood(i); showPhrase(i);
}
function glideToZero(n){                            // ИЗМЕНЕНО: ползунок плавно опускается за 0.5 c
  const start = loopLevel[n], t0 = performance.now();
  (function step(now){ const k = Math.min(1, (now - t0) / 500); spareSet[n + 1](start * (1 - k)); if(k < 1) requestAnimationFrame(step); })(t0);
}
function stopAll(){ [...loops.keys()].forEach(stopLoop); [0, 1].forEach(glideToZero); document.body.style.backgroundColor = ""; }  // ИЗМЕНЕНО: сброс фона к исходному   // ИЗМЕНЕНО: плывущие фразы дотягивают анимацию сами
document.addEventListener("keydown", e => { if(e.key === "Escape") stopAll(); });
document.getElementById("reset").addEventListener("click", stopAll);   // кнопка «Сброс» (ИЗМЕНЕНО: текст по-русски в HTML)

const kb = document.getElementById("keys");
LABELS.forEach((l, i) => { const k = document.createElement("div"); k.className = "key"; k.textContent = l;
  k.addEventListener("pointerdown", () => toggle(i)); kb.appendChild(k); keyEls.push(k); });

/* ===== ФРАЗЫ НАД ГЕРОЯМИ: стайка, всплывающая вверх ===== */
const photo = document.getElementById("photo"), HEAD = {boy:290, girl:444}, STYLES = ["o","p","t"];
let turn = false, nextAt = 0, styleN = 0;

function showPhrase(i, chance = .65){
  if(Math.random() > chance) return;
  // ИЗМЕНЕНО: clearTimeout убран — фразы существуют одновременно.
  // Ступенчатая задержка 250–500 мс между вылетами, чтобы шли цепочкой, а не кучей.
  const now = performance.now(), start = Math.max(now, nextAt);
  nextAt = start + 250 + Math.random() * 250;
  setTimeout(() => spawn(i), start - now);
}
function spawn(i){
  const k = KEYS[i]; let side = k.s;
  if(side === "any"){ side = turn ? "boy" : "girl"; turn = !turn; }
  const el = document.createElement("span");
  el.className = "phrase " + STYLES[styleN++ % 3];
  el.textContent = k.p[Math.floor(Math.random() * k.p.length)];
  el.style.fontSize = (18 + Math.random() * 12) + "px";               // разный размер, как в оригинале
  el.style.top = (140 + Math.random() * 30) + "px";
  el.style.animationDuration = (3.5 + Math.random()) + "s";           // 3.5–4.5 c
  photo.appendChild(el);
  // ИЗМЕНЕНО: горизонтальный разброс ±40–80px вокруг головы, с ограничением по краям картинки
  const off = (40 + Math.random() * 40) * (Math.random() < .5 ? -1 : 1), half = el.offsetWidth / 2 + 10;
  el.style.left = Math.max(half, Math.min(photo.clientWidth - half, HEAD[side] + off)) + "px";
  el.addEventListener("animationend", () => el.remove());             // ИЗМЕНЕНО: DOM очищается сам
}

/* ===== ФЕЙДЕРЫ ===== */
function fader(el, vert, v, cb){
  const th = el.querySelector(".th"), d = () => { th.style[vert ? "bottom" : "left"] = "calc((100% - " + (vert ? 28 : 32) + "px)*" + v + ")"; };
  const mv = e => { const r = el.getBoundingClientRect();
    v = Math.max(0, Math.min(1, vert ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width)); d(); cb(v); };
  el.addEventListener("pointerdown", e => { initAudio(); el.setPointerCapture(e.pointerId); mv(e); el.onpointermove = mv; });
  ["pointerup","pointercancel"].forEach(ev => el.addEventListener(ev, () => { el.onpointermove = null; }));
  d(); return x => { v = Math.max(0, Math.min(1, x)); d(); cb(v); };
}
const stepM = fader(document.getElementById("mf"), false, masterLevel, setMaster);
document.getElementById("up").onclick = () => { initAudio(); stepM(masterLevel + .1); };
document.getElementById("dn").onclick = () => { initAudio(); stepM(masterLevel - .1); };
document.querySelectorAll(".vf[data-v]").forEach(f => fader(f, true, levels[f.dataset.v], v => setVoice(f.dataset.v, v)));
// ИЗМЕНЕНО: 3 новых фейдера двигаются мышью, но к звуку не привязаны
// ИЗМЕНЕНО: 1-й ползунок — зарезервирован без звука; 2-й и 3-й управляют аудиофайлами loop1 / loop2 (стартуют внизу = выключены)
const spareSet = [];
document.querySelectorAll(".vf.spare").forEach((f, idx) => spareSet.push(fader(f, true, 0, v => {
  if(idx === 0){ /* Зарезервировано для будущих звуков */ }
  else setLoopLevel(idx - 1, v);
})));

/* ===== Масштаб под ширину окна ===== */
const st = document.getElementById("stage");
function fit(){ const s = Math.min(1, innerWidth / 1440); st.style.transform = "scale(" + s + ")"; document.body.style.height = 1000 * s + "px"; }
fit(); addEventListener("resize", fit);
