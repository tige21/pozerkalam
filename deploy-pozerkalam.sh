#!/usr/bin/env bash
# Деплой «По зеркалам» на pozerkalam.space (хост vdsina):
#   корень /            — лендинг (Astro, landing/dist)
#   /play/              — игра (минифицированный артефакт + Метрика + PWA)
#   /sw.js (корень)     — самоликвидатор старого SW (see sw-root-killer.js)
# Исходники в git читаемые; все подстановки (Метрика, пути /play/, версия SW,
# CSP-хэши) делаются только в build/. SSH-ретраи: сеть до сервера мигает.
set -euo pipefail
cd "$(dirname "$0")"

# На сервер уезжает ровно то, что лежит в репозитории: иначе на проде оказывается код, которого
# нет в git — не воспроизвести, не отревьюить, не откатить. Поэтому сначала коммит и пуш.
# Аварийный обход: SKIP_GIT_GUARD=1 (в логе останется предупреждение).
git_guard() {
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    echo "ДЕПЛОЙ ОСТАНОВЛЕН: запускать из git-репозитория." >&2
    exit 1
  fi
  if [ -n "$(git status --porcelain)" ]; then
    echo "ДЕПЛОЙ ОСТАНОВЛЕН: есть незакоммиченные изменения — сначала коммит, потом деплой." >&2
    git status --short >&2
    exit 1
  fi
  local branch upstream
  branch=$(git branch --show-current)
  upstream=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)
  if [ -z "$branch" ] || [ "$upstream" != "origin/$branch" ]; then
    echo "ДЕПЛОЙ ОСТАНОВЛЕН: нужна рабочая ветка с одноимённой веткой в origin." >&2
    exit 1
  fi
  git fetch -q origin
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse "$upstream")" ]; then
    echo "ДЕПЛОЙ ОСТАНОВЛЕН: локальный коммит расходится с $upstream." >&2
    exit 1
  fi
  echo "==> git: дерево чисто, всё отправлено в $upstream"
}

if [ "${SKIP_GIT_GUARD:-0}" = "1" ]; then
  echo "ВНИМАНИЕ: git-гард отключён (SKIP_GIT_GUARD=1) — на сервер может уехать код, которого нет в репозитории" >&2
else
  git_guard
fi

HOST=vdsina
DOCROOT=/var/www/pozerkalam
# Домен под гео-DNS (Gcore): из РФ юзер приходит на vdsina, из-за рубежа и из-под VPN — на
# зеркало. С машины деплоя имя резолвится куда угодно, поэтому КАЖДАЯ проверка идёт по явному
# адресу: без этого смоук однажды весь прогон проверял зеркало вместо только что залитого прода.
PROD_IP="${PROD_IP:-83.217.215.66}"
MIRROR_HOST="${MIRROR_HOST:-assistant-box}"
MIRROR_IP="${MIRROR_IP:-194.5.65.182}"
[ -f .deploy.env ] && source .deploy.env
: "${METRIKA_ID:=}"
: "${RYBBIT_SITE_ID:=}"
: "${AUTH_PROVIDERS:=}"
: "${PREMIUM_WEB_PROTECTED:=1}"
: "${PREMIUM_CAPTURE_CUTOFF:=0}"

# При включённом VPN (Happ) маршрут по умолчанию уходит в utun, и ssh к серверу
# виснет на banner exchange, а curl не доходит до сайта. Привязываем к физическому
# интерфейсу — деплой перестаёт зависеть от того, включён VPN или нет.
BIND_IF=""
if [ -n "${DEPLOY_IF:-}" ]; then BIND_IF="$DEPLOY_IF"
elif route -n get default 2>/dev/null | grep -q 'interface: utun' && ipconfig getifaddr en0 >/dev/null 2>&1; then
  BIND_IF=en0
fi
SSH_BIND=(); CURL_BIND=()
if [ -n "$BIND_IF" ]; then
  SSH_BIND=(-o "BindInterface=$BIND_IF"); CURL_BIND=(--interface "$BIND_IF")
  echo "==> VPN активен: соединения через $BIND_IF"
fi

sshr(){ # ssh с ретраями
  for i in 1 2 3 4 5; do
    if ssh -o ConnectTimeout=10 -o BatchMode=yes ${SSH_BIND[@]+"${SSH_BIND[@]}"} "$HOST" "$@"; then return 0; fi
    echo "   ssh-ретрай $i"; sleep 25
  done; return 1
}
scpr(){
  for i in 1 2 3 4 5; do
    if scp -q -o ConnectTimeout=10 ${SSH_BIND[@]+"${SSH_BIND[@]}"} "$@"; then return 0; fi
    echo "   scp-ретрай $i"; sleep 25
  done; return 1
}

echo "==> лендинг: билд"
(cd landing && npm ci --include=dev && npm run build)
[ -f landing/dist/index.html ] || { echo "лендинг не собрался"; exit 1; }

