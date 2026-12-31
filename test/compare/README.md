Comparison with trex
====================

`dump.lin` and `dump.mjs` prepare and plan over the same feed, with the port and with the original,
and write what they find in one form: a summary of the preparation (the stations in order, a hash of
each column of the timetable, of the cells and of the ranks, and the number and hashes of the transfers
of each level), then every journey, leg, stop and time.

The queries are the 24 of `test/performance.ts` in the original, each departing at 00:00, 05:00,
10:00, 17:30 and 23:00 and over the whole day, then 3,000 depart after queries and 500 range queries
between stations drawn as often as trains call at them. Each is asked with and without the multiple
criteria filter.

```
git clone https://github.com/planarnetwork/trex && (cd trex && npm install && npm run build)
node dump.mjs trex/dist/esm/index.js gtfs.zip 20270112 > original.txt
lin build dump.lin -o dump && ./dump gtfs.zip 20270112 > port.txt
cmp original.txt port.txt
```

The original has to answer sets of stations as places, as the port does, which it does from
[planarnetwork/trex#1](https://github.com/planarnetwork/trex/pull/1).

Result against trex 0.1.0 over the GB rail feed of 17 December 2026: the two files are identical for each of 12, 16 and
17 January 2027.

| | 12 January | 16 January | 17 January |
|---|---|---|---|
| depart after queries | 3,120 | 3,120 | 3,120 |
| range queries | 524 | 524 | 524 |
| journeys | 13,699 | 12,713 | 10,754 |
| train legs | 31,551 | 32,983 | 28,245 |
| footpaths | 9,925 | 9,798 | 9,278 |

`performance.mjs` times the original as `../performance.lin` times the port:

```
node performance.mjs trex/dist/esm/index.js gtfs.zip 8
```
