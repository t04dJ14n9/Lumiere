/** `react/jsx-runtime` for `loadHook`: elements as plain objects a test can search. */
export interface FakeElement {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

const jsx = (type: unknown, props: FakeElement["props"]): FakeElement => ({
  type,
  props,
});

export const fakeJsx = { jsx, jsxs: jsx, Fragment: "fragment" };

/** The first element of `type` in a rendered tree. */
export function findElement(
  tree: unknown,
  type: unknown,
): FakeElement | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findElement(child, type);
      if (found) {
        return found;
      }
    }
    return undefined;
  }
  if (typeof tree !== "object" || tree === null || !("props" in tree)) {
    return undefined;
  }
  const element = tree as FakeElement;
  return element.type === type
    ? element
    : findElement(element.props.children, type);
}
