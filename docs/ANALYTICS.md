# Аналитика игры: Rybbit spark и Метрика

Кто играет, с какого устройства, где бросает. Две системы под одной функцией `track()`:

- **Rybbit** — тот же self-hosted инстанс, что у spark (vdsina, `/opt/rybbit`), дашборд
  https://analytics.sparkcards.space, сайт **pozerkalam**. Продуктовые события, воронки,
  удержание, устройства, страны;
- **Яндекс Метрика** (счётчик из `.deploy.env`) — вебвизор и старые цели воронки.

## Как устроено

```
игра: <script defer src="/rb/script.js" data-site-id="N">   ← вставляет deploy-pozerkalam.sh
      track(name, props) ─┬─ ym(ID, 'reachGoal', <старое имя цели>, props)
                          └─ window.rybbit.event(name, props)
nginx pozerkalam.space:  /rb/ → 127.0.0.1:3001/api/  (Rybbit backend spark на этом же боксе)
зеркало 194:             /rb/ → https://83.217.215.66/rb/
```

Скрипт Rybbit шлёт события туда, откуда загружен (`src.split("/script.js")[0]`), поэтому тег
со своего домена даёт три вещи: запросы идут на `'self'` (CSP не меняется), игроки под VPN
доходят через зеркало (`analytics.*` резолвится только в РФ-бокс), блокировщики реже режут
first-party адрес. Страну Rybbit берёт из `X-Real-IP` — nginx прода доверяет этому заголовку
только от адреса зеркала.

**Где аналитики нет:** без `RYBBIT_SITE_ID` тега нет и `track()` в Rybbit молчит — локально
(`file://`), во всех гейтах `tools/`, в билде Яндекс Игр (площадка запрещает стороннюю аналитику,
`@dist-yandex-no-account`) и на старом зеркале по IP.

## Состояние

Включено 02.10.2026 (build `a96080e0a5ad6805`): сайт **№ 3** «По зеркалам», `RYBBIT_SITE_ID=3` в
`.deploy.env`. Номера сайтов в инстансе: 1 — spark staging, 2 — spark prod, 3 — игра.

Сайт заведён без панели — вставкой в таблицу `sites` (Postgres контейнера `postgres` на vdsina,
база `analytics`) той же записью, что делает панель: `siteConfigurationLifecycle.create` в backend
Rybbit — одна вставка, `id` = 6 случайных байт в hex, `created_by` и `organization_id` скопированы
у spark-prod. Других таблиц создание сайта не трогает; конфиг сайта backend кэширует на минуту.

Смоук деплоя проверяет `/rb/script.js` и `/rb/site/tracking-config/3` на проде и зеркале.

## Как проверить, что события доходят

**Headless-браузер и curl в отчёты не попадают.** У сайта включено `blockBots`: Rybbit кладёт такие
визиты в `bot_events`, а не в `events`. Headless Chromium отсеивается по `detected_client_signals`
(`navigator.webdriver`, SwiftShader, пустые плагины), curl — по `detected_header_heuristics`. Пустая
`events` после проверки из Playwright — не поломка; смотреть `bot_events`:

```bash
ssh vdsina
CH=$(docker inspect backend --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^CLICKHOUSE_(USER|PASSWORD)=')
U=$(echo "$CH" | grep USER= | cut -d= -f2-); P=$(echo "$CH" | grep PASSWORD= | cut -d= -f2-)
ch(){ docker exec clickhouse clickhouse-client ${U:+--user "$U"} ${P:+--password "$P"} -d analytics -q "$1"; }
ch "SELECT event_name, country, city, browser, device_type, timestamp FROM events WHERE site_id=3 ORDER BY timestamp DESC LIMIT 20"
ch "SELECT querystring, country, detected_client_signals, detected_header_heuristics, timestamp FROM bot_events WHERE site_id=3 ORDER BY timestamp DESC LIMIT 20"
```

Что подтвердила выкатка (по `bot_events`): страна определяется по настоящему IP на обоих путях —
напрямую RU, через VPN и зеркало — страна выхода VPN; браузерные заголовки прокси передаёт целиком
(`detected_header_heuristics = false` у браузерных визитов). Живой визит проверяется с телефона:
игра → дашборд, сайт «По зеркалам», визит в течение минуты. Тестовые записи помечай
`?utm_source=deploy-check` и удаляй: `ALTER TABLE bot_events DELETE WHERE site_id=3 AND querystring LIKE '%deploy-check%'`.

## События

Свойства плоские; `true/false` уходят как `1/0`, строки обрезаются до 128 знаков. `li` —
номер уровня с 1, как на карточке выбора; `kind` — `yard | drill | city | exam | custom`.

