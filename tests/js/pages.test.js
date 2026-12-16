import { SOUNDS, measure } from '../../site/js/sound.js';
import { layout, sideRows } from '../../site/js/view.js';
import { eq, no, ok, test } from './harness.js';

const SITE = '/site/';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, note = 'условие', ms = 15000) {
  const deadline = Date.now() + ms;
  for (;;) {
    let value = null;
    try {
      value = check();
    } catch (error) {
      value = null;
    }
    if (value) return value;
    if (Date.now() > deadline) throw new Error('не дождались: ' + note);
    await wait(30);
  }
}

async function open(path, ready) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px;border:0;background:#333';
  frame.src = SITE + path;
  document.body.append(frame);
  await until(() => ready(frame.contentWindow), 'страница ' + path + ' не поднялась');
  return frame;
}

const element = (w, id) => w.document.getElementById(id);
const all = (w, selector) => Array.from(w.document.querySelectorAll(selector));
const box = (node) => {
  const rect = node.getBoundingClientRect();
  return [Math.round(rect.left), Math.round(rect.right)];
};
const camAt = (w) => {
  const stage = w.document.getElementById('stage').getBoundingClientRect();
  const cam = w.document.querySelector('.cam').getBoundingClientRect();
  return [cam.left - stage.left, cam.top - stage.top, cam.width, cam.height].map(Math.round);
};

function forget() {
  for (const key of Object.keys(localStorage)) if (key.startsWith('slovolov')) localStorage.removeItem(key);
}

const overlay = (query = '') => open('overlay.html' + (query ? '?' + query : ''), (w) => w.slovolov && w.slovolov.game);
const embedded = (query = '') => open('overlay.html?embed=1' + (query ? '&' + query : ''),
  (w) => w.slovolov && w.slovolov.game);

async function playing(query = '') {
  const frame = await overlay(query);
  const w = frame.contentWindow, game = w.slovolov.game;
  await until(() => !element(w, 'lobby').hidden, 'отсчёт на экране');
  game.tick(game.startsAt);
  await until(() => all(w, '#letters .tile').length && element(w, 'lobby').hidden, 'раунд на экране');
  return { frame, w, game, chat: w.slovolov.chat, view: w.slovolov.view };
}

function noImages(w) {
  Object.defineProperty(w.HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return this.getAttribute('data-src') || ''; },
    set(value) { this.setAttribute('data-src', value); },
  });
}

function showSource(w, visible) {
  w.dispatchEvent(new w.CustomEvent('obsSourceVisibleChanged', { detail: { visible } }));
}

function fakeSockets(chat) {
  const sockets = [];
  chat.Socket = class {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }

    send(line) {
      this.sent.push(line);
    }

    close() {
      this.closed = true;
    }
  };
  return sockets;
}

