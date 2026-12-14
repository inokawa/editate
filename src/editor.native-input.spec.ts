/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { createPlainEditor } from "./presets/index.js";

const stubGetTargetRanges = () => {
  (window.InputEvent.prototype as any).getTargetRanges = () => [];
};

let container: HTMLDivElement;

beforeEach(() => {
  stubGetTargetRanges();
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  container.remove();
});

const renderText = (element: HTMLElement, text: string) => {
  element.textContent = "";
  for (const line of text.split("\n")) {
    const row = document.createElement("div");
    if (line) {
      row.textContent = line;
    } else {
      row.appendChild(document.createElement("br"));
    }
    element.appendChild(row);
  }
};

const init = (initialText: string) => {
  let text = initialText;
  renderText(container, text);

  const editor = createPlainEditor({
    text,
    onChange: (value) => {
      text = value;
      renderText(container, text);
    },
  });
  const dispose = editor.input(container);
  container.dispatchEvent(new FocusEvent("focus"));

  return { editor, element: container, getText: () => text, dispose };
};

const createBeforeInput = (
  inputType: string,
  data: string | null,
  node: Node,
  startOffset: number,
  endOffset: number,
) => {
  const event = new InputEvent("beforeinput", {
    inputType,
    data,
    bubbles: true,
    cancelable: true,
  });
  (event as any).getTargetRanges = () => [
    {
      startContainer: node,
      startOffset,
      endContainer: node,
      endOffset,
      collapsed: startOffset === endOffset,
    },
  ];
  return event;
};

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

it("reconciles unclassified beforeinput (empty inputType, null data) insertion on input", async () => {
  const { editor, element, getText, dispose } = init("Testing testing ");
  const textNode = element.childNodes[0]!.firstChild as Text;

  const beforeEvent = createBeforeInput("", null, textNode, 16, 16);
  element.dispatchEvent(beforeEvent);
  expect(beforeEvent.defaultPrevented).toBe(false);

  // Browser performs native DOM insertion (e.g. iOS WebKit Dictation)
  textNode.data = "Testing testing test";
  element.dispatchEvent(
    new InputEvent("input", { inputType: "", data: null, bubbles: true }),
  );
  await nextTask();

  expect(getText()).toBe("Testing testing test");
  expect(editor.selection).toEqual([20, 20]);

  dispose();
});

it("reconciles unclassified beforeinput replacement and advances selection to end of replacement", async () => {
  const { editor, element, getText, dispose } = init(
    "oh this is a test. I'm test after",
  );
  const textNode = element.childNodes[0]!.firstChild as Text;

  const beforeEvent = createBeforeInput("", null, textNode, 0, 28);
  element.dispatchEvent(beforeEvent);
  expect(beforeEvent.defaultPrevented).toBe(false);

  textNode.data = "oh thisafter";
  element.dispatchEvent(
    new InputEvent("input", { inputType: "", data: null, bubbles: true }),
  );
  await nextTask();

  expect(getText()).toBe("oh thisafter");
  expect(editor.selection).toEqual([7, 7]);

  dispose();
});

it("anchors unclassified beforeinput diff to target range when surrounding text repeats", async () => {
  const { editor, element, getText, dispose } = init("Test testing testing");
  const textNode = element.childNodes[0]!.firstChild as Text;

  const beforeEvent = createBeforeInput("", null, textNode, 5, 5);
  element.dispatchEvent(beforeEvent);
  expect(beforeEvent.defaultPrevented).toBe(false);

  // Inserting "test," before "testing" shares prefix "test" with existing text;
  // anchoring to [5, 5] ensures the caret moves to 10 instead of staying at 5.
  textNode.data = "Test test,testing testing";
  element.dispatchEvent(
    new InputEvent("input", { inputType: "", data: null, bubbles: true }),
  );
  await nextTask();

  expect(getText()).toBe("Test test,testing testing");
  expect(editor.selection).toEqual([10, 10]);

  dispose();
});

it("flushes pending native input if another beforeinput fires before input", async () => {
  const { editor, element, getText, dispose } = init("Hello\nTest ");
  const line2Text = element.childNodes[1]!.firstChild as Text;

  const nativeBefore = createBeforeInput("", null, line2Text, 5, 5);
  element.dispatchEvent(nativeBefore);
  expect(nativeBefore.defaultPrevented).toBe(false);

  line2Text.data = "Test world";

  // Follow-up insertText before an `input` event was dispatched
  const followUp = createBeforeInput("insertText", "!", line2Text, 10, 10);
  element.dispatchEvent(followUp);
  expect(followUp.defaultPrevented).toBe(true);
  await nextTask();

  expect(getText()).toBe("Hello\nTest world!");
  expect(editor.selection).toEqual([17, 17]);

  dispose();
});
