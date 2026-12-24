import argparse
import csv
import json
import math
import re
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path


def topic(query):
    if re.search(r'по\s*зеркалам|pozerkalam', query):
        return 'бренд'
    if re.search('пдд|билет|светофор|перекр[её]ст', query):
        return 'ПДД'
    if re.search('парков|припарков|гараж|карман', query):
        return 'парковка'
    return 'прочие'


def metrics(rows):
    if not rows:
        return None
    impressions = sum(i for i, _, _ in rows)
    clicks = sum(c for _, c, _ in rows)
    position = sum(i * p for i, _, p in rows) / impressions
    return dict(impressions=impressions, clicks=clicks, ctr_pct=round(100 * clicks / impressions, 3),
                position=position)


def compare(records, end):
    groups = defaultdict(lambda: [[], []])
    queries = defaultdict(list)
    for line, row in enumerate(records, 2):
        days = (end - date.fromisoformat(row['date'])).days
        if not 0 <= days < 56:
            continue
        engine = row['engine'].strip().lower()
        query = ' '.join(row['query'].lower().split())
        i, c, p = int(row['impressions']), int(row['clicks']), float(row['position'])
        if engine not in {'google', 'yandex'} or not query or not 0 <= c <= i or not math.isfinite(p) or (i and p <= 0):
            raise ValueError(f'Некорректная строка {line}')
        if not i:
            continue
        key = (engine, topic(query), query, row['region'], row['device'], row['page'])
        groups[key][days // 28].append((i, c, p))
        if days < 28:
            queries[engine, query].append((i, c, p))
    candidates = []
    for (engine, query), rows in queries.items():
        stats = metrics(rows)
        if 4 <= stats['position'] <= 15:
            candidates.append(dict(engine=engine, query=query, **stats))
    fields = ['engine', 'topic', 'query', 'region', 'device', 'page']
    return {
        'current': [str(end - timedelta(days=27)), str(end)],
        'previous': [str(end - timedelta(days=55)), str(end - timedelta(days=28))],
        'top5': sorted(candidates, key=lambda a: (-a['impressions'], a['engine'], a['query']))[:5],
        'segments': [{**dict(zip(fields, key)), 'current': metrics(cur), 'previous': metrics(prev)}
                     for key, (cur, prev) in sorted(groups.items())],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Сравнить два периода по 28 дней из одной таблицы запросов')
    parser.add_argument('csv', type=Path)
    parser.add_argument('--end', required=True, type=date.fromisoformat, help='Последний полный день обоих отчётов, ГГГГ-ММ-ДД')
    args = parser.parse_args()
    with args.csv.open(encoding='utf-8-sig', newline='') as source:
        report = compare(csv.DictReader(source), args.end)
    if not report['segments']:
        parser.error('Нет строк с показами за выбранные периоды')
    print(json.dumps(report, ensure_ascii=False, indent=2))