echo "==> игра: минификация"
mkdir -p build/play
PLAY_SOURCE=index.html
PREMIUM_HASH=''
case "$PREMIUM_WEB_PROTECTED" in
  1)
    [ "${SKIP_MIRROR:-0}" != 1 ] || { echo 'Защищённую сборку нужно выложить на оба узла'; exit 1; }
    case "$PREMIUM_CAPTURE_CUTOFF" in
      1) cutoff_action='--apply --approved-accounts /opt/pozerkalam-account/premium/approved-accounts.json' ;;
      0) cutoff_action=--check ;;
      *) echo 'PREMIUM_CAPTURE_CUTOFF: ожидается 0 или 1'; exit 1 ;;
    esac
    mkdir -p build/premium
    python3 tools/premium-web-build.py index.html build/premium/public.html \
      build/premium/levels.js build/premium/level-names.json
    PLAY_SOURCE=build/premium/public.html
    PREMIUM_HASH=$(openssl dgst -sha256 -binary build/premium/levels.js | openssl base64 -A)
    ;;
  0)
    grep -q '^const PAY_ON=false;$' index.html || { echo 'PAY_ON требует защищённую сборку'; exit 1; }
    ;;
  *) echo 'PREMIUM_WEB_PROTECTED: ожидается 0 или 1'; exit 1 ;;
esac
npx --yes html-minifier-terser "$PLAY_SOURCE" -o build/play/index.html \
  --collapse-whitespace --remove-comments --minify-css true --minify-js true

# Версию считаем от чистого минифицированного файла, до вставок: она попадает и в SW,
# и в window.BUILD. Без версии в отчёте об ошибке «у меня баг» неотличимо от «у меня
# старый кэш SW».
BUILD_SHA=$({ cat build/play/index.html; printf '%s' "$PREMIUM_HASH"; } | shasum -a 256 | cut -c1-16)

echo "==> игра: пути /play/ + версия сборки + Метрика + Rybbit + вход"
python3 - "$METRIKA_ID" "$BUILD_SHA" "$RYBBIT_SITE_ID" "$AUTH_PROVIDERS" "$PREMIUM_HASH" <<'PYEOF'
import json, re, sys
mid, build, rb, auth, premium_hash = sys.argv[1:]
s = open('build/play/index.html').read()
for a, b in [('href="/manifest.webmanifest"', 'href="/play/manifest.webmanifest"'),
             ('href="/icon-192.png"', 'href="/play/icon-192.png"'),
             ('register("/sw.js")', 'register("/play/sw.js")')]:
    assert a in s, a
    s = s.replace(a, b)
# Вход появляется в игре только по этому списку: пусто — кнопок нет (локально, в гейтах, в
# билде ЯИ, на старом зеркале). Один инлайн-скрипт с BUILD — один CSP-хэш, а не два.
prov = [x for x in auth.replace(' ', '').split(',') if x in ('vk', 'yandex')]
boot = 'window.BUILD="%s"' % build
if prov:
    boot += ';window.AUTH_PROVIDERS=%s' % json.dumps(prov)
if premium_hash:
    assert prov, 'защищённая сборка требует AUTH_PROVIDERS'
    boot += ';window.PREMIUM_WEB=true'
    s = s.replace('</head>', '<meta name="pz-premium-sha256" content="%s"></head>' % premium_hash, 1)
s = s.replace('</head>', '<script>%s</script></head>' % boot, 1)
print('    вход: ' + (', '.join(prov) if prov else 'выключен (AUTH_PROVIDERS пуст)'))
# Rybbit spark: тег со своего домена — скрипт шлёт события туда, откуда загружен (/rb/ → nginx)
if rb:
    assert re.fullmatch(r'[A-Za-z0-9_-]{1,40}', rb), 'RYBBIT_SITE_ID: только буквы, цифры, - и _'
    from pathlib import Path
    entry = '<script data-site-id="%s">%s</script>' % (rb, Path('tools/web-entry.js').read_text())
    for page in Path('landing/dist').rglob('index.html'):
        html = page.read_text()
        assert html.count('</head>') == 1, page
        page.write_text(html.replace('</head>', entry + '</head>', 1))
    s = s.replace('</head>', entry + '<script defer src="/rb/script.js" data-site-id="%s"></script></head>' % rb, 1)
print('    аналитика: ' + ('Rybbit site ' + rb if rb else 'Rybbit выключен (RYBBIT_SITE_ID пуст)'))
if mid:
    tag = ('<script>window.METRIKA_ID=%s;'
     '(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};'
     'm[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,'
     'k.src=r,a.parentNode.insertBefore(k,a)})(window,document,"script",'
     '"https://mc.yandex.ru/metrika/tag.js","ym");'
     'ym(%s,"init",{ssr:true,webvisor:true,clickmap:true,accurateTrackBounce:true,trackLinks:true});'
     '</script>'
     '<noscript><div><img src="https://mc.yandex.ru/watch/%s" style="position:absolute;left:-9999px" alt=""></div></noscript>') % (mid, mid, mid)
    s = s.replace('</head>', tag + '</head>', 1)
open('build/play/index.html','w').write(s)
PYEOF

echo "==> игра: SW с версией и путями /play/"
python3 - "$BUILD_SHA" <<'PYEOF'
import sys
s = open('sw.js').read().replace('__BUILD__', sys.argv[1])
# Якоря замен читает и tools/sw-check.mjs: правишь sw.js — гейт скажет, если строка ушла.
for a, b in [("const PAGE = '/';", "const PAGE = '/play/';")]:
    assert a in s, a
    s = s.replace(a, b)
open('build/play/sw.js','w').write(s)
PYEOF
python3 - <<'PYEOF'
import json
m = json.load(open('manifest.webmanifest'))
m['start_url'] = '/play/'; m['scope'] = '/play/'
for i in m['icons']: i['src'] = '/play' + i['src']
json.dump(m, open('build/play/manifest.webmanifest','w'), ensure_ascii=False, indent=2)
PYEOF
cp icon-192.png icon-512.png build/play/