const EMOTE_REPLIES = {
  'https://7tv.io/v3/emote-sets/global': {
    emotes: [{ name: 'catJAM', id: '01ABCDEFGHJKMNPQRSTVWXYZ01' }, { name: 'плохой', id: '../x' }],
  },
  'https://7tv.io/v3/users/twitch/123': {
    emote_set: {
      emotes: [{ name: 'Channel7', id: '01ZZZZZZZZZZZZZZZZZZZZZZZZ' }, { name: 'Dup', id: '7tv7tv7tv7' }],
    },
  },
  'https://api.betterttv.net/3/cached/emotes/global': [
    { id: '5f1b0186cf6d2144653d2970', code: 'catJAM' },
    { id: '54fa8f1401e468494b85b537', code: ':tf:' },
  ],
  'https://api.betterttv.net/3/cached/users/twitch/123': {
    channelEmotes: [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaa', code: 'Dup' }],
    sharedEmotes: [{ id: 'bbbbbbbbbbbbbbbbbbbbbbbb', code: 'Shared' }],
  },
  'https://api.frankerfacez.com/v1/set/global': {
    default_sets: [3],
    sets: {
      3: {
        emoticons: [
          { id: 28136, name: 'LilZ', urls: { 1: 'x', 2: 'x' } },
          { id: 9, name: 'ZrehplaR', urls: { 1: 'x' } },
        ],
      },
      4330: { emoticons: [{ id: 1, name: 'NotForAll', urls: { 1: 'x' } }] },
    },
  },
  'https://api.frankerfacez.com/v1/room/id/123': {
    room: { set: 77 },
    sets: {
      77: { emoticons: [{ id: 720810, name: 'Dance', urls: { 1: 'x', 2: 'x' }, animated: { 1: 'x', 2: 'x' } }] },
    },
  },
};

test('раскладка: клетка — самая крупная из возможных, столбцов не больше трёх', () => {
  const lengths = (...groups) => groups.reduce((list, [count, length]) => list.concat(Array(count).fill(length)), []);
  const many = layout(lengths([12, 3], [15, 4], [10, 5], [5, 6], [2, 7], [1, 8]), 704, 488);
  eq(many.rows, 15);
  ok(many.cell >= 26 && many.cell <= 28, many.cell);
  const usual = layout(lengths([7, 3], [8, 4], [3, 5], [1, 6], [1, 7]), 704, 466);
  eq(usual.rows, 10);
  ok(usual.cell >= 38, usual.cell);
  eq(layout(lengths([4, 3]), 704, 466), { cell: 46, rows: 4 });
  eq(layout([], 704, 466), { cell: 46, rows: 1 });
  const wide = layout(lengths([20, 12]), 704, 466);
  eq([wide.rows, wide.cell], [10, 25.5]);
});

test('счёт: занимает всё место, при переполнении — десятка общего счёта и итоги раунда', () => {
  eq(sideRows(3, 5, 16), { round: 3, total: 13 });
  eq(sideRows(0, 0, 16), { round: 1, total: 15 });
  eq(sideRows(12, 30, 16), { round: 6, total: 10 });
  eq(sideRows(3, 30, 16), { round: 3, total: 13 });
  eq(sideRows(12, 5, 16), { round: 11, total: 5 });
  eq(sideRows(40, 40, 16), { round: 6, total: 10 });
});

test('звуки: каждый не пуст, не перегружен и не тянется', async () => {
  eq(SOUNDS.slice().sort(), ['bonus', 'end', 'guess', 'hint', 'long', 'shuffle', 'start', 'tick', 'win']);
  for (const name of SOUNDS) {
    const loud = await measure(name, 100), quiet = await measure(name, 30);
    ok(loud.peak > 0.08 && loud.peak < 0.98, name + ': пик ' + loud.peak.toFixed(3));
    ok(loud.seconds > 0.05 && loud.seconds < 3.6, name + ': длится ' + loud.seconds.toFixed(2) + ' с');
    ok(quiet.peak < loud.peak * 0.7, name + ': громкость не слушается настройки');
  }
  ok((await measure('guess', 0)).peak < 0.001);
});

test('оверлей: открылся — отсчёт десять секунд, потом раунд', async () => {
  forget();
  const frame = await overlay();
  const w = frame.contentWindow, game = w.slovolov.game;
  eq(game.state, 'countdown');
  ok(Math.abs(game.startsAt - game.clock() - 10) < 1.5);
  await until(() => !element(w, 'stage').hidden && !element(w, 'lobby').hidden, 'отсчёт на экране');
  ok(['10', '9'].includes(element(w, 'countdown-number').textContent));
  ok(element(w, 'play').hidden);
  eq(all(w, '#lobby-tiles .tile').length, 8);
  eq(w.slovolov.chat.status.state, 'off');
  game.tick(game.startsAt);
  await until(() => element(w, 'lobby').hidden && all(w, '#words .slot').length, 'раунд на экране');
  const state = game.snapshot();
  eq([state.state, all(w, '#letters .tile').length, all(w, '#words .slot').length],
    ['playing', state.letters.length, state.total]);
  ok(element(w, 'play').classList.contains('enter'));
  eq(w.slovolov.view.heard, ['start']);
  frame.remove();
});

test('оверлей: отсчёт не откатывается назад, когда догрузились смайлики', async () => {
  forget();
  const frame = await overlay();
  const w = frame.contentWindow, { game, chat, view } = w.slovolov;
  noImages(w);
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  w.fetch = async (url) => {
    await gate;
    const reply = EMOTE_REPLIES[String(url)];
    return reply ? { ok: true, status: 200, json: async () => reply } : { ok: false, status: 404 };
  };
  const shown = () => Number(element(w, 'countdown-number').textContent);
  const images = () => all(w, '#chat .msg img').map((image) => image.getAttribute('data-src'));
  await until(() => !element(w, 'lobby').hidden && shown() > 0, 'отсчёт на экране');
  const first = shown();
  chat.onMessage('Оля', 'catJAM привет', false, {});
  chat.status.roomId = '123';
  game._bump();
  await until(() => shown() < first, 'отсчёт пошёл', 3000);
  eq(images(), []);
  const before = shown();
  release();
  await until(() => view.emotes.size, 'смайлики загружены');
  const after = [shown()];
  await wait(300);
  after.push(shown());
  ok(Math.max(...after) <= before, after.join(', ') + ' после ' + before);
  eq(images(), ['https://cdn.7tv.app/emote/01ABCDEFGHJKMNPQRSTVWXYZ01/2x.webp']);
  frame.remove();
});

test('оверлей: на паузе вместо игры — счёт раунда слева и общий счёт справа', async () => {
  forget();
  const { frame, w, game, chat, view } = await playing('hint_every=0');
  const words = game.answers().words.map((slot) => slot.word);
  const short = words[0], long = words[words.length - 1];
  const rows = (id) => all(w, '#' + id + ' li').map((row) => [row.querySelector('.name').textContent,
    row.querySelector('.points').textContent]);
  const expected = [['Вася', short.length], ['Петя', long.length]].sort((a, b) => b[1] - a[1]);
  chat.onMessage('Вася', short, false, {});
  chat.onMessage('Петя', long, false, {});
  await until(() => all(w, '#words .slot.open').length === 2, 'два слова открыты');
  ok(element(w, 'pause').hidden);
  const field = box(element(w, 'main')), card = box(element(w, 'card'));
  game.pause();
  await until(() => !element(w, 'pause').hidden, 'экран паузы');
  eq([element(w, 'head').hidden, element(w, 'play').hidden, element(w, 'lobby').hidden], [true, true, true]);
  eq([w.document.querySelector('#pause h2').textContent, element(w, 'h-pause-round').textContent],
    ['Пауза', 'В этом раунде']);
  eq(rows('pause-round'), expected.map(([name, points]) => [name, '+' + points]));
  eq(rows('pause-total'), expected.map(([name, points]) => [name, String(points)]));
  const main = box(element(w, 'main')), left = box(element(w, 'board-round')), right = box(element(w, 'board-total'));
  ok(main[0] <= left[0] && left[1] < right[0] && right[1] <= main[1], [main, left, right].join(' | '));
  eq([w.getComputedStyle(element(w, 'side')).display, main[1] > field[1], box(element(w, 'card'))],
    ['none', true, card]);
  chat.onMessage('Оля', words[1], false, {});
  await until(() => element(w, 'chat').innerText.includes('Оля'), 'сообщение в чате');
  eq([game.snapshot().found, rows('pause-round').length], [2, 2]);
  game.resume();
  await until(() => element(w, 'pause').hidden && !element(w, 'play').hidden, 'игра вернулась');
  eq([all(w, '#words .slot.open').length, element(w, 'head').hidden], [2, false]);
  eq([w.getComputedStyle(element(w, 'side')).display, box(element(w, 'main'))], ['flex', field]);
  await wait(300);
  eq(view.heard.filter((name) => name === 'start').length, 1);
  game.skip();
  await until(() => element(w, 'card').classList.contains('results'), 'итоги раунда');
  game.pause();
  await until(() => !element(w, 'pause').hidden, 'пауза на итогах');
  eq(element(w, 'h-pause-round').textContent, 'Итоги раунда');
  frame.remove();
  forget();
});

test('оверлей: пауза во время отсчёта в минималистичном оверлее — рамка на месте, потом отсчёт продолжается', async () => {
  forget();
  const frame = await overlay('mini=1');
  const w = frame.contentWindow, game = w.slovolov.game;
  await until(() => !element(w, 'lobby').hidden, 'отсчёт на экране');
  const field = box(element(w, 'main')), card = box(element(w, 'card'));
  game.pause();
  await until(() => !element(w, 'pause').hidden && element(w, 'lobby').hidden, 'экран паузы');
  eq(all(w, '#pause-round li').map((row) => row.textContent), ['раунд ещё не начался']);
  eq(all(w, '#pause-total li').map((row) => row.textContent), ['пока пусто']);
  eq([box(element(w, 'main')), box(element(w, 'card'))], [field, card]);
  game.resume();
  await until(() => element(w, 'pause').hidden && !element(w, 'lobby').hidden, 'снова отсчёт');
  ok(Number(element(w, 'countdown-number').textContent) >= 8);
  frame.remove();
  forget();
});

test('оверлей: источник скрыли — игра остановилась, показали — отсчёт и новое слово', async () => {
  forget();
  const { frame, w, game } = await playing();
  const first = game.answers().base;
  showSource(w, false);
  await until(() => element(w, 'stage').hidden, 'оверлей убран');
  eq(game.state, 'stopped');
  showSource(w, true);
  await until(() => !element(w, 'lobby').hidden, 'отсчёт на экране');
  eq(game.state, 'countdown');
  ok(game.startsAt - game.clock() > 8.5);
  game.tick(game.startsAt);
  await until(() => element(w, 'lobby').hidden, 'новый раунд');
  eq(game.snapshot().round, 2);
  no(game.answers().base === first);
  showSource(w, true);
  eq(game.state, 'countdown');
  await until(() => !element(w, 'lobby').hidden && element(w, 'play').hidden, 'снова отсчёт');
  frame.remove();
});

test('оверлей: сайт обновился — страница перезагружается сама, но не посреди раунда', async () => {
  forget();
  const { frame, w, game } = await playing();
  const fetchFile = w.fetch.bind(w);
  w.fetch = (url, options) => (options && options.method === 'HEAD'
    ? Promise.resolve({ ok: true, headers: { get: () => 'новая версия' } })
    : fetchFile(url, options));
  w.loadedBefore = true;
  await wait(5500);
  ok(frame.contentWindow.loadedBefore);
  game.skip();
  await until(() => !frame.contentWindow.loadedBefore, 'страница перезагрузилась');
  frame.remove();
  forget();
});

test('оверлей: слово из чата открывается, команды слушаются модератора', async () => {
  forget();
  const { frame, w, game, chat } = await playing();
  const word = game.answers().words[0].word;
  chat.onMessage('Вася', word, false, { msgId: 'm1', login: 'vasya', color: '#FF69B4' });
  chat.onMessage('Петя', 'всем привет', false, { msgId: 'm2', login: 'petya', color: '' });
  await until(() => all(w, '#words .slot.open').length === 1, 'слово открылось');
  const text = () => element(w, 'chat').innerText;
  ok(text().includes('Вася') && text().includes('+' + word.length), text());
  ok(element(w, 'list-total').innerText.includes('Вася') && element(w, 'list-round').innerText.includes('Вася'));
  eq(all(w, '#words .slot.open')[0].innerText.replace(/\s/g, '').toLowerCase(), word);
  chat.onClear({ msgId: 'm2' });
  await until(() => !text().includes('всем привет'), 'сообщение убрано');
  eq(game.snapshot().found, 1);
  chat.onMessage('Петя', '!словолов-раунд', false, {});
  eq(game.state, 'playing');
  chat.onMessage('Модер', '!словолов-раунд', true, {});
  await until(() => element(w, 'card').classList.contains('results'), 'итоги раунда');
  chat.onMessage('Модер', '!словолов-сброс', true, {});
  await until(() => element(w, 'list-total').innerText.includes('пока пусто'), 'счёт сброшен');
  frame.remove();
});

test('оверлей: окошко под вебку на общем месте, минималистичный оверлей — вертикальный и без фона', async () => {
  forget();
  const full = await playing();
  eq([box(element(full.w, 'card')), box(element(full.w, 'main'))], [[0, 1280], [318, 1038]]);
  eq(camAt(full.w), [18, 494, 280, 210], 'окошко под вебку — там же, где в других играх');
  full.frame.remove();
  const vtuber = await playing('webcam=vtuber');
  ok(vtuber.w.document.body.classList.contains('vtuber'));
  eq(camAt(vtuber.w), [18, 344, 280, 360], 'окошко витубера — там же, где в других играх');
  eq(box(element(vtuber.w, 'main'))[1], 1038, 'правый край поля на месте');
  vtuber.frame.remove();
  const back = await playing();
  const card = back.w.getComputedStyle(element(back.w, 'card'));
  eq([card.borderRadius, card.boxShadow], ['0px', 'none'], 'фон до краёв, без скруглений, как в Чатобороне');
  back.frame.remove();
  const mini = await playing('mini=1&accent=3fa7ff');
  ok(mini.w.document.body.classList.contains('mini'));
  const stage = box(element(mini.w, 'stage')), field = box(element(mini.w, 'main'));
  ok(Math.abs(stage[1] - stage[0] - 1280 / 3) <= 1 && field[0] - stage[0] === 12 && stage[1] - field[1] === 12,
    'вертикальная сцена 640×1080: ' + [stage, field]);
  for (const node of [mini.w.document.querySelector('.chatbox'), element(mini.w, 'side'), mini.w.document.querySelector('.cam'),
    element(mini.w, 'round').parentNode, element(mini.w, 'timeline')]) {
    eq(mini.w.getComputedStyle(node).display, 'none');
  }
  eq(mini.w.getComputedStyle(element(mini.w, 'card')).backgroundImage, 'none');
  ok(mini.w.document.querySelector('.head .logo').naturalWidth > 0, 'логотип сайта рядом с названием');
  const titleTiles = all(mini.w, '#brand-tiles .tile').map((tile) => tile.getBoundingClientRect());
  eq(titleTiles.length, 8, 'название — плашками');
  ok(titleTiles[7].right <= box(element(mini.w, 'main'))[1], 'название влезает в ширину');
  eq(mini.w.document.documentElement.style.getPropertyValue('--accent'), '', 'цвет из ссылки не берётся');
  const rows = Number(element(mini.w, 'words').style.getPropertyValue('--rows'));
  const words = element(mini.w, 'words'), lengths = all(mini.w, '#words .slot').map((slot) => slot.children.length);
  eq(rows, layout(lengths, words.clientWidth, words.clientHeight, 4, Infinity).rows, 'столбцы — под самые крупные клетки');
  const many = Array.from({ length: 45 }, (_, i) => 4 + Math.floor(i / 9));
  const packed = layout(many, 608, 520, 4, Infinity), two = layout(many, 608, 520, 2, Infinity);
  ok(packed.cell > two.cell && Math.ceil(45 / packed.rows) >= 3, 'много слов — больше столбцов, клетки крупнее');
  await until(() => !mini.w.document.getAnimations().length, 'плашки разложены');
  const tiles = all(mini.w, '#letters .tile').map((tile) => tile.getBoundingClientRect());
  ok(Math.abs(tiles[0].left - field[0]) <= 1 && Math.abs(tiles[tiles.length - 1].right - field[1]) <= 1, 'буквы — ровно во всю ширину');
  ok(tiles[0].height > tiles[0].width, 'буквы ужаты в ширину');
  mini.frame.remove();
  const nocam = await playing('webcam=0');
  eq(nocam.w.getComputedStyle(nocam.w.document.querySelector('.cam')).display, 'none');
  nocam.frame.remove();
});

test('оверлей: общий счёт переживает перезагрузку страницы', async () => {
  forget();
  let round = await playing();
  const word = round.game.answers().words[0].word;
  round.game.feed('Вася', word);
  round.frame.remove();
  round = await playing();
  eq(round.game.snapshot().top, [{ name: 'Вася', score: word.length, words: 1 }]);
  await until(() => element(round.w, 'list-total').innerText.includes('Вася'), 'счёт на экране');
  round.frame.remove();
  forget();
});

test('оверлей: сорок пять слов помещаются в три столбика, добавленные буквы — в строку', async () => {
  forget();
  const { frame, w, game, view } = await playing('extra_letters=4&base_min=8&base_max=8');
  const tiles = element(w, 'letters');
  eq(all(w, '#letters .tile').length, 12);
  ok(tiles.scrollWidth <= tiles.clientWidth);
  const words = element(w, 'words');
  ok(words.scrollWidth <= words.clientWidth && words.scrollHeight <= words.clientHeight);
  const crowded = Object.assign(game.snapshot(), { round: 99, total: 45, found: 0,
    words: Array.from({ length: 45 }, (_, i) => ({ len: 3 + Math.floor(i / 8), word: null, by: null, closed: false,
      missed: false, hint: '' })) });
  view.render(crowded);
  eq(words.children.length, 45);
  eq(w.getComputedStyle(words).getPropertyValue('--rows').trim(), '15');
  ok(parseFloat(w.getComputedStyle(words).getPropertyValue('--cell')) >= 26);
  ok(words.scrollWidth <= words.clientWidth && words.scrollHeight <= words.clientHeight);
  eq(new Set(Array.from(words.children, (slot) => Math.round(slot.getBoundingClientRect().left))).size, 3);
  ok(element(w, 'play').classList.contains('dense'));
  frame.remove();
});

test('оверлей: счёт и правила помещаются в столбик, правила — под счётом', async () => {
  forget();
  const { frame, w, game } = await playing();
  for (let i = 0; i < 40; i++) game.scores.add('зритель' + i, 40 - i);
  game.answers().words.slice(0, 3).forEach((slot, i) => game.feed('игрок' + i, slot.word));
  await until(() => all(w, '#list-round li').length === 3, 'счёт раунда');
  const side = element(w, 'side');
  ok(side.scrollHeight <= side.clientHeight);
  ok(element(w, 'rules').getBoundingClientRect().top > element(w, 'list-total').getBoundingClientRect().bottom);
  const total = all(w, '#list-total li');
  ok(total.length >= 10);
  ok(total[total.length - 1].textContent.startsWith('и ещё '));
  eq(all(w, '#rules li').length, 5);
  frame.remove();
  forget();
});

test('оверлей: буквы перемешиваются на глазах, звуки — по событиям игры', async () => {
  forget();
  const { frame, w, game, view } = await playing('hint_every=0');
  const heard = view.heard;
  eq(heard, ['start']);
  const shown = () => all(w, '#letters .tile').map((tile) => tile.textContent).join('');
  const before = shown();
  game._shuffle(game.clock());
  await until(() => w.document.querySelector('#letters .tile.moved'), 'плашки поехали');
  no(shown() === before);
  eq(Array.from(shown()).sort().join(''), Array.from(before).sort().join(''));
  eq(all(w, '#letters .tile.moved').length, before.length);
  eq(heard[1], 'shuffle');
  const first = game.answers().words[0].word;
  game.feed('Вася', first);
  await until(() => heard.length === 3, 'звук угаданного слова');
  eq(heard[2], first.length >= 6 ? 'long' : 'guess');
  game.skip();
  await until(() => heard.length === 4, 'звук конца раунда');
  eq(heard[3], 'end');
  game.skip();
  await until(() => heard.length === 5, 'звук начала раунда');
  eq(heard[4], 'start');
  frame.remove();
});

test('оверлей: без звука — тишина', async () => {
  forget();
  const { frame, w, game, view } = await playing('sound=0');
  game.feed('Вася', game.answers().words[0].word);
  await until(() => w.document.querySelector('#words .slot.open'), 'слово открылось');
  eq(view.heard, []);
  frame.remove();
});

test('оверлей: в чате — «уже было», автор игры и смайлики четырёх сервисов', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const dev = game.snapshot().stars[0][0];
  noImages(w);
  const asked = [];
  w.fetch = async (url) => {
    asked.push(String(url));
    const reply = EMOTE_REPLIES[String(url)];
    return reply ? { ok: true, status: 200, json: async () => reply } : { ok: false, status: 404 };
  };
  const rows = () => all(w, '#chat .msg');
  const images = (row) => Array.from(row.querySelectorAll('img'), (image) => image.getAttribute('data-src'));
  const word = game.answers().words[0].word;
  chat.onMessage('Вася', word, false, {});
  chat.onMessage('Петя', word, false, {});
  chat.onMessage(dev, 'всем привет', false, { login: dev });
  chat.onMessage('Оля', 'Kappa ну и буквы constructor', false, { emotes: { Kappa: '25' } });
  await until(() => rows().length === 4, 'четыре сообщения');
  no(rows()[0].innerText.includes('уже было'));
  ok(rows()[1].innerText.includes('уже было'), rows()[1].innerText);
  ok(rows()[2].querySelector('b').classList.contains('rainbow'));
  eq(w.getComputedStyle(rows()[2].querySelector('b')).animationName, 'rainbow');
  eq([w.getComputedStyle(rows()[2]).borderTopWidth, w.getComputedStyle(rows()[2], '::before').content], ['0px', 'none']);
  eq(w.getComputedStyle(rows()[2].querySelector('.text')).color, w.getComputedStyle(rows()[0]).color);
  eq(images(rows()[3]), ['https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0']);
  ok(rows()[3].innerText.includes('ну и буквы constructor'));
  chat.onMessage(dev, game.answers().words[1].word, false, { login: dev });
  await until(() => w.document.querySelector('#list-round .name.rainbow'), 'ник автора в счёте');
  ok(w.document.querySelector('#list-total .name.rainbow'));
  chat.status.roomId = '123';
  game._bump();
  await until(() => asked.length === 6, 'запросы за смайликами');
  eq(asked.slice().sort(), Object.keys(EMOTE_REPLIES).sort());
  chat.onMessage('Оля', 'catJAM Channel7 :tf: Shared LilZ ZrehplaR Dance Dup NotForAll плохой', false, {});
  await until(() => rows().length === 6 && rows()[5].querySelectorAll('img').length === 8, 'смайлики');
  eq(images(rows()[5]), [
    'https://cdn.7tv.app/emote/01ABCDEFGHJKMNPQRSTVWXYZ01/2x.webp',
    'https://cdn.7tv.app/emote/01ZZZZZZZZZZZZZZZZZZZZZZZZ/2x.webp',
    'https://cdn.betterttv.net/emote/54fa8f1401e468494b85b537/2x',
    'https://cdn.betterttv.net/emote/bbbbbbbbbbbbbbbbbbbbbbbb/2x',
    'https://cdn.frankerfacez.com/emote/28136/2',
    'https://cdn.frankerfacez.com/emote/9/1',
    'https://cdn.frankerfacez.com/emote/720810/animated/2',
    'https://cdn.7tv.app/emote/7tv7tv7tv7/2x.webp']);
  ok(rows()[5].innerText.includes('NotForAll плохой'));
  const kept = rows()[5];
  chat.onMessage('Оля', 'ещё сообщение', false, { msgId: 'm7' });
  await until(() => rows().length === 7, 'седьмое сообщение');
  ok(rows()[5] === kept);
  chat.onClear({ msgId: 'm7' });
  await until(() => rows().length === 6, 'сообщение убрано');
  ok(rows()[5] === kept);
  frame.remove();
});

