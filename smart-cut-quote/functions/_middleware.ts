import { handleEdgeShieldRequest, type EdgeShieldEnv } from './edgeShield';

interface PagesMiddlewareContext {
  request: Request;
  env: EdgeShieldEnv;
  next: () => Promise<Response>;
}

export const onRequest = async (context: PagesMiddlewareContext): Promise<Response> => {
  return handleEdgeShieldRequest(context.request, context.env ?? {}, context.next);
};
