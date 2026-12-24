/** The elements the date popups are made of. */
export function make(
  page: Document,
  tag: string,
  className: string,
): HTMLElement {
  const element = page.createElement(tag);
  element.className = className;
  return element;
}

export function button(
  page: Document,
  className: string,
  press: () => void,
): HTMLButtonElement {
  const element = make(page, "button", className) as HTMLButtonElement;
  element.type = "button";
  element.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    press();
  });
  return element;
}