| Событие | Когда | Свойства | Цель Метрики |
|---|---|---|---|
| `app_open` | загрузка страницы, раз | `platform` (web, pwa, vk, tg, ya), `framed`, `mob`, `lang`, `runs`, `build`, `account`, `provider`, `utm_*`, `source`, `browser_handoff` | — |
| `rotate_view` | показ экрана поворота в обычной веб-версии | `vw`, `vh` | — |
| `rotate_exit` | экран поворота скрыт | `reason` (`landscape` — альбомная ориентация, `touch_off` — отключено сенсорное управление), `seconds` — время с показа | — |
| `rotate_copy` | результат нажатия «Скопировать ссылку» | `result` (`success` — Clipboard API подтвердил запись, `manual` — выделена ссылка для ручного копирования) | — |
| `level_start` | «Поехали», «Играть» в главном меню, выбор уровня, «Следующий», цифра, «Заново», «отработать» из протокола, вход в практику | `li`, `kind`, `via` (start, play, pick, next, digit, again, train, practice, learn), `exam_mode`, `mode` (`practice` — практика городского урока), `variant`, `browser_handoff` | `level-start` |
| `level_win` | зачёт | `li`, `kind`, `t`, `hits`, `vios` (нарушения на городском уроке), `clean` (без касаний и нарушений), `err_cm` (дриллы), `demo` | `win` |
| `practice_pass` / `practice_fail` | конец практики городского урока | `li`, `kind`, `variant`, `score`, `code` (последнее нарушение) | `practice_pass` / `practice_fail` |
| `level_fail` | провал попытки на строгих уровнях | `li`, `kind`, `code` | `level-fail` |
| `exam_pass` / `exam_fail` | конец экзамена | `route` (−1 — маршрут из графа), `mode`, `score`; у `exam_fail` ещё `stage`, `n`, `code` (последнее нарушение с баллами) | `exam-pass` / `exam-fail` |
| `exam_stage` | этап экзамена закрыт | `stage`, `n`, `mode`, `t` — где бросают экзамен (до 11.10.2026 было видно только «начал» и «не сдал») | — |
| `exam_quit` | экзамен брошен на середине: другой уровень, меню, закрытая вкладка | `stage`, `n`, `mode`, `score`, `code` | — |
| `demo_start` | демонстрация | `li`, `kind` | `demo-start` |
| `feedback_open` / `feedback_sent` | форма отзыва | `src` / `kind` | `feedback-open:<src>` / `feedback-sent` |
| `perf` | раз за сессию после 20 с езды | `q`, `qb` (нижний принятый уровень регулятора), `qw` (худший уровень сессии), `fps`, `p50`/`p95` (мс между кадрами), `js` (render + HUD), `sim` (симуляция), `dpr`, `vw`/`vh` (окно), `cores`, `mem`, `gpu` (строка рендерера WebGL), `soft` (программный рендер), `gfx`, `cam`, `mob`, `li` | — |
| `auth_start` / `auth_ok` / `auth_fail` | вход | `provider`, `mode` / `is_new` / `reason` | — |
| `logout`, `account_delete`, `sync_fail` | аккаунт | `provider` / — / `reason` | — |
| `paywall_view` | закрытый уровень | `li`, `kind`, `via`, `account` | — |
| `purchase_start` | игрок нажал «Купить», запрос на создание счёта ещё не отправлен | `product`, `li` | — |
| `purchase_restore` | игрок нажал «Восстановить покупку», проверка доступа ещё впереди | `product` | — |
| `purchase_ok` | игрок вернулся с `InvId`, после обновления профиля у него есть доступ | `product` | — |
| `offer_view` | предложение курса на первом входе в уровни 20–32, раз на устройство, только сайт (выключено с 05.10.2026, `OFFER.on`) | `li`, `kind`, `via`, `price` | `offer-view` |
| `offer_click` / `offer_skip` | ответ на предложение: «Беру за 249 ₽» / «Пока бесплатно» | `li`, `kind`, `via`, `price` | `offer-click` / — |

