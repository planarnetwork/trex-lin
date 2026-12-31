// Times the original as ../performance.lin times the port.
//
//   node performance.mjs <path to trex-planner/dist/esm/index.js> <gtfs.zip> [threads] [yyyymmdd]
import { createReadStream, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { QUERIES } from "./queries.mjs";

const [library, feed, threads = "8", given = "20270112"] = process.argv.slice(2);
const index = resolve(library);
const {
  loadGtfs, prepare, savePreparation, loadPreparation, Trex, JourneyFactory, DepartAfterQuery, RangeQuery
} = await import(pathToFileURL(index).href);

const peakMemory = () => readFileSync("/proc/self/status", "utf8").split("\n").find(line => line.startsWith("VmHWM"));
const elapsed = start => Math.round(performance.now() - start);
const date = new Date(Math.floor(given / 10000), Math.floor(given / 100) % 100 - 1, given % 100);

let start = performance.now();
const gtfs = await loadGtfs(createReadStream(feed));
console.log(`load: ${elapsed(start)}ms`);

const worker = pathToFileURL(resolve(index, "../trex/worker.js"));
const options = Number(threads) > 1 ? { threads: Number(threads), createWorker: () => new Worker(worker) } : {};

start = performance.now();
const data = await prepare(gtfs, date, options);
console.log(`prepare, ${threads} threads: ${elapsed(start)}ms`);
console.log(`Peak memory after preparing: ${peakMemory()}`);

start = performance.now();
const bytes = savePreparation(data);
console.log(`save: ${elapsed(start)}ms, ${bytes.byteLength} bytes`);

start = performance.now();
loadPreparation(gtfs, bytes);
console.log(`load preparation: ${elapsed(start)}ms`);

const planner = new Trex(data);
const factory = new JourneyFactory(data);
const departAfter = new DepartAfterQuery(planner, factory);
const range = new RangeQuery(planner, factory);
const REPEATS = 20;

// the quickest of five rounds, in milliseconds a query
function time(name, plan) {
  let best = Infinity;
  let journeys = 0;

  for (let round = 0; round < 5; round++) {
    const started = performance.now();

    for (let i = 0; i < REPEATS; i++) {
      journeys = 0;

      for (const [origins, destinations] of QUERIES) {
        journeys += plan(origins, destinations).length;
      }
    }

    best = Math.min(best, performance.now() - started);
  }

  const each = (best / (REPEATS * QUERIES.length)).toFixed(3);
  console.log(`${name}: ${each}ms a query, ${journeys} journeys from ${QUERIES.length} queries`);
}

time("depart after", (origins, destinations) => departAfter.plan(origins, destinations, date, 36000));
time("range", (origins, destinations) => range.plan(origins, destinations, date));
console.log(`Peak memory: ${peakMemory()}`);
