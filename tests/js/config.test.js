import { DEFAULTS, clean, fromQuery, toQuery } from '../../site/js/config.js';
import { PlayTracker, chatEvent, chatNote, playNote, reportChat, reportPlay } from '../../site/js/stats.js';
import { eq, no, ok, test } from './harness.js';

test('настройки: значения по умолчанию', () => {
  eq(clean({}), DEFAULTS);
  eq(clean(null), DEFAULTS);
  eq(clean('мусор'), DEFAULTS);
  eq(clean([1, 2]), DEFAULTS);
  eq([DEFAULTS.pause, DEFAULTS.hint_every, DEFAULTS.round_time, DEFAULTS.shuffle_every], [20, 10, 0, 30]);
  eq([DEFAULTS.base_min, DEFAULTS.base_max, DEFAULTS.extra_letters, DEFAULTS.min_len], [5, 8, 2, 4]);
  eq([DEFAULTS.max_words, DEFAULTS.min_words, DEFAULTS.sound, DEFAULTS.volume], [45, 6, true, 100]);
});

test('настройки: канал', () => {
  for (const raw of ['SomeOne', '#someone', '@someone', 'https://www.twitch.tv/SomeOne', 'twitch.tv/someone/',
    ' someone ', 'https://twitch.tv/someone?tab=chat']) {
    eq(clean({ channel: raw }).channel, 'someone', raw);
  }
  for (const bad of ['два слова', 'имя', 'a'.repeat(26), '', null, undefined, 42.5]) {
    eq(clean({ channel: bad }).channel, '', String(bad));
  }
});

test('настройки: числа зажаты в пределы', () => {
  const s = clean({ pause: 0, base_min: 99, base_max: 5, min_len: 9, max_words: 1000, min_words: 1000,
    round_time: -5, hint_every: '20', extra_letters: 99, volume: 250, reset_hour: 24, reset_hours: 0 });
  eq(s.pause, 3);
  eq([s.base_min, s.base_max], [12, 12]);
  eq(s.min_len, 6);
  eq([s.max_words, s.min_words], [45, 40]);
  eq([s.round_time, s.hint_every, s.extra_letters, s.volume, s.reset_hour, s.reset_hours], [0, 20, 4, 100, 23, 1]);
  eq(clean({ max_words: 5, min_words: 9 }).min_words, 5);
  eq(clean({ extra_letters: -1 }).extra_letters, 0);
});

test('настройки: перемешивание — выключено нулём, иначе не чаще раза в пять секунд', () => {
  eq([0, 1, 5, 45, 9999, 'часто', null].map((value) => clean({ shuffle_every: value }).shuffle_every),
    [0, 5, 5, 45, 600, DEFAULTS.shuffle_every, DEFAULTS.shuffle_every]);
  eq(toQuery({ shuffle_every: 0 }), 'shuffle_every=0');
  eq(fromQuery('?shuffle_every=60').shuffle_every, 60);
});

test('настройки: негодные значения заменяются обычными', () => {
  const s = clean({ pause: 'много', min_len: null, extra_letters: 'много', hint_every: true,
    volume: 'тихо', reset_mode: 'иногда' });
  for (const key of ['pause', 'min_len', 'extra_letters', 'hint_every', 'volume', 'reset_mode']) {
    eq(s[key], DEFAULTS[key], key);
  }
});

test('настройки: флажки', () => {
  const s = clean({ chat_commands: '', sound: '0', webcam: 'false', mini: 'off', chat: 0, side: 0, bg: 0 });
  eq([s.chat_commands, s.sound, s.webcam, s.mini], [false, false, 'none', false]);
  no('chat' in s || 'side' in s || 'bg' in s);
  const on = clean({ sound: '1', webcam: 'да', mini: 1 });
  eq([on.sound, on.webcam, on.mini], [true, 'cam', true]);
});

test('настройки: окошко под вебку — без вебки, с вебкой, витубер; старые ссылки читаются', () => {
  eq(['none', 'cam', 'vtuber', 'VTuber', '0', '1', 'false', 'true', 'да', ''].map((webcam) => clean({ webcam }).webcam),
    ['none', 'cam', 'vtuber', 'vtuber', 'none', 'cam', 'none', 'cam', 'cam', 'none']);
  eq([clean({ webcam: true }).webcam, clean({ webcam: false }).webcam, clean({}).webcam], ['cam', 'none', 'cam']);
  eq([toQuery({ webcam: 'vtuber' }), toQuery({ webcam: 'none' }), toQuery({ webcam: 'cam' })],
    ['webcam=vtuber', 'webcam=none', '']);
  eq(fromQuery('?webcam=0').webcam, 'none');
});

test('настройки: расписание сброса счёта', () => {
  for (const mode of ['never', 'day', 'week', 'month', 'timer']) eq(clean({ reset_mode: mode }).reset_mode, mode);
});

