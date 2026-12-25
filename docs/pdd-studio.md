# Ожившие билеты ПДД

[Сценарии проверки](../specs/README.md#ожившие-билеты-пдд) · [Прогресс и доступ](ACCOUNT.md#ожившие-билеты-пдд) · [События](ANALYTICS.md)

## Как пройти серию

В «Оживших билетах ПДД» 100 вопросов из 10 тем. Бесплатная пара знакомит с перекрёстком, где мигает жёлтый. Премиум за 149 ₽ навсегда открывает ещё 85 заездов и 13 разборов без руля. Семь тренировок и бесплатный бонус «Кто проедет первым?» идут отдельно.

1. В 11/15 выбери ответ. Зелёная галочка показывает верное решение, красный крестик отмечает ошибку. Нажми «Проехать из салона».
2. Удерживай газ, чтобы ехать. Если отпустить обе педали, машина постепенно остановится. Чтобы замедлиться быстрее, нажми тормоз. Руль поворачивается сам. На компьютере используй W и S или стрелки вверх и вниз. В 11/15, 12/15 и 38/13 другие машины начинают двигаться сразу. Ты можешь подождать с отпущенными педалями. При повторе машины подъезжают в другое время.
3. В 12/15 посмотри на табличку под знаком. Выбери ответ и нажми «За руль». В салоне реши, когда ехать. Если нужна помощь, перед стартом нажми «Разбор».
4. После заезда посмотри на стоп-кадр. «Подробнее» покажет оба ответа при ошибке, объяснение и правило. Даже если ты ошибся на карточке, безопасный проезд засчитается. Для самостоятельного повтора открой «Темы» и выбери «Повторить ошибки».
5. Нажми «Пропустить» до ответа или перейди к следующему вопросу после него. На телефоне список открывает кнопка «Темы». После покупки из списка откроется выбранный вопрос, из итогов пробы откроется 38/13 про левый поворот и спецмашину.

### Как повторить и продолжить

Игра сохраняет результат сразу после поездки. Если закрыть вкладку на результате, при следующем входе откроется следующий вопрос очереди или итоги. Два пропуска оставляют оба заезда доступными.

| Что произошло | Что делать дальше |
| --- | --- |
| Ответ верный, выехал рано | Попробуй ещё раз. После успешного повтора с помощью нажми «Проверить себя». Сразу откроется тот же перекрёсток с другим временем подъезда машин. |
| Ошибка в ответе | Даже если ты дождался свободной дороги и проехал правильно, вернись к вопросу. Выбери ответ и проедь самостоятельно. |
| Обе поездки пройдены, ошибок нет | На итогах бесплатной пары нажми «Сравнить». Рассмотри два знака и отметь, что изменилось. Сравнение можно пропустить или повторить. Оценка останется прежней. |
| Хочешь проехать 38/13 | На экране с машиной ДПС выбери, кого пропустишь. Прогноз бесплатный. Кнопка с ценой открывает предложение Премиума и доступна даже без прогноза. |

После подтверждения покупки из итогов вернись к прогнозу, при желании измени его и нажми «За руль». Без прогноза откроется обычная карточка. При покупке из каталога откроется выбранный вопрос. Правила возврата описаны в [разделе об аккаунте](ACCOUNT.md#ожившие-билеты-пдд).

В сохранении версии 1 поле `driveOnly` хранит индекс подтверждённого верного ответа при ошибке в движении. Самостоятельный успех снимает отметку. При неверном ответе, пропуске данных или несовпадении с текущим вопросом игра открывает карточку. Новый круг очищает ответы текущего круга, черновик прогноза и быстрый повтор. Первые ответы и счётчик попыток сохраняются.

### Как управлять в платных заездах

В 26 ситуациях из 78 прежних заданий с выбором игра переносит решение с карточки. Например, в 27/13 можно сразу ехать или нажать «Изменить манёвр», пока машина стоит. Если ответ допускает разные действия, игра попросит уточнить манёвр. В 24 ситуациях можно сразу пользоваться педалями. Ещё в 28 выбери действие в салоне по условиям на дороге.

В 34/12, 24/16 и 27/16 при остановке в первые пять метров пути игра просит указать необходимый запас. В 29/12 следи за расстоянием до конуса. В подробностях видно, где заканчивается зона высадки и сколько метров от неё до рельса. В разделе «Теория и безопасность» достаточно правильного ответа.

**Границы симуляции.** Тексты и виды адаптированы под игру. Если в исходной задаче несколько водителей, знаков или ситуаций, в заезде может проверяться одна из них. Водитель видит штатный салон. Условия для другого транспорта задаёт упражнение. Уклон обозначен дорожными знаками, покрытие остаётся плоским. Запрещённое действие останавливает попытку с объяснением. Расчёт времени реакции, учебный интервал и ориентиры торможения относятся только к симуляции.

## Сравнение бесплатных пар

В [публичном движке](../tools/pdd-studio/trial.js) только два новых перекрёстка. Для сравнения запусти `node tools/pdd-studio.mjs --classic` и открой [отдельное окно](http://127.0.0.1:8733/). Там доступны прежние 32/8 и 38/5. В основном варианте они входят в Премиум. Вариант задаёт локальный сервер, параметр в адресе игры ничего не переключает. Разные порты разделяют историю. Локальная касса отключена.

Проверка `node tools/pdd-learning-check.mjs` сравнивает два предложения с одной и той же парой и ценой. Ключи `--html --generic-offer` у генератора возвращают в стандартный вывод вариант с общим описанием покупки без изменения игры на диске.

Сравни долю самостоятельных решений и переходы к следующему билету по [метрикам серии](ANALYTICS.md). Варианты нужно сравнивать при одинаковом предложении покупки. Прототип не распределяет реальных посетителей между вариантами.

## Как добавить билет

Задачу можно описать в чате. Игроку не нужны редактор и ввод промпта.

1. Проверь номер, условия, варианты и правило. Темы, названия и доли ошибок находятся в [каталоге](../tools/pdd-studio/catalog.mjs). Индекс верного ответа начинается с нуля. Тексты хранятся в [дорожных вопросах](../tools/pdd-studio/questions-road.mjs), [правилах и теории](../tools/pdd-studio/questions-rules.mjs) и [исходных сценах](../tools/pdd-studio/recipes.mjs).
2. В [маршрутах](../tools/pdd-studio/routes.mjs) выбери семейство. Укажи задачу, варианты действия, правильный вариант и конкретную причину ошибки. Параметры определяют полосы, траекторию, препятствия, знаки, свет, погоду и движение участников. [Движок](../tools/pdd-studio/route.js) строит дорогу и ведёт машину по траектории. Для прямых сцен с фиксированными объектами остались [раскладки](../tools/pdd-studio/layout.mjs) и [правила](../tools/pdd-studio/course.js).
3. [Генератор](../tools/pdd-series.mjs) подхватывает вопросы по номеру. Сохраняй идентификаторы уже выпущенных заданий. Изменение состава фиксированной сотни требует обновления проверочного списка, счётчиков и версии пакета. Для частичной практики задай подсказку в `partial`.
4. Выполни `node tools/pdd-series.mjs --write` и `tools/mirror-script.sh`. Проверь каталог, вопрос, разбор, проезд и отрицательный сценарий по [инструкции](../specs/README.md#ожившие-билеты-пдд).
5. `node tools/pdd-studio.mjs` открывает [гостевую версию](http://127.0.0.1:8731/). `node tools/pdd-studio.mjs --preview` запускает [локальный показ всей сотни](http://127.0.0.1:8732/) с тестовым Премиумом без оплаты. Оба адреса доступны только на этом компьютере. Проверку выдачи прав выполняет отдельная изолированная касса в `tools/pdd-purchase-check.mjs`.

Пакет версии 4 задаёт способ управления и подпись результата для каждого маршрута. Режим `map` требует явного соответствия каждого ответа варианту манёвра. Значение `null` оставляет выбор игроку. В режиме `drive` оцениваются движение и действия во время поездки. В режиме `act` нужен отдельный выбор за рулём. Проверь оба исхода в [сценариях действий](../specs/features/app/pdd-decisions.feature). Платные описания, траектории и ответ 38/13 остаются в закрытом пакете.

## Как отобраны вопросы

Срез 23 декабря 2026 года по Москве. Использована [подборка 100 сложных вопросов АВМ сайта «ПДД Билет»](https://pddticket.ru/abm/100-slozhnyh/). Источник описывает ошибки пользователей своего тренажёра. Объём и период выборки на странице не приведены. Результат нельзя переносить на всех сдающих экзамен или только на категорию B. В выборке встречаются грузовые автомобили и мотоциклы.

Для каждой строки номер билета и вопроса извлечён из ссылки на статистику. Доля ошибок взята из подборки. Для 100 строк проверены уникальность пары и соответствие ответа статистике по ссылке с допуском в один процентный пункт из-за округления. Ссылки в таблицах ведут к отдельным распределениям ответов. Номера внутри перемешанной подборки не использовались как идентификаторы. Диапазон ошибок от 18% до 27%. Верхняя граница у 38/5 и 38/13. Проценты отражают исходные задания сайта. По ним нельзя оценить сложность наших адаптаций.

## Шаблоны практики

| Код | Механика | Вопросов |
|---|---|---:|
| Т00 | Разбор без заезда | 13 |
| Т01 | Остановка и стоянка | 10 |
| Т02 | Остановка у переезда | 3 |
| Т03 | Приоритет | 9 |
| Т04 | Светофор и регулировщик | 10 |
| Т05 | Повороты и задний ход | 11 |
| Т06 | Выбор полосы | 9 |
| Т07 | Обгон и опережение | 4 |
| Т08 | Скорость | 7 |
| Т09 | Дистанция и торможение | 4 |
| Т10 | Освещение | 8 |
| Т11 | Сигналы водителя | 5 |
| Т12 | Знаки и выбор пути | 7 |

## Карта вопросов

Категории АВМ. Сверка 23.12.2026 по номерам исходной выборки. В первой колонке ссылка на вопрос, в доле ошибок на его статистику, в последней на основание ответа. Версию формулировок и ключи фиксируют файлы карточек. У 27/5 использована версия со скоростью 50 км/ч. Для 31/1 основание обновлено до статьи 26 закона о безопасности дорожного движения.

### Приоритет · 7

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [12/15](https://pdd.ru/tickets/12/questions/15) | [22%](https://pddticket.ru/abm/bilet12/vopros15/statistic/?widget=1) | Мигающий жёлтый | Т03 | [ПДД 13.3, 13.9–13.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [3/15](https://pdd.ru/tickets/3/questions/15) | [22%](https://pddticket.ru/abm/bilet3/vopros15/statistic/?widget=1) | Трамваи на перекрёстке | Т03 | [ПДД 13.9–13.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [11/15](https://pdd.ru/tickets/11/questions/15) | [21%](https://pddticket.ru/abm/bilet11/vopros15/statistic/?widget=1) | По главной прямо | Т03 | [ПДД 13.3, 13.9](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [28/15](https://pdd.ru/tickets/28/questions/15) | [21%](https://pddticket.ru/abm/bilet28/vopros15/statistic/?widget=1) | Разворот на главной | Т03 | [ПДД 13.9–13.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [18/14](https://pdd.ru/tickets/18/questions/14) | [20%](https://pddticket.ru/abm/bilet18/vopros14/statistic/?widget=1) | Разворот на равных дорогах | Т03 | [ПДД 13.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [25/15](https://pdd.ru/tickets/25/questions/15) | [19%](https://pddticket.ru/abm/bilet25/vopros15/statistic/?widget=1) | Левый поворот в потоке | Т03 | [ПДД 13.9–13.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [1/5](https://pdd.ru/tickets/1/questions/5) | [18%](https://pddticket.ru/abm/bilet1/vopros5/statistic/?widget=1) | Место уступки | Т03 | [Знак 2.4 и разметка 1.13](https://www.consultant.ru/document/cons_doc_LAW_2709/8b4d779e30a40c4f48df8edd7c7d2e1a12e91d77/) |

### Светофор и регулировщик · 10

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [38/13](https://pdd.ru/tickets/38/questions/13) | [27%](https://pddticket.ru/abm/bilet38/vopros13/statistic/?widget=1) | Левый поворот и спецмашина | Т04 | [ПДД 3.2, 6.15, 13.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [27/13](https://pdd.ru/tickets/27/questions/13) | [21%](https://pddticket.ru/abm/bilet27/vopros13/statistic/?widget=1) | Поворот у регулировщика | Т04 | [ПДД 6.10](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [36/13](https://pdd.ru/tickets/36/questions/13) | [20%](https://pddticket.ru/abm/bilet36/vopros13/statistic/?widget=1) | Жест регулировщика | Т04 | [ПДД 6.10, 8.9](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [34/13](https://pdd.ru/tickets/34/questions/13) | [20%](https://pddticket.ru/abm/bilet34/vopros13/statistic/?widget=1) | Путь трамвая | Т04 | [ПДД 6.10](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [31/13](https://pdd.ru/tickets/31/questions/13) | [20%](https://pddticket.ru/abm/bilet31/vopros13/statistic/?widget=1) | Стоп-линия перед поворотом | Т04 | [ПДД 6.10, 6.13](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [6/13](https://pdd.ru/tickets/6/questions/13) | [20%](https://pddticket.ru/abm/bilet6/vopros13/statistic/?widget=1) | Левый поворот через рельсы | Т04 | [ПДД 6.8, 8.5, 9.6](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [13/13](https://pdd.ru/tickets/13/questions/13) | [19%](https://pddticket.ru/abm/bilet13/vopros13/statistic/?widget=1) | Маршрут трамвая | Т04 | [ПДД 6.2, 6.8](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [18/13](https://pdd.ru/tickets/18/questions/13) | [19%](https://pddticket.ru/abm/bilet18/vopros13/statistic/?widget=1) | Правый поворот на зелёный | Т04 | [ПДД 6.15, 13.3, 13.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [39/6](https://pdd.ru/tickets/39/questions/6) | [18%](https://pddticket.ru/abm/bilet39/vopros6/statistic/?widget=1) | Направления у регулировщика | Т04 | [ПДД 6.10](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [37/6](https://pdd.ru/tickets/37/questions/6) | [18%](https://pddticket.ru/abm/bilet37/vopros6/statistic/?widget=1) | Несколько пересечений | Т04 | [ПДД 6.10](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Поворот и разворот · 12

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [32/8](https://pdd.ru/tickets/32/questions/8) | [24%](https://pddticket.ru/abm/bilet32/vopros8/statistic/?widget=1) | Выезд со двора | Т03 | [ПДД 8.3](https://www.consultant.ru/document/cons_doc_LAW_2709/2fdfa8559de67744dab415a31c1f987bc016016b/) |
| [10/8](https://pdd.ru/tickets/10/questions/8) | [20%](https://pddticket.ru/abm/bilet10/vopros8/statistic/?widget=1) | Выезд с односторонней улицы | Т05 | [ПДД 8.5, знаки 5.6, 1.21](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [33/9](https://pdd.ru/tickets/33/questions/9) | [20%](https://pddticket.ru/abm/bilet33/vopros9/statistic/?widget=1) | Встречное направление | Т05 | [ПДД, приложение 1, знаки 5.5, 5.6, 1.21](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [8/9](https://pdd.ru/tickets/8/questions/9) | [20%](https://pddticket.ru/abm/bilet8/vopros9/statistic/?widget=1) | Разворот у знака | Т05 | [ПДД 8.8, 8.11, знак 3.18.2, разметка 1.5](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [26/8](https://pdd.ru/tickets/26/questions/8) | [20%](https://pddticket.ru/abm/bilet26/vopros8/statistic/?widget=1) | Манёвр из второго ряда | Т05 | [ПДД 8.5, знак 4.1.6](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [20/9](https://pdd.ru/tickets/20/questions/9) | [20%](https://pddticket.ru/abm/bilet20/vopros9/statistic/?widget=1) | Разворот через двор | Т05 | [ПДД 1.2, 8.12](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [14/8](https://pdd.ru/tickets/14/questions/8) | [19%](https://pddticket.ru/abm/bilet14/vopros8/statistic/?widget=1) | Въезд на одностороннюю улицу | Т05 | [ПДД 8.6, знак 5.7.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [37/9](https://pdd.ru/tickets/37/questions/9) | [19%](https://pddticket.ru/abm/bilet37/vopros9/statistic/?widget=1) | Подъехать назад за пассажиром | Т05 | [ПДД 8.11, 8.12, знак 5.16](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [8/8](https://pdd.ru/tickets/8/questions/8) | [19%](https://pddticket.ru/abm/bilet8/vopros8/statistic/?widget=1) | Левый поворот по полосам | Т05 | [ПДД 8.5, 9.6, знак 5.15.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [28/9](https://pdd.ru/tickets/28/questions/9) | [19%](https://pddticket.ru/abm/bilet28/vopros9/statistic/?widget=1) | Задний ход за знаком | Т05 | [ПДД 8.12, знак 4.1.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [16/2](https://pdd.ru/tickets/16/questions/2) | [19%](https://pddticket.ru/abm/bilet16/vopros2/statistic/?widget=1) | Выбор въезда во двор | Т05 | [ПДД, приложение 1, знак 4.1.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [24/9](https://pdd.ru/tickets/24/questions/9) | [18%](https://pddticket.ru/abm/bilet24/vopros9/statistic/?widget=1) | Два пути разворота | Т05 | [ПДД 1.2, 8.11, знак 5.7.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Полосы и обгон · 13

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [29/16](https://pdd.ru/tickets/29/questions/16) | [21%](https://pddticket.ru/abm/bilet29/vopros16/statistic/?widget=1) | Грузовик опережает | Т06 | [ПДД 9.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [37/8](https://pdd.ru/tickets/37/questions/8) | [20%](https://pddticket.ru/abm/bilet37/vopros8/statistic/?widget=1) | Перестроение в один ряд | Т06 | [ПДД 8.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [28/5](https://pdd.ru/tickets/28/questions/5) | [20%](https://pddticket.ru/abm/bilet28/vopros5/statistic/?widget=1) | Велосипедная полоса | Т06 | [ПДД 24.1, 24.7, разметка 1.23.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [5/11](https://pdd.ru/tickets/5/questions/11) | [20%](https://pddticket.ru/abm/bilet5/vopros11/statistic/?widget=1) | Обгон на главной | Т07 | [ПДД 11.1–11.4, знак 2.3.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [28/10](https://pdd.ru/tickets/28/questions/10) | [20%](https://pddticket.ru/abm/bilet28/vopros10/statistic/?widget=1) | Крайняя левая для грузовика | Т06 | [ПДД 9.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [13/16](https://pdd.ru/tickets/13/questions/16) | [19%](https://pddticket.ru/abm/bilet13/vopros16/statistic/?widget=1) | Выделенная полоса | Т06 | [ПДД 18.2, разметка 1.23.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [7/11](https://pdd.ru/tickets/7/questions/11) | [19%](https://pddticket.ru/abm/bilet7/vopros11/statistic/?widget=1) | Опережение на подъёме | Т07 | [ПДД 1.2, 8.4, 11.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [30/10](https://pdd.ru/tickets/30/questions/10) | [19%](https://pddticket.ru/abm/bilet30/vopros10/statistic/?widget=1) | Пустая многополосная дорога | Т06 | [ПДД 9.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [37/10](https://pdd.ru/tickets/37/questions/10) | [19%](https://pddticket.ru/abm/bilet37/vopros10/statistic/?widget=1) | Грузовик ждёт поворота | Т06 | [ПДД 8.4, 9.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [19/11](https://pdd.ru/tickets/19/questions/11) | [19%](https://pddticket.ru/abm/bilet19/vopros11/statistic/?widget=1) | Опережение в городе | Т07 | [ПДД 9.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [27/11](https://pdd.ru/tickets/27/questions/11) | [18%](https://pddticket.ru/abm/bilet27/vopros11/statistic/?widget=1) | Обгон на подъёме | Т07 | [ПДД 11.1, 11.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [8/5](https://pdd.ru/tickets/8/questions/5) | [18%](https://pddticket.ru/abm/bilet8/vopros5/statistic/?widget=1) | Реверсивная полоса | Т06 | [ПДД 6.7, разметка 1.5, 1.9](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [40/10](https://pdd.ru/tickets/40/questions/10) | [18%](https://pddticket.ru/abm/bilet40/vopros10/statistic/?widget=1) | Мотоцикл и мопед | Т06 | [ПДД 9.4, 9.10, 24.7](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Остановка и стоянка · 10

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [38/5](https://pdd.ru/tickets/38/questions/5) | [27%](https://pddticket.ru/abm/bilet38/vopros5/statistic/?widget=1) | Короткая остановка | Т01 | [Разметка 1.10](https://www.consultant.ru/document/cons_doc_LAW_2709/8b4d779e30a40c4f48df8edd7c7d2e1a12e91d77/) |
| [22/12](https://pdd.ru/tickets/22/questions/12) | [22%](https://pddticket.ru/abm/bilet22/vopros12/statistic/?widget=1) | Грузовик у парковки | Т01 | [ПДД 12.1, 12.2, табличка 8.6.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [35/12](https://pdd.ru/tickets/35/questions/12) | [22%](https://pddticket.ru/abm/bilet35/vopros12/statistic/?widget=1) | Две стороны улицы | Т01 | [ПДД 12.1, знак 3.27, табличка 8.2.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [18/3](https://pdd.ru/tickets/18/questions/3) | [21%](https://pddticket.ru/abm/bilet18/vopros3/statistic/?widget=1) | Ограничение по датам | Т01 | [ПДД, приложение 1, знак 3.30](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [11/19](https://pdd.ru/tickets/11/questions/19) | [20%](https://pddticket.ru/abm/bilet11/vopros19/statistic/?widget=1) | Уклон и бордюр | Т01 | [ПДД 12.8](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [36/12](https://pdd.ru/tickets/36/questions/12) | [19%](https://pddticket.ru/abm/bilet36/vopros12/statistic/?widget=1) | Высадка у остановки | Т01 | [ПДД 12.1, 12.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [14/12](https://pdd.ru/tickets/14/questions/12) | [19%](https://pddticket.ru/abm/bilet14/vopros12/statistic/?widget=1) | Остановка на мосту | Т01 | [ПДД 12.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [34/12](https://pdd.ru/tickets/34/questions/12) | [19%](https://pddticket.ru/abm/bilet34/vopros12/statistic/?widget=1) | Машины у зебры | Т01 | [ПДД 12.1 и 12.4](https://www.consultant.ru/document/cons_doc_LAW_2709/59ded54942baa2143676e12b31244b0cb7ada00d/) |
| [22/5](https://pdd.ru/tickets/22/questions/5) | [19%](https://pddticket.ru/abm/bilet22/vopros5/statistic/?widget=1) | Выезд на обочину | Т01 | [ПДД, приложение 2, разметка 1.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [31/12](https://pdd.ru/tickets/31/questions/12) | [19%](https://pddticket.ru/abm/bilet31/vopros12/statistic/?widget=1) | Стоянка у поворота | Т01 | [ПДД 12.1, 12.4, 12.5](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Железнодорожный переезд · 3

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [27/16](https://pdd.ru/tickets/27/questions/16) | [19%](https://pddticket.ru/abm/bilet27/vopros16/statistic/?widget=1) | Переезд без шлагбаума | Т02 | [ПДД 15.4](https://www.consultant.ru/document/cons_doc_LAW_2709/30652b56dc31f25e043cecc891a1b6c6d342b564/) |
| [29/12](https://pdd.ru/tickets/29/questions/12) | [19%](https://pddticket.ru/abm/bilet29/vopros12/statistic/?widget=1) | Остановка рядом с путями | Т02 | [ПДД 12.4 и 12.5](https://www.consultant.ru/document/cons_doc_LAW_2709/59ded54942baa2143676e12b31244b0cb7ada00d/) |
| [24/16](https://pdd.ru/tickets/24/questions/16) | [18%](https://pddticket.ru/abm/bilet24/vopros16/statistic/?widget=1) | Закрытый переезд | Т02 | [ПДД 15.4](https://www.consultant.ru/document/cons_doc_LAW_2709/30652b56dc31f25e043cecc891a1b6c6d342b564/) |

### Скорость и дистанция · 9

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [25/10](https://pdd.ru/tickets/25/questions/10) | [23%](https://pddticket.ru/abm/bilet25/vopros10/statistic/?widget=1) | Скорость за городом | Т08 | [ПДД, п. 10.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [35/20](https://pdd.ru/tickets/35/questions/20) | [20%](https://pddticket.ru/abm/bilet35/vopros20/statistic/?widget=1) | Время реакции | Т09 | [Основы безопасности · время реакции](https://pdd.ru/tickets/35/questions/20) |
| [39/10](https://pdd.ru/tickets/39/questions/10) | [19%](https://pddticket.ru/abm/bilet39/vopros10/statistic/?widget=1) | Прицеп на автомагистрали | Т08 | [ПДД, п. 10.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [5/10](https://pdd.ru/tickets/5/questions/10) | [19%](https://pddticket.ru/abm/bilet5/vopros10/statistic/?widget=1) | Прицеп за городом | Т08 | [ПДД, п. 10.3 · знак 3.25](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [38/10](https://pdd.ru/tickets/38/questions/10) | [19%](https://pddticket.ru/abm/bilet38/vopros10/statistic/?widget=1) | Машина на буксире | Т08 | [ПДД, п. 10.4 · знак 3.25](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [33/3](https://pdd.ru/tickets/33/questions/3) | [18%](https://pddticket.ru/abm/bilet33/vopros3/statistic/?widget=1) | Ограничение для грузовика | Т08 | [ПДД, п. 10.3 · знаки 3.24, 8.4.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [26/20](https://pdd.ru/tickets/26/questions/20) | [18%](https://pddticket.ru/abm/bilet26/vopros20/statistic/?widget=1) | Дистанция в секундах | Т09 | [ПДД, п. 9.10 · правило двух секунд](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [20/19](https://pdd.ru/tickets/20/questions/19) | [18%](https://pddticket.ru/abm/bilet20/vopros19/statistic/?widget=1) | Экстренное торможение | Т09 | [Основы безопасности · торможение с АБС](https://pdd.ru/tickets/20/questions/19) |
| [39/20](https://pdd.ru/tickets/39/questions/20) | [18%](https://pddticket.ru/abm/bilet39/vopros20/statistic/?widget=1) | Остановочный путь | Т09 | [Основы безопасности · остановочный путь](https://pdd.ru/tickets/39/questions/20) |

### Свет и сигналы · 12

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [29/17](https://pdd.ru/tickets/29/questions/17) | [21%](https://pddticket.ru/abm/bilet29/vopros17/statistic/?widget=1) | Свет днём | Т10 | [ПДД, пп. 19.4, 19.5](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [34/17](https://pdd.ru/tickets/34/questions/17) | [20%](https://pddticket.ru/abm/bilet34/vopros17/statistic/?widget=1) | Въезд в тоннель | Т10 | [ПДД, пп. 19.1, 19.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [31/17](https://pdd.ru/tickets/31/questions/17) | [20%](https://pddticket.ru/abm/bilet31/vopros17/statistic/?widget=1) | Противотуманные фары днём | Т10 | [ПДД, пп. 19.1, 19.4](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [15/17](https://pdd.ru/tickets/15/questions/17) | [20%](https://pddticket.ru/abm/bilet15/vopros17/statistic/?widget=1) | Предупреждение за городом | Т11 | [ПДД, пп. 19.10, 19.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [13/17](https://pdd.ru/tickets/13/questions/17) | [19%](https://pddticket.ru/abm/bilet13/vopros17/statistic/?widget=1) | Задние фонари | Т10 | [ПДД, пп. 1.2, 19.7](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [8/17](https://pdd.ru/tickets/8/questions/17) | [19%](https://pddticket.ru/abm/bilet8/vopros17/statistic/?widget=1) | Освещённая улица ночью | Т10 | [ПДД, пп. 19.1, 19.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [19/7](https://pdd.ru/tickets/19/questions/7) | [19%](https://pddticket.ru/abm/bilet19/vopros7/statistic/?widget=1) | Выключение поворотника | Т11 | [ПДД, п. 8.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [25/17](https://pdd.ru/tickets/25/questions/17) | [19%](https://pddticket.ru/abm/bilet25/vopros17/statistic/?widget=1) | Сигнал в городе | Т11 | [ПДД, пп. 19.10, 19.11](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [19/17](https://pdd.ru/tickets/19/questions/17) | [19%](https://pddticket.ru/abm/bilet19/vopros17/statistic/?widget=1) | Буксируемый автомобиль | Т10 | [ПДД, пп. 7.1, 19.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [13/7](https://pdd.ru/tickets/13/questions/7) | [19%](https://pddticket.ru/abm/bilet13/vopros7/statistic/?widget=1) | Сигнал рукой | Т11 | [ПДД, п. 8.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [23/17](https://pdd.ru/tickets/23/questions/17) | [18%](https://pddticket.ru/abm/bilet23/vopros17/statistic/?widget=1) | Дневные ходовые огни | Т10 | [ПДД, пп. 1.2, 19.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [20/17](https://pdd.ru/tickets/20/questions/17) | [18%](https://pddticket.ru/abm/bilet20/vopros17/statistic/?widget=1) | Два противотуманных прибора | Т10 | [ПДД, пп. 1.2, 19.4, 19.7](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Знаки и разметка · 11

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [24/4](https://pdd.ru/tickets/24/questions/4) | [20%](https://pddticket.ru/abm/bilet24/vopros4/statistic/?widget=1) | Знак обязательного поворота | Т12 | [ПДД, знаки 5.7.1, 4.1.2, 6.15.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [8/3](https://pdd.ru/tickets/8/questions/3) | [20%](https://pddticket.ru/abm/bilet8/vopros3/statistic/?widget=1) | Запрет левого поворота | Т12 | [ПДД, п. 18.2 · знаки 5.13.1, 3.19, 6.3.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [16/4](https://pdd.ru/tickets/16/questions/4) | [20%](https://pddticket.ru/abm/bilet16/vopros4/statistic/?widget=1) | Мокрый асфальт | Т08 | [ПДД, знаки 6.2, 8.16](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [13/4](https://pdd.ru/tickets/13/questions/4) | [20%](https://pddticket.ru/abm/bilet13/vopros4/statistic/?widget=1) | Табличка с автомобилем | Т12 | [ПДД, табличка 8.4.3.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [36/4](https://pdd.ru/tickets/36/questions/4) | [19%](https://pddticket.ru/abm/bilet36/vopros4/statistic/?widget=1) | Таблички для грузовика | Т12 | [ПДД, таблички 8.4.1, 8.4.3.2, 8.6.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [27/5](https://pdd-tests.ru/download/pdf/ticket-27/demo/show#page=3) | [19%](https://pddticket.ru/abm/bilet27/vopros5/statistic/?widget=1) | Число на покрытии | Т08 | [ПДД, разметка 1.24.2 · знак 3.24](https://www.consultant.ru/document/cons_doc_LAW_2709/8b4d779e30a40c4f48df8edd7c7d2e1a12e91d77/) |
| [21/17](https://pdd.ru/tickets/21/questions/17) | [19%](https://pddticket.ru/abm/bilet21/vopros17/statistic/?widget=1) | Звуковой сигнал у границы города | Т11 | [ПДД, п. 19.10 · знаки 5.23.1, 3.26, 5.25](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [9/4](https://pdd.ru/tickets/9/questions/4) | [19%](https://pddticket.ru/abm/bilet9/vopros4/statistic/?widget=1) | Тихоходный транспорт | Т12 | [ПДД, пп. 16.1, 16.3 · знаки 5.1, 5.3, 6.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [17/3](https://pdd.ru/tickets/17/questions/3) | [18%](https://pddticket.ru/abm/bilet17/vopros3/statistic/?widget=1) | Начало действия знака | Т12 | [ПДД, знаки 3.24, 8.2.1, 8.1.1](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [5/1](https://pdd.ru/tickets/5/questions/1) | [18%](https://pddticket.ru/abm/bilet5/vopros1/statistic/?widget=1) | Устройство дороги | Т12 | [ПДД, п. 1.2 · разметка 1.3](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [5/2](https://pdd.ru/tickets/5/questions/2) | [18%](https://pddticket.ru/abm/bilet5/vopros2/statistic/?widget=1) | Узкая дорога на склоне | Т03 | [ПДД, п. 11.7 · знаки 1.13, 1.14, 2.6, 2.7](https://www.consultant.ru/document/cons_doc_LAW_2709/) |

### Теория и безопасность · 13

| Вопрос | Ошибки | Ситуация | Формат | Основание |
|---|---:|---|---|---|
| [18/18](https://pdd.ru/tickets/18/questions/18) | [25%](https://pddticket.ru/abm/bilet18/vopros18/statistic/?widget=1) | Наказание после лишения прав | Без заезда | [КоАП РФ, ст. 12.7, ч. 2](https://www.consultant.ru/document/cons_doc_LAW_34661/86d85d3d522bb77876c524278464db710a481926/) |
| [18/17](https://pdd.ru/tickets/18/questions/17) | [21%](https://pddticket.ru/abm/bilet18/vopros17/statistic/?widget=1) | Пассажиры в буксируемой машине | Без заезда | [ПДД, п. 20.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [32/20](https://pdd.ru/tickets/32/questions/20) | [21%](https://pddticket.ru/abm/bilet32/vopros20/statistic/?widget=1) | Первая помощь | Без заезда | [Приказ Минздрава № 220н, прил. 2, п. 3](https://www.consultant.ru/document/cons_doc_LAW_477698/b3bff558c42175d685ba919d095586a664ff2f7d/) |
| [16/18](https://pdd.ru/tickets/16/questions/18) | [20%](https://pddticket.ru/abm/bilet16/vopros18/statistic/?widget=1) | Удержание на уклоне | Без заезда | [Перечень неисправностей, п. 1.9 · ТР ТС 018/2011, прил. 8, п. 1.8](https://www.consultant.ru/document/cons_doc_LAW_2709/029321baf29d3c49e8d76b4834a2a55bc3e100f0/) |
| [36/18](https://pdd.ru/tickets/36/questions/18) | [20%](https://pddticket.ru/abm/bilet36/vopros18/statistic/?widget=1) | Последствия ДТП | Без заезда | [КоАП РФ, ст. 12.24](https://www.consultant.ru/document/cons_doc_LAW_34661/fe71cec502ee66689c92693910f30983ff4852aa/) |
| [40/17](https://pdd.ru/tickets/40/questions/17) | [20%](https://pddticket.ru/abm/bilet40/vopros17/statistic/?widget=1) | Пассажиры в буксире | Без заезда | [ПДД, п. 20.2](https://www.consultant.ru/document/cons_doc_LAW_2709/) |
| [20/1](https://pdd.ru/tickets/20/questions/1) | [20%](https://pddticket.ru/abm/bilet20/vopros1/statistic/?widget=1) | Оформление столкновения | Без заезда | [ПДД, п. 2.6.1 · Закон об ОСАГО, ст. 11.1, п. 1](https://www.consultant.ru/document/cons_doc_LAW_36528/40b66b98c23e9ba1880a1fa6dfea913a8880bb71/) |
| [29/18](https://pdd.ru/tickets/29/questions/18) | [20%](https://pddticket.ru/abm/bilet29/vopros18/statistic/?widget=1) | Износ шины | Без заезда | [Перечень неисправностей, п. 5.4](https://www.consultant.ru/document/cons_doc_LAW_2709/ec034e2d80085428905b10189ee7d0d08173e8c7/) |
| [40/19](https://pdd.ru/tickets/40/questions/19) | [19%](https://pddticket.ru/abm/bilet40/vopros19/statistic/?widget=1) | Посадка в припаркованную машину | Без заезда | [Безопасная посадка за руль](https://pdd.ru/tickets/40/questions/19) |
| [5/20](https://pdd.ru/tickets/5/questions/20) | [19%](https://pddticket.ru/abm/bilet5/vopros20/statistic/?widget=1) | Оценка расстояния | Без заезда | [Безопасность движения в тумане](https://pdd.ru/tickets/5/questions/20) |
| [22/18](https://pdd.ru/tickets/22/questions/18) | [19%](https://pddticket.ru/abm/bilet22/vopros18/statistic/?widget=1) | Автомобильное стекло | Без заезда | [Перечень неисправностей, п. 4.3](https://www.consultant.ru/document/cons_doc_LAW_2709/1cacf7384d0bb0bf897ba2e04cdf116a0249bb6e/) |
| [30/18](https://pdd.ru/tickets/30/questions/18) | [18%](https://pddticket.ru/abm/bilet30/vopros18/statistic/?widget=1) | Отъезд с места ДТП | Без заезда | [КоАП РФ, ст. 12.27, ч. 2](https://www.consultant.ru/document/cons_doc_LAW_34661/9734adb3f4ad52d0fe265a97e85eab23d6dffe75/) |
| [31/1](https://pdd.ru/tickets/31/questions/1) | [18%](https://pddticket.ru/abm/bilet31/vopros1/statistic/?widget=1) | Категория А | Без заезда | [Закон № 196-ФЗ, ст. 26, п. 2.2](https://www.consultant.ru/document/cons_doc_LAW_8585/70ea47b006c38d44a2a9f4dafac36c108e41f0bd/) |

## Перекрёстки с путями и знаками

В таблице подъезды перечислены по кругу от игрока через правую сторону. М — 2.1, У — 2.4, П — 2.3.1, С — 2.5. Прочерк означает отсутствие подъезда. На изгибе главной у каждого знака есть 8.13. Подъезды без знаков приоритета обозначены точкой. Ссылки ведут к рисункам и условиям билетов.

| Билет | Игрок / справа / напротив / слева | Главная | Пути, сигнал и действие |
| --- | --- | --- | --- |
| [11/15](https://pdd.ru/tickets/11/questions/15) | М У М У | Прямо | Поперёк, трамвай слева. Мигает жёлтый, едем до грузовика и трамвая. |
| [12/15](https://pdd.ru/tickets/12/questions/15) | М М У У | Вправо | Поперёк, трамвай слева. Мигает жёлтый, пропускаем легковую справа. |
| [3/15](https://pdd.ru/tickets/3/questions/15) | М У — М | Влево | Т-образный узел. Пути только поперёк. На левом повороте уступаем трамваю А слева. Легковая слева и трамвай Б справа в очередь перед игроком не входят. |
| [27/13](https://pdd.ru/tickets/27/questions/13) | · · · · | — | В игре вагон идёт справа поперёк узла при смене жеста. На рисунке пути справа уходят вдаль. В заезде сохранена ось движения вагона. Поворачиваем по жесту. |
| [34/13](https://pdd.ru/tickets/34/questions/13) | · · · · | — | Попутные с веткой вправо. Регулировщик разрешает вагону только прямо. Едем прямо. |
| [6/13](https://pdd.ru/tickets/6/questions/13) | · · · · | — | Попутные с веткой вправо. Зелёный, вагону разрешено прямо. Поворачиваем налево с путей за ним. |
| [13/13](https://pdd.ru/tickets/13/questions/13) | · · · · | — | Попутные с веткой вправо. Зелёный, Т-сигнал закрывает правый поворот вагона. Едем прямо. |
| [8/8](https://pdd.ru/tickets/8/questions/8) | · · · · | — | Пути прямо, в заезде свободны. По 5.15.1 поворачиваем из левой полосы. |
| [28/15](https://pdd.ru/tickets/28/questions/15) | М М У У | Вправо | Перед разворотом уступаем грузовику справа. |
| [25/15](https://pdd.ru/tickets/25/questions/15) | М М У У | Вправо | Перед левым поворотом уступаем легковой справа. Автобус напротив и мотоцикл слева на второстепенной. |
| [1/5](https://pdd.ru/tickets/1/questions/5) | У М — М | Поперёк | При повороте налево уступаем перед 1.13. |
| [38/13](https://pdd.ru/tickets/38/questions/13) | М У У М | Влево | Зелёный. При левом повороте пропускаем ДПС и встречную. |
| [18/13](https://pdd.ru/tickets/18/questions/13) | У М М У | Напротив и справа | Зелёный. Поворачиваем направо первыми. |
| [5/11](https://pdd.ru/tickets/5/questions/11) | П У П У | Прямо | Завершаем обгон с запасом. Сохраняем треугольный знак на главной. |

Для тренировок `main` используем М У М У, для `stop` — С М У М. Положение знаков из редактора сохраняем. У `car` и 18/14 дороги равнозначны. В 29/12 расстояние до железнодорожного переезда измеряется отдельно от трамвайной сети.

### Как добавить перекрёсток

1. Сверь рисунок и условие билета. Отметь существующие подъезды по порядку от игрока, справа, напротив и слева. Для отсутствующего выезда прямо используй `noAhead`, для отсутствующего выезда направо — `tee`.
2. Задай путь отдельно от движения трамвая. В маршрутах `tracks: 'across'` означает поперечные пути, `'straight'` — продольные, `'branch'` — продольные с правой ветвью. Поле `tram` описывает участников. Проверь все четыре рельса на стыках с дорогами, включая пустые пути.
3. Определи два подъезда главной по рисунку. Проверь вид от каждого водителя. На 8.13 его подъезд всегда снизу, толстая линия соединяет одну и ту же пару дорог. Из салона чужой знак может быть виден с оборота или с ребра. Сверь очередь проезда отдельно с учётом светофора и регулировщика.
4. После изменения описаний выполни `node tools/pdd-series.mjs --write`, затем `node tools/pdd-series.mjs` и `node tools/pdd-regression.mjs`. Сравни вопрос, вид из салона, подъезд и разбор для обоих стартов на обычном и низком качестве по [критериям приёмки](../specs/README.md#ожившие-билеты-пдд).