test('оверлей: у особых ников свой цвет — в чате и в счёте, без рамки', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node, pseudo) => w.getComputedStyle(node, pseudo);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('SukoshiSSRB', 'всем привет', false, { login: 'sukoshissrb' });
  chat.onMessage('FRA3A', 'привет', false, { login: 'fra3a' });
  chat.onMessage('WELOVEGAMES', game.answers().words[0].word, false, { login: 'welovegames' });
  chat.onMessage('Sumaizu', 'привет', false, { login: 'sumaizu' });
  chat.onMessage('Петя', 'привет', false, { login: 'petya' });
  await until(() => rows().length === 5, 'пять сообщений');
  eq(rows().map((row) => row.className), ['msg pop', 'msg pop', 'msg hit pop', 'msg pop', 'msg pop']);
  const [white, thyme, heart, rainbow, plain] = rows();
  const colors = ['rgb(255, 255, 255)', 'rgb(94, 220, 31)'];
  eq([white, thyme].map((row) => style(row.querySelector('b')).color), colors);
  eq(style(heart.querySelector('b')).animationName, 'heart-reds');
  eq(rainbow.querySelector('b').className, 'rainbow');
  for (const row of rows()) {
    eq([style(row).borderTopWidth, style(row, '::before').content, style(row, '::after').content], ['0px', 'none', 'none']);
  }
  const height = (row) => Math.round(row.getBoundingClientRect().height);
  ok(Math.abs(height(rainbow) - height(plain)) <= 1);
  await until(() => w.document.querySelector('#list-round .name.heart'), 'ник в счёте раунда');
  eq(style(w.document.querySelector('#list-total .name.heart')).animationName, 'heart-reds');
  frame.remove();
  forget();
});

