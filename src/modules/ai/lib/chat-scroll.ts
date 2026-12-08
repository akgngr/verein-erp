/** Only mutate the conversation viewport. A history prepend preserves the visible anchor. */
export function scrollChatViewport(
  viewport: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">,
  previousScrollHeight: number | null,
): void {
  const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
  viewport.scrollTop = previousScrollHeight === null
    ? max
    : Math.max(0, Math.min(max, viewport.scrollTop + viewport.scrollHeight - previousScrollHeight));
}