echo "==> CSP-хэши инлайн-скриптов игры и лендинга"
# Astro инлайнит маленькие бандлы, и такой скрипт режется CSP уровня server —
# поэтому хэши считаем по всем отдаваемым HTML, а не только по игре.
CSP_HASHES=$(python3 tools/csp-hashes.py build/play/index.html $(find landing/dist -name '*.html' | sort))

# Новый заголовок пускает и новые страницы, и те, что боксы отдают прямо сейчас. Файлы меняются не
# мгновенно (scp, rsync, асинхронный reload nginx), и в этот промежуток браузер получал новую
# страницу под старым CSP: скрипт игры молча не запускался. 03.10.2026 так вернулся вход через VK —
# посреди чужой выкатки на тёмную страницу с пустой карточкой, и обмен входа не случился вовсе.
# «Живые» хэши считаются на боксе тем же скриптом; при следующей выкатке живыми станут нынешние
# новые, поэтому набор не растёт. Из вывода берутся только токены хэшей — ретраи ssh пишут в stdout.
live_hashes(){ # $1 — команда ssh-обёртки (sshr | mirror_ssh)
  "$1" "python3 /tmp/pz-csp-hashes.py \$(find $DOCROOT -name '*.html' -not -path '*/stats/*' 2>/dev/null | sort)" 2>/dev/null \
    | grep -oE "'sha256-[A-Za-z0-9+/=]+'" | tr '\n' ' ' || true
}
csp_union(){ # хэши через пробел из всех аргументов, без повторов, порядок сохраняется
  printf '%s\n' $* | awk 'NF && !seen[$0]++' | tr '\n' ' ' | sed 's/ $//'
}
write_headers(){ # $1 — файл, $2 — хэши
  cat > "$1" <<EOF
add_header Content-Security-Policy "default-src 'self'; script-src 'self' $2 https://mc.yandex.ru; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://mc.yandex.ru https://*.userapi.com https://*.vkuserphoto.ru https://avatars.yandex.net; connect-src 'self' https://mc.yandex.ru https://*.mc.yandex.ru; worker-src 'self' blob:; child-src blob: https://mc.yandex.ru; frame-ancestors 'self' https://yandex.ru https://*.yandex.net https://playhop.com https://vk.com https://*.vk.com https://web.telegram.org; base-uri 'self'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
EOF
}
# Заливать файлы можно, только когда бокс уже отдаёт новый заголовок: reload асинхронный, и до
# смены рабочих nginx старый CSP ещё уходит клиентам. HEAD-запрос — тело в 1,5 МБ тут не нужно.
csp_header_wait(){ # $1 — IP, $2 — подпись
  local ip="$1" where="$2" i h x miss
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    h=$(curl -sI -m 10 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$ip" \
         "https://pozerkalam.space/play/" | tr -d '\r' | grep -i '^content-security-policy:' || true)
    miss=0
    for x in $CSP_HASHES; do case "$h" in *"$x"*) ;; *) miss=1; break;; esac; done
    if [ -n "$h" ] && [ "$miss" = "0" ]; then
      echo "    $where: новый CSP отдаётся$([ "$i" -gt 1 ] && echo " (с $i-й попытки)") — можно лить файлы"
      return 0
    fi
    sleep 1.5
  done
  echo "ДЕПЛОЙ ОСТАНОВЛЕН: $where не отдаёт новый CSP за 18 с — файлы не заливаю, старые страницы целы"; exit 1
}

echo "==> заголовки"
# Файлом, а не heredoc'ом прямо в ssh: тот же самый набор хэшей нужен зеркалу, иначе оно
# отдаёт новую сборку под старым CSP и режет собственный скрипт игры.
mkdir -p build
scpr tools/csp-hashes.py "$HOST:/tmp/pz-csp-hashes.py"
LIVE_PROD=$(live_hashes sshr)
CSP_PROD=$(csp_union $CSP_HASHES $LIVE_PROD)
echo "    новых хэшей: $(echo $CSP_HASHES | wc -w | tr -d ' '), живых на проде: $(echo $LIVE_PROD | wc -w | tr -d ' '), в заголовке: $(echo $CSP_PROD | wc -w | tr -d ' ')"
write_headers build/pozerkalam-headers.conf "$CSP_PROD"
scpr build/pozerkalam-headers.conf "$HOST:/etc/nginx/snippets/pozerkalam-headers.conf"

echo "==> nginx: location для /play/"
sshr 'grep -q "location = /play/index.html" /etc/nginx/sites-available/pozerkalam.space || \
  sed -i "s|location = /index.html { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|location = /index.html { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }\n    location = /play/index.html { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|" /etc/nginx/sites-available/pozerkalam.space'
# sw.js без no-cache браузер держит по эвристике до суток — новая версия игры ждёт, пока
# протухнет старый воркер, хотя страница уже свежая
sshr 'grep -q "location = /play/sw.js" /etc/nginx/sites-available/pozerkalam.space || \
  sed -i "s|    location = /play/index.html { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|&\n    location = /play/sw.js { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|" /etc/nginx/sites-available/pozerkalam.space'

echo "==> nginx: аналитика /rb/ → Rybbit spark"
# Локация ставится всегда, тег в странице — только при RYBBIT_SITE_ID: без тега /rb/ просто
# никто не зовёт, а включение аналитики не требует второго прохода по конфигу.
scpr server/nginx-rybbit.conf "$HOST:/etc/nginx/snippets/pozerkalam-rybbit.conf"
sshr 'grep -q "pozerkalam-rybbit.conf" /etc/nginx/sites-available/pozerkalam.space || \
  sed -i "s|    location / { try_files|    include snippets/pozerkalam-rybbit.conf;\n    location / { try_files|" /etc/nginx/sites-available/pozerkalam.space'

