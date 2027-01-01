/// <reference lib="webworker" />
import { compileScenario } from '../engine/compile';
import {
  errorInfoFromUnknown,
  runCompiledScenario,
  runCompiledSensitivity,
} from '../engine/runner';
import type { WorkerRunRequest, WorkerRunResponse } from '../engine/types';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<WorkerRunRequest>) => {
  const request = event.data;
  if (!request) return;

  if (request.type === 'run') {
    const startedAt = performance.now();
    try {
      const compiled = compileScenario(request.code);
      const result = runCompiledScenario(compiled, {
        runs: request.runs,
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
        ...(request.params !== undefined ? { params: request.params } : {}),
      });
      const response: WorkerRunResponse = {
        type: 'result',
        requestId: request.requestId,
        result,
        elapsedMs: performance.now() - startedAt,
      };
      workerScope.postMessage(response);
    } catch (error) {
      const response: WorkerRunResponse = {
        type: 'error',
        requestId: request.requestId,
        error: errorInfoFromUnknown(error),
      };
      workerScope.postMessage(response);
    }
    return;
  }

  if (request.type === 'sensitivity') {
    try {
      const compiled = compileScenario(request.code);
      const sensitivity = runCompiledSensitivity(compiled, {
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
        ...(request.params !== undefined ? { params: request.params } : {}),
      });
      const response: WorkerRunResponse = {
        type: 'sensitivityResult',
        requestId: request.requestId,
        sensitivity,
      };
      workerScope.postMessage(response);
    } catch (error) {
      const response: WorkerRunResponse = {
        type: 'error',
        requestId: request.requestId,
        error: errorInfoFromUnknown(error),
      };
      workerScope.postMessage(response);
    }
  }
};
