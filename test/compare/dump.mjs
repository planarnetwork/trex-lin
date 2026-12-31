// Writes what the original prepares and plans over a feed, in the form dump.lin writes what the
// port does.
//
//   node dump.mjs <path to trex-planner/dist/esm/index.js> <gtfs.zip> [yyyymmdd] > original.txt
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { QUERIES } from "./queries.mjs";

const [library, feed, given = "20270112"] = process.argv.slice(2);
const index = resolve(library);
const {
  loadGtfs, prepare, Trex, JourneyFactory, DepartAfterQuery, RangeQuery, MultipleCriteriaFilter
} = await import(pathToFileURL(index).href);

const date = new Date(`${given.slice(0, 4)}-${given.slice(4, 6)}-${given.slice(6, 8)}T00:00:00`);
const gtfs = await loadGtfs(createReadStream(feed));
const worker = pathToFileURL(resolve(index, "../trex/worker.js"));
const data = await prepare(gtfs, date, { threads: 8, createWorker: () => new Worker(worker) });

const MODULUS = 1000000007;
const hash = values => {
  let h = 0;

  for (const value of values) {
    h = (h * 31 + value + 200000) % MODULUS;
  }

  return h;
};

const out = [];
const { timetable, overlays, rank } = data;
const codes = Array.from({ length: gtfs.stopTable.size }, (_, s) => gtfs.stopTable.nameOf(s));

out.push(`stations ${timetable.stations} trips ${timetable.trips} lines ${timetable.lines} events ${timetable.events}`);
out.push(`codes ${codes.join(",")}`);

for (const column of [
  "lineTrip", "eventStation", "eventArrival", "eventDeparture", "eventFlags", "walkFrom", "walkTo", "walkDuration",
  "walkLast"
]) {
  out.push(`${column} ${hash(timetable[column])}`);
}

out.push(`cell ${hash(overlays.cell)}`);
out.push(`rank ${hash(rank)}`);

for (const [level, { start, target, positionBits }] of overlays.byLevel.entries()) {
  const mask = (1 << positionBits) - 1;
  const pairs = Array.from(target).flatMap(t => [t >>> positionBits, t & mask]);

  out.push(`level ${level} transfers ${target.length} ${hash(start)} ${hash(pairs)}`);
}

const planner = new Trex(data);
const factory = new JourneyFactory(data);
const filters = [new MultipleCriteriaFilter()];
const departAfter = new DepartAfterQuery(planner, factory);
const filtered = new DepartAfterQuery(planner, factory, filters);
const range = new RangeQuery(planner, factory);
const filteredRange = new RangeQuery(planner, factory, filters);

const time = value => value >= 2147483647 ? "-" : String(value);

function write(journeys) {
  for (const j of journeys) {
    out.push(`J ${j.origin} ${j.destination} ${j.departureTime} ${j.arrivalTime}`);

    for (const leg of j.legs) {
      if (leg.trip === undefined) {
        out.push(`T ${leg.origin} ${leg.destination} ${leg.duration} ${time(leg.startTime)} ${time(leg.endTime)}`);
      }
      else {
        const stops = leg.stopTimes
          .map(s => `${s.stop}:${s.arrivalTime}:${s.departureTime}:${s.pickUp ? 1 : 0}${s.dropOff ? 1 : 0}`);

        out.push(`R ${leg.origin} ${leg.destination} ${leg.trip.tripId} ${stops.join(" ")}`);
      }
    }
  }
}

function at(origins, destinations, departure) {
  out.push(`D ${origins.join()} ${destinations.join()} ${departure}`);
  write(departAfter.plan(origins, destinations, date, departure));
  out.push("F");
  write(filtered.plan(origins, destinations, date, departure));
}

function between(origins, destinations, from, to) {
  out.push(`G ${origins.join()} ${destinations.join()} ${from} ${to}`);
  write(range.plan(origins, destinations, date, from, to));
  out.push("F");
  write(filteredRange.plan(origins, destinations, date, from, to));
}

for (const [origins, destinations] of QUERIES) {
  for (const departure of [0, 18000, 36000, 63000, 82800]) {
    at(origins, destinations, departure);
  }

  between(origins, destinations, 0, 86399);
}

// stations as often as trains call at them
const calls = gtfs.callStations.flatMap(stations => [...stations]);
let state = 20261231;
const next = below => {
  state = (state * 48271) % 2147483647;

  return state % below;
};
const busy = () => gtfs.stopTable.nameOf(calls[next(calls.length)]);

for (let q = 0; q < 3000; q++) {
  const origin = busy();
  const destination = busy();

  at([origin], [destination], 60 * next(24 * 60));
}

for (let q = 0; q < 500; q++) {
  const origin = busy();
  const destination = busy();
  const from = 60 * next(22 * 60);

  between([origin], [destination], from, from + 60 * next(180));
}

process.stdout.write(`${out.join("\n")}\n`);
