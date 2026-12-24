import json
from pathlib import Path

from chdb import session

query = Path(__file__).with_name('search-funnel.sql').read_text()
query = query.replace('{date_from:String}', "'2026-12-01'").replace('{date_to:String}', "'2026-12-28'")
rows = []


def visit(name, events, page='/metodika/', engine='google', date='2026-12-01', site=3):
    for second, event in enumerate(events):
        props = {'entry_page': page, 'entry_source': engine}
        if event == 'app_open':
            props['first_open'] = 1
        rows.append(json.dumps(dict(site_id=site, session_id=name, user_id=name, event_name=event,
                                    timestamp=f'{date} 12:00:{second:02d}', props=props)))


path = ['search_entry', 'app_open', 'first_move', 'purchase_ok']
visit('reader', ['search_entry'])
visit('repeat', path + path)
visit('stopped', path[:2] + ['level_start', 'pdd_drive_start'])
visit('buyer', path[:2] + ['purchase_ok', 'first_move'])
visit('unknown', path[1:])
visit('direct', path[1:], page='/play/', engine='yandex', date='2026-12-28')
visit('previous', path, date='2026-11-30')
visit('future', path, date='2026-12-29')
visit('campaign', path, engine='campaign')
visit('other', path, site=2)

with session.Session() as db:
    db.query('CREATE DATABASE analytics')
    db.query('CREATE TABLE analytics.events(site_id UInt32, session_id String, user_id String, '
             'timestamp DateTime, event_name String, props JSON) ENGINE=Memory')
    db.query('INSERT INTO analytics.events FORMAT JSONEachRow\n' + '\n'.join(rows))
    results = [json.loads(row) for row in str(db.query(query)).splitlines()]

assert [(row['engine'], row['page']) for row in results] == [('google', '/metodika/'), ('yandex', '/play/')]
columns = ['entries', 'game_opens', 'first_moves', 'paid_after_move', 'all_paid_visits', 'opens_without_entry']
assert [[int(row[k]) for k in columns] for row in results] == [[4, 3, 2, 1, 3, 1], [1, 1, 1, 1, 1, 0]], results
print('OK ClickHouse', results)
