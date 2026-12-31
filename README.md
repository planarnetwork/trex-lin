T-REX
=====

Implementation of T-REX (Transfer-Ranked EXploration) in [Lin](https://github.com/Lin-Language/Lin),
a port of [trex](https://github.com/planarnetwork/trex), from the paper by Sauer, Steil and Witt:
[T-REX: Fast and Dynamic Journey Planning for Continental-Scale Public Transit Networks](https://arxiv.org/abs/2605.18778)
(ESA 2026). It is an independent implementation written from the paper, with no code from the authors'
C++ project.

Additional features not in the paper implementation:
 - Calendars are checked to ensure services are running on the planned date, with the trains of the day
   before which are still running after midnight
 - The origin and destination may be [sets of stations](#sets-of-stations)
 - Interchange time at each station is applied
 - Pickup / set down marker of stop times are obeyed
 - Footpaths from `transfers.txt` can be used, including ones which lead on from each other
 - Journeys are planned between stations, and the platforms are retained for display
 - A vehicle that carries on as another service is planned as one trip rather than a change
 - Range queries, and multi-criteria journey filtering
 - Preparation on threads, which can be saved and loaded

## Usage

Needs Lin 2.3.0 or later. It will work with any well formed GTFS data set.

Reading the feed is [gtfs-lin](https://github.com/planarnetwork/gtfs-lin)'s job, and it is the only
dependency. Name this package in the `dependencies` of your `lin-package.json` and run
`scripts/packages.sh install`.

The examples follow on from one another, and their output is over the GB rail feed of 17 December
2026.

### Preparation

T-REX does most of its work before the first query, for one date. The examples below are each given
the preparation by `withPreparation`:

```lin
import { Date } from "std/datetime"
import { print } from "std/io"
import { GtfsData, loadGtfs } from "./lin_modules/trex-lin/src/gtfs/gtfs-loader"
import { TrexData, prepare } from "./lin_modules/trex-lin/src/trex/preparation"

val date: Date = { "year": 2027, "month": 1, "day": 12 }

val withPreparation = (use: (GtfsData, TrexData) => Null): Null =>
  val gtfs = loadGtfs("gtfs.zip")
  // or toGtfsData(feed) if you already have a feed from gtfs-lin
  if gtfs is Error then
    return print(gtfs["message"])

  val data = prepare(gtfs, date, { "threads": 8 })
  if data is Error then
    return print(data["message"])

  use(gtfs, data)
```

`prepare` returns the preparation or an `Error`. The options are `threads` (1), `levels` (5),
`imbalance` (25) and `previousDay` (true).

What it returns is `frozen`: threads share it without a copy,
writing to it fails, and it is never freed. The feed given to `prepare` is part of it, so is frozen
too. A program that prepares a new date each day grows by a preparation each time.

The slow part can be kept and put back together with the same feed later:

```lin
import { readFileBytes, writeFileBytes } from "std/fs"
import { loadPreparation, savePreparation } from "./lin_modules/trex-lin/src/trex/preparation"

val keep = (gtfs: GtfsData, data: TrexData): Null =>
  val bytes = savePreparation(data)
  if !(bytes is Error) then
    writeFileBytes("2027-01-12.trex", bytes)

  val saved = readFileBytes("2027-01-12.trex")
  if !(saved is Error) then
    val loaded = loadPreparation(gtfs, saved)

withPreparation(keep)
```

### Depart After Query

Find the results that depart after a specific time

```lin
import { for } from "std/iter"
import { journeyToString } from "./lin_modules/trex-lin/src/journey/journey"
import { journeyFactory } from "./lin_modules/trex-lin/src/journey/journey-factory"
import { departAfterQuery, plan } from "./lin_modules/trex-lin/src/query/depart-after-query"
import { multipleCriteriaFilter } from "./lin_modules/trex-lin/src/query/multiple-criteria-filter"
import { trex } from "./lin_modules/trex-lin/src/query/trex"

val departures = (gtfs: GtfsData, data: TrexData): Null =>
  val query = departAfterQuery(trex(data), journeyFactory(data), [multipleCriteriaFilter()])
  val results = query.plan(["TBW"], ["NRW"], date, 9 * 3600)

  if results is Error then
    print(results["message"])
  else
    results.for(journey => print(journeyToString(journey)))

withPreparation(departures)
// 09:11:00, 12:47:00, TBW-CHX-LST-NRW
```

The results are the journeys no other beats on both arrival time and number of trains, so there may
be an earlier arrival with more changes beside a later one with fewer. The multiple criteria filter
is optional here. It compares legs, and a footpath is a leg, so it can remove a journey with fewer
trains and more walking.

### Range Query

Find every journey setting off within a window of time, the whole day unless one is given

```lin
import { rangeQuery, plan } from "./lin_modules/trex-lin/src/query/range-query"

val morning = (gtfs: GtfsData, data: TrexData): Null =>
  val window = rangeQuery(trex(data), journeyFactory(data))
  val journeys = window.plan(["TBW"], ["NRW"], date, 9 * 3600, 11 * 3600)

  if !(journeys is Error) then
    journeys.for(journey => print(journeyToString(journey)))

withPreparation(morning)
// 09:19:00, 12:47:00, TBW-LBG-LST-NRW
// 10:09:00, 13:18:00, TBW-LBG-SRA-NRW
// 10:19:00, 13:46:00, TBW-LBG-LST-NRW
```

A journey walked all the way can set off at any time, so a range query does not list it.

### Threads

A `trex(data)` holds the working memory of its queries, so each thread makes its own. The preparation
is shared:

```lin
import { frozen, parallel } from "std/async"
import { map } from "std/iter"

val shared: Date = frozen({ "year": 2027, "month": 1, "day": 12 })

val answer = (data: TrexData, origin: String, destination: String): String[] =>
  val query = departAfterQuery(trex(data), journeyFactory(data))
  val journeys = query.plan([origin], [destination], shared, 9 * 3600)
  return if journeys is Error then [journeys["message"]] else journeys.map(journeyToString)

val both = (gtfs: GtfsData, data: TrexData): Null =>
  parallel([() => answer(data, "TBW", "NRW"), () => answer(data, "NRW", "TBW")])
    .for(lines => print(lines))

withPreparation(both)
// ["09:11:00, 12:47:00, TBW-CHX-LST-NRW"]
// ["09:00:00, 12:09:00, NRW-SRA-LBG-TBW"]
```

`src/index.lin` exports the same names from one place.

### Sets of stations

Either query answers a set of origins and destinations with the best journeys from any of the one to any of
the other, each naming the stations it uses. A journey does not walk from one origin to another or from
one destination to another, a train which calls at several origins is boarded at the last, and a station
in both sets is not a destination. The order the stations are listed in makes no difference. For the best
journeys to each of several stations, plan once for each and join the results.

### Journeys

Journeys are in the form
[connection-scan-algorithm-lin](https://github.com/planarnetwork/connection-scan-algorithm-lin)
returns them: an origin, destination, departure and arrival time, and legs which are either trains
(`trip` and `stopTimes`) or footpaths (`duration`).

### Dates

A preparation is for one date, and a query for any other returns an `Error`:

```
Prepared for 20270112, not 20270113: prepare that date to plan on it
```

It holds:

 - every trip whose service runs on that date, including the hours of it after midnight
 - every trip of the day before which is still running after midnight, on the clock of the date, so
   00:10 is `600`

It does not hold the trips of the following day: a journey late in the evening does not carry on to
the next morning's trains. Set `previousDay` to false to leave out yesterday's trips.

## How it works

The timetable is grouped into lines, the transfers worth making are found as in
[Trip-Based routing](https://arxiv.org/abs/1504.07149), the stations are partitioned into 32 nested
cells, and each transfer is ranked by the lowest level of cell it is not needed to cross. A query
follows only highly ranked transfers far from its origin and destination. The original's
[README](https://github.com/planarnetwork/trex#how-it-works) describes the steps, and how stations and
footpaths are read, all of which is the same here.

## Differences from the original

- A class is a record and functions that take it first: `query.plan(...)`.
- A failure is an `Error` value where the original throws.
- The date of a query is a `std/datetime` date.
- Threads are `std/async`'s: there is no worker module and no `createWorker`.
- A preparation is frozen, so it cannot be written to and is never freed.
- Where walks all the way to two destinations take as long, the one given does not depend on the order
  the stations are listed in.
- `loadPreparation` returns an `Error` for bytes that are not a preparation of the feed.
- A saved preparation is not interchangeable with the original's.
- `loadGtfs` takes a path, the bytes of a zip or a stream of them.
- There is no CommonJS or ES module build, and nothing that is specific to Node.

## Performance

GB rail feed of 17 December 2026, 2027-01-12, on an AMD Ryzen Threadripper 9980X restricted to eight
logical processors, with a load average of 3 to 9 from other work. Lin 2.3.0 and Node 26.15.1, run in
turn, the best of three runs. The queries are those of `test/queries.lin`.

| | Lin | TypeScript (Node) |
|---|---|---|
| Loading the feed | 0.74 s | 2.4 s |
| Preparing, 8 threads | 2.7 s | 2.9 s |
| Preparing, 1 thread | 17 s | 19 s |
| Saved preparation | 16 MB | 16 MB |
| Loading a saved preparation | 0.08 s | 0.15 s |
| Depart after query | 0.14 ms | 0.22 ms |
| Range query over the day | 1.8 ms | 2.2 ms |
| Peak memory, preparing on 8 threads | 550 MB | 860 MB |
| Peak memory, preparing on 1 thread | 440 MB | 690 MB |

The times of preparing and of range queries vary by up to 40% between runs on a machine that is busy,
and on 8 threads the two ranges overlap.

## Contributing

Issues and PRs are very welcome. To get the project set up run:

```
git clone git@github.com:planarnetwork/trex-lin
scripts/packages.sh install
lin test src
```

`lin build test/performance.lin -o performance && ./performance gtfs.zip` times the preparation and
queries, and `test/compare/` compares every journey with the original's.

## License

This software is licensed under [GNU GPLv3](https://www.gnu.org/licenses/gpl-3.0.en.html).
