import runpy
from datetime import date
from pathlib import Path

compare = runpy.run_path(str(Path(__file__).with_name('search-periods.py')))['compare']
end = date(2026, 12, 24)
samples = [('2026-10-29', 50, 1), ('2026-10-30', 10, 1), ('2026-11-26', 10, 3),
           ('2026-11-27', 15, 3), ('2026-12-24', 5, 7), ('2026-12-25', 10, 3)]
rows = [dict(engine='google', date=d, query='парковка', region='ru', device='mobile',
             page='/play/', impressions=i, clicks=1, position=p) for d, i, p in samples]
result = compare(rows, end)
segment, = result['segments']
assert segment['current'] == dict(impressions=20, clicks=2, ctr_pct=10, position=4)
assert segment['previous'] == dict(impressions=20, clicks=2, ctr_pct=10, position=2)
assert result['top5'][0]['position'] == 4 and segment['topic'] == 'парковка'

for n in range(7):
    rows.append(dict(rows[-1], engine='yandex', date=str(end), query=f'билет {n}', impressions=n+30, position=15))
rows.append(dict(rows[-1], query='по зеркалам пдд', impressions=100, position=15.001))
result = compare(rows, end)
assert [i['impressions'] for i in result['top5']] == [36, 35, 34, 33, 32]
assert result['segments'][-1]['topic'] == 'бренд' and result['segments'][-1]['previous'] is None
print('OK 28 + 28 дней, границы 4–15, CTR, средняя позиция, приоритет бренда и выбор пяти запросов')
