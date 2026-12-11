/**
 * The automation routes were split across several controllers. Their published operation ids
 * keep the original controller prefix so the orchestrator OpenAPI contract stays unchanged.
 * `summary: undefined` drops the empty summary that `ApiOperation` would otherwise add.
 */
export const automationsOperation = (handler: string) => ({
  operationId: `AutomationsController_${handler}`,
  summary: undefined,
});
