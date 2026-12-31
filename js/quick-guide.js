// 商品名の右のアイコンを押すと、4つ折りのクイックガイドが開く。
// 中身は manual/ の PDF をその場で読んで描くので、PDF を差し替えれば、ここも新しくなる。
// うまく動かない環境では、普通のリンクとして PDF を開く。
const link = document.querySelector('.guide-open');
const PDFS = { ja: link.href, en: new URL(link.dataset.en, location.href).href };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, still ? 0 : ms));

let lib;
const loadLib = () => lib ??= import('./pdfjs/pdf.min.js').then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.js', import.meta.url).href;
    return m;
});
const pages = {};
const render = lang => pages[lang] ??= loadLib().then(async m => {
    const pdf = await m.getDocument({ url: PDFS[lang] }).promise;
    return Promise.all([1, 2].map(async n => {
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 2000 / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvas, viewport }).promise;
        return canvas;
    }));
});
link.addEventListener('pointerenter', () => render('ja').catch(() => {}), { once: true });

const face = (cls, col, row) => `<canvas class="${cls}" data-col="${col}" data-row="${row}"></canvas>`;
const column = c => `<div class="qg-col">
    <div class="qg-top">${face('front', c, 0)}${face('back', 1 - c, 0)}</div>
    <div class="qg-bottom">${face('front', c, 1)}${face('back', 1 - c, 1)}</div>
</div>`;
const box = document.createElement('dialog');
box.className = 'qg';
box.dataset.step = 0;
box.setAttribute('aria-label', 'クイックガイド | quick guide');
box.innerHTML = `
    <div class="qg-stage"><div class="qg-sheet"><div class="qg-turn">${column(0)}${column(1)}</div></div></div>
    <button class="qg-close" type="button" aria-label="閉じる | close"><svg viewBox="0 0 22 22"><path d="M2 2 20 20M20 2 2 20"/></svg></button>
    <div class="qg-bar">
        <button class="qg-flip" type="button">裏返す | flip</button>
        <button class="qg-zoom" type="button">拡大 | zoom</button>
        <button class="qg-lang" type="button">English</button>
        <a class="qg-pdf">PDF</a>
    </div>`;
document.body.append(box);
const $ = s => box.querySelector(s);
const stage = $('.qg-stage'), sheet = $('.qg-sheet');
let lang = 'ja', run = 0;

function draw(canvases) {
    for (const f of box.querySelectorAll('.qg-turn canvas')) {
        const src = canvases[f.classList.contains('front') ? 0 : 1];
        const w = src.width / 2, h = src.height / 2;
        f.width = w;
        f.height = h;
        f.getContext('2d').drawImage(src, f.dataset.col * w, f.dataset.row * h, w, h, 0, 0, w, h);
    }
    $('.qg-pdf').href = PDFS[lang];
    $('.qg-lang').textContent = lang === 'ja' ? 'English' : '日本語';
}
function aim() { // たたんだ紙が、アイコンの位置と大きさに重なるように
    const i = link.querySelector('svg').getBoundingClientRect();
    const w = sheet.offsetWidth, h = sheet.offsetHeight, s = stage.getBoundingClientRect();
    const scale = i.height / (h / 2);
    // 表紙は紙の左上の4分の1。中心から見た表紙の中心は (-w/4, -h/4)
    box.style.setProperty('--ix', `${i.left + i.width / 2 - (s.left + s.width / 2) + w / 4 * scale}px`);
    box.style.setProperty('--iy', `${i.top + i.height / 2 - (s.top + s.height / 2) + h / 4 * scale}px`);
    box.style.setProperty('--is', scale);
}
async function open() {
    const me = ++run;
    box.classList.remove('back', 'ready');
    if (box.classList.contains('zoom')) zoom();
    box.dataset.step = 0;
    box.showModal();
    sheet.style.transition = 'none'; // 始まりの位置を確定させてから動かす
    aim();
    sheet.getBoundingClientRect();
    sheet.style.transition = '';
    box.classList.add('on');
    box.dataset.step = 1;
    try {
        const [canvases] = await Promise.all([render(lang), wait(700)]);
        if (me !== run) return;
        draw(canvases);
    } catch {
        if (me === run) location.href = PDFS[lang];
        return;
    }
    await wait(500);
    for (const step of [2, 3]) {
        if (me !== run) return;
        box.dataset.step = step;
        await wait(650);
    }
    if (me === run) box.classList.add('ready');
}
async function close() {
    const me = ++run;
    const flipped = box.classList.contains('back');
    if (box.classList.contains('zoom')) zoom();
    box.classList.remove('ready', 'back');
    if (flipped) await wait(400);
    for (let step = box.dataset.step - 1; step >= 0; step--) {
        if (me !== run) return;
        if (step === 0) {
            aim();
            box.classList.remove('on');
        }
        box.dataset.step = step;
        await wait(step ? 350 : 600);
    }
    if (me === run) box.close();
}

link.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    open();
});
$('.qg-close').addEventListener('click', close);
box.addEventListener('cancel', e => { e.preventDefault(); close(); });
$('.qg-flip').addEventListener('click', () => box.classList.toggle('back'));
$('.qg-lang').addEventListener('click', async () => {
    lang = lang === 'ja' ? 'en' : 'ja';
    try { draw(await render(lang)); } catch { location.href = PDFS[lang]; }
});
// 拡大と縮小。紙を押したときは、押した所が真ん中に来る
function zoom(x = .5, y = 0) {
    const on = box.classList.toggle('zoom');
    $('.qg-zoom').textContent = on ? '縮小 | fit' : '拡大 | zoom';
    stage.scrollLeft = x * sheet.offsetWidth - stage.clientWidth / 2;
    stage.scrollTop = y * sheet.offsetHeight - stage.clientHeight / 2;
}
$('.qg-zoom').addEventListener('click', () => zoom(innerWidth > 700 ? .5 : .15));
sheet.addEventListener('click', e => {
    if (!box.classList.contains('ready')) return;
    const r = sheet.getBoundingClientRect();
    zoom((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
});
stage.addEventListener('click', e => { if (e.target === stage) close(); });
