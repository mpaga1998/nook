/**
 * Cuts finished days out of a trip's JSON while the model is still writing
 * it, so each day can be shown as soon as it is complete.
 *
 * The answer looks like {"title":…, "days":[{…},{…}], "tips":[…]}. The only
 * objects directly inside a top-level array are the days.
 */
export function createDayStream() {
  let text = '';
  let at = 0;
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  let start = -1;
  let dayStart = -1;
  let firstDay = -1;

  function parse(json: string): Record<string, unknown> {
    try {
      const value: unknown = JSON.parse(json);
      return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  return {
    /** Feed the next piece; returns the days it completed. A day that isn't valid JSON comes back as {}. */
    push(delta: string): unknown[] {
      text += delta;
      const days: unknown[] = [];
      for (; at < text.length; at++) {
        const c = text[at];
        if (escaped) { escaped = false; continue; }
        if (inString) {
          if (c === '\\') escaped = true;
          else if (c === '"') inString = false;
          continue;
        }
        // Skip a code fence or a preamble.
        if (open.length === 0 && c !== '{') continue;
        if (c === '"') inString = true;
        else if (c === '{' || c === '[') {
          if (open.length === 0) start = at;
          if (c === '{' && open.length === 2 && open[1] === '[') {
            dayStart = at;
            if (firstDay === -1) firstDay = at;
          }
          open.push(c);
        } else if (c === '}' || c === ']') {
          open.pop();
          if (c === '}' && open.length === 2 && dayStart !== -1) {
            days.push(parse(text.slice(dayStart, at + 1)));
            dayStart = -1;
          }
        }
      }
      return days;
    },
    /** What came before the first day: the title and the summary. */
    head(): Record<string, unknown> {
      return firstDay === -1 ? this.whole() : parse(`${text.slice(start, firstDay)}]}`);
    },
    /** The full answer, or {} if it was cut off. */
    whole(): Record<string, unknown> {
      return start === -1 ? {} : parse(text.slice(start, text.lastIndexOf('}') + 1));
    },
  };
}