# Зоны лимитов — одним файлом на обе локации: раньше его писал только блок отзывов, и без
# TG_TOKEN зона acct не появилась бы, а nginx -t упал бы на её использовании.
sshr "printf 'limit_req_zone \$binary_remote_addr zone=fb:1m rate=6r/m;\nlimit_req_zone \$binary_remote_addr zone=acct:2m rate=10r/s;\n' > /etc/nginx/conf.d/pozerkalam-limits.conf"

echo "==> приёмник отзывов"
if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT_ID:-}" ]; then
  scpr server/feedback.py "$HOST:/tmp/feedback.py"
  scpr server/pozerkalam-feedback.service "$HOST:/etc/systemd/system/pozerkalam-feedback.service"
  scpr server/nginx-feedback.conf "$HOST:/etc/nginx/snippets/pozerkalam-feedback.conf"
  sshr "mkdir -p /opt/pozerkalam-feedback && mv /tmp/feedback.py /opt/pozerkalam-feedback/feedback.py"
  # env кладём файлом, а не heredoc'ом через sshr: у ретрая ssh стандартный ввод уже пуст,
  # и вторая попытка записала бы пустой файл — сервис молча остался бы без токена.
  # Значения не эхоятся: никакого set -x в этом блоке.
  TMPENV=$(mktemp); chmod 600 "$TMPENV"
  {
    echo "# Прямого доступа к api.telegram.org с РФ-хостинга нет (замер: таймаут 15 с)."
    echo "# NO_PROXY=api.telegram.org уводит канал в офлайн — не добавлять."
    echo "TG_TOKEN=$TG_TOKEN"
    echo "TG_CHAT_ID=$TG_CHAT_ID"
    [ -n "${TG_PROXY:-}" ] && printf 'HTTPS_PROXY=%s\nhttps_proxy=%s\n' "$TG_PROXY" "$TG_PROXY"
  } > "$TMPENV"
  scpr "$TMPENV" "$HOST:/etc/pozerkalam-feedback.env"
  rm -f "$TMPENV"
  sshr "chown root:root /etc/pozerkalam-feedback.env && chmod 600 /etc/pozerkalam-feedback.env"
  sshr 'grep -q "pozerkalam-feedback.conf" /etc/nginx/sites-available/pozerkalam.space || \
    sed -i "s|    location / { try_files|    include snippets/pozerkalam-feedback.conf;\n    location / { try_files|" /etc/nginx/sites-available/pozerkalam.space'
  sshr "systemctl daemon-reload && systemctl enable pozerkalam-feedback >/dev/null 2>&1; systemctl restart pozerkalam-feedback && echo '    сервис перезапущен'"
  sshr "sleep 1; systemctl is-active pozerkalam-feedback"
  # Виден ли Telegram через прокси — сервис проверяет сам на старте и пишет в journal.
  sshr "journalctl -u pozerkalam-feedback -n 5 --no-pager | grep -E 'telegram (доступен|НЕДОСТУПЕН)' || true"
else
  echo "    пропуск: в .deploy.env нет TG_TOKEN/TG_CHAT_ID"
fi

echo "==> сервис аккаунтов"
if [ -n "$PREMIUM_HASH" ]; then
  sshr "install -d -o root -g www-data -m 0750 /opt/pozerkalam-account/premium"
  scpr build/premium/levels.js "$HOST:/opt/pozerkalam-account/premium/.$BUILD_SHA.js.next"
  scpr build/premium/level-names.json "$HOST:/opt/pozerkalam-account/premium/.$BUILD_SHA.json.next"
  sshr "cd /opt/pozerkalam-account/premium && chown root:www-data .$BUILD_SHA.js.next .$BUILD_SHA.json.next && chmod 0640 .$BUILD_SHA.js.next .$BUILD_SHA.json.next && mv -f .$BUILD_SHA.js.next $BUILD_SHA.js && mv -f .$BUILD_SHA.json.next $BUILD_SHA.json"
fi
scpr server/account.py "$HOST:/tmp/account.py"
scpr server/pozerkalam-account.service "$HOST:/etc/systemd/system/pozerkalam-account.service"
scpr server/nginx-account.conf "$HOST:/etc/nginx/snippets/pozerkalam-account.conf"
scpr server/pozerkalam-account-backup "$HOST:/etc/cron.daily/pozerkalam-account-backup"
scpr server/pz-account "$HOST:/usr/local/bin/pz-account"
sshr "mkdir -p /opt/pozerkalam-account && mv /tmp/account.py /opt/pozerkalam-account/account.py && chmod 755 /etc/cron.daily/pozerkalam-account-backup /usr/local/bin/pz-account"
# env создаётся один раз и потом не трогается: JWT_SECRET рождается на боксе, ключи провайдеров
# кладутся руками (docs/ACCOUNT.md) — секрет Яндекса не живёт в .deploy.env на ноутбуке, а
# перезапись файла разлогинила бы всех игроков сменой секрета.
sshr 'test -f /etc/pozerkalam-account.env || { umask 077; printf "%s\n" "# ключи провайдеров — руками, см. docs/ACCOUNT.md" "JWT_SECRET=$(openssl rand -base64 48 | tr -d "\n")" "VK_CLIENT_ID=" "YANDEX_CLIENT_ID=" "YANDEX_CLIENT_SECRET=" "OAUTH_CALLBACK_URL=https://pozerkalam.space/api/v1/auth/callback" "LOG_LEVEL=debug" > /etc/pozerkalam-account.env; echo "    env создан с новым JWT_SECRET, ключи провайдеров пусты"; }'
sshr 'grep -q "pozerkalam-account.conf" /etc/nginx/sites-available/pozerkalam.space || \
  sed -i "s|    location / { try_files|    include snippets/pozerkalam-account.conf;\n    location / { try_files|" /etc/nginx/sites-available/pozerkalam.space'
