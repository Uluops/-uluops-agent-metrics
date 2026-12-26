/**
 * Where a prompt's tags are read from (tracker 104a3407).
 *
 * `[agent:]`, `[run:]` and `[target:]` are read from ONE line: the first non-blank line
 * of the task text. Everything after it is the caller's data. It can quote a tag (an
 * argument value, a pasted finding, another agent's report) without declaring anything.
 * Until 0.15.0 the whole prompt was searched, so a quoted tag counted.
 *
 * The first line, not only a run of tags at its start: hand-written prompts put the tags
 * after a sentence ("Review the spec. [run:…] [target:…]"). Census 2026-12-26, all
 * retained transcripts: of 2,498 Agent calls, none had a tag that was only on a later line.
 *
 * Claude Code's Workflow tool wraps a subagent's prompt, so there the task text does not
 * start at the first character. It sends either one message (the computed task under a
 * one-line header) or two (the user's request, relayed, then the computed task). The
 * headers are undocumented Claude Code text, seen in 2.1.316 and 2.1.354. If a later
 * version rewords them, Workflow agents lose their tags (no `run_id`), and
 * `reconcile --run` reports the shortfall.
 */

/** Starts the message that carries a Workflow script's task text, indented below it. */
export const WORKFLOW_TASK_HEADER = '[Workflow harness — computed task]';

/** Starts the message that relays the user's request, before the computed task. */
export const WORKFLOW_REQUEST_HEADER = '[Workflow harness — user request]';

/** The one line of `prompt` whose tags count, or '' when there is none. */
export function tagLine(prompt: string): string {
  const lines = prompt.split(/[\r\n\u2028\u2029]+/);
  if (lines[0]?.startsWith(WORKFLOW_TASK_HEADER)) lines.shift();
  return lines.find(line => line.trim() !== '') ?? '';
}
