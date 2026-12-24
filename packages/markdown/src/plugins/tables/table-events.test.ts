import test from "node:test";
import assert from "node:assert/strict";
import { bindTableEvents } from "./table-events";

function fixture() {
  const root = new EventTarget() as HTMLElement;
  const scroll = { clientHeight: 100 } as HTMLElement;
  const left: number[] = [];
  const pressed: Event[] = [];
  bindTableEvents({
    grid: { root, scroll, outer: { dom: new EventTarget() } },
    signal: new AbortController().signal,
    selected: { pointerDown: (event: Event) => pressed.push(event) },
    keyboard: { leave: (direction: number) => left.push(direction) },
  } as unknown as Parameters<typeof bindTableEvents>[0]);
  const press = (button: number) => {
    const event = Object.assign(
      new Event("pointerdown", { cancelable: true }),
      { button, isPrimary: true, offsetY: 10 },
    );
    root.dispatchEvent(event);
    return event;
  };
  return { press, left, pressed };
}

test("a press on the empty space beside a table puts the caret after it", () => {
  const { press, left, pressed } = fixture();
  assert.equal(press(0).defaultPrevented, true);
  assert.deepEqual(left, [1]);
  assert.equal(pressed.length, 0);
  assert.equal(press(2).defaultPrevented, false);
  assert.deepEqual(left, [1]);
});
