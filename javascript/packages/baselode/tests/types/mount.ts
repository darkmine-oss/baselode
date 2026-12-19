import {
  describeBaselodeToolUiEvent,
  mountBaselodeToolUi,
  type BaselodeToolUiMountEvent,
  type BaselodeToolUiMountHandle,
} from 'baselode/tool-ui/mount';

declare const element: HTMLElement;

const widget: BaselodeToolUiMountHandle<'scatter-plot'> = mountBaselodeToolUi(
  element,
  'scatter-plot',
  { id: 'xy', rows: [], xProp: 'au', yProp: 'cu' },
  {
    theme: 'dark',
    toolCallId: 'call-1',
    onEvent(event: BaselodeToolUiMountEvent<'scatter-plot'>) {
      const kind: 'scatter-plot' = event.kind;
      void kind;
      void describeBaselodeToolUiEvent(event);
    },
    callbacks: { 'scatter-plot': { onPointClick: () => {} } },
  },
);
widget.update({ id: 'xy', rows: [] }, { theme: 'light' });
widget.setOptions({ theme: 'dark', onEvent: () => {} });
widget.unmount();

// @ts-expect-error unknown kinds are rejected
mountBaselodeToolUi(element, 'pie-chart', {});
// @ts-expect-error themes are auto, light or dark
mountBaselodeToolUi(element, 'strip-log', {}, { theme: 'blue' });