test('оверлей: ник higashi_vo — бьётся сердцем, в лад в чате и в счёте', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node, pseudo) => w.getComputedStyle(node, pseudo);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('higashi_vo', 'привет', false, { login: 'higashi_vo' });
  await wait(700);
  chat.onMessage('higashi_vo', game.answers().words[0].word, false, { login: 'higashi_vo' });
  await until(() => rows().length === 2, 'два сообщения');
  eq(style(rows()[0]).borderTopWidth, '0px');
  eq(style(rows()[0].querySelector('b')).animationName, 'heartbeat');
  await until(() => w.document.querySelector('#list-round .name.snow'), 'ник в счёте раунда');
  await until(() => inStep(w, 'heartbeat', 4), 'сердцебиение в чате и в счёте идёт в лад');
  frame.remove();
  forget();
});

test('оверлей: ник Renozis — красный, из середины мерцает блик, в лад в чате и в счёте', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node, pseudo) => w.getComputedStyle(node, pseudo);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('Renozis', 'привет', false, { login: 'renozis' });
  await wait(700);
  chat.onMessage('Renozis', game.answers().words[0].word, false, { login: 'renozis' });
  await until(() => rows().length === 2, 'два сообщения');
  eq(style(rows()[0]).borderTopWidth, '0px');
  eq(style(rows()[0].querySelector('b')).animationName, 'glare');
  await until(() => w.document.querySelector('#list-round .name.glare'), 'ник в счёте раунда');
  await until(() => inStep(w, 'glare', 4), 'блик в чате и в счёте мерцает в лад');
  frame.remove();
  forget();
});

