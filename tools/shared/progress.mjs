// Progress for every long-running Fibre tool, one way (Guy, Dec 21: "do this
// always, for all our tools"). A tool calls progress(text) as it goes:
// - in a terminal, the text updates one line in place;
// - under `npm run` (tools/deployment/run-with-progress.mjs), it becomes the
//   wrapper's `{"progress": …}` protocol, shown in place with elapsed time;
// - into a file or a pipe (tee, a log), it is an ordinary line, so logs stay
//   readable.
// done() clears the in-place line before the tool prints its result.
const CLEAR_LINE = "\r\u001b[2K";

export function createProgress({ stream = process.stdout, errorStream = process.stderr, environment = process.env } = {}) {
  const inPlace = stream.isTTY === true;
  const wrapped = !inPlace && environment.FIBRE_PROGRESS_PROTOCOL === "1";
  let shown = false;
  const fit = (text) => {
    const width = Number.isSafeInteger(stream.columns) && stream.columns > 1 ? stream.columns - 1 : null;
    const glyphs = [...text];
    return width !== null && glyphs.length > width ? `${glyphs.slice(0, width - 1).join("")}…` : text;
  };
  return Object.freeze({
    update(text) {
      const line = String(text).replace(/\s+/gu, " ").trim();
      if (inPlace) { stream.write(`${CLEAR_LINE}${fit(line)}`); shown = true; }
      else if (wrapped) stream.write(`${JSON.stringify({ progress: line })}\n`);
      else errorStream.write(`${line}\n`);
    },
    // A line that stays (a finished step), without breaking the in-place one.
    note(text) {
      if (inPlace && shown) stream.write(CLEAR_LINE);
      shown = false;
      (inPlace || wrapped ? stream : errorStream).write(`${text}\n`);
    },
    done() {
      if (inPlace && shown) stream.write(CLEAR_LINE);
      shown = false;
    },
  });
}
