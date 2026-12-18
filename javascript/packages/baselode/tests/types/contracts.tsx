import type { Toolkit } from '@assistant-ui/react';
import { createElement } from 'react';
import {
  BASELODE_TOOL_UI_CONTRACTS,
  BaselodeScatterPlotToolUI,
  type BaselodeScatterPlotResult,
  type BaselodeToolUiKind,
} from 'baselode/tool-ui';
import {
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  BASELODE_TOOL_UI_SIZE_LIMITS,
  type BaselodeToolDefinition,
  getBaselodeToolDefinitions,
  getBaselodeToolUiJsonSchema,
  getBaselodeToolUiSchemaContractByToolName,
  mergeBaselodeStripLogPoints,
  parseBaselodeToolUiResult,
  resolveBaselodeToolUiToolNames,
  sampleBaselodeToolUiRows,
} from 'baselode/tool-ui/contracts';
import {
  BASELODE_TOOL_UI_CONTRACTS as REGISTRY_CONTRACTS,
  getBaselodeToolUiContractByToolName,
} from 'baselode/tool-ui/registry';
import {
  type BaselodeAssistantToolEvent,
  createBaselodeAssistantToolRenderer,
  createBaselodeAssistantUiToolkit,
} from 'baselode/assistant-ui';

const result: BaselodeScatterPlotResult = {
  id: 'scatter-1',
  rows: [{ au: 1, cu: 2 }],
  xProp: 'au',
  yProp: 'cu',
};

createElement(BaselodeScatterPlotToolUI, result);

const kind: BaselodeToolUiKind = BASELODE_TOOL_UI_CONTRACTS['scatter-plot'].kind;
const parsed = parseBaselodeToolUiResult(kind, result);
if (parsed.success) {
  parsed.data.xProp.toUpperCase();
}

BASELODE_TOOL_UI_SCHEMA_CONTRACTS['scatter-plot'].schema.parse(result);
getBaselodeToolUiSchemaContractByToolName('baselode_scatter_plot');
resolveBaselodeToolUiToolNames({ 'scatter-plot': 'plot_assays' });

const chartRowLimit: number = BASELODE_TOOL_UI_SIZE_LIMITS['scatter-plot'].rows;
const sampledRows: { au: number }[] = sampleBaselodeToolUiRows([{ au: 1 }], chartRowLimit, { seed: 3 });
const mergedPoints = mergeBaselodeStripLogPoints([{ from: 0, to: 1, au: 1 }], BASELODE_TOOL_UI_SIZE_LIMITS['strip-log'].points);
void sampledRows;
void mergedPoints;

const definitions: BaselodeToolDefinition[] = getBaselodeToolDefinitions({
  toolNames: { 'scatter-plot': 'plot_assays' },
  kinds: ['scatter-plot'],
  descriptions: { 'scatter-plot': 'Plot assays.' },
});
// The SDKs' tool schema types require an object schema with a literal type.
type SdkObjectSchema = { type: 'object'; properties?: unknown; required?: string[]; [k: string]: unknown };
const claudeTool: { name: string; description: string; input_schema: SdkObjectSchema } = {
  name: definitions[0].name,
  description: definitions[0].description,
  input_schema: definitions[0].inputSchema,
};
claudeTool.input_schema.type;
// MCP's Tool type wants properties as a map of objects.
type McpObjectSchema = { type: 'object'; properties?: { [key: string]: object }; required?: string[] };
const mcpTool: { name: string; inputSchema: McpObjectSchema; outputSchema?: McpObjectSchema } = {
  name: definitions[0].name,
  inputSchema: definitions[0].inputSchema,
  outputSchema: getBaselodeToolUiJsonSchema('scatter-plot'),
};
mcpTool.inputSchema.type;
getBaselodeToolUiJsonSchema('strip-log').properties;

const toolkit: Toolkit = createBaselodeAssistantUiToolkit({
  toolNames: { 'scatter-plot': 'plot_assays' },
  onEvent: (event: BaselodeAssistantToolEvent) => {
    event.kind.toUpperCase();
  },
});
toolkit.plot_assays.render;

createBaselodeAssistantToolRenderer('scatter-plot', { payloadSource: 'result' });

const registryKind: BaselodeToolUiKind = REGISTRY_CONTRACTS['3d-scene'].kind;
getBaselodeToolUiContractByToolName('baselode_histogram_plot')?.Component;
