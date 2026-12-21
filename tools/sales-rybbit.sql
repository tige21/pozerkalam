SELECT
    3 AS site,
    {date_from:String} AS date_from,
    {date_to:String} AS date_to,
    accurateCast(countIf(event_name = 'paywall_view'), 'UInt32') AS paywall_view,
    accurateCast(uniqExactIf(user_id, event_name = 'paywall_view'), 'UInt32') AS paywall_users,
    accurateCast(countIf(event_name = 'purchase_start'), 'UInt32') AS purchase_start,
    accurateCast(uniqExactIf(user_id, event_name = 'purchase_start'), 'UInt32') AS start_users,
    accurateCast(countIf(event_name = 'purchase_restore'), 'UInt32') AS purchase_restore,
    accurateCast(countIf(event_name = 'purchase_ok'), 'UInt32') AS purchase_ok
FROM analytics.events
WHERE site_id = 3
  AND timestamp >= toDateTime(concat({date_from:String}, ' 00:00:00'), 'Europe/Moscow')
  AND timestamp < addDays(toDateTime(concat({date_to:String}, ' 00:00:00'), 'Europe/Moscow'), 1)
  AND event_name IN ('paywall_view', 'purchase_start', 'purchase_restore', 'purchase_ok')
FORMAT JSONEachRow