test('настройки: убранные и чужие ключи отбрасываются', () => {
  const s = clean({ ignore: ['bot'], blocked: ['кот'], stars: ['kto_ugodno'], difficulty: 'hard', bonus: false,
    cooldown: 5, auto_next: false, top_size: 3, autostart: 'off', port: 9000, 'лишнее': 1 });
  eq(s, DEFAULTS);
});

test('ссылка: в неё попадает только то, что отличается от обычного', () => {
  eq(toQuery({}), '');
  eq(toQuery({ channel: 'SomeOne' }), 'channel=someone');
  const query = toQuery({ channel: 'someone', hint_every: 15, extra_letters: 3, webcam: 'none', mini: true,
    accent: '#00FF7F', pause: DEFAULTS.pause, reset_mode: 'week', sound: false });
  eq(query, 'channel=someone&hint_every=15&extra_letters=3&reset_mode=week&sound=0&webcam=none&mini=1');
});

test('ссылка: настройки возвращаются из неё теми же', () => {
  const settings = clean({ channel: 'someone', pause: 12, base_min: 6, base_max: 9, extra_letters: 3, min_len: 3,
    max_words: 30, min_words: 3, round_time: 300, hint_every: 0, shuffle_every: 0, chat_commands: false,
    reset_mode: 'timer',
    reset_hours: 3, sound: false, volume: 35, webcam: 'vtuber', mini: true });
  eq(fromQuery('?' + toQuery(settings)), settings);
  eq(fromQuery(''), DEFAULTS);
  eq(fromQuery('?pause=7&мусор=1&accent=%23ff0000').pause, 7);
  no('accent' in fromQuery('?accent=%23ff0000'), 'цвет больше не настраивается');
  no('мусор' in fromQuery('?мусор=1'));
  ok(fromQuery('?mini=1').mini && !('side' in fromQuery('?side=0')));
});

test('статистика: отметка о запуске — только с каналом, его номером в Twitch и только с сайта gamesonstream.ru', () => {
  eq(playNote('slovolov', { channel: '', webcam: 'cam' }, false, '123'), null);
  eq(playNote('slovolov', { channel: 'some_one', webcam: 'cam' }, false, ''), null, 'нет номера — такого канала нет');
  eq(playNote('slovolov', { channel: 'some_one', webcam: 'vtuber' }, true, '123'),
    { game: 'slovolov', channel: 'some_one', mode: 'vtuber', place: 'browser', room: '123', bot: true });
  eq(playNote('slovolov', { channel: 'some_one', webcam: 'cam', chat_bot: false }, false, '123').bot, false, 'чат-бот Серука выключен галочкой');
  eq(playNote('slovolov', { channel: 'some_one', webcam: 'none' }, false, '123').place, 'obs');
  eq(playNote('slovolov', { channel: 'some_one', webcam: 'cam', mini: true }, false, '123').mode, 'mini');
  eq([reportPlay({ game: 'x' }, '127.0.0.1'), reportPlay({ game: 'x' }, 'sumaizu.github.io'), reportPlay(null, 'gamesonstream.ru')],
    [false, false, false]);
});

test('статистика: отметка — только когда в игре кто-то играл, и не чаще раза в 10 минут', () => {
  let now = 1000;
  const plays = new PlayTracker(600, () => now);
  eq(plays.take(), false, 'никто не играл — отметки нет');
  eq(plays.played(), true, 'первый игрок — отметка сразу');
  eq([plays.take(), plays.take()], [true, false]);
  now += 60;
  eq(plays.played(), false, 'через минуту — не сразу');
  now += 540;
  eq(plays.take(), true, 'а по таймеру — да');
  now += 600;
  eq(plays.take(), false, 'десять минут никто не играл — отметки нет');
});

test('чат-бот: оповещение о конце раунда — главное слово и лучший игрок; без очков — молчит', () => {
  const said = chatEvent({ type: 'round_end', round: 3, base: 'метла', scores: [{ name: 'Вася', pts: 12 }, { name: 'Петя', pts: 4 }] });
  eq(said, { kind: 'раунд', data: { round: 3, word: 'метла', nick: 'Вася', points: 12 } });
  eq(chatEvent({ type: 'round_end', round: 4, base: 'метла', scores: [] }), null);
  eq(chatEvent({ type: 'guess', user: 'Вася' }), null);
  eq(chatNote('slovolov', { channel: 'some_one', chat_bot: false }, '123', said), null, 'галочка «Чат-бот Серука» снята');
  eq(chatNote('slovolov', { channel: 'some_one' }, '', said), null, 'нет номера канала');
  eq(chatNote('slovolov', { channel: 'some_one' }, '123', null), null);
  eq(chatNote('slovolov', { channel: 'some_one', chat_bot: true }, '123', said), Object.assign({ game: 'slovolov', channel: 'some_one', room: '123' }, said));
  eq(reportChat({ game: 'x' }, '127.0.0.1'), false);
});