test('оверлей: ник sulffur_ — переливы нефрита, фиолетового и красного с бликом, в лад в чате и в счёте', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node) => w.getComputedStyle(node);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('sulffur_', 'привет', false, { login: 'sulffur_' });
  await wait(700);
  chat.onMessage('sulffur_', game.answers().words[0].word, false, { login: 'sulffur_' });
  await until(() => rows().length === 2, 'два сообщения');
  const nick = rows()[0].querySelector('b');
  eq([nick.className, style(nick).animationName, style(nick).webkitTextFillColor], ['gem', 'gem', 'rgba(0, 0, 0, 0)']);
  eq(style(rows()[0]).borderTopWidth, '0px');
  await until(() => w.document.querySelector('#list-round .name.gem'), 'ник в счёте раунда');
  await until(() => inStep(w, 'gem', 4), 'переливы в чате и в счёте идут в лад');
  frame.remove();
  forget();
});

test('оверлей: ник Seruka — розовые переливы, в лад в чате и в счёте', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node) => w.getComputedStyle(node);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('Seruka', 'привет', false, { login: 'seruka' });
  await wait(700);
  chat.onMessage('Seruka', game.answers().words[0].word, false, { login: 'seruka' });
  await until(() => rows().length === 2, 'два сообщения');
  const nick = rows()[0].querySelector('b');
  eq([nick.className, style(nick).animationName], ['sakura', 'sakura']);
  await until(() => w.document.querySelector('#list-round .name.sakura'), 'ник в счёте раунда');
  await until(() => inStep(w, 'sakura', 4), 'переливы в чате и в счёте идут в лад');
  frame.remove();
  forget();
});

test('оверлей: ник noika__ — волна света, в лад в чате и в счёте', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const style = (node) => w.getComputedStyle(node);
  const rows = () => all(w, '#chat .msg');
  chat.onMessage('noika__', 'привет', false, { login: 'noika__' });
  await wait(700);
  chat.onMessage('noika__', game.answers().words[0].word, false, { login: 'noika__' });
  await until(() => rows().length === 2, 'два сообщения');
  const nick = rows()[0].querySelector('b');
  eq([nick.className, style(nick).animationName], ['lime', 'lime']);
  await until(() => w.document.querySelector('#list-round .name.lime'), 'ник в счёте раунда');
  await until(() => inStep(w, 'lime', 4), 'переливы в чате и в счёте идут в лад');
  frame.remove();
  forget();
});

function inStep(w, name, count) {
  const phases = w.document.getAnimations().filter((item) => item.animationName === name)
    .map((item) => item.effect.getComputedTiming().progress);
  if (phases.length < count || phases.includes(null)) return false;
  const range = Math.max(...phases) - Math.min(...phases);
  return Math.min(range, 1 - range) < 0.02;
}

test('оверлей: радуга автора идёт в лад — и после того, как источник скрыли и показали', async () => {
  forget();
  const { frame, w, game, chat } = await playing('hint_every=0');
  const dev = game.snapshot().stars[0][0];
  chat.onMessage(dev, 'всем привет', false, { login: dev });
  await wait(700);
  chat.onMessage(dev, game.answers().words[0].word, false, { login: dev });
  await until(() => inStep(w, 'rainbow', 4), 'ник в чате и в счёте переливается в лад');
  showSource(w, false);
  await until(() => element(w, 'stage').hidden, 'оверлей убран');
  await wait(450);
  showSource(w, true);
  await until(() => !element(w, 'stage').hidden, 'оверлей на экране');
  chat.onMessage(dev, 'я снова тут', false, { login: dev });
  await until(() => inStep(w, 'rainbow', 4), 'после возвращения радуга снова идёт в лад');
  frame.remove();
  forget();
});


