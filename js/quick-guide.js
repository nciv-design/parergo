// 商品名の右のアイコンを押すと、HTML の .manuals にある取説がプレビューで並ぶ。
//   data-fold の付いた PDF … A5 の4つ折りとして、その場で開く
//   それ以外の PDF と Web ページ … 普通のリンクとして開く
// 中身は PDF とページをその場で読んで描くので、差し替えれば、ここも新しくなる。
// この JavaScript が動かない環境では、アイコンを押すと .manuals の一覧が文字で出る。
const icon = document.querySelector('.guide-open');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, still ? 0 : ms));
const EASE = 'ease-in-out';

/* PDF を描く */
let lib;
const loadLib = () => lib ??= import('./pdfjs/pdf.min.js').then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.js', import.meta.url).href;
    return m;
});
const docs = {}, pages = {};
const loadDoc = url => docs[url] ??= loadLib().then(m => m.getDocument({ url }).promise);
const render = (url, n) => pages[url + n] ??= loadDoc(url).then(async pdf => {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 2000 / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    return canvas;
});

/* 画面を作る */
const face = (cls, col, row) => `<canvas class="${cls}" data-col="${col}" data-row="${row}"></canvas>`;
const column = c => `<div class="qg-col">
    <div class="qg-top">${face('front', c, 0)}${face('back', 1 - c, 0)}</div>
    <div class="qg-bottom">${face('front', c, 1)}${face('back', 1 - c, 1)}</div>
</div>`;
const box = document.createElement('dialog');
box.className = 'qg';
box.dataset.step = 0;
box.setAttribute('aria-label', '取扱説明書 | manual');
box.innerHTML = `
    <div class="qg-list"></div>
    <div class="qg-stage"><div class="qg-sheet"><div class="qg-turn">${column(0)}${column(1)}</div></div></div>
    <button class="qg-close" type="button" aria-label="閉じる | close"><svg viewBox="0 0 22 22"><path d="M2 2 20 20M20 2 2 20"/></svg></button>
    <div class="qg-bar">
        <button class="qg-flip" type="button">裏返す | flip</button>
        <button class="qg-zoom" type="button">拡大 | zoom</button>
        <a class="qg-pdf">PDF</a>
    </div>`;
document.body.append(box);
const $ = s => box.querySelector(s);
const list = $('.qg-list'), stage = $('.qg-stage'), sheet = $('.qg-sheet');

const cards = [...document.querySelectorAll('.manuals a')].map(a => {
    const card = document.createElement('a');
    card.className = 'qg-card';
    card.href = a.href;
    card.innerHTML = `<span class="qg-paper"></span><span class="qg-label">${a.innerHTML}</span>`;
    card.fold = 'fold' in a.dataset;
    card.pdf = /\.pdf$/.test(new URL(a.href).pathname);
    list.append(card);
    return card;
});
const paperOf = card => card.querySelector('.qg-paper');
let previewed = false;
async function preview() {
    if (previewed) return;
    previewed = true;
    for (const card of cards) {
        if (!card.pdf) { // Web ページは、縮めてそのまま見せる
            const frame = document.createElement('iframe');
            frame.src = card.href;
            frame.inert = true;
            frame.tabIndex = -1;
            frame.setAttribute('aria-hidden', 'true');
            paperOf(card).append(frame);
            continue;
        }
        try { // 4つ折りは表紙（左上の4分の1）、ほかの PDF は1ページ目
            const src = await render(card.href, 1), part = card.fold ? 2 : 1;
            const canvas = document.createElement('canvas');
            canvas.width = 600;
            canvas.height = 600 * src.height / src.width;
            canvas.getContext('2d').drawImage(src, 0, 0, src.width / part, src.height / part, 0, 0, canvas.width, canvas.height);
            paperOf(card).append(canvas);
        } catch { /* 描けないときは白い紙のまま。押せば PDF が開く */ }
    }
}
icon.addEventListener('pointerenter', () => loadLib().catch(() => {}), { once: true });

/* 一覧を出す、しまう */
let run = 0, current = null;
function fly(card, i, back) { // アイコンの位置と、並んだ位置の間を動かす
    const from = icon.querySelector('svg').getBoundingClientRect(), to = paperOf(card).getBoundingClientRect();
    const small = `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.height / to.height})`;
    const frames = [{ transform: small }, { transform: 'none' }];
    return paperOf(card).animate(back ? frames.reverse() : frames,
        { duration: still ? 0 : back ? 400 : 600, delay: still ? 0 : i * (back ? 40 : 90), easing: EASE, fill: back ? 'both' : 'backwards' });
}
function openList() {
    run++;
    box.showModal();
    cards.forEach(card => paperOf(card).getAnimations().forEach(a => a.cancel()));
    cards.forEach((card, i) => fly(card, i));
    box.classList.add('on');
    preview();
}
async function closeList() {
    const me = ++run;
    box.classList.remove('on');
    cards.forEach((card, i) => fly(card, i, true));
    await wait(400 + cards.length * 40);
    if (me === run) box.close();
}