sshr "systemctl daemon-reload && systemctl enable pozerkalam-account >/dev/null 2>&1; systemctl restart pozerkalam-account && echo '    сервис перезапущен'"
sshr "sleep 1; systemctl is-active pozerkalam-account"
sshr "journalctl -u pozerkalam-account -n 30 --no-pager -o cat | grep -E 'CONFIG' | tail -2 || true"

if [ -n "$PREMIUM_HASH" ]; then
  sshr "pz-account grandfather /opt/pozerkalam-account/premium/$BUILD_SHA.json $cutoff_action"
fi

echo "==> nginx: новый CSP раньше файлов"
sshr "nginx -t >/dev/null 2>&1 && systemctl reload nginx && echo RELOADED"
csp_header_wait "$PROD_IP" "прод"

echo "==> заливка"
sshr "mkdir -p $DOCROOT/play/.next $DOCROOT/play/audio"
scpr -r landing/dist/* "$HOST:$DOCROOT/"
# Записи звука — раньше страницы, которая на них ссылается. Имена с хэшем содержимого: новые файлы
# ложатся рядом, играющие сейчас не перезаписываются, кэш браузера и SW не отдаст старый под новым именем
scpr audio/*.mp3 "$HOST:$DOCROOT/play/audio/"
# scp пишет файл на месте: пока 1,5 МБ страницы идут по сети, nginx отдавал бы её обрезанной.
# В .next рядом, потом mv — переименование в той же файловой системе атомарно
scpr build/play/index.html build/play/sw.js build/play/manifest.webmanifest build/play/icon-192.png build/play/icon-512.png "$HOST:$DOCROOT/play/.next/"
sshr "cd $DOCROOT/play && mv -f .next/* . && rmdir .next"
scpr sw-root-killer.js "$HOST:$DOCROOT/sw.js"

RES_PROD=(--resolve "pozerkalam.space:443:$PROD_IP")

# CSP-хэши пересчитываются на каждой сборке. Страница с новыми инлайн-скриптами под старым
# заголовком не запускается вообще: браузер режет скрипт игры молча, файлы при этом целы
# и sha256 сходится — поймать это можно только сверкой хэшей с отданными заголовками.
csp_check(){
  python3 - "$1" "$2" "$3" "${4:-}" <<'PYCSPCHK'
import sys, re, hashlib, base64
html, hdr, where = open(sys.argv[1]).read(), open(sys.argv[2]).read(), sys.argv[3]
quiet = len(sys.argv) > 4 and sys.argv[4] == 'quiet' 
bad = []
for m in re.finditer(r'<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>', html, re.S):
    if 'ld+json' in m.group(0):
        continue
    q = "'sha256-%s'" % base64.b64encode(hashlib.sha256(m.group(1).encode()).digest()).decode()
    if q not in hdr:
        bad.append(q)
if bad:
    if not quiet:
        print("    CSP %s: %d инлайн-скрипт(ов) вне заголовка — страница не запустится" % (where, len(bad)))
    sys.exit(1)
if not quiet:
    print("    CSP %s: все инлайн-скрипты покрыты" % where)
PYCSPCHK
}

# CSP проверяется с ожиданием: `systemctl reload nginx` асинхронный — старые рабочие дослуживают
# соединения со старым конфигом, а файлы страниц уже новые. Сразу после перезагрузки страница
# приходила под прошлым заголовком, и смоук зеркала ложно падал «инлайн-скрипт вне заголовка»
# на каждом деплое, хотя через пару секунд всё сходилось (#145). Ждём до 15 с; не сошлось — провал.
csp_wait(){
  local ip="$1" path="$2" where="$3" i
  for i in 1 2 3 4 5 6 7 8 9 10; do
    curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$ip" \
         -o /tmp/pz_csp.html -D /tmp/pz_csp.hdr "https://pozerkalam.space$path" || true
    if [ -s /tmp/pz_csp.html ] && csp_check /tmp/pz_csp.html /tmp/pz_csp.hdr "$where" quiet; then
      echo "    CSP $where: все инлайн-скрипты покрыты$([ "$i" -gt 1 ] && echo " (с $i-й попытки: nginx дочитывал конфиг)")"
      return 0
    fi
    sleep 1.5
  done
  csp_check /tmp/pz_csp.html /tmp/pz_csp.hdr "$where" || true
  echo "СМОУК ПРОВАЛЕН: CSP $where не сошёлся за 15 с"; exit 1
}

echo "==> смоук (прод $PROD_IP)"
sleep 1
for path in "/" "/play/" "/metodika/" "/avtoshkolam/"; do
  # `|| echo 000`: без него упавший curl под set -e убивает скрипт ВНУТРИ подстановки,
  # смоук не печатает ни строчки, и в логе остаётся только «==> смоук» без причины
  code=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} "${RES_PROD[@]}" -o /dev/null -w "%{http_code}" "https://pozerkalam.space${path}" || echo 000)
  echo "    ${path} -> ${code}"
  [ "$code" = "200" ] || { echo "СМОУК ПРОВАЛЕН на ${path} (000 = сайт недоступен С ЭТОЙ машины; файлы уже залиты, проверить с сервера)"; exit 1; }
done
curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} "${RES_PROD[@]}" https://pozerkalam.space/play/ -o /tmp/pz_play.html -D /tmp/pz_play.hdr
sha_l=$(shasum -a 256 build/play/index.html | cut -d' ' -f1)
sha_r=$(shasum -a 256 /tmp/pz_play.html | cut -d' ' -f1)
[ "$sha_l" = "$sha_r" ] && echo "    /play/ sha256: СОВПАДАЕТ" || { echo "    /play/ sha256 РАЗЛИЧАЕТСЯ"; exit 1; }
grep -q "По зеркалам" /tmp/pz_play.html && echo "    игра на /play/: ДА"
curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} "${RES_PROD[@]}" https://pozerkalam.space/ -o /tmp/pz_root.html -D /tmp/pz_root.hdr
grep -q 'rel="canonical" href="https://pozerkalam.space/"' /tmp/pz_root.html && echo "    лендинг на корне: ДА"
csp_wait "$PROD_IP" /play/ "прод /play/"
# каждый файл записей из манифеста страницы отдаётся как audio/mpeg: без них игра звучит синтезом
audio_smoke(){ # $1 — IP, $2 — подпись
  local f r n=0
  for f in $(grep -o 'audio/[a-z]*\.[0-9a-f]\{8\}\.mp3' build/play/index.html | sort -u); do
    r=$(curl -s -m 20 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" -o /dev/null \
         -w "%{http_code} %{content_type}" "https://pozerkalam.space/play/$f" || echo 000)
    [ "$r" = "200 audio/mpeg" ] || { echo "СМОУК ПРОВАЛЕН: $2 /play/$f -> $r"; exit 1; }
    n=$((n+1))
  done
  [ "$n" -gt 0 ] || { echo "СМОУК ПРОВАЛЕН: в странице нет файлов записей"; exit 1; }
  echo "    записи звука $2: $n файла, audio/mpeg"
}
audio_smoke "$PROD_IP" "прод"
csp_wait "$PROD_IP" / "прод /"
# Rybbit — стек spark: если он лежит, а аналитика игры выключена, это не повод валить деплой
rb_smoke(){ # $1 — IP, $2 — подпись
  local rb
  rb=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" -o /dev/null \
       -w "%{http_code} %{size_download}" https://pozerkalam.space/rb/script.js || echo 000)
  echo "    $2 /rb/script.js -> ${rb} байт"
  case "$rb" in 200*)
    [ -n "${RYBBIT_SITE_ID:-}" ] || return 0
    # настройки трекера по сайту — их скрипт берёт первым запросом; 404 тут = не тот site-id
    local cfg
    cfg=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" -o /dev/null -w "%{http_code}" \
          "https://pozerkalam.space/rb/site/tracking-config/${RYBBIT_SITE_ID}" || echo 000)
    echo "    $2 /rb/site/tracking-config/${RYBBIT_SITE_ID} -> ${cfg}"
    [ "$cfg" = "200" ] && return 0
    echo "СМОУК ПРОВАЛЕН: $2 Rybbit не знает сайт ${RYBBIT_SITE_ID}"; exit 1;;
  esac
  if [ -n "${RYBBIT_SITE_ID:-}" ]; then echo "СМОУК ПРОВАЛЕН: $2 /rb/ не отдаёт скрипт Rybbit"; exit 1; fi
  echo "    (аналитика выключена — не валю деплой)"
}
rb_smoke "$PROD_IP" "прод"
acct_smoke(){ # $1 — IP, $2 — подпись. Сервис жив и отвечает через nginx; ключи провайдеров
  # могут быть ещё пусты — это не провал, /health честно скажет vk:false
  local h st
  h=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" https://pozerkalam.space/api/v1/health || echo err)
  echo "    $2 /api/v1/health -> ${h}"
  case "$h" in *'"ok": true'*|*'"ok":true'*) ;; *) echo "СМОУК ПРОВАЛЕН: $2 /api/v1/health"; exit 1;; esac
  st=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" -o /dev/null -w "%{http_code}" \
       -X POST https://pozerkalam.space/api/v1/auth/start -H 'Content-Type: application/json' -d '{"provider":"none"}' || echo 000)
  echo "    $2 /api/v1/auth/start (провайдер none) -> ${st}"
  [ "$st" = "400" ] || { echo "СМОУК ПРОВАЛЕН: $2 /api/v1/auth/start"; exit 1; }
  if [ -n "$PREMIUM_HASH" ]; then
    st=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$1" -o /dev/null -w "%{http_code}" \
         "https://pozerkalam.space/api/v1/premium/levels/$BUILD_SHA" || echo 000)
    [ "$st" = "401" ] || { echo "СМОУК ПРОВАЛЕН: $2 платная выдача без входа -> $st"; exit 1; }
  fi
  if [ -n "${AUTH_PROVIDERS:-}" ]; then
    for pv in $(echo "$AUTH_PROVIDERS" | tr ',' ' '); do
      case "$h" in *"\"$pv\": true"*|*"\"$pv\":true"*) ;; *) echo "СМОУК ПРОВАЛЕН: в странице включён $pv, а на сервисе нет ключей"; exit 1;; esac
    done
  fi
}
acct_smoke "$PROD_IP" "прод"
if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT_ID:-}" ]; then
  # dry: эндпоинт проверяется целиком, но сообщение не уходит — иначе каждый деплой
  # присылал бы владельцу мусорный отчёт.
  fb=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} "${RES_PROD[@]}" -X POST https://pozerkalam.space/api/feedback \
       -H 'Content-Type: application/json' \
       -d '{"kind":"note","text":"смоук деплоя, отправка не выполняется","dry":true}')
  echo "    /api/feedback -> ${fb}"
  case "$fb" in *'"ok": true'*|*'"ok":true'*) ;; *) echo "СМОУК ПРОВАЛЕН на /api/feedback"; exit 1;; esac
  pre=$(curl -s -m 15 ${CURL_BIND[@]+"${CURL_BIND[@]}"} "${RES_PROD[@]}" -o /dev/null -w "%{http_code}" \
        -X OPTIONS https://pozerkalam.space/api/feedback)
  echo "    /api/feedback OPTIONS -> ${pre}"
  [ "$pre" = "204" ] || { echo "СМОУК ПРОВАЛЕН: preflight не 204"; exit 1; }
fi
# Домен под гео-DNS (Gcore): из РФ юзер приходит на vdsina, из-за рубежа и из-под VPN — на
# зарубежное зеркало. Без этого шага зеркало застывает на прошлой сборке, причём надолго:
# sw.js закрепляет её в браузере. Зеркало — байтовая копия прода, источник правды vdsina.
if [ "${SKIP_MIRROR:-0}" = "1" ]; then
  echo "==> зеркало: ПРОПУЩЕНО (SKIP_MIRROR=1) — зарубежные юзеры остаются на прошлой сборке"
else
  echo "==> зарубежное зеркало ($MIRROR_HOST)"
  MIRROR_TMP=$(mktemp -d)
  trap 'rm -rf "$MIRROR_TMP"' EXIT

  # Один из двух боксов недостижим при любом фиксированном маршруте: из РФ напрямую не везде
  # виден зарубежный бокс, из-под VPN — московский. Поэтому каждый rsync пробуем дважды:
  # с привязкой к физическому интерфейсу и без неё.
  mirror_rsync(){
    local desc="$1"; shift
    if rsync -az --delete -e "ssh -o ConnectTimeout=10 -o BatchMode=yes ${SSH_BIND[*]-}" "$@"; then return 0; fi
    echo "    $desc: ретрай без привязки к интерфейсу"
    rsync -az --delete -e "ssh -o ConnectTimeout=10 -o BatchMode=yes" "$@"
  }
  mirror_ssh(){
    if ssh -o ConnectTimeout=10 -o BatchMode=yes ${SSH_BIND[@]+"${SSH_BIND[@]}"} "$MIRROR_HOST" "$@"; then return 0; fi
    ssh -o ConnectTimeout=10 -o BatchMode=yes "$MIRROR_HOST" "$@"
  }
  mirror_scp(){
    if scp -q -o ConnectTimeout=10 -o BatchMode=yes ${SSH_BIND[@]+"${SSH_BIND[@]}"} "$1" "$MIRROR_HOST:$2"; then return 0; fi
    scp -q -o ConnectTimeout=10 -o BatchMode=yes "$1" "$MIRROR_HOST:$2"
  }

  MIRROR_OK=1
  mirror_rsync "выгрузка с vdsina" "$HOST:$DOCROOT/" "$MIRROR_TMP/" || MIRROR_OK=0

  # Конфиг зеркала — не только файлы. CSP считается от содержимого страниц, а страницы
  # у зеркала те же: со старым заголовком браузер режет скрипт игры, и зарубежный игрок
  # видит пустую страницу при целых файлах и сошедшемся sha256. Поэтому конфиг идёт ПЕРВЫМ:
  # заголовок пускает и живые страницы зеркала, и новые, а файлы льются, когда он уже отдаётся.
  if [ "$MIRROR_OK" = "1" ]; then
    mirror_scp tools/csp-hashes.py /tmp/pz-csp-hashes.py || MIRROR_OK=0
    LIVE_MIRROR=$(live_hashes mirror_ssh)
    write_headers build/pozerkalam-headers-mirror.conf "$(csp_union $CSP_PROD $LIVE_MIRROR)"
    mirror_scp build/pozerkalam-headers-mirror.conf /tmp/pz-headers.conf || MIRROR_OK=0
    mirror_ssh "sudo cp /tmp/pz-headers.conf /etc/nginx/snippets/pozerkalam-headers.conf" || MIRROR_OK=0
    # Аналитика зарубежных и VPN-игроков: /rb/ проксируется на прод, своего Rybbit здесь нет.
    mirror_scp server/nginx-rybbit-mirror.conf /tmp/pz-rybbit.conf || MIRROR_OK=0
    mirror_ssh "sudo cp /tmp/pz-rybbit.conf /etc/nginx/snippets/pozerkalam-rybbit.conf" || MIRROR_OK=0
    mirror_ssh "grep -q 'snippets/pozerkalam-rybbit.conf' /etc/nginx/sites-available/pozerkalam.space || sudo sed -i 's|    location / { try_files|    include snippets/pozerkalam-rybbit.conf;\n    location / { try_files|' /etc/nginx/sites-available/pozerkalam.space" || MIRROR_OK=0
    # Аккаунты: база одна, на проде — зеркало только проксирует /api/v1/
    mirror_scp server/nginx-account-mirror.conf /tmp/pz-account.conf || MIRROR_OK=0
    mirror_ssh "sudo cp /tmp/pz-account.conf /etc/nginx/snippets/pozerkalam-account.conf" || MIRROR_OK=0
    mirror_ssh "grep -q 'snippets/pozerkalam-account.conf' /etc/nginx/sites-available/pozerkalam.space || sudo sed -i 's|    location / { try_files|    include snippets/pozerkalam-account.conf;\n    location / { try_files|' /etc/nginx/sites-available/pozerkalam.space" || MIRROR_OK=0
    if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT_ID:-}" ]; then
      # На зеркале своего приёмника нет: локация проксирует отчёт на прод.
      mirror_scp server/nginx-feedback-mirror.conf /tmp/pz-feedback.conf || MIRROR_OK=0
      mirror_ssh "sudo cp /tmp/pz-feedback.conf /etc/nginx/snippets/pozerkalam-feedback.conf" || MIRROR_OK=0
      mirror_ssh "grep -q 'snippets/pozerkalam-feedback.conf' /etc/nginx/sites-available/pozerkalam.space || sudo sed -i 's|    location / { try_files|    include snippets/pozerkalam-feedback.conf;\n    location / { try_files|' /etc/nginx/sites-available/pozerkalam.space" || MIRROR_OK=0
    fi
    mirror_ssh "grep -q 'location = /play/sw.js' /etc/nginx/sites-available/pozerkalam.space || sudo sed -i 's|    location = /play/index.html { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|&\n    location = /play/sw.js { add_header Cache-Control \"no-cache\"; include snippets/pozerkalam-headers.conf; }|' /etc/nginx/sites-available/pozerkalam.space" || MIRROR_OK=0
    mirror_ssh "sudo nginx -t >/dev/null 2>&1 && sudo systemctl reload nginx && echo '    зеркало: nginx перезагружен'" || MIRROR_OK=0
  fi
  if [ "$MIRROR_OK" = "1" ]; then
    csp_header_wait "$MIRROR_IP" "зеркало"
    mirror_rsync "заливка на зеркало" --rsync-path="sudo rsync" "$MIRROR_TMP/" "$MIRROR_HOST:$DOCROOT/" || MIRROR_OK=0
  fi

  if [ "$MIRROR_OK" = "1" ]; then
    # Смоук зеркала идёт через --resolve: гео-DNS с этой машины отдаст московский адрес,
    # а проверить надо именно зарубежное плечо.
    # страница — 1,9 МБ, а канал до зеркала из-под VPN бывает 0,5 Мбит/с: за 15 с приходило 720 КБ,
    # curl падал по таймауту после «200», и сверка sha256 ложно объявляла зеркало разошедшимся (11.10.2026)
    m_code=$(curl -s -m 120 ${CURL_BIND[@]+"${CURL_BIND[@]}"} -o /tmp/pz_mirror.html -D /tmp/pz_mirror.hdr -w "%{http_code}" \
             --resolve "pozerkalam.space:443:$MIRROR_IP" https://pozerkalam.space/play/ || echo 000)
    m_sha=$(shasum -a 256 /tmp/pz_mirror.html | cut -d' ' -f1)
    echo "    зеркало /play/ -> ${m_code}"
    if [ "$m_code" = "200" ] && [ "$m_sha" = "$sha_l" ]; then
      echo "    зеркало sha256: СОВПАДАЕТ с продом"
    else
      echo "ЗЕРКАЛО РАСХОДИТСЯ С ПРОДОМ (код ${m_code}) — зарубежные юзеры на другой сборке"; exit 1
    fi
    csp_wait "$MIRROR_IP" /play/ "зеркало /play/"
    audio_smoke "$MIRROR_IP" "зеркало"
    rb_smoke "$MIRROR_IP" "зеркало"
    acct_smoke "$MIRROR_IP" "зеркало"
    if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT_ID:-}" ]; then
      m_fb=$(curl -s -m 20 ${CURL_BIND[@]+"${CURL_BIND[@]}"} --resolve "pozerkalam.space:443:$MIRROR_IP" \
             -X POST https://pozerkalam.space/api/feedback -H 'Content-Type: application/json' \
             -d '{"kind":"note","text":"смоук зеркала, отправка не выполняется","dry":true}' || echo err)
      echo "    зеркало /api/feedback -> ${m_fb}"
      case "$m_fb" in *'"ok": true'*|*'"ok":true'*) ;; *) echo "СМОУК ПРОВАЛЕН: зеркало не проксирует отчёты на прод"; exit 1;; esac
    fi
  else
    echo "ЗЕРКАЛО НЕ ОБНОВЛЕНО: не достучался до $MIRROR_HOST."
    echo "Прод в РФ уже обновлён, зарубежные юзеры остались на прошлой сборке. Догнать вручную:"
    echo "  rsync -az --delete -e 'ssh -J assistant-box' vdsina:$DOCROOT/ /tmp/pz-mirror/"
    echo "  rsync -az --delete --rsync-path='sudo rsync' /tmp/pz-mirror/ $MIRROR_HOST:$DOCROOT/"
    exit 1
  fi
fi

echo "ГОТОВО: лендинг https://pozerkalam.space/ · игра https://pozerkalam.space/play/ (build ${BUILD_SHA})"
