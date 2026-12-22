WITH raw AS (
    SELECT user_id, session_id, toUnixTimestamp(timestamp) AS sec, event_name, toString(props) AS p
    FROM analytics.events
    WHERE site_id = 3
      AND timestamp >= toDateTime(concat({date_from:String}, ' 00:00:00'), 'Europe/Moscow')
      AND timestamp < addDays(toDateTime(concat({date_to:String}, ' 00:00:00'), 'Europe/Moscow'), 1)
      AND event_name IN ('app_open', 'level_start', 'level_win', 'premium_menu_open',
          'premium_prompt_view', 'premium_prompt_click', 'premium_prompt_dismiss',
          'paywall_view', 'paywall_close', 'purchase_start', 'purchase_restore', 'purchase_ok')
),
fields AS (
    SELECT user_id, session_id, sec, event_name,
           CASE WHEN event_name = 'app_open' THEN JSONExtractString(p, 'build') END AS version,
           CASE WHEN event_name = 'app_open' THEN JSONExtractRaw(p, 'mob') END AS mobile,
           JSONExtractString(p, 'prompt') AS prompt,
           JSONExtractString(p, 'via') AS via,
           JSONExtractString(p, 'reason') AS reason,
           JSONExtractInt(p, 'li') AS li,
           JSONExtractInt(p, 'milestone') AS milestone,
           JSONExtractInt(p, 'free_next') AS free_next,
           JSONExtractRaw(p, 'replay') AS replay,
           JSONExtractInt(p, 'demo') AS demo
    FROM raw
),
steps AS (
    SELECT *,
           CASE WHEN event_name = 'level_win' AND milestone = 1 THEN 'menu_first'
                WHEN event_name = 'level_win' AND milestone = 5 THEN 'result_five'
                WHEN event_name = 'level_win' AND milestone = 10 THEN 'result_ten'
                WHEN prompt IN ('menu_first', 'result_five', 'result_ten') THEN prompt
                WHEN via IN ('play', 'pick', 'next', 'practice', 'login', 'train', 'digit', 'path', 'learn', 'settings') THEN via
                ELSE 'other' END AS entry_point,
           event_name = 'level_win' AND li BETWEEN 1 AND 10 AND demo = 0 AND milestone IN (1,5,10) AS reached,
           event_name = 'level_start' AND li BETWEEN 1 AND 10 AS free_start,
           min(version) OVER visit AS min_build,
           max(version) OVER visit AS max_build,
           min(mobile) OVER visit AS min_mob,
           max(mobile) OVER visit AS max_mob,
           sum(CASE WHEN event_name = 'level_start' THEN 1 ELSE 0 END) OVER moment AS starts,
           sum(CASE WHEN event_name = 'paywall_view' THEN 1 ELSE 0 END) OVER moment AS views
    FROM fields
    WINDOW visit AS (PARTITION BY user_id, session_id),
           moment AS (PARTITION BY user_id, session_id, sec)
),
journey AS (
    SELECT *,
           CASE WHEN min_build <> max_build THEN 'mixed'
                ELSE coalesce(nullif(min_build, ''), 'unknown') END AS cohort,
           CASE WHEN min_mob <> max_mob THEN 'mixed'
                WHEN min_mob = '1' THEN 'mobile'
                WHEN min_mob = '0' THEN 'desktop'
                ELSE 'unknown' END AS platform,
           min(CASE WHEN event_name = 'level_start' THEN sec END) OVER ahead AS next_start,
           min(CASE WHEN free_start THEN sec END) OVER ahead AS next_free,
           min(CASE WHEN free_start AND replay = '0' THEN sec END) OVER ahead AS next_new,
           min(CASE WHEN free_start AND replay = '1' THEN sec END) OVER ahead AS next_repeat,
           min(CASE WHEN starts > 1 THEN sec END) OVER ahead AS next_tie,
           max(CASE WHEN free_start THEN sec END) OVER visit AS last_free,
           max(CASE WHEN event_name = 'paywall_view' THEN sec ELSE 0 END) OVER earlier AS prior_view,
           max(CASE WHEN event_name = 'paywall_view' THEN sec ELSE 0 END) OVER same_entry AS prior_same,
           max(CASE WHEN event_name IN ('app_open', 'paywall_close', 'level_start', 'premium_prompt_click', 'purchase_start')
                    THEN sec ELSE 0 END) OVER history AS boundary
    FROM steps
    WINDOW visit AS (PARTITION BY user_id, session_id),
           ahead AS (PARTITION BY user_id, session_id ORDER BY sec RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING),
           earlier AS (PARTITION BY user_id, session_id ORDER BY sec RANGE BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
           same_entry AS (PARTITION BY user_id, session_id, entry_point, li ORDER BY sec RANGE BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
           history AS (PARTITION BY user_id, session_id ORDER BY sec RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
),
outcomes AS (
    SELECT user_id, session_id, cohort, platform, entry_point,
           CASE WHEN reached THEN 'milestone' ELSE event_name END AS signal,
           CASE WHEN reached AND free_next = 1 AND milestone IN (1,5) THEN 'eligible'
                WHEN event_name = 'paywall_close' AND reason = 'close' THEN 'close_button'
                WHEN event_name = 'paywall_close' AND reason IN ('esc', 'free', 'back') THEN concat('close_', reason)
                ELSE '' END AS detail,
           CASE WHEN reached AND (milestone = 10 OR free_next = 1) THEN
                    CASE WHEN next_start = sec OR next_start = next_tie THEN 'next_ambiguous'
                         WHEN next_start = next_repeat THEN 'next_replay'
                         WHEN next_start = next_new THEN 'next_free'
                         WHEN next_start = next_free THEN 'next_ambiguous'
                         ELSE '' END
                WHEN event_name = 'paywall_close' AND last_free > sec THEN 'return_free'
                WHEN event_name = 'paywall_close' AND last_free = sec THEN 'return_ambiguous'
                WHEN event_name = 'paywall_view' AND (views > 1 OR
                     (prior_same > 0 AND prior_same = prior_view AND (boundary = sec OR boundary = prior_view)))
                    THEN 'repeat_ambiguous'
                WHEN event_name = 'paywall_view' AND prior_same = prior_view AND prior_view > boundary THEN 'repeat_suspect'
                ELSE '' END AS outcome
    FROM journey
    WHERE event_name NOT IN ('level_win', 'level_start') OR reached
),
measures AS (
    SELECT user_id, session_id,
           CASE WHEN by_device = 1 THEN cohort ELSE '*' END AS build,
           CASE WHEN by_device = 1 THEN platform ELSE '*' END AS device,
           CASE WHEN by_origin = 1 THEN entry_point ELSE '*' END AS origin,
           CASE phase WHEN 0 THEN signal WHEN 1 THEN detail ELSE outcome END AS metric
    FROM outcomes
    CROSS JOIN (SELECT 0 AS by_device UNION ALL SELECT 1) AS segments
    CROSS JOIN (SELECT 0 AS by_origin UNION ALL SELECT 1) AS sources
    CROSS JOIN (SELECT 0 AS phase UNION ALL SELECT 1 UNION ALL SELECT 2) AS stages
)
SELECT build, device, origin, metric, count(*) AS events,
       count(DISTINCT session_id) AS sessions, count(DISTINCT user_id) AS users
FROM measures
WHERE metric <> ''
GROUP BY build, device, origin, metric
ORDER BY build, device, origin, metric
FORMAT JSONEachRow
