WITH source_events AS (
    SELECT user_id, session_id, timestamp, event_name,
           JSONExtractString(toString(props), 'entry_source') AS engine,
           JSONExtractString(toString(props), 'entry_page') AS page,
           event_name = 'app_open' AND JSONExtractInt(toString(props), 'first_open') = 1 AS first_open
    FROM analytics.events
    WHERE site_id = 3
      AND timestamp >= toDateTime(concat({date_from:String}, ' 00:00:00'), 'Europe/Moscow')
      AND timestamp < addDays(toDateTime(concat({date_to:String}, ' 00:00:00'), 'Europe/Moscow'), 1)
      AND event_name IN ('search_entry', 'app_open', 'first_move', 'purchase_ok')
),
visits AS (
    SELECT user_id, session_id, engine, page,
           minIf(timestamp, event_name = 'search_entry' OR (page = '/play/' AND first_open)) AS entered,
           minIf(timestamp, first_open) AS opened,
           minIf(timestamp, event_name = 'first_move') AS moved,
           minIf(timestamp, event_name = 'purchase_ok') AS paid
    FROM source_events
    WHERE engine IN ('google', 'yandex') AND page != ''
    GROUP BY user_id, session_id, engine, page
)
SELECT engine, page,
       countIf(entered > 0) AS entries,
       countIf(entered > 0 AND opened >= entered) AS game_opens,
       countIf(entered > 0 AND opened >= entered AND moved >= opened) AS first_moves,
       countIf(entered > 0 AND opened >= entered AND moved >= opened AND paid > moved) AS paid_after_move,
       countIf(paid > 0) AS all_paid_visits,
       countIf(entered = 0 AND opened > 0) AS opens_without_entry
FROM visits
GROUP BY engine, page
ORDER BY engine, page
FORMAT JSONEachRow