test('оверлей: угаданное слово подсвечивается, а поле слов не обрезает подсветку и буквы подсказок', async () => {
  forget();
  const { frame, w, game } = await playing('hint_every=0');
  eq(w.getComputedStyle(element(w, 'words')).overflow, 'visible');
  const animations = (selector) => w.getComputedStyle(w.document.querySelector(selector)).animationName;
  game.feed('Вася', game.answers().words[0].word);
  await until(() => w.document.querySelector('#words .slot.open.pop'), 'слово открылось');
  ok(animations('#words .slot.open span').includes('cell-glow'));
  game._hint(game.clock());
  await until(() => w.document.querySelector('#words span.hinted'), 'буква подсказки');
  eq(animations('#words span.hinted'), 'hint-in');
  game.skip();
  await until(() => w.document.querySelector('#words .slot.missed.pop'), 'неугаданные слова открыты');
  eq(animations('#words .slot.missed span'), 'cell-flip');
  frame.remove();
});

test('встроенный оверлей: пока игру не начали — неподвижный пример', async () => {
  forget();
  const frame = await embedded('min_len=4&hint_every=10');
  const w = frame.contentWindow, api = w.slovolov;
  eq([api.game.state, api.chat.status.state], ['stopped', 'off']);
  const chat = element(w, 'chat').innerText;
  ok(chat.includes('уже было') && chat.includes('вне клеток') && chat.includes('+4'), chat);
  ok(all(w, '#list-round li').length >= 3 && all(w, '#list-total li').length >= 10);
  ok(element(w, 'rules').innerText.includes('От 4 букв') && element(w, 'rules').innerText.includes('раз в 10 с'));
  ok(all(w, '#words .slot').every((slot) => slot.children.length >= 4));
  eq([all(w, '#words .slot').length, all(w, '#letters .tile').length], [22, 9]);
  const label = element(w, 'label').textContent;
  await wait(600);
  eq(element(w, 'label').textContent, label);
  eq(api.view.heard, []);
  api.apply({ mini: true, max_words: 5, extra_letters: 0 });
  ok(w.document.body.classList.contains('mini'));
  eq([all(w, '#words .slot').length, all(w, '#letters .tile').length], [5, 7]);
  showSource(w, true);
  eq(api.game.state, 'stopped');
  frame.remove();
});

test('встроенный оверлей: «начать» — настоящая игра, настройки меняются на ходу, «остановить» — пример', async () => {
  forget();
  const frame = await embedded();
  const w = frame.contentWindow, api = w.slovolov;
  const sockets = fakeSockets(api.chat);
  api.apply({ channel: 'some_channel' });
  eq(sockets.length, 0);
  api.start();
  eq([api.game.state, sockets.length, sockets[0].closed], ['countdown', 1, false]);
  await until(() => !element(w, 'lobby').hidden, 'отсчёт на экране');
  ok(element(w, 'chat').innerText.includes('пока тихо'));
  api.game.tick(api.game.startsAt);
  await until(() => element(w, 'lobby').hidden && all(w, '#words .slot').length, 'раунд на экране');
  const word = api.game.answers().words[0].word;
  api.chat.onMessage('Вася', word, false, {});
  await until(() => all(w, '#words .slot.open').length === 1, 'слово открылось');
  const opened = w.document.querySelector('#words .slot.open');
  await until(() => api.view.heard.length === 2, 'звук угаданного слова');
  api.apply({ channel: 'some_channel', mini: true, hint_every: 77, shuffle_every: 0 });
  eq([api.game.state, api.game.s.hint_every, api.game.snapshot().round], ['playing', 77, 1]);
  await until(() => w.document.body.classList.contains('mini'), 'минималистичный оверлей на ходу');
  await wait(300);
  eq([all(w, '#words .slot.open').length, w.document.querySelector('#words .slot.open') === opened], [1, true]);
  eq(api.view.heard.length, 2);
  showSource(w, false);
  eq(api.game.state, 'playing');
  api.apply({ channel: 'other_channel' });
  eq([sockets.length, sockets[0].closed, api.chat.channel, api.game.snapshot().top], [2, true, 'other_channel', []]);
  api.stop();
  eq([api.game.state, api.chat.status.state, sockets[1].closed], ['stopped', 'off', true]);
  await until(() => element(w, 'chat').innerText.includes('уже было'), 'снова пример');
  api.start();
  eq([api.game.state, sockets.length], ['countdown', 3]);
  api.stop();
  frame.remove();
  forget();
});

const gameOf = (w) => element(w, 'game').contentWindow;
const mainPage = (query = '') => open('index.html' + query,
  (w) => gameOf(w).slovolov && gameOf(w).slovolov.game && !element(w, 'play').disabled);
const link = (w) => element(w, 'link').value;
const query = (w) => (link(w).split('?')[1] || '');
const NUMBER_FIELDS = ['pause', 'hint_every', 'shuffle_every', 'round_time', 'base_min', 'base_max', 'extra_letters',
  'min_len', 'max_words', 'min_words', 'volume'];
const RECOMMENDED = ['20', '10', '30', '0', '5', '8', '2', '4', '45', '6', '100'];
const shownNumbers = (w) => NUMBER_FIELDS.map((key) => element(w, 's-' + key).value);

function type(w, id, value) {
  const field = element(w, id);
  if (field.type === 'checkbox') field.checked = value;
  else field.value = value;
  field.dispatchEvent(new w.Event('input', { bubbles: true }));
  field.dispatchEvent(new w.Event('change', { bubbles: true }));
}

test('страница: при первом заходе — пример, рекомендуемые настройки и готовая ссылка для OBS', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow, game = gameOf(w);
  ok(link(w).endsWith('/site/overlay.html'), link(w));
  ok(element(w, 'link-status').textContent.includes('канал'));
  eq(element(w, 'status').textContent, '');
  ok(element(w, 'link-panel').hidden && element(w, 'settings').hidden);
  ok(element(w, 'example-note').textContent.includes('Пример') && !element(w, 'example-note').hidden);
  eq([game.slovolov.game.state, all(game, '#words .slot').length], ['stopped', 22]);
  eq(element(w, 'play').textContent, 'Начать');
  eq(shownNumbers(w), RECOMMENDED);
  ok(element(w, 's-sound').checked && element(w, 's-chat_commands').checked);
  eq(w.document.getElementById('save'), null);
  const author = w.document.querySelector('.author a');
  eq([author.textContent, author.getAttribute('href')], ['Sumaizu', 'https://twitch.tv/sumaizu']);
  const home = w.document.querySelector('.top .logo');
  eq([home.getAttribute('href'), home.target, home.querySelector('img').alt],
    ['https://gamesonstream.ru/', '', 'Games on Stream']);
  ok(home.querySelector('img').naturalWidth > 0, 'логотип загрузился');
  frame.remove();
  forget();
});

