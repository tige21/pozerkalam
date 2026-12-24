WITH raw AS (
    SELECT user_id, session_id, toUnixTimestamp(timestamp) AS sec, event_name, toString(props) AS p
    FROM analytics.events
    WHERE site_id = 3
      AND timestamp >= toDateTime(concat({date_from:String}, ' 00:00:00'), 'Europe/Moscow')
      AND timestamp < addDays(toDateTime(concat({date_to:String}, ' 00:00:00'), 'Europe/Moscow'), 1)
      AND event_name IN ('app_open', 'level_start', 'level_win', 'premium_menu_open',
          'pdd_view', 'pdd_locked', 'pdd_choice', 'pdd_skip', 'pdd_ticket', 'pdd_preview', 'pdd_drive_open', 'pdd_drive_start',
          'pdd_open', 'pdd_attempt', 'pdd_answer', 'pdd_complete', 'pdd_practice', 'pdd_return',
          'premium_prompt_view', 'premium_prompt_click', 'premium_prompt_dismiss',
          'paywall_view', 'paywall_close', 'purchase_start', 'purchase_restore', 'purchase_ok')
),
fields AS (
    SELECT user_id, session_id, sec, event_name,
           CASE WHEN event_name = 'app_open' THEN JSONExtractString(p, 'build') END AS version,
           CASE WHEN event_name = 'app_open' THEN JSONExtractRaw(p, 'mob') END AS mobile,
           JSONExtractString(p, 'prompt') AS prompt,
           JSONExtractString(p, 'via') AS via,
           JSONExtractString(p, 'topic') AS topic,
           JSONExtractString(p, 'trial') AS trial,
           JSONExtractString(p, 'offer') AS offer,
           JSONExtractString(p, 'id') AS question_id,
           JSONExtractString(p, 'mode') AS question_mode,
           JSONExtractInt(p, 'first') AS first_choice,
           JSONExtractInt(p, 'correct') AS choice_correct,
           JSONExtractRaw(p, 'repeat') AS attempt_repeat,
           JSONExtractInt(p, 'solo') AS solo,
           JSONExtractString(p, 'entry') AS topic_entry,
           JSONExtractString(p, 'stage') AS topic_stage,
           JSONExtractString(p, 'pedal') AS topic_pedal,
           JSONExtractString(p, 'outcome') AS topic_outcome,
           JSONExtractString(p, 'pdd_source') AS topic_source,
           JSONExtractInt(p, 'returning') AS topic_returning,
           JSONExtractInt(p, 'independent') AS independent_answer,
           JSONExtractString(p, 'answer') AS topic_answer,
           JSONExtractRaw(p, 'access') AS topic_access,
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
                WHEN via = 'pdd' OR (li = 31 AND event_name = 'level_start' AND topic_source IN ('card','result')) THEN 'pdd'
                WHEN via IN ('play', 'pick', 'next', 'practice', 'login', 'train', 'digit', 'path', 'learn', 'settings') THEN via
                ELSE 'other' END AS entry_point,
           topic_outcome IN ('safe','zone','rail') AS drive_success,
           via = 'pdd' AND topic = 'series' AND trial IN ('priority', 'classic') AS series,
           via = 'pdd' AND (event_name IN ('pdd_ticket','pdd_preview','pdd_answer','pdd_complete','pdd_practice')
              OR topic_stage IN ('a','b') OR topic IN ('card','result') OR topic_entry IN ('card','result')) AS bonus,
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
           min(CASE WHEN series AND event_name = 'pdd_open' AND topic_returning = 0 AND topic_access = '0' THEN sec END)
             OVER (PARTITION BY user_id, session_id, trial, offer) AS first_free_open,
           max(CASE WHEN series AND event_name = 'pdd_drive_start' AND topic_stage = 'series' THEN sec END)
             OVER (PARTITION BY user_id, session_id, trial, offer, question_id) AS last_ticket_pedal,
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
           same_entry AS (PARTITION BY user_id, session_id, entry_point, li,
                          CASE WHEN series THEN question_id ELSE '' END ORDER BY sec RANGE BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
           history AS (PARTITION BY user_id, session_id ORDER BY sec RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
),
outcomes AS (
    SELECT user_id, session_id, cohort, platform, entry_point,
           CASE WHEN series THEN concat('pdd/', trial) WHEN bonus THEN 'pdd/bonus' ELSE '' END AS pdd_group,
           CASE WHEN series THEN question_id ELSE '' END AS pdd_id,
           CASE WHEN series AND offer IN ('ticket','generic') THEN offer ELSE '' END AS pdd_offer,
           CASE WHEN series AND event_name IN ('pdd_drive_open','pdd_drive_start','pdd_attempt') THEN 'drive'
                WHEN series AND question_mode IN ('drive','theory') THEN question_mode ELSE '' END AS pdd_mode,
           CASE WHEN reached THEN 'milestone'
                WHEN event_name = 'level_start' AND entry_point = 'pdd' THEN 'pdd_start'
                ELSE event_name END AS signal,
           CASE WHEN reached AND free_next = 1 AND milestone IN (1,5) THEN 'eligible'
                WHEN series AND event_name = 'pdd_open' AND topic_returning = 0 AND topic_access = '0' THEN 'pdd_first_free'
                WHEN series AND event_name = 'purchase_ok' AND first_free_open > 0 AND sec > first_free_open THEN 'pdd_first_paid'
                WHEN series AND event_name = 'pdd_open' AND topic_returning = 1 THEN 'pdd_reopen'
                WHEN series AND event_name = 'pdd_choice' AND first_choice = 1 THEN 'pdd_choice_first'
                WHEN series AND event_name = 'pdd_attempt' AND attempt_repeat = '0' THEN 'pdd_attempt_first'
                WHEN series AND event_name = 'pdd_attempt' AND attempt_repeat = '1' AND solo = 1 THEN 'pdd_solo_repeat'
                WHEN event_name = 'pdd_preview' AND topic_outcome IN ('complete','skipped','fallback') THEN concat('pdd_preview_',topic_outcome)
                WHEN event_name = 'pdd_drive_open' AND topic_stage = 'a' THEN 'pdd_open_a'
                WHEN event_name = 'pdd_drive_start' AND topic_stage = 'a' THEN 'pdd_start_a'
                WHEN event_name = 'pdd_practice' AND topic_entry IN ('card','result') THEN concat('pdd_',topic_entry)
                WHEN event_name = 'pdd_answer' AND topic_returning = 1 AND independent_answer = 1 THEN 'pdd_independent'
                WHEN event_name = 'pdd_complete' AND topic_access = '0' THEN 'pdd_complete_locked'
                WHEN event_name = 'paywall_close' AND reason = 'close' THEN 'close_button'
                WHEN event_name = 'paywall_close' AND reason IN ('esc', 'free', 'back') THEN concat('close_', reason)
                ELSE '' END AS detail,
           CASE WHEN reached AND (milestone = 10 OR free_next = 1) THEN
                    CASE WHEN next_start = sec OR next_start = next_tie THEN 'next_ambiguous'
                         WHEN next_start = next_repeat THEN 'next_replay'
                         WHEN next_start = next_new THEN 'next_free'
                         WHEN next_start = next_free THEN 'next_ambiguous'
                         ELSE '' END
                WHEN series AND event_name = 'purchase_ok' AND first_free_open > 0 AND sec > first_free_open
                     AND question_mode = 'drive' AND question_id <> '' AND last_ticket_pedal > sec THEN 'pdd_first_paid_drive'
                WHEN series AND event_name = 'pdd_choice' AND first_choice = 1 AND choice_correct = 1 THEN 'pdd_choice_first_right'
                WHEN series AND event_name = 'pdd_attempt' AND attempt_repeat = '0' AND drive_success THEN 'pdd_attempt_first_safe'
                WHEN series AND event_name = 'pdd_attempt' AND attempt_repeat = '1' AND solo = 1 AND drive_success THEN 'pdd_solo_repeat_safe'
                WHEN event_name = 'pdd_answer' AND topic_returning = 1 AND independent_answer = 1 AND topic_answer = 'right' THEN 'pdd_independent_right'
                WHEN event_name = 'pdd_drive_start' AND topic_stage = 'a' AND topic_pedal = 'brake' THEN 'pdd_brake_first'
                WHEN event_name = 'pdd_practice' AND topic_entry = 'result' AND topic_access = '0' THEN 'pdd_result_locked'
                WHEN event_name = 'paywall_close' AND last_free > sec THEN 'return_free'
                WHEN event_name = 'paywall_close' AND last_free = sec THEN 'return_ambiguous'
                WHEN event_name = 'paywall_view' AND (views > 1 OR
                     (prior_same > 0 AND prior_same = prior_view AND (boundary = sec OR boundary = prior_view)))
                    THEN 'repeat_ambiguous'
                WHEN event_name = 'paywall_view' AND prior_same = prior_view AND prior_view > boundary THEN 'repeat_suspect'
                ELSE '' END AS outcome
    FROM journey
    WHERE event_name NOT IN ('level_win', 'level_start') OR reached
       OR (event_name = 'level_start' AND li = 31 AND topic_source IN ('card','result'))
),
measures AS (
    SELECT user_id, session_id,
           CASE WHEN by_device = 1 THEN cohort ELSE '*' END AS build,
           CASE WHEN by_device = 1 THEN platform ELSE '*' END AS device,
           CASE by_origin WHEN 0 THEN '*' WHEN 1 THEN entry_point WHEN 2 THEN pdd_group
                WHEN 3 THEN concat(concat(pdd_group, '/'), pdd_mode)
                WHEN 4 THEN concat(concat(pdd_group, '/'), pdd_id)
                WHEN 5 THEN concat(concat(pdd_group, '/'), pdd_offer) END AS origin,
           CASE phase WHEN 0 THEN signal WHEN 1 THEN detail ELSE outcome END AS metric
    FROM outcomes
    CROSS JOIN (SELECT 0 AS by_device UNION ALL SELECT 1) AS segments
    CROSS JOIN (SELECT 0 AS by_origin UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) AS sources
    CROSS JOIN (SELECT 0 AS phase UNION ALL SELECT 1 UNION ALL SELECT 2) AS stages
    WHERE by_origin < 2 OR (by_origin = 2 AND pdd_group <> '')
       OR (by_origin = 3 AND pdd_mode <> '') OR (by_origin = 4 AND pdd_id <> '')
       OR (by_origin = 5 AND pdd_offer <> '')
)
SELECT build, device, origin, metric, count(*) AS events,
       count(DISTINCT session_id) AS sessions, count(DISTINCT user_id) AS users
FROM measures
WHERE metric <> ''
GROUP BY build, device, origin, metric
ORDER BY build, device, origin, metric
FORMAT JSONEachRow