/* 4つ折りを開く、たたむ */
function draw(fronts, backs) {
    for (const f of box.querySelectorAll('.qg-turn canvas')) {
        const src = f.classList.contains('front') ? fronts : backs;
        const w = src.width / 2, h = src.height / 2;
        f.width = w;
        f.height = h;
        f.getContext('2d').drawImage(src, f.dataset.col * w, f.dataset.row * h, w, h, 0, 0, w, h);
    }
}
function aim() { // たたんだ紙が、選んだプレビューに重なるように
    const i = paperOf(current).getBoundingClientRect(), s = stage.getBoundingClientRect();
    const w = sheet.offsetWidth, h = sheet.offsetHeight, scale = i.width / (w / 2);
    // 表紙は紙の左上の4分の1。中心から見た表紙の中心は (-w/4, -h/4)
    box.style.setProperty('--ix', `${i.left + i.width / 2 - (s.left + s.width / 2) + w / 4 * scale}px`);
    box.style.setProperty('--iy', `${i.top + i.height / 2 - (s.top + s.height / 2) + h / 4 * scale}px`);
    box.style.setProperty('--is', scale);
}
async function openGuide(card) {
    const me = ++run;
    try {
        const [fronts, backs] = await Promise.all([render(card.href, 1), render(card.href, 2)]);
        if (me !== run) return;
        draw(fronts, backs);
    } catch {
        if (me === run) location.href = card.href;
        return;
    }
    current = card;
    $('.qg-pdf').href = card.href;
    sheet.style.transition = 'none'; // 始まりの位置を確定させてから動かす
    aim();
    sheet.getBoundingClientRect();
    sheet.style.transition = '';
    card.classList.add('picked');
    box.classList.add('guide');
    box.dataset.step = 1;
    await wait(850);
    for (const step of [2, 3]) {
        if (me !== run) return;
        box.dataset.step = step;
        await wait(650);
    }
    if (me === run) box.classList.add('ready');
}
async function closeGuide() {
    const me = ++run;
    const flipped = box.classList.contains('back');
    if (box.classList.contains('zoom')) zoom();
    box.classList.remove('ready', 'back');
    if (flipped) await wait(400);
    for (let step = box.dataset.step - 1; step >= 0; step--) {
        if (me !== run) return;
        if (step === 0) {
            aim();
            box.classList.add('folding');
        }
        box.dataset.step = step;
        await wait(step ? 350 : 600);
    }
    if (me !== run) return;
    box.classList.remove('guide', 'folding');
    current.classList.remove('picked');
    current.focus({ preventScroll: true });
    current = null;
}

// 拡大と縮小。紙を押したときは、押した所が真ん中に来る
function zoom(x = .5, y = 0) {
    const on = box.classList.toggle('zoom');
    $('.qg-zoom').textContent = on ? '縮小 | fit' : '拡大 | zoom';
    stage.scrollLeft = x * sheet.offsetWidth - stage.clientWidth / 2;
    stage.scrollTop = y * sheet.offsetHeight - stage.clientHeight / 2;
}

/* 操作 */
const plain = e => !(e.metaKey || e.ctrlKey || e.shiftKey);
const close = () => current ? closeGuide() : closeList();
icon.addEventListener('click', e => {
    if (!plain(e)) return;
    e.preventDefault();
    openList();
});
list.addEventListener('click', e => {
    const card = e.target.closest('.qg-card');
    if (!card) return closeList();
    if (!card.fold || !plain(e)) return; // 普通のリンクとして開く
    e.preventDefault();
    if (!current) openGuide(card);
});
$('.qg-close').addEventListener('click', close);
box.addEventListener('cancel', e => { e.preventDefault(); close(); });
$('.qg-flip').addEventListener('click', () => box.classList.toggle('back'));
$('.qg-zoom').addEventListener('click', () => zoom(innerWidth > 700 ? .5 : .15));
sheet.addEventListener('click', e => {
    if (!box.classList.contains('ready')) return;
    const r = sheet.getBoundingClientRect();
    zoom((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
});
stage.addEventListener('click', e => { if (e.target === stage) close(); });
// 「戻る」で帰ってきたとき、閉じた状態に戻す
addEventListener('pageshow', e => {
    if (!e.persisted || !box.open) return;
    run++;
    box.classList.remove('on', 'guide', 'folding', 'ready', 'back');
    box.close();
});
