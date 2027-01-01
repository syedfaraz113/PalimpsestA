const { opening, view, decide } = require("../dist/folio");
const { revision } = require("../dist/evidence");
const { deepStrictEqual } = require("assert");
const input = JSON.parse(require("fs").readFileSync(process.argv[2])),
  events = input.events || input;
const at = Number(process.argv[3] ?? events.length);
if (!Number.isInteger(at) || at < 0 || at > events.length)
  throw Error("Unknown decision");
let state = opening();
for (const e of events.slice(0, at)) {
  try {
    if (
      e.version !== state.version + 1 ||
      e.folio !== events[0].folio ||
      e.key !== e.command.key ||
      e.revision !== revision
    )
      throw Error("Order, identity or catalogue mismatch");
    state = decide(state, e.command, e.actor);
    deepStrictEqual(state, e.snapshot);
    deepStrictEqual(
      JSON.parse(JSON.stringify(view(state, e.folio))),
      e.response,
    );
  } catch (err) {
    throw Error("First divergence at " + e.version + ": " + err.message);
  }
}
console.log(JSON.stringify(view(state, events[0]?.folio), null, 2));
