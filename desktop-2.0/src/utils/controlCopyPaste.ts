/** Helpers for the Control-C/V to Cmd-C/V bridge inside text inputs. */

export function isEditableElement(
  element: Element | null,
): element is HTMLInputElement | HTMLTextAreaElement {
  if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly;
  if (!(element instanceof HTMLInputElement)) return false;
  return !element.disabled && !element.readOnly && element.type !== "password";
}

export function selectedTextFor(element: Element | null): string {
  if (isEditableElement(element)) {
    const start = element.selectionStart ?? 0;
    const end = element.selectionEnd ?? 0;
    return start === end ? "" : element.value.slice(start, end);
  }
  return window.getSelection()?.toString() ?? "";
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
}

export function insertTextIntoInput(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const start = element.selectionStart ?? element.value.length;
  const end = element.selectionEnd ?? element.value.length;
  const next = `${element.value.slice(0, start)}${text}${element.value.slice(end)}`;
  setNativeValue(element, next);
  const cursor = start + text.length;
  element.setSelectionRange(cursor, cursor);
  element.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      cancelable: true,
      data: text,
      inputType: "insertText",
    }),
  );
}