test('страница: логотип и кнопки — одной полосой по центру, внизу строка состояния и автор, игра между ними', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow;
  const place = (node) => node.getBoundingClientRect();
  const strip = w.document.querySelector('.top');
  const parts = [w.document.querySelector('.top .logo'), element(w, 's-channel'), element(w, 'play'),
    element(w, 'pause'), element(w, 'reset'), element(w, 'toggle-settings'), element(w, 'toggle-link')];
  const together = (note) => {
    const title = place(parts[0]);
    parts.forEach((node, i) => {
      ok(place(node).top < title.bottom && place(node).bottom > title.top, note + ': не в строке — ' + i);
      if (i) ok(place(node).left - place(parts[i - 1]).right < 30, note + ': разрыв перед ' + i);
    });
    const left = place(strip).left, right = w.innerWidth - place(strip).right;
    ok(Math.abs(left - right) <= 2, note + ': не по центру — ' + left + ' и ' + right);
  };
  together('окно 1280');
  const screen = place(element(w, 'game'));
  ok(screen.top < place(parts[0]).bottom + 30 && screen.bottom > w.innerHeight - 60, [screen.top, screen.bottom]);
  const foot = place(w.document.querySelector('.foot')), author = place(w.document.querySelector('.foot .author'));
  ok(foot.top >= screen.bottom && foot.bottom <= w.innerHeight, [foot.top, foot.bottom]);
  ok(w.document.querySelector('.foot').contains(element(w, 'status')));
  ok(Math.abs(author.left + author.right - w.innerWidth) <= 4, 'подпись по центру: ' + [author.left, author.right]);
  ok(Math.abs(screen.width / screen.height - 16 / 9) < 0.02);
  eq([w.document.documentElement.scrollHeight, w.document.documentElement.scrollWidth], [w.innerHeight, w.innerWidth]);
  frame.style.width = '1900px';
  await until(() => w.innerWidth === 1900, 'окно стало шире');
  together('окно 1900');
  ok(place(strip).left > 200, place(strip).left);
  const before = place(element(w, 'play')).left;
  element(w, 'status').textContent = 'Подключаюсь к чату очень_длинное_название_канала…';
  eq(place(element(w, 'play')).left, before);
  frame.remove();
  forget();
});

test('страница: ссылка для OBS выезжает по кнопке и не двигает игру', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow;
  const place = (node) => node.getBoundingClientRect();
  const toggle = element(w, 'toggle-link'), panel = element(w, 'link-panel'), screen = element(w, 'game');
  const before = place(screen);
  ok(panel.hidden);
  toggle.click();
  no(panel.hidden);
  eq(toggle.getAttribute('aria-expanded'), 'true');
  ok(place(panel).top >= place(toggle).bottom && place(panel).bottom > before.top);
  ok(place(element(w, 'link')).width > 300 && place(element(w, 'copy')).width > 0);
  eq([place(screen).top, place(screen).width], [before.top, before.width]);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  ok(panel.hidden);
  toggle.click();
  element(w, 'link').click();
  no(panel.hidden);
  element(w, 'status').click();
  ok(panel.hidden);
  eq(toggle.getAttribute('aria-expanded'), 'false');
  frame.remove();
  forget();
});

test('страница: кнопка «Настройки» открывает панель рядом с игрой', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow;
  const place = (node) => node.getBoundingClientRect();
  const toggle = element(w, 'toggle-settings'), panel = element(w, 'settings'), screen = element(w, 'game');
  ok(panel.hidden);
  eq(toggle.getAttribute('aria-expanded'), 'false');
  const wide = place(screen).width;
  toggle.click();
  no(panel.hidden);
  eq(toggle.getAttribute('aria-expanded'), 'true');
  ok(place(panel).left >= place(screen).right && place(screen).width < wide);
  ok(Math.abs(place(screen).width / place(screen).height - 16 / 9) < 0.02);
  ok(panel.scrollHeight > panel.clientHeight && place(panel).bottom <= w.innerHeight);
  eq(w.document.documentElement.scrollHeight, w.innerHeight);
  for (const id of ['s-mini', 'defaults']) {
    ok(place(element(w, id)).left >= place(panel).left && place(element(w, id)).right <= place(panel).right, id);
  }
  ok(place(w.document.querySelector('.switch')).height < 48);
  const commands = Array.from(w.document.querySelectorAll('.check code'));
  eq(commands.map((node) => node.textContent), ['!словолов-раунд', '!словолов-пауза', '!словолов-сброс', '!игры', '!правила', '!команды', '!баг']);
  ok(place(commands[1]).top > place(commands[0]).bottom - 2);
  toggle.click();
  ok(panel.hidden);
  eq(Math.round(place(screen).width), Math.round(wide));
  frame.remove();
  forget();
});

test('страница: «Начать» запускает игру в браузере, «Остановить» возвращает пример', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow, game = gameOf(w), api = game.slovolov;
  const sockets = fakeSockets(api.chat);
  element(w, 'play').click();
  eq([api.game.state, sockets.length], ['stopped', 0]);
  ok(element(w, 'status').classList.contains('warn') && element(w, 'status').textContent.includes('канал'));
  eq(w.document.activeElement, element(w, 's-channel'));
  element(w, 's-channel').value = 'https://twitch.tv/Some_One';
  element(w, 'toggle-link').click();
  no(element(w, 'link-panel').hidden);
  element(w, 'play').click();
  eq([element(w, 's-channel').value, query(w), api.game.state, sockets.length], ['some_one', 'channel=some_one',
    'countdown', 1]);
  eq(element(w, 'play').textContent, 'Остановить');
  ok(element(w, 'link-panel').hidden && element(w, 'example-note').hidden);
  await until(() => !element(game, 'lobby').hidden, 'отсчёт в рамке');
  api.game.tick(api.game.startsAt);
  await until(() => all(game, '#words .slot').length && element(game, 'lobby').hidden, 'раунд в рамке');
  await until(() => element(w, 'status').textContent === 'Подключаюсь к чату some_one…', 'состояние чата в шапке');
  ok(element(w, 'status').classList.contains('warn'));
  api.chat.onMessage('Вася', api.game.answers().words[0].word, false, {});
  await until(() => all(game, '#words .slot.open').length === 1, 'слово открылось');
  element(w, 'play').click();
  eq([api.game.state, element(w, 'play').textContent, sockets[0].closed], ['stopped', 'Начать', true]);
  await until(() => element(game, 'chat').innerText.includes('уже было'), 'снова пример');
  eq(element(w, 'status').textContent, '');
  no(element(w, 'example-note').hidden);
  frame.remove();
  forget();
});

