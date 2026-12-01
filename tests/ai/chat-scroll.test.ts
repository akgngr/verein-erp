import assert from "node:assert/strict";
import { test } from "node:test";
import { scrollChatViewport } from "@/modules/ai/lib/chat-scroll";

test("new chat messages scroll only the supplied viewport to bottom", () => {
  const page = { scrollTop: 420 };
  const viewport = { scrollTop: 20, scrollHeight: 1000, clientHeight: 300 };
  scrollChatViewport(viewport, null);
  assert.equal(viewport.scrollTop, 700);
  assert.equal(page.scrollTop, 420);
});

test("loading older history keeps the visible anchor", () => {
  const viewport = { scrollTop: 80, scrollHeight: 1400, clientHeight: 300 };
  scrollChatViewport(viewport, 1000);
  assert.equal(viewport.scrollTop, 480);
});

test("short or shrinking conversations do not produce negative scroll", () => {
  const viewport = { scrollTop: 50, scrollHeight: 100, clientHeight: 300 };
  scrollChatViewport(viewport, 500);
  assert.equal(viewport.scrollTop, 0);
});
