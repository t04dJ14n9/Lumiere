import { functionTable } from "./functions";
import { bool, list, str, type RuntimeVal } from "./values";

type Fields = ReadonlyMap<string, RuntimeVal>;

export const OBJECT_FUNCTIONS = functionTable<Fields>({
  keys: { run: (fields) => list([...fields.keys()].map(str)) },
  values: { run: (fields) => list([...fields.values()]) },
  isEmpty: { run: (fields) => bool(fields.size === 0) },
});