`level_start` шлёт только действие игрока. Загрузка страницы, смена плотности потока и режима
экзамена тоже зовут `loadLevel`, и раньше воронка считала их попытками (#181).

Устройство, ОС, браузер, экран, язык, страна и источник перехода Rybbit собирает сам; `perf`
добавляет то, чего он не знает: ступень качества регулятора, кадры и время JS на этой машине.

**Метки кампаний:** `utm_*` из адреса и `source` — метка запуска Mini App
(`tgWebAppStartParam`, `startapp`, `vk_ref`; от неё остаётся ведущий `[A-Za-z0-9_-]+`, как у spark).

**Переход из Threads (#450):** экран поворота предлагает скопировать
`https://pozerkalam.space/play/`. В ссылку переносятся только `utm_source`, `utm_medium`,
`utm_campaign`, `utm_content`, `utm_term` (до 128 знаков каждый) и добавляется
`browser_handoff=rotate`. Параметры входа, оплаты и фрагмент отбрасываются.
`app_open` и `level_start` передают `browser_handoff` только при значении `rotate` в адресе.
Метка показывает запуск по такой ссылке, но не доказывает, что человек сменил браузер.
`rotate_copy` также не означает открытие браузера; `manual` не подтверждает копирование.

`rotate_view` следует за `app_open`; повторный `resize` без смены видимости событий не создаёт.
`rotate_exit` означает скрытие экрана поворота, закрытие вкладки и уход в другое приложение
не учитывает. В Ya/VK/TG, PWA и iframe помощь и события `rotate_*` выключены.

**Аккаунт:** после входа `rybbit.identify(<id аккаунта>)` и `ym(…,'setUserID')`, после выхода —
`clearIdentity()`. Визиты одного человека с телефона и компьютера склеиваются.

## Сверка продаж

Число продаж и сумму бери из [серверного отчёта](ACCOUNT.md#отчёт-о-продажах).
Игрок может оплатить и закрыть вкладку до возврата в игру. Тогда сервер учтёт оплату,
а `purchase_ok` может отсутствовать. При повторном возврате или ранее выданном доступе
сигнал возможен и без новой оплаты. Точную причину расхождения по счётчикам установить нельзя.

Запусти [запрос](../tools/sales-rybbit.sql) от имени оператора с доступом на чтение
к `analytics.events`. Пример для Bash на сервере с установленной командой `pz-account`.
Укажи путь к SQL из репозитория. Пользователя и пароль ClickHouse передай через
закрытое окружение оператора. Веб-сервису доступ к Docker и ClickHouse не нужен.

```bash
set -o pipefail
start=2026-11-21
end=2026-12-20
docker exec -i --env CLICKHOUSE_PASSWORD clickhouse clickhouse-client \
  --user "$CLICKHOUSE_USER" --readonly=1 \
  --param_date_from="$start" --param_date_to="$end" < tools/sales-rybbit.sql |
  pz-account sales --from "$start" --to "$end" --rybbit-stdin
```

В команду поступает одна строка JSON с итогами сайта 3 за те же московские даты.
Показы и нажатия считаются по событиям, рядом указано число уникальных `user_id` Rybbit.
Один человек может получить несколько ID. В выборку могут попасть тесты и проверки владельца.
Даже при равных счётчиках связать отдельный сигнал со счётом нельзя.

Без `--rybbit-stdin` сверка не выполняется. При пустом вводе, неверном формате,
другом сайте или периоде отчёт помечает её как недоступную и сохраняет серверные суммы.
При ошибке запроса проверь статус конвейера и повтори чтение. События задним числом не отправляй.

Контрольный срез № 565 за 21.11–20.12.2026 дал 60 показов у 18 ID, три начала покупки
у двух ID, две попытки восстановления и ноль `purchase_ok`. Сервер подтвердил одну
продажу игроку на 149 ₽ и одно бессрочное право.

## Воронка

Основная: `app_open → level_start → level_win`. Rybbit требует, чтобы каждый шаг воронки был
строго позже предыдущего с точностью до секунды (spark, `getFunnel.ts`) — события одного
нажатия цепочку рвут; у этой воронки шаги разделены ездой.

Для экрана поворота считай уникальные сессии с `rotate_view`, `rotate_exit` и `rotate_copy`
отдельно, с разрезом по браузеру и результату копирования. `app_open` и `rotate_view` могут
попасть в одну секунду, поэтому обычная последовательная воронка Rybbit их пропустит.
Отдельно считай открытия и старты с `browser_handoff=rotate`.
При смене браузера анонимный посетитель получает другую идентичность: эти группы нельзя
склеивать в индивидуальную конверсию или складывать как число разных людей.

Еженедельно:
1. `app_open` по `platform` и `source` — откуда приходят.
2. Воронка с фильтром по `platform` — где бросают до первой поездки.
3. `level_win` по `li` — какой уровень проходят, на каком застревают; вместе с `level_fail`
   по `code` — что валит.
4. `perf` с `fps < 30` по устройствам — кому нужна оптимизация.

**Предложение курса** (фальшивая дверь, #280, `docs/demand/fake-door.md`): `offer_view → offer_click`.
Оплаты нет — клик означает намерение, а не покупку. Считать по уникальным сессиям: показ стоит
раз на устройство, а повторный визит с очищенным хранилищем дал бы второй показ.

```bash
ch "SELECT event_name, uniqExact(session_id) AS sessions, count() AS n FROM events
    WHERE site_id=3 AND event_name IN ('offer_view','offer_click','offer_skip') GROUP BY event_name"
ch "DESCRIBE events"   # где лежат свойства событий (li, via, price) — для разреза по уровню и источнику
```

## Отладка

`localStorage.setItem('pz_debug','an')` — каждое событие пишется в консоль строкой
`[an] имя {свойства}`, плюс identify и сброс буфера, если скрипт не загрузился за 10 с.

## Проверки

```bash
PW_DIR=/tmp/pw node tools/account-check.mjs      # @an-*: app_open, level_start, level_win, offer_*, без тега — тишина
node tools/sw-check.mjs                          # @dist-sw-api-bypass: /rb/ мимо кэша SW
PW_DIR=/tmp/pw REBUILD=1 node tools/yandex-check.mjs   # @dist-yandex-no-account
```
