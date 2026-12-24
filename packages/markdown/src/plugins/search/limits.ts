/**
 * The most matching notes one vault search reports. Past it the search stops
 * and says so, so a query that matches every note stays bounded. Shared by
 * the host search and the query block's status text, so it lives apart from
 * the RPC protocol, which the webview does not load.
 */
export const SEARCH_RESULT_LIMIT = 1000;

/**
 * The most notes one vault search skips for running past the evaluation
 * deadline. Each skip costs the whole deadline and a fresh worker, so a query
 * that is slow on every note would otherwise search the vault for hours; past
 * the limit the search stops and says so.
 */
export const SEARCH_SKIP_LIMIT = 10;

/**
 * Safety limits on rows, far past what anyone reads: one note's, and all the
 * notes' of one search, which travel in one message. A result says how many
 * of its rows were left out.
 */
export const NOTE_ROW_LIMIT = 1000;
export const SEARCH_ROW_LIMIT = 10_000;

/**
 * The most characters of a row or a property value: only a regular expression
 * that matches across many lines, or an enormous value, reaches it.
 */
export const ROW_TEXT_LIMIT = 10_000;