test('страница: кнопки «Пауза» и «Продолжить» замораживают и возвращают раунд, «Сброс» обнуляет счёт', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow, game = gameOf(w), api = game.slovolov;
  fakeSockets(api.chat);
  const pause = element(w, 'pause'), reset = element(w, 'reset');
  eq([pause.textContent, pause.disabled, reset.textContent, reset.disabled], ['Пауза', true, 'Сброс', true]);
  element(w, 's-channel').value = 'some_one';
  element(w, 'play').click();
  eq([api.game.state, pause.disabled, reset.disabled], ['countdown', false, false]);
  await until(() => !element(game, 'lobby').hidden, 'отсчёт в рамке');
  api.game.tick(api.game.startsAt);
  await until(() => all(game, '#words .slot').length && element(game, 'lobby').hidden, 'раунд в рамке');
  api.chat.onMessage('Вася', api.game.answers().words[0].word, false, {});
  await until(() => all(game, '#words .slot.open').length === 1, 'слово открылось');
  pause.click();
  eq([api.game.state, pause.textContent, element(w, 'status').textContent], ['paused', 'Продолжить', 'Пауза']);
  await until(() => !element(game, 'pause').hidden && element(game, 'play').hidden, 'экран паузы в рамке');
  reset.click();
  eq([reset.textContent, api.game.snapshot().players], ['Точно?', 1]);
  const place = (node) => node.getBoundingClientRect(), title = place(w.document.querySelector('.top .logo'));
  for (const node of [pause, reset, element(w, 'toggle-link')]) {
    ok(place(node).top < title.bottom && place(node).bottom > title.top, node.id);
  }
  await until(() => reset.textContent === 'Сброс', 'без второго нажатия счёт остаётся', 8000);
  eq(api.game.snapshot().players, 1);
  reset.click();
  reset.click();
  eq([reset.textContent, api.game.snapshot().players], ['Сброс', 0]);
  pause.click();
  eq([api.game.state, pause.textContent], ['playing', 'Пауза']);
  await until(() => element(game, 'pause').hidden && all(game, '#words .slot.open').length === 1, 'раунд вернулся');
  api.game.feed('Модер', '!словолов-пауза', { mod: true });
  await until(() => pause.textContent === 'Продолжить', 'кнопка следует за командой из чата');
  element(w, 'play').click();
  eq([api.game.state, pause.textContent, pause.disabled, reset.disabled], ['stopped', 'Пауза', true, true]);
  frame.remove();
  forget();
});

test('страница: настройки действуют сразу — и на игру, и на ссылку для OBS', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow, game = gameOf(w), api = game.slovolov;
  fakeSockets(api.chat);
  type(w, 's-channel', 'some_one');
  element(w, 'play').click();
  api.game.tick(api.game.startsAt);
  await until(() => all(game, '#words .slot').length && element(game, 'lobby').hidden, 'раунд в рамке');
  element(w, 'toggle-settings').click();
  type(w, 's-hint_every', '25');
  type(w, 's-shuffle_every', '0');
  eq([api.game.s.hint_every, api.game.s.shuffle_every, api.game.state, api.game.snapshot().round],
    [25, 0, 'playing', 1]);
  eq(query(w), 'channel=some_one&hint_every=25&shuffle_every=0');
  eq(JSON.parse(localStorage.getItem('slovolov.settings')).hint_every, 25);
  type(w, 's-mini', true);
  eq(all(w, '[data-webcam]').map((button) => button.textContent), ['Без вебки', 'С вебкой', 'Витубер']);
  w.document.querySelector('[data-webcam="none"]').click();
  ok(w.document.querySelector('[data-webcam="none"]').classList.contains('on'));
  await until(() => game.document.body.classList.contains('mini'), 'минималистичный оверлей на ходу');
  ok(element(w, 'webcam-field').hidden && element(w, 'game').parentNode.classList.contains('mini'));
  eq(query(w), 'channel=some_one&hint_every=25&shuffle_every=0&webcam=none&mini=1');
  type(w, 's-shuffle_every', '2');
  eq([element(w, 's-shuffle_every').value, api.game.s.shuffle_every], ['5', 5]);
  element(w, 'defaults').click();
  eq(shownNumbers(w), RECOMMENDED);
  eq([query(w), element(w, 's-channel').value, element(w, 's-mini').checked, api.game.s.hint_every],
    ['channel=some_one', 'some_one', false, 10]);
  eq(api.game.state, 'playing');
  frame.remove();
  forget();
});

test('страница: настройки запоминаются между заходами, адрес страницы важнее запомненного', async () => {
  forget();
  localStorage.setItem('slovolov.settings', JSON.stringify({ pause: 12, extra_letters: 3, mini: true }));
  let frame = await mainPage();
  let w = frame.contentWindow;
  eq(query(w), 'pause=12&extra_letters=3&mini=1');
  eq([element(w, 's-pause').value, element(w, 's-extra_letters').value, element(w, 's-mini').checked],
    ['12', '3', true]);
  ok(gameOf(w).document.body.classList.contains('mini'));
  eq(all(gameOf(w), '#letters .tile').length, 10);
  frame.remove();
  frame = await mainPage('?pause=45&min_len=3');
  w = frame.contentWindow;
  eq(query(w), 'pause=45&min_len=3');
  frame.remove();
  forget();
});

test('страница: расписание сброса, звук и «Послушать»', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow;
  ok(element(w, 'reset-hour-field').hidden && element(w, 'reset-hours-field').hidden);
  type(w, 's-reset_mode', 'week');
  no(element(w, 'reset-hour-field').hidden);
  ok(element(w, 'reset-hours-field').hidden);
  type(w, 's-reset_hour', '9');
  type(w, 's-sound', false);
  type(w, 's-volume', '35');
  eq(element(w, 'volume-text').textContent, '35%');
  eq(query(w), 'reset_mode=week&reset_hour=9&sound=0&volume=35');
  type(w, 's-reset_mode', 'timer');
  ok(element(w, 'reset-hour-field').hidden);
  no(element(w, 'reset-hours-field').hidden);
  let volume = null;
  gameOf(w).slovolov.playSounds = (value) => { volume = value; };
  element(w, 'listen').click();
  eq(volume, 35);
  frame.remove();
  forget();
});

test('страница: настройки, под которые нет слов, не применяются', async () => {
  forget();
  const frame = await mainPage();
  const w = frame.contentWindow, api = gameOf(w).slovolov;
  ok(element(w, 'summary').textContent.includes('Главных слов'));
  type(w, 's-base_min', '4');
  type(w, 's-base_max', '4');
  type(w, 's-max_words', '45');
  const before = query(w);
  type(w, 's-min_words', '40');
  ok(element(w, 'summary').classList.contains('bad') && element(w, 'summary').textContent.includes('не применены'));
  eq([query(w), api.game.s.min_words, element(w, 's-min_words').value], [before, 6, '40']);
  eq(JSON.parse(localStorage.getItem('slovolov.settings')).min_words, 6);
  type(w, 's-min_words', '3');
  no(element(w, 'summary').classList.contains('bad'));
  eq(api.game.s.min_words, 3);
  frame.remove();
  forget();
});
