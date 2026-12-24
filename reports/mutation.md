# Мутационное тестирование расчётного ядра
Прогон: 2026-12-22 21:54 UTC
Область: `tools/mutation-zone.json`. Убивают `tools/units.js` и `@domain`-сценарии.
**Убито 625 из 1482 — 42.2 %** (порог 40.0 %)
Эквивалентных, не в счёт: 5
| Функция | Выжило |
|---|---|
| `violationsTick` | 195 |
| `stepCar` | 83 |
| `cornerArc` | 74 |
| `trafBlock` | 74 |
| `cityRoute` | 48 |
| `clearances` | 46 |
| `ringArc` | 42 |
| `trafConflict` | 34 |
| `trafficGap` | 24 |
| `trafLight` | 21 |
| `trafPath` | 19 |
| `polyMTV` | 18 |
| `goalPoseOk` | 18 |
| `groundH` | 17 |
| `edgeRun` | 17 |
| `satMTV` | 15 |
| `blindZone` | 12 |
| `citySnap` | 10 |
| `trafPose` | 9 |
| `ackermann` | 8 |
| `TRAF` | 8 |
| `trafKey` | 7 |
| `carExtent` | 6 |
| `obsShape` | 6 |
| `castMin` | 6 |
| `carLift` | 5 |
| `lightPhase` | 5 |
| `rayOBB` | 5 |
| `cityPathNodes` | 4 |
| `TRAF_SPACING` | 4 |
| `trafSpeed` | 3 |
| `YIELD_TCA` | 3 |
| `laneOffset` | 2 |
| `GAP_AHEAD` | 2 |
| `roadHW` | 1 |
| `ROUTE_STEP` | 1 |
| `LANE_SHIFT` | 1 |
| `STOP_V` | 1 |
| `examPenalty` | 1 |
| `shadowPoly` | 1 |
| `levelLocked` | 1 |
## Выжившие
- **groundH** · index.html:1121 · число 0 → 1 · `groundH|число 0 → 1|f29e4733`
- **groundH** · index.html:1123 · * → / · `groundH|* → /|43c5f42b#2`
- **groundH** · index.html:1126 · < → <= · `groundH|< → <=|b4be828d`
- **groundH** · index.html:1126 · число 6 → 7 · `groundH|число 6 → 7|b4be828d`
- **groundH** · index.html:1126 · || → && · `groundH||| → &&|b4be828d`
- **groundH** · index.html:1126 · > → >= · `groundH|> → >=|b4be828d`
- **groundH** · index.html:1126 · число 6 → 7 · `groundH|число 6 → 7|b4be828d#2`
- **groundH** · index.html:1126 · убран Math.abs · `groundH|убран Math.abs|b4be828d`
- **groundH** · index.html:1126 · * → / · `groundH|* → /|b4be828d`
- **groundH** · index.html:1126 · * → / · `groundH|* → /|b4be828d#2`
- **groundH** · index.html:1126 · > → >= · `groundH|> → >=|b4be828d#2`
- **groundH** · index.html:1126 · число 6 → 7 · `groundH|число 6 → 7|b4be828d#3`
- **groundH** · index.html:1127 · === → !== · `groundH|=== → !==|11cb2541`
- **groundH** · index.html:1127 · * → / · `groundH|* → /|11cb2541`
- **groundH** · index.html:1127 · min → max · `groundH|min → max|11cb2541`
- **groundH** · index.html:1127 · max → min · `groundH|max → min|11cb2541`
- **groundH** · index.html:1127 · число 0 → 1 · `groundH|число 0 → 1|11cb2541`
- **carLift** · index.html:1157 · число 0 → 1 · `carLift|число 0 → 1|4d23a056`
- **carLift** · index.html:1158 · + → - · `carLift|+ → -|e6b045c0`
- **carLift** · index.html:1158 · * → / · `carLift|* → /|e6b045c0`
- **carLift** · index.html:1158 · * → / · `carLift|* → /|e6b045c0#2`
- **carLift** · index.html:1158 · * → / · `carLift|* → /|e6b045c0#3`
- **ackermann** · index.html:2190 · убран Math.abs · `ackermann|убран Math.abs|cf58aadf`
- **ackermann** · index.html:2190 · < → <= · `ackermann|< → <=|cf58aadf`
- **ackermann** · index.html:2190 · число 4 → 5 · `ackermann|число 4 → 5|cf58aadf`
- **ackermann** · index.html:2190 · число 0 → 1 · `ackermann|число 0 → 1|cf58aadf`
- **ackermann** · index.html:2190 · число 0 → 1 · `ackermann|число 0 → 1|cf58aadf#2`
- **ackermann** · index.html:2191 · / → * · `ackermann|/ → *|ac2f0db2#2`
- **ackermann** · index.html:2191 · число 2 → 3 · `ackermann|число 2 → 3|ac2f0db2`
- **ackermann** · index.html:2192 · / → * · `ackermann|/ → *|f40f84b8#2`
- **roadHW** · index.html:3857 · число 1 → 0 · `roadHW|число 1 → 0|d430bd8f`
- **ROUTE_STEP** · index.html:5051 · число 2.0 → 3 · `ROUTE_STEP|число 2.0 → 3|18bf5964`
- **LANE_SHIFT** · index.html:5052 · число 26 → 27 · `LANE_SHIFT|число 26 → 27|cff03092`
- **citySnap** · index.html:5064 · > → >= · `citySnap|> → >=|72c71778`
- **citySnap** · index.html:5064 · число 1 → 0 · `citySnap|число 1 → 0|72c71778`
- **citySnap** · index.html:5067 · число 5.5 → 6.5 · `citySnap|число 5.5 → 6.5|812f1bd6`
- **citySnap** · index.html:5067 · число 0.8 → 1.8 · `citySnap|число 0.8 → 1.8|812f1bd6`
- **citySnap** · index.html:5068 · * → / · `citySnap|* → /|9ae08c16`
- **citySnap** · index.html:5068 · * → / · `citySnap|* → /|9ae08c16#2`
- **citySnap** · index.html:5068 · число 0 → 1 · `citySnap|число 0 → 1|9ae08c16`
- **citySnap** · index.html:5072 · < → <= · `citySnap|< → <=|c2c82177`
- **citySnap** · index.html:5072 · число 6 → 7 · `citySnap|число 6 → 7|c2c82177`
- **citySnap** · index.html:5075 · < → <= · `citySnap|< → <=|4849c5e7`
- **laneOffset** · index.html:5087 · * → / · `laneOffset|* → /|b86a905e`
- **laneOffset** · index.html:5087 · число 0.5 → 1.5 · `laneOffset|число 0.5 → 1.5|b86a905e`
- **cityPathNodes** · index.html:5098 · < → <= · `cityPathNodes|< → <=|8f88c82f`
- **cityPathNodes** · index.html:5103 · >= → > · `cityPathNodes|>= → >|6f1156fd`
- **cityPathNodes** · index.html:5108 · < → <= · `cityPathNodes|< → <=|510e1fed`
- **cityPathNodes** · index.html:5109 · || → && · `cityPathNodes||| → &&|deaf0f5c`
- **ringArc** · index.html:5123 · число 2 → 3 · `ringArc|число 2 → 3|4b24cec7`
- **ringArc** · index.html:5123 · число 3.5 → 4.5 · `ringArc|число 3.5 → 4.5|4b24cec7`
- **ringArc** · index.html:5126 · убран Math.abs · `ringArc|убран Math.abs|c5692fba`
- **ringArc** · index.html:5126 · > → >= · `ringArc|> → >=|c5692fba`
- **ringArc** · index.html:5126 · число 0.5 → 1.5 · `ringArc|число 0.5 → 1.5|c5692fba`
- **ringArc** · index.html:5126 · убран Math.abs · `ringArc|убран Math.abs|c5692fba#2`
- **ringArc** · index.html:5126 · > → >= · `ringArc|> → >=|c5692fba#2`
- **ringArc** · index.html:5126 · число 0.5 → 1.5 · `ringArc|число 0.5 → 1.5|c5692fba#2`
- **ringArc** · index.html:5127 · <= → < · `ringArc|<= → <|013e951b`
- **ringArc** · index.html:5127 · число 0.05 → 1.05 · `ringArc|число 0.05 → 1.05|013e951b`
- **ringArc** · index.html:5127 · > → >= · `ringArc|> → >=|013e951b`
- **ringArc** · index.html:5128 · min → max · `ringArc|min → max|3e097f3c`
- **ringArc** · index.html:5128 · число 6 → 7 · `ringArc|число 6 → 7|3e097f3c`
- **ringArc** · index.html:5128 · / → * · `ringArc|/ → *|3e097f3c`
- **ringArc** · index.html:5128 · * → / · `ringArc|* → /|3e097f3c`
- **ringArc** · index.html:5128 · число 0.4 → 1.4 · `ringArc|число 0.4 → 1.4|3e097f3c`
- **ringArc** · index.html:5131 · число 1 → 0 · `ringArc|число 1 → 0|ead38b0f`
- **ringArc** · index.html:5131 · <= → < · `ringArc|<= → <|ead38b0f`
- **ringArc** · index.html:5131 · число 8 → 9 · `ringArc|число 8 → 9|ead38b0f`
- **ringArc** · index.html:5131 · число 9 → 10 · `ringArc|число 9 → 10|ead38b0f`
- **ringArc** · index.html:5133 · число 3 → 4 · `ringArc|число 3 → 4|77bfbadc`
- **ringArc** · index.html:5135 · число 0.45 → 1.45 · `ringArc|число 0.45 → 1.45|fbabed17`
- **ringArc** · index.html:5136 · !== → === · `ringArc|!== → ===|7650c3ad`
- **ringArc** · index.html:5136 · / → * · `ringArc|/ → *|7650c3ad`
- **ringArc** · index.html:5136 · / → * · `ringArc|/ → *|7650c3ad#2`
- **ringArc** · index.html:5137 · * → / · `ringArc|* → /|faf41145`
- **ringArc** · index.html:5137 · * → / · `ringArc|* → /|faf41145#2`
- **ringArc** · index.html:5137 · * → / · `ringArc|* → /|faf41145#3`
- **ringArc** · index.html:5137 · * → / · `ringArc|* → /|faf41145#4`
- **ringArc** · index.html:5143 · число 2 → 3 · `ringArc|число 2 → 3|c85645ff`
- **ringArc** · index.html:5143 · число 5 → 6 · `ringArc|число 5 → 6|c85645ff`
- **ringArc** · index.html:5144 · число 1 → 0 · `ringArc|число 1 → 0|ccfe5ca0`
- **ringArc** · index.html:5144 · число 0 → 1 · `ringArc|число 0 → 1|ccfe5ca0`
- **ringArc** · index.html:5144 · <= → < · `ringArc|<= → <|ccfe5ca0`
- **ringArc** · index.html:5146 · число 0.45 → 1.45 · `ringArc|число 0.45 → 1.45|ef3480e9`
- **ringArc** · index.html:5147 · !== → === · `ringArc|!== → ===|485fe56d`
- **ringArc** · index.html:5147 · / → * · `ringArc|/ → *|485fe56d`
- **ringArc** · index.html:5147 · / → * · `ringArc|/ → *|485fe56d#2`
- **ringArc** · index.html:5148 · * → / · `ringArc|* → /|ce788650`
- **ringArc** · index.html:5148 · * → / · `ringArc|* → /|ce788650#2`
- **ringArc** · index.html:5148 · * → / · `ringArc|* → /|ce788650#3`
- **ringArc** · index.html:5148 · * → / · `ringArc|* → /|ce788650#4`
- **cornerArc** · index.html:5160 · !== → === · `cornerArc|!== → ===|22b6d176`
- **cornerArc** · index.html:5160 · && → || · `cornerArc|&& → |||22b6d176`
- **cornerArc** · index.html:5160 · !== → === · `cornerArc|!== → ===|22b6d176#2`
- **cornerArc** · index.html:5162 · убран Math.abs · `cornerArc|убран Math.abs|f40add72`
- **cornerArc** · index.html:5162 · > → >= · `cornerArc|> → >=|f40add72`
- **cornerArc** · index.html:5162 · число 120 → 121 · `cornerArc|число 120 → 121|f40add72`
- **cornerArc** · index.html:5163 · число 0.9 → 1.9 · `cornerArc|число 0.9 → 1.9|9398c8dc`
- **cornerArc** · index.html:5163 · * → / · `cornerArc|* → /|9398c8dc`
- **cornerArc** · index.html:5163 · число 4 → 5 · `cornerArc|число 4 → 5|9398c8dc`
- **cornerArc** · index.html:5163 · число 7 → 8 · `cornerArc|число 7 → 8|9398c8dc`
- **cornerArc** · index.html:5164 · * → / · `cornerArc|* → /|3c539284`
- **cornerArc** · index.html:5164 · * → / · `cornerArc|* → /|3c539284#2`
- **cornerArc** · index.html:5164 · * → / · `cornerArc|* → /|3c539284#3`
- **cornerArc** · index.html:5164 · * → / · `cornerArc|* → /|3c539284#4`
- **cornerArc** · index.html:5165 · число 1 → 0 · `cornerArc|число 1 → 0|57c01c14`
- **cornerArc** · index.html:5165 · <= → < · `cornerArc|<= → <|57c01c14`
- **cornerArc** · index.html:5165 · число 14 → 15 · `cornerArc|число 14 → 15|57c01c14`
- **cornerArc** · index.html:5165 · / → * · `cornerArc|/ → *|57c01c14`
- **cornerArc** · index.html:5165 · число 15 → 16 · `cornerArc|число 15 → 16|57c01c14`
- **cornerArc** · index.html:5165 · число 1 → 0 · `cornerArc|число 1 → 0|57c01c14#2`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#2`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#3`
- **cornerArc** · index.html:5166 · число 3 → 4 · `cornerArc|число 3 → 4|989eb35e`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#4`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#5`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#6`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#7`
- **cornerArc** · index.html:5166 · число 3 → 4 · `cornerArc|число 3 → 4|989eb35e#2`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#8`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#9`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#10`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#11`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#12`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#13`
- **cornerArc** · index.html:5166 · * → / · `cornerArc|* → /|989eb35e#14`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#2`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#3`
- **cornerArc** · index.html:5167 · число 3 → 4 · `cornerArc|число 3 → 4|a54ac033`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#4`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#5`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#6`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#7`
- **cornerArc** · index.html:5167 · число 3 → 4 · `cornerArc|число 3 → 4|a54ac033#2`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#8`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#9`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#10`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#11`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#12`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#13`
- **cornerArc** · index.html:5167 · * → / · `cornerArc|* → /|a54ac033#14`
- **cornerArc** · index.html:5170 · * → / · `cornerArc|* → /|a212b698`
- **cornerArc** · index.html:5170 · * → / · `cornerArc|* → /|a212b698#2`
- **cornerArc** · index.html:5171 · убран Math.abs · `cornerArc|убран Math.abs|af4afb62`
- **cornerArc** · index.html:5171 · < → <= · `cornerArc|< → <=|af4afb62`
- **cornerArc** · index.html:5173 · / → * · `cornerArc|/ → *|87605975`
- **cornerArc** · index.html:5174 · * → / · `cornerArc|* → /|7d97173a`
- **cornerArc** · index.html:5174 · * → / · `cornerArc|* → /|7d97173a#2`

…и ещё 707. Разбирают по функциям: `--only <имя>`.