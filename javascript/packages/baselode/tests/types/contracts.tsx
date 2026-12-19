import type { Toolkit } from '@assistant-ui/react';
import { createElement } from 'react';
import {
  BASELODE_TOOL_UI_CONTRACTS,
  BASELODE_TOOL_UI_EVENT_TYPES,
  Baselode3DSceneToolUI,
  BaselodeHistogramPlotToolUI,
  BaselodeScatterPlotToolUI,
  describeBaselodeToolUiEvent,
  PlotlyChart,
  type BaselodeScatterPlotResult,
  type BaselodeToolUiKind,
} from 'baselode/tool-ui';
import {
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  BASELODE_TOOL_UI_SIZE_LIMITS,
  type Baselode3DSceneResult,
  type BaselodeSceneStructure,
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
  BaselodeToolUiThemeProvider as AssistantThemeProvider,
  createBaselodeAssistantToolRenderer,
  createBaselodeAssistantUiToolkit,
} from 'baselode/assistant-ui';
import { BaselodeToolUiThemeProvider, type BaselodeToolUiHostTheme } from 'baselode/tool-ui';
import { BaselodeToolUiThemeProvider as RegistryThemeProvider } from 'baselode/tool-ui/registry';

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
createBaselodeAssistantUiToolkit({
  callbacks: {
    '3d-scene': { onHoleClick: (event) => event.holeId, onBlockClick: (event) => event.block.x },
    'scatter-plot': { onSelectionChange: (event) => event.rowIndexes.length },
    'box-plot': { onPointClick: (event) => event.trace },
  },
});
createBaselodeAssistantUiToolkit({
  callbacks: {
    // @ts-expect-error box plots report clicks only
    'box-plot': { onSelectionChange: () => undefined },
  },
});
createBaselodeAssistantUiToolkit({ theme: 'dark' });
createBaselodeAssistantToolRenderer('box-plot', { theme: 'auto' });
// @ts-expect-error themes are 'auto', 'light' or 'dark'
createBaselodeAssistantUiToolkit({ theme: 'baselode-dark' });
const hostTheme: BaselodeToolUiHostTheme = 'light';
<BaselodeToolUiThemeProvider theme={hostTheme}><div /></BaselodeToolUiThemeProvider>;
<AssistantThemeProvider theme="dark"><div /></AssistantThemeProvider>;
<RegistryThemeProvider><div /></RegistryThemeProvider>;

const registryKind: BaselodeToolUiKind = REGISTRY_CONTRACTS['3d-scene'].kind;
getBaselodeToolUiContractByToolName('baselode_histogram_plot')?.Component;

const scene: Baselode3DSceneResult = {
  id: 'scene',
  drillholes: {
    holes: [{ id: 'DH1', points: [{ x: 0, y: 0, z: 0, md: 0, au_ppm: 1.2 }] }],
    options: { selectedAssayVariable: 'au_ppm', assayIntervalsByHole: { DH1: [{ from: 0, to: 2, value: 1.2 }] } },
  },
  rasterOverlays: [{ source: { type: 'url', url: 'tmi.png' }, bounds: { width: 10, height: 5 } }],
};
const structure: BaselodeSceneStructure = { hole_id: 'DH1', depth: 4, dip: 45, azimuth: 90, logged_by: 'TV' };
// @ts-expect-error trace coordinates are numbers
const badScene: Baselode3DSceneResult = { id: 's', drillholes: { holes: [{ id: 'DH1', points: [{ x: '0', y: 0, z: 0 }] }] } };
void scene;
void structure;
void badScene;

const describedEvent: string | null = describeBaselodeToolUiEvent({ type: BASELODE_TOOL_UI_EVENT_TYPES.onHoleClick, payload: { holeId: 'DH1' } });
<BaselodeScatterPlotToolUI id="s" rows={[]} xProp="au" yProp="cu" onPointClick={(event) => event.rows[0]} />;
<Baselode3DSceneToolUI id="scene" onStructureClick={(event) => event.hole_id} />;
<PlotlyChart data={[]} layout={{}} events={{ plotly_click: (event) => event }} />;
// @ts-expect-error rowIndexes are numbers
<BaselodeHistogramPlotToolUI id="h" rows={[]} prop="au" onSelectionChange={(event: { rowIndexes: string[] }) => event} />;
